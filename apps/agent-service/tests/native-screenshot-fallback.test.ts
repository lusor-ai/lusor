import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionToolContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type {
  CaptureOutcome,
  DeviceDriver,
  FrameOutcome,
  ScreenshotOutcome,
  ScreenshotRequest,
  StreamFrameRequest,
  VerbOutcome,
} from "@lusor/local/device-driver";
import type { StructuredNode } from "@lusor/format";
import { TREE_READS_NO_PICTURE, type ReadMode } from "@lusor/local/read-gate";
import { registerImageCheck } from "../src/extensions/mobile-use/image-check.js";
import { createScreenReads, isScreenLockedError, ScreenLockedError } from "../src/extensions/mobile-use/screen.js";
import { createMobileUseExtension, type MobileSession } from "../src/extensions/mobile-use/session.js";
import { createReadPolicy } from "../src/read-policy.js";
import { createGuardedScreenDriver, PHONE_LOCKED } from "../src/screen-guard.js";
import { registerScreenReaderProvider, type ScreenReaderProvider } from "../src/screen-reader.js";

function makePngBytes(width: number, height: number): Uint8Array {
  const buf = Buffer.alloc(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "latin1");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return new Uint8Array(buf);
}

const STREAM_PNG = makePngBytes(540, 1200);
const STREAM_PNG_B64 = Buffer.from(STREAM_PNG).toString("base64");
const NATIVE_PNG = makePngBytes(393, 852);
const NATIVE_PNG_B64 = Buffer.from(NATIVE_PNG).toString("base64");
const IMAGE_CTX = { model: { input: ["text", "image"] } } as unknown as ExtensionToolContext;
const PROGRESS = { cursor: { next: "inspect screen" }, list: [] };
const DONE_ARGS = {
  summary: "Verified screen state.",
  kind: "action",
  title: "Screen check",
  rows: [{ step: "Read screen", result: "Done", lusor_status: "succeeded" }],
  evidence: {
    objective_evidence: "Observed screen capture",
    key_signals: ["Capture returned"],
  },
  progress: PROGRESS,
};
const IOS_TREE = "[1] Button 'General' (20, 120, 353, 44)\n[2] StaticText 'Settings' (20, 60, 200, 36)";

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

interface SessionHarnessOptions {
  platform: "android" | "ios";
  readMode?: ReadMode;
  sessionId?: string;
  dispatch?: (req: { verb: string; params: Record<string, unknown> }, signal?: AbortSignal) => Promise<VerbOutcome>;
  capture?: (signal?: AbortSignal) => Promise<CaptureOutcome>;
  streamFrame?: (request: StreamFrameRequest, signal?: AbortSignal) => Promise<FrameOutcome>;
  takeScreenshot?: (request: ScreenshotRequest, signal?: AbortSignal) => Promise<ScreenshotOutcome>;
  latestScreenshot?: (signal?: AbortSignal) => Promise<FrameOutcome>;
}

async function setupSession(opts: SessionHarnessOptions) {
  const tools = new Map<string, ToolDefinition>();
  let activeTools = [
    "phone_snapshot",
    "phone_screenshot",
    "screenshot",
    "check_image",
    "watch_video",
    "done",
  ];
  const setActiveCalls: string[][] = [];
  const takeScreenshotRequests: ScreenshotRequest[] = [];
  let streamFrameCalls = 0;
  let takeScreenshotCalls = 0;
  let latestScreenshotCalls = 0;

  let streamHandler: NonNullable<SessionHarnessOptions["streamFrame"]> =
    opts.streamFrame ??
    (async () => ({
      answered: true,
      reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: Date.now() },
    }));
  let takeHandler: NonNullable<SessionHarnessOptions["takeScreenshot"]> =
    opts.takeScreenshot ?? (async () => ({ answered: false, status: 503, body: "unavailable" }));
  let latestHandler: NonNullable<SessionHarnessOptions["latestScreenshot"]> =
    opts.latestScreenshot ?? (async () => ({ answered: false, status: 404, body: "none" }));

  const pi = {
    on: () => undefined,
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
      if (opts.dispatch) return opts.dispatch({ verb: request.verb, params: request.params }, signal);
      if (request.verb === "get_ui_state") {
        return {
          answered: true,
          reply: {
            ok: true,
            capture: {
              a11y_tree: IOS_TREE,
              device_context: { screen_bounds: { width: 393, height: 852 } },
              phone_state: { packageName: "com.apple.Preferences" },
            },
          },
        };
      }
      return { answered: true, reply: { ok: true } };
    },
    async capture(_request, signal) {
      if (opts.capture) return opts.capture(signal);
      return {
        answered: true,
        reply: {
          nodes: [makeAndroidNode("com.android.settings:id/title", "Settings")],
          screen_dimensions: "1080x2400",
        },
      };
    },
    async shell() {
      return { answered: true, reply: { status: "sent" } };
    },
    async takeScreenshot(request, signal) {
      takeScreenshotCalls++;
      takeScreenshotRequests.push(request);
      return takeHandler(request, signal);
    },
    async latestScreenshot(signal) {
      latestScreenshotCalls++;
      return latestHandler(signal);
    },
    async streamFrame(request, signal) {
      streamFrameCalls++;
      return streamHandler(request, signal);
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
      MOBILE_USE_DEVICE_ID: `dev-native-${opts.platform}`,
      MOBILE_USE_SESSION_ID: opts.sessionId ?? `sess-native-${opts.platform}`,
      MOBILE_USE_READ_MODE: opts.readMode ?? "hybrid",
      MOBILE_USE_ADB_POST_DELAY_MS: "0",
      MOBILE_USE_TASK: "Inspect screen",
    },
    { deviceDriver: driver },
  );
  await ext(pi);

  return {
    tools,
    setActiveCalls,
    getActiveTools: () => [...activeTools],
    takeScreenshotRequests,
    counts: () => ({ streamFrameCalls, takeScreenshotCalls, latestScreenshotCalls }),
    resetCounts: () => {
      streamFrameCalls = 0;
      takeScreenshotCalls = 0;
      latestScreenshotCalls = 0;
      takeScreenshotRequests.length = 0;
    },
    setStreamFrame: (fn: NonNullable<SessionHarnessOptions["streamFrame"]>) => {
      streamHandler = fn;
    },
    setTakeScreenshot: (fn: NonNullable<SessionHarnessOptions["takeScreenshot"]>) => {
      takeHandler = fn;
    },
    setLatestScreenshot: (fn: NonNullable<SessionHarnessOptions["latestScreenshot"]>) => {
      latestHandler = fn;
    },
  };
}

interface ScreenHarnessOptions {
  platform: "android" | "ios";
  readMode?: ReadMode;
  dynamicReadMode?: (op: string) => ReadMode;
  blocked?: boolean;
  deviceless?: boolean;
  streamFrame?: (request: StreamFrameRequest, signal?: AbortSignal) => Promise<FrameOutcome>;
  takeScreenshot?: (request: ScreenshotRequest, signal?: AbortSignal) => Promise<ScreenshotOutcome>;
  latestScreenshot?: (signal?: AbortSignal) => Promise<FrameOutcome>;
}

function makeScreenHarness(opts: ScreenHarnessOptions) {
  let blocked = opts.blocked ?? false;
  let picturesGone = false;
  let streamStop: { readonly code: "stream_unavailable"; readonly message: string } | undefined;
  let streamFrameCalls = 0;
  let takeScreenshotCalls = 0;
  let latestScreenshotCalls = 0;
  let streamPicturesGoneCalls = 0;
  let stopForStreamCalls = 0;
  let noteStreamFrameCalls = 0;
  let noteStreamMissCalls = 0;
  const takeScreenshotRequests: ScreenshotRequest[] = [];
  const infoLogs: string[] = [];

  const readPolicy = createReadPolicy(opts.readMode ?? "hybrid", opts.platform, false, {
    actions: () => 0,
    foregroundApp: async () => null,
  });

  const rawDriver: DeviceDriver = {
    async dispatch() {
      return { answered: true, reply: { ok: true } };
    },
    async capture() {
      return { answered: false, status: 501, error: "unused" };
    },
    async shell() {
      return { answered: false, status: 501, error: "unused" };
    },
    async takeScreenshot(request, signal) {
      takeScreenshotCalls++;
      takeScreenshotRequests.push(request);
      if (opts.takeScreenshot) return opts.takeScreenshot(request, signal);
      return { answered: false, status: 503, body: "unavailable" };
    },
    async latestScreenshot(signal) {
      latestScreenshotCalls++;
      if (opts.latestScreenshot) return opts.latestScreenshot(signal);
      return { answered: false, status: 404, body: "none" };
    },
    async streamFrame(request, signal) {
      streamFrameCalls++;
      if (opts.streamFrame) return opts.streamFrame(request, signal);
      return { answered: false, status: 404, body: "no_stream", reason: "never_started", miss: "no_stream" };
    },
    async deviceDetails() {
      return null;
    },
    async vaultCapability() {
      return null;
    },
    async foregroundApp() {
      return null;
    },
    async channelShell() {
      return { answered: false, status: 501, error: "unused" };
    },
    async clipboard() {
      return { answered: false, status: 501, body: "unused" };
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

  const driver = createGuardedScreenDriver(rawDriver, {
    platform: opts.platform,
    sessionId: "sess-screen-unit",
    ownAndroid: opts.platform === "android",
    deviceShell: false,
    mechanicalRun: false,
    byokVision: false,
    byokScreen: false,
    readModeFor: (read) => (opts.dynamicReadMode ? opts.dynamicReadMode(read.op) : readPolicy.modeNow()),
    baseReadMode: () => readPolicy.base,
    onRead: () => {},
    screenshotsBlocked: () => blocked,
    isCurrentScreenSystemUi: () => false,
    foregroundNow: async () => "",
    askForeground: async () => null,
    knownApp: () => "",
    hasTaskApp: () => false,
    maybeAcceptTaskStartApp: () => {},
    reopenApp: () => "",
    sendGateActive: () => false,
    currentToolCallId: () => undefined,
    sendLike: () => null,
    refuseByokSend: async () => "",
    hostedSendGate: async () => null,
    noteDeviceAnswer: () => {},
  });

  const mobile = {
    config: {
      platform: opts.platform,
      own_android: opts.platform === "android",
      deviceless: opts.deviceless ?? false,
      device_shell: false,
      session_id: "sess-screen-unit",
      workspace_id: "ws-unit",
    },
    screenshotsBlocked: () => blocked,
    registerToolMU: () => {},
    processProgressField: async () => {},
    readMode: opts.readMode ?? "hybrid",
    screenshotExposureResult: () => ({ content: [{ type: "text", text: "blocked" }], details: { error: true } }),
    readPolicy,
    allocateReplayStepIndex: () => 0,
    withMaybeCapture: async (_c: unknown, _s: unknown, text: string, details: Record<string, unknown>) => ({
      content: [{ type: "text", text }],
      details,
    }),
    offerScreenshot: () => {},
    noteStreamFrame: () => {
      noteStreamFrameCalls++;
    },
    servedFromTree: () => false,
    noteStreamMiss: () => {
      noteStreamMissCalls++;
      return undefined;
    },
    driver,
    SEND_CACHE_MAX_AGE_MS: 1500,
    STREAM_CAPTURE_TIMEOUT_MS: 5_000,
    console: {
      log: () => {},
      info: (...args: unknown[]) => infoLogs.push(args.map(String).join(" ")),
      warn: () => {},
      error: () => {},
    },
    egress: { project: (v: string) => v, scrub: (v: string) => v, hasSecret: () => false },
    streamPicturesGone: () => {
      streamPicturesGoneCalls++;
      picturesGone = true;
    },
    mechanicalRun: false,
    treeAnswers: async () => false,
    stopForStream: () => {
      stopForStreamCalls++;
      streamStop = { code: "stream_unavailable", message: "stopped" };
    },
    IOS_NO_STREAM_STOP: { code: "stream_unavailable", message: "ios stopped" },
    DEVICE_REPLY_CEILING_MS: 5_000,
    stopSignal: undefined,
    aiBilled: false,
    knownApp: () => "",
    sessionCheckerProblem: () => "no checker",
    jevAskEgress: async () => ({}),
    onJudgeUsage: () => {},
    deviceDriver: undefined,
    byokRead: null,
    popupAnswers: {},
    noteRepeatScreenRead: () => {},
    noteCaptureForSaveHold: async () => {},
    elementsShowRegisteredValue: () => false,
    SCREEN_READ_FAILED_TEXT: "read failed",
    byokScreen: false,
    a11yEngine: false,
    captureUiViaSidecar: async () => ({ ok: false, error: "unused" }),
    dispatchTypedVerb: async () => ({ ok: false }),
    textTargetParams: () => ({}),
    commitCaptureSideEffects: async () => {},
    sleepWithAbort: async () => true,
    deviceMutationSeq: 0,
    deviceMutationAtMs: 0,
    lastInputAckAtMs: 0,
    pictureMissed: false,
    get picturesGone() { return picturesGone; },
    get streamStop() { return streamStop; },
  } as unknown as MobileSession;

  const screen = createScreenReads(mobile);

  return {
    screen,
    mobile,
    setBlocked: (value: boolean) => {
      blocked = value;
    },
    bumpMutationSeq: () => {
      mobile.deviceMutationSeq++;
      mobile.deviceMutationAtMs = Date.now();
    },
    counts: () => ({
      streamFrameCalls,
      takeScreenshotCalls,
      latestScreenshotCalls,
      streamPicturesGoneCalls,
      stopForStreamCalls,
      noteStreamFrameCalls,
      noteStreamMissCalls,
    }),
    takeScreenshotRequests,
    infoLogs,
  };
}

describe("captureFrame guarded native take_screenshot fallback", () => {
  test("healthy stream_frame invokes zero take_screenshot calls on Android and iOS", async () => {
    for (const platform of ["android", "ios"] as const) {
      const harness = await setupSession({
        platform,
        sessionId: `sess-healthy-${platform}`,
        takeScreenshot: async () => ({
          answered: true,
          reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
        }),
      });

      const res = await harness.tools.get("screenshot")!.execute("shot-ok", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
      expect(res.details).toMatchObject({ ok: true, has_image: true });
      expect(res.content).toContainEqual({ type: "image", data: STREAM_PNG_B64, mimeType: "image/png" });
      expect(harness.counts()).toEqual({
        streamFrameCalls: 1,
        takeScreenshotCalls: 0,
        latestScreenshotCalls: 0,
      });
    }
  });

  test("stream_frame failures (404 no_stream, 409 decoding, 409 stream_refused) fall back to take_screenshot without streamPicturesGone or stopForStream", async () => {
    const failures: Array<{ name: string; outcome: FrameOutcome }> = [
      { name: "404 no_stream", outcome: { answered: false, status: 404, body: "no_stream", reason: "never_started", miss: "no_stream" } },
      { name: "409 decoding", outcome: { answered: false, status: 409, body: "decoding", reason: "unsettled", miss: "decoding" } },
      { name: "409 stream_refused", outcome: { answered: false, status: 409, body: "stream_refused", reason: "never_started", miss: "stream_refused" } },
    ];

    for (const platform of ["android", "ios"] as const) {
      for (const failure of failures) {
        const harness = await setupSession({
          platform,
          sessionId: `sess-fallback-${platform}-${failure.name.replace(/\s+/g, "-")}`,
          dispatch: async (req) =>
            req.verb === "get_ui_state"
              ? { answered: false, status: 504, error: "timeout" }
              : { answered: true, reply: { ok: true } },
          streamFrame: async () => failure.outcome,
          takeScreenshot: async () => ({
            answered: true,
            reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
          }),
        });

        const shotRes = await harness.tools.get("screenshot")!.execute("shot-fb", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
        expect(shotRes.details).toMatchObject({ ok: true, has_image: true });
        expect(shotRes.content).toContainEqual({ type: "image", data: NATIVE_PNG_B64, mimeType: "image/png" });
        expect(harness.counts().takeScreenshotCalls).toBe(1);
        expect(harness.takeScreenshotRequests).toEqual([
          platform === "ios"
            ? { sessionId: `sess-fallback-${platform}-${failure.name.replace(/\s+/g, "-")}`, native: true }
            : { sessionId: `sess-fallback-${platform}-${failure.name.replace(/\s+/g, "-")}` },
        ]);
        expect(harness.setActiveCalls).toHaveLength(0);
        expect(harness.getActiveTools()).toContain("phone_screenshot");

        harness.resetCounts();
        const doneRes = await harness.tools.get("done")!.execute("done-ok", DONE_ARGS, undefined, undefined, IMAGE_CTX);
        expect(doneRes.details).toMatchObject({ accepted: true });
        expect(harness.counts().streamFrameCalls).toBe(0);
      }
    }
  });

  test("falls back to fresh latest_screenshot when take_screenshot returns no inline image and logs source: native_screenshot", async () => {
    const harness = makeScreenHarness({
      platform: "ios",
      streamFrame: async () => ({
        answered: false,
        status: 404,
        body: "no_stream",
        reason: "never_started",
        miss: "no_stream",
      }),
      takeScreenshot: async () => ({ answered: true, reply: { ok: true, command_id: "cmd-ios-latest" } }),
      latestScreenshot: async () => ({
        answered: true,
        reply: { data: NATIVE_PNG, mimeType: "image/png", takenAtMs: Date.now() },
      }),
    });
    harness.mobile.pictureMissed = true;

    const frame = await harness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true });
    expect(frame).not.toBeNull();
    expect(frame!.data).toBe(NATIVE_PNG_B64);
    expect(harness.mobile.pictureMissed).toBe(false);
    expect(harness.takeScreenshotRequests).toEqual([{ sessionId: "sess-screen-unit", native: true }]);
    expect(harness.counts()).toMatchObject({
      streamFrameCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 1,
      streamPicturesGoneCalls: 0,
      stopForStreamCalls: 0,
      noteStreamFrameCalls: 1,
    });
    expect(harness.infoLogs.some((line) => line.includes('"source":"native_screenshot"') && line.includes('"fallback_source":"latest_screenshot"'))).toBe(true);
  });

  test("frozen/stale stream_frame falls back to native take_screenshot unless settle is transition", async () => {
    const now = Date.now();
    const staleHarness = makeScreenHarness({
      platform: "ios",
      streamFrame: async () => ({
        answered: true,
        reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: now - 1_000, originMs: now - 1_000 },
      }),
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });
    staleHarness.mobile.deviceMutationAtMs = now;

    const recovered = await staleHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true });
    expect(recovered).not.toBeNull();
    expect(recovered!.data).toBe(NATIVE_PNG_B64);
    expect(staleHarness.counts().takeScreenshotCalls).toBe(1);
    expect(staleHarness.infoLogs.some((line) => line.includes('"source":"native_screenshot"') && line.includes('"stream_miss":"stale_frame"'))).toBe(true);

    const transitionHarness = makeScreenHarness({
      platform: "ios",
      streamFrame: async () => ({
        answered: true,
        reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: now - 1_000, originMs: now - 1_000 },
      }),
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });
    transitionHarness.mobile.deviceMutationAtMs = now;

    const transitionResult = await transitionHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: "transition", probe: true });
    expect(transitionResult).toBeNull();
    expect(transitionHarness.counts().takeScreenshotCalls).toBe(0);
  });

  test("both stream_frame and take_screenshot failing still degrades on Android and stops on iOS without tree", async () => {
    const androidHarness = await setupSession({
      platform: "android",
      sessionId: "sess-both-fail-android",
      streamFrame: async () => ({
        answered: false,
        status: 409,
        body: "stream_refused",
        reason: "never_started",
        miss: "stream_refused",
      }),
      takeScreenshot: async () => ({ answered: false, status: 503, body: "unavailable" }),
    });

    const androidShot = await androidHarness.tools.get("screenshot")!.execute("shot-both-android", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(androidShot.details).toMatchObject({ error: true });
    expect(androidHarness.counts()).toEqual({ streamFrameCalls: 1, takeScreenshotCalls: 1, latestScreenshotCalls: 0 });
    expect(androidHarness.setActiveCalls).toHaveLength(1);
    expect(androidHarness.getActiveTools()).not.toContain("phone_screenshot");

    const iosHarness = await setupSession({
      platform: "ios",
      sessionId: "sess-both-fail-ios",
      dispatch: async (req) =>
        req.verb === "get_ui_state"
          ? { answered: false, status: 504, error: "timeout" }
          : { answered: true, reply: { ok: true } },
      streamFrame: async () => ({
        answered: false,
        status: 409,
        body: "stream_refused",
        reason: "never_started",
        miss: "stream_refused",
      }),
      takeScreenshot: async () => ({ answered: false, status: 503, body: "unavailable" }),
    });

    const iosShot = await iosHarness.tools.get("screenshot")!.execute("shot-both-ios", { progress: PROGRESS }, undefined, undefined, IMAGE_CTX);
    expect(iosShot.details).toMatchObject({ error: true });
    expect(iosHarness.counts()).toEqual({ streamFrameCalls: 1, takeScreenshotCalls: 1, latestScreenshotCalls: 0 });

    iosHarness.resetCounts();
    const doneRes = await iosHarness.tools.get("done")!.execute("done-stop", DONE_ARGS, undefined, undefined, IMAGE_CTX);
    expect(doneRes.details).toMatchObject({ ok: false, reason: "stream_unavailable" });
  });

  test("guards reject screenshotsBlocked, ReadRefused, stale latest_screenshot, and mutated seq", async () => {
    const blockedDuringTake = makeScreenHarness({
      platform: "ios",
      takeScreenshot: async () => {
        blockedDuringTake.setBlocked(true);
        return { answered: true, reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } } };
      },
    });
    expect(await blockedDuringTake.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true })).toBeNull();
    expect(blockedDuringTake.counts().stopForStreamCalls).toBe(0);

    const blockedDuringLatest = makeScreenHarness({
      platform: "android",
      takeScreenshot: async () => ({ answered: true, reply: { ok: true, command_id: "cmd-b" } }),
      latestScreenshot: async () => {
        blockedDuringLatest.setBlocked(true);
        return { answered: true, reply: { data: NATIVE_PNG, mimeType: "image/png", takenAtMs: Date.now() } };
      },
    });
    expect(await blockedDuringLatest.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true })).toBeNull();
    expect(blockedDuringLatest.counts().stopForStreamCalls).toBe(0);

    const refusedHarness = makeScreenHarness({
      platform: "ios",
      dynamicReadMode: (op) => (op === "takeScreenshot" ? "tree" : "hybrid"),
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });
    await expect(
      refusedHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true }),
    ).rejects.toThrow(TREE_READS_NO_PICTURE);
    expect(refusedHarness.counts()).toMatchObject({
      streamFrameCalls: 1,
      takeScreenshotCalls: 0,
      streamPicturesGoneCalls: 0,
      stopForStreamCalls: 0,
      noteStreamMissCalls: 0,
    });

    const staleLatest = makeScreenHarness({
      platform: "android",
      takeScreenshot: async () => ({ answered: true, reply: { ok: true, command_id: "cmd-stale" } }),
      latestScreenshot: async () => ({
        answered: true,
        reply: { data: NATIVE_PNG, mimeType: "image/png", takenAtMs: Date.now() - 1_000 },
      }),
    });
    expect(await staleLatest.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true })).toBeNull();
    expect(staleLatest.counts().latestScreenshotCalls).toBe(1);

    const mutatedSeq = makeScreenHarness({
      platform: "ios",
      takeScreenshot: async () => {
        mutatedSeq.bumpMutationSeq();
        return { answered: true, reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } } };
      },
    });
    expect(await mutatedSeq.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true })).toBeNull();
    expect(mutatedSeq.counts().takeScreenshotCalls).toBe(1);
    expect(mutatedSeq.counts().stopForStreamCalls).toBe(0);
  });

  test("unsettled stream_frame does not spuriously invoke take_screenshot", async () => {
    let call = 0;
    const retryOkHarness = makeScreenHarness({
      platform: "ios",
      streamFrame: async (_req) => {
        call++;
        if (call === 1) {
          return { answered: false, status: 409, body: "unsettled", reason: "unsettled", miss: "unsettled" };
        }
        return { answered: true, reply: { data: STREAM_PNG, mimeType: "image/png", takenAtMs: Date.now() } };
      },
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });

    const frame = await retryOkHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true });
    expect(frame).not.toBeNull();
    expect(frame!.data).toBe(STREAM_PNG_B64);
    expect(retryOkHarness.counts()).toMatchObject({
      streamFrameCalls: 2,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });

    const requiredUnsettled = makeScreenHarness({
      platform: "android",
      streamFrame: async () => ({
        answered: false,
        status: 409,
        body: "unsettled",
        reason: "unsettled",
        miss: "unsettled",
      }),
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });

    const miss = await requiredUnsettled.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: "required", probe: true });
    expect(miss).toBeNull();
    expect(requiredUnsettled.counts()).toMatchObject({
      streamFrameCalls: 1,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });
  });

  test("stream_frame transport rejection routes into tryNativeFallback while preserving ReadRefused and caller abort", async () => {
    for (const platform of ["android", "ios"] as const) {
      const transportReject = makeScreenHarness({
        platform,
        streamFrame: async () => {
          throw new TypeError("fetch failed: ECONNRESET");
        },
        takeScreenshot: async () => ({
          answered: true,
          reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
        }),
      });

      const recovered = await transportReject.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true });
      expect(recovered).not.toBeNull();
      expect(recovered!.data).toBe(NATIVE_PNG_B64);
      expect(transportReject.counts()).toMatchObject({
        streamFrameCalls: 1,
        takeScreenshotCalls: 1,
        latestScreenshotCalls: 0,
        streamPicturesGoneCalls: 0,
        stopForStreamCalls: 0,
        noteStreamFrameCalls: 1,
      });
      expect(
        transportReject.infoLogs.some(
          (line) => line.includes('"source":"native_screenshot"') && line.includes('"stream_miss":"error"'),
        ),
      ).toBe(true);
    }

    let unsettledCalls = 0;
    const unsettledReject = makeScreenHarness({
      platform: "ios",
      streamFrame: async () => {
        unsettledCalls++;
        if (unsettledCalls === 1) {
          return { answered: false, status: 409, body: "unsettled", reason: "unsettled", miss: "unsettled" };
        }
        throw new Error("socket hang up");
      },
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });
    const unsettledRecovered = await unsettledReject.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, probe: true });
    expect(unsettledRecovered).not.toBeNull();
    expect(unsettledRecovered!.data).toBe(NATIVE_PNG_B64);
    expect(unsettledReject.counts()).toMatchObject({
      streamFrameCalls: 2,
      takeScreenshotCalls: 1,
    });

    const readRefusedHarness = makeScreenHarness({
      platform: "ios",
      dynamicReadMode: (op) => (op === "streamFrame" ? "tree" : "hybrid"),
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });
    await expect(
      readRefusedHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true }),
    ).rejects.toThrow(TREE_READS_NO_PICTURE);
    expect(readRefusedHarness.counts()).toMatchObject({
      streamFrameCalls: 0,
      takeScreenshotCalls: 0,
      noteStreamMissCalls: 0,
    });

    const ac = new AbortController();
    const abortHarness = makeScreenHarness({
      platform: "ios",
      streamFrame: async () => {
        ac.abort();
        throw new Error("AbortError");
      },
      takeScreenshot: async () => ({
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
      }),
    });
    expect(await abortHarness.screen.captureForScreen(ac.signal, { settle: true })).toBeNull();
    expect(abortHarness.counts()).toMatchObject({
      streamFrameCalls: 1,
      takeScreenshotCalls: 0,
      noteStreamMissCalls: 0,
      stopForStreamCalls: 0,
    });
  });

  test("409 screen_locked skips native fallback and stream penalties and surfaces PHONE_LOCKED across screen tools", async () => {
    const lockedOutcomes: Array<{ name: string; outcome: FrameOutcome }> = [
      {
        name: "classified stream_refused screen_locked",
        outcome: {
          answered: false,
          status: 409,
          body: JSON.stringify({ error: "stream_refused", reason: "screen_locked" }),
          reason: "screen_locked",
          miss: "screen_locked",
        },
      },
      {
        name: "raw 409 stream_refused screen_locked body",
        outcome: {
          answered: false,
          status: 409,
          body: JSON.stringify({ error: "stream_refused", reason: "screen_locked" }),
        },
      },
      {
        name: "raw 409 error screen_locked body",
        outcome: {
          answered: false,
          status: 409,
          body: JSON.stringify({ error: "screen_locked" }),
        },
      },
    ];

    for (const platform of ["android", "ios"] as const) {
      for (const variant of lockedOutcomes) {
        const sessionHarness = await setupSession({
          platform,
          sessionId: `sess-locked-${platform}-${variant.name.replace(/\s+/g, "-")}`,
          dispatch: async (req) =>
            req.verb === "get_ui_state"
              ? { answered: false, status: 504, error: "timeout" }
              : { answered: true, reply: { ok: true } },
          streamFrame: async () => variant.outcome,
          takeScreenshot: async () => ({
            answered: true,
            reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
          }),
        });

        const shotRes = await sessionHarness.tools.get("screenshot")!.execute(
          "shot-locked",
          { progress: PROGRESS },
          undefined,
          undefined,
          IMAGE_CTX,
        );
        expect(shotRes.content).toEqual([{ type: "text", text: PHONE_LOCKED }]);
        expect(shotRes.details).toEqual({
          error: true,
          reason: "screen_locked",
          message: PHONE_LOCKED,
        });
        expect(sessionHarness.counts()).toEqual({
          streamFrameCalls: 1,
          takeScreenshotCalls: 0,
          latestScreenshotCalls: 0,
        });
        expect(sessionHarness.setActiveCalls).toHaveLength(0);
        expect(sessionHarness.getActiveTools()).toContain("phone_screenshot");

        sessionHarness.resetCounts();
        const doneRes = await sessionHarness.tools.get("done")!.execute("done-after-locked", DONE_ARGS, undefined, undefined, IMAGE_CTX);
        expect(doneRes.details).toMatchObject({ accepted: true });
        expect(sessionHarness.counts().streamFrameCalls).toBe(0);

        const unitHarness = makeScreenHarness({
          platform,
          streamFrame: async () => variant.outcome,
          takeScreenshot: async () => ({
            answered: true,
            reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
          }),
        });

        let thrown: unknown;
        try {
          await unitHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, throwOnLocked: true });
        } catch (err) {
          thrown = err;
        }
        expect(thrown).toBeInstanceOf(ScreenLockedError);
        expect(isScreenLockedError(thrown)).toBe(true);
        expect(thrown instanceof Error ? thrown.message : undefined).toBe(PHONE_LOCKED);
        expect(unitHarness.counts()).toEqual({
          streamFrameCalls: 1,
          takeScreenshotCalls: 0,
          latestScreenshotCalls: 0,
          streamPicturesGoneCalls: 0,
          stopForStreamCalls: 0,
          noteStreamFrameCalls: 0,
          noteStreamMissCalls: 0,
        });

        const backgroundProbe = await unitHarness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true });
        expect(backgroundProbe).toBeNull();
        expect(unitHarness.counts()).toEqual({
          streamFrameCalls: 2,
          takeScreenshotCalls: 0,
          latestScreenshotCalls: 0,
          streamPicturesGoneCalls: 0,
          stopForStreamCalls: 0,
          noteStreamFrameCalls: 0,
          noteStreamMissCalls: 0,
        });

        const byokRes = await unitHarness.screen.byokScreenSnapshot(AbortSignal.timeout(5_000), IMAGE_CTX);
        expect(byokRes.content).toEqual([{ type: "text", text: PHONE_LOCKED }]);
        expect(byokRes.details).toEqual({
          error: true,
          source: "screenshot",
          reason: "screen_locked",
        });
      }
    }

    const lockedProvider: ScreenReaderProvider = {
      create: (deps) => ({
        async read(signal) {
          await deps.capture(signal, { settle: true });
          throw new Error("unexpected capture success");
        },
        async readCrop() { return null; },
        async confirm() { return { verdict: "hidden", named: null, crop: null }; },
        async confirmFresh() { return { verdict: "hidden", named: null, crop: null }; },
        current: () => null,
        async names() { return null; },
        size: () => null,
        async settle() {},
        cancel: () => {},
        lastFrame: () => null,
        toListing: () => { throw new Error("unused"); },
        async crawlListing() { throw new Error("unused"); },
      }),
      targeter: () => { throw new Error("unused"); },
      confirmName: (e) => e.label,
      sendCheckTree: () => "",
      safeIconName: () => true,
      chromePage: () => ({ map: () => [], errorCode: () => null }),
      navBack: () => null,
      isNavBackText: () => false,
    };
    registerScreenReaderProvider(lockedProvider);
    try {
      const readerHarness = makeScreenHarness({
        platform: "android",
        streamFrame: async () => ({
          answered: false,
          status: 409,
          body: JSON.stringify({ error: "stream_refused", reason: "screen_locked" }),
          reason: "screen_locked",
          miss: "screen_locked",
        }),
        takeScreenshot: async () => ({
          answered: true,
          reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
        }),
      });
      const snapshotRes = await readerHarness.screen.screenSnapshotResult(AbortSignal.timeout(5_000));
      expect(snapshotRes.content).toEqual([{ type: "text", text: PHONE_LOCKED }]);
      expect(snapshotRes.details).toEqual({
        error: true,
        source: "screenshot",
        reason: "screen_locked",
      });
      expect(readerHarness.counts()).toMatchObject({
        streamFrameCalls: 1,
        takeScreenshotCalls: 0,
        latestScreenshotCalls: 0,
        streamPicturesGoneCalls: 0,
        stopForStreamCalls: 0,
        noteStreamMissCalls: 0,
      });

      const registeredTools = new Map<string, ToolDefinition>();
      registerImageCheck({
        ...readerHarness.mobile,
        registerToolMU: (def: ToolDefinition) => { registeredTools.set(def.name, def); },
        sessionCheckerProblem: () => null,
        captureForScreen: readerHarness.screen.captureForScreen,
        imageCheckCrops: readerHarness.screen.imageCheckCrops,
        imageCheckElement: readerHarness.screen.imageCheckElement,
      } as unknown as MobileSession);
      const checkRes = await registeredTools.get("check_image")!.execute(
        "check-locked",
        {
          images: { screen: "screen" },
          checks: { locked: { instructions: "Is `screen` showing an app?" } },
          progress: PROGRESS,
        },
        AbortSignal.timeout(5_000),
        undefined,
        IMAGE_CTX,
      );
      expect(checkRes.content).toEqual([
        { type: "text", text: `check_image failed: ${PHONE_LOCKED}; no classification is available.` },
      ]);
      expect(checkRes.details).toEqual({ error: true });
      expect(readerHarness.counts().takeScreenshotCalls).toBe(0);
    } finally {
      registerScreenReaderProvider(null);
    }
  });

  test("non-locked 409 stream_refused (projection_stopped) preserves native screenshot fallback", async () => {
    for (const platform of ["android", "ios"] as const) {
      const harness = makeScreenHarness({
        platform,
        streamFrame: async () => ({
          answered: false,
          status: 409,
          body: JSON.stringify({ error: "stream_refused", reason: "projection_stopped" }),
          reason: "never_started",
          miss: "stream_refused",
        }),
        takeScreenshot: async () => ({
          answered: true,
          reply: { ok: true, capture: { mime_type: "image/png", png_base64: NATIVE_PNG_B64 } },
        }),
      });

      const frame = await harness.screen.captureForScreen(AbortSignal.timeout(5_000), { settle: true, throwOnLocked: true });
      expect(frame).not.toBeNull();
      expect(frame!.data).toBe(NATIVE_PNG_B64);
      expect(harness.counts()).toMatchObject({
        streamFrameCalls: 1,
        takeScreenshotCalls: 1,
        latestScreenshotCalls: 0,
        streamPicturesGoneCalls: 0,
        stopForStreamCalls: 0,
        noteStreamFrameCalls: 1,
        noteStreamMissCalls: 0,
      });
    }
  });
});
