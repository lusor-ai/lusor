import { describe, expect, test } from "bun:test";
import { resolveDeviceProfile } from "../src/device-profile.js";
import {
  createInteractEngine,
  type InteractDispatchRequest,
  type InteractElement,
  type InteractScreenInput,
  type InteractSize,
  type InteractTransport,
} from "../src/interact-engine.js";
import { type InterruptionFrame, jevInterruption } from "../src/interruption.js";

const ANDROID_SIZE: InteractSize = { width: 1080, height: 2400 };
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

interface HarnessOptions {
  platform?: "android" | "ios";
  readMode?: "tree" | "hybrid";
  size?: InteractSize | null;
  shotPx?: InteractSize;
  box?: { left: number; right: number; top: number; bottom: number };
  els?: readonly InteractElement[];
  transport?: Partial<InteractTransport<InteractElement>>;
}

function createHarness(opts: HarnessOptions = {}) {
  const platform = opts.platform ?? "android";
  const readMode = opts.readMode ?? "tree";
  const size = opts.size === undefined ? ANDROID_SIZE : opts.size;
  const dispatched: InteractDispatchRequest[] = [];
  let reads = 0;
  const screen = (): InteractScreenInput<InteractElement> =>
    ({ text: "screen", els: opts.els ?? [], size: size ?? { width: 0, height: 0 }, source: "tree", settled: true });
  const engine = createInteractEngine<InteractElement>({
    platform,
    readMode,
    profile: resolveDeviceProfile({
      platform,
      route: platform === "ios" ? "ios_native" : "android_dex",
      readMode,
      swipeCatchSchema: platform === "ios" ? null : 2,
    }),
    size: () => size,
    shot: async () => ({ data: TINY_PNG_BASE64, mimeType: "image/png", ...(opts.shotPx ? { px: opts.shotPx } : {}) }),
    ask: async (_purpose, _images, qs) =>
      Object.fromEntries(Object.entries(qs).map(([key, q]) => [key, q.type === "box" ? { box: opts.box, confidence: 0.95 } : { noul: 0.99 }])),
    dispatch: async (request) => {
      dispatched.push(request);
      return { ok: true };
    },
    readScreen: async () => {
      reads++;
      return screen();
    },
    ...opts.transport,
  });
  return { engine, dispatched, screen, reads: () => reads };
}

describe("taps stay on the screen", () => {
  test.each([
    [1080, 100],
    [100, 2400],
    [5000, 9000],
    [1079.5, 100],
    [100, 2399.5],
  ])("coordinates (%p, %p) that round outside the screen are refused and nothing is sent", async (x, y) => {
    const h = createHarness();
    const out = await h.engine.tap({ x, y, capture: false });
    expect(out.ok).toBe(false);
    expect(out.error).toContain("outside the 1080x2400 screen");
    expect(h.dispatched).toEqual([]);
  });

  test.each([
    ["inverted width", [60, 30, -10, 20]],
    ["inverted height", [100, 100, 10, -10]],
    ["empty", [100, 100, 0, 0]],
    ["not a number", [Number.NaN, 30, 10, 20]],
    ["outside the screen", [2000, 5000, 50, 50]],
  ] as const)("a supplied frame that is %s is refused when it alone decides the tap", async (_name, frame) => {
    const h = createHarness();
    const out = await h.engine.tap({ words: "OK", frame, capture: false });
    expect(out.ok).toBe(false);
    expect(out.error).toContain("no usable bounds on this screen");
    expect(h.dispatched).toEqual([]);
  });

  test.each([
    ["rounds onto the right edge", { left: 0.9992, right: 1, top: 0.1, bottom: 0.2 }],
    ["is left of the screen", { left: -0.4, right: -0.2, top: 0.1, bottom: 0.2 }],
    ["is past the bottom right corner", { left: 1.2, right: 1.4, top: 1.3, bottom: 1.5 }],
    ["is inverted around an inside centre", { left: 0.7, right: 0.4, top: 0.1, bottom: 0.2 }],
    ["is empty", { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5 }],
  ])("a checker box that %s is not a found target", async (_name, box) => {
    const h = createHarness({ readMode: "hybrid", box });
    const out = await h.engine.tap({ selector: { kind: "describe", value: "the blue button" }, capture: false });
    expect(out.ok).toBe(false);
    expect(out.error).toContain("could not find");
    expect(h.dispatched).toEqual([]);
  });

  test("a checker box on a screen of unknown size is not a tap at the origin", async () => {
    const h = createHarness({ readMode: "hybrid", size: null, box: { left: 0.4, right: 0.6, top: 0.3, bottom: 0.4 } });
    const out = await h.engine.tap({ selector: { kind: "describe", value: "the blue button" }, capture: false });
    expect(out.ok).toBe(false);
    expect(h.dispatched).toEqual([]);
  });

  test.each(["tap", "longTap", "fill", "press"] as const)("%s sends nothing at all when its target is off the screen", async (verb) => {
    for (const platform of ["android", "ios"] as const) {
      const h = createHarness({ platform });
      const at = { x: 4000, y: 4000, capture: false };
      const out = verb === "fill" ? await h.engine.fill({ ...at, text: "hi" })
        : verb === "press" ? await h.engine.press({ ...at, key: "Enter" })
        : await h.engine[verb](at);
      expect(out.ok).toBe(false);
      expect(h.dispatched).toEqual([]);
    }
  });

  test("an element whose centre is negative is refused even when the screen size is unknown", async () => {
    for (const [platform, cls] of [["android", "EditText"], ["ios", "PickerWheel"]] as const) {
      const el: InteractElement = { index: 1, label: "Field", cls, frame: [-100, 10, 20, 20] };
      const h = createHarness({ platform, size: null, els: [el] });
      const out = await h.engine.fill({ element: el, text: "hi", capture: false });
      expect(out.ok).toBe(false);
      expect(h.dispatched).toEqual([]);
    }
  });

  test("an iPhone back button off the screen is not tapped", async () => {
    const h = createHarness({ platform: "ios", size: { width: 390, height: 844 }, transport: { backButton: () => ({ x: 389.6, y: 60 }) } });
    const out = await h.engine.back({ capture: false });
    expect(out.ok).toBe(false);
    expect(h.dispatched).toEqual([]);
  });

  test("a popup whose close control is off the screen is not tapped", async () => {
    const h = createHarness({
      readMode: "hybrid",
      transport: { interruptionJudge: { look: async () => ({ name: "a popup", kind: "modal", press: { x: 1080, y: 50 } }) } },
    });
    await expect(h.engine.checkInterruptions()).rejects.toThrow("outside the 1080x2400 screen");
    expect(h.dispatched).toEqual([]);
  });

  test("a refused tap keeps the current read and its refs", async () => {
    const el: InteractElement = { index: 1, label: "OK", cls: "Button", frame: [100, 100, 50, 50] };
    const h = createHarness({ els: [el] });
    h.engine.adoptRead(h.screen(), { settled: true });
    const ref = h.engine.snapshotRefs()[0]!.ref;
    const before = h.engine.mutationSeq;
    expect((await h.engine.tap({ x: 5000, y: 9000, capture: false })).ok).toBe(false);
    expect(h.engine.mutationSeq).toBe(before);
    expect((await h.engine.tap({ ref, capture: false })).ok).toBe(true);
  });

  test.each([
    [0, 0, 0, 0],
    [1079, 2399, 1079, 2399],
    [1079.49, 2399.49, 1079, 2399],
  ])("coordinates (%p, %p) on the screen are sent as (%p, %p)", async (x, y, sentX, sentY) => {
    const h = createHarness();
    expect((await h.engine.tap({ x, y, capture: false })).ok).toBe(true);
    expect(h.dispatched.map((d) => d.params)).toEqual([{ x: sentX, y: sentY }]);
  });

  test("a frame partly off the screen is tapped when its centre is on it", async () => {
    const h = createHarness();
    expect((await h.engine.tap({ words: "OK", frame: [-10, 100, 40, 20], capture: false })).ok).toBe(true);
    expect(h.dispatched.map((d) => d.params)).toEqual([{ x: 10, y: 110 }]);
  });

  test("coordinates are sent without a read when the screen size is unknown", async () => {
    const h = createHarness({ size: null });
    expect((await h.engine.tap({ x: 5000, y: 9000, capture: false })).ok).toBe(true);
    expect(h.dispatched.map((d) => d.params)).toEqual([{ x: 5000, y: 9000 }]);
    expect(h.reads()).toBe(0);
  });

  test("a checker box is placed by the screenshot's size when no other size is known", async () => {
    const h = createHarness({ readMode: "hybrid", size: null, shotPx: ANDROID_SIZE, box: { left: 0.4, right: 0.6, top: 0.3, bottom: 0.4 } });
    expect((await h.engine.tap({ selector: { kind: "describe", value: "the blue button" }, capture: false })).ok).toBe(true);
    expect(h.dispatched.map((d) => d.params)).toEqual([{ x: 540, y: 840 }]);
  });
});

describe("a popup's close control stays on the screen", () => {
  const frame = (width: number, height: number): InterruptionFrame => ({ shot: { data: TINY_PNG_BASE64, mimeType: "image/png" }, size: { width, height } });
  const seen = (box: { left: number; right: number; top: number; bottom: number }, size = frame(1080, 2400)) =>
    jevInterruption(size, {
      ask: async () => ({
        blocker: { choice: "alert", confidence: 0.99, probabilities: { alert: 0.99, none: 0.01 } },
        close: { box, confidence: 0.95 },
        shown: { noul: 0.99 },
      }),
    });

  test.each([
    ["rounds onto the right edge", { left: 0.9992, right: 1, top: 0.1, bottom: 0.2 }],
    ["rounds onto the bottom edge", { left: 0.1, right: 0.2, top: 0.9998, bottom: 1 }],
    ["is left of the screen", { left: -0.4, right: -0.2, top: 0.1, bottom: 0.2 }],
    ["is past the bottom right corner", { left: 1.2, right: 1.4, top: 1.3, bottom: 1.5 }],
  ])("a close box that %s is not a point to press", async (_name, box) => {
    expect(await seen(box)).toMatchObject({ kind: "modal", press: null });
  });

  test("a close box on a frame of unknown size is not a press at the origin", async () => {
    expect(await seen({ left: 0.4, right: 0.6, top: 0.3, bottom: 0.4 }, frame(0, 0))).toMatchObject({ kind: "modal", press: null });
  });

  test("a close box on the screen is pressed at its centre", async () => {
    expect(await seen({ left: 0.4, right: 0.6, top: 0.3, bottom: 0.4 })).toMatchObject({ kind: "modal", press: { x: 540, y: 840 } });
  });
});

describe("a picker wheel is set only at a point on the screen", () => {
  test("a wheel the screen checker places past the known screen is not set", async () => {
    const wheel: InteractElement = { index: 1, label: "Hour", cls: "PickerWheel", frame: [10, 10, 0, 0] };
    const h = createHarness({
      platform: "ios", readMode: "hybrid", size: { width: 390, height: 844 }, shotPx: ANDROID_SIZE, els: [wheel],
      box: { left: 0.8, right: 1, top: 0.4, bottom: 0.6 },
    });
    const out = await h.engine.fill({ element: wheel, text: "7", capture: false });
    expect(out.ok).toBe(false);
    expect(out.error).toContain("outside the 390x844 screen");
    expect(h.dispatched).toEqual([]);
  });
});
