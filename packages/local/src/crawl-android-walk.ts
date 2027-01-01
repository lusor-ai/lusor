import type { StructuredNode } from "@lusor/format";
import { CHEVRON, IOS_ACTION_ROW, IOS_TREE, swipeStart, treeNodes, type TCell, type WalkTree } from "./ios-rows.js";
import { ANDROID_SHAPE, flickKeys } from "./scroll-planner.js";
export { ANDROID_SHAPE, ANDROID_UNITS_WIDE, FLICK_GLIDE, androidCaughtFlick, androidHeldDrag, androidPlainSwipe, androidUnit, androidUpStart } from "./scroll-planner.js";
import type { ListingElement, ListingView } from "./listing-tree.js";
import { isChipContainer, MENU_ROW, overApp } from "./rows.js";

type Frame = readonly [number, number, number, number];
type Rect = [number, number, number, number];

const CONTROL_MARGIN = 24, BOX_SLACK = 8;
const TOP_MIN_TRAVEL = 80;
const SWIPE_STARTS = { down: [0.85, 0.8, 0.88, 0.75, 0.7], up: [0.15, 0.2, 0.25, 0.3] } as const;
const LIST_CLASS = /(?:RecyclerView|ListView|GridView)$/;
const ADJUSTABLE = /(?:SeekBar|Slider|RatingBar|NumberPicker|DatePicker|TimePicker)$/;
const SWITCH = /(?:Switch|SwitchCompat|SwitchMaterial|ToggleButton)$/;
const LOADING_CLASS = /(?:ProgressBar|ProgressIndicator)$/, LOADING_TEXT = /^(?:loading|refreshing|please wait)\b/i;
const CTL_CLASS = /(?:Button|ImageButton|CompoundButton|ToggleButton|Switch|CheckBox|CheckedTextView|RadioButton|Chip|EditText|Spinner|SeekBar|RatingBar|Slider)$/;

interface AN { cls: string; rid: string; pkg?: string; text: string; desc: string; b: Rect; d: number; vis: number; click: boolean; check: boolean;
  checked?: boolean; scroll: boolean; fwd?: boolean; back?: boolean;
  ax?: "h" | "v";
  from?: number;
  to?: number;
  ri?: number; rl?: number;
  rc?: number }

export function androidWalkFull(nodes: readonly StructuredNode[], k: number): string {
  const s = (v: number) => Math.round((v / k) * 10) / 10;
  const at = new Map(nodes.map((n, i) => [n.stable_id, i]));
  const from = ({ item_count: count, from_index: first, to_index: last }: StructuredNode) => (
    Number.isInteger(count) && Number.isInteger(first) && Number.isInteger(last) && first! >= 0 && first! <= last! && last! < count!
      ? { from: first, to: last } : {});
  const row = (n: StructuredNode) => (n.row && Number.isInteger(n.row.index) && n.row.index >= 0 && at.has(n.row.list) ? { ri: n.row.index, rl: at.get(n.row.list), ...(Number.isInteger(n.row.count) && n.row.count > 0 ? { rc: n.row.count } : {}) } : {});
  return JSON.stringify(nodes.map((n): AN => ({ cls: n.class_name ?? "", rid: (n.resource_id ?? "").replace(/^.*:id\//, ""),
    pkg: /^([\w.]+):id\//.exec(n.resource_id ?? "")?.[1], text: (n.text ?? "").trim(),
    desc: (n.content_desc ?? "").trim(), b: [s(n.bounds.left), s(n.bounds.top), s(n.bounds.right), s(n.bounds.bottom)], d: n.depth,
    vis: n.visibility_pct ?? 100, click: !!n.flags?.clickable, check: !!n.flags?.checkable, ...(n.flags?.checkable && n.flags.checked !== undefined ? { checked: n.flags.checked } : {}),
    scroll: !!n.flags?.scrollable, ...(typeof n.can_scroll_forward === "boolean" ? { fwd: n.can_scroll_forward } : {}),
    ...(typeof n.can_scroll_backward === "boolean" ? { back: n.can_scroll_backward } : {}),
    ...(n.scroll_axis === "horizontal" ? { ax: "h" as const } : n.scroll_axis === "vertical" ? { ax: "v" as const } : {}), ...from(n), ...row(n) })));
}

interface ARow { cell: TCell; ctl: Rect[]; nameAt: Rect; nameKind: string; action?: boolean;  ri?: number;
   lone?: boolean }
interface AScreen { nodes: AN[]; li: number; L: Rect | null; limit: number; obs: Rect[]; rows: ARow[];
  inPlace?: true;
  topBand?: true;
  empty?: true;
  notEmpty?: string;
  menu?: true }

const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const frameOf = (r: Rect): Frame => [r[0], r[1], r[2] - r[0], r[3] - r[1]];
const label = (n: AN) => n.text || n.desc;
function subtree(ns: AN[], i: number): number[] {
  const out: number[] = [];
  for (let j = i + 1; j < ns.length && ns[j]!.d > ns[i]!.d; j++) out.push(j);
  return out;
}

const DRAWER_TOL = 3;
function drawer(ns: AN[], li: number): (i: number) => boolean {
  const L = ns[li]!.b, sw = ns[0]?.b[2] ?? 0, memo = new Map<number, boolean>();
  const parent = (i: number) => { for (let p = i - 1; p >= 0; p--) if (ns[p]!.d < ns[i]!.d) return p; return -1; };
  const holdsList = (p: number) => p < li && li <= p + subtree(ns, p).length;
  return (i) => {
    let a = i, p = parent(a);
    for (; p >= 0 && !holdsList(p); p = parent(a)) a = p;
    if (p < 0) return false;
    if (!memo.has(a)) {
      const b = ns[a]!.b, sub = [a, ...subtree(ns, a)];
      memo.set(a, b[1] <= L[1] + DRAWER_TOL && b[3] >= L[3] - DRAWER_TOL && (b[0] <= 0 || b[2] >= sw) && b[2] - b[0] <= 0.9 * sw
        && sub.some((k) => ns[k]!.scroll) && !sub.some((k) => LIST_CLASS.test(ns[k]!.cls)));
    }
    return memo.get(a)!;
  };
}

const V_SCROLL_CLASS = /(?<!Horizontal)ScrollView$/;
function vScrollers(ns: AN[], i: number): number[] {
  const out: number[] = [];
  for (let p = i - 1, d = ns[i]!.d; p >= 0 && d > 0; p--) {
    const a = ns[p]!;
    if (a.d >= d) continue;
    d = a.d;
    if (a.scroll && a.ax !== "h" && V_SCROLL_CLASS.test(a.cls) && subtree(ns, p).filter((j) => ns[j]!.d === a.d + 1).length === 1) out.push(p);
  }
  return out;
}
function directKids(ns: AN[], p: number): number[] {
  return subtree(ns, p).filter((j) => ns[j]!.d === ns[p]!.d + 1);
}

function contentRoot(ns: AN[], li: number): number {
  const k0 = directKids(ns, li), c0 = k0.length === 1 ? ns[k0[0]!]! : null;
  return !LIST_CLASS.test(ns[li]!.cls) && c0 && !c0.click && !c0.check && !label(c0) ? k0[0]! : li;
}

function siblingLists(ns: AN[], scrollerIdx: number): number[] {
  if (LIST_CLASS.test(ns[scrollerIdx]!.cls) || ns[scrollerIdx]!.ax === "h" || !V_SCROLL_CLASS.test(ns[scrollerIdx]!.cls)) return [];
  const rp = contentRoot(ns, scrollerIdx);
  return directKids(ns, rp).filter((j) => !ns[j]!.scroll && LIST_CLASS.test(ns[j]!.cls) && directKids(ns, j).length > 0);
}

function multiListScrollView(ns: AN[], i: number): boolean {
  return siblingLists(ns, i).length >= 2;
}

function nestedWords(ns: AN[], li: number): AN[] {
  const up = vScrollers(ns, li);
  if (!up.length) return ns;
  const word = (k: "back" | "fwd") => (up.some((p) => ns[p]![k] === true) ? true : up.every((p) => ns[p]![k] === false) ? false : undefined);
  const { from: _f, to: _t, back: _b, fwd: _w, ...rest } = ns[li]!;
  const back = word("back"), fwd = word("fwd");
  return ns.map((n, i) => (i === li ? { ...rest, ...(back !== undefined ? { back } : {}), ...(fwd !== undefined ? { fwd } : {}) } : n));
}

let memo: { full: string; s: AScreen } | null = null;
function screen(full: string): AScreen {
  if (memo?.full === full) return memo.s;
  const nodes = JSON.parse(full) as AN[];
  let li = -1, best: [number, number, number] | null = null;
  nodes.forEach((n, i) => {
    if (n.ax === "h") return;
    const kids = directKids(nodes, i).length, list = LIST_CLASS.test(n.cls);
    const up = list && !n.scroll ? vScrollers(nodes, i) : [];
    if (!n.scroll && !(list && kids > 0 && up.length)) return;
    // When a ScrollView wraps two or more sibling non-scrolling lists (for example
    // Samsung Wi-Fi Settings: connected_list + twlist), keep the enclosing ScrollView
    // so neither list is dropped.
    if (list && !n.scroll && up.some((p) => multiListScrollView(nodes, p))) return;
    const score: [number, number, number] = [list ? (n.scroll ? 2 : 1) : 0, kids, area(n.b)];
    if (!best || score[0] > best[0] || (score[0] === best[0] && (score[1] > best[1] || (score[1] === best[1] && score[2] > best[2])))) { best = score; li = i; }
  });
  let s = build(li >= 0 && !multiListScrollView(nodes, li) ? nestedWords(nodes, li) : nodes, li);
  if (s.L && s.nodes[li]!.back === false && s.nodes[li]!.fwd === false && allShown(s)) s.inPlace = true;
  if (li < 0 || !LIST_CLASS.test(nodes[li]!.cls) || !nodes[li]!.scroll) {
    let multi = -1, multiBest: [number, number] | null = null;
    if (li < 0) {
      nodes.forEach((n, i) => {
        if (n.scroll || !multiListScrollView(nodes, i)) return;
        const score: [number, number] = [siblingLists(nodes, i).length, area(n.b)];
        if (!multiBest || score[0] > multiBest[0] || (score[0] === multiBest[0] && score[1] > multiBest[1])) { multiBest = score; multi = i; }
      });
    }
    if (multi >= 0) {
      const t = build(nodes.map((n, i) => (i === multi ? { ...n, back: false, fwd: false } : n)), multi);
      if (allShown(t)) s = { ...t, inPlace: true };
    } else {
      let alt = -1, altBest: [number, number] | null = null;
      nodes.forEach((n, i) => {
        if (n.scroll || !LIST_CLASS.test(n.cls)) return;
        const score: [number, number] = [directKids(nodes, i).length, area(n.b)];
        if (score[0] > 0 && (!altBest || score[0] > altBest[0] || (score[0] === altBest[0] && score[1] > altBest[1]))) { altBest = score; alt = i; }
      });
      if (alt >= 0) {
        const t = build(nodes.map((n, i) => (i === alt ? { ...n, back: false, fwd: false } : n)), alt);
        if (allShown(t)) s = { ...t, inPlace: true };
      }
    }
    if (!s.inPlace) {
      const top = nodes[0] ? area(nodes[0].b) : 0;
      let ei = -1;
      nodes.forEach((n, i) => {
        if (n.scroll || !LIST_CLASS.test(n.cls) || n.vis < 50 || area(n.b) < 0.2 * top || subtree(nodes, i).some((j) => nodes[j]!.d === n.d + 1)) return;
        if (ei < 0 || area(n.b) > area(nodes[ei]!.b)) ei = i;
      });
      if (ei >= 0 && (li < 0 || area(nodes[ei]!.b) > area(nodes[li]!.b))) s = build(nodes.map((n, i) => (i === ei ? { ...n, back: false, fwd: false } : n)), ei);
    }
  }
  if (!s.inPlace && s.li >= 0 && !s.rows.length && LIST_CLASS.test(nodes[s.li]!.cls) && nodes[s.li]!.back !== true && nodes[s.li]!.fwd !== true) {
    const L = s.L!;
    const loading = nodes.some((n) => n.vis > 0 && ((LOADING_CLASS.test(n.cls) && n.b[0] < L[2] && n.b[2] > L[0] && n.b[1] < L[3] && n.b[3] > L[1]) || LOADING_TEXT.test(n.text) || LOADING_TEXT.test(n.desc)));
    if (subtree(nodes, s.li).length) s.notEmpty = "the list shows content but no row of its own in the read (its rows sit deeper than the list's direct children), so which rows it holds cannot be told";
    else if (loading) s.notEmpty = "the list is still loading (a progress indicator or a loading message shows): call crawl again once it has loaded";
    else s.empty = true;
  }
  memo = { full, s };
  return s;
}

function allShown(s: AScreen): boolean {
  const { nodes, li, L, rows } = s;
  if (!L || !rows.length || rows.some((r) => r.cell.partial)) return false;
  if (Math.max(...rows.map((r) => r.cell.frame[1] + r.cell.frame[3])) > s.limit + 1) return false;
  const kids = subtree(nodes, li).filter((j) => nodes[j]!.d === nodes[li]!.d + 1).map((j) => nodes[j]!);
  const count = kids[0]?.rl === li ? kids[0].rc : undefined;
  if (count !== undefined) return kids.length === count && kids.every((n, i) => n.rl === li && n.ri === i && n.rc === count);
  for (let i = li - 1, d = nodes[li]!.d; i >= 0 && d > 0; i--) {
    const a = nodes[i]!;
    if (a.d >= d) continue;
    d = a.d;
    if (a.scroll && a.ax !== "h" && (a.fwd !== false || a.back !== false)) return false;
  }
  return true;
}

function build(nodes: AN[], li: number): AScreen {
  const s: AScreen = { nodes, li, L: li >= 0 ? nodes[li]!.b : null, limit: Infinity, obs: [], rows: [] };
  if (li >= 0) {
    const L = s.L!, mine = new Set([li, ...subtree(nodes, li)]);
    s.limit = L[3];
    if (overApp(nodes, li)) s.menu = true;
    const drawn = drawer(nodes, li);
    nodes.forEach((n, i) => {
      if (i < li || mine.has(i) || n.b[3] <= L[1] || n.b[1] >= L[3] || n.b[2] <= L[0] || n.b[0] >= L[2] || drawn(i)) return;
      if (n.click) s.obs.push(n.b);
      if (n.b[2] - n.b[0] >= 0.8 * (L[2] - L[0]) && n.b[1] > L[1] + 0.6 * (L[3] - L[1])) s.limit = Math.min(s.limit, n.b[1]);
    });
    const rp = contentRoot(nodes, li);
    const hasSiblingLists = multiListScrollView(nodes, li);
    const rowNodes = hasSiblingLists
      ? directKids(nodes, rp).flatMap((j) => {
        if (!nodes[j]!.scroll && LIST_CLASS.test(nodes[j]!.cls)) return directKids(nodes, j);
        const sub = [j, ...subtree(nodes, j)];
        const hasContent = sub.some((k) => !!label(nodes[k]!) || nodes[k]!.click || nodes[k]!.check);
        return hasContent ? [j] : [];
      })
      : directKids(nodes, rp);
    for (const j of rowNodes) {
      const sub = [j, ...subtree(nodes, j)], r = nodes[j]!.b, ra = Math.max(1, area(r));
      const texts = [...new Set(sub.map((k) => label(nodes[k]!)).filter(Boolean))];
      const plain = sub.map((k) => nodes[k]!.text).filter(Boolean);
      const name = plain.find((t) => t.length >= 2) ?? texts.find((t) => t.length >= 2) ?? null;
      const ctl = sub.filter((k) => k !== j && (CTL_CLASS.test(nodes[k]!.cls) || nodes[k]!.check || (nodes[k]!.click && area(nodes[k]!.b) < 0.5 * ra))).map((k) => nodes[k]!.b);
      const toggle = nodes[j]!.check || sub.some((k) => k !== j && nodes[k]!.check && area(nodes[k]!.b) >= 0.5 * ra);
      const action = !toggle && CTL_CLASS.test(nodes[j]!.cls);
      const wide = sub.filter((k) => k !== j && nodes[k]!.click && nodes[k]!.b[2] - nodes[k]!.b[0] >= 0.9 * (r[2] - r[0]));
      const hl = sub.find((k) => k !== j && nodes[k]!.scroll);
      const cards = hl === undefined ? [] : subtree(nodes, hl).filter((k) => nodes[k]!.d === nodes[hl]!.d + 1 && area(nodes[k]!.b) > 0).map((k) => nodes[k]!.b).sort((a, b) => a[0] - b[0]);
      const carousel = cards.length >= 2 && cards.every((b, i) => i === 0 || (b[0] >= cards[i - 1]![2] - 1 && b[1] < cards[i - 1]![3] && b[3] > cards[i - 1]![1])) ? cards.length : undefined;
      const header = carousel === undefined && (!sub.some((k) => nodes[k]!.click) || wide.length > 1);
      const at = sub.find((k) => label(nodes[k]!) === name);
      const chips = new Set(sub.filter((k) => isChipContainer(nodes[k]!)).flatMap((k) => [k, ...subtree(nodes, k)]));
      const ticks = new Set(sub.filter((k) => nodes[k]!.check && !chips.has(k) && !SWITCH.test(nodes[k]!.cls)).map((k) => nodes[k]!.checked));
      const checked = ticks.size === 1 ? [...ticks][0] : undefined;
      const chipTick = sub.some((k) => chips.has(k) && (nodes[k]!.check || /CheckBox$/.test(nodes[k]!.cls)));
      const lone = sub.length === 1 && !!nodes[j]!.text && !CTL_CLASS.test(nodes[j]!.cls) && !toggle;
      s.rows.push({ ...(action ? { action } : {}), ...(lone ? { lone } : {}), ...(nodes[j]!.rl === li ? { ri: nodes[j]!.ri } : {}), ctl, nameAt: at !== undefined ? nodes[at]!.b : r, nameKind: at !== undefined ? `${nodes[at]!.rid || nodes[at]!.cls}${nodes[at]!.text ? "" : "#desc"}` : "", cell: { frame: frameOf(r), label: name, id: null, kids: [], name, ident: null, key: `|${name ?? ""}`,
        switch: toggle || sub.some((k) => SWITCH.test(nodes[k]!.cls)), header, texts, partial: nodes[j]!.vis < 99, ...(checked !== undefined ? { checked } : {}), ...(chipTick ? { chipTick } : {}),
        ...(carousel !== undefined ? { carousel } : {}) } });
    }
    const hs = s.rows.filter((x) => x.cell.name).map((x) => x.cell.frame[3]).sort((a, b) => a - b);
    const med = hs.length ? hs[Math.floor(hs.length / 2)]! : 0;
    const back = nodes[li]!.back, fwd = nodes[li]!.fwd;
    const edge = (x: ARow) => { const [, y, , h] = x.cell.frame; return (y <= L[1] + 1 && back !== false) || (y + h >= Math.min(L[3], s.limit) - 1 && fwd !== false); };
    for (const x of s.rows) if (x.cell.frame[3] < 0.9 * med && edge(x)) x.cell.partial = true;
    const vote = (xs: ARow[]) => {
      const kinds = new Map<string, number>();
      for (const x of xs) if (!x.cell.partial && x.cell.name) kinds.set(x.nameKind, (kinds.get(x.nameKind) ?? 0) + 1);
      return { n: [...kinds.values()].reduce((a, b) => a + b, 0), kind: [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0] };
    };
    const inner = vote(s.rows.filter((x) => !edge(x)));
    const { kind } = inner.n >= 2 ? inner : vote(s.rows);
    const cut = (x: ARow) => x.cell.partial || (inner.n >= 2 && x.cell.frame[1] <= L[1] + 1 && back !== false);
    for (const x of s.rows) {
      if (!x.cell.name || kind === undefined || x.nameKind === kind || !cut(x)) continue;
      Object.assign(x.cell, { name: null, label: null, key: "|", partial: true });
    }
    const richH = s.rows.filter((x) => !x.lone && !x.cell.partial && x.cell.name && !x.cell.header && x.cell.carousel === undefined).map((x) => x.cell.frame[3]).sort((a, b) => a - b);
    const richMed = richH.length >= 2 ? richH[Math.floor(richH.length / 2)]! : undefined;
    if (richMed !== undefined) for (const x of s.rows) if (x.lone && !x.cell.partial && x.cell.name && x.cell.frame[3] <= 0.8 * richMed) x.cell.header = true;
    const own = s.rows.every((x, i) => x.ri !== undefined && (i === 0 || x.ri === s.rows[i - 1]!.ri! + 1)) ? s.rows.map((x) => x.ri!) : null;
    const base = nodes[li]!.from ?? (back === false ? 0 : undefined);
    const n0 = nodes[li]!.from, n1 = nodes[li]!.to;
    if (!own && n0 !== undefined && n1 !== undefined && n0 >= 1 && s.rows.length > n1 - n0 + 1 && s.rows[0]!.cell.frame[1] <= L[1] + 1) s.topBand = true;
    const clash = base !== undefined && s.rows.some((x, i) => x.ri !== undefined && x.ri !== base + i);
    if (!clash && (own || base !== undefined)) s.rows.forEach((x, i) => { x.cell.at = own ? own[i]! : base! + i; });
  }
  return s;
}

const inRect = (x: number, y: number, r: Rect, m = 0) => x >= r[0] - m && x <= r[2] + m && y >= r[1] - m && y <= r[3] + m;
const toolbar = (n: AN) => /Toolbar/.test(n.cls) || /^(?!.*_(?:root|container|layout|wrapper|frame)$).*(?:^|_)(?:tb|toolbar|app_?bar|action_?bar)(?:_|$)/.test(n.rid);
const TITLE_CLASS = /(?:^|\.)(?:AppCompat|Material)?TextView$/;

function rowSwitches(full: string, [x, y, w, h]: Frame): Map<string, string> {
  const out = new Map<string, string>(), seen = new Map<string, number>();
  screen(full).nodes.forEach((n) => {
    if (n.checked === undefined || !(n.b[0] >= x && n.b[2] <= x + w && n.b[1] >= y && n.b[3] <= y + h)) return;
    const base = n.rid || n.cls;
    seen.set(base, (seen.get(base) ?? 0) + 1);
    out.set(`${base}#${seen.get(base)}`, String(n.checked));
  });
  return out;
}

export const ANDROID_TREE: WalkTree = {
  titleOf: (full) => {
    const { nodes } = screen(full);
    for (let i = 0; i < nodes.length; i++) {
      if (!toolbar(nodes[i]!)) continue;
      const t = subtree(nodes, i).map((k) => nodes[k]!).find((n) => n.text && TITLE_CLASS.test(n.cls));
      if (t) return t.text;
    }
    return null;
  },
  pageTitles: (full, W, H) => {
    const { nodes } = screen(full), out = new Set<string>();
    const t = ANDROID_TREE.titleOf(full, W, H);
    if (t) out.add(t);
    nodes.forEach((n, i) => {
      if (!(/Toolbar|AppBarLayout/.test(n.cls) || /(?:^|_)(?:tb|toolbar|app_?bar|action_?bar|collapsing)(?:_|$)/.test(n.rid)) || n.b[3] > H / 3) return;
      for (const x of [n, ...subtree(nodes, i).map((k) => nodes[k]!)]) {
        if (x.click || CTL_CLASS.test(x.cls) || /Image/.test(x.cls)) continue;
        if (x.text) out.add(x.text);
        if (x.desc) out.add(x.desc);
      }
    });
    return [...out];
  },
  navBottom: (full) => screen(full).L?.[1] ?? 0,
  barTop: (full, H) => Math.min(screen(full).limit, H),
  cells: (full) => screen(full).rows.map((r) => r.cell),
  listFrame: (full) => { const L = screen(full).L; return L ? frameOf(L) : null; },
  topUncounted: (full) => !!screen(full).topBand,
  swipeStart: (full, dir, W, _H, avoid) => {
    const s = screen(full);
    if (!s.L) return "the read shows no list";
    if (s.nodes.some((n) => ADJUSTABLE.test(n.cls) && inRect((n.b[0] + n.b[2]) / 2, (n.b[1] + n.b[3]) / 2, s.L!))) return "the list holds a slider, picker or rating bar that a swipe could change";
    const x = Math.round(W / 2), top = s.L[1], h = Math.min(s.L[3], s.limit) - top;
    const hazards = [...s.rows.flatMap((r) => r.ctl.filter((c) => c[2] - c[0] < 0.5 * W)), ...s.obs];
    const clear = SWIPE_STARTS[dir].map((f) => Math.round(top + h * f)).filter((y) => !hazards.some((c) => inRect(x, y, c, CONTROL_MARGIN)));
    const y = clear.find((v) => v !== avoid) ?? clear[0];
    if (y !== undefined) return [x, y];
    return "a row control or something drawn over the list is within 24 dp of every swipe start tried";
  },
  switchValues: (full) => {
    const out = new Map<string, string>();
    for (const r of screen(full).rows) if (r.cell.name) for (const [k, v] of rowSwitches(full, r.cell.frame)) out.set(`${r.cell.name}::${k}`, v);
    return out;
  },
  rowSwitches: (full, f) => rowSwitches(full, f),
  rootLabel: () => null,
  backButton: () => null,
  backKey: true,
  backReads: 8,
  pageKey: (full) => {
    const s = screen(full);
    if (s.li < 0) return null;
    const n = s.nodes[s.li]!, pk = new Map<string, number>();
    for (const x of s.nodes) if (x.pkg && x.pkg !== "android") pk.set(x.pkg, (pk.get(x.pkg) ?? 0) + 1);
    const pkg = [...pk].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (s.nodes.some((x) => x.pkg === "android") ? "android" : "");
    return `${pkg}|${n.cls}|${n.rid}|${Math.round(n.b[0])}-${Math.round(n.b[2])}`;
  },
  rowKey: (c) => `${c.name ?? ""}\u001f${c.texts.join("\u001f")}`,
  twinTreeTap: true,
  fields: (full) => {
    const ns = screen(full).nodes.filter((n) => n.rid && n.text);
    return ns.flatMap<[string, string]>((v) => {
      const m = /^(.+)_value$/.exec(v.rid);
      const label = m && ns.find((n) => n.rid === m[1]);
      return label ? [[label.text, v.text]] : [];
    });
  },
  onePage: (full) => screen(full).nodes.filter((n) => n.scroll).every((n) => n.fwd === false),
  pageHazards: (full) => {
    const { nodes } = screen(full);
    return { adjustable: nodes.some((n) => ADJUSTABLE.test(n.cls)), ctls: nodes.filter((n) => n.check || SWITCH.test(n.cls)).map((n) => frameOf(n.b)) };
  },
  nextPage: () => null,
  shape: ANDROID_SHAPE,
  positions: true,
  scrolled: (full) => { const s = screen(full); return s.li < 0 ? null : s.nodes[s.li]!.back ?? null; },
  inPlace: (full) => screen(full).inPlace === true,
  emptyList: (full) => { const s = screen(full); return s.empty === true || (s.notEmpty ?? false); },
  topSwipe: (full, W, H) => {
    const st = ANDROID_TREE.swipeStart(full, "up", W, H);
    if (typeof st === "string") return st;
    const s = screen(full), [x, y] = st;
    const endY = Math.round(Math.min(y + 0.6 * (Math.min(s.L![3], s.limit) - s.L![1]), Math.min(s.L![3], s.limit) - 10));
    if (endY - y < TOP_MIN_TRAVEL) return `the list is too short for a swipe of ${TOP_MIN_TRAVEL} dp toward its top`;
    return { startX: x, startY: y, endX: x, endY, ...flickKeys(ANDROID_SHAPE) };
  },
  rowHazard: (full, c, loadMore) => {
    const s = screen(full);
    if (s.menu) return `not opened: ${MENU_ROW}`;
    const r = s.rows.find((z) => z.cell.frame.every((v, i) => v === c.frame[i]));
    if (r?.action && !loadMore) return IOS_ACTION_ROW;
    return (px, py) => !!r && (r.ctl.some((b) => inRect(px, py, b, BOX_SLACK)) || s.obs.some((b) => inRect(px, py, b)));
  },
  nameAt: (full, c) => {
    const r = screen(full).rows.find((z) => z.cell.frame.every((v, i) => v === c.frame[i]));
    return r ? [(r.nameAt[0] + r.nameAt[2]) / 2, (r.nameAt[1] + r.nameAt[3]) / 2] : null;
  },
  canScrollForward: (r) => { const s = screen(r.full); return s.li < 0 ? undefined : s.nodes[s.li]!.fwd; },
  rowStates: true,
  phone: { questions: (q) => q.replace("same iPhone page", "same Android app page").replace("on the iPhone page", "on the Android page"), on: "on Android" },
};


function listingInUnits(v: ListingView, k: number): ListingView {
  const u = (x: number) => Math.round((x / k) * 10) / 10;
  const frame = ([x, y, width, height]: Frame): Frame => [u(x), u(y), u(width), u(height)];
  return { ...v, size: { width: u(v.size.width), height: u(v.size.height) },
    els: v.els.map((e) => ({ ...e, frame: frame(e.frame) })), ...(v.areaEnd !== undefined ? { areaEnd: u(v.areaEnd) } : {}),
    ...(v.areaStart !== undefined ? { areaStart: u(v.areaStart) } : {}),
    ...(v.reads ? { reads: v.reads.map((r) => ({ ...r, frame: frame(r.frame) })) } : {}) };
}

export const androidListingView = (px: ListingView, k: number): ListingView => listingRowsWithoutSeparators(listingInUnits(px, k));

const LINE_MAX = 40;
/** Lines of one row start within this share of the width of each other, the gap between them under this share of the shorter. */
const LINE_ALIGN_SHARE = 0.04, LINE_GAP_SHARE = 0.6;

/**
 * `v` with the rows of a list drawn without separators: each run of two or more lines of text stacked at one left edge (a
 * title over its summary) is one row, framed by its words. An icon left of it, or a text of two characters or fewer, is its
 * own icon, kept only when named as an on/off control.
 */
function listingRowsWithoutSeparators(v: ListingView): ListingView {
  const W = v.size.width;
  const bottom = (e: ListingElement) => e.frame[1] + e.frame[3];
  const runs: ListingElement[][] = [];
  for (const e of [...v.els].sort((a, b) => a.frame[1] - b.frame[1])) {
    if (e.type !== "text" || !e.label.trim() || e.label.trim() === v.title.trim() || e.value.trim() || (e.lines?.length ?? 0) > 1 || e.frame[3] >= LINE_MAX) continue;
    const run = runs.find((r) => { const p = r.at(-1)!; return Math.abs(e.frame[0] - p.frame[0]) <= LINE_ALIGN_SHARE * W &&
      Math.abs(e.frame[1] - bottom(p)) < LINE_GAP_SHARE * Math.min(p.frame[3], e.frame[3]); });
    if (run) run.push(e); else runs.push([e]);
  }
  const drop = new Set<ListingElement>(), rows: ListingElement[] = [];
  for (const run of runs.filter((r) => r.length > 1)) {
    const x0 = run[0]!.frame[0], y0 = run[0]!.frame[1], y1 = bottom(run.at(-1)!);
    const inBand = (e: ListingElement) => !run.includes(e) && e.frame[1] + e.frame[3] / 2 >= y0 && e.frame[1] + e.frame[3] / 2 <= y1;
    const icons = v.els.filter((e) => inBand(e) && e.frame[0] + e.frame[2] <= x0 &&
      ((e.type === "text" && e.label.trim().length <= 2) || (e.type === "icon" && !ON_OFF_NAME.test(e.desc))));
    const x1 = Math.max(...run.map((e) => e.frame[0] + e.frame[2]));
    [...run, ...icons].forEach((e) => drop.add(e));
    rows.push({ type: "text", label: run.map((e) => e.label).join(" "), desc: "", value: "", on: null, lines: run.map((e) => e.label),
      frame: [x0, y0, x1 - x0, y1 - y0] });
  }
  return rows.length ? { ...v, els: [...v.els.filter((e) => !drop.has(e)), ...rows] } : v;
}

const ON_OFF_NAME = /\b(?:switch|toggle|check\s?box|radio)\b/i;

const LISTING_DOUBT = {
  unnamed: "an icon on the screen has no name yet, so a control in the row cannot be ruled out",
  switch: "the row holds a switch (on/off control) that a tap on the row would change",
  onOff: "the row holds an on/off control that a tap on the row would change",
  info: "the screen checker reads the row as only showing information, with no page to open",
} as const;
export const ANDROID_ROW_HAZARDS: ReadonlySet<string> = new Set([...Object.values(LISTING_DOUBT), MENU_ROW].map((w) => `not opened: ${w}`));

/** Why the row whose band is `row` (walk units) is not opened on `v`, or null when nothing on the picture says a tap on it may act. */
export function listingRowDoubt(v: ListingView, row: Frame): string | null {
  if (v.covered !== true) return LISTING_DOUBT.unnamed;
  const on = v.els.filter((e) => { const y = e.frame[1] + e.frame[3] / 2; return e.type !== "key" && y >= row[1] && y <= row[1] + row[3]; });
  if (on.some((e) => e.type === "switch")) return LISTING_DOUBT.switch;
  if (on.some((e) => (e.type === "icon" || e.type === "button") && ON_OFF_NAME.test(`${e.desc} ${e.label}`))) return LISTING_DOUBT.onOff;
  return null;
}

export function androidListingTree(doubt: (full: string, row: Frame) => string | null): WalkTree {
  const { shape, backKey, backButton, backReads, phone } = ANDROID_TREE;
  return { ...IOS_TREE, shape, backKey, backButton, backReads, phone,
    cells: (full) => {
      const cut = new Set(treeNodes(full).flatMap((n) => (n.role === "Cell" && n.value === "partial" && n.frame ? [n.frame.join()] : [])));
      return IOS_TREE.cells(full).map((c) => {
        const t = c.texts[0]?.trim();
        const named = t && c.name && c.name !== t && t.split(", ")[0]!.trim() === c.name ? { ...c, name: t, key: `${c.ident ?? ""}|${t}` } : c;
        return cut.has(c.frame.join()) ? { ...named, partial: true } : named;
      });
    },
    rowHazard: (full, c, loadMore) => {
      const why = doubt(full, c.frame) ?? (!c.switch && !c.header && !c.kids.some((k) => k.role === "Image" && CHEVRON.test(k.label ?? "")) ? LISTING_DOUBT.info : null);
      return why ? `not opened: ${why}` : IOS_TREE.rowHazard(full, c, loadMore);
    },
    swipeStart: (full, dir, W, H, avoid) => { const l = IOS_TREE.listFrame(full); return swipeStart(full, dir, W, H, avoid, l ? [Math.max(l[1], 0), Math.min(l[1] + l[3], H)] : [0, H]); } };
}
