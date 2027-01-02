import { createHash } from "node:crypto";
import { parseIosTreeValue } from "./ios-value.js";
import { STATE_MARKERS_SOURCE } from "@lusor/format";
import { renderListTree, rowTitle, viewLabel, type ItemNode, type ListNode, type ScreenNode } from "./list-tree.js";
import { canScroll, type ListIdentity, type ScrollResolver, type ScrollWord } from "./scroll-signal.js";
import { chainRead, type CountRow, type RowChain } from "./row-count.js";
import { PAGE_TOL, type ListEnd, type PageList } from "./scroll-planner.js";
import { sanitizeScreenTitle, stableChromeFingerprint, type FingerprintElement } from "./screen-fingerprint.js";

const EID_TOL = 6;
const OPENED_VALUE_CHARS = 24;
const OPENED_NOTE_CHARS = 80;
const TITLE_CHARS = 32;
const ID_LINE_PREFIX = "IDs: ";

interface Node {
  line: number;
  indent: number;
  index: number | null;
  cls: string;
  rid: string;
  text: string;
  b: [number, number, number, number] | null;
  parent: number;
  kids: number[];
  sig: string;
  flags: string;
  val?: string;
  label?: string;
  placeholder?: string;
  row?: boolean;
  scrollable?: boolean;
  password?: boolean;
}

const ANDROID_LINE = new RegExp(
  String.raw`^(\s*)(?:\[(\d+)\])?<([^\s/>]+)(?: id="([^"]*)")? \/>(?: "(.*)")?(${STATE_MARKERS_SOURCE})  \[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$`,
);
/** `verbosity: 'full'` (get_ui_state full:true): bounds inside the tag, after the full class name. */
const ANDROID_FULL_LINE = /^(\s*)(?:\[(\d+)\])?<([^\s/>]+)(?: id="([^"]*)")? class="[^"]*" bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]" depth=\d+ [^"]* \/>(?: "(.*)")?$/;
const IOS_LINE = /^(?:\[(\d+)\] )?(\s*)([A-Za-z]+)(?:, \{\{(-?[\d.]+), (-?[\d.]+)\}, \{(-?[\d.]+), (-?[\d.]+)\}\})?(.*)$/;
const IOS_FIELD_END = String.raw`'(?=, [A-Za-z][\w ]*(?:[:,]|$)| · e\d+\s*$|\s*$)`;
const IOS_LABEL = new RegExp(String.raw`\blabel: '((?:\\.|[^\\])*?)` + IOS_FIELD_END);
const IOS_ID = new RegExp(String.raw`\bidentifier: '((?:\\.|[^\\])*?)` + IOS_FIELD_END);
const IOS_PLACEHOLDER = /\bplaceholderValue: '((?:[^'\\]|\\.)*)'/;
const LIST_CLASS = /(?:RecyclerView|ListView|GridView)$|^(?:Table|CollectionView)$/;
const QUERY_CLASS = /(?:EditText|AutoCompleteTextView|SearchView)$|^(?:SearchField|TextField)$/;
const SEARCH_CLASS = /(?:SearchView|SearchAutoComplete)$/;
const SEARCH_ID = /search|query|filter|find/i;
const CHOICE_CLASS = /(?:Chip|Tab|TabView|RadioButton|ToggleButton|Switch|CheckBox|CompoundButton)$/;
const TITLE_HOLDER = /toolbar|action_bar|app_bar|appbar|title_bar|titlebar/i;
const SYSTEM_RIDS = new Set(["statusBarBackground", "navigationBarBackground"]);
/** Overlay and state ids that come and go on one screen: not part of the screen ID. */
const TRANSIENT_RID = /insertion_handle|snackbar|toast|progress|fab|floating_action|empty|tooltip|^PopoverDismissRegion$/i;
const VERTICAL_SCROLL = /(?:^|\.)(?:ScrollView|NestedScrollView)$/;
const DELETE_LABEL = /^(?:delete|remove)$/i;
const BACK_KEY = /^(?:4|keycode_back|back)$/i;
const RELATION_IDS = 3;
const MIN_FINGERPRINT_CHARS = 8;
const SCROLLER = /ScrollView|RecyclerView|ListView|GridView|ViewPager|WebView|ScrollArea|Table$/;
const CONTROL_CLASS = /Button|Toolbar|ActionBar|ActionMenu|MenuItem|NavigationBar|TabLayout|TabView/;
const PROGRESS_CLASS = /ProgressBar|ProgressIndicator|ActivityIndicator|CircularProgress|LoadingIndicator/;
const PLACEHOLDER = /^(?:(?:loading|please wait|refreshing|updating|syncing|connecting|fetching)\b[\s.…!]*|[\s.…]+)$/;
const CONFIRM_LABEL = /^(?:delete|remove|ok|yes|confirm)$/i;
const BAR_CLASS = /^(?:Toolbar|TabBar|NavigationBar|SegmentedControl)$/;
const WEB_LINK = /^Link$/;
const ID_SEP = /[_\-.]/;
const GENERATED_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?:^|[_\-.])(?=[0-9a-f]*\d)[0-9a-f]{16,}(?:$|[_\-.])|\d{10,}/i;
const IOS_POPUP = /^(?:Alert|Sheet|Popover|Dialog|Menu)$/;
const IOS_TAP = /^(?:Cell|Link|Switch|Slider|Stepper|TextField|SecureTextField|SearchField|SegmentedControl|PickerWheel|Key|MenuItem)$/;

const passive = (screen: { ios: boolean }, n: { cls: string; index: number | null }): boolean => (screen.ios ? n.cls === "StaticText" : n.index === null);

const norm = (t: string): string => t.replace(/\s+/g, " ").trim().toLowerCase();

export const boundsKey = (b: readonly [number, number, number, number]): string => b.join(",");

const reflects = (rows: readonly Row[], query: string): boolean => {
  const words = query.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.length > 0 && rows.some((r) => words.every((w) => r.sig.includes(w)));
};

export function parseTree(tree: string): { nodes: Node[]; ios: boolean } {
  const nodes: Node[] = [];
  const stack: number[] = [];
  let ios = false;
  tree.split("\n").forEach((line, lineNo) => {
    let node: Node | null = null;
    const a = ANDROID_LINE.exec(line);
    const f = a ? null : ANDROID_FULL_LINE.exec(line);
    if (a) {
      node = {
        line: lineNo, indent: a[1]!.length, index: a[2] ? Number(a[2]) : null, cls: a[3]!, rid: a[4] ?? "", text: a[5] ?? "",
        b: [Number(a[7]), Number(a[8]), Number(a[9]), Number(a[10])], parent: -1, kids: [], sig: "", flags: (a[6] ?? "").trim(),
      };
    } else if (f) {
      node = {
        line: lineNo, indent: f[1]!.length, index: f[2] ? Number(f[2]) : null, cls: f[3]!, rid: f[4] ?? "", text: f[9] ?? "",
        b: [Number(f[5]), Number(f[6]), Number(f[7]), Number(f[8])], parent: -1, kids: [], sig: "",
        flags: `${/ checked=true\b/.test(line) ? "Checked " : ""}${/ selected=true\b/.test(line) ? "Selected" : ""}`.trim(),
        ...(/ scrollable=true\b/.test(line) ? { scrollable: true } : {}),
        ...(/ password=true\b/.test(line) ? { password: true } : {}),
      };
    } else if (line.trim() && !/^\s*(?:\[\d+\])?\s*</.test(line)) {
      const m = IOS_LINE.exec(line);
      if (m && m[4] !== undefined) {
        ios = true;
        const rest = m[8] ?? "";
        const v = parseIosTreeValue(rest);
        const x = Number(m[4]), y = Number(m[5]), w = Number(m[6]), h = Number(m[7]);
        const cls = m[3]!;
        const label = IOS_LABEL.exec(rest)?.[1] ?? "";
        const val = v ?? "";
        const headingLevel = /^(?:Link|StaticText|Heading)$/.test(cls) && /^[1-6]$/.test(val) && label.trim() !== "";
        node = {
          line: lineNo, indent: m[2]!.length, index: m[1] ? Number(m[1]) : null, cls, rid: IOS_ID.exec(rest)?.[1] ?? "",
          text: [label, headingLevel ? "" : val].filter((t) => t.trim()).join(" "),
          b: [x, y, x + w, y + h], parent: -1, kids: [], sig: "", flags: "", val, label,
        };
        const ph = IOS_PLACEHOLDER.exec(rest)?.[1];
        if (ph !== undefined) node.placeholder = ph;
      }
    }
    if (!node) return;
    while (stack.length && nodes[stack[stack.length - 1]!]!.indent >= node.indent) stack.pop();
    const i = nodes.length;
    if (stack.length) {
      node.parent = stack[stack.length - 1]!;
      nodes[node.parent]!.kids.push(i);
    }
    stack.push(i);
    nodes.push(node);
  });
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!;
    const parts = n.text ? [norm(n.text)] : [];
    for (const k of n.kids) if (nodes[k]!.sig) parts.push(nodes[k]!.sig);
    n.sig = parts.filter(Boolean).join(" | ");
  }
  return { nodes, ios };
}

interface RowFacts { sig: string }

function elementKey(row: RowFacts): string {
  return row.sig;
}

function compatible(a: RowFacts, b: RowFacts): boolean {
  const ka = elementKey(a), kb = elementKey(b);
  if (ka === kb) return true;
  const pa = new Set(ka.split(" | ")), pb = new Set(kb.split(" | "));
  return pa.size > 0 && pb.size > 0 && ([...pa].every((p) => pb.has(p)) || [...pb].every((p) => pa.has(p)));
}

function sameRow(a: { sig: string; full?: boolean; partial?: boolean }, b: { sig: string; full?: boolean; partial?: boolean }): boolean {
  const whole = (x: { full?: boolean; partial?: boolean }) => x.full ?? !x.partial;
  return whole(a) && whole(b) && a.sig === b.sig;
}

function clippedOf(clip: string, whole: string, title: string): boolean {
  const w = clip && whole && title ? whole.split(" | ") : [];
  const c = clip.split(" | ").filter(Boolean);
  return w.includes(title) && c.length > 0 && c.every((v) => w.some((p) => p.startsWith(v)));
}

interface ItemFacts { list: string; sig: string; full: boolean; fp: string; title?: string }

function sameItem(a: ItemFacts, b: ItemFacts): boolean {
  const title = b.title ?? "";
  if (!a.fp || a.fp !== b.fp || listContainer(a.list) !== listContainer(b.list)) return false;
  if (a.full && b.full) return a.sig === b.sig;
  if (a.full !== b.full) return a.full ? clippedOf(b.sig, a.sig, title) : clippedOf(a.sig, b.sig, title);
  const parts = `${a.sig} | ${b.sig}`.split(" | ");
  return a.list === b.list && title !== "" && a.sig !== "" && b.sig !== "" && parts.includes(title);
}

function descendants(nodes: Node[], i: number, out: Set<number>): void {
  out.add(i);
  for (const k of nodes[i]!.kids) descendants(nodes, k, out);
}

const ROW_CONTROL = /(?:Button|CheckBox|Switch|Chip|Spinner|SeekBar|EditText|Slider)$/;
const rectArea = (b: [number, number, number, number]): number => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const within = (a: [number, number, number, number], b: [number, number, number, number]): boolean => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
const meets = (a: [number, number, number, number], b: [number, number, number, number]): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
function shape(nodes: Node[], i: number, depth = 3): string {
  const n = nodes[i]!;
  return `${n.cls}${n.index !== null ? "*" : ""}(${depth > 1 ? n.kids.map((k) => shape(nodes, k, depth - 1)).join(",") : ""})`;
}

function laidOutRows(nodes: Node[], si: number): number[] | null {
  const sc = nodes[si]!;
  if (!VERTICAL_SCROLL.test(sc.cls) || !sc.b || sc.kids.length !== 1) return null;
  const all = new Set<number>();
  descendants(nodes, si, all);
  if ([...all].some((k) => LIST_CLASS.test(nodes[k]!.cls))) return null;
  const rows = nodes[sc.kids[0]!]!.kids.filter((k) => nodes[k]!.b && nodes[k]!.sig);
  const tapTarget = (k: number) => {
    const sub = new Set<number>();
    descendants(nodes, k, sub);
    return [...sub].some((j) => nodes[j]!.index !== null && nodes[j]!.b && !ROW_CONTROL.test(nodes[j]!.cls) && rectArea(nodes[j]!.b!) >= 0.5 * rectArea(nodes[k]!.b!));
  };
  const whole = rows.filter((k) => within(nodes[k]!.b!, sc.b!));
  for (let x = 1; x < whole.length; x++) if (nodes[whole[x]!]!.b![1] < nodes[whole[x - 1]!]!.b![3] - 2) return null;
  const groups = new Map<string, number>();
  for (const k of whole) if (tapTarget(k)) { const f = shape(nodes, k); groups.set(f, (groups.get(f) ?? 0) + 1); }
  const best = Math.max(0, ...groups.values());
  return best >= 2 && best * 3 >= whole.length * 2 ? rows : null;
}

function composeRows(nodes: Node[], ci: number): number[] | null {
  const c = nodes[ci]!;
  if (c.cls !== "View" || c.index === null || !c.b) return null;
  for (let p = c.parent; p >= 0; p = nodes[p]!.parent) if (nodes[p]!.cls.endsWith("WebView")) return null;
  const all = new Set<number>();
  descendants(nodes, ci, all);
  if ([...all].some((k) => LIST_CLASS.test(nodes[k]!.cls))) return null;
  const rows = c.kids.filter((k) => nodes[k]!.b && nodes[k]!.sig);
  const whole = rows.filter((k) => within(nodes[k]!.b!, c.b!));
  for (let x = 1; x < whole.length; x++) if (nodes[whole[x]!]!.b![1] < nodes[whole[x - 1]!]!.b![3] - 2) return null;
  const width = c.b[2] - c.b[0];
  const groups = new Map<string, number>();
  for (const k of whole) {
    const r = nodes[k]!;
    if (r.cls === "View" && r.index !== null && r.b![2] - r.b![0] >= 0.8 * width) groups.set(shape(nodes, k), (groups.get(shape(nodes, k)) ?? 0) + 1);
  }
  const best = Math.max(0, ...groups.values());
  return best >= 2 && best * 3 >= whole.length * 2 ? rows : null;
}

function listContainers(nodes: Node[]): { containers: Array<{ i: number; rows: number[] }>; dropped: number[] } {
  const found: Array<{ i: number; rows: number[]; laid: boolean }> = [];
  nodes.forEach((n, i) => {
    if (LIST_CLASS.test(n.cls) && n.b) { found.push({ i, rows: n.kids, laid: false }); return; }
    const rows = laidOutRows(nodes, i) ?? composeRows(nodes, i);
    if (rows) found.push({ i, rows, laid: true });
  });
  const dropped = found.filter((c) => c.laid && found.some((o) => o !== c && (within(nodes[c.i]!.b!, nodes[o.i]!.b!)
    || (meets(nodes[c.i]!.b!, nodes[o.i]!.b!) && rectArea(nodes[o.i]!.b!) > rectArea(nodes[c.i]!.b!))))).map((c) => c.i);
  return { containers: found.filter((c) => !dropped.includes(c.i)).map(({ i, rows }) => ({ i, rows })), dropped };
}

function backLabel(nodes: Node[]): string {
  return nodes.find((n) => n.rid === "BackButton" && n.b)?.text ?? "";
}

export function iosAppOf(tree: string): { bundle: string; label: string } {
  const line = tree.split("\n").find((l) => /^\s*Application\b/.test(l)) ?? "";
  const field = (k: string) => new RegExp(`\\b${k}: '((?:[^'\\\\]|\\\\.)*)'`).exec(line)?.[1]?.trim() || "";
  return { bundle: field("identifier"), label: field("label") };
}

export function screenPathOf(tree: string): string {
  const { nodes } = parseTree(tree);
  return [norm(backLabel(nodes)), titleOf(nodes)].filter(Boolean).join(" > ");
}

function nodesToFingerprintElements(nodes: readonly Node[], ios: boolean): FingerprintElement[] {
  const out: FingerprintElement[] = [];
  for (const n of nodes) {
    if (!n.b) continue;
    const text = ios
      ? (n.label?.trim() || n.val?.trim() || n.text.trim() || (n.cls === "NavigationBar" && n.rid && !/[_/]/.test(n.rid) ? n.rid : ""))
      : n.text;
    out.push({
      cls: n.cls,
      ...(n.rid ? { id: n.rid } : {}),
      ...(text ? { text } : {}),
      frame: [n.b[0], n.b[1], n.b[2] - n.b[0], n.b[3] - n.b[1]],
      interactive: n.index !== null || (ios && (IOS_TAP.test(n.cls) || n.cls === "Button" || n.cls === "Tab")),
      scrollable: n.scrollable === true || SCROLLER.test(n.cls) || LIST_CLASS.test(n.cls),
      password: n.password === true || n.cls === "SecureTextField",
    });
  }
  return out;
}

export function headingOf(tree: string): string {
  const { nodes, ios } = parseTree(tree);
  return stableChromeFingerprint({ app: "", elements: nodesToFingerprintElements(nodes, ios) }).title
    || sanitizeScreenTitle(titleOf(nodes, (t) => t.trim()));
}

export function androidTitleOf(tree: string): string {
  const { nodes } = parseTree(tree);
  const fpTitle = stableChromeFingerprint({ app: "", elements: nodesToFingerprintElements(nodes, false) }).title;
  if (fpTitle) return fpTitle;
  const own = nodes.find((n) => (n.cls.endsWith("Toolbar") || TITLE_HOLDER.test(n.rid)) && n.index === null && n.text.trim());
  return sanitizeScreenTitle(own ? own.text.trim() : titleOf(nodes, (t) => t.trim()));
}

function titleOf(nodes: Node[], fmt: (t: string) => string = norm): string {
  for (const n of nodes) {
    if (n.cls === "NavigationBar") return fmt(n.rid || n.text);
    if (!(n.cls.endsWith("Toolbar") || TITLE_HOLDER.test(n.rid))) continue;
    for (const k of n.kids) {
      const kid = nodes[k]!;
      if (kid.text && kid.index === null) return fmt(kid.text);
      for (const g of kid.kids) if (nodes[g]!.text && nodes[g]!.index === null) return fmt(nodes[g]!.text);
    }
  }
  return iosTitleOf(nodes, fmt);
}

function iosTitleOf(nodes: Node[], fmt: (t: string) => string = norm): string {
  const width = Math.max(0, ...nodes.map((n) => n.b?.[2] ?? 0));
  const back = nodes.find((n) => n.cls === "Button" && n.rid === "BackButton" && n.b);
  const held = (i: number) => {
    for (let k = i; k >= 0; k = nodes[k]!.parent) if (nodes[k]!.row || /^(?:Cell|Table|CollectionView|Button|Link|Switch|TextField|SearchField)$/.test(nodes[k]!.cls)) return true;
    return false;
  };
  const cands = nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => n.cls === "StaticText" && n.text.trim() && n.b && n.b[1] < (back ? back.b![3] + 60 : 130) && !held(i));
  const centred = (n: Node) => width > 0 && Math.abs((n.b![0] + n.b![2]) / 2 - width / 2) <= 0.15 * width;
  const inline = (n: Node) => back !== undefined && n.b![1] < back.b![3] && n.b![3] > back.b![1] && centred(n);
  const large = (n: Node) => back !== undefined && n.b![1] >= back.b![3] - 10 && n.b![3] - n.b![1] >= 24;
  const top = (x: Node, y: Node) => x.b![1] - y.b![1] || x.b![0] - y.b![0];
  const pick = cands.map(({ n }) => n).sort(top).find(inline) ?? cands.map(({ n }) => n).sort(top).find(large) ??
    (back ? undefined : cands.map(({ n }) => n).sort(top).find((n) => centred(n) && n.b![1] < 130));
  return pick ? fmt(pick.text) : "";
}

interface Row extends RowFacts {
  line: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  partial: boolean;
}

interface ListRead {
  key: string;
  role: string;
  name: string;
  cls: string;
  rid: string;
  ctop: number;
  cbottom: number;
  cleft: number;
  cright: number;
  rows: Row[];
  base?: string;
  heading?: string;
  group?: string;
  grid?: true;
}

interface Screen {
  sid: string;
  layout: string;
  lists: ListRead[];
  present: Set<string>;
  nodes: Node[];
  ios: boolean;
  title: string;
  query: string;
  choices: string[];
  ids: string[];
  idNodes: Array<{ rid: string; cls: string; text: string }>;
}

const CONTROL_WORD = /^(?:button|btn|toggle|switch|tab|icon|link|menu|action|cta|field)$/i;

function idFits(prefix: string, a: string, b: string): boolean {
  if (a === b || !a.startsWith(prefix) || !b.startsWith(prefix)) return false;
  const ra = a.slice(prefix.length), rb = b.slice(prefix.length);
  const la = ra.split(ID_SEP).pop()!, lb = rb.split(ID_SEP).pop()!;
  return Boolean(ra && rb) && !(la === lb && CONTROL_WORD.test(la));
}

function idPrefix(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let cut = i - 1;
  while (cut >= 0 && !ID_SEP.test(a[cut]!)) cut--;
  const prefix = a.slice(0, cut + 1);
  return cut >= 3 && idFits(prefix, a, b) ? prefix : "";
}

interface Group { parts: number[]; kind: "cell" | "ids" | "id" | "node"; rid: string; shape: string; b: [number, number, number, number]; card?: boolean }

interface Run { parent: number; kind: Group["kind"]; key: string; groups: Group[]; grid?: true }

const box = (nodes: Node[], parts: number[]): [number, number, number, number] | null => {
  const bs = parts.map((k) => nodes[k]!.b).filter((b): b is [number, number, number, number] => Boolean(b));
  return bs.length ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))] : null;
};

const CARD_GAP = 40;

function cardTails(nodes: Node[], kids: number[]): Map<number, number> {
  const out = new Map<number, number>();
  let anchors = 0;
  for (let i = 0; i < kids.length; i++) {
    const a = nodes[kids[i]!]!;
    if (!a.rid || !a.b || !a.kids.length || a.cls === "Cell" || WEB_LINK.test(a.cls) || (i + 1 < kids.length && nodes[kids[i + 1]!]!.rid === a.rid)) continue;
    if (a.b[2] - a.b[0] < 90 || a.b[3] - a.b[1] < 90) continue;
    anchors++;
    let bottom = a.b[3];
    let j = i;
    for (; j + 1 < kids.length; j++) {
      const t = nodes[kids[j + 1]!]!;
      if (!(t.cls === "StaticText" || t.cls === "Image") || t.kids.length || !t.b) break;
      const mid = (t.b[0] + t.b[2]) / 2;
      if (mid < a.b[0] - EID_TOL || mid > a.b[2] + EID_TOL || t.b[1] < a.b[1] - EID_TOL || t.b[1] - bottom > CARD_GAP) break;
      bottom = Math.max(bottom, t.b[3]);
    }
    if (j > i) out.set(i, j);
  }
  return out.size >= 2 && 3 * out.size >= 2 * anchors ? out : new Map();
}

function cardLike(nodes: Node[], parts: number[], b: [number, number, number, number]): boolean {
  if (b[2] - b[0] < 90 || b[3] - b[1] < 90) return false;
  const texts = new Set<string>();
  for (const part of parts) {
    const all = new Set<number>();
    descendants(nodes, part, all);
    for (const i of all) {
      const n = nodes[i]!;
      const small = Boolean(n.b && n.b[2] - n.b[0] <= 48 && n.b[3] - n.b[1] <= 48);
      if (n.text.trim() && n.cls !== "Image" && !(small && underControl(nodes, i, part))) texts.add(norm(n.text));
    }
  }
  return (texts.size >= 2 && [...texts].some((t) => t.length >= 5)) || [...texts].some((t) => t.length >= 20);
}

function groupsOf(nodes: Node[], kids: number[]): (Group | null)[] {
  const out: (Group | null)[] = [];
  const tails = cardTails(nodes, kids);
  for (let i = 0; i < kids.length;) {
    const n = nodes[kids[i]!]!;
    let j = i + 1;
    const tail = tails.get(i);
    if (tail !== undefined) j = tail + 1;
    else if (n.rid && n.cls !== "Cell") while (j < kids.length && nodes[kids[j]!]!.rid === n.rid && nodes[kids[j]!]!.cls !== "Cell") j++;
    const parts = kids.slice(i, j);
    i = j;
    const b = box(nodes, parts);
    const kind: Group["kind"] | null = !b || WEB_LINK.test(n.cls) ? null : tail !== undefined ? "id" : parts.length > 1 ? "ids" : n.cls === "Cell" ? "cell" : n.kids.length ? (n.rid ? "id" : "node") : null;
    const tallest = Math.max(...parts.map((k) => (nodes[k]!.b ? nodes[k]!.b![3] - nodes[k]!.b![1] : 0)));
    if (!kind || (kind === "ids" && b![3] - b![1] > 2 * tallest)) { out.push(null); continue; }
    out.push({ parts, kind, rid: n.rid, shape: `${n.cls}(${n.kids.map((k) => nodes[k]!.cls).join(",")})`, b: b!, ...((kind === "id" || kind === "ids") && cardLike(nodes, parts, b!) ? { card: true } : {}) });
  }
  return out;
}

function flatRuns(nodes: Node[], inRows: Set<number>): Run[] {
  const runs: Run[] = [];
  const roots = nodes.flatMap((n, i) => (n.parent < 0 ? [i] : []));
  [-1, ...nodes.keys()].forEach((pi) => {
    const p = nodes[pi];
    const kids = p ? p.kids : roots;
    if (kids.length < 2 || (p && (inRows.has(pi) || LIST_CLASS.test(p.cls) || BAR_CLASS.test(p.cls) || CONTROL_CLASS.test(p.cls)))) return;
    let cur: Group[] = [];
    let key = "";
    let band: Group[] = [];
    let bands = 0;
    let wrapped = false;
    const close = () => {
      if (wrapped && bands < 2) cur = [];
      const grid = wrapped;
      if (cur.length >= (cur[0]?.kind === "node" ? 3 : 2)) {
        runs.push({ parent: pi, kind: cur[0]!.kind, key, groups: cur, ...(grid ? { grid: true as const } : {}) });
        for (const g of cur) for (const k of g.parts) descendants(nodes, k, inRows);
      }
      cur = [];
      key = "";
      band = [];
      bands = 0;
      wrapped = false;
    };
    for (const g of groupsOf(nodes, kids)) {
      const prev = cur[cur.length - 1];
      let k = "";
      let move: "below" | "beside" | null = null;
      if (g && prev && g.kind === prev.kind) {
        const bandBottom = Math.max(...band.map((x) => x.b[3]));
        if (g.b[1] >= bandBottom - EID_TOL && band.some((x) => g.b[0] < x.b[2] && x.b[0] < g.b[2])) move = "below";
        else if (g.card && prev.card && g.b[0] >= prev.b[2] - EID_TOL &&
          Math.min(g.b[3], prev.b[3]) - Math.max(g.b[1], prev.b[1]) >= 0.5 * Math.min(g.b[3] - g.b[1], prev.b[3] - prev.b[1])) move = "beside";
      }
      if (g && move) {
        if (g.kind === "cell") k = "Cell";
        else if (g.kind === "node") k = g.shape === prev!.shape ? g.shape : "";
        else if (!key || idFits(key, prev!.rid, g.rid)) k = key || idPrefix(prev!.rid, g.rid);
        else {
          const wide = idPrefix(prev!.rid, g.rid);
          if (wide && key.startsWith(wide) && cur.every((h, i) => !i || idFits(wide, cur[i - 1]!.rid, h.rid))) key = k = wide;
        }
      }
      if (k && (!key || k === key)) {
        cur.push(g!);
        key = k;
        if (move === "below") { band = [g!]; bands++; } else { band.push(g!); wrapped = true; }
        continue;
      }
      close();
      if (g) { cur = [g]; band = [g]; bands = 1; }
    }
    close();
  });
  return runs;
}

function underControl(nodes: Node[], i: number, top = -1): boolean {
  for (let k = i; k >= 0; k = nodes[k]!.parent) {
    if (CONTROL_CLASS.test(nodes[k]!.cls)) return true;
    if (k === top) break;
  }
  return false;
}

interface ScreenMemory {
  controls: Map<string, Map<string, Set<string>>>;
  contexts: Map<string, string[]>;
}

function readScreen(tree: string, pkg: string, memory: ScreenMemory = { controls: new Map(), contexts: new Map() }, size?: { width: number; height: number }, placeholders?: ReadonlySet<string>): Screen {
  const { nodes, ios } = parseTree(tree);
  const inRows = new Set<number>();
  const { containers: found } = listContainers(nodes);
  const containers = found.map((c) => c.i);
  const rowsOf = new Map(found.map((c) => [c.i, c.rows] as const));
  for (const c of found) for (const k of c.rows) descendants(nodes, k, inRows);
  const runs = ios ? flatRuns(nodes, inRows) : [];
  for (const i of inRows) nodes[i]!.row = true;
  if (!ios) nodes.forEach((n) => { if (VERTICAL_SCROLL.test(n.cls)) for (const k of n.kids) descendants(nodes, k, inRows); });
  const visible = (b: [number, number, number, number]): boolean => !ios || !size || (b[3] > 0 && b[1] < size.height && b[2] > 0 && b[0] < size.width);
  const bothShow = (i: number): boolean => {
    const n = nodes[i]!;
    if (!ios) return true;
    if (!n.b || !visible(n.b)) return false;
    if (!n.text.trim()) return n.cls !== "Other" || n.kids.length > 0;
    for (let k = n.parent; k >= 0; k = nodes[k]!.parent) if (nodes[k]!.text.trim()) return !norm(nodes[k]!.text).includes(norm(n.text));
    return true;
  };
  const idNodes = nodes.filter((n, i) => n.rid && !inRows.has(i) && bothShow(i) && !(ios && n.cls === "Image") && !SYSTEM_RIDS.has(n.rid) && !TRANSIENT_RID.test(n.rid));
  const rids = [...new Set(idNodes.map((n) => n.rid))].sort();
  const sid = `s${createHash("sha1").update(JSON.stringify([pkg, titleOf(nodes), rids])).digest("hex").slice(0, 4)}`;
  const layout = stableChromeFingerprint({
    app: pkg,
    size: size ?? null,
    elements: nodesToFingerprintElements(nodes, ios),
  }).layout;
  const typed = nodes.filter((n) => (ios ? n.cls === "SearchField" && n.val && n.val !== n.placeholder
    : n.text && (QUERY_CLASS.test(n.cls) || SEARCH_CLASS.test(n.cls)) && !(n.b && placeholders?.has(boundsKey(n.b)))));
  const text = (n: Node) => norm(ios ? n.val! : n.text);
  const typedText = typed.map(text).join(" ");
  const query = typed.filter((n) => ios || SEARCH_CLASS.test(n.cls) || SEARCH_ID.test(n.rid)).map(text).join(" ");
  const choices = [...new Set(nodes.filter((n, i) => !inRows.has(i) && !LIST_CLASS.test(n.cls) &&
    (/\bChecked\b/.test(n.flags) || (/\bSelected\b/.test(n.flags) && CHOICE_CLASS.test(n.cls))))
    .map((n) => norm(n.text) || n.sig.split(" | ")[0] || n.rid).filter(Boolean))].sort();
  const view = choices.length ? JSON.stringify([typedText, ...choices]) : typedText;
  const partials = (rows: Row[]) => {
    const tallest = Math.max(0, ...rows.map((r) => r.bottom - r.top));
    for (const r of rows) r.partial = r.bottom - r.top < 0.9 * tallest;
    return rows;
  };
  type Draft = Omit<ListRead, "key"> & { line: number; end: number; weak?: boolean };
  const endOf = (i: number): number => { let k = i; while (nodes[k]!.kids.length) k = nodes[k]!.kids[nodes[k]!.kids.length - 1]!; return nodes[k]!.line; };
  const drafts: Draft[] = containers.flatMap((ci) => {
    const c = nodes[ci]!;
    const rows: Row[] = [];
    for (const k of rowsOf.get(ci)!) {
      const r = nodes[k]!;
      if (!r.b || !r.sig || !visible(r.b)) continue;
      rows.push({ sig: r.sig, line: r.line, top: r.b[1], bottom: r.b[3], left: r.b[0], right: r.b[2], partial: false });
    }
    const tallest = Math.max(0, ...rows.map((r) => r.bottom - r.top));
    if (LIST_CLASS.test(c.cls)) for (const r of rows) r.partial = r.bottom - r.top < 0.9 * tallest;
    else {
      const hs = rows.filter((r) => r.top > c.b![1] + 1 && r.bottom < c.b![3] - 1).map((r) => r.bottom - r.top).sort((a, b) => a - b);
      const typical = hs.length ? hs[Math.floor(hs.length / 2)]! : tallest;
      for (const r of rows) r.partial = (r.top <= c.b![1] + 1 || r.bottom >= c.b![3] - 1) && r.bottom - r.top < 0.97 * typical;
    }
    if (ios && size && !rows.length) return [];
    return [{ line: c.line, end: endOf(ci), role: `${c.cls}#${c.rid}`, cls: c.cls, rid: c.rid, name: c.rid || c.cls, ctop: c.b![1], cbottom: c.b![3], cleft: c.b![0], cright: c.b![2], rows }];
  });
  const app = IOS_LABEL.exec(tree.trimStart().split("\n", 1)[0]!)?.[1] ?? "";
  const underHeader = (g: Group, run: Run, after: boolean): boolean => {
    if (!ios || !size || !run.grid) return false;
    const first = Math.min(...run.groups.flatMap((x) => x.parts));
    let from = -1;
    nodes.forEach((_, i) => { if (i < first && inRows.has(i)) from = i; });
    return nodes.some((h, hi) => hi > from && hi < first && !inRows.has(hi) && Boolean(h.b) && (BAR_CLASS.test(h.cls) || /^(?:StaticText|Image|SearchField)$/.test(h.cls)) &&
      h.b![3] <= size.height / 3 && h.b![3] > g.b[1] + EID_TOL && (g.b[1] < h.b![1] - EID_TOL || after) && h.b![0] < g.b[2] && g.b[0] < h.b![2]);
  };
  for (const run of runs) {
    const p = nodes[run.parent];
    const base = `${p && !ios ? `${p.cls}#${p.rid}` : "root"}>${run.kind}:${run.key}`;
    const left = Math.min(...run.groups.map((g) => g.b[0]));
    const texts = run.groups.map((g) => g.parts.flatMap((part) => {
      const all = new Set<number>();
      descendants(nodes, part, all);
      const ord = new Map<string, number>();
      return [...all].sort((a, b) => a - b).filter((i) => nodes[i]!.text.trim()).map((i) => {
        const n = nodes[i]!;
        const k = ord.get(n.cls) ?? 0;
        ord.set(n.cls, k + 1);
        const small = Boolean(n.b && n.b[2] - n.b[0] <= 48 && n.b[3] - n.b[1] <= 48);
        return { t: norm(n.text), ctl: small && underControl(nodes, i, part), i, at: `${n.cls}@${n.b ? Math.round((n.b[0] - left) / 8) : `#${k}`}` };
      });
    }));
    const byPlace = new Map<string, { labels: Set<string>; rows: number }>();
    for (const ts of texts) for (const x of ts) {
      if (!x.ctl) continue;
      const p = byPlace.get(x.at) ?? { labels: new Set<string>(), rows: 0 };
      p.labels.add(x.t);
      p.rows++;
      byPlace.set(x.at, p);
    }
    const memKey = JSON.stringify([pkg, app, base]);
    const dropped = memory.controls.get(memKey) ?? new Map<string, Set<string>>();
    for (const [at, p] of byPlace) {
      if (p.labels.size !== 1 || p.rows < 2 || 2 * p.rows < run.groups.length) continue;
      dropped.set(at, new Set([...(dropped.get(at) ?? []), ...p.labels]));
    }
    memory.controls.set(memKey, dropped);
    const own = (g: Group): string => !g.rid || GENERATED_ID.test(g.rid) ? "" :
      g.kind === "cell" ? (run.groups.filter((h) => h.rid === g.rid).length === 1 ? g.rid : "") :
      g.rid.startsWith(run.key) ? g.rid.slice(run.key.length) : "";
    const rows: Row[] = [];
    let under = false;
    run.groups.forEach((g, gi) => {
      const isCtl = (x: { ctl: boolean; at: string; t: string }) => x.ctl && Boolean(dropped.get(x.at)?.has(x.t));
      const own_ = texts[gi]!.filter((x) => !isCtl(x));
      const kept = [...own_, ...texts[gi]!.filter(isCtl)];
      if (!kept.length || !visible(g.b) || (under = underHeader(g, run, under))) return;
      const line = nodes[g.kind === "ids" ? kept[0]!.i : g.parts[0]!]!.line;
      const id = own(g);
      rows.push({ sig: [...kept.map((x) => x.t), ...(id ? [`#${id}`] : [])].join(" | "), line, top: g.b[1], bottom: g.b[3], left: g.b[0], right: g.b[2], partial: false });
    });
    if (rows.length < 2) continue;
    const top = Math.min(...rows.map((r) => r.top));
    const heading = JSON.stringify([...new Set(nodes.filter((n, i) => n.cls === "StaticText" && n.text.trim() && !/\d/.test(n.text) &&
      n.b && n.b[3] <= top + EID_TOL && !inRows.has(i) && bothShow(i) && !underControl(nodes, i)).map((n) => norm(n.text)))]);
    const at = `${sid}|${base}`;
    const context = memory.contexts.get(at)?.at(-1) ?? JSON.stringify(["", heading]);
    const role = `${base}|${createHash("sha1").update(context).digest("hex").slice(0, 8)}`;
    const lastGroup = run.groups[run.groups.length - 1]!;
    drafts.push({ line: nodes[run.groups[0]!.parts[0]!]!.line, end: endOf(lastGroup.parts[lastGroup.parts.length - 1]!), role, cls: run.kind, rid: run.key, weak: run.kind === "node", ...(run.grid ? { grid: true as const } : {}), base: at, heading, name: run.kind === "cell" ? "Cell" : run.kind === "node" ? run.groups[0]!.shape.split("(")[0]! : `${run.key}*`,
      ctop: top, cbottom: Math.max(...rows.map((r) => r.bottom)), cleft: Math.min(...rows.map((r) => r.left)), cright: Math.max(...rows.map((r) => r.right)), rows: partials(rows) });
  }
  drafts.sort((a, b) => a.line - b.line);
  const over = (a: Row, b: Row) =>
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > EID_TOL && Math.min(a.right, b.right) - Math.max(a.left, b.left) > EID_TOL;
  const inFront = (d: Draft, e: Draft) => e.line > d.end && !(e.weak && !d.weak) && e.rows.some((r) => d.rows.some((q) => over(q, r)));
  const menus = new Set(!ios ? [] : drafts.filter((e) => drafts.some((d) => d.line < e.line && inFront(d, e) &&
    e.cright - e.cleft < 0.8 * (d.cright - d.cleft))));
  const shown = !ios ? drafts : drafts.filter((d) => !menus.has(d) && !drafts.some((e) => !menus.has(e) && e.line > d.line && inFront(d, e)));
  const roles = new Map<string, number>();
  const lists = shown.map(({ line: _line, end: _end, role: base, ...d }) => {
    const n = roles.get(base) ?? 0;
    roles.set(base, n + 1);
    const role = n ? `${base}@${n}` : base;
    return { ...d, key: JSON.stringify([sid, role, view, pkg]), role, group: base, name: d.name + (n ? ` #${n + 1}` : "") };
  });
  return { sid, layout, lists, nodes, ios, present: new Set(drafts.flatMap((d) => (d.base && !menus.has(d) ? [d.base] : []))), title: titleOf(nodes), query, choices, ids: rids,
    idNodes: idNodes.map((n) => ({ rid: n.rid, cls: n.cls, text: n.text })) };
}

const listContainer = (key: string): string => {
  const [sid, role, , pkg] = JSON.parse(key) as string[];
  return JSON.stringify(pkg ? [pkg, role] : [sid, role]);
};

const listRole = (key: string): string => JSON.stringify((JSON.parse(key) as unknown[]).slice(1));

interface Prev { eid: string; row: Row }
interface Opened {
  fp: string;
  note: string;
  list: string;
  sig: string;
  full: boolean;
  detached?: boolean;
}
interface ListState {
  last: Prev[];
  known: Map<string, RowFacts>;
  maxShown: Map<string, number>;
  deleted: string[];
  motionAt: number;
  reassign?: boolean;
  order?: string[];
  ends?: Set<ListEnd>;
  endWin?: Partial<Record<ListEnd, string>>;
  endBefore?: boolean;
  scope?: string;
  span?: number;
  inside?: Set<string>;
  chainAt?: { id: number; pos: Map<string, number> };
  name?: string;
  readAt?: number;
  view?: string;
  tappedOutside?: boolean;
}

export interface IdAnnotation { suffix: Map<number, string>; above: string[]; below: string[] }

export class ElementIds {
  private next: number;
  private lists = new Map<string, ListState>();
  private tap: { x: number; y: number } | null = null;
  private last: Screen | null = null;
  private lastIds = new Map<string, Prev[]>();
  private rowsSeen = new Map<string, string>();
  private ctxRows = new Map<string, string>();
  private ctxBack = new Map<string, string>();
  private groupSeen = new Map<string, Array<{ key: string; top: number; left: number }>>();
  private groupShared = new Set<string>();
  private groupFresh = 0;
  private opened = new Map<string, Opened>();
  private covis = new Map<string, Set<string>>();
  private everTogether = new Map<string, Set<string>>();
  private shifted = new Set<string>();
  private twinIds = new Set<string>();
  private reopened = new Set<string>();
  private reopenGroup = new Map<string, string[]>();
  private seenAs = new Map<string, string[]>();
  private retired = new Set<string>();
  private lastOpen: { list: string; eid: string } | null = null;
  private pendingDelete: { list: string; eid: string; confirmed: boolean } | null = null;
  private motion = 0;
  private acts = 0;
  private counts = new Map<string, { key: string; title?: string; chain?: RowChain & { id: number; acts: number; read: number }; exact?: { n: number; id: number }; broken?: { why: string; seen: number } }>();
  private chains = 0;
  private actedSinceRead = false;
  private sigs = new Map<string, string>();
  private reads = 0;
  private tapReads = 0;
  private unconfirmed = new Set<string>();
  private firstChoices = new Map<string, string>();
  private pendingOpen: { o: { list: string; eid: string; row: Row }; from: Screen; ids: Map<string, Prev[]> } | null = null;
  private memory: ScreenMemory = { controls: new Map(), contexts: new Map() };
  private motionAtRead = 0;
  private backed = false;
  constructor(opts: { firstId?: number } = {}) {
    this.next = Math.max(1, opts.firstId ?? 1);
  }

  noteAction(verb: string, params: Record<string, unknown> | undefined): void {
    this.acts++;
    const x = Number(params?.x), y = Number(params?.y);
    this.tap = verb === "tap" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    if (!(verb === "tap" || verb === "back" || (verb === "key" && BACK_KEY.test(String(params?.keyCode ?? params?.key ?? ""))))) this.motion++;
    const label = this.tap && this.last && !this.actedSinceRead ? this.labelAt(this.last, this.tap) : "";
    if (this.tap && this.last && !this.actedSinceRead) {
      const t = this.tap;
      for (const l of this.last.lists) {
        const st = this.lists.get(l.key);
        if (st) st.tappedOutside = t.x < l.cleft || t.x > l.cright || t.y < l.ctop || t.y > l.cbottom;
      }
    }
    const tapped = this.tap;
    this.backed = verb === "back" || (verb === "key" && BACK_KEY.test(String(params?.keyCode ?? params?.key ?? ""))) ||
      Boolean(tapped && this.last && !this.actedSinceRead && this.last.nodes.some((n) => n.rid === "BackButton" && n.b &&
        tapped.x >= n.b[0] && tapped.x <= n.b[2] && tapped.y >= n.b[1] && tapped.y <= n.b[3]));
    const pending = this.pendingDelete;
    if (pending && !pending.confirmed && label && CONFIRM_LABEL.test(label)) pending.confirmed = true;
    else this.pendingDelete = this.lastOpen && label && DELETE_LABEL.test(label) ? { ...this.lastOpen, confirmed: false } : null;
    this.actedSinceRead = true;
    this.tapReads = 0;
    this.pendingOpen = null;
  }

  private keepGroups(screen: Screen): void {
    const scope = (key: string): string => { const [sid, , ...rest] = JSON.parse(key) as string[]; return JSON.stringify([sid, ...rest]); };
    const groups = new Map<string, ListRead[]>();
    for (const l of screen.lists) if (l.group) { const g = JSON.stringify([l.group, scope(l.key)]); groups.set(g, [...(groups.get(g) ?? []), l]); }
    for (const [g, now] of groups) {
      const prior = this.groupSeen.get(g) ?? [];
      if (now.length > 1 || prior.length > 1) this.groupShared.add(g);
      if (this.groupShared.has(g)) {
        const still = !this.actedSinceRead && prior.length === now.length &&
          now.every((l, i) => Math.abs(l.ctop - prior[i]!.top) <= EID_TOL && Math.abs(l.cleft - prior[i]!.left) <= EID_TOL);
        now.forEach((l, i) => {
          const [sid, , ...rest] = JSON.parse(l.key) as string[];
          const key = still ? prior[i]!.key : JSON.stringify([sid, `${l.group}~${++this.groupFresh}`, ...rest]);
          l.key = key;
          l.role = (JSON.parse(key) as string[])[1]!;
        });
      }
      this.groupSeen.set(g, now.map((l) => ({ key: l.key, top: l.ctop, left: l.cleft })));
    }
  }

  private labelAt(screen: Screen, p: { x: number; y: number }): string {
    let best: Node | null = null;
    for (const n of screen.nodes) {
      if (!n.b || p.x < n.b[0] || p.x > n.b[2] || p.y < n.b[1] || p.y > n.b[3] || !n.sig) continue;
      if (!best || (n.b[2] - n.b[0]) * (n.b[3] - n.b[1]) <= (best.b![2] - best.b![0]) * (best.b![3] - best.b![1])) best = n;
    }
    return best ? (best.text || best.sig.split(" | ")[0]!).trim() : "";
  }

  private isPopup(screen: Screen, size: { width: number; height: number } | undefined): boolean {
    if (screen.ios) return screen.nodes.some((n) => IOS_POPUP.test(n.cls));
    const b = screen.nodes[0]?.b;
    return Boolean(b && size && size.width > 0 && size.height > 0 && (b[2] - b[0]) * (b[3] - b[1]) < 0.6 * size.width * size.height);
  }

  read(tree: string, opts: { pkg?: string; size?: { width: number; height: number }; scroll?: ScrollResolver; scope?: (list: ListIdentity) => string | undefined;
    placeholders?: ReadonlySet<string> } = {}): IdAnnotation {
    let screen = readScreen(tree, opts.pkg ?? "", this.memory, opts.size, opts.placeholders);
    const tap = this.tap;
    const last = this.last;
    const onBar = Boolean(tap && last?.nodes.some((n) => BAR_CLASS.test(n.cls) && n.b && tap.x >= n.b[0] && tap.x <= n.b[2] && tap.y >= n.b[1] && tap.y <= n.b[3]));
    const hit = tap && last && !onBar ? last.lists.flatMap((l) => (this.lastIds.get(l.key) ?? []).map((p) => ({ base: l.base, row: p.row })))
      .find(({ row: r }) => tap.x >= r.left && tap.x <= r.right && tap.y >= r.top && tap.y <= r.bottom) : undefined;
    const entry = hit?.row.sig ?? "";
    const scrolled = this.motion !== this.motionAtRead;
    this.motionAtRead = this.motion;
    const back = this.backed;
    const sameAs = (l: ListRead) => last?.lists.find((x) => x.rows.length === l.rows.length && x.rows.every((r, i) => r.sig === l.rows[i]!.sig));
    const rowsKey = (l: ListRead): string => l.rows.map((r) => r.sig).join("\n");
    const text = (h: string | undefined): string => (!h || h === "[]" ? "" : h);
    const parentShown = (l: ListRead): boolean => {
      const st = this.memory.contexts.get(l.base ?? "") ?? [];
      if (st.length < 2) return false;
      const heading = text((JSON.parse(st.at(-2)!) as [string, string])[1]);
      return this.ctxRows.get(`${l.base}\0${st.at(-2)}`) === rowsKey(l) && Boolean(heading) && text(l.heading) === heading && l.heading !== (JSON.parse(st.at(-1)!) as [string, string])[1];
    };
    const pageLeft = new Set(screen.lists.filter((l) => sameAs(l) && !parentShown(l)));
    const navOf = (s: Screen): string => JSON.stringify([backLabel(s.nodes), s.title]);
    const navMoved = Boolean(screen.ios && last && navOf(last) !== navOf(screen));
    const rowsMoved = (l: ListRead): boolean => {
      const was = last?.lists.find((x) => x.base === l.base);
      if (!screen.ios || !was || scrolled) return false;
      const key = (r: Row): string => { const tail = r.sig.split(" | ").at(-1)!; return tail.startsWith("#") ? tail : r.sig; };
      const a = was.rows.filter((r) => !r.partial).map(key), b = l.rows.filter((r) => !r.partial).map(key);
      if (a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n")) return false;
      const old = new Set(a);
      let k = 0;
      while (k < b.length && !old.has(b[k]!)) k++;
      const rest = b.filter((_, i) => i >= k);
      return !rest.every((x, i) => i >= a.length || a[i] === x);
    };
    const samePage = (l: ListRead): boolean => pageLeft.has(l);
    let changed = false;
    for (const l of screen.lists) {
      if (!l.base) continue;
      const stack = this.memory.contexts.get(l.base) ?? [];
      this.memory.contexts.set(l.base, stack);
      const cur = stack.at(-1);
      const curHeading = cur ? (JSON.parse(cur) as [string, string])[1] : "";
      const appeared = !last?.present.has(l.base);
      const wasShown = Boolean(last?.lists.some((x) => x.base === l.base));
      let next: string | null = null;
      if (entry && (appeared || hit?.base === l.base)) {
        if (appeared || !l.rows.some((r) => r.sig === entry) || navMoved || rowsMoved(l)) next = JSON.stringify([entry, l.heading, last?.lists.find((x) => x.base === hit?.base)?.role ?? ""]);
      } else if (back && cur) {
        if (!appeared && wasShown && stack.length > 1 && !samePage(l)) {
          stack.pop();
          changed = true;
        } else if (appeared && screen.ios && stack.length > 1) {
          const now = backLabel(screen.nodes), seen = (c: string) => this.ctxBack.get(`${l.base}\0${c}`);
          if (now && seen(cur) !== undefined && seen(cur) !== now && seen(stack.at(-2)!) === now) {
            stack.pop();
            changed = true;
          }
        }
      } else if (!cur) next = JSON.stringify(["", l.heading]);
      else if (appeared) {
        if (!(last && !last.present.size && !last.lists.length && curHeading === l.heading)) next = JSON.stringify(["", l.heading]);
      } else if ((last?.lists.find((x) => x.base === l.base)?.heading ?? curHeading) !== l.heading && !scrolled) {
        next = JSON.stringify(["", l.heading]);
      }
      if (next === null || next === cur) continue;
      const at = stack.indexOf(next);
      if (at >= 0) stack.length = at + 1;
      else {
        stack.push(next);
        if (stack.length > 64) stack.shift();
      }
      changed = true;
    }
    if (back && !screen.lists.some(samePage)) this.backed = false;
    if (changed) screen = readScreen(tree, opts.pkg ?? "", this.memory, opts.size, opts.placeholders);
    if (back) for (const l of screen.lists) { const x = l.base ? sameAs(l) : undefined; if (x && this.rowsSeen.get(l.key) !== l.rows.map((r) => r.sig).join("\n")) l.key = x.key; }
    this.reads++;
    if (!this.actedSinceRead && this.last && this.last.sid !== screen.sid) {
      const was = new Map(this.last.lists.map((l) => [listRole(l.key), l.key] as const));
      for (const l of screen.lists) l.key = was.get(listRole(l.key)) ?? l.key;
    }
    if (screen.ios) this.keepGroups(screen);
    const words = new Map<ListRead, ScrollWord | undefined>(screen.lists.map((l) => [l, opts.scroll?.(listIdentity(l))] as const));
    this.countRows(screen, words);
    const out: IdAnnotation = { suffix: new Map(), above: [], below: [`${ID_LINE_PREFIX}screen ${screen.sid}`] };
    const acted = this.actedSinceRead;
    this.actedSinceRead = false;
    let openedNow: { list: string; eid: string; row: Row } | null = null;
    const prevScreen = this.last;
    if (this.tap && prevScreen && prevScreen.sid !== screen.sid && !screen.lists.some((l) => l.rows.length) &&
      !this.isPopup(screen, opts.size) && !this.isPopup(prevScreen, opts.size)) {
      for (const l of prevScreen.lists) {
        for (const p of this.lastIds.get(l.key) ?? []) {
          const r = p.row;
          if (this.tap.x >= r.left && this.tap.x <= r.right && this.tap.y >= r.top && this.tap.y <= r.bottom) openedNow = { list: l.key, eid: p.eid, row: r };
        }
      }
    }
    const pending = this.pendingOpen;
    this.pendingOpen = null;
    let openFrom = { screen: prevScreen, ids: this.lastIds };
    if (!openedNow && pending && !acted && pending.from.sid !== screen.sid && !screen.lists.some((l) => l.rows.length) &&
      !this.isPopup(screen, opts.size)) {
      const texts = pending.o.row.sig.split(" | ");
      if (screen.nodes.some((n) => n.text && passive(screen, n) && texts.includes(norm(n.text)))) {
        openedNow = pending.o;
        openFrom = { screen: pending.from, ids: pending.ids };
      } else this.pendingOpen = pending;
    }
    const tapDone = Boolean(openedNow) || !prevScreen || prevScreen.sid !== screen.sid || ++this.tapReads > 1;

    const ids = new Map<string, Prev[]>();
    const shownNow: string[] = [];
    const seen = new Set<string>();
    for (const list of screen.lists) {
      const state: ListState = this.lists.get(list.key) ?? { last: [], known: new Map(), maxShown: new Map(), deleted: [], motionAt: this.motion };
      this.lists.set(list.key, state);
      const at = JSON.stringify([opts.pkg || screen.sid, list.role, screen.title]);
      const chosen = screen.choices.join(", ");
      if (!this.firstChoices.has(at)) this.firstChoices.set(at, chosen);
      const by = [screen.query && reflects(list.rows, screen.query) && `search "${cut(screen.query, VIEW_CHARS)}"`,
        chosen !== this.firstChoices.get(at) && (chosen ? `filter "${cut(chosen, VIEW_CHARS)}"` : "no filter chosen")];
      state.view = by.filter(Boolean).join(", ") || undefined;
      const sc = opts.scope?.(listIdentity(list));
      if (opts.scope) {
        if (sc === undefined || (state.scope !== undefined && state.scope !== sc)) { state.ends?.clear(); state.endWin = {}; state.endBefore = undefined; }
        state.scope = sc;
      }
      const got = this.carry(list, state);
      if (got === null) {
        if (state.ends?.size) { if (state.ends.has("down")) state.endBefore = true; state.ends.clear(); state.endWin = {}; }
        out.below.push(`${ID_LINE_PREFIX}list ${list.name} changed in a way the IDs cannot follow: IDs reassigned (earlier IDs in this list no longer apply).`);
        state.known.clear();
        state.maxShown.clear();
      }
      const carried = got ?? new Map<number, string>();
      if (got?.size) this.reattach(list, state, carried, seen);
      const prevRows = new Set(state.known.keys());
      const assigned: Prev[] = list.rows.map((r, i) => {
        const carriedId = carried.get(i);
        if (carriedId && !seen.has(carriedId)) { seen.add(carriedId); return { eid: carriedId, row: r }; }
        const twin = list.rows.some((o, j) => j !== i && compatible(o, r)) || [...prevRows].some((e) => compatible(state.known.get(e)!, r));
        const eid = `e${this.next++}`;
        if (twin || carriedId) this.twinIds.add(eid);
        seen.add(eid);
        return { eid, row: r };
      });
      for (const a of assigned) {
        const had = state.known.get(a.eid);
        if (!had || !a.row.partial) state.known.set(a.eid, { sig: a.row.sig });
        this.sigs.set(a.eid, state.known.get(a.eid)!.sig);
        shownNow.push(a.eid);
      }
      const live = this.liveChain(list);
      if (live) {
        if (state.chainAt?.id !== live.id) state.chainAt = { id: live.id, pos: new Map() };
        assigned.forEach((a, i) => { const at = chainIndex(live, list, i); if (at !== undefined) state.chainAt!.pos.set(a.eid, at); });
      }
      const prevOrder = got === null ? [] : state.order ?? [];
      const merged = mergeOrder(prevOrder, assigned.map((a) => a.eid));
      const endLast = state.ends?.has("down") ? state.endWin?.down?.split(",").pop() : undefined;
      const lastAt = endLast ? assigned.findIndex((a) => a.eid === endLast) : -1;
      if (got !== null && lastAt >= 0 && assigned.slice(lastAt + 1).some((a) => !prevOrder.includes(a.eid))) clearEnd(state, "down");
      state.order = merged.order;
      state.inside = new Set([...(got === null ? [] : state.inside ?? []), ...merged.inside]);
      state.name = list.name;
      state.readAt = this.reads;
      state.span = Math.max(state.span ?? 0, list.rows.length);
      const counts = new Map<string, number>();
      for (const r of list.rows) counts.set(r.sig, (counts.get(r.sig) ?? 0) + 1);
      for (const [sig, n] of counts) state.maxShown.set(sig, Math.max(state.maxShown.get(sig) ?? 0, n));
      state.last = assigned;
      state.motionAt = this.motion;
      ids.set(list.key, assigned);
    }
    for (const e of shownNow) {
      const set = this.everTogether.get(e) ?? new Set<string>();
      for (const o of shownNow) if (o !== e) set.add(o);
      this.everTogether.set(e, set);
    }
    const proven = shownNow.filter((e) => !this.shifted.has(e));
    for (const e of proven) {
      const set = this.covis.get(e) ?? new Set<string>();
      for (const o of proven) if (o !== e) set.add(o);
      this.covis.set(e, set);
    }

    if (openedNow) {
      const o = openedNow;
      const pick = (keep: (n: Node) => boolean) => screen.nodes.filter((n) => n.text && !n.cls.includes("Image") && keep(n))
        .map((n) => norm(n.text)).filter((v) => !o.row.sig.includes(v));
      const size = (vs: string[]) => vs.join("").length;
      let values = pick((n) => (screen.ios ? n.cls === "StaticText" : Boolean(n.rid) && n.index === null));
      const shown = pick((n) => passive(screen, n));
      if (size(values) < MIN_FINGERPRINT_CHARS) values = shown;
      const chrome = (i: number) => {
        for (let k = i; k >= 0; k = screen.nodes[k]!.parent) {
          const a = screen.nodes[k]!;
          if (CONTROL_CLASS.test(a.cls) || (k !== i && (screen.ios ? IOS_TAP.test(a.cls) : a.index !== null && !SCROLLER.test(a.cls)))) return true;
        }
        return false;
      };
      const loading = screen.nodes.some((n) => PROGRESS_CLASS.test(n.cls) || (n.text && PLACEHOLDER.test(norm(n.text))));
      const pageTitle = titleOf(screen.nodes);
      const fpFor = (sig: string) => {
        if (loading) return "";
        const vs = screen.nodes.filter((n, i) => n.text && !n.cls.includes("Image") && passive(screen, n) && !chrome(i)).map((n) => norm(n.text))
          .filter((v) => !PLACEHOLDER.test(v));
        const row = sig.split(" | ").filter(Boolean);
        const stems = row.map((p) => p.replace(/\s*(?:…|\.\.\.)$/, "")).filter((stem, k) => stem !== row[k] && stem !== "").sort((a, b) => b.length - a.length);
        const expanded = new Set<string>();
        for (const stem of stems) {
          const v = [pageTitle, ...vs].find((x) => x.startsWith(stem) && !row.includes(x) && !expanded.has(x));
          if (v) expanded.add(v);
        }
        const detail = vs.filter((v) => !row.includes(v) && v !== pageTitle && !expanded.has(v));
        return size(detail) >= MIN_FINGERPRINT_CHARS ? createHash("sha1").update(vs.join("\n")).digest("hex").slice(0, 10) : "";
      };
      const fp = fpFor(o.row.sig);
      const note = cut(values.filter((v) => v.length > 1).map((v) => cut(v, OPENED_VALUE_CHARS, "").trim()).join(", "), OPENED_NOTE_CHARS, "")
        .replace(/[,\s]+$/, "");
      const had = this.opened.get(o.eid);
      if (had?.fp && fp && had.fp !== fpFor(had.sig)) {
        this.opened.delete(o.eid);
        this.covis.delete(o.eid);
        for (const set of this.covis.values()) set.delete(o.eid);
        this.lists.get(o.list)!.reassign = true;
        this.lastOpen = null;
        out.above.push(`${ID_LINE_PREFIX}opened ${o.eid} from list ${listName(o.list, openFrom.screen!)}, but it showed other details when opened before: IDs reassigned (earlier IDs in this list no longer apply).`);
      } else {
        const shownBefore = new Set([...openFrom.ids.values()].flat().map((p) => p.eid));
        const tapped = o.eid;
        const title = titleOf(screen.nodes);
        const match = (e: string, x: Opened) => e !== tapped && !this.unconfirmed.has(e) &&
          sameItem(x, { list: o.list, sig: o.row.sig, full: !o.row.partial, fp: fpFor(x.sig), title }) &&
          !this.everTogether.get(tapped)?.has(e) && !shownBefore.has(e) && !this.apart(o.list, e, tapped) &&
          (x.full || !o.row.partial || this.between(o.list, e, tapped) < 0);
        const untitled = (e: string) => {
          const x = this.opened.get(e)!;
          return !x.full && !x.sig.split(" | ").some((v) => v !== "" && title.startsWith(v)) ? 1 : 0;
        };
        const earlier = fp && !had ? [...this.opened].filter(([e, x]) => !this.retired.has(e) && match(e, x)).map(([e]) => e)
          .sort((a, b) => untitled(a) - untitled(b) || Number(a.slice(1)) - Number(b.slice(1))) : [];
        if (earlier.length) {
          const was = o.eid;
          const to = earlier[0]!;
          o.eid = to;
          const copies = [...this.opened].filter(([e, x]) => e !== to && match(e, x) && this.covis.get(to)?.has(e)).map(([e]) => e);
          this.relabel(o.list, was, to);
          this.reopenGroup.set(to, [to, ...copies]);
          out.above.push(`${ID_LINE_PREFIX}opened ${to}${this.reopenLabel(to)} from list ${listName(o.list, openFrom.screen!)}.`);
        }
        const prior = this.opened.get(o.eid);
        const rank = (full: boolean, sig: string) => (full ? 1e6 : 0) + sig.length;
        const keep = prior && ((prior.full && o.row.partial) || (compatible(prior, o.row) && rank(prior.full, prior.sig) > rank(!o.row.partial, o.row.sig)));
        const sig = keep ? prior.sig : o.row.sig, full = keep ? prior.full : !o.row.partial;
        if (fp && note) this.opened.set(o.eid, { fp: keep ? fpFor(prior.sig) : fp, note, list: o.list, sig, full });
        else this.opened.delete(o.eid);
        if (!fp) this.pendingOpen = { o: { ...o, eid: o.eid }, from: openFrom.screen!, ids: openFrom.ids };
        if (fp) this.unconfirmed.delete(o.eid);
        else this.unconfirmed.add(o.eid);
        this.lastOpen = { list: o.list, eid: o.eid };
        if (!earlier.length) out.above.push(`${ID_LINE_PREFIX}opened ${o.eid} from list ${listName(o.list, openFrom.screen!)}${this.relation(o.eid)}.`);
      }
    }

    for (const l of screen.lists) {
      const st = this.lists.get(l.key), w = words.get(l);
      if (st && canScroll(w, "up") === false) setEnd(st, "up", windowOf(ids.get(l.key)));
      if (!st?.ends) continue;
      const here = windowOf(ids.get(l.key));
      for (const [dir, can] of [["down", w?.forward], ["up", w?.backward]] as const) {
        if (can === true && st.ends.has(dir) && (st.endWin?.[dir] === undefined || st.endWin[dir] === here)) clearEnd(st, dir);
      }
    }
    for (const list of screen.lists) {
      const state = this.lists.get(list.key)!;
      for (const { eid, row } of ids.get(list.key)!) out.suffix.set(row.line, this.suffix(eid, row));
      out.below.push(this.countLine(list, state, words.get(list)));
      const tree = this.listTree(list.key);
      if (tree.children.some((i) => i.children.length || i.unread)) out.below.push(...renderListTree(tree, new Set(ids.get(list.key)!.map((p) => p.eid))));
    }
    const unchanged = screen.lists.every((l) => {
      const was = this.lastIds.get(l.key), now = ids.get(l.key)!;
      return was?.length === now.length && was.every((p, i) => p.eid === now[i]!.eid && Math.abs(p.row.top - now[i]!.row.top) <= EID_TOL);
    });
    if (tapDone || !unchanged) this.tap = null;
    this.last = screen;
    this.lastIds = ids;
    for (const l of screen.lists) {
      this.rowsSeen.set(l.key, l.rows.map((r) => r.sig).join("\n"));
      if (l.base) this.ctxRows.set(`${l.base}\0${this.memory.contexts.get(l.base)?.at(-1)}`, l.rows.map((r) => r.sig).join("\n"));
      if (l.base && screen.ios) this.ctxBack.set(`${l.base}\0${this.memory.contexts.get(l.base)?.at(-1)}`, backLabel(screen.nodes));
    }
    return out;
  }

  private carry(list: ListRead, state: ListState): Map<number, string> | null {
    const prev = state.last;
    const got = this.carryRows(list, state);
    if (got?.size && list.grid) {
      const at = new Map(prev.map((p, i) => [p.eid, i]));
      const shifts = new Set([...got].map(([i, e]) => (at.get(e) ?? NaN) - i));
      if (shifts.size > 1 || shifts.has(NaN)) return null;
      const cur = list.rows;
      const same = prev.length === cur.length && prev.every((p, i) => elementKey(p.row) === elementKey(cur[i]!) && Math.abs(p.row.top - cur[i]!.top) <= EID_TOL);
      if (!same) {
        const tally = (keys: string[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
        const was = tally(prev.map((p) => elementKey(p.row))), now = tally(cur.map(elementKey));
        for (const k of new Set([...got.keys()].map((i) => elementKey(cur[i]!)))) if ((was.get(k) ?? 0) > 1 || (now.get(k) ?? 0) > 1) return null;
      }
    }
    return got;
  }

  private carryRows(list: ListRead, state: ListState): Map<number, string> | null {
    const prev = state.last;
    const cur = list.rows;
    const got = new Map<number, string>();
    if (state.reassign) { state.reassign = false; state.tappedOutside = false; return null; }
    if (!prev.length) return got;
    const del = this.pendingDelete?.list === list.key ? this.pendingDelete : null;
    if (this.lastOpen?.list === list.key) this.lastOpen = null;
    if (del) this.pendingDelete = null;
    const unchanged = prev.length === cur.length &&
      prev.every((p, i) => elementKey(p.row) === elementKey(cur[i]!) && Math.abs(p.row.top - cur[i]!.top) <= EID_TOL);
    if (del && prev.some((p) => p.eid === del.eid)) {
      const rest = prev.filter((p) => p.eid !== del.eid);
      const n = Math.min(cur.length, rest.length);
      const gap = n > 0 && Math.abs(cur[0]!.top - prev[0]!.row.top) <= EID_TOL &&
        rest.slice(0, n).every((p, i) => compatible(p.row, cur[i]!));
      if (!gap || unchanged) { this.retired.add(del.eid); return null; }
      state.known.delete(del.eid);
      state.deleted.push(del.eid);
      this.retired.add(del.eid);
      for (let i = 0; i < n; i++) got.set(i, rest[i]!.eid);
      return this.markShifted(got);
    }
    if (unchanged) {
      const sigs = cur.filter((r) => !r.partial).map(elementKey);
      if (state.motionAt !== this.motion && !sigs.some((k) => sigs.indexOf(k) === sigs.lastIndexOf(k))) return null;
      prev.forEach((p, i) => got.set(i, p.eid));
      return got;
    }
    if (state.tappedOutside) { state.tappedOutside = false; return null; }
    const count = (rows: RowFacts[]) => rows.reduce((m, r) => m.set(elementKey(r), (m.get(elementKey(r)) ?? 0) + 1), new Map<string, number>());
    const pc = count(prev.filter((p) => !p.row.partial).map((p) => p.row));
    const cc = count(cur.filter((r) => !r.partial));
    const anchors: { p: Row; c: Row }[] = [];
    for (const p of prev) {
      if (p.row.partial || pc.get(elementKey(p.row)) !== 1) continue;
      const c = cur.find((r) => !r.partial && elementKey(r) === elementKey(p.row));
      if (c && cc.get(elementKey(c)) === 1) anchors.push({ p: p.row, c });
    }
    if (!anchors.length) return state.motionAt === this.motion ? null : got;
    const used = new Set<string>();
    const nearestShift = (y: number, of: "p" | "c") => {
      const a = anchors.reduce((best, x) => (Math.abs(x[of].top - y) < Math.abs(best[of].top - y) ? x : best));
      return a.c.bottom - a.p.bottom;
    };
    cur.forEach((c, i) => {
      const d = nearestShift(c.top, "c");
      const p = prev.find((q) => !used.has(q.eid) && compatible(q.row, c) &&
        (Math.abs(q.row.bottom + d - c.bottom) <= EID_TOL || Math.abs(q.row.top + d - c.top) <= EID_TOL));
      if (p) { used.add(p.eid); got.set(i, p.eid); }
    });
    for (const p of prev) {
      if (used.has(p.eid)) continue;
      const d = nearestShift(p.row.top, "p");
      if (p.row.top + d > list.ctop + EID_TOL && p.row.bottom + d < list.cbottom - EID_TOL) return null;
    }
    return this.markShifted(got);
  }

  private reattach(list: ListRead, state: ListState, got: Map<number, string>, seen: Set<string>): void {
    const order = state.order ?? [];
    const used = new Set([...got.values(), ...seen]);
    const live = this.liveChain(list);
    const placed = live && state.chainAt?.id === live.id ? state.chainAt.pos : undefined;
    const idx = [...got.keys()].sort((a, b) => a - b);
    const added = new Map<number, string>();
    for (const [from, step] of [[idx[0]!, -1], [idx[idx.length - 1]!, 1]] as const) {
      let eid = got.get(from)!;
      for (let i = from + step; i >= 0 && i < list.rows.length && !got.has(i); i += step) {
        const cand = order[order.indexOf(eid) + step];
        const facts = cand === undefined ? undefined : state.known.get(cand);
        if (cand === undefined || !facts || used.has(cand) || state.deleted.includes(cand) || this.retired.has(cand) ||
          state.inside?.has(cand) || !this.everTogether.get(cand)?.has(eid) || !compatible(facts, list.rows[i]!)) break;
        const at = placed?.get(cand);
        const confirmed = live !== undefined && at !== undefined && at === chainIndex(live, list, i);
        if (live && at !== undefined && !confirmed) break;
        const copies = order.filter((e) => { const k = state.known.get(e); return k !== undefined && compatible(k, list.rows[i]!); }).length;
        if (copies > 1 && !confirmed) break;
        added.set(i, cand);
        used.add(cand);
        eid = cand;
      }
    }
    for (const [i, e] of this.markShifted(added)) got.set(i, e);
  }

  private liveChain(list: ListRead): (RowChain & { id: number }) | undefined {
    const c = this.counts.get(listRole(list.key));
    return c?.key === list.key && c.chain && c.chain.read === this.reads ? c.chain : undefined;
  }

  private names(es: string[], sep = "/"): string {
    return es.slice(0, RELATION_IDS).join(sep) + (es.length > RELATION_IDS ? ` +${es.length - RELATION_IDS} more` : "");
  }

  private reopenLabel(eid: string): string {
    if (!this.reopened.has(eid)) return "";
    const group = this.reopenGroup.get(eid) ?? [eid];
    const live = group.filter((e) => !this.retired.has(e));
    const gone = group.filter((e) => e !== eid && this.retired.has(e));
    const was = [...(this.seenAs.get(eid) ?? [])].reverse();
    const seen = was.length ? `; seen before as ${this.names(was, ", ")}` : "";
    if (live.length > 1) return ` (one of the copies ${this.names(live, ", ")} already listed; not a further copy${seen})`;
    if (gone.length) return ` (remaining copy; ${gone.length === 1 ? "twin" : "copies"} ${this.names(gone, ", ")} deleted${seen})`;
    return was.length ? ` (same row you saw as ${this.names(was, ", ")}; not another copy)` : " (same row as before; not another copy)";
  }

  private relabel(list: string, from: string, to: string): void {
    const state = this.lists.get(list)!;
    for (const p of state.last) {
      if (p.eid !== to) continue;
      p.eid = `e${this.next++}`;
      this.twinIds.add(p.eid);
      state.known.set(p.eid, { sig: p.row.sig });
    }
    for (const p of state.last) if (p.eid === from) p.eid = to;
    const facts = state.known.get(from);
    state.known.delete(from);
    if (facts) state.known.set(to, facts);
    const order = state.order ?? [];
    const ti = order.indexOf(to);
    if (ti >= 0) order.splice(ti, 1, ...state.last.filter((p) => p.eid !== to && !order.includes(p.eid)).map((p) => p.eid));
    const fi = order.indexOf(from);
    if (fi >= 0) order[fi] = to;
    else if (!order.includes(to)) order.push(to);
    state.order = order;
    if (state.inside?.has(from)) state.inside.add(to);
    if (facts) this.sigs.set(to, facts.sig);
    if (this.twinIds.has(from)) this.twinIds.add(to);
    const seen = this.everTogether.get(from) ?? new Set<string>();
    const all = this.everTogether.get(to) ?? new Set<string>();
    for (const x of seen) { all.add(x); this.everTogether.get(x)?.add(to); }
    all.delete(to);
    this.everTogether.set(to, all);
    const mine = this.covis.get(from) ?? new Set<string>();
    const theirs = this.covis.get(to) ?? new Set<string>();
    for (const x of mine) {
      theirs.add(x);
      this.covis.get(x)?.delete(from);
      this.covis.get(x)?.add(to);
    }
    theirs.delete(to);
    this.covis.set(to, theirs);
    this.covis.delete(from);
    this.shifted.delete(to);
    this.shifted.delete(from);
    this.reopened.add(to);
    if (from !== to) this.seenAs.set(to, [...(this.seenAs.get(to) ?? []), ...(this.seenAs.get(from) ?? []), from]);
    this.seenAs.delete(from);
  }

  private markShifted(got: Map<number, string>): Map<number, string> {
    for (const e of got.values()) {
      this.shifted.add(e);
      const o = this.opened.get(e);
      if (o) o.detached = true;
      this.covis.delete(e);
      for (const set of this.covis.values()) set.delete(e);
    }
    return got;
  }

  private relation(eid: string): string {
    const me = this.opened.get(eid);
    if (!me?.fp) return "";
    const same = [...this.opened].filter(([e, o]) => e !== eid && !this.retired.has(e) && o.fp === me.fp && sameRow(o, me) &&
      listContainer(o.list) === listContainer(me.list))
      .map(([e]) => e);
    const known = (e: string) => !this.shifted.has(eid) && !this.shifted.has(e);
    const together = same.filter((e) => known(e) && this.covis.get(eid)?.has(e));
    let budget = RELATION_IDS;
    const ids = (es: string[]) => {
      const named = es.slice(es.length - Math.min(es.length, budget));
      budget -= named.length;
      const more = es.length - named.length;
      return named.length ? named.join(",") + (more ? ` +${more} more` : "") : `${more} earlier IDs`;
    };
    return together.length ? `; duplicate of ${ids(together)} (both on screen together)` : "";
  }

  private suffix(eid: string, row: Row): string {
    const o = this.opened.get(eid);
    return ` · ${eid}${this.reopenLabel(eid)}${this.twinIds.has(eid) ? " twin?" : ""}${row.partial ? " partial" : ""}` +
      (o && !o.detached ? ` · opened: ${o.note}${this.relation(eid)}` : "");
  }

  private countRows(screen: Screen, words: Map<ListRead, ScrollWord | undefined>): void {
    for (const l of screen.lists) {
      const at = { top: canScroll(words.get(l), "up") === false, end: canScroll(words.get(l), "down") === false };
      const role = listRole(l.key), was = this.counts.get(role);
      const c: NonNullable<typeof was> = was && was.key === l.key ? was : { key: l.key };
      c.key = l.key;
      c.title = screen.title;
      if (c.chain) {
        const next = this.acts !== c.chain.acts ? "an action other than the page scroll since the list was read"
          : chainRead(c.chain, pageList(l), 0, at);
        if (typeof next === "string") { c.broken = { why: next, seen: c.chain.rows.length }; delete c.chain; }
        else c.chain = { ...next, id: c.chain.id, acts: this.acts, read: this.reads };
      }
      if (!c.chain && at.top) {
        const next = chainRead({ off: 0, rows: [] }, pageList(l), 0, at);
        if (typeof next !== "string") { c.chain = { ...next, id: ++this.chains, acts: this.acts, read: this.reads }; delete c.broken; }
        else c.broken = { why: next, seen: 0 };
      }
      this.counts.set(role, c);
    }
  }

  private countNote(list: ListRead, state: ListState, word: ScrollWord | undefined): { note: string; counted?: CountRow[] } {
    const c = this.counts.get(listRole(list.key));
    if (!c || c.key !== list.key) return { note: "" };
    const atEnd = Boolean(state.ends?.has("down")) && canScroll(word, "down") === false;
    if (c.chain && c.chain.read === this.reads && atEnd) c.exact = { n: c.chain.rows.length, id: c.chain.id };
    const live = c.chain && c.exact?.id === c.chain.id;
    if (this.liveExact(list.key, state)) {
      return { note: `; ${c.exact!.n} rows, counted from the top to the end in this sweep${this.appCountNote(c.exact!.n, c.chain!.read, word)}`, counted: c.chain!.rows };
    }
    if (c.exact && !live) return { note: `; ${c.exact.n} rows, counted from the top to the end in this sweep before your later actions (not counted again since)` };
    if (c.chain) return { note: `; ${c.chain.rows.length} rows seen from the top so far (page down to the end for an exact count)` };
    return { note: c.broken ? `; ${c.broken.seen} rows seen from the top, not an exact count: ${c.broken.why}` : "" };
  }

  private appCountNote(counted: number, chainRead: number, word: ScrollWord | undefined): string {
    if (chainRead !== this.reads || word?.itemCount === undefined || word.itemCount === counted) return "";
    return ` (act on this count); the app's own item count reads ${word.itemCount} (an app's count may include headers or other entries that are not rows)`;
  }

  private liveExact(key: string, state: ListState): CountRow[] | undefined {
    const c = this.counts.get(listRole(key));
    if (!c || c.key !== key || !c.chain || c.exact?.id !== c.chain.id) return undefined;
    if (c.chain.acts !== this.acts || c.chain.read !== this.reads) return undefined;
    return c.chain.rows.length === c.exact.n && state.ends?.has("down") ? c.chain.rows : undefined;
  }

  private countLine(list: ListRead, state: ListState, word: ScrollWord | undefined): string {
    const opened = [...state.known.keys()].filter((e) => this.opened.has(e) && !this.opened.get(e)!.detached).length;
    const count = this.countNote(list, state, word), counted = count.counted;
    let line = `${ID_LINE_PREFIX}list ${list.name}: ${list.rows.length} rows shown, ${opened} opened${viewLabel(state.view)}${count.note}`;
    const counts = new Map<string, number>();
    for (const r of list.rows) counts.set(r.sig, (counts.get(r.sig) ?? 0) + 1);
    for (const [sig, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      if (n < 2 || state.view) break;
      const parts = sig.split(" | ");
      const title = cut(parts.length > 1 && /photo|image/.test(parts[0]!) ? parts[1]! : parts[0]!, TITLE_CHARS, "");
      line += counted ? `; "${title}" x${counted.filter((r) => r.sig === sig).length} (same text; rows counted from the top to the end in this sweep)`
        : `; "${title}" x${state.maxShown.get(sig) ?? n}+ (same text; total unknown until each is opened)`;
    }
    const gone = state.deleted.filter((e) => this.opened.has(e)).slice(-3);
    if (gone.length) line += `; deleted: ${gone.map((e) => `${e} (${cut(this.opened.get(e)!.note, 30, "")})`).join(", ")}`;
    return line;
  }

  private listTree(key: string): ListNode {
    const state = this.lists.get(key)!;
    const mine = [...this.opened].filter(([, o]) => o.list === key);
    const deleted = new Set(state.deleted);
    for (const [e] of mine) if (this.retired.has(e)) deleted.add(e);
    const item = (id: string, sig: string, st: ItemNode["state"]): ItemNode => {
      const o = this.opened.get(id);
      const shown = st === "shown" && o && !o.detached;
      return { kind: "item", id, title: rowTitle(sig), state: st, ...(this.unconfirmed.has(id) && !o ? { unread: true } : {}),
        children: o ? [{ kind: "detail", note: o.note, relation: shown ? this.relation(id) : "", carried: Boolean(o.detached) }] : [] };
    };
    const order = state.order ?? [];
    const children: ItemNode[] = [];
    for (const id of order) {
      const sig = state.known.get(id)?.sig ?? this.sigs.get(id) ?? this.opened.get(id)?.sig;
      if (sig !== undefined) children.push(item(id, sig, deleted.has(id) ? "deleted" : state.known.has(id) ? "shown" : "no_row"));
    }
    for (const [id, o] of mine) if (!order.includes(id)) children.push(item(id, o.sig, deleted.has(id) ? "deleted" : "no_row"));
    const exact = this.liveExact(key, state);
    const bySig = new Map<string, number>(), sigsOf = new Map<string, Set<string>>();
    for (const r of exact ?? []) {
      bySig.set(r.sig, (bySig.get(r.sig) ?? 0) + 1);
      sigsOf.set(rowTitle(r.sig), (sigsOf.get(rowTitle(r.sig)) ?? new Set()).add(r.sig));
    }
    const byTitle = new Map<string, number>();
    for (const [title, sigs] of sigsOf) if (sigs.size === 1) byTitle.set(title, bySig.get([...sigs][0]!)!);
    return { kind: "list", key, name: state.name ?? "list", end: Boolean(state.ends?.has("down")), ...(exact ? { counted: { n: exact.length, byTitle } } : {}), ...(state.endBefore && !state.ends?.has("down") ? { endEarlier: true } : {}), children, ...(state.view ? { view: state.view } : {}) };
  }

  private apart(key: string, a: string, b: string): boolean {
    return this.between(key, a, b) >= (this.lists.get(key)?.span ?? Infinity);
  }

  private between(key: string, a: string, b: string): number {
    const state = this.lists.get(key);
    const order = state?.order ?? [];
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia < 0 || ib < 0) return -1;
    const lo = Math.min(ia, ib), hi = Math.max(ia, ib);
    for (let k = lo; k <= hi; k++) if (state!.inside?.has(order[k]!)) return -1;
    for (let k = lo; k < hi; k++) if (!this.everTogether.get(order[k]!)?.has(order[k + 1]!)) return -1;
    return hi - lo - 1;
  }

  screenTree(): ScreenNode | null {
    return this.last && { kind: "screen", id: this.last.sid, children: this.last.lists.map((l) => this.listTree(l.key)) };
  }

  readCount(): number {
    return this.reads;
  }

  lastLayout(): string | null {
    return this.last ? this.last.layout : null;
  }

  touchedLists(since = 0): ListNode[] {
    return [...this.lists].filter(([, st]) => (st.readAt ?? 0) > since).map(([k]) => this.listTree(k))
      .filter((t) => t.children.some((i) => i.children.length || i.state === "deleted"));
  }
}

function chainIndex(chain: RowChain, list: ListRead, i: number): number | undefined {
  const r = list.rows[i]!;
  if (r.top <= list.ctop + PAGE_TOL) return undefined;
  const at = chain.rows.findIndex((x) => Math.abs(x.top - (r.top + chain.off)) <= 2 * PAGE_TOL);
  return at < 0 ? undefined : at;
}

function mergeOrder(order: string[], seq: string[]): { order: string[]; inside: string[] } {
  const out = [...order];
  const first = order[0], last = order[order.length - 1];
  const inside = seq.filter((e, i) => {
    if (order.includes(e)) return false;
    const prev = seq.slice(0, i).reverse().find((x) => order.includes(x));
    const next = seq.slice(i + 1).find((x) => order.includes(x));
    return prev ? prev !== last : next !== undefined && next !== first;
  });
  seq.forEach((e, i) => {
    if (out.includes(e)) return;
    const prev = seq.slice(0, i).reverse().find((x) => out.includes(x));
    if (prev) { out.splice(out.indexOf(prev) + 1, 0, e); return; }
    const next = seq.slice(i + 1).find((x) => out.includes(x));
    out.splice(next ? out.indexOf(next) : out.length, 0, e);
  });
  return { order: out, inside };
}

const endsOf = (st: ListState): Set<ListEnd> => (st.ends ??= new Set());
const windowOf = (ids: ReadonlyArray<{ eid: string }> | undefined): string => (ids ?? []).map((p) => p.eid).join(",");
const setEnd = (st: ListState, dir: ListEnd, win: string): void => { endsOf(st).add(dir); (st.endWin ??= {})[dir] = win; if (dir === "down") st.endBefore = undefined; };
const clearEnd = (st: ListState, dir: ListEnd): void => { st.ends?.delete(dir); if (st.endWin) delete st.endWin[dir]; };
const listIdentity = (l: ListRead) => ({ cls: l.cls, rid: l.rid, left: l.cleft, top: l.ctop, right: l.cright, bottom: l.cbottom });
const pageList = (l: ListRead): PageList => ({ ctop: l.ctop, cbottom: l.cbottom, cleft: l.cleft, cright: l.cright,
  rows: l.rows.map((r) => ({ sig: r.sig, top: r.top, bottom: r.bottom, partial: r.partial })) });

const VIEW_CHARS = 40;

const listName = (key: string, screen: Screen): string => screen.lists.find((l) => l.key === key)?.name ?? "list";

export function cut(text: string, max: number, mark = "…"): string {
  return text.length > max ? `${text.slice(0, max)}${mark}` : text;
}

export const RESTART_NOTE = `${ID_LINE_PREFIX}element IDs reassigned: the agent process restarted, so IDs shown before this read no longer apply.`;

export function renderWithIds(tree: string, ann: IdAnnotation | undefined): string {
  if (!ann) return tree;
  const lines = tree.split("\n").map((l, i) => (ann.suffix.has(i) ? l + ann.suffix.get(i)! : l));
  return [...ann.above, ...lines, ...ann.below].join("\n");
}
const IOS_BOTTOM_BAR_NOTE = / \(under the bottom search bar(?:; to clear it: swipe from \(-?[\d.]+, -?[\d.]+\) to \(-?[\d.]+, -?[\d.]+\))?\)$/;

const SUFFIX = / · e\d+(?: \((?:same row |remaining copy|one of the copies)[^)]*\))?(?: twin\?)?(?: partial)?(?: · opened: .*)?$/;
export function stripElementIds(text: string): string {
  return text.split("\n").filter((l) => !l.startsWith(ID_LINE_PREFIX)).map((l) => l.replace(IOS_BOTTOM_BAR_NOTE, "").replace(SUFFIX, "")).join("\n");
}

export function highestElementId(texts: Iterable<string>): number {
  let max = 0;
  for (const t of texts) for (const m of t.matchAll(/ · e(\d+)\b|\bopened e(\d+) from list/g)) max = Math.max(max, Number(m[1] ?? m[2]));
  return max;
}
