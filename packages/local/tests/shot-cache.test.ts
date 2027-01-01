import { expect, test } from "bun:test";
import { resolveDeviceProfile } from "../src/device-profile.js";
import { type Shot, shotCache } from "../src/interact-core.js";
import { createInteractEngine, type InteractElement, type InteractScreenInput, type InteractTransport } from "../src/interact-engine.js";

const shot = (data: string): Shot => ({ data, mimeType: "image/png" });

/** A cache whose captures the test settles by hand, in the order they were asked for. */
function setup() {
  let seq = 0;
  const settle: Array<(s: Shot) => void> = [];
  const captures: Promise<Shot>[] = [];
  const capture = (i: number) => (captures[i] ??= new Promise<Shot>((r) => { settle[i] = r; }));
  let taken = 0;
  const cache = shotCache(() => capture(taken++), () => seq);
  return {
    cache,
    taken: () => taken,
    act: () => { seq++; cache.clear(); },
    /** An action counted by a session that shares the count but has not cleared this cache. */
    count: () => { seq++; },
    settle: (i: number, s: Shot) => { void capture(i); settle[i]!(s); },
  };
}

test("a frame invalidated while it is being taken is dropped and a new one taken", async () => {
  const h = setup();
  const first = h.cache.get();
  const second = h.cache.get();
  expect(h.taken()).toBe(1);
  h.act();
  h.settle(1, shot("new"));
  h.settle(0, shot("old"));
  expect(await Promise.all([first, second])).toEqual([shot("new"), shot("new")]);
  expect(h.taken()).toBe(2);
});

test("a newer frame's entry never vouches for a frame from before the action", async () => {
  const h = setup();
  const first = h.cache.get();
  const second = h.cache.get();
  h.act();
  const third = h.cache.get();
  h.settle(0, shot("old"));
  h.settle(1, shot("new"));
  expect(await Promise.all([first, second, third])).toEqual([shot("new"), shot("new"), shot("new")]);
  expect(h.taken()).toBe(2);
});

test("a frame primed while another is being taken replaces it", async () => {
  const h = setup();
  const waiting = h.cache.get();
  h.cache.prime(shot("adopted"));
  h.settle(0, shot("old"));
  expect(await waiting).toEqual(shot("adopted"));
  expect(h.taken()).toBe(1);
});

test("a lone caller is not handed a frame from before an action that ran while it was taken", async () => {
  const h = setup();
  const waiting = h.cache.get();
  h.act();
  h.settle(1, shot("new"));
  h.settle(0, shot("old"));
  expect(await waiting).toEqual(shot("new"));
});

test("an action right after a get on a primed cache takes a new frame instead of throwing", async () => {
  const h = setup();
  h.cache.prime(shot("primed"));
  const waiting = h.cache.get();
  h.act();
  h.settle(0, shot("new"));
  expect(await waiting).toEqual(shot("new"));
});

test("callers with no action between them share one frame", async () => {
  const h = setup();
  const both = Promise.all([h.cache.get(), h.cache.get()]);
  h.settle(0, shot("only"));
  expect(await both).toEqual([shot("only"), shot("only")]);
  expect(await h.cache.get()).toEqual(shot("only"));
  expect(h.taken()).toBe(1);
});

test("a frame that failed is taken once more, and that one is shared and returned as it is", async () => {
  const h = setup();
  h.cache.prefetch();
  const both = Promise.all([h.cache.get(), h.cache.get()]);
  h.settle(0, { error: "first" });
  h.settle(1, { error: "second" });
  expect(await both).toEqual([{ error: "second" }, { error: "second" }]);
  expect(h.taken()).toBe(2);
});

test("a frame passed by an action twice is an error, not an earlier frame", async () => {
  const h = setup();
  const waiting = h.cache.get();
  h.act();
  h.settle(0, shot("old"));
  await new Promise((r) => setTimeout(r));
  expect(h.taken()).toBe(2);
  h.act();
  h.settle(1, shot("older"));
  expect(await waiting).toEqual({ error: "another operation superseded the screenshot" });
});

test("a failed frame met after a dropped one is still taken once more", async () => {
  const h = setup();
  const waiting = h.cache.get();
  h.act();
  const other = h.cache.get();
  h.settle(1, { error: "failed" });
  expect(await other).toEqual({ error: "failed" });
  h.settle(0, shot("old"));
  h.settle(2, shot("new"));
  expect(await waiting).toEqual(shot("new"));
  expect(h.taken()).toBe(3);
});

test("a frame is dropped when the action count moves on, even if nothing cleared the cache", async () => {
  const h = setup();
  const waiting = h.cache.get();
  h.count();
  h.settle(0, shot("old"));
  h.settle(1, shot("new"));
  expect(await waiting).toEqual(shot("new"));
  expect(h.taken()).toBe(2);
});

test("callers that shared the retake of a failed frame both get the frame taken after one action", async () => {
  const h = setup();
  h.cache.prefetch();
  const both = Promise.all([h.cache.get(), h.cache.get()]);
  h.settle(0, { error: "failed" });
  await new Promise((r) => setTimeout(r));
  expect(h.taken()).toBe(2);
  h.act();
  h.settle(1, shot("old"));
  h.settle(2, shot("new"));
  expect(await both).toEqual([shot("new"), shot("new")]);
  expect(h.taken()).toBe(3);
});

/** A hybrid engine on a fake phone whose screenshots the test settles by hand; `asked` is every frame the screen checker saw. */
function engineHarness() {
  const SIZE = { width: 1080, height: 2400 };
  const screen = (): InteractScreenInput<InteractElement> => ({ text: "s", els: [], size: SIZE, source: "tree", settled: true });
  const settle: Array<(data: string) => void> = [];
  const asked: string[] = [];
  const transport: InteractTransport<InteractElement> = {
    platform: "android", readMode: "hybrid",
    profile: resolveDeviceProfile({ platform: "android", route: "android_dex", readMode: "hybrid", swipeCatchSchema: 2 }),
    size: () => SIZE,
    shot: () => new Promise((r) => { settle.push((data) => r({ data, mimeType: "image/png", px: SIZE })); }),
    ask: async (_purpose, images, qs) => {
      asked.push(...Object.values(images).map((i) => i.data));
      return Object.fromEntries(Object.keys(qs).map((k) => [k, { box: { left: 0.4, right: 0.6, top: 0.4, bottom: 0.6 }, noul: 0.99, confidence: 0.95 }]));
    },
    dispatch: async () => ({ ok: true }),
    readScreen: async () => screen(),
  };
  const engine = createInteractEngine(transport);
  engine.adoptRead(screen(), { settled: true });
  const shots = async (n: number) => { while (settle.length < n) await new Promise((r) => setTimeout(r)); };
  const act = () => { engine.noteMutation(); engine.adoptRead(screen(), { settled: true }); };
  const tap = () => engine.tap({ selector: { kind: "describe", value: "the blue button" }, capture: false });
  return { settle, asked, shots, act, tap };
}

test("a tap overlapped by an action never sends the screen checker the frame from before it", async () => {
  const h = engineHarness();
  const tap = h.tap();
  await h.shots(1);
  h.act();
  h.settle[0]!("before");
  await h.shots(2);
  h.settle[1]!("after");
  await tap;
  expect(h.asked.length).toBeGreaterThan(0);
  expect(h.asked).not.toContain("before");
});

test("a tap whose frame is passed by an action twice says so, and the screen checker is not blamed or asked", async () => {
  const h = engineHarness();
  const tap = h.tap();
  await h.shots(1);
  h.act();
  h.settle[0]!("before");
  await h.shots(2);
  h.act();
  h.settle[1]!("between");
  const out = await tap;
  expect(out.ok).toBe(false);
  expect(out.error).toContain("another operation superseded the screenshot");
  expect(out.error).not.toContain("screen checker did not answer");
  expect(h.asked).toEqual([]);
});
