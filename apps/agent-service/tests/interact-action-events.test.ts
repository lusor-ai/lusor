import { afterEach, describe, expect, test } from "bun:test";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { resolveDeviceProfile } from "@lusor/local/device-profile";
import { createEgress } from "@lusor/local/egress";
import {
  createInteractEngine,
  type InteractDispatchRequest,
  type InteractScreenInput,
} from "@lusor/local/interact-engine";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeviceElement } from "../src/extensions/device-tools.js";
import { createInteract } from "../src/extensions/mobile-use/interact.js";
import {
  forgetMechanicalRunners,
  getDirectRunner,
  getInteractRunner,
} from "../src/extensions/mobile-use/registry.js";
import type { MobileSession } from "../src/extensions/mobile-use/session.js";
import {
  interactCodeRunner,
  registerInteractCodeRunner,
} from "../src/interact-code.js";
import type { DirectAction } from "../src/interact-direct.js";
import { startLocalCodeRunner } from "../src/interact-runner/local.js";

const SCREEN_SIZE = { width: 1080, height: 2400 };
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

interface RecordedEvent {
  type: string;
  data: Record<string, unknown>;
  options?: { stepIndex?: number; screenshotId?: string; originalAt?: string };
}

interface HarnessOptions {
  platform?: "android" | "ios";
  secrets?: string[];
  failDispatchVerb?: string;
  failDispatchError?: string;
  clipboardValue?: string;
  pullFilePayload?: string;
  failPushFileError?: string;
  openIntentActivity?: string;
}

const cleanupSessionIds: string[] = [];
const cleanupDirs: string[] = [];

afterEach(() => {
  while (cleanupSessionIds.length > 0) {
    const id = cleanupSessionIds.pop();
    if (id) forgetMechanicalRunners(id);
  }
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeElements(): DeviceElement[] {
  return [
    {
      index: 1,
      label: "Settings",
      desc: "Open settings",
      ident: "com.example:id/settings",
      cls: "TextView",
      frame: [40, 200, 400, 88],
    },
    {
      index: 2,
      label: "Email",
      desc: "Email input",
      ident: "com.example:id/email",
      cls: "EditText",
      frame: [40, 360, 800, 100],
    },
  ];
}

function createHarness(opts: HarnessOptions = {}) {
  const platform = opts.platform ?? "android";
  const sessionId = `interact-events-${randomUUID().slice(0, 8)}`;
  cleanupSessionIds.push(sessionId);

  const sessionDir = mkdtempSync(join(tmpdir(), "lusor-interact-events-"));
  cleanupDirs.push(sessionDir);

  const secrets = (opts.secrets ?? []).map((value, i) => [value, `secret_${i}`] as const);
  const egress = createEgress(() => secrets);
  const egressDeep = <T,>(value: T, failClosed: T): T => {
    try {
      return egress.scrubDeep(value);
    } catch {
      return failClosed;
    }
  };
  const egressText = (text: string): string | null => {
    try {
      return egress.scrub(text);
    } catch {
      return null;
    }
  };

  const events: RecordedEvent[] = [];
  const dispatched: InteractDispatchRequest[] = [];
  const settled: Array<{ status: string; message: string }> = [];
  const invalidatedRunIds: string[] = [];
  let readCalls = 0;
  let shotCalls = 0;
  let clipboardCurrent = opts.clipboardValue ?? "default-clipboard";
  const pullContent = opts.pullFilePayload ?? "pulled-secret-file-body";
  const pullBase64 = Buffer.from(pullContent, "utf8").toString("base64");

  const engine = createInteractEngine<DeviceElement>({
    platform,
    readMode: "hybrid",
    profile: resolveDeviceProfile({
      platform,
      route: platform === "ios" ? "ios_native" : "android_dex",
      readMode: "hybrid",
      swipeCatchSchema: platform === "ios" ? null : 2,
      checkerConfigured: false,
    }),
    size: () => SCREEN_SIZE,
    shot: async () => {
      shotCalls++;
      return { data: TINY_PNG_BASE64, mimeType: "image/png", px: SCREEN_SIZE };
    },
    ask: async () => ({}),
    dispatch: async (request) => {
      dispatched.push(request);
      if (opts.failDispatchVerb && request.verb === opts.failDispatchVerb) {
        return { ok: false, error: opts.failDispatchError ?? `${request.verb} failed` };
      }
      return { ok: true };
    },
    readScreen: async (): Promise<InteractScreenInput<DeviceElement>> => {
      readCalls++;
      const els = makeElements();
      const text = JSON.stringify({
        app: "com.example.app",
        title: "Home",
        elements: els.map((e) => ({
          type: e.cls,
          text: e.label,
          desc: e.desc,
          res: e.ident,
          box: [e.frame[0], e.frame[1], e.frame[0] + e.frame[2], e.frame[1] + e.frame[3]],
        })),
      });
      return { text, tree: text, els, size: SCREEN_SIZE, source: "tree", app: "com.example.app", settled: true };
    },
  });

  const extractState: { outputMode: string; answer: unknown } = {
    outputMode: "unofficial",
    answer: undefined,
  };

  let startedToolCallsCount = 0;
  let toolCallsCount = 0;
  const toolCallCounts: Record<string, number> = {};

  const mobile = {
    pi: {
      on: () => {},
    },
    console: {
      info: () => {},
      warn: () => {},
      error: () => {},
    },
    config: {
      session_id: sessionId,
      platform,
      fresh_launch: false,
    },
    transcript: {
      getSessionFile: () => join(sessionDir, "session.jsonl"),
    },
    egress,
    egressDeep,
    egressText,
    writeEvent: async (
      type: string,
      data: Record<string, unknown>,
      options?: { stepIndex?: number; screenshotId?: string; originalAt?: string },
    ) => {
      events.push({ type, data, options });
    },
    extractState,
    settleMechanical: async (status: string, message: string) => {
      settled.push({ status, message });
    },
    clipboardText: async () => clipboardCurrent,
    setClipboardText: async (text: unknown) => {
      if (typeof text !== "string") throw new Error("clipboard text must be a string");
      clipboardCurrent = text;
      return Buffer.byteLength(text, "utf8");
    },
    listNotifications: async () => ({
      notifications: [
        {
          key: "notif-1",
          app: "com.example.chat",
          title: "Private DM",
          text: "super-sensitive-notification-body",
          postedAt: "2026-01-01T00:00:00Z",
          replyable: true,
        },
      ],
      truncated: false,
    }),
    addressIo: () => ({
      platform,
      openApp: async () => ({ ok: true, text: "" }),
      openUrl: async () => ({ ok: true, text: "" }),
      read: async () => ({ title: "Home", text: "Home", els: [], size: SCREEN_SIZE, app: "com.example.app" }),
      move: async () => ({ moved: false, text: "same" }),
      tap: async () => ({ ok: true, text: "" }),
      swipe: async () => ({ ok: true, text: "" }),
      back: async () => ({ ok: true, text: "" }),
      home: async () => ({ ok: true, text: "" }),
      foreground: async () => "com.example.app",
      size: () => SCREEN_SIZE,
      shot: async () => ({ data: TINY_PNG_BASE64, mimeType: "image/png", px: SCREEN_SIZE }),
      ask: async () => ({}),
    }),
    onJudgeUsage: () => {},
    appMap: {
      startSteps: () => {},
      endSteps: () => {},
      noteStep: () => {},
      noteScreen: () => {},
      noteAction: () => {},
    },
    interactCodeRun: true,
    interactDirectRun: true,
    interactUrlRun: false,
    driver: {
      hasOpenIntent: true,
      hasPushFile: true,
      hasPullFile: true,
      guardedScreenAction: async (action: { beforeSend?: () => Promise<void> }) => {
        await action.beforeSend?.();
        return {
          guarded: true,
          outcome: {
            answered: true,
            reply: { ok: true, ...(opts.openIntentActivity ? { activity: opts.openIntentActivity } : {}) },
          },
        };
      },
      pushFile: async (req: { path: string; contentBase64: string }) => {
        if (opts.failPushFileError) {
          return { answered: false, status: 500, error: opts.failPushFileError };
        }
        return {
          answered: true,
          reply: { path: req.path, bytes: Buffer.from(req.contentBase64, "base64").byteLength },
        };
      },
      pullFile: async (req: { path: string }) => ({
        answered: true,
        reply: {
          path: req.path,
          contentBase64: pullBase64,
          bytes: Buffer.byteLength(pullContent, "utf8"),
        },
      }),
    },
    markDeviceMutation: () => {},
    notePostSettleAction: () => {},
    awaitReplayCapturesBeforeMutation: async () => {},
    noteDeviceAnswer: () => {},
    knowApp: () => {},
    addTaskApp: () => {},
    readMode: "hybrid" as const,
    opensOnTree: true,
    pictureReader: null,
    NO_SCREEN_READER: "no screen reader",
    screenshotsBlocked: () => false,
    screenshotExposureError: "screenshots blocked",
    picturesDisabled: () => false,
    a11yEngine: false,
    a11yKeyRefusal: () => null,
    byokScreen: false,
    deviceMutationSeq: 0,
    streamStop: null,
    currentScreen: null,
    activeTransport: null,
    elementIds: { noteAction: () => {} },
    readPolicy: { invalidateFront: () => {} },
    screenReaderNow: () => null,
    interactEngine: engine,
    interactDeviceRuns: {
      begin: () => true,
      end: async () => ({ calls: [] }),
      clearStaleRecovery: () => {},
      consumeStaleRecovery: () => null,
      invalidateRead: (id: string) => {
        invalidatedRunIds.push(id);
      },
    },
    get iterations() {
      return 0;
    },
    get startedToolCallsCount() {
      return startedToolCallsCount;
    },
    set startedToolCallsCount(v: number) {
      startedToolCallsCount = v;
    },
    get toolCallsCount() {
      return toolCallsCount;
    },
    set toolCallsCount(v: number) {
      toolCallsCount = v;
    },
    get toolCallCounts() {
      return toolCallCounts;
    },
  } as unknown as MobileSession;

  createInteract(mobile);

  const fakeAgentSession = {
    agent: { state: { messages: [] } },
    extensionRunner: {
      createToolContext: () => ({
        executeTool: async (name: string) => ({
          isError: false,
          result: { content: [{ type: "text", text: `${name} ok` }], details: {} },
        }),
      }),
    },
  } as unknown as AgentSession;

  return {
    sessionId,
    events,
    dispatched,
    settled,
    extractState,
    engine,
    fakeAgentSession,
    invalidatedRunIds,
    counts: () => ({ readCalls, shotCalls, startedToolCallsCount, toolCallsCount, toolCallCounts: { ...toolCallCounts } }),
  };
}

describe("runDirect action_started / action_completed events", () => {
  test("emits canonical phone_* paired events for all 16 DirectAction types", async () => {
    const h = createHarness({ openIntentActivity: "com.example.app/.DetailActivity" });
    const runDirect = getDirectRunner(h.sessionId);
    expect(runDirect).not.toBeNull();

    const actions: DirectAction[] = [
      { type: "state" },
      { type: "screenshot" },
      { type: "tap", x: 120, y: 340 },
      { type: "fill", selector: { text: "Email" }, text: "user@example.com", clear: true },
      { type: "type", text: "typed-value", clear: false },
      { type: "swipe", startX: 100, startY: 800, endX: 100, endY: 200, durationMs: 250 },
      { type: "key", key: "Enter" },
      { type: "clear" },
      { type: "back" },
      { type: "home" },
      { type: "recent" },
      { type: "openApp", app: "com.example.app" },
      { type: "openUrl", url: "https://example.com/item", app: "com.example.app" },
      { type: "stopApp", app: "com.example.app" },
      { type: "wait", ms: 1 },
      { type: "setClipboard", text: "hello clip" },
    ];

    await runDirect!(actions, false);

    const expectedTools = [
      "phone_snapshot",
      "phone_screenshot",
      "phone_tap",
      "phone_type",
      "phone_type",
      "phone_swipe",
      "phone_press",
      "phone_clear",
      "phone_back",
      "phone_home",
      "phone_recent",
      "phone_open",
      "phone_open",
      "phone_stop",
      "phone_wait",
      "phone_clipboard_set",
    ];

    expect(h.events).toHaveLength(expectedTools.length * 2);
    expect(h.settled).toHaveLength(1);
    expect(h.settled[0]?.status).toBe("completed");

    const seenCallIds = new Set<string>();
    for (let i = 0; i < expectedTools.length; i++) {
      const started = h.events[i * 2]!;
      const completed = h.events[i * 2 + 1]!;
      expect(started.type).toBe("action_started");
      expect(completed.type).toBe("action_completed");
      expect(started.data.tool).toBe(expectedTools[i]);
      expect(completed.data.tool).toBe(expectedTools[i]);
      expect(started.data.call_id).toBe(completed.data.call_id);
      expect(typeof started.data.call_id).toBe("string");
      expect(seenCallIds.has(started.data.call_id as string)).toBe(false);
      seenCallIds.add(started.data.call_id as string);
      expect(started.data.iteration).toBe(i + 1);
      expect(completed.data.iteration).toBe(i + 1);
      expect(started.data.tool_calls_count).toBe(i + 1);
      expect(completed.data.tool_calls_count).toBe(i + 1);
      expect(started.options?.stepIndex).toBe(i + 1);
      expect(completed.options?.stepIndex).toBe(i + 1);
      expect(started.data.model).toBeNull();
      expect(completed.data.model).toBeNull();
      expect(completed.data.is_error).toBe(false);
      expect(typeof completed.data.duration_ms).toBe("number");
      expect(completed.data.duration_ms as number).toBeGreaterThanOrEqual(0);
      expect(typeof completed.data.result).toBe("string");
      expect((completed.data.result as string).length).toBeGreaterThan(0);
    }

    expect(h.events[1]!.data.result).toBe("seq 1, 2 elements");
    expect(h.events[3]!.data.result).toBe("captured screenshot (1080x2400)");
    expect(h.counts().shotCalls).toBe(1);
  });

  test("emits is_error: true with scrubbed error message on failure and stops at failed index", async () => {
    const redactedValue = "fixture-private-value-9876";
    const h = createHarness({
      secrets: [redactedValue],
      failDispatchVerb: "tap",
      failDispatchError: `tap rejected with ${redactedValue}`,
    });
    const runDirect = getDirectRunner(h.sessionId)!;

    await runDirect(
      [
        { type: "state" },
        { type: "tap", x: 50, y: 60 },
        { type: "home" },
      ],
      false,
    );

    expect(h.events).toHaveLength(4);
    expect(h.events[0]!.type).toBe("action_started");
    expect(h.events[0]!.data.tool).toBe("phone_snapshot");
    expect(h.events[1]!.type).toBe("action_completed");
    expect(h.events[1]!.data.is_error).toBe(false);

    expect(h.events[2]!.type).toBe("action_started");
    expect(h.events[2]!.data.tool).toBe("phone_tap");
    expect(h.events[3]!.type).toBe("action_completed");
    expect(h.events[3]!.data.tool).toBe("phone_tap");
    expect(h.events[3]!.data.is_error).toBe(true);
    expect(typeof h.events[3]!.data.duration_ms).toBe("number");
    expect(h.events[3]!.data.result as string).not.toContain(redactedValue);
    expect(h.events[3]!.data.result as string).toContain("tap rejected");

    expect(h.settled[0]?.status).toBe("failed");
    const answer = h.extractState.answer as { failedIndex?: number } | undefined;
    expect(answer?.failedIndex).toBe(1);
  });

  test("omits typed text, clipboard text, intent extras, base64 images, and element dumps from events", async () => {
    const typedValue = "example-fill-input-text";
    const rawTypeValue = "example-raw-input-text";
    const clipValue = "example-clipboard-body";
    const extraValue = "example-intent-extra-body";
    const h = createHarness({ secrets: [typedValue, rawTypeValue, clipValue, extraValue] });
    const runDirect = getDirectRunner(h.sessionId)!;

    await runDirect(
      [
        { type: "state" },
        { type: "screenshot" },
        { type: "fill", ref: "e1", seq: 1, text: typedValue, clear: true },
        { type: "type", text: rawTypeValue, clear: false },
        { type: "setClipboard", text: clipValue },
        {
          type: "openUrl",
          url: "myapp://open",
          app: "com.example.app",
          extras: { customParam: extraValue },
        },
      ],
      false,
    );

    const serialized = JSON.stringify(h.events);
    expect(serialized).not.toContain(typedValue);
    expect(serialized).not.toContain(rawTypeValue);
    expect(serialized).not.toContain(clipValue);
    expect(serialized).not.toContain(extraValue);
    expect(serialized).not.toContain(TINY_PNG_BASE64);
    expect(serialized).not.toContain("com.example:id/settings");

    const fillStarted = h.events.find((e) => e.type === "action_started" && e.data.iteration === 3)!;
    expect(fillStarted.data.args).toEqual({ ref: "e1", seq: 1, clear: true, length: typedValue.length });

    const typeStarted = h.events.find((e) => e.type === "action_started" && e.data.iteration === 4)!;
    expect(typeStarted.data.args).toEqual({ clear: false, length: rawTypeValue.length });

    const clipStarted = h.events.find((e) => e.type === "action_started" && e.data.iteration === 5)!;
    const clipCompleted = h.events.find((e) => e.type === "action_completed" && e.data.iteration === 5)!;
    expect(clipStarted.data.args).toEqual({ bytes: Buffer.byteLength(clipValue, "utf8") });
    expect(clipCompleted.data.result).toBe(`set clipboard (${Buffer.byteLength(clipValue, "utf8")} bytes)`);

    const openStarted = h.events.find((e) => e.type === "action_started" && e.data.iteration === 6)!;
    expect(openStarted.data.args).toEqual({
      url: "myapp://open",
      app: "com.example.app",
      extrasKeys: ["customParam"],
    });
  });
});

describe("runInteract code mode intercepted helper events", () => {
  test("emits action_started / action_completed for all intercepted helper branches with strict hygiene", async () => {
    const clipReadValue = "existing-clipboard-fixture-111";
    const clipWriteValue = "written-clipboard-fixture-222";
    const pushPayload = "pushed-file-fixture-333";
    const pushBase64 = Buffer.from(pushPayload, "utf8").toString("base64");
    const pullPayload = "pulled-file-fixture-444";
    const pullBase64 = Buffer.from(pullPayload, "utf8").toString("base64");
    const intentExtraValue = "intent-extra-fixture-555";

    const h = createHarness({
      clipboardValue: clipReadValue,
      pullFilePayload: pullPayload,
      openIntentActivity: "com.example.app/.DeepLinkActivity",
    });

    const runner = await startLocalCodeRunner();
    const prevRunner = interactCodeRunner();
    registerInteractCodeRunner(runner.open);
    try {
      const runInteract = getInteractRunner(h.sessionId)!;
      const script = `
        await phone.open({ url: "myapp://detail", app: "com.example.app", extras: { note: ${JSON.stringify(intentExtraValue)} } });
        await phone.open("app://com.example.app");
        const beforeClip = await phone.clipboard.get();
        await phone.clipboard.set(${JSON.stringify(clipWriteValue)});
        const notifs = await phone.notifications.list({ app: "com.example.chat", replyableOnly: true });
        const pushed = await phone.files.push("/sdcard/Download/in.txt", ${JSON.stringify(pushBase64)});
        const pulled = await phone.files.pull("/sdcard/Download/out.txt");
        return { beforeClip, notifsCount: notifs.notifications.length, pushed, pulled };
      `;

      await runInteract(script, h.fakeAgentSession);

      expect(h.settled).toHaveLength(1);
      expect(h.settled[0]).toEqual({ status: "completed", message: "ran the script" });

      const answer = h.extractState.answer as {
        type: string;
        output: {
          beforeClip: string;
          notifsCount: number;
          pushed: { path: string; bytes: number };
          pulled: { path: string; contentBase64: string; bytes: number };
        };
      };
      expect(answer.type).toBe("code");
      expect(answer.output.beforeClip).toBe(clipReadValue);
      expect(answer.output.notifsCount).toBe(1);
      expect(answer.output.pushed).toEqual({
        path: "/sdcard/Download/in.txt",
        bytes: Buffer.byteLength(pushPayload, "utf8"),
      });
      expect(answer.output.pulled).toEqual({
        path: "/sdcard/Download/out.txt",
        contentBase64: pullBase64,
        bytes: Buffer.byteLength(pullPayload, "utf8"),
      });

      const expectedTools = [
        "phone_open",
        "phone_open",
        "phone_clipboard_get",
        "phone_clipboard_set",
        "phone_notifications_list",
        "phone_files_push",
        "phone_files_pull",
      ];
      expect(h.events).toHaveLength(expectedTools.length * 2);

      const parentCallId = h.events[0]!.data.parent_call_id;
      expect(typeof parentCallId).toBe("string");
      const parentId = typeof parentCallId === "string" ? parentCallId : "";
      expect(parentId.startsWith("interact-")).toBe(true);
      expect(h.invalidatedRunIds).toEqual([parentId, parentId]);

      for (let i = 0; i < expectedTools.length; i++) {
        const started = h.events[i * 2]!;
        const completed = h.events[i * 2 + 1]!;
        expect(started.type).toBe("action_started");
        expect(completed.type).toBe("action_completed");
        expect(started.data.tool).toBe(expectedTools[i]);
        expect(completed.data.tool).toBe(expectedTools[i]);
        expect(started.data.call_id).toBe(completed.data.call_id);
        expect(started.data.parent_call_id).toBe(parentCallId);
        expect(completed.data.parent_call_id).toBe(parentCallId);
        expect(started.data.model).toBeNull();
        expect(completed.data.model).toBeNull();
        expect(completed.data.is_error).toBe(false);
        expect(typeof completed.data.duration_ms).toBe("number");
        expect(completed.data.duration_ms as number).toBeGreaterThanOrEqual(0);
      }

      const serialized = JSON.stringify(h.events);
      expect(serialized).not.toContain(clipReadValue);
      expect(serialized).not.toContain(clipWriteValue);
      expect(serialized).not.toContain(pushPayload);
      expect(serialized).not.toContain(pushBase64);
      expect(serialized).not.toContain(pullPayload);
      expect(serialized).not.toContain(pullBase64);
      expect(serialized).not.toContain(intentExtraValue);
      expect(serialized).not.toContain("super-sensitive-notification-body");

      expect(h.events[5]!.data.result).toBe(
        `read clipboard (${Buffer.byteLength(clipReadValue, "utf8")} bytes)`,
      );
      expect(h.events[6]!.data.args).toEqual({ bytes: Buffer.byteLength(clipWriteValue, "utf8") });
      expect(h.events[7]!.data.result).toBe(
        `set clipboard (${Buffer.byteLength(clipWriteValue, "utf8")} bytes)`,
      );
      expect(h.events[9]!.data.result).toBe("listed 1 notification");
      expect(h.events[10]!.data.args).toEqual({
        path: "/sdcard/Download/in.txt",
        bytes: Buffer.byteLength(pushPayload, "utf8"),
      });
      expect(h.events[11]!.data.result).toBe(
        `pushed /sdcard/Download/in.txt (${Buffer.byteLength(pushPayload, "utf8")} bytes)`,
      );
      expect(h.events[12]!.data.args).toEqual({ path: "/sdcard/Download/out.txt" });
      expect(h.events[13]!.data.result).toBe(
        `pulled /sdcard/Download/out.txt (${Buffer.byteLength(pullPayload, "utf8")} bytes)`,
      );
    } finally {
      registerInteractCodeRunner(prevRunner);
      await runner.close();
    }
  });

  test("emits is_error: true on intercepted helper failure without leaking payload", async () => {
    const pushBody = "failed-push-fixture-666";
    const pushBase64 = Buffer.from(pushBody, "utf8").toString("base64");
    const h = createHarness({ failPushFileError: "disk full" });

    const runner = await startLocalCodeRunner();
    const prevRunner = interactCodeRunner();
    registerInteractCodeRunner(runner.open);
    try {
      const runInteract = getInteractRunner(h.sessionId)!;
      await runInteract(
        `await phone.files.push("/sdcard/Download/fail.txt", ${JSON.stringify(pushBase64)});`,
        h.fakeAgentSession,
      );

      expect(h.settled).toHaveLength(1);
      expect(h.settled[0]?.status).toBe("failed");
      expect(h.events).toHaveLength(2);
      expect(h.events[0]!.type).toBe("action_started");
      expect(h.events[0]!.data.tool).toBe("phone_files_push");
      expect(h.events[1]!.type).toBe("action_completed");
      expect(h.events[1]!.data.tool).toBe("phone_files_push");
      expect(h.events[1]!.data.is_error).toBe(true);
      expect(h.events[1]!.data.result as string).toContain("disk full");

      const serialized = JSON.stringify(h.events);
      expect(serialized).not.toContain(pushBody);
      expect(serialized).not.toContain(pushBase64);
    } finally {
      registerInteractCodeRunner(prevRunner);
      await runner.close();
    }
  });
});
