import { describe, expect, test } from "bun:test";
import type { ForegroundApp, ForegroundAppUnsupported } from "../src/device-driver.js";
import { resolveDeviceProfile } from "../src/device-profile.js";
import {
  androidPermissionPromptTypeError,
  createInteractEngine,
  InteractStoppedError,
  type InteractDispatchOutcome,
  type InteractDispatchRequest,
  type InteractElement,
  type InteractScreenInput,
  type InteractSize,
  type InteractTransport,
} from "../src/index.js";

const ANDROID_SIZE: InteractSize = { width: 1080, height: 2400 };

function makeElements(): InteractElement[] {
  return [
    { index: 1, label: "Search", desc: "Search input", ident: "com.example:id/search_input", cls: "EditText", frame: [40, 400, 900, 100] },
  ];
}

function makeScreen(text: string): InteractScreenInput<InteractElement> {
  return { text, els: makeElements(), size: ANDROID_SIZE, source: "tree", settled: true };
}

function createHarness(opts: {
  platform?: "android" | "ios";
  foregroundApp?: (signal?: AbortSignal) => Promise<ForegroundApp | ForegroundAppUnsupported | null>;
} = {}) {
  const platform = opts.platform ?? "android";
  let foregroundCalls = 0;
  let readCalls = 0;
  const dispatched: InteractDispatchRequest[] = [];

  const transport: InteractTransport<InteractElement> = {
    platform,
    readMode: "tree",
    profile: resolveDeviceProfile({
      platform,
      route: platform === "ios" ? "ios_native" : "android_dex",
      readMode: "tree",
      swipeCatchSchema: platform === "ios" ? null : 2,
    }),
    size: () => ANDROID_SIZE,
    settle: async () => {},
    foregroundApp: opts.foregroundApp
      ? async (signal) => {
          foregroundCalls++;
          return opts.foregroundApp!(signal);
        }
      : undefined,
    dispatch: async (request): Promise<InteractDispatchOutcome<InteractElement>> => {
      dispatched.push(request);
      return { ok: true };
    },
    readScreen: async () => {
      readCalls++;
      return makeScreen(`screen-${readCalls}`);
    },
  };

  return {
    engine: createInteractEngine(transport),
    dispatched,
    counts: () => ({ foregroundCalls, readCalls }),
  };
}

describe("InteractEngine.fill Android permission-prompt guard", () => {
  test("refuses bare untargeted Android fill before dispatch when a permission prompt is in front", async () => {
    const prompts: ForegroundApp[] = [
      { bundleId: "com.google.android.permissioncontroller", name: "" },
      { bundleId: "com.android.permissioncontroller", name: "" },
      { bundleId: "com.google.android.packageinstaller", name: "" },
      { bundleId: "com.android.packageinstaller", name: "" },
      {
        bundleId: "com.lbe.security.miui",
        name: "",
        activity: "com.lbe.security.miui/com.android.packageinstaller.permission.ui.GrantPermissionsActivity",
      },
    ];

    for (const front of prompts) {
      const h = createHarness({ foregroundApp: async () => front });
      const initial = h.engine.adoptRead(makeScreen("screen-initial"), { settled: true });
      const res = await h.engine.fill({ text: "ls -la\n" });

      expect(res).toEqual({
        ok: false,
        verb: "fill",
        error: androidPermissionPromptTypeError(front.bundleId),
      });
      expect(h.dispatched).toEqual([]);
      expect(h.counts()).toEqual({ foregroundCalls: 1, readCalls: 0 });
      expect(h.engine.currentRead?.seq).toBe(initial.seq);
      expect(h.engine.mutationSeq).toBe(0);
    }
  });

  test("allows bare untargeted Android fill on com.termux and keeps wire type params unchanged", async () => {
    const h = createHarness({
      foregroundApp: async () => ({
        bundleId: "com.termux",
        name: "",
        activity: "com.termux/.app.TermuxActivity",
      }),
    });

    const res = await h.engine.fill({ text: "echo ok" });
    expect(res.ok).toBe(true);
    expect(h.counts().foregroundCalls).toBe(1);
    expect(h.dispatched).toHaveLength(1);
    expect(h.dispatched[0]).toMatchObject({
      verb: "type",
      params: { text: "echo ok", clear: false },
    });
  });

  test("fails open when foregroundApp throws, returns null, or returns unsupported", async () => {
    const scenarios: Array<() => Promise<ForegroundApp | ForegroundAppUnsupported | null>> = [
      async () => {
        throw new Error("dumpsys timed out");
      },
      async () => null,
      async () => ({ unsupported: "driver" }),
    ];

    for (const foregroundApp of scenarios) {
      const h = createHarness({ foregroundApp });
      const res = await h.engine.fill({ text: "hello" });
      expect(res.ok).toBe(true);
      expect(h.counts().foregroundCalls).toBe(1);
      expect(h.dispatched).toHaveLength(1);
      expect(h.dispatched[0]).toMatchObject({
        verb: "type",
        params: { text: "hello", clear: false },
      });
    }
  });

  test("rethrows when aborted during foregroundApp check", async () => {
    const controller = new AbortController();
    const h = createHarness({
      foregroundApp: async (signal) =>
        new Promise<ForegroundApp | null>((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason ?? new Error("aborted")), { once: true });
          controller.abort(new Error("stop run"));
        }),
    });

    await expect(h.engine.fill({ text: "hello" }, controller.signal)).rejects.toBeInstanceOf(InteractStoppedError);
    expect(h.dispatched).toEqual([]);
  });

  test("keeps targeted fill (ref and coordinates) at 0 foregroundApp calls", async () => {
    const h = createHarness({
      foregroundApp: async () => ({ bundleId: "com.google.android.permissioncontroller", name: "" }),
    });
    const adopted = h.engine.adoptRead(makeScreen("screen-initial"), { settled: true });
    const ref = adopted.refs?.[0]?.ref;
    expect(ref).toBe("e0");

    const refFill = await h.engine.fill({ ref: "e0", seq: adopted.seq, text: "by ref" });
    expect(refFill.ok).toBe(true);

    const coordFill = await h.engine.fill({ x: 200, y: 450, text: "by coord" });
    expect(coordFill.ok).toBe(true);

    expect(h.counts().foregroundCalls).toBe(0);
    expect(h.dispatched.map((d) => d.verb)).toEqual(["tap", "type", "tap", "type"]);
    expect(h.dispatched[1]?.params).toEqual({ text: "by ref", clear: true });
    expect(h.dispatched[3]?.params).toEqual({ text: "by coord", clear: true });
  });

  test("skips foregroundApp check on iOS untargeted fill", async () => {
    const h = createHarness({
      platform: "ios",
      foregroundApp: async () => ({ bundleId: "com.google.android.permissioncontroller", name: "" }),
    });

    const res = await h.engine.fill({ text: "hello ios" });
    expect(res.ok).toBe(true);
    expect(h.counts().foregroundCalls).toBe(0);
    expect(h.dispatched).toHaveLength(1);
    expect(h.dispatched[0]).toMatchObject({
      verb: "type",
      params: { text: "hello ios", clear: false },
    });
  });
});

describe("InteractEngine.fill pre-tap text validation", () => {
  test("rejects NUL bytes, empty text without clear, and Android tabs before tap or foregroundApp", async () => {
    const h = createHarness({
      foregroundApp: async () => ({ bundleId: "com.example.app", name: "" }),
    });
    const adopted = h.engine.adoptRead(makeScreen("screen-initial"), { settled: true });

    const nulTargeted = await h.engine.fill({ ref: "e0", seq: adopted.seq, text: "bad\0text" });
    expect(nulTargeted).toEqual({ ok: false, verb: "fill", error: "fill text must not contain NUL bytes" });

    const emptyNoClear = await h.engine.fill({ ref: "e0", seq: adopted.seq, text: "", clear: false });
    expect(emptyNoClear).toEqual({ ok: false, verb: "fill", error: "fill text must not be empty" });

    const tabTargeted = await h.engine.fill({ ref: "e0", seq: adopted.seq, text: "a\tb" });
    expect(tabTargeted.ok).toBe(false);
    expect(tabTargeted.error).toContain("tab characters");

    const nulUntargeted = await h.engine.fill({ text: "bad\0text" });
    expect(nulUntargeted).toEqual({ ok: false, verb: "fill", error: "fill text must not contain NUL bytes" });

    expect(h.counts().foregroundCalls).toBe(0);
    expect(h.dispatched).toEqual([]);

    // Active snapshot ref must remain intact after pre-tap refusals.
    const valid = await h.engine.fill({ ref: "e0", seq: adopted.seq, text: "hello" });
    expect(valid.ok).toBe(true);
    expect(h.dispatched.map((d) => d.verb)).toEqual(["tap", "type"]);
  });

  test("still allows empty text when clear is true and allows tabs on iOS", async () => {
    const android = createHarness({ platform: "android" });
    const snapA = android.engine.adoptRead(makeScreen("screen-android"), { settled: true });
    const cleared = await android.engine.fill({ ref: "e0", seq: snapA.seq, text: "", clear: true });
    expect(cleared.ok).toBe(true);

    const ios = createHarness({ platform: "ios" });
    const snapI = ios.engine.adoptRead(makeScreen("screen-ios"), { settled: true });
    const tabIos = await ios.engine.fill({ ref: "e0", seq: snapI.seq, text: "a\tb" });
    expect(tabIos.ok).toBe(true);
  });
});

describe("InteractEngine.longTap duration validation", () => {
  test("rejects sub-millisecond durationMs before dispatching hold_ms: 0", async () => {
    const h = createHarness();
    h.engine.adoptRead(makeScreen("screen-initial"), { settled: true });

    for (const durationMs of [0.4, 0.9, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const res = await h.engine.longTap({ x: 200, y: 450, durationMs });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/at least 1/i);
    }
    expect(h.dispatched).toEqual([]);
  });

  test("dispatches positive integer hold_ms for durationMs >= 1", async () => {
    const h = createHarness();
    h.engine.adoptRead(makeScreen("screen-initial"), { settled: true });

    const one = await h.engine.longTap({ x: 200, y: 450, durationMs: 1.4 });
    expect(one.ok).toBe(true);
    const hold = await h.engine.longTap({ x: 200, y: 450, durationMs: 600 });
    expect(hold.ok).toBe(true);
    expect(h.dispatched.map((d) => ({ verb: d.verb, params: d.params }))).toEqual([
      { verb: "tap", params: { x: 200, y: 450, hold_ms: 1 } },
      { verb: "tap", params: { x: 200, y: 450, hold_ms: 600 } },
    ]);
  });
});
