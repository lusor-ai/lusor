import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalStepRecorder } from "../src/local-recorder.js";

describe("LocalStepRecorder secret redaction", () => {
  test("redacts nested secret flags, nested secret verbs, and numeric secret values", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lusor-recorder-test-"));
    try {
      const recorder = new LocalStepRecorder({
        artifactDir: dir,
        sessionId: "secret-test",
        platform: "android",
        task: "test nested redaction",
      });

      recorder.onToolStart("c1", "phone_action", {
        verb: "type",
        params: { text: "nested-pw-42", secret: true },
      });
      recorder.onToolEnd("c1", { ok: true, summary: "Typed nested-pw-42" });

      recorder.onToolStart("c2", "phone_action", {
        verb: "type_secret",
        params: { text: "verb-pw-99" },
      });
      recorder.onToolEnd("c2", { ok: false, error: "Failed entering verb-pw-99" });

      recorder.onToolStart("c3", "phone_type", {
        passcode: 987654,
      });
      recorder.onToolEnd("c3", { ok: true, summary: "Entered 987654" });

      // Non-secret sibling entry in an array must remain readable.
      recorder.onToolStart("c4", "batch", {
        actions: [
          { verb: "tap", params: { text: "Search" } },
          { verb: "type", params: { text: "string-flag-pw", secret: "true" } },
        ],
      });
      recorder.onToolEnd("c4", { ok: true, summary: "Batch done" });

      // Short numeric secret values should not clobber unrelated digits like exit 0.
      recorder.onToolStart("c5", "phone_type", {
        password: 7,
      });
      recorder.onToolEnd("c5", { ok: true, summary: "exit 0 after 7 ms" });

      // Normal non-secret call must not be redacted.
      recorder.onToolStart("c6", "phone_type", {
        text: "hello world",
        clear: true,
      });
      recorder.onToolEnd("c6", { ok: true, summary: "Typed hello world" });

      const { path } = await recorder.write({ status: "completed" });
      const raw = await readFile(path, "utf8");
      expect(raw).not.toContain("nested-pw-42");
      expect(raw).not.toContain("verb-pw-99");
      expect(raw).not.toContain("987654");
      expect(raw).not.toContain("string-flag-pw");

      const parsed = JSON.parse(raw) as { steps: Array<{ args: any; summary?: string; error?: string }> };
      expect(parsed.steps[0]!.args).toEqual({
        verb: "type",
        params: { text: "[REDACTED]", secret: true },
      });
      expect(parsed.steps[0]!.summary).toBe("[REDACTED]");

      expect(parsed.steps[1]!.args).toEqual({
        verb: "type_secret",
        params: { text: "[REDACTED]" },
      });
      expect(parsed.steps[1]!.error).toBe("[REDACTED]");

      expect(parsed.steps[2]!.args).toEqual({ passcode: "[REDACTED]" });
      expect(parsed.steps[2]!.summary).toBe("Entered [REDACTED]");

      expect(parsed.steps[3]!.args).toEqual({
        actions: [
          { verb: "tap", params: { text: "Search" } },
          { verb: "type", params: { text: "[REDACTED]", secret: "true" } },
        ],
      });
      expect(parsed.steps[3]!.summary).toBe("[REDACTED]");

      expect(parsed.steps[4]!.args).toEqual({ password: "[REDACTED]" });
      expect(parsed.steps[4]!.summary).toBe("exit 0 after 7 ms");

      expect(parsed.steps[5]!.args).toEqual({ text: "hello world", clear: true });
      expect(parsed.steps[5]!.summary).toBe("Typed hello world");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
