import { isEditable, type StructuredNode } from "@lusor/format";
import type { SignalRect as ScrollRect } from "./scroll-signal.js";

const IME_PACKAGES: ReadonlySet<string> = new Set([
  "com.google.android.inputmethod.latin",
  "com.android.inputmethod.latin",
  "com.samsung.android.honeyboard",
  "com.sec.android.inputmethod",
  "com.touchtype.swiftkey",
]);

type ScreenSize = { width: number; height: number };

export function keyboardRect(nodes: readonly StructuredNode[], size: ScreenSize | undefined): ScrollRect | undefined {
  if (!size) return undefined;
  const union = (pick: (n: StructuredNode) => boolean): ScrollRect | undefined => {
    let r: ScrollRect | undefined;
    for (const n of nodes) {
      if (!n.bounds || !pick(n)) continue;
      const b = n.bounds;
      r = r ? { left: Math.min(r.left, b.left), top: Math.min(r.top, b.top), right: Math.max(r.right, b.right), bottom: Math.max(r.bottom, b.bottom) } : { ...b };
    }
    return r && r.bottom >= size.height * 0.85 && r.bottom - r.top < size.height * 0.5 ? r : undefined;
  };
  return union((n) => n.input_method === true)
    ?? union((n) => IME_PACKAGES.has(/^([^:/]+):id\//.exec(n.resource_id ?? "")?.[1] ?? ""));
}

export type KeyboardHint = "typed" | "dismissed" | "none";

const DISMISS_VERBS: ReadonlySet<string> = new Set(["back", "home", "recent", "recents", "open_app", "start_app", "stop_app", "kill"]);
const DISMISS_KEY_CODES: ReadonlySet<number> = new Set([3, 4, 66, 84, 111, 160]);

export function keyboardHintAfterVerb(hint: KeyboardHint, verb: string, keyCode?: unknown): KeyboardHint {
  if (verb === "type" || verb === "clear") return "typed";
  if (DISMISS_VERBS.has(verb) || (verb === "key" && typeof keyCode === "number" && DISMISS_KEY_CODES.has(keyCode))) return "dismissed";
  return verb === "tap" && hint === "dismissed" ? "none" : hint;
}

export function keyboardHintAfterCapture(hint: KeyboardHint, nodes: readonly StructuredNode[]): KeyboardHint {
  return focusedEditableBottom(nodes) === undefined ? "none" : hint;
}

export function focusedEditableBottom(nodes: readonly StructuredNode[]): number | undefined {
  let bottom: number | undefined;
  for (const n of nodes) {
    if (n.flags.focused !== true || !n.bounds || !(isEditable(n) || n.class_name.includes("SearchAutoComplete"))) continue;
    bottom = Math.max(bottom ?? n.bounds.bottom, n.bounds.bottom);
  }
  return bottom;
}

export interface KeyboardGuard { rect: ScrollRect; focusedBottom: number | undefined }

const INFERRED_KEYBOARD_TOP = 0.52;

/** The keyboard a swipe must stay off: the IME's own bounds when the tree lists them, else (with a `hint`, Android only) the
 *  lower screen while a text field holds focus or text was typed and no key or screen change has dismissed it since. */
export function keyboardGuard(nodes: readonly StructuredNode[], size: ScreenSize | undefined, hint: KeyboardHint | null): KeyboardGuard | undefined {
  const focusedBottom = focusedEditableBottom(nodes);
  const exact = keyboardRect(nodes, size);
  if (exact) return { rect: exact, focusedBottom };
  if (!size || hint === null || hint === "dismissed" || (hint === "none" && focusedBottom === undefined)) return undefined;
  return { rect: { left: 0, top: Math.round(size.height * INFERRED_KEYBOARD_TOP), right: size.width, bottom: size.height }, focusedBottom };
}

export type SwipeLine = { startX: number; startY: number; endX: number; endY: number; durationMs?: unknown; catch_back_px?: unknown };

const KEYBOARD_MARGIN = 16, LEAST_TRAVEL = 80, TOP_SHARE = 0.14, FIELD_ROOM = 160, LEAST_MS = 120, CATCH_BACK_SHARE = 0.25;

const IOS_LINE_RE =
  /^(?:\[\d+\] )?(\s*)(?:XCUIElementType)?([A-Za-z]+)(?:,\s*\{\{\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\}\s*,\s*\{\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\}\})?(.*)$/;
const IOS_EDITABLE_KIND_RE = /^(?:TextField|SecureTextField|SearchField|TextView)$/;
const IOS_STATE_TAIL_RE = /(?:, (?:Selected|Disabled|Keyboard Focused|Focused))+$/;
const IOS_MIN_KEYS = 4;
const IOS_KEY_MIN_TOP_SHARE = 0.35;
const IOS_KEY_BOTTOM_SHARE = 0.78;
const IOS_KEYBOARD_BOTTOM_SHARE = 0.85;
const IOS_KEYBOARD_MAX_HEIGHT_SHARE = 0.62;
const IOS_KEYBOARD_MIN_WIDTH_SHARE = 0.50;
const IOS_DOCKED_WIDTH_SHARE = 0.80;
const IOS_SUGGESTION_BAR_PT = 48;
const IOS_TOOLBAR_ATTACH_GAP_PT = 64;
const IOS_TOOLBAR_MAX_HEIGHT_PT = 80;
const IOS_TOP_CHROME_SHARE = 0.25;

export function iosKeyboardRect(tree: string, size: ScreenSize | undefined): ScrollRect | undefined {
  if (!size || size.width <= 0 || size.height <= 0 || !tree) return undefined;
  const { width: W, height: H } = size;
  let kb: ScrollRect | undefined;
  let keyUnion: ScrollRect | undefined;
  let keyCount = 0;
  const toolbars: ScrollRect[] = [];

  for (const rawLine of tree.split("\n")) {
    const m = IOS_LINE_RE.exec(rawLine);
    if (!m || m[3] === undefined) continue;
    const cls = m[2]!;
    const x = Number(m[3]), y = Number(m[4]), w = Number(m[5]), h = Number(m[6]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue;
    const rect: ScrollRect = { left: x, top: y, right: x + w, bottom: y + h };
    if (cls === "Keyboard") {
      if (rect.bottom >= H * IOS_KEYBOARD_BOTTOM_SHARE && h < H * IOS_KEYBOARD_MAX_HEIGHT_SHARE && w >= W * IOS_KEYBOARD_MIN_WIDTH_SHARE) {
        kb = kb
          ? { left: Math.min(kb.left, rect.left), top: Math.min(kb.top, rect.top), right: Math.max(kb.right, rect.right), bottom: Math.max(kb.bottom, rect.bottom) }
          : rect;
      }
    } else if (cls === "Key") {
      if (rect.top >= H * IOS_KEY_MIN_TOP_SHARE && rect.bottom <= H + 8) {
        keyCount += 1;
        keyUnion = keyUnion
          ? { left: Math.min(keyUnion.left, rect.left), top: Math.min(keyUnion.top, rect.top), right: Math.max(keyUnion.right, rect.right), bottom: Math.max(keyUnion.bottom, rect.bottom) }
          : rect;
      }
    } else if (cls === "Toolbar") {
      if (rect.top >= H * IOS_TOP_CHROME_SHARE && rect.bottom <= H && h <= IOS_TOOLBAR_MAX_HEIGHT_PT) {
        toolbars.push(rect);
      }
    }
  }

  let rect: ScrollRect | undefined;
  if (kb) {
    rect = keyUnion && keyCount >= IOS_MIN_KEYS
      ? { left: Math.min(kb.left, keyUnion.left), top: Math.min(kb.top, keyUnion.top), right: Math.max(kb.right, keyUnion.right), bottom: Math.max(kb.bottom, keyUnion.bottom) }
      : { ...kb };
    if (rect.right - rect.left >= W * IOS_DOCKED_WIDTH_SHARE && rect.bottom >= H * IOS_KEY_BOTTOM_SHARE) {
      rect = { left: 0, top: rect.top, right: W, bottom: Math.max(rect.bottom, H) };
    }
  } else if (keyUnion && keyCount >= IOS_MIN_KEYS && keyUnion.bottom >= H * IOS_KEY_BOTTOM_SHARE) {
    const top = Math.max(Math.round(H * IOS_TOP_CHROME_SHARE), Math.round(keyUnion.top - IOS_SUGGESTION_BAR_PT));
    const bottom = Math.max(keyUnion.bottom, H);
    if (bottom - top < H * IOS_KEYBOARD_MAX_HEIGHT_SHARE) {
      rect = { left: 0, top, right: W, bottom };
    }
  }

  if (!rect) return undefined;
  for (const tb of toolbars) {
    if (tb.bottom >= rect.top - 8 && tb.bottom <= rect.top + IOS_TOOLBAR_ATTACH_GAP_PT) {
      const nextTop = Math.min(rect.top, tb.top);
      if (rect.bottom - nextTop < H * IOS_KEYBOARD_MAX_HEIGHT_SHARE) {
        rect = { ...rect, top: nextTop };
      }
    }
  }
  return rect;
}

export function iosFocusedEditableBottom(tree: string): number | undefined {
  if (!tree) return undefined;
  let bottom: number | undefined;
  for (const rawLine of tree.split("\n")) {
    const m = IOS_LINE_RE.exec(rawLine);
    if (!m || m[3] === undefined) continue;
    if (!IOS_EDITABLE_KIND_RE.test(m[2]!)) continue;
    const tail = IOS_STATE_TAIL_RE.exec((m[7] ?? "").trim())?.[0] ?? "";
    if (!tail.includes("Focused")) continue;
    const y = Number(m[4]), h = Number(m[6]);
    if (!Number.isFinite(y) || !Number.isFinite(h) || h <= 0) continue;
    bottom = Math.max(bottom ?? y + h, y + h);
  }
  return bottom;
}

export function iosKeyboardGuard(
  tree: string,
  size: ScreenSize | undefined,
  keyboardVisible: boolean | null,
): KeyboardGuard | undefined {
  const focusedBottom = iosFocusedEditableBottom(tree);
  const exact = iosKeyboardRect(tree, size);
  if (exact) return { rect: exact, focusedBottom };
  if (!size || size.width <= 0 || size.height <= 0 || keyboardVisible !== true) return undefined;
  return {
    rect: { left: 0, top: Math.round(size.height * INFERRED_KEYBOARD_TOP), right: size.width, bottom: size.height },
    focusedBottom,
  };
}

/** `swipe` moved above the keyboard: a vertical swipe whose path or endpoint overlaps the keyboard keeps the most travel
 *  that fits between the top of the screen's content (below a focused field) and the keyboard, with a shorter swipe's
 *  duration and catch-back scaled to it. Partial-width keyboards (floating or split) use the same rule: start, end, or a
 *  crossing path that overlaps the keyboard rect is adjusted; a swipe that stays entirely beside it is left alone. */
export function swipeOffKeyboard<S extends SwipeLine>(swipe: S, size: ScreenSize | undefined, guard: KeyboardGuard | undefined): S {
  if (!guard || !size) return swipe;
  const { rect: kb, focusedBottom } = guard;
  const xMin = Math.min(swipe.startX, swipe.endX);
  const xMax = Math.max(swipe.startX, swipe.endX);
  if (xMax < kb.left || xMin > kb.right) return swipe;
  const safeBottom = kb.top - KEYBOARD_MARGIN;
  const dy = swipe.endY - swipe.startY;
  if (Math.abs(swipe.endX - swipe.startX) > Math.abs(dy)) {
    if (swipe.startY < kb.top || safeBottom <= 0) return swipe;
    return { ...swipe, startY: safeBottom, endY: Math.max(0, Math.min(safeBottom, swipe.endY - (swipe.startY - safeBottom))) };
  }
  if (swipe.startY < kb.top && swipe.endY < kb.top) return swipe;
  let safeTop = Math.round(size.height * TOP_SHARE);
  if (focusedBottom !== undefined && focusedBottom < safeBottom - FIELD_ROOM) safeTop = Math.max(safeTop, focusedBottom + KEYBOARD_MARGIN);
  if (safeBottom - safeTop < LEAST_TRAVEL) return swipe;
  const span = Math.abs(dy);
  const travel = Math.min(span, safeBottom - safeTop);
  const placed = dy < 0 ? { startY: safeBottom, endY: safeBottom - travel } : { startY: safeBottom - travel, endY: safeBottom };
  const shortened = travel < span;
  return {
    ...swipe,
    ...placed,
    ...(shortened && typeof swipe.durationMs === "number" ? { durationMs: Math.max(LEAST_MS, Math.round(swipe.durationMs * travel / span)) } : {}),
    ...(typeof swipe.catch_back_px === "number" ? { catch_back_px: Math.min(swipe.catch_back_px, Math.round(travel * CATCH_BACK_SHARE)) } : {}),
  };
}
