import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { apiShape, interactShape } from "../src/lusor-local.js";
import type { LocalRunOutcome } from "../src/run-local.js";

const AGENT_SERVICE_DIR = resolve(import.meta.dir, "..");
const LOCKED_PHONE_ASK = "The phone screen is locked. Please unlock it and leave it on the home screen, then reply when done.";
const ANNA_ASK = "Two contacts are called Anna. Which one should get the message?";

const dir = mkdtempSync(join(tmpdir(), "lusor-hitl-park-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// An adb that answers like a locked phone: the run parks for the unlock with no model call.
const stubDir = join(dir, "stub");
mkdirSync(stubDir);
const adb = join(stubDir, "adb");
writeFileSync(adb, '#!/bin/sh\ncase "$*" in\n  "devices -l") echo "emulator-5554 device" ;;\n  *"dumpsys window"*) echo "isKeyguardShowing=true" ;;\nesac\n');
chmodSync(adb, 0o755);

function parked(question: string, options?: string[]): LocalRunOutcome {
  return {
    status: "resolved",
    payload: { status: "awaiting_human", message: "Waiting for human input — run parked", question, ...(options ? { options } : {}) },
    crawlPages: [],
  };
}

function failed(message: string): LocalRunOutcome {
  return { status: "resolved", payload: { status: "failed", message, failure_class: "undone_agent_end" }, crawlPages: [] };
}

describe("a local run that stops to ask a question", () => {
  test("run prints awaiting_human with the question, and parks without the relay retry delays", () => {
    const run = spawnSync(process.execPath, [
      join(AGENT_SERVICE_DIR, "src/lusor-local.ts"), "run", "Turn on Wi-Fi", "--device", "emulator-5554", "--artifacts", join(dir, "artifacts"),
    ], {
      cwd: AGENT_SERVICE_DIR,
      encoding: "utf8",
      timeout: 120_000,
      env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, DEEPSEEK_API_KEY: "unused" },
    });
    expect(run.status).toBe(1);
    expect(JSON.parse(run.stdout)).toEqual({
      success: false,
      status: "awaiting_human",
      expiresAt: null,
      error: `awaiting_human: ${LOCKED_PHONE_ASK}`,
      question: LOCKED_PHONE_ASK,
    });
    // A local run registers no channel, so the relay is skipped instead of retried after 2s and 5s sleeps.
    expect(run.stderr).not.toContain("HITL relay attempt failed");
  }, 120_000);

  test("both shapes carry the question and the options, and leave a plain failure alone", () => {
    const agent = apiShape("agent", parked(ANNA_ASK, ["Anna Berg", "Anna Lind"]), dir);
    expect(agent.ok).toBe(false);
    expect(agent.body).toMatchObject({ success: false, status: "awaiting_human", question: ANNA_ASK, options: ["Anna Berg", "Anna Lind"], error: `awaiting_human: ${ANNA_ASK}` });

    const turn = interactShape("local-00000000-0000-0000-0000-000000000000", { kind: "prompt", prompt: "Text Anna" }, parked(ANNA_ASK, ["Anna Berg", "Anna Lind"]), dir);
    expect(turn.completed).toBe(false);
    expect(turn.body).toMatchObject({ success: false, status: "awaiting_human", question: ANNA_ASK, options: ["Anna Berg", "Anna Lind"], error: `awaiting_human: ${ANNA_ASK}` });

    expect(apiShape("agent", failed("The agent stopped without confirming the task was finished."), dir).body).toEqual({
      success: false, status: "failed", expiresAt: null, error: "undone_agent_end: The agent stopped without confirming the task was finished.",
    });
  });
});
