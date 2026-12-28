import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionToolContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type {
  CaptureOutcome,
  DeviceDriver,
  FrameOutcome,
  ScreenshotOutcome,
  StreamFrameRequest,
  VerbOutcome,
} from "@lusor/local/device-driver";
import type { StructuredNode } from "@lusor/format";
import { createInteractEngine } from "@lusor/local/interact-engine";
import type { ReadMode } from "@lusor/local/read-gate";
import { createDeviceRuns, type DeviceElement, type DeviceHooks } from "../src/extensions/device-tools.js";
import { createMobileUseExtension } from "../src/extensions/mobile-use/session.js";

type EventHandler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

const SIZE = { width: 393, height: 852 };
const PROGRESS = { cursor: { next: "inspect screen" }, list: [] };
const DONE_ARGS = {
  summary: "Checked settings screen.",
  kind: "action",
  title: "Settings check",
  rows: [{ step: "Check settings", result: "Checked", lusor_status: "succeeded" }],
  evidence: {
    objective_evidence: "Verified screen state",
    key_signals: ["Settings visible"],
  },
  progress: PROGRESS,
};
const IMAGE_CTX = { model: { input: ["text", "image"] } } as unknown as ExtensionToolContext;
const IOS_TREE = "[1] Button 'General' (20, 120, 353, 44)\n[2] StaticText 'Settings' (20, 60, 200, 36)";

function makePngBytes(width: number, height: number): Uint8Array {
  const buf = Buffer.alloc(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "latin1");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return new Uint8Array(buf);
}

const STREAM_PNG = makePngBytes(393, 852);

function makeAndroidNode(resourceId: string, text: string): StructuredNode & { package_name: string } {
  return {
    stable_id: resourceId,
    class_name: "android.widget.TextView",
    text,
    content_desc: "",
    resource_id: resourceId,
    package_name: "com.android.settings",
    depth: 0,
    visibility_pct: 100,
    bounds: { left: 20, top: 100, right: 400, bottom: 180 },
    flags: {
      clickable: true,
      enabled: true,
      focusable: true,
      focused: false,
      scrollable: false,
      checkable: false,
      checked: false,
      selected: false,
      long_clickable: false,
      password: false,
    },
  };
}

function waitAbortable(ms: number, signal?: AbortSignal): Promise<"aborted" | "timeout"> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve("aborted");
    const onAbort = () => {
      clearTimeout(timer);
      resolve("aborted");
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve("timeout");
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function makeDeviceHooks(opts: {
  stopSignal?: AbortSignal;
  readScreen?: (signal?: AbortSignal) => Promise<string | null>;
}): DeviceHooks {
  const engine = createInteractEngine<DeviceElement>({
    platform: "ios",
    readMode: "tree",
    size: () => SIZE,
    readScreen: async () => {
      throw new Error("unexpected engine read");
    },
    dispatch: async () => ({ ok: true }),
  });
  return {
    platform: "ios",
    sessionId: "sess-device-abort",
    readMode: "tree",
    egress: { project: (value) => value },
    size: () => SIZE,
    shot: async () => ({ error: "no screenshot" }),
    ask: async () => ({}),
    readTree: async () => ({ els: [], text: '{"title":"Settings"}' }),
    engine,
    openUrl: async () => ({ ok: false, text: "", details: {} }),
    backButton: () => null,
    progress: async () => {},
    mayContinue: () => true,
    foregroundApp: () => "com.apple.Preferences",
    foregroundNow: async () => "com.apple.Preferences",
    currentTree: () => "",
    ...(opts.stopSignal ? { stopSignal: opts.stopSignal } : {}),
    ...(opts.readScreen ? { readScreen: opts.readScreen } : {}),
  };
}

interface SessionHarnessOptions {
  platform: "ios" | "android";
  readMode?: ReadMode;
  sessionId?: string;
  stopSignal?: AbortSignal;
  dispatch?: (req: { verb: string; params: Record<string, unknown> }, signal?: AbortSignal) => Promise<VerbOutcome>;
  capture?: (signal?: AbortSignal) => Promise<CaptureOutcome>;
  streamFrame?: (signal?: AbortSignal, request?: StreamFrameRequest) => Promise<FrameOutcome>;
}

async function setupMobileSession(opts: SessionHarnessOptions) {
  const tools = new Map<string, ToolDefinition>();
  const handlers = new Map<string, EventHandler[]>();
  let activeTools = [
    "phone_snapshot",
    "phone_tap",
    "phone_swipe",
    "phone_screenshot",
    "screenshot",
    "check_image",
    "watch_video",
    "codemode",
    "done",
  ];
  const setActiveCalls: string[][] = [];
  let streamFrameCalls = 0;
  let getUiStateCalls = 0;
  let captureCalls = 0;

  let dispatchHandler: NonNullable<SessionHarnessOptions["dispatch"]> =
    opts.dispatch ??
    (async (req) => {
      if (req.verb === "get_ui_state") {
        return {
          answered: true,
          reply: {
            ok: true,
            capture: {
              a11y_tree: IOS_TREE,
              device_context: { screen_bounds: SIZE },
              phone_state: { packageName: "com.apple.Preferences" },
            },
          },
        };
      }
      return { answered: true, reply: { ok: true } };
    });

  let captureHandler: NonNullable<SessionHarnessOptions["capture"]> =
    opts.capture ??
    (async () => ({
      answered: true,
      reply: {
        nodes: [makeAndroidNode("com.android.settings:id/title", "Settings")],
        screen_dimensions: "1080x2400",
      },
    }));

  let streamHandler: NonNullable<SessionHarnessOptions["streamFrame"]> =
    opts.streamFrame ??
    (async () => ({
      answered: false,
      status: 404,
      body: "no_stream",
      reason: "never_started",
      miss: "no_stream",
    }));

  const pi = {
    on: (name: string, fn: EventHandler) => {
      const list = handlers.get(name) ?? [];
      list.push(fn);
      handlers.set(name, list);
    },
    registerTool: (def: ToolDefinition) => {
      tools.set(def.name, def);
    },
    appendEntry: () => undefined,
    getActiveTools: () => [...activeTools],
    setActiveTools: (next: string[]) => {
      setActiveCalls.push([...next]);
      activeTools = [...next];
    },
    setThinkingLevel: () => undefined,
  } as unknown as ExtensionAPI;

  const driver: DeviceDriver = {
    async dispatch(request, signal): Promise<VerbOutcome> {
      if (request.verb === "get_ui_state") getUiStateCalls++;
      return dispatchHandler({ verb: request.verb, params: request.params }, signal);
    },
    async capture(_request, signal) {
      captureCalls++;
      return captureHandler(signal);
    },
    async shell() {
      return { answered: true, reply: { status: "sent" } };
    },
    async takeScreenshot(): Promise<ScreenshotOutcome> {
      return { answered: false, status: 503, body: "unavailable" };
    },
    async latestScreenshot(): Promise<FrameOutcome> {
      return { answered: false, status: 404, body: "none" };
    },
    async streamFrame(request, signal): Promise<FrameOutcome> {
      streamFrameCalls++;
      return streamHandler(signal, request);
    },
    async deviceDetails() {
      return null;
    },
    async vaultCapability() {
      return null;
    },
    async foregroundApp() {
      return opts.platform === "ios"
        ? { bundleId: "com.apple.Preferences", name: "Settings" }
        : { bundleId: "com.android.settings", name: "Settings" };
    },
    async channelShell() {
      return { answered: true, reply: { success: true, output: "" } };
    },
    async clipboard() {
      return { answered: true, reply: { ok: true } };
    },
    async stopRecording() {
      return { ok: true, status: 200, reply: null };
    },
    async startRecording() {
      return { ok: true, status: 200, reply: null };
    },
    async holdSavedFrames() {
      return { ok: true, status: 200, reply: null };
    },
    async readScreen() {
      return { answered: false, status: 501, body: "unused" };
    },
  };

  const ext = createMobileUseExtension(
    {
      MOBILE_USE_PLATFORM: opts.platform,
      MOBILE_USE_OWN_ANDROID: opts.platform === "android" ? "1" : "0",
      MOBILE_USE_DEVICE_SHELL: "1",
      MOBILE_USE_DEVICE_ID: `dev-${opts.platform}`,
      MOBILE_USE_SESSION_ID: opts.sessionId ?? `sess-${opts.platform}`,
      MOBILE_USE_READ_MODE: opts.readMode ?? "hybrid",
      MOBILE_USE_ADB_POST_DELAY_MS: "0",
      MOBILE_USE_TASK: "Check settings",
    },
    {
      deviceDriver: driver,
      ...(opts.stopSignal ? { stopSignal: opts.stopSignal } : {}),
    },
  );
  await ext(pi);

  const emitToolCall = async (event: Record<string, unknown>, ctx: Record<string, unknown> = { abort: () => undefined }) => {
    for (const handler of handlers.get("tool_call") ?? []) {
      const res = await handler(event, ctx);
      if (res && typeof res === "object") return res;
    }
    return undefined;
  };

  const emitToolResult = async (event: {
    toolName: string;
    toolCallId: string;
    content: Array<{ type: "text"; text: string }>;
    details?: Record<string, unknown>;
    isError?: boolean;
    parentToolCallId?: string;
  }, ctx: Record<string, unknown> = { abort: () => undefined }) => {
    let current = { ...event };
    for (const handler of handlers.get("tool_result") ?? []) {
      const patch = await handler(current, ctx);
      if (patch && typeof patch === "object" && "content" in patch && Array.isArray(patch.content)) {
        current = { ...current, content: patch.content as Array<{ type: "text"; text: string }> };
      }
    }
    return current;
  };

  return {
    tools,
    setActiveCalls,
    getActiveTools: () => [...activeTools],
    counts: () => ({ streamFrameCalls, getUiStateCalls, captureCalls }),
    resetCounts: () => {
      streamFrameCalls = 0;
      getUiStateCalls = 0;
      captureCalls = 0;
    },
    setDispatch: (fn: typeof dispatchHandler) => {
      dispatchHandler = fn;
    },
    setCapture: (fn: typeof captureHandler) => {
      captureHandler = fn;
    },
    setStreamFrame: (fn: typeof streamHandler) => {
      streamHandler = fn;
    },
    emitToolCall,
    emitToolResult,
  };
}

describe("trailing screenForResult abort handling", () => {
  test("direct execute skips readScreen when caller signal or hooks.stopSignal is already aborted", async () => {
    let readCalls = 0;
    const stopAc = new AbortController();
    const runs = createDeviceRuns(
      makeDeviceHooks({
        stopSignal: stopAc.signal,
        readScreen: async () => {
          readCalls++;
          return '{"title":"After"}';
        },
      }),
    );

    const callerAc = new AbortController();
    const res1 = await runs.execute("call-1", undefined, callerAc.signal, IMAGE_CTX, async () => {
      callerAc.abort();
      return { text: "Swiped.", screen: true };
    });
    expect(readCalls).toBe(0);
    const text1 = (res1.content as Array<{ text?: string }>)[0]?.text ?? "";
    expect(text1).toBe("Swiped.");
    expect(text1).not.toContain("Screen after the call:");

    const res2 = await runs.execute("call-2", undefined, undefined, IMAGE_CTX, async () => {
      stopAc.abort();
      return { text: "Swiped.", screen: true };
    });
    expect(readCalls).toBe(0);
    const text2 = (res2.content as Array<{ text?: string }>)[0]?.text ?? "";
    expect(text2).toBe("Swiped.");
    expect(text2).not.toContain("Screen after the call:");
  });

  test("direct execute cancels an in-flight readScreen immediately when hooks.stopSignal or caller signal aborts", async () => {
    const stopAc = new AbortController();
    let seenSignal: AbortSignal | undefined;
    const runs = createDeviceRuns(
      makeDeviceHooks({
        stopSignal: stopAc.signal,
        readScreen: async (sig) => {
          seenSignal = sig;
          const outcome = await waitAbortable(5_000, sig);
          return outcome === "aborted" ? null : '{"title":"Late"}';
        },
      }),
    );

    const t0 = Date.now();
    const promise = runs.execute("call-stop", undefined, undefined, IMAGE_CTX, async () => {
      setTimeout(() => stopAc.abort(), 25);
      return { text: "Swiped.", screen: true };
    });
    const res = await promise;
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(250);
    expect(seenSignal?.aborted).toBe(true);
    const text = (res.content as Array<{ text?: string }>)[0]?.text ?? "";
    expect(text).toBe("Swiped.");
    expect(text).not.toContain("Screen after the call:");

    const callerAc = new AbortController();
    let seenCallerSig: AbortSignal | undefined;
    const runs2 = createDeviceRuns(
      makeDeviceHooks({
        readScreen: async (sig) => {
          seenCallerSig = sig;
          const outcome = await waitAbortable(5_000, sig);
          return outcome === "aborted" ? null : '{"title":"Late"}';
        },
      }),
    );
    const t1 = Date.now();
    const res2 = await runs2.execute("call-caller", undefined, callerAc.signal, IMAGE_CTX, async () => {
      setTimeout(() => callerAc.abort(), 25);
      return { text: "Tapped.", screen: true };
    });
    const elapsed2 = Date.now() - t1;

    expect(elapsed2).toBeLessThan(250);
    expect(seenCallerSig?.aborted).toBe(true);
    expect((res2.content as Array<{ text?: string }>)[0]?.text).toBe("Tapped.");
  });

  test("codemode runs.end skips or immediately cancels trailing readScreen on abort", async () => {
    let readCalls = 0;
    const stopAc = new AbortController();
    const runs = createDeviceRuns(
      makeDeviceHooks({
        stopSignal: stopAc.signal,
        readScreen: async (sig) => {
          readCalls++;
          const outcome = await waitAbortable(5_000, sig);
          return outcome === "aborted" ? null : '{"title":"Late"}';
        },
      }),
    );

    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    expect(runs.begin("cm-1")).toBe(true);
    const skipped = await runs.end("cm-1", true, alreadyAborted.signal);
    expect(skipped.screen).toBeNull();
    expect(readCalls).toBe(0);

    expect(runs.begin("cm-2")).toBe(true);
    setTimeout(() => stopAc.abort(), 25);
    const t0 = Date.now();
    const cancelled = await runs.end("cm-2", true);
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(250);
    expect(cancelled.screen).toBeNull();
    expect(readCalls).toBe(1);
  });

  test("iOS session cancels in-flight trailing get_ui_state immediately when stopForStream fires during direct action and codemode tool_result", async () => {
    let uiStarted!: () => void;
    let uiSignal: AbortSignal | undefined;
    const uiStartedPromise = new Promise<void>((resolve) => {
      uiStarted = resolve;
    });

    const hybridStop = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-hybrid-stop-cancel",
      dispatch: async (req, signal) => {
        if (req.verb === "get_ui_state") {
          if (req.params.both === true) {
            return { answered: true, reply: { ok: true, capture: { a11y_tree: "" } } };
          }
          uiSignal = signal;
          uiStarted();
          await waitAbortable(5_000, signal);
          return { answered: false, status: 0, error: "aborted" };
        }
        return { answered: true, reply: { ok: true } };
      },
    });

    const hybridSwipe = hybridStop.tools.get("phone_swipe")!;
    const hybridShot = hybridStop.tools.get("screenshot")!;
    expect(hybridSwipe).toBeDefined();
    expect(hybridShot).toBeDefined();

    const swipePromise = hybridSwipe.execute(
      "swipe-1",
      { startX: 200, startY: 600, endX: 200, endY: 200, progress: PROGRESS },
      undefined,
      undefined,
      IMAGE_CTX,
    );

    await uiStartedPromise;
    const tCancel = Date.now();
    await hybridShot.execute("shot-stop", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);

    await expect(swipePromise).rejects.toThrow(/stopped/i);
    expect(Date.now() - tCancel).toBeLessThan(250);
    expect(uiSignal?.aborted).toBe(true);

    hybridStop.resetCounts();
    await hybridStop.emitToolCall({ toolName: "codemode", toolCallId: "cm-after-stop", input: { code: "" } });
    const cmRes = await hybridStop.emitToolResult({
      toolName: "codemode",
      toolCallId: "cm-after-stop",
      content: [{ type: "text", text: "ok" }],
    });
    expect(hybridStop.counts().getUiStateCalls).toBe(0);
    expect(cmRes.content.map((c) => c.text).join("\n")).not.toContain("Screen after the script:");
  });

  test("codemode tool_result cancels an in-flight trailing get_ui_state when run stopSignal aborts", async () => {
    const stopAc = new AbortController();
    let uiStarted!: () => void;
    let uiSignal: AbortSignal | undefined;
    const uiStartedPromise = new Promise<void>((resolve) => {
      uiStarted = resolve;
    });

    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-codemode-stop",
      stopSignal: stopAc.signal,
      dispatch: async (req, signal) => {
        if (req.verb === "get_ui_state") {
          if (req.params.both !== true) {
            uiSignal = signal;
            uiStarted();
          }
          await waitAbortable(5_000, signal);
          return { answered: false, status: 0, error: "aborted" };
        }
        return { answered: true, reply: { ok: true } };
      },
    });

    await harness.emitToolCall({ toolName: "codemode", toolCallId: "cm-inflight", input: { code: "" } });
    const t0 = Date.now();
    const endPromise = harness.emitToolResult({
      toolName: "codemode",
      toolCallId: "cm-inflight",
      content: [{ type: "text", text: "ok" }],
    });

    await uiStartedPromise;
    stopAc.abort();
    const res = await endPromise;
    const elapsed = Date.now() - t0;

    expect(elapsed).toBeLessThan(250);
    expect(uiSignal?.aborted).toBe(true);
    expect(res.content.map((c) => c.text).join("\n")).not.toContain("Screen after the script:");
  });

  test("codemode tool_result cancels an in-flight trailing get_ui_state immediately when stopForStream fires", async () => {
    let uiStarted!: () => void;
    let uiSignal: AbortSignal | undefined;
    const uiStartedPromise = new Promise<void>((resolve) => {
      uiStarted = resolve;
    });

    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-codemode-stream-stop",
      dispatch: async (req, signal) => {
        if (req.verb === "get_ui_state") {
          if (req.params.both === true) {
            return { answered: true, reply: { ok: true, capture: { a11y_tree: "" } } };
          }
          uiSignal = signal;
          uiStarted();
          await waitAbortable(5_000, signal);
          return { answered: false, status: 0, error: "aborted" };
        }
        return { answered: true, reply: { ok: true } };
      },
    });

    await harness.emitToolCall({ toolName: "codemode", toolCallId: "cm-stream-stop", input: { code: "" } });
    const endPromise = harness.emitToolResult({
      toolName: "codemode",
      toolCallId: "cm-stream-stop",
      content: [{ type: "text", text: "ok" }],
    });

    await uiStartedPromise;
    const tCancel = Date.now();
    await harness.tools.get("screenshot")!.execute("shot-trigger-stop", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);

    const res = await endPromise;
    expect(Date.now() - tCancel).toBeLessThan(250);
    expect(uiSignal?.aborted).toBe(true);
    expect(res.content.map((c) => c.text).join("\n")).not.toContain("Screen after the script:");
  });
});

describe("aborted never_started treeAnswers probe stream-miss accounting", () => {
  test("iOS hybrid preserves noteStreamMiss when outer signal aborts during treeAnswers(signal) without stopping prematurely", async () => {
    let probeStarted!: () => void;
    const probeStartedPromise = new Promise<void>((resolve) => {
      probeStarted = resolve;
    });

    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-probe-abort",
      dispatch: async (req, signal) => {
        if (req.verb === "get_ui_state") {
          probeStarted();
          await waitAbortable(5_000, signal);
          return { answered: false, status: 0, error: "aborted" };
        }
        return { answered: true, reply: { ok: true } };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;
    const ac = new AbortController();

    const shotPromise = screenshotTool.execute("shot-1", { progress: PROGRESS }, ac.signal, undefined, IMAGE_CTX);
    await probeStartedPromise;
    ac.abort();
    await shotPromise;

    expect(harness.setActiveCalls).toHaveLength(0);
    expect(harness.getActiveTools()).toContain("phone_screenshot");

    harness.resetCounts();
    harness.setDispatch(async (req) => {
      if (req.verb === "get_ui_state") {
        return { answered: true, reply: { ok: true, capture: { a11y_tree: "" } } };
      }
      return { answered: true, reply: { ok: true } };
    });

    const doneRes = await doneTool.execute("done-1", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBeGreaterThanOrEqual(1);
    expect(doneRes.details).toMatchObject({ ok: false, reason: "stream_unavailable" });
  });

  test("iOS hybrid allows done() when stream recovers on streamStillDown after an aborted treeAnswers probe", async () => {
    let probeStarted!: () => void;
    const probeStartedPromise = new Promise<void>((resolve) => {
      probeStarted = resolve;
    });

    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-probe-recover",
      dispatch: async (req, signal) => {
        if (req.verb === "get_ui_state") {
          probeStarted();
          await waitAbortable(5_000, signal);
          return { answered: false, status: 0, error: "aborted" };
        }
        return { answered: true, reply: { ok: true } };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;
    const ac = new AbortController();

    const shotPromise = screenshotTool.execute("shot-1", { progress: PROGRESS }, ac.signal, undefined, IMAGE_CTX);
    await probeStartedPromise;
    ac.abort();
    await shotPromise;

    harness.resetCounts();
    harness.setStreamFrame(async () => ({
      answered: true,
      reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: Date.now() },
    }));

    const doneRes = await doneTool.execute("done-recover", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(1);
    expect(doneRes.details).toMatchObject({ accepted: true });
  });

  test("own_android hybrid preserves noteStreamMiss when outer signal aborts during never_started treeAnswers probe", async () => {
    let probeStarted!: () => void;
    const probeStartedPromise = new Promise<void>((resolve) => {
      probeStarted = resolve;
    });

    const harness = await setupMobileSession({
      platform: "android",
      readMode: "hybrid",
      sessionId: "sess-android-probe-abort",
      capture: async (signal) => {
        probeStarted();
        await waitAbortable(5_000, signal);
        return { answered: false, status: 0, error: "aborted" };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;
    const ac = new AbortController();

    const shotPromise = screenshotTool.execute("shot-android-1", { progress: PROGRESS }, ac.signal, undefined, IMAGE_CTX);
    await probeStartedPromise;
    ac.abort();
    await shotPromise;

    expect(harness.setActiveCalls).toHaveLength(0);

    harness.resetCounts();
    harness.setCapture(async () => ({ answered: false, status: 503, error: "capture unavailable" }));

    const doneRes = await doneTool.execute("done-android-1", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBeGreaterThanOrEqual(1);
    expect(doneRes.details).toMatchObject({ ok: false, reason: "stream_unavailable" });
  });

  test("does not count a stream miss when stream_frame itself fails because caller signal already aborted", async () => {
    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-frame-aborted",
      streamFrame: async (signal) => {
        await waitAbortable(5_000, signal);
        return {
          answered: false,
          status: 404,
          body: "no_stream",
          reason: "never_started",
          miss: "no_stream",
        };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);

    await screenshotTool.execute("shot-aborted-frame", { progress: PROGRESS }, ac.signal, undefined, IMAGE_CTX);

    expect(harness.counts().getUiStateCalls).toBe(0);

    harness.resetCounts();
    const doneRes = await doneTool.execute("done-clean", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(0);
    expect(doneRes.details).toMatchObject({ accepted: true });
  });

  test("preserves non-aborted iOS never_started downgrade when treeAnswers succeeds", async () => {
    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-downgrade-ok",
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;

    await screenshotTool.execute("shot-downgrade", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(harness.setActiveCalls).toHaveLength(1);
    expect(harness.getActiveTools()).not.toContain("phone_screenshot");

    harness.resetCounts();
    const doneRes = await doneTool.execute("done-after-downgrade", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(0);
    expect(doneRes.details).toMatchObject({ accepted: true });
  });
});

describe("never_started streamFrame re-probe before stopping or downgrading", () => {
  test("iOS hybrid 404 no_stream + failed treeAnswers adopts live frame from re-probe without stopping", async () => {
    const settleArgs: Array<boolean | undefined> = [];
    let call = 0;
    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-reprobe-live-no-tree",
      dispatch: async (req) => {
        if (req.verb === "get_ui_state") {
          return { answered: false, status: 504, error: "timeout" };
        }
        return { answered: true, reply: { ok: true } };
      },
      streamFrame: async (_signal, request) => {
        call++;
        settleArgs.push(request?.settle);
        if (call === 1) {
          return {
            answered: false,
            status: 404,
            body: "no_stream",
            reason: "never_started",
            miss: "no_stream",
          };
        }
        return {
          answered: true,
          reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: Date.now() },
        };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;

    const shotRes = await screenshotTool.execute("shot-reprobe-live", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(2);
    expect(settleArgs).toEqual([true, false]);
    expect(shotRes.details).toMatchObject({ ok: true, has_image: true });
    expect(shotRes.content).toContainEqual({
      type: "image",
      data: Buffer.from(STREAM_PNG).toString("base64"),
      mimeType: "image/png",
    });
    expect(harness.setActiveCalls).toHaveLength(0);
    expect(harness.getActiveTools()).toContain("phone_screenshot");

    harness.resetCounts();
    const doneRes = await doneTool.execute("done-after-reprobe", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(0);
    expect(doneRes.details).toMatchObject({ accepted: true });
  });

  test("iOS hybrid 404 no_stream + succeeding treeAnswers adopts live frame from re-probe without tree downgrade", async () => {
    let treeDone = false;
    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-reprobe-live-with-tree",
      dispatch: async (req) => {
        if (req.verb === "get_ui_state") {
          treeDone = true;
          return {
            answered: true,
            reply: {
              ok: true,
              capture: {
                a11y_tree: IOS_TREE,
                device_context: { screen_bounds: SIZE },
                phone_state: { packageName: "com.apple.Preferences" },
              },
            },
          };
        }
        return { answered: true, reply: { ok: true } };
      },
      streamFrame: async () => {
        if (!treeDone) {
          return {
            answered: false,
            status: 404,
            body: "no_stream",
            reason: "never_started",
            miss: "no_stream",
          };
        }
        return {
          answered: true,
          reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: Date.now() },
        };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;

    const shotRes = await screenshotTool.execute("shot-reprobe-tree", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBeGreaterThanOrEqual(2);
    expect(harness.counts().getUiStateCalls).toBe(1);
    expect(shotRes.details).toMatchObject({ ok: true, has_image: true });
    expect(harness.setActiveCalls).toHaveLength(0);
    expect(harness.getActiveTools()).toContain("phone_screenshot");

    harness.resetCounts();
    const nextShot = await screenshotTool.execute("shot-after-reprobe", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(1);
    expect(nextShot.details).toMatchObject({ ok: true, has_image: true });
  });

  test("iOS hybrid 404 no_stream + failed treeAnswers with 409 decoding re-probe retries instead of firing ios_never_started", async () => {
    let call = 0;
    const harness = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-reprobe-decoding",
      dispatch: async (req) => {
        if (req.verb === "get_ui_state") {
          return { answered: false, status: 504, error: "timeout" };
        }
        return { answered: true, reply: { ok: true } };
      },
      streamFrame: async () => {
        call++;
        if (call === 1) {
          return {
            answered: false,
            status: 404,
            body: "no_stream",
            reason: "never_started",
            miss: "no_stream",
          };
        }
        if (call === 2) {
          return {
            answered: false,
            status: 409,
            body: "decoding",
            reason: "unsettled",
            miss: "decoding",
          };
        }
        return {
          answered: true,
          reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: Date.now() },
        };
      },
    });

    const screenshotTool = harness.tools.get("screenshot")!;
    const doneTool = harness.tools.get("done")!;

    const shotRes = await screenshotTool.execute("shot-reprobe-decoding", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(3);
    expect(shotRes.details).toMatchObject({ ok: true, has_image: true });
    expect(harness.setActiveCalls).toHaveLength(0);
    expect(harness.getActiveTools()).toContain("phone_screenshot");

    harness.resetCounts();
    const doneRes = await doneTool.execute("done-after-decoding", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(harness.counts().streamFrameCalls).toBe(0);
    expect(doneRes.details).toMatchObject({ accepted: true });
  });

  test("409 stream_refused skips re-probe and downgrades or stops on 1 streamFrame call", async () => {
    const refused: FrameOutcome = {
      answered: false,
      status: 409,
      body: "stream_refused",
      reason: "never_started",
      miss: "stream_refused",
    };

    const androidWithTree = await setupMobileSession({
      platform: "android",
      readMode: "hybrid",
      sessionId: "sess-android-refused-tree",
      streamFrame: async () => refused,
    });
    await androidWithTree.tools.get("screenshot")!.execute("shot-android-refused-tree", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(androidWithTree.counts().streamFrameCalls).toBe(1);
    expect(androidWithTree.setActiveCalls).toHaveLength(1);
    expect(androidWithTree.getActiveTools()).not.toContain("phone_screenshot");

    const iosWithoutTree = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-refused-stop",
      dispatch: async (req) => {
        if (req.verb === "get_ui_state") {
          return { answered: false, status: 504, error: "timeout" };
        }
        return { answered: true, reply: { ok: true } };
      },
      streamFrame: async () => refused,
    });
    await iosWithoutTree.tools.get("screenshot")!.execute("shot-refused-stop", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(iosWithoutTree.counts().streamFrameCalls).toBe(1);
    expect(iosWithoutTree.setActiveCalls).toHaveLength(0);

    iosWithoutTree.resetCounts();
    const doneRes = await iosWithoutTree.tools.get("done")!.execute("done-refused-stop", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(iosWithoutTree.counts().streamFrameCalls).toBe(0);
    expect(doneRes.details).toMatchObject({ ok: false, reason: "stream_unavailable" });
    expect((doneRes.content[0] as { text?: string })?.text).toContain("iPhone's screen stream");
  });

  test("repeated 404 no_stream with failed treeAnswers triggers IOS_NO_STREAM_STOP and aborted re-probe preserves stream-miss accounting", async () => {
    const repeated = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-repeated-no-stream",
      dispatch: async (req) => {
        if (req.verb === "get_ui_state") {
          return { answered: false, status: 504, error: "timeout" };
        }
        return { answered: true, reply: { ok: true } };
      },
    });

    await repeated.tools.get("screenshot")!.execute("shot-repeated", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(repeated.counts().streamFrameCalls).toBe(2);
    expect(repeated.setActiveCalls).toHaveLength(0);

    repeated.resetCounts();
    const repeatedDone = await repeated.tools.get("done")!.execute("done-repeated", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(repeated.counts().streamFrameCalls).toBe(0);
    expect(repeatedDone.details).toMatchObject({ ok: false, reason: "stream_unavailable" });
    expect((repeatedDone.content[0] as { text?: string })?.text).toContain("iPhone's screen stream");

    let reprobeStarted!: () => void;
    const reprobeStartedPromise = new Promise<void>((resolve) => {
      reprobeStarted = resolve;
    });
    let call = 0;
    const abortedReprobe = await setupMobileSession({
      platform: "ios",
      readMode: "hybrid",
      sessionId: "sess-ios-aborted-reprobe",
      dispatch: async (req) => {
        if (req.verb === "get_ui_state") {
          return { answered: false, status: 504, error: "timeout" };
        }
        return { answered: true, reply: { ok: true } };
      },
      streamFrame: async (signal) => {
        call++;
        if (call === 1) {
          return {
            answered: false,
            status: 404,
            body: "no_stream",
            reason: "never_started",
            miss: "no_stream",
          };
        }
        if (call === 2) {
          reprobeStarted();
          await waitAbortable(5_000, signal);
          throw new DOMException("Aborted", "AbortError");
        }
        return {
          answered: false,
          status: 404,
          body: "no_stream",
          reason: "never_started",
          miss: "no_stream",
        };
      },
    });

    const ac = new AbortController();
    const shotPromise = abortedReprobe.tools.get("screenshot")!.execute("shot-abort-reprobe", { progress: PROGRESS }, ac.signal, undefined, IMAGE_CTX);
    await reprobeStartedPromise;
    ac.abort();
    await shotPromise;

    expect(abortedReprobe.counts().streamFrameCalls).toBe(2);
    expect(abortedReprobe.setActiveCalls).toHaveLength(0);
    expect(abortedReprobe.getActiveTools()).toContain("phone_screenshot");

    abortedReprobe.resetCounts();
    const abortedDone = await abortedReprobe.tools.get("done")!.execute("done-after-aborted-reprobe", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(abortedReprobe.counts().streamFrameCalls).toBeGreaterThanOrEqual(1);
    expect(abortedDone.details).toMatchObject({ ok: false, reason: "stream_unavailable" });
  });
});
