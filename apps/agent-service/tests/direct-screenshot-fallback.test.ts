import { describe, expect, test } from "bun:test";
import type {
  DeviceDriver,
  FrameOutcome,
  ScreenshotOutcome,
  ScreenshotRequest,
} from "@lusor/local/device-driver";
import { resolveDeviceProfile } from "@lusor/local/device-profile";
import { TREE_READS_NO_PICTURE, type ReadMode } from "@lusor/local/read-gate";
import { registerEngine } from "../src/extensions/mobile-use/engine.js";
import { ScreenLockedError } from "../src/extensions/mobile-use/screen.js";
import type { MobileSession } from "../src/extensions/mobile-use/session.js";
import { createReadPolicy } from "../src/read-policy.js";
import {
  createGuardedScreenDriver,
  PHONE_LOCKED,
  SCREENSHOT_EXPOSURE_ERROR,
} from "../src/screen-guard.js";

function makePngBytes(width: number, height: number): Uint8Array {
  const buf = Buffer.alloc(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "latin1");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return new Uint8Array(buf);
}

const STREAM_PNG = makePngBytes(1080, 2400);
const STREAM_PNG_B64 = Buffer.from(STREAM_PNG).toString("base64");
const FALLBACK_PNG = makePngBytes(720, 1600);
const FALLBACK_PNG_B64 = Buffer.from(FALLBACK_PNG).toString("base64");

type CaptureOpts = {
  settle: boolean | "required" | "transition";
  sinceMs?: number;
  newerThanMs?: number;
  probe?: true;
  nonTerminal?: true;
  throwOnLocked?: true;
};

type CapturedFrame = {
  data: string;
  mimeType: string;
  takenAtMs: number;
  at: number;
  frameAgeMs: number;
  displaySize?: { width: number; height: number };
  settled?: true;
};

interface HarnessOptions {
  platform?: "android" | "ios";
  deviceless?: boolean;
  readMode?: ReadMode;
  blocked?: boolean;
  captureForScreen?: (signal: AbortSignal, opts: CaptureOpts) => Promise<CapturedFrame | null>;
  takeScreenshot?: ScreenshotOutcome | ((signal?: AbortSignal) => Promise<ScreenshotOutcome>);
  latestScreenshot?: FrameOutcome | ((signal?: AbortSignal) => Promise<FrameOutcome>);
  streamStopMessage?: string;
}

function makeHarness(opts: HarnessOptions = {}) {
  const platform = opts.platform ?? "android";
  const readMode = opts.readMode ?? "hybrid";
  let blocked = opts.blocked ?? false;
  let captureCalls = 0;
  let takeScreenshotCalls = 0;
  let latestScreenshotCalls = 0;
  const takeScreenshotRequests: ScreenshotRequest[] = [];
  const captureOptsLog: CaptureOpts[] = [];
  const infoLogs: string[] = [];

  const readPolicy = createReadPolicy(readMode, platform, false, {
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
      if (typeof opts.takeScreenshot === "function") return opts.takeScreenshot(signal);
      return opts.takeScreenshot ?? { answered: false, status: 503, body: "unavailable" };
    },
    async latestScreenshot(signal) {
      latestScreenshotCalls++;
      if (typeof opts.latestScreenshot === "function") return opts.latestScreenshot(signal);
      return opts.latestScreenshot ?? { answered: false, status: 404, body: "none" };
    },
    async streamFrame() {
      return { answered: false, status: 404, body: "no_stream" };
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
    platform,
    sessionId: "sess-shot-fallback",
    ownAndroid: true,
    deviceShell: false,
    mechanicalRun: false,
    byokVision: false,
    byokScreen: false,
    readModeFor: (read) => (read.kind === "tree" ? readPolicy.modeNow() : readPolicy.modeNow()),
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
      platform,
      deviceless: opts.deviceless ?? false,
      session_id: "sess-shot-fallback",
      device_shell: false,
      halt_on_interruption: false,
      verify_work: false,
      stealth_input: false,
      recording_max_duration_secs: 0,
    },
    readPolicy,
    deviceProfile: async () =>
      resolveDeviceProfile({
        platform,
        route: platform === "ios" ? "ios_wda" : "android_dex",
        readMode,
        checkerConfigured: false,
      }),
    a11yEngine: false,
    screenshotsBlocked: () => blocked,
    sleepWithAbort: async () => false,
    launching: async <R>(_app: string, run: () => Promise<R>) => run(),
    sessionShotCache: { clear: () => {}, get: async () => ({ error: "unused" }) },
    sessionCheckerProblem: () => "no checker",
    jevAskEgress: async () => ({}),
    onJudgeUsage: () => {},
    screenshotExposureError: SCREENSHOT_EXPOSURE_ERROR,
    captureForScreen: async (signal: AbortSignal, captureOpts: CaptureOpts) => {
      captureCalls++;
      captureOptsLog.push(captureOpts);
      if (opts.captureForScreen) return opts.captureForScreen(signal, captureOpts);
      return null;
    },
    STREAM_CAPTURE_TIMEOUT_MS: 5_000,
    recordingBudgetDeadlineMs: () => null,
    registerToolMU: () => {},
    processProgressField: async () => {},
    activeToolCalls: new Set<string>(),
    reads: { tree: 0, picture: 0 },
    pictureReader: null,
    mapListing: async () => null,
    screenReaderFor: async () => null,
    driver,
    knownApp: () => "",
    openedPage: async () => ({ lines: [], reachedEnd: false, stops: 0 }),
    judgedIo: () => ({}),
    mapShot: async () => null,
    frameAfter: async () => null,
    keepMapShot: () => {},
    popupAnswers: {},
    egress: { project: (v: string) => v, scrub: (v: string) => v },
    console: {
      log: () => {},
      info: (...args: unknown[]) => infoLogs.push(args.map(String).join(" ")),
      warn: () => {},
      error: () => {},
    },
    ledgerState: { entries: [] },
    appendLedgerLine: () => {},
    appMap: undefined,
    NO_SCREEN_READER: "no screen reader",
    streamStop: opts.streamStopMessage
      ? { code: "stream_unavailable" as const, message: opts.streamStopMessage }
      : undefined,
    deviceMutationSeq: 0,
    deviceMutationAtMs: 0,
    lastCaptureNodes: [],
    lastCaptureKeyboard: null,
    lastCaptureSize: null,
    iosMap: null,
    activeTransport: null,
  } as unknown as MobileSession;

  const { interactEngine } = registerEngine(mobile);

  return {
    interactEngine,
    driver,
    setBlocked: (value: boolean) => {
      blocked = value;
    },
    bumpMutationSeq: () => {
      mobile.deviceMutationSeq++;
    },
    counts: () => ({ captureCalls, takeScreenshotCalls, latestScreenshotCalls }),
    takeScreenshotRequests,
    captureOptsLog,
    infoLogs,
  };
}

describe("InteractEngine takeScreenshot universal fallback", () => {
  test("stream hit on Android returns stream frame with zero takeScreenshot calls", async () => {
    const harness = makeHarness({
      platform: "android",
      captureForScreen: async () => ({
        data: STREAM_PNG_B64,
        mimeType: "image/png",
        takenAtMs: Date.now(),
        at: performance.now(),
        frameAgeMs: 12,
        settled: true,
      }),
    });

    const result = await harness.interactEngine.screenshot();
    expect(result).toEqual({
      data: STREAM_PNG_B64,
      mimeType: "image/png",
      width: 1080,
      height: 2400,
    });
    expect(harness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });
    expect(harness.captureOptsLog).toEqual([{ settle: true, probe: true, nonTerminal: true, throwOnLocked: true }]);
    expect(harness.infoLogs).toEqual([]);
  });

  test("stream miss on Android falls back to inline take_screenshot PNG", async () => {
    const harness = makeHarness({
      platform: "android",
      captureForScreen: async () => null,
      takeScreenshot: {
        answered: true,
        reply: {
          ok: true,
          capture: { mime_type: "image/png", png_base64: FALLBACK_PNG_B64 },
        },
      },
    });

    const result = await harness.interactEngine.screenshot();
    expect(result).toEqual({
      data: FALLBACK_PNG_B64,
      mimeType: "image/png",
      width: 720,
      height: 1600,
    });
    expect(harness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 0,
    });
    expect(harness.takeScreenshotRequests).toEqual([{ sessionId: "sess-shot-fallback" }]);
    expect(harness.infoLogs.some((line) => line.includes("[direct-screenshot] fallback=take_screenshot"))).toBe(true);
  });

  test("stream miss on Android falls back to latest_screenshot when takenAtMs >= startedAt", async () => {
    const harness = makeHarness({
      platform: "android",
      captureForScreen: async () => null,
      takeScreenshot: { answered: true, reply: { ok: true, command_id: "cmd-fresh" } },
      latestScreenshot: async () => ({
        answered: true,
        reply: {
          data: FALLBACK_PNG,
          mimeType: "image/png",
          takenAtMs: Date.now(),
        },
      }),
    });

    const result = await harness.interactEngine.screenshot();
    expect(result).toEqual({
      data: FALLBACK_PNG_B64,
      mimeType: "image/png",
      width: 720,
      height: 1600,
    });
    expect(harness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 1,
    });
    expect(harness.infoLogs.some((line) => line.includes("[direct-screenshot] fallback=take_screenshot"))).toBe(true);
  });

  test("stream miss on Android fails closed on stale or untimestamped latest_screenshot", async () => {
    const staleHarness = makeHarness({
      platform: "android",
      captureForScreen: async () => null,
      takeScreenshot: { answered: true, reply: { ok: true, command_id: "cmd-stale" } },
      latestScreenshot: async () => ({
        answered: true,
        reply: {
          data: FALLBACK_PNG,
          mimeType: "image/png",
          takenAtMs: Date.now() - 500,
        },
      }),
    });

    await expect(staleHarness.interactEngine.screenshot()).rejects.toThrow(
      "the screen's picture could not be taken: the phone did not supply a fresh frame",
    );
    expect(staleHarness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 1,
    });

    const untimestampedHarness = makeHarness({
      platform: "android",
      captureForScreen: async () => null,
      takeScreenshot: { answered: true, reply: { ok: true, command_id: "cmd-missing-ts" } },
      latestScreenshot: async () => ({
        answered: true,
        reply: {
          data: FALLBACK_PNG,
          mimeType: "image/png",
        },
      }),
    });

    await expect(untimestampedHarness.interactEngine.screenshot()).rejects.toThrow(
      "the screen's picture could not be taken: the phone did not supply a fresh frame",
    );
    expect(untimestampedHarness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 1,
    });
  });

  test("screenshotsBlocked before or during fallback throws and returns no image", async () => {
    const blockedBefore = makeHarness({
      platform: "android",
      blocked: true,
      takeScreenshot: {
        answered: true,
        reply: { ok: true, capture: { png_base64: FALLBACK_PNG_B64 } },
      },
    });
    await expect(blockedBefore.interactEngine.screenshot()).rejects.toThrow("screenshots are briefly unavailable");
    expect(blockedBefore.counts()).toEqual({
      captureCalls: 0,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });
    const blockedLatest = await blockedBefore.driver.guardedScreenRead({ kind: "latest_screenshot" });
    expect(blockedLatest).toEqual({ answered: false, status: 409, body: SCREENSHOT_EXPOSURE_ERROR });

    const blockedAfterStream = makeHarness({
      platform: "android",
      captureForScreen: async () => {
        blockedAfterStream.setBlocked(true);
        return null;
      },
      takeScreenshot: {
        answered: true,
        reply: { ok: true, capture: { png_base64: FALLBACK_PNG_B64 } },
      },
    });
    await expect(blockedAfterStream.interactEngine.screenshot()).rejects.toThrow(SCREENSHOT_EXPOSURE_ERROR);
    expect(blockedAfterStream.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });

    const blockedDuringTake = makeHarness({
      platform: "android",
      captureForScreen: async () => null,
      takeScreenshot: async () => {
        blockedDuringTake.setBlocked(true);
        return { answered: true, reply: { ok: true, command_id: "cmd-blocked-take" } };
      },
      latestScreenshot: async () => ({
        answered: true,
        reply: { data: FALLBACK_PNG, mimeType: "image/png", takenAtMs: Date.now() },
      }),
    });
    await expect(blockedDuringTake.interactEngine.screenshot()).rejects.toThrow(SCREENSHOT_EXPOSURE_ERROR);
    expect(blockedDuringTake.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 0,
    });

    const blockedDuringLatest = makeHarness({
      platform: "android",
      captureForScreen: async () => null,
      takeScreenshot: { answered: true, reply: { ok: true, command_id: "cmd-blocked-latest" } },
      latestScreenshot: async () => {
        blockedDuringLatest.setBlocked(true);
        return { answered: true, reply: { data: FALLBACK_PNG, mimeType: "image/png", takenAtMs: Date.now() } };
      },
    });
    await expect(blockedDuringLatest.interactEngine.screenshot()).rejects.toThrow(SCREENSHOT_EXPOSURE_ERROR);
    expect(blockedDuringLatest.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 1,
    });
  });

  test("readPolicy.base === tree refuses with TREE_READS_NO_PICTURE and makes zero fallback calls", async () => {
    const harness = makeHarness({
      platform: "android",
      readMode: "tree",
      captureForScreen: async () => null,
      takeScreenshot: {
        answered: true,
        reply: { ok: true, capture: { png_base64: FALLBACK_PNG_B64 } },
      },
    });

    await expect(harness.interactEngine.screenshot()).rejects.toThrow(TREE_READS_NO_PICTURE);
    expect(harness.counts()).toEqual({
      captureCalls: 0,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });

    await expect(harness.driver.guardedScreenRead({ kind: "latest_screenshot" })).rejects.toThrow(
      TREE_READS_NO_PICTURE,
    );
    expect(harness.counts().latestScreenshotCalls).toBe(0);
  });

  test("stream hit on iOS returns stream frame with zero takeScreenshot calls", async () => {
    const harness = makeHarness({
      platform: "ios",
      captureForScreen: async () => ({
        data: STREAM_PNG_B64,
        mimeType: "image/png",
        takenAtMs: Date.now(),
        at: performance.now(),
        frameAgeMs: 10,
        settled: true,
      }),
    });

    const result = await harness.interactEngine.screenshot();
    expect(result).toEqual({
      data: STREAM_PNG_B64,
      mimeType: "image/png",
      width: 1080,
      height: 2400,
    });
    expect(harness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });
    expect(harness.captureOptsLog).toEqual([{ settle: true, probe: true, nonTerminal: true, throwOnLocked: true }]);
  });

  test("stream miss on iOS falls back to native take_screenshot (inline and latest_screenshot)", async () => {
    const inlineHarness = makeHarness({
      platform: "ios",
      captureForScreen: async () => null,
      takeScreenshot: {
        answered: true,
        reply: {
          ok: true,
          capture: { mime_type: "image/png", png_base64: FALLBACK_PNG_B64 },
        },
      },
    });

    const inlineResult = await inlineHarness.interactEngine.screenshot();
    expect(inlineResult).toEqual({
      data: FALLBACK_PNG_B64,
      mimeType: "image/png",
      width: 720,
      height: 1600,
    });
    expect(inlineHarness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 0,
    });
    expect(inlineHarness.takeScreenshotRequests).toEqual([{ sessionId: "sess-shot-fallback", native: true }]);
    expect(inlineHarness.captureOptsLog).toEqual([{ settle: true, probe: true, nonTerminal: true, throwOnLocked: true }]);

    const latestHarness = makeHarness({
      platform: "ios",
      captureForScreen: async () => null,
      takeScreenshot: { answered: true, reply: { ok: true, command_id: "cmd-ios-fresh" } },
      latestScreenshot: async () => ({
        answered: true,
        reply: {
          data: FALLBACK_PNG,
          mimeType: "image/png",
          takenAtMs: Date.now(),
        },
      }),
    });

    const latestResult = await latestHarness.interactEngine.screenshot();
    expect(latestResult).toEqual({
      data: FALLBACK_PNG_B64,
      mimeType: "image/png",
      width: 720,
      height: 1600,
    });
    expect(latestHarness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 1,
    });
    expect(latestHarness.takeScreenshotRequests).toEqual([{ sessionId: "sess-shot-fallback", native: true }]);
  });

  test("mutated deviceMutationSeq during fallback fails closed without returning image", async () => {
    const mutatedHarness = makeHarness({
      platform: "ios",
      captureForScreen: async () => null,
      takeScreenshot: async () => {
        mutatedHarness.bumpMutationSeq();
        return {
          answered: true,
          reply: { ok: true, capture: { mime_type: "image/png", png_base64: FALLBACK_PNG_B64 } },
        };
      },
    });

    await expect(mutatedHarness.interactEngine.screenshot()).rejects.toThrow(
      "the screen's picture could not be taken: the phone did not supply a fresh frame",
    );
    expect(mutatedHarness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 1,
      latestScreenshotCalls: 0,
    });
  });

  test("deviceless session makes zero take_screenshot calls on stream miss", async () => {
    const harness = makeHarness({
      platform: "ios",
      deviceless: true,
      captureForScreen: async () => null,
      takeScreenshot: {
        answered: true,
        reply: { ok: true, capture: { mime_type: "image/png", png_base64: FALLBACK_PNG_B64 } },
      },
    });

    await expect(harness.interactEngine.screenshot()).rejects.toThrow(
      "the screen's picture could not be taken: the phone did not supply a fresh frame",
    );
    expect(harness.counts()).toEqual({
      captureCalls: 1,
      takeScreenshotCalls: 0,
      latestScreenshotCalls: 0,
    });
  });

  test("screen_locked rejects immediately with PHONE_LOCKED and zero native fallback calls while non-locked stream miss still falls back", async () => {
    for (const platform of ["android", "ios"] as const) {
      const lockedHarness = makeHarness({
        platform,
        captureForScreen: async () => {
          throw new ScreenLockedError();
        },
        takeScreenshot: {
          answered: true,
          reply: {
            ok: true,
            capture: { mime_type: "image/png", png_base64: FALLBACK_PNG_B64 },
          },
        },
      });

      await expect(lockedHarness.interactEngine.screenshot()).rejects.toThrow(PHONE_LOCKED);
      expect(lockedHarness.captureOptsLog).toEqual([
        { settle: true, probe: true, nonTerminal: true, throwOnLocked: true },
      ]);
      expect(lockedHarness.counts()).toEqual({
        captureCalls: 1,
        takeScreenshotCalls: 0,
        latestScreenshotCalls: 0,
      });

      const nonLockedHarness = makeHarness({
        platform,
        captureForScreen: async () => null,
        takeScreenshot: {
          answered: true,
          reply: {
            ok: true,
            capture: { mime_type: "image/png", png_base64: FALLBACK_PNG_B64 },
          },
        },
      });

      const recovered = await nonLockedHarness.interactEngine.screenshot();
      expect(recovered).toEqual({
        data: FALLBACK_PNG_B64,
        mimeType: "image/png",
        width: 720,
        height: 1600,
      });
      expect(nonLockedHarness.counts()).toEqual({
        captureCalls: 1,
        takeScreenshotCalls: 1,
        latestScreenshotCalls: 0,
      });
    }
  });
});
