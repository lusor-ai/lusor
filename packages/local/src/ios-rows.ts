import { parseIosTreeValue } from "./ios-value.js";
import { parseTree } from "./element-ids.js";
import { Guard } from "typebox/guard";
import type { IosScrollTarget, IosSpan } from "./ios-scroll-areas.js";
import { iosNextPageIn, SEARCH_GLASS_PAD, searchGlassFrom, underGlass } from "./rows.js";
import type { WalkShape } from "./scroll-planner.js";
export {
  IOS_DRAG_SHARE, IOS_SHAPE, SWIPE_CATCH_AFTER_MS, SWIPE_CATCH_HOLD_MS, SWIPE_MIN_TRAVEL, SWIPE_MS, SWIPE_TRAVEL_MAX, flickKeys, flickPageTravel,
  flickTravel, iosFlick, nativePageTravel, pageMove, pageMoveKeys, type WalkShape,
} from "./scroll-planner.js";
import { IOS_BAR_MIN_PT } from "./ios-status-bar-tap.js";
import type { JevImage } from "./checker.js";
import { LISTING_APP, UNNAMED } from "./listing-tree.js";

export interface IosRead { tree: string; full: string; app: string; shot?: JevImage; still?: true; span?: (list: IosScrollTarget) => IosSpan | undefined;
  word?: (list: IosScrollTarget) => { forward?: boolean; backward?: boolean } | undefined }

export interface WalkTree {
  titleOf(full: string, W: number, H: number): string | null;
  pageTitles?(full: string, W: number, H: number): string[];
  navBottom(full: string, H: number): number;
  barTop(full: string, H: number): number;
  cells(full: string): TCell[];
  listFrame(full: string): Frame | null;
  topUncounted?(full: string): boolean;
  swipeStart(full: string, dir: "down" | "up", W: number, H: number, avoid?: number, span?: readonly [number, number]): [number, number] | string;
  switchValues(full: string): Map<string, string>;
  rowSwitches?(full: string, frame: Frame): Map<string, string>;
  rootLabel(full: string): string | null;
  backButton(full: string, H: number): Frame | null;
  closeButton?(full: string, W: number, H: number): { frame: Frame; navBar: boolean } | null;
  onePage(full: string): boolean;
  pageHazards(full: string): { adjustable: boolean; ctls: Frame[] };
  nextPage(full: string, l: Frame, lastTop: number, W: number, H: number): ReturnType<typeof iosNextPageIn>;
  shape?: WalkShape;
  backKey?: boolean;
  scrolled?(full: string): boolean | null;
  topSwipe?(full: string, W: number, H: number): Record<string, unknown> | string;
  inPlace?(full: string): boolean;
  emptyList?(full: string): boolean | string;
  rowHazard(full: string, c: TCell, loadMore?: boolean): ((x: number, y: number) => boolean) | string;
  nameAt(full: string, c: TCell): [number, number] | null;
  canScrollForward?(r: IosRead, H: number): boolean | undefined;
  rowKey?(c: TCell): string;
  twinTreeTap?: true;
  fields?: (full: string) => Array<[string, string]>;
  pageKey?(full: string): string | null;
  pageBlank?(full: string, H: number): boolean;
  untitledKey?(full: string, W: number, H: number): string | null;
  backReads?: number;
  phone?: { questions(instructions: string): string; on: string };
  rowStates?: boolean;
  positions?: true;
}
export const BOX_SLACK = 8;
export const CONTROL_MARGIN = 24;
const SWIPE_STARTS = { down: [0.85, 0.8, 0.88, 0.75, 0.7], up: [0.15, 0.2, 0.25, 0.3] } as const;

const UNDER_START = /^[ \t]*(?:Switch|Toggle|SegmentedControl|ColorWell|PageIndicator|RatingIndicator|ScrollBar), \{\{(-?[\d.]+), (-?[\d.]+)\}, \{(-?[\d.]+), (-?[\d.]+)\}\}/gm;
const ADJUSTABLE = /^[ \t]*(?:PickerWheel|Picker|DatePicker|Slider|Stepper),/m;


export type Frame = readonly [number, number, number, number];
interface TNode { readonly depth: number; readonly role: string; readonly frame: Frame | null; readonly label: string | null; readonly id: string | null; readonly value: string | null; readonly placeholder: string | null }
export interface TCell { frame: Frame; label: string | null; id: string | null; kids: TNode[]; switch: boolean; name: string | null;
  ident: string | null; key: string; header: boolean; texts: string[];
  partial?: boolean;
  listCut?: boolean;
  checked?: boolean;
  chipTick?: boolean;
  carousel?: number;
  trailing?: boolean;
  at?: number }

const LINE = /^(?:\[\d+\] )?( *)(\w+)(?:, (.*))?$/;
const FRAME = /\{\{(-?[\d.]+), (-?[\d.]+)\}, \{(-?[\d.]+), (-?[\d.]+)\}\}/;
const FIELD_END = String.raw`'(?=, [A-Za-z][\w ]*(?:[:,]|$)| · e\d+\s*$|\s*$)`;
const LABEL = new RegExp(String.raw`label: '((?:\\.|[^\\])*?)` + FIELD_END);
const IDENT = new RegExp(String.raw`identifier: '((?:\\.|[^\\])*?)` + FIELD_END);
const PLACEHOLDER = new RegExp(String.raw`placeholderValue: '((?:\\.|[^\\])*?)` + FIELD_END);

let parsedTree: string | undefined, parsedNodes: readonly TNode[] = [];
export function treeNodes(tree: string): readonly TNode[] {
  if (tree === parsedTree) return parsedNodes.slice();
  const out: TNode[] = [];
  for (const raw of tree.split("\n")) {
    const m = LINE.exec(raw);
    if (!m) continue;
    const rest = m[3] ?? "";
    const f = FRAME.exec(rest), lab = LABEL.exec(rest), ident = IDENT.exec(rest), val = parseIosTreeValue(f ? rest.slice(f.index + f[0].length) : rest), ph = PLACEHOLDER.exec(rest);
    out.push(Object.freeze({ depth: m[1]!.length, role: m[2]!, frame: f ? Object.freeze([Number(f[1]), Number(f[2]), Number(f[3]), Number(f[4])] as const) : null,
      label: lab ? lab[1]! : null, id: ident ? ident[1]! : null, value: val ?? null, placeholder: ph ? ph[1]! : null }));
  }
  parsedTree = tree; parsedNodes = out;
  return out.slice();
}

const PASSCODE_MARK = /^(?:passcode field|use passcode)$|\b(?:enter|verify)\b.*\bpasscode\b/i;
const ONE_TIME_CODE = /\b(?:one time|verification|otp|sms|text message|email|sent)\b/i;
const AUTH_ID = /^com\.apple\.(?:LocalAuthentication|CoreAuthUI)\b/i;
const asWords = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const DEVICE_PASSCODE = /\b(?:iphone|ipad|screen time|touch id)\b/i;
const passcodeMark = (text: string) => {
  const w = asWords(text);
  if (!PASSCODE_MARK.test(w)) return false;
  const own = asWords(text.replace(/[“"][^”"]*[”"]/gu, " "));
  return DEVICE_PASSCODE.test(own) || !ONE_TIME_CODE.test(own);
};
export const passcodePrompt = (full: string): boolean => promptRead(full, passcodeMark);

function promptRead(full: string, mark: (text: string) => boolean): boolean {
  const stack: Array<[number, string]> = [];
  for (const n of treeNodes(full)) {
    while (stack.length && stack[stack.length - 1]![0] >= n.depth) stack.pop();
    const inRow = n.role === "Switch" || n.role === "Cell" || stack.some(([, r]) => r === "Switch" || r === "Cell");
    stack.push([n.depth, n.role]);
    if (inRow) continue;
    if ((n.label && mark(n.label)) || (n.value && mark(n.value)) || (n.id && AUTH_ID.test(n.id))) return true;
    if (n.role === "NavigationBar" && n.id && mark(n.id)) return true;
  }
  return false;
}

export function conclusiveRead(full: string): boolean {
  const stack: Array<[number, string]> = [];
  for (const n of treeNodes(full)) {
    while (stack.length && stack[stack.length - 1]![0] >= n.depth) stack.pop();
    const under = stack.some(([, r]) => r === "Application" || r === "Alert" || r === "Sheet");
    const inBar = stack.some(([, r]) => r === "StatusBar");
    stack.push([n.depth, n.role]);
    if (!under || inBar || n.role === "Window" || n.role === "StatusBar" || n.id?.startsWith("card:")) continue;
    if (!(n.label?.trim() || n.value || n.id)) continue;
    if (!n.frame || n.frame[1] + n.frame[3] > IOS_BAR_MIN_PT) return true;
  }
  return false;
}

export const DISMISS_LABEL = /^(?:close|cancel|not now|no thanks|no,? thanks|skip|dismiss|maybe later|later|remind me later|don['’]t allow|do not allow|deny|×|✕|x)$/i;

export function promptClose(full: string): Frame | null {
  const close = (label: string) => {
    const w = label.replace(/\s*\([^)]*\)\s*$/u, "").replace(/([a-z])([A-Z])/gu, "$1 $2").trim();
    return DISMISS_LABEL.test(w) || /^x ?mark$/iu.test(w);
  };
  const stack: Array<[number, string]> = [];
  for (const n of treeNodes(full)) {
    while (stack.length && stack[stack.length - 1]![0] >= n.depth) stack.pop();
    const inRow = stack.some(([, r]) => r === "Cell");
    stack.push([n.depth, n.role]);
    if (!inRow && n.frame && (n.role === "Button" || n.role === "StaticText") && n.label && close(n.label)) return n.frame;
  }
  return null;
}

export function rootLabel(full: string): string | null {
  return treeNodes(full).find((n) => n.role === "Application")?.label ?? null;
}

function backButton(full: string, H: number): Frame | null {
  const ns = treeNodes(full);
  if (flatTree(ns)) return ns.find((n) => n.role === "Button" && n.id === "BackButton" && n.frame && n.frame[1] < H / 4)?.frame ?? null;
  const nav = ns.find((n) => n.role === "NavigationBar" && n.frame && n.frame[1] < H / 4);
  if (!nav) return null;
  const [x, y, w, h] = nav.frame!;
  for (const n of ns) {
    const f = n.frame;
    if (n.role === "Button" && n.id === "BackButton" && f && x - 0.5 <= f[0] && f[0] + f[2] <= x + w + 0.5 && y - 0.5 <= f[1] && f[1] + f[3] <= y + h + 0.5) return f;
  }
  return null;
}

const SHEET_CLOSE = /^(?:×|✕|x|x ?mark|close|cross|dismiss|cancel|done)(?: (?:button|icon|circle|fill|outline|small|large))*$/;
const HEADER_ITEM = /^(?:StaticText|Button|Link|Image|Switch|Toggle|TextField|SecureTextField|SearchField)$/;
const BODY = /^(?:Table|CollectionView|ScrollView|Cell)$/;
function within(ns: readonly TNode[], role: RegExp): boolean[] {
  const stack: Array<[number, string]> = [];
  return ns.map((n) => {
    while (stack.length && stack[stack.length - 1]![0] >= n.depth) stack.pop();
    const under = stack.some(([, r]) => role.test(r));
    stack.push([n.depth, n.role]);
    return under;
  });
}
function headerRow(ns: readonly TNode[], body: readonly boolean[], H: number): Frame | null {
  const inBar = within(ns, /^StatusBar$/);
  let top: Frame | null = null;
  for (const [i, n] of ns.entries()) {
    const f = n.frame;
    if (inBar[i] || body[i] || !f || f[2] <= 0 || f[3] <= 0 || f[1] + f[3] <= IOS_BAR_MIN_PT || !HEADER_ITEM.test(n.role) || !(n.label?.trim() || n.id)) continue;
    if (!top || f[1] < top[1]) top = f;
  }
  return top && top[1] + top[3] < H / 4 ? top : null;
}

const inCorner = (f: Frame, W: number) => f[0] + f[2] <= W / 4 || f[0] >= (W * 3) / 4;

function closeButton(full: string, W: number, H: number): { frame: Frame; navBar: boolean } | null {
  const words = (l: string) => l.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/[\s._-]+/gu, " ").trim().toLowerCase();
  const done = (n: TNode) => words(n.label!).startsWith("done");
  const ns = treeNodes(full), nav = ns.find((n) => n.role === "NavigationBar" && n.frame && n.frame[1] < H / 4)?.frame;
  const body = nav ? [] : within(ns, BODY), bar = nav ?? headerRow(ns, body, H);
  if (!bar) return null;
  const hits = ns.filter((n, i) => !body[i] && n.role === "Button" && n.frame && n.frame[1] < bar[1] + bar[3] && n.frame[1] + n.frame[3] > bar[1] && n.label && SHEET_CLOSE.test(words(n.label)));
  const hit = nav ? hits.find((n) => !done(n)) ?? hits[0] : hits.find((n) => !done(n) && inCorner(n.frame!, W));
  return hit ? { frame: hit.frame!, navBar: !!nav } : null;
}

const drawnTree = (full: string) => full.split("\n", 1)[0]!.endsWith(`label: '${LISTING_APP}'`);
const OCR_BACK_GLYPH = /^[<>》入]$/;
const titledIn = (full: string) => {
  const ocr = drawnTree(full);
  return (t: string | null): t is string => !!t && !(ocr && OCR_BACK_GLYPH.test(t.trim()));
};

export function titleOf(full: string, W: number, H: number): string | null {
  const ns = treeNodes(full), titled = titledIn(full);
  for (const [i, n] of ns.entries()) {
    if (n.role !== "NavigationBar" || !n.frame || n.frame[1] < 0 || n.frame[1] >= H / 4) continue;
    const barTitle = [n.id, n.label].find(titled);
    if (barTitle) return barTitle;
    const [x, y, w, h] = n.frame;
    const geo = (m: TNode) => m.role === "StaticText" && titled(m.label) && !!m.frame && x <= m.frame[0] && m.frame[0] + m.frame[2] <= x + w + 0.5 && y <= m.frame[1] && m.frame[1] + m.frame[3] <= y + h + 0.5;
    const under: TNode[] = [];
    for (let j = i + 1; j < ns.length && ns[j]!.depth > n.depth; j++) under.push(ns[j]!);
    const d = Math.min(...under.map((m) => m.depth)), own = under.filter((m) => m.depth === d && geo(m));
    const inScroller = (k: number) => { for (let j = k - 1, d = ns[k]!.depth; j >= 0 && d > 0; j--) if (ns[j]!.depth < d) { if (/^(?:Table|CollectionView|ScrollView|Cell)$/.test(ns[j]!.role)) return true; d = ns[j]!.depth; } return false; };
    const inside = own.length ? own : ns.filter((m, k) => geo(m) && !inScroller(k));
    if (inside.length) return inside.reduce((a, b) => (Math.abs(b.frame![0] + b.frame![2] / 2 - W / 2) < Math.abs(a.frame![0] + a.frame![2] / 2 - W / 2) ? b : a)).label;
  }
  return null;
}

function navTitled(full: string, H: number): boolean {
  const ns = treeNodes(full), titled = titledIn(full);
  return ns.some((n, i) => {
    if (n.role !== "NavigationBar" || !n.frame || n.frame[1] < 0 || n.frame[1] >= H / 4) return false;
    if (titled(n.id) || titled(n.label)) return true;
    for (let j = i + 1; j < ns.length && ns[j]!.depth > n.depth; j++) if (ns[j]!.role === "StaticText" && titled(ns[j]!.label)) return true;
    return false;
  });
}

export function iosUntitledKey(full: string, _W: number, H: number): string | null {
  if (navTitled(full, H)) return null;
  const l = treeNodes(full).find((n) => (n.role === "Table" || n.role === "CollectionView" || n.role === "ScrollView") && n.frame);
  if (l) return `${rootLabel(full) ?? ""}|${l.role}|${Math.round(l.frame![0])}-${Math.round(l.frame![0] + l.frame![2])}`;
  const run = flatRun(treeNodes(full));
  return run ? `${rootLabel(full) ?? ""}|rows|${Math.round(run.x0)}-${Math.round(run.x1)}` : null;
}

function flatTree(ns: readonly TNode[]): boolean {
  return !ns.some((n) => /^(?:Window|NavigationBar|Table|CollectionView|ScrollView|Cell)$/.test(n.role));
}
export function iosFlat(full: string): boolean {
  return flatTree(treeNodes(full));
}

const FLAT_ROW = /^(?:Button|Switch|Toggle|Link)$/;
function flatCells(ns: readonly TNode[]): TCell[] {
  if (!flatTree(ns)) return [];
  const bar = flatBar(ns), cand = ns.flatMap((n, i) => (n.frame && FLAT_ROW.test(n.role) && (n.label || n.id) && n.frame[3] > 0 && n.frame[2] > 0
    && !(bar && n.frame[1] >= bar.top - 0.5) ? [i] : []));
  if (!cand.length) return [];
  const depth = Math.min(...cand.map((i) => ns[i]!.depth)), rows = flatColumn(ns, cand.filter((i) => ns[i]!.depth === depth));
  return rows.map((i, k) => {
    const n = ns[i]!, label = n.label && n.label.trim() ? n.label : null, ident = n.id ?? null;
    const name = (label ?? ident)?.split(", ")[0]!.trim() ?? null;
    return { frame: n.frame!, label: n.label, id: ident, kids: [n], switch: n.role === "Switch" || n.role === "Toggle", name,
      ident, key: `${ident ?? ""}|${name ?? ""}`, header: false, texts: label ? [label] : [], ...(k === rows.length - 1 ? { trailing: true } : {}) };
  });
}
const FLAT_COL_TOL = 2, FLAT_ROW_MIN_W = 0.75, FLAT_MIN_ROWS = 3;
const FLAT_CONTENT_ROLE = /^(?:StaticText|Button|Switch|Toggle|Link|TextField|SecureTextField|TextView|CheckBox|Image|Slider|Stepper|SegmentedControl)$/;
const FLAT_BODY_MIN_VIEWPORT = 0.5, FLAT_RUN_MIN_BODY = 0.5, FLAT_BACKDROP_SHARE = 0.85;
function treeWidth(ns: readonly TNode[]): number {
  const appW = ns.find((n) => n.role === "Application" && n.frame && n.frame[2] > 0)?.frame?.[2];
  if (appW !== undefined) return appW;
  const fr = ns.flatMap((n) => (n.frame ? [n.frame] : []));
  return Math.max(0, Math.min(...fr.map((f) => f[0]))) + Math.max(...fr.map((f) => f[0] + f[2]));
}
function flatViewportHeight(ns: readonly TNode[]): number {
  const appH = ns.find((n) => n.role === "Application" && n.frame && n.frame[3] > 0)?.frame?.[3];
  if (appH !== undefined) return appH;
  let height = 0;
  for (const n of ns) if (n.frame && n.frame[3] > 0) height = Math.max(height, n.frame[1] + n.frame[3]);
  return height;
}
function flatEmbeddedGroup(ns: readonly TNode[], col: readonly number[], screenW: number): boolean {
  const screenH = flatViewportHeight(ns);
  if (screenH <= 0) return false;
  let barLimit = screenH;
  for (const n of ns) {
    const f = n.frame;
    if (!f || f[2] <= 0 || f[3] <= 0) continue;
    if (screenW > 0 && (f[0] + f[2] <= 0 || f[0] >= screenW)) continue;
    if ((n.role === "TabBar" || n.role === "SearchField") && f[1] > screenH * 0.6) {
      barLimit = Math.min(barLimit, f[1]);
    }
  }
  if (barLimit <= 0) return false;

  let topChrome = IOS_BAR_MIN_PT;
  for (const n of ns) {
    const f = n.frame;
    if (!f || f[1] < 0 || f[1] >= screenH / 4) continue;
    if (n.role === "Button" && n.id === "BackButton" && f[3] > 0) {
      topChrome = Math.max(topChrome, f[1] + f[3]);
    } else if (
      n.role === "StaticText" && f[2] > 0 && f[3] > 0 && f[3] <= IOS_NAV_BAR_PT / 2
      && Math.abs(f[0] + f[2] / 2 - screenW / 2) <= 2
    ) {
      topChrome = Math.max(topChrome, f[1] + f[3] / 2 + IOS_NAV_BAR_PT / 2);
    }
  }

  let runY0 = Infinity, runY1 = -Infinity;
  for (const i of col) {
    const f = ns[i]!.frame!;
    const y0 = Math.max(f[1], 0), y1 = Math.min(f[1] + f[3], barLimit);
    if (y1 <= y0) continue;
    runY0 = Math.min(runY0, y0);
    runY1 = Math.max(runY1, y1);
  }
  const runH = runY1 > runY0 ? runY1 - runY0 : 0;

  let bodyY0 = runY0, bodyY1 = runY1;
  const inStatusBar = within(ns, /^StatusBar$/);
  for (const [i, n] of ns.entries()) {
    const f = n.frame;
    if (inStatusBar[i] || !f || f[2] <= 0 || f[3] <= 0) continue;
    if (!FLAT_CONTENT_ROLE.test(n.role)) continue;
    if (!(n.label?.trim() || n.id?.trim() || n.value?.trim() || n.placeholder?.trim())) continue;
    if (screenW > 0 && (f[0] + f[2] <= 0 || f[0] >= screenW)) continue;
    if (f[3] >= screenH * FLAT_BACKDROP_SHARE && f[2] >= screenW * FLAT_BACKDROP_SHARE) continue;
    if (f[1] + f[3] <= topChrome) continue;
    const y0 = Math.max(f[1], 0), y1 = Math.min(f[1] + f[3], barLimit);
    if (y1 <= y0) continue;
    bodyY0 = Math.min(bodyY0, y0);
    bodyY1 = Math.max(bodyY1, y1);
  }
  const bodyH = bodyY1 > bodyY0 ? bodyY1 - bodyY0 : 0;
  return bodyH >= FLAT_BODY_MIN_VIEWPORT * screenH && runH < FLAT_RUN_MIN_BODY * bodyH;
}
function flatColumn(ns: readonly TNode[], rows: number[]): number[] {
  const screenW = treeWidth(ns);
  const like = (a: Frame, b: Frame) => Math.abs(a[0] - b[0]) <= FLAT_COL_TOL && Math.abs(a[2] - b[2]) <= FLAT_COL_TOL;
  const col = rows.map((i) => rows.filter((j) => like(ns[i]!.frame!, ns[j]!.frame!))).reduce<number[]>((m, g) => (g.length > m.length ? g : m), []);
  if (col.length < FLAT_MIN_ROWS || ns[col[0]!]!.frame![2] < FLAT_ROW_MIN_W * screenW) return [];
  const ys = col.map((i) => ns[i]!.frame!).sort((a, b) => a[1] - b[1]);
  if (!ys.every((f, k) => k === 0 || f[1] >= ys[k - 1]![1] + ys[k - 1]![3] - FLAT_COL_TOL)) return [];
  return flatEmbeddedGroup(ns, col, screenW) ? [] : col;
}

function flatBar(ns: readonly TNode[]): { top: number } | null {
  const f = ns.filter((n) => n.role === "SearchField" && n.frame).reduce<TNode | null>((m, n) => (!m || n.frame![1] > m.frame![1] ? n : m), null);
  return f ? { top: f.frame![1] } : null;
}
function flatRun(ns: readonly TNode[]): { x0: number; x1: number; y0: number; y1: number } | null {
  const cs = flatCells(ns);
  if (cs.length < 3) return null;
  return { x0: Math.min(...cs.map((c) => c.frame[0])), x1: Math.max(...cs.map((c) => c.frame[0] + c.frame[2])),
    y0: Math.min(...cs.map((c) => c.frame[1])), y1: Math.max(...cs.map((c) => c.frame[1] + c.frame[3])) };
}

export function navBottom(full: string, H: number): number {
  const n = treeNodes(full).find((x) => x.role === "NavigationBar" && x.frame && x.frame[1] < H / 4);
  return n ? n.frame![1] + n.frame![3] : 0;
}

export const CHEVRON = /^chevron(\.forward|\.right)?$/i;

export function cells(full: string): TCell[] {
  const ns = treeNodes(full);
  const depths = ns.filter((n) => n.role === "Cell").map((n) => n.depth);
  if (!depths.length) return flatCells(ns);
  const cd = Math.min(...depths);
  type Raw = { frame: Frame | null; label: string | null; id: string | null; kids: TNode[]; switch: boolean; strip: boolean };
  const rows: Raw[] = [];
  let cur: Raw | null = null;
  const parent: number[] = [], stack: number[] = [];
  ns.forEach((n, i) => { while (stack.length && ns[stack[stack.length - 1]!]!.depth >= n.depth) stack.pop(); parent.push(stack[stack.length - 1] ?? -1); stack.push(i); });
  const lists = new Set(ns.flatMap((n, i) => (n.role === "Cell" && n.depth === cd ? [parent[i]!] : [])));
  for (const [i, n] of ns.entries()) {
    const strip = /^(?:ScrollView|CollectionView)$/.test(n.role) && lists.has(parent[i]!);
    if ((n.role === "Cell" || strip) && n.depth === cd) { cur = { frame: n.frame, label: n.label, id: n.id, kids: [], switch: false, strip }; rows.push(cur); }
    else if (cur && n.depth > cd) { cur.kids.push(n); cur.switch ||= n.role === "Switch" || n.role === "Toggle"; }
    else if (n.depth <= cd) cur = null;
  }
  const out: TCell[] = rows.filter((c): c is typeof c & { frame: Frame } => c.frame !== null).flatMap(({ strip, ...c }) => {
    const slug = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const sid = c.id ? c.id.normalize("NFKD").replace(/[\u0300-\u036f]/g, "") : "";
    const skel = (t: string) => t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const parts = sid ? sid.split("_") : [], at = parts.indexOf("row"), body = skel(parts.filter((_, j) => j > at).join("_"));
    type Hit = [exact: number, past: number];
    const idHit = (t: string): Hit | null => {
      const k = skel(t);
      return !k || !body ? null : k === body ? [1, 0] : body.length >= ID_CUT_MIN && k.startsWith(body) ? [0, -(k.length - body.length)] : null;
    };
    const hits = [...new Set(c.kids.flatMap((k) => (k.role === "StaticText" && k.label && slug(k.label) ? [k.label] : [])))].flatMap((t) => { const h = idHit(t); return h ? [[t, h] as const] : []; });
    const best = hits.reduce<Hit | null>((m, [, h]) => (!m || cmpHit(h, m) > 0 ? h : m), null);
    const idName = best ? hits.filter(([, h]) => cmpHit(h, best) === 0).map(([t]) => t).sort()[0] : undefined;
    const nm = c.label || c.kids.find((k) => (k.role === "Button" || k.role === "Switch") && k.label)?.label || idName || c.kids.find((k) => k.label)?.label || c.id;
    const name = nm ? (idName && nm === idName ? nm : nm.split(", ")[0]!).trim() : null;
    const ident = c.id || c.kids.find((k) => (k.role === "Button" || k.role === "Link" || k.role === "Switch") && k.id)?.id || null;
    const all = [...new Set([c.label, ...c.kids.map((k) => k.label)].filter((t): t is string => !!t && !CHEVRON.test(t.trim()) && !(strip && SCROLL_BAR.test(t))))];
    const texts = idName && nm === idName ? [idName, ...all.filter((t) => t !== idName)] : all;
    const carousel = carouselCards(c.frame, c.kids.flatMap((k) => (k.role === "StaticText" && k.label && k.frame ? [k.frame] : [])));
    if (strip && carousel === undefined) return [];
    return [{ ...c, name, ident, key: `${ident ?? ""}|${name ?? ""}`, texts, ...(carousel !== undefined ? { carousel } : {}),
      header: carousel === undefined && (c.frame[3] <= HEADER_MAX_H || c.kids.length === 1) && !c.label && !c.id && c.kids.length > 0 && c.kids.every((k) => k.role === "StaticText") }];
  });
  if (out.length) out[out.length - 1] = { ...out[out.length - 1]!, trailing: true };
  return out;
}
const SCROLL_BAR = /^(?:Vertical|Horizontal) scroll bar, /;
const ID_CUT_MIN = 12;
const cmpHit = (a: readonly number[], b: readonly number[]) => a[0]! - b[0]! || a[1]! - b[1]!;

const HEADER_MAX_H = 44;
function carouselCards(frame: Frame, texts: Frame[]): number | undefined {
  const x0 = frame[0], x1 = frame[0] + frame[2];
  const fs = texts.filter((f) => f[2] > 0 && f[3] > 0).sort((a, b) => a[0] - b[0]);
  const cards: Array<{ l: number; r: number; n: number }> = [];
  for (const f of fs) {
    const g = cards[cards.length - 1];
    if (g && f[0] < g.r - 0.5) { g.r = Math.max(g.r, f[0] + f[2]); g.n++; } else cards.push({ l: f[0], r: f[0] + f[2], n: 1 });
  }
  const past = fs.some((f) => f[0] < x0 - 0.5 || f[0] + f[2] > x1 + 0.5);
  const full = cards.filter((g) => g.n >= 2);
  const sideBySide = full.length >= 2 && full.every((g) => Math.abs(g.r - g.l - (full[0]!.r - full[0]!.l)) <= 1);
  if (!past && !sideBySide) return undefined;
  return cards.filter((g) => g.l < x1 - 0.5 && g.r > x0 + 0.5).length;
}

export const IOS_ROW_CONTROL = /^(?:Button|Switch|Toggle|CheckBox|Link|TextField|SecureTextField|SearchField|TextView|Slider|Stepper|SegmentedControl|PickerWheel|Picker|MenuButton|PopUpButton|Incrementor|Key)$/;

const NAV_MARK = /^(?:chevron(?:\.forward|\.right)?|disclosure ?indicator)$/i;
export const IOS_ACTION_ROW = "not opened: an action button, not a link to a page";

function iosRowHazard(full: string, c: TCell, loadMore = false): ((x: number, y: number) => boolean) | string {
  const ns = treeNodes(full);
  const same = (f: Frame | null, g: Frame, tol: number) => !!f && f.every((v, i) => Math.abs(v - g[i]!) <= tol);
  const ci = ns.findIndex((n) => n.role === "Cell" && same(n.frame, c.frame, 0.01));
  const under = (p: number) => { const out: number[] = []; for (let j = p + 1; j < ns.length && ns[j]!.depth > ns[p]!.depth; j++) out.push(j); return out; };
  const marked = (p: number) => { const u = under(p), d = Math.min(...u.map((j) => ns[j]!.depth)); return u.some((j) => ns[j]!.depth === d && (ns[j]!.role === "Image" || ns[j]!.role === "Button") && NAV_MARK.test((ns[j]!.id || ns[j]!.label || "").trim())); };
  const own = ci >= 0 ? under(ci).find((j) => ns[j]!.role === "Button" && same(ns[j]!.frame, c.frame, 1)) ?? -1
    : ns.findIndex((n) => FLAT_ROW.test(n.role) && same(n.frame, c.frame, 0.01));
  if (ci >= 0 && own >= 0 && !loadMore && !marked(own) && !marked(ci)) return IOS_ACTION_ROW;
  const ctls = ns.flatMap((n, j) => (j !== own && n.frame && IOS_ROW_CONTROL.test(n.role) ? [n.frame] : []));
  const glass = searchGlassTop(full), cut = underGlass(glass, c.frame[1], c.frame[1] + c.frame[3]) ? Math.min(glass, c.frame[1]) : glass;
  return (px, py) => py >= cut || ctls.some(([cx, cy, cw, ch]) => px >= cx - BOX_SLACK && px <= cx + cw + BOX_SLACK && py >= cy - BOX_SLACK && py <= cy + ch + BOX_SLACK);
}

export const glassCovered = (full: string, f: Frame) => underGlass(searchGlassTop(full), f[1], f[1] + f[3]);

export function searchGlassTop(full: string): number {
  const ns = treeNodes(full), w = ns.find((n) => n.role === "Window" && n.frame)?.frame;
  const win: readonly [number, number] = w ? [w[1], w[1] + w[3]] : [0, Math.max(0, ...ns.flatMap((n) => (n.frame ? [n.frame[1] + n.frame[3]] : [])))];
  return Math.min(Infinity, ...ns.flatMap((n) => {
    const g = n.role === "SearchField" && n.frame ? searchGlassFrom(n.frame[1], n.frame[1] + n.frame[3], win[0], win[1]) : null;
    return g === null ? [] : [g];
  }));
}

export function barBandTop(full: string): number {
  return searchGlassTop(full) - SEARCH_GLASS_PAD;
}

const IOS_NAV_BAR_PT = 44;
export function topBarBottom(full: string, W: number, H: number): number {
  const nb = navBottom(full, H);
  if (nb) return nb;
  const t = treeNodes(full).find((n) => n.role === "StaticText" && n.frame && n.frame[1] < H / 4 && n.frame[3] <= IOS_NAV_BAR_PT / 2 && Math.abs(n.frame[0] + n.frame[2] / 2 - W / 2) <= 2)?.frame;
  return t ? t[1] + t[3] / 2 + IOS_NAV_BAR_PT / 2 : 0;
}

function iosNameAt(c: TCell): [number, number] | null {
  const texts = c.kids.filter((k) => k.role === "StaticText" && k.frame && k.label);
  const t = texts.find((k) => k.label === c.name) ?? texts.find((k) => c.name !== null && k.label!.startsWith(c.name)) ?? texts[0];
  return t ? [t.frame![0] + t.frame![2] / 2, t.frame![1] + t.frame![3] / 2] : null;
}

export function barTop(full: string, H: number): number {
  let limit = H;
  for (const n of treeNodes(full)) if ((n.role === "SearchField" || n.role === "TabBar") && n.frame && n.frame[1] > H * 0.6) limit = Math.min(limit, n.frame[1]);
  return limit;
}

export const named = (c: TCell, cap: Cap) => !!c.name && c.frame[3] <= cap.h + 0.5
  && (cap.drawn ? c.name !== UNNAMED : c.name.length >= 2 && !placard(c, cap.title) && !countFooter(c, cap));
export const countFooter = (c: TCell, cap: Cap) => {
  const noun = cap.title?.trim().split(/\s+/).pop()?.replace(/s$/i, "");
  const parts = c.label?.split(", ").map((t) => t.trim()) ?? [];
  const oneText = c.texts.length === 1 || (c.texts[0] === c.label && c.texts.slice(1).every((t) => parts.includes(t.trim())));
  return cap.end && !!c.trailing && !!noun && !!c.name && oneText && c.kids.every((k) => k.role === "StaticText")
    && new RegExp(`^\\d[\\d,.\u00a0\u202f]*\\s+${noun.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?$`, "i").test(c.name.trim());
};
export const placard = (c: TCell, title: string | null) => !!title && c.kids.length > 0 && c.texts.includes(title)
  && !c.kids.some((k) => (k.role !== "Link" && IOS_ROW_CONTROL.test(k.role)) || NAV_MARK.test((k.label ?? "").trim()) || NAV_MARK.test((k.id ?? "").trim()) || (!!k.label && CHEVRON.test(k.label.trim())))
  && c.texts.length >= 2 && c.kids.some((k) => k.role === "StaticText" && !!k.label && !!k.frame && k.frame[3] >= PLACARD_TEXT_H);
const PLACARD_TEXT_H = 30;
type Cap = { h: number; title: string | null; end: boolean; drawn: boolean };
export const rowCap = (full: string, H: number, P: WalkTree, end = false): Cap => {
  const bar = treeNodes(full).find((n) => n.role === "NavigationBar" && n.frame && n.frame[1] >= 0 && n.frame[1] < H / 4);
  const [top, bottom] = listBounds(full, H, P), drawn = drawnTree(full), ios = isIosTree(P) && !drawn;
  return { h: Math.max(bottom - top, 0), title: ios ? bar?.id || bar?.label || null : null, end: ios && end, drawn };
};

export function listBounds(full: string, H: number, P: WalkTree = IOS_TREE): [number, number] {
  const l = P.listFrame(full), nb = P.navBottom(full, H), bt = P.barTop(full, H);
  return l ? [Math.max(l[1], nb, 0), Math.min(l[1] + l[3], H, bt)] : [nb, bt];
}

export function visibleRows(full: string, H: number, P: WalkTree = IOS_TREE, end = false): TCell[] {
  const [nb, limit] = listBounds(full, H, P), cap = rowCap(full, H, P, end);
  return P.cells(full).filter((c) => named(c, cap) && !c.partial && c.frame[1] >= nb - 0.5 && c.frame[1] + c.frame[3] <= limit + 0.5).sort((a, b) => a.frame[1] - b.frame[1]);
}

const LIST_ROLE = /^(?:Table|CollectionView|ScrollView)$/;
export function listFrame(full: string): Frame | null {
  const ns = treeNodes(full);
  const first = () => ns.find((n) => LIST_ROLE.test(n.role) && n.frame)?.frame ?? null;
  const depths = ns.filter((n) => n.role === "Cell").map((n) => n.depth);
  if (!depths.length) {
    const run = flatRun(ns);
    if (!run) return first();
    const y0 = Math.max(run.y0, 0);
    return [run.x0, y0, run.x1 - run.x0, run.y1 - y0];
  }
  const cd = Math.min(...depths);
  const chain = (i: number) => { const out: number[] = []; let d = ns[i]!.depth; for (let j = i - 1; j >= 0; j--) if (ns[j]!.depth < d) { out.push(j); d = ns[j]!.depth; } return out; };
  const chains = ns.flatMap((n, i) => (n.role === "Cell" && n.depth === cd ? [chain(i)] : []));
  const common = chains.slice(1).reduce((acc, c) => acc.filter((j) => c.includes(j)), chains[0]!);
  return ns[common.find((j) => LIST_ROLE.test(ns[j]!.role) && ns[j]!.frame) ?? -1]?.frame ?? first();
}

export function scrollSpan(r: IosRead, H: number, P: WalkTree = IOS_TREE): IosSpan | undefined {
  const cs = onScreen(r.full, H, P);
  return r.span && cs.length ? r.span(rowsRect(cs)) : undefined;
}
export const rowsRect = (cs: TCell[]): IosScrollTarget => ({ left: Math.min(...cs.map((c) => c.frame[0])), top: Math.min(...cs.map((c) => c.frame[1])),
  right: Math.max(...cs.map((c) => c.frame[0] + c.frame[2])), bottom: Math.max(...cs.map((c) => c.frame[1] + c.frame[3])),
  rows: cs.filter((c) => c.carousel === undefined).map((c) => c.frame) });
export const TOP_OFFSET_PT = 4;
export function listWordEnd(r: IosRead, H: number, P: WalkTree = IOS_TREE): { word: boolean; forward: boolean; offset: boolean } | undefined {
  if (!r.word || !r.span) return undefined;
  const cs = onScreen(r.full, H, P);
  if (!cs.length) return undefined;
  const rect = rowsRect(cs), fwd = r.word(rect)?.forward;
  const span = fwd === undefined ? undefined : r.span(rect);
  if (fwd === undefined || !span) return undefined;
  const l = P.listFrame(r.full), inset = l ? Math.max(Math.min(l[1] + l[3], H) - listBounds(r.full, H, P === IOS_TREE_WALK ? IOS_TREE : P)[1], 0) : 0;
  const c = span.height / (span.bottom - span.top);
  const offset = (span.bottom - 1) * c >= inset - (TOP_OFFSET_PT + 1e-4 * c);
  return { word: !fwd && offset, forward: fwd, offset };
}
export const readAtEnd = (r: IosRead, H: number, P: WalkTree = IOS_TREE): boolean =>
  isIosTree(P) && listWordEnd(r, H, P)?.forward === false;
export function listCutOf(full: string, H: number, P: WalkTree): (c: TCell) => boolean {
  const [nb, lim] = listBounds(full, H, P), top = P.navBottom(full, H), bottom = P.barTop(full, H);
  return (c) => { const [t, b] = [c.frame[1], c.frame[1] + c.frame[3]]; return t >= top - 0.5 && b <= bottom + 0.5 && (t < nb - 0.5 || b > lim + 0.5); };
}

export function onScreen(full: string, H: number, P: WalkTree = IOS_TREE, end = false): TCell[] {
  const l = P.listFrame(full);
  const [top, bottom] = l ? [Math.max(l[1], 0), Math.min(l[1] + l[3], H)] : [0, H], cap = rowCap(full, H, P, end), cut = listCutOf(full, H, P);
  return P.cells(full).filter((c) => named(c, cap) && c.frame[1] + c.frame[3] > top && c.frame[1] < bottom).sort((a, b) => a.frame[1] - b.frame[1])
    .map((c) => (!c.partial && cut(c) ? { ...c, partial: true, listCut: true } : c));
}

function switchValues(full: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of cells(full)) {
    const seen = new Map<string, number>();
    for (const k of c.kids) {
      if (k.role !== "Switch" && k.role !== "Toggle") continue;
      const base = `${c.id || c.name}::${k.id || k.label || ""}`;
      seen.set(base, (seen.get(base) ?? 0) + 1);
      out.set(`${base}#${seen.get(base)}`, k.value ?? "");
    }
  }
  return out;
}

export function listHeight(full: string, H: number, P: WalkTree = IOS_TREE): number | null {
  if (!P.listFrame(full)) return null;
  const [top, bottom] = listBounds(full, H, P);
  return bottom > top ? Math.round((bottom - top) * 10) / 10 : null;
}

export const iosEdgeBack = (size: { width: number; height: number }) =>
  ({ startX: 1, startY: size.height / 2, endX: Math.max(120, size.width * 0.75), endY: size.height / 2, durationMs: 300 });
export const iosSheetDismiss = (size: { width: number; height: number }) =>
  ({ startX: Math.round(size.width / 2), startY: Math.round(size.height * 0.12), endX: Math.round(size.width / 2), endY: Math.round(size.height * 0.85), durationMs: 300 });

export function swipeStart(full: string, dir: "down" | "up", W: number, H: number, avoid?: number, span: readonly [number, number] = [0, H]): [number, number] | string {
  if (ADJUSTABLE.test(full)) return "the page holds a picker, slider or stepper that a swipe could change";
  const x = Math.round(W / 2), glass = searchGlassTop(full);
  const ctls: Array<readonly [number, number, number, number]> = [...full.matchAll(UNDER_START)]
    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] as const);
  for (const n of treeNodes(full)) {
    if (n.role === "Button" && n.frame && n.frame[2] > 0 && n.frame[2] < W * 0.55 && n.frame[3] > 0 && n.frame[3] <= 80) {
      ctls.push(n.frame);
    }
  }
  const barCap = dir === "down" ? Math.floor(H * 0.85) - 1 : H;
  const seen = new Set<number>();
  const clear = SWIPE_STARTS[dir]
    .map((s) => Math.min(Math.round(span[0] + (span[1] - span[0]) * s), barCap))
    .filter((y) => {
      if (seen.has(y)) return false;
      seen.add(y);
      return y < glass - CONTROL_MARGIN
        && !ctls.some(([fx, fy, fw, fh]) => fx - CONTROL_MARGIN <= x && x <= fx + fw + CONTROL_MARGIN && fy - CONTROL_MARGIN <= y && y <= fy + fh + CONTROL_MARGIN);
    });
  const y = clear.find((v) => v !== avoid) ?? clear[0];
  return y === undefined ? "a switch or other control is within 24 pt of every swipe start tried" : [x, y];
}

export function findKey(v: unknown, key: string, depth = 0): unknown {
  if (typeof v === "string" && /^[{[]/.test(v)) { try { v = JSON.parse(v); } catch { return undefined; } }
  if (depth > 6 || !Guard.IsObjectNotArray(v)) return undefined;
  if (key in v) return v[key];
  for (const k of ["state", "capture", "body", "data", "result", "payload", "response"]) {
    if (k in v) { const r = findKey(v[k], key, depth + 1); if (r !== undefined) return r; }
  }
  return undefined;
}


const barPages = (n: { cls: string; label?: string }) => n.cls === "Other" ? /^Vertical scroll bar, (\d+) pages?$/.exec(n.label ?? "")?.[1] : undefined;
export function iosOnePage(full: string): boolean {
  const { nodes } = parseTree(full);
  const win = nodes.find((n) => n.cls === "Window" && n.b)?.b;
  if (!win) return false;
  const top = Math.max(win[1], ...nodes.filter((n) => n.cls === "NavigationBar" && n.b).map((n) => n.b![3]));
  const area = (win[2] - win[0]) * (win[3] - top);
  if (area <= 0) return false;
  const cover = (b: [number, number, number, number]) => Math.max(0, Math.min(b[2], win[2]) - Math.max(b[0], win[0])) * Math.max(0, Math.min(b[3], win[3]) - Math.max(b[1], top));
  const scrollers = nodes.flatMap((n, i) => (/^(?:Table|CollectionView|ScrollView|WebView|TextView)$/.test(n.cls) && n.b ? [i] : []));
  const primary = scrollers.reduce((m, i) => (m < 0 || cover(nodes[i]!.b!) > cover(nodes[m]!.b!) ? i : m), -1);
  if (primary < 0 || cover(nodes[primary]!.b!) < 0.8 * area || scrollers.length !== 1) return false;
  const own = nodes[primary]!.kids.map((k) => nodes[k]!).filter((n) => barPages(n) !== undefined);
  if (nodes.some((n) => barPages(n) !== undefined && barPages(n) !== "1")) return false;
  const same = (a: (typeof own)[number], b: (typeof own)[number]) => a.label === b.label && a.val === b.val && !!a.b && !!b.b && a.b.every((v, j) => v === b.b![j]);
  return own.length > 0 && own.every((n) => barPages(n) === "1" && same(n, own[0]!));
}

function iosPageBlank(full: string, H: number): boolean {
  const top = navBottom(full, H);
  return !treeNodes(full).some((n) => n.frame && n.frame[1] >= top - 0.5 && n.frame[2] > 0 && n.frame[3] > 0 && (n.label || n.value)
    && !/^(?:Application|Window|NavigationBar|StatusBar)$/.test(n.role) && n.id !== "BackButton");
}

export const IOS_TREE: WalkTree = {
  titleOf, navBottom, barTop, cells, listFrame, swipeStart, switchValues, rootLabel, backButton, closeButton, onePage: iosOnePage,
  rowHazard: (full, c, loadMore) => iosRowHazard(full, c, loadMore), nameAt: (_full, c) => iosNameAt(c), pageBlank: (full, H) => iosPageBlank(full, H),
  rowKey: (c) => `${c.ident ?? ""}|${c.name ?? ""}\u001f${c.texts.join("\u001f")}`,
  untitledKey: (full, W, H) => iosUntitledKey(full, W, H),
  pageHazards: (full) => ({ adjustable: ADJUSTABLE.test(full), ctls: [...full.matchAll(UNDER_START)].map((c): Frame => [Number(c[1]), Number(c[2]), Number(c[3]), Number(c[4])]) }),
  nextPage: (full, l, lastTop, W, H) => iosNextPageIn(full, { type: treeNodes(full).find((n) => n.frame === l || (n.frame && n.frame.every((v, i) => v === l[i])))?.role ?? "Table", x: l[0], y: l[1], w: l[2], h: l[3] }, lastTop, { width: W, height: H }),
  canScrollForward: (r, H) => { const w = listWordEnd(r, H, IOS_TREE); return w && !w.word; },
};
export const BAR_BLUR_PT = 10;
export const IOS_TREE_WALK: WalkTree = {
  ...IOS_TREE,
  navBottom: (full, H) => { const nb = navBottom(full, H), t = nb ? 0 : topBarBottom(full, treeWidth(treeNodes(full)), H); return nb || (t && t + BAR_BLUR_PT); },
  barTop: (full, H) => Math.min(barTop(full, H), barBandTop(full)),
};
export const isIosTree = (P: WalkTree) => P === IOS_TREE || P === IOS_TREE_WALK;
