import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { playableMp4Size } from "@lusor/local/local-recorder";
import { runOn } from "../src/lusor-local.js";
import { trapStopSignals } from "../src/stop-signals.js";
import { fakePhone, startLusorLocal, type FakePhone } from "./fixtures/fake-phone.js";

const root = mkdtempSync(join(tmpdir(), "lusor-stop-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const newDir = () => mkdtempSync(join(root, "run-"));

const TIMEOUT = 30_000;
const direct = (...actions: object[]) => ["interact", "--record", "--direct", JSON.stringify(actions)];
const TAP = { type: "tap", x: 5, y: 5 };
const WAIT_THEN_TAP = direct({ type: "state" }, { type: "wait", ms: 20_000 }, TAP);
const inputs = (log: string[]) => log.filter((line) => line.startsWith("shell input"));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordField(record: Record<string, unknown> | null, key: string): Record<string, unknown> {
  const value = record?.[key];
  if (!isRecord(value)) throw new Error(`expected object field "${key}"`);
  return value;
}

function stringField(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  if (typeof value !== "string") throw new Error(`expected string field "${key}"`);
  return value;
}

describe("a local run stopped by a signal", () => {
  for (const [name, exitCode] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
    test(`${name} saves the recording and steps, clears the phone and sends no later action`, async () => {
      const phone = fakePhone(newDir());
      const run = startLusorLocal(phone, WAIT_THEN_TAP);
      await phone.until("uiautomator dump");
      await phone.until("PHONE recording started");
      if (name === "SIGINT") run.ctrlC();
      else run.kill(name);

      const ended = await run.ended();
      expect(ended).toMatchObject({ exitCode, signal: null });
      expect(ended.body).toMatchObject({ success: false, status: "failed", error: `cancelled: the run was stopped by ${name}`,
        recording: { status: "recorded", method: "adb_screenrecord" } });
      const videoPath = stringField(recordField(ended.body, "recording"), "videoPath");
      const stepsPath = stringField(ended.body, "stepsPath");
      const id = stringField(ended.body, "id");
      expect(await playableMp4Size(videoPath)).toBeGreaterThan(0);
      expect(JSON.parse(readFileSync(stepsPath, "utf8"))).toMatchObject({ status: "failed", error: `the run was stopped by ${name}` });
      expect(existsSync(join(run.artifacts, "interact", `${id}.json`))).toBe(true);
      expect(readdirSync(join(phone.dir, "phone"))).toEqual([]);
      expect(inputs(phone.log())).toEqual([]);
    }, TIMEOUT);
  }

  test("the same actions reach the phone when nothing stops the run", async () => {
    const phone = fakePhone(newDir());
    const ended = await startLusorLocal(phone, direct({ type: "state" }, { type: "wait", ms: 300 }, TAP)).ended();
    expect(ended).toMatchObject({ exitCode: 0, body: { success: true, recording: { status: "recorded" } } });
    expect(inputs(phone.log())).toHaveLength(1);
  }, TIMEOUT);

  test("a stop during a device action sends none of the actions after it", async () => {
    const phone = fakePhone(newDir(), { swipeSeconds: 20 });
    const run = startLusorLocal(phone, direct({ type: "swipe", startX: 9, startY: 900, endX: 9, endY: 100 }, TAP));
    await phone.until("input swipe");
    await phone.until("PHONE recording started");
    run.kill("SIGTERM");
    expect(await run.ended()).toMatchObject({ exitCode: 143, body: { recording: { status: "recorded" } } });
    expect(inputs(phone.log())).toHaveLength(1);
  }, TIMEOUT);

  test("one Ctrl-C that npx delivers twice still saves the recording", async () => {
    const phone = fakePhone(newDir(), { finalizeMs: 1_000 });
    const run = startLusorLocal(phone, WAIT_THEN_TAP);
    await phone.until("PHONE recording started");
    run.ctrlC();
    await Bun.sleep(50);
    run.kill("SIGINT");
    expect(await run.ended()).toMatchObject({ exitCode: 130, body: { recording: { status: "recorded" } } });
  }, TIMEOUT);

  test("a second Ctrl-C quits at once", async () => {
    const phone = fakePhone(newDir(), { finalizeNever: true });
    const run = startLusorLocal(phone, WAIT_THEN_TAP);
    await phone.until("PHONE recording started");
    run.ctrlC();
    await phone.until("kill -INT");
    await Bun.sleep(700);
    const again = performance.now();
    run.ctrlC();
    expect(await run.ended()).toMatchObject({ exitCode: 130, body: null });
    expect(performance.now() - again).toBeLessThan(2_000);
  }, TIMEOUT);

  test("a phone that refuses the cleanup is reported, and the recording is kept", async () => {
    const phone = fakePhone(newDir(), { removeFails: true });
    const run = startLusorLocal(phone, WAIT_THEN_TAP);
    await phone.until("PHONE recording started");
    run.ctrlC();
    expect(await run.ended()).toMatchObject({ exitCode: 130,
      body: { recording: { status: "recorded", warning: expect.stringContaining("could not remove") } } });
  }, TIMEOUT);

  test("a signal that arrives once the actions are done changes neither the result nor the exit code", async () => {
    const phone = fakePhone(newDir(), { finalizeMs: 1_500 });
    const run = startLusorLocal(phone, direct({ type: "state" }, { type: "wait", ms: 500 }));
    await phone.until("kill -INT");
    run.kill("SIGTERM");
    expect(await run.ended()).toMatchObject({ exitCode: 0, body: { success: true, recording: { status: "recorded" } } });
  }, TIMEOUT);

  /** Starts an agent run whose model never answers; the phone's log says when a request starts and when it is aborted. */
  const startAgentRun = (phone: FakePhone, setup = "") => {
    const preload = join(phone.dir, "hung-model.ts");
    writeFileSync(preload, `
      import { appendFileSync } from "node:fs";
      const note = (line: string) => appendFileSync(${JSON.stringify(join(phone.dir, "adb.log"))}, line + "\\n");
      globalThis.fetch = ((_url: unknown, init?: RequestInit) => new Promise((_, reject) => {
        note("MODEL request");
        const abort = () => { note("MODEL aborted"); reject(init!.signal!.reason); };
        if (init?.signal?.aborted) abort();
        else init?.signal?.addEventListener("abort", abort);
      })) as typeof fetch;${setup}`);
    return startLusorLocal(phone, ["run", "Open Settings", "--record"], { DEEPSEEK_API_KEY: "test" }, preload);
  };
  const modelCalls = (phone: FakePhone) => phone.log().filter((line) => line.startsWith("MODEL"));

  test("an agent run stops its model request instead of waiting for it", async () => {
    const phone = fakePhone(newDir());
    const run = startAgentRun(phone);
    await phone.until("MODEL request", 15_000);
    await phone.until("PHONE recording started");
    run.ctrlC();
    expect(await run.ended()).toMatchObject({ exitCode: 130,
      body: { success: false, error: "cancelled: the run was stopped by SIGINT", recording: { status: "recorded" } } });
    expect(modelCalls(phone)).toEqual(["MODEL request", "MODEL aborted"]);
    expect(inputs(phone.log())).toEqual([]);
  }, TIMEOUT);

  test("an agent run stopped while its model key is looked up sends no model request", async () => {
    const phone = fakePhone(newDir());
    const run = startAgentRun(phone, `
      const { ModelRuntime } = await import(${JSON.stringify(import.meta.resolve("@earendil-works/pi-coding-agent"))});
      const checkAuth = ModelRuntime.prototype.checkAuth;
      ModelRuntime.prototype.hasConfiguredAuth = () => false;
      ModelRuntime.prototype.checkAuth = async function (...args) {
        process.kill(process.pid, "SIGTERM");
        await Bun.sleep(300);
        return checkAuth.apply(this, args);
      };`);
    expect(await run.ended()).toMatchObject({ exitCode: 143, body: { success: false, error: "cancelled: the run was stopped by SIGTERM" } });
    expect(modelCalls(phone)).toEqual([]);
    expect(inputs(phone.log())).toEqual([]);
  }, TIMEOUT);

  test("a run stopped while it starts never touches the phone", async () => {
    const calls: string[] = [];
    const driver = new Proxy({}, { get: (_, key) => (key === "then" ? undefined : (...args: unknown[]) => {
      if (key === "dispatch" || key === "capture") calls.push(String(key));
      return Promise.resolve({ answered: false, status: 501, error: "unsupported", body: "unsupported", args });
    }) });
    const outcome = await runOn({ platform: "android", serial: "fake" }, newDir(),
      { task: "tap", request: { interact_direct: [TAP] as never }, record: false, signal: AbortSignal.abort(new Error("the run was stopped by SIGINT")) },
      driver as never);
    expect(outcome).toMatchObject({ status: "resolved", payload: { status: "failed", failure_class: "cancelled", message: "the run was stopped by SIGINT" } });
    expect(calls).toEqual([]);
  });
});

test("a stopped video scrape says so, as every other run does", async () => {
  const driver = new Proxy({}, { get: (_, key) => (key === "then" ? undefined : () => Promise.resolve({ answered: false, status: 501, error: "unsupported" })) });
  const outcome = await runOn({ platform: "android", serial: "fake" }, newDir(), {
    task: "scrape", record: false, signal: AbortSignal.abort(new Error("the run was stopped by SIGINT")),
    request: { scrape: { url: "app://tiktok", formats: ["video"] } } as never,
  }, driver as never);
  expect(outcome).toMatchObject({ payload: { status: "failed", failure_class: "cancelled", message: "the run was stopped by SIGINT" } });
});

describe("trapStopSignals", () => {
  test("release gives both signals back", () => {
    const before = [process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")];
    const stop = trapStopSignals();
    expect([process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")]).toEqual(before.map((n) => n + 1));
    stop.release();
    expect([process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")]).toEqual(before);
    expect(stop.exitCode()).toBeUndefined();
    expect(stop.signal.aborted).toBe(false);
  });

  test("a run that never stops is ended by the time limit, even after release", async () => {
    const script = `
      const { trapStopSignals } = await import(${JSON.stringify(join(import.meta.dir, "../src/stop-signals.ts"))});
      const stop = trapStopSignals({ graceMs: 300 });
      stop.signal.addEventListener("abort", () => stop.release());
      setInterval(() => {}, 1_000);
      console.log("ready");`;
    const child = Bun.spawn([process.execPath, "-e", script], { stdout: "pipe", stderr: "ignore" });
    await child.stdout.getReader().read();
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5_000);
    expect(await child.exited).toBe(143);
    clearTimeout(timer);
  });
});
