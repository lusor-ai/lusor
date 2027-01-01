import { createHash } from "node:crypto";
import type { JevAnswer, JevImage, JevQuestion } from "./checker.js";
import { JevError } from "./checker.js";
import { BOX_TH, isTouchPoint, JEV_YES } from "./frame-box.js";
import type { IosRead, IosWalkIo } from "./crawl-walk.js";

export type InterruptionKind = "passcode" | "faceid" | "modal";
/** Where a close is pressed, in the frame's tap units: `box` is the checker's box around it ([left, top, right, bottom]), `label`
 *  a tree choice's words. */
export interface InterruptionPress { x: number; y: number; box?: readonly [number, number, number, number]; label?: string }
/** What a look at a screen finds: an interruption with the close control to press (null: none boxed), or `refused` (a tree-only
 *  guard that presses nothing); a system banner, which is waited out; or `unsure` when the checker did not answer. */
export type InterruptionSeen =
  | { name: string; kind?: InterruptionKind; press: InterruptionPress | null; refused?: string }
  | { name: string; banner: true }
  | { name: string; unsure: string };
export interface InterruptionJudge<R> { look(r: R): Promise<InterruptionSeen | null> }

export const POPUP_MAX = 3;
export const POPUP_SETTLE_MS = 600;
export const BANNER_WAIT_MS = 1_000;
export const BANNER_LOOKS = 10;

const POPUP_BLOCKER_CRITERIA = {
  passcode: "Passcode prompt (Enter Passcode / lock / keypad)",
  faceid: "Face ID or Touch ID prompt",
  sheet: "Full-width modal sheet with dimmed status-bar strip behind the clock",
  alert: "Popup dialog or alert box over a dimmed screen",
  banner: "System drop-down notification banner (e.g. incoming message, call, or alert) floating over the app at the top",
  none: "None of those are present (normal app page, search screen, or keyboard)",
} as const;

const POPUP_BLOCKER: JevQuestion = {
  type: "choice",
  instructions: "Do you see any of these system overlays or popups covering the app in `screen`? Normal app UI (including search results cards, keyboards, and small status-bar pills like screen sharing or recording) is NOT a blocker.",
  criteria: POPUP_BLOCKER_CRITERIA,
};
const CLOSE_WORDS = "its ×, Close, Cancel, Dismiss, Not Now or Don't Allow button";
const NOTICE_OK = "an OK or Got It button that only dismisses an informational notice (such as a status, offline, or 'Turn on Location Services' alert)";
const UNSAFE_DISMISS = "granting permission, opening Settings, accepting terms, buying, deleting or sending anything";
export const POPUP_BANNER = "Is a drop-down system banner or expanded Dynamic Island card (a notification, an incoming call banner, a low-battery alert, an expanded Live Activity card) drawn below the status bar over the top of `screen`, covering the app's top bar or content? A small pill sitting inside the status bar (a Dynamic Island pill or a colored top-left screen-sharing, recording, timer, location, hotspot or call pill) does not count.";
const POPUP_CLOSE = `The button on the popup, sheet, dialog or prompt covering \`screen\` that closes it safely: prefer ${CLOSE_WORDS} whenever present; otherwise ${NOTICE_OK}. Never select Settings, Allow, Continue, Confirm, or a destructive action.`;
const POPUP_CLOSE_SHOWN = `Does the popup, sheet, dialog or prompt covering \`screen\` show ${CLOSE_WORDS}, or ${NOTICE_OK} without ${UNSAFE_DISMISS}?`;

export const BLOCKER_NAME: Record<InterruptionKind, string> = { passcode: "the phone's passcode prompt", faceid: "the Face ID prompt", modal: "a popup over the app" };
const TOP_BANNER = "a system banner over the top of the screen";
const SCREEN_POPUP = "a popup over the app";
const SAME_PRESS_PT = 8;

type ParsedBlocker =
  | { ok: true; choice: string; none: number; probabilities: Record<string, number> }
  | { ok: false; error: string };

function parseBlockerAnswer(a: Record<string, JevAnswer>): ParsedBlocker {
  const b = a.blocker;
  if (!b?.choice || !Object.hasOwn(POPUP_BLOCKER_CRITERIA, b.choice)) {
    return { ok: false, error: "the screen checker did not say what blocks the screen" };
  }
  const ps = b.probabilities && typeof b.probabilities === "object" && !Array.isArray(b.probabilities) ? b.probabilities : {};
  const none = Object.hasOwn(ps, "none") && typeof ps.none === "number" ? ps.none : b.choice === "none" ? b.confidence : 1 - (b.confidence ?? NaN);
  if (typeof none !== "number" || !Number.isFinite(none)) {
    return { ok: false, error: "the screen checker did not say how sure it is of what blocks the screen" };
  }
  return { ok: true, choice: b.choice, none, probabilities: ps };
}

export function isUsableInterruptionAnswers(a: Record<string, JevAnswer>): boolean {
  return parseBlockerAnswer(a).ok;
}

function blockerOf(a: Record<string, JevAnswer>, W: number, H: number): InterruptionSeen | null {
  const parsed = parseBlockerAnswer(a);
  if (!parsed.ok) throw new JevError(parsed.error);
  if (1 - parsed.none <= JEV_YES) return null;
  const crit = Object.keys(POPUP_BLOCKER_CRITERIA);
  const best = (parsed.choice !== "none" ? parsed.choice : crit.filter((k) => k !== "none").sort((x, y) => (parsed.probabilities[y] ?? 0) - (parsed.probabilities[x] ?? 0))[0]) ?? "alert";
  if (best === "banner") return { name: TOP_BANNER, banner: true };
  const kind: InterruptionKind = best === "passcode" || best === "faceid" ? best : "modal";
  return { name: BLOCKER_NAME[kind], kind, press: boxedClose(a, W, H) };
}

function boxedClose(a: Record<string, JevAnswer>, W: number, H: number): InterruptionPress | null {
  const shown = a.shown?.noul, b = a.close?.box, conf = a.close?.confidence;
  if (!(typeof shown === "number" && shown >= JEV_YES) || !b) return null;
  if (typeof conf === "number" && conf < BOX_TH) return null;
  const { left: l, right: r, top: t, bottom: btm } = b;
  if (![l, r, t, btm].every((v) => typeof v === "number" && Number.isFinite(v)) || !(r! > l! && btm! > t!)) return null;
  const x = Math.round(((l! + r!) / 2) * W), y = Math.round(((t! + btm!) / 2) * H);
  if (!(W > 0 && H > 0) || !isTouchPoint({ x, y }, { width: W, height: H })) return null;
  return { x, y, box: [l! * W, t! * H, r! * W, btm! * H] };
}

/** One frame the checker judges, with its size in the tap units a press is sent in. */
export interface InterruptionFrame { shot: JevImage; size: { width: number; height: number }; prefetch?: true; signal?: AbortSignal }
export interface InterruptionJev {
  ask(
    purpose: string,
    images: Record<string, JevImage>,
    questions: Record<string, JevQuestion>,
    opts?: { partial?: boolean; signal?: AbortSignal; acceptAnswers?: (answers: Record<string, JevAnswer>) => boolean },
  ): Promise<Record<string, JevAnswer>>;
}

export async function jevInterruption(f: InterruptionFrame, checker: InterruptionJev): Promise<InterruptionSeen | null> {
  const a = await checker.ask("interruption: what blocks the app", { screen: f.shot }, {
    blocker: POPUP_BLOCKER,
    close: { type: "box", instructions: POPUP_CLOSE },
    shown: { type: "noul", instructions: POPUP_CLOSE_SHOWN },
  }, { partial: true, acceptAnswers: isUsableInterruptionAnswers, ...(f.signal ? { signal: f.signal } : {}) });
  return blockerOf(a, f.size.width, f.size.height);
}

const LOOKS_KEPT = 32;
export type InterruptionAnswers = Map<string, { seen: Promise<InterruptionSeen | null>; got?: InterruptionSeen | null }>;
export interface InterruptionClearEntry {
  seq: number;
  data: string;
  width: number;
  height: number;
}
export interface InterruptionInflightEntry {
  seq: number;
  data: string;
  width: number;
  height: number;
  prefetch: boolean;
  consumed: boolean;
  canceled: boolean;
  promise: Promise<InterruptionSeen | null>;
}
export interface InterruptionOneShotEntry {
  seq: number;
  data: string;
  width: number;
  height: number;
  seen: InterruptionSeen;
}
export interface InterruptionClearCache {
  seq: () => number;
  blocked: () => boolean;
  last: InterruptionClearEntry | null;
  inflight?: Map<string, InterruptionInflightEntry>;
  oneShot?: InterruptionOneShotEntry | null;
}

const clearCaches = new WeakMap<InterruptionAnswers, InterruptionClearCache>();

export function bindInterruptionClear(
  kept: InterruptionAnswers,
  opts: Pick<InterruptionClearCache, "seq" | "blocked">,
): InterruptionClearCache {
  const cache: InterruptionClearCache = { ...opts, last: null, inflight: new Map(), oneShot: null };
  clearCaches.set(kept, cache);
  return cache;
}

function matchesExactFrame(
  entry: { seq: number; data: string; width: number; height: number },
  seq: number,
  f: InterruptionFrame,
): boolean {
  return entry.seq === seq && entry.width === f.size.width && entry.height === f.size.height && entry.data === f.shot.data;
}

/** The interruption check asked once per picture: answers are kept by the picture's bytes, a failed call included. */
export function interruptionLook(
  checker: InterruptionJev,
  kept: InterruptionAnswers = new Map(),
  clear?: InterruptionClearCache,
): (f: InterruptionFrame) => Promise<InterruptionSeen | null> {
  const activeClear = clear ?? clearCaches.get(kept);
  const ask = (f: InterruptionFrame) => jevInterruption(f, checker).catch((e: unknown): InterruptionSeen =>
    ({ name: SCREEN_POPUP, unsure: `may cover the app (the screen checker did not answer: ${e instanceof Error ? e.message : String(e)})` }));
  return async (f) => {
    const hash = createHash("sha256").update(f.shot.data).digest("base64");
    if (activeClear) {
      const isPrefetch = f.prefetch === true;
      for (;;) {
        if (isPrefetch && f.signal?.aborted) return null;
        const seq = activeClear.seq();
        const inflight = activeClear.inflight ?? (activeClear.inflight = new Map());
        if (activeClear.last && activeClear.last.seq !== seq) activeClear.last = null;
        if (activeClear.oneShot && activeClear.oneShot.seq !== seq) activeClear.oneShot = null;
        for (const [k, entry] of inflight) {
          if (entry.seq !== seq) inflight.delete(k);
        }
        const blocked = activeClear.blocked();
        const key = `${seq}:${f.size.width}x${f.size.height}:${hash}`;
        if (blocked) {
          activeClear.last = null;
          activeClear.oneShot = null;
          if (isPrefetch) return null;
        } else {
          if (activeClear.last && matchesExactFrame(activeClear.last, seq, f)) return null;
          if (activeClear.oneShot && matchesExactFrame(activeClear.oneShot, seq, f)) {
            const hit = activeClear.oneShot.seen;
            if (!isPrefetch) activeClear.oneShot = null;
            return hit;
          }
          const existing = inflight.get(key);
          if (existing && matchesExactFrame(existing, seq, f)) {
            if (!isPrefetch) existing.consumed = true;
            const result = await existing.promise;
            if (!isPrefetch && existing.prefetch && existing.canceled) continue;
            return result;
          }
        }
        const entry: InterruptionInflightEntry = {
          seq,
          data: f.shot.data,
          width: f.size.width,
          height: f.size.height,
          prefetch: isPrefetch,
          consumed: !isPrefetch,
          canceled: false,
          promise: Promise.resolve(null),
        };
        const promise = ask(f).then((s) => {
          const prefetchCanceled = isPrefetch && f.signal?.aborted === true && s !== null && "unsure" in s;
          entry.canceled = prefetchCanceled;
          if (inflight.get(key) === entry) inflight.delete(key);
          const currentSeq = activeClear.seq();
          if (currentSeq !== seq) {
            if (activeClear.last && activeClear.last.seq !== currentSeq) activeClear.last = null;
            if (activeClear.oneShot && activeClear.oneShot.seq !== currentSeq) activeClear.oneShot = null;
            return s;
          }
          if (activeClear.blocked()) {
            activeClear.last = null;
            activeClear.oneShot = null;
            return s;
          }
          if (prefetchCanceled) return s;
          if (s === null) {
            activeClear.last = { seq, data: f.shot.data, width: f.size.width, height: f.size.height };
            activeClear.oneShot = null;
            return s;
          }
          activeClear.last = null;
          if (entry.prefetch && !entry.consumed) {
            activeClear.oneShot = { seq, data: f.shot.data, width: f.size.width, height: f.size.height, seen: s };
          } else {
            activeClear.oneShot = null;
          }
          return s;
        });
        entry.promise = promise;
        if (!blocked && !f.signal?.aborted) inflight.set(key, entry);
        return promise;
      }
    }
    const key = `${f.size.width}x${f.size.height}:${hash}`;
    const k = kept.get(key);
    if (k) return k.seen;
    const seen = ask(f);
    kept.set(key, { seen });
    seen.then((s) => {
      const e = kept.get(key);
      if (e?.seen === seen) e.got = s;
    });
    const ordinary = [...kept].filter(([, e]) => e.got !== undefined && !(e.got && "unsure" in e.got));
    if (ordinary.length > LOOKS_KEPT) kept.delete(ordinary[0]![0]);
    return seen;
  };
}

/** An interruption the walk could not get past. `person` false: the run was stopped meanwhile. `unsure`: the checker could not
 *  answer, or a banner stayed; nothing was pressed. */
export class InterruptionStop extends Error {
  constructor(message: string, readonly person = true, readonly unsure = false) { super(message); }
}

type Interruption = Extract<InterruptionSeen, { press: InterruptionPress | null }>;
const sameInterruption = (a: Interruption, b: InterruptionSeen | null): boolean => !!b && "press" in b && (a.kind ?? a.name) === (b.kind ?? b.name)
  && (!b.press || (!!a.press && Math.abs(a.press.x - b.press.x) <= SAME_PRESS_PT && Math.abs(a.press.y - b.press.y) <= SAME_PRESS_PT));

/**
 * The one interruption step every walk and read runs. With `haltOnInterruption` any interruption stops at once, nothing pressed.
 * Otherwise each is backed out of once: its close control pressed (the tree choice on a tree-only read, else the centre of the box
 * the checker drew), or the Back key where the platform has one and no close control was boxed; the read after it must show it
 * gone. A system banner is waited out. Returns the read with no interruption on it; throws InterruptionStop.
 */
export async function pastInterruptions<R>(r0: R, o: {
  haltOnInterruption: boolean; notes: string[]; page: { closed: number };
  judge: InterruptionJudge<R>;
  read(): Promise<R>;
  tap(p: InterruptionPress, kind: InterruptionKind | undefined): Promise<string | null>;
  back?(): Promise<string | null>;
  sleep(ms: number): Promise<boolean>;
}): Promise<R> {
  const ask = "nothing was pressed; a person must answer it";
  let r = r0, seen = await o.judge.look(r);
  for (let banners = 0; ;) {
    if (!seen) return r;
    if ("banner" in seen) {
      if (++banners >= BANNER_LOOKS) throw new InterruptionStop(`${seen.name} stayed through ${BANNER_LOOKS} looks: nothing on it was read or pressed`, true, true);
      if (await o.sleep(BANNER_WAIT_MS)) throw new InterruptionStop("stopped (the run was stopped)", false);
      r = await o.read();
      seen = await o.judge.look(r);
      continue;
    }
    if ("unsure" in seen) throw new InterruptionStop(`${seen.name} ${seen.unsure}: nothing was pressed`, true, true);
    if (o.haltOnInterruption) throw new InterruptionStop(`${seen.name} is open and haltOnInterruption is true: ${ask}`);
    if (o.page.closed >= POPUP_MAX) throw new InterruptionStop(`${POPUP_MAX} interruptions were closed on this page and another is open, ${seen.name}: nothing more was pressed`);
    if (seen.refused) throw new InterruptionStop(`${seen.name} ${seen.refused}: ${ask}`);
    const how = seen.press ? (seen.press.label ? JSON.stringify(seen.press.label) : "its close control") : "the Back key";
    const failed = seen.press ? await o.tap(seen.press, seen.kind) : o.back ? await o.back() : undefined;
    if (failed === undefined) throw new InterruptionStop(`${seen.name} shows no close control the screen checker boxed: ${ask}`);
    if (failed) throw new InterruptionStop(`${seen.name}: pressing ${how} failed (${failed})`);
    if (await o.sleep(POPUP_SETTLE_MS)) throw new InterruptionStop("stopped (the run was stopped)", false);
    r = await o.read();
    const after = await o.judge.look(r);
    if (sameInterruption(seen, after)) throw new InterruptionStop(`${seen.name} did not close after ${how}: a person must close it`);
    o.notes.push(`closed ${seen.name} with ${how}`);
    o.page.closed++;
    seen = after;
  }
}

/**
 * The walk's io with the interruption step on every read (`io.popup` judges them). The count closed on a page starts again at
 * each tap or Back the walk sends. A closed passcode or Face ID prompt on an iPhone marks the read `passcodeClosed`. An
 * interruption that stops the walk refuses the read with `needsHelp`; with `unsureOwnPage` an unanswered one also carries
 * `popupUnsure`, so a walk on a row's page can give up that page alone. An io that judges nothing is returned as it is.
 */
export function interruptionIo(io: IosWalkIo, halt: boolean | (() => boolean), notes: string[], unsureOwnPage = false): IosWalkIo {
  const judge = io.popup;
  if (!judge) return io;
  class Unread extends Error { constructor(readonly refused: { error: string; needsHelp?: true; popupUnsure?: true }) { super(refused.error); } }
  const page = { closed: 0 };
  const backKey = !!io.platform?.backKey;
  return {
    ...io,
    send: (verb, params, label, sendSignal) => {
      if (verb === "tap" || verb === "back") page.closed = 0;
      return sendSignal !== undefined
        ? io.send(verb, params, label, sendSignal)
        : label === undefined ? io.send(verb, params) : io.send(verb, params, label);
    },
    read: async (fresh, readSignal) => {
      const abortedErr = () => ({ error: io.halt() ?? (io.signal?.aborted ? "stopped (the run was stopped)" : "device_timeout: read timed out") });
      const sleepBounded = async (ms: number): Promise<boolean> => {
        if (!readSignal) return io.sleep(ms);
        if (readSignal.aborted) return true;
        let onAbort: (() => void) | undefined;
        const aborted = new Promise<boolean>((resolve) => {
          onAbort = () => resolve(true);
          readSignal.addEventListener("abort", onAbort, { once: true });
        });
        try {
          return await Promise.race([io.sleep(ms).catch(() => true), aborted]);
        } finally {
          if (onAbort) readSignal.removeEventListener("abort", onAbort);
        }
      };
      if (readSignal?.aborted) return abortedErr();
      const r0 = await io.read(fresh, readSignal);
      if ("error" in r0) return r0;
      if (readSignal?.aborted) return abortedErr();
      try {
        let passcodeClosed = false;
        const r = await pastInterruptions<IosRead>(r0, {
          haltOnInterruption: typeof halt === "function" ? halt() : halt, notes, page,
          judge: {
            look: async (r) => {
              if (readSignal?.aborted) throw new Unread(abortedErr());
              const seen = await judge.look(r);
              if (readSignal?.aborted) throw new Unread(abortedErr());
              return seen;
            },
          },
          read: async () => {
            if (readSignal?.aborted) throw new Unread(abortedErr());
            const r = await io.read(true, readSignal);
            if ("error" in r) throw new Unread(r);
            if (readSignal?.aborted) throw new Unread(abortedErr());
            return r;
          },
          tap: async (p, kind) => {
            if (readSignal?.aborted) throw new Unread(abortedErr());
            const s = readSignal ? await io.send("tap", { x: p.x, y: p.y }, undefined, readSignal) : await io.send("tap", { x: p.x, y: p.y });
            if (readSignal?.aborted) throw new Unread(abortedErr());
            if (s.ok && !backKey && (kind === "passcode" || kind === "faceid")) passcodeClosed = true;
            return s.ok ? null : s.error;
          },
          ...(backKey ? { back: async () => {
            if (readSignal?.aborted) throw new Unread(abortedErr());
            const s = readSignal ? await io.send("back", {}, undefined, readSignal) : await io.send("back", {});
            if (readSignal?.aborted) throw new Unread(abortedErr());
            return s.ok ? null : s.error;
          } } : {}),
          sleep: async (ms) => {
            if (readSignal?.aborted) throw new Unread(abortedErr());
            const stopped = await sleepBounded(ms);
            if (readSignal?.aborted) throw new Unread(abortedErr());
            return stopped;
          },
        });
        return passcodeClosed ? { ...r, passcodeClosed: true } : r;
      } catch (e) {
        if (e instanceof Unread) return e.refused;
        if (e instanceof InterruptionStop) {
          if (!e.person) return { error: e.message };
          return { error: e.message, needsHelp: true, ...(e.unsure && unsureOwnPage ? { popupUnsure: true as const } : {}) };
        }
        throw e;
      }
    },
  };
}
