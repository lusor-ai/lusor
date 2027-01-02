import { createHash } from "node:crypto";

export const CHROME_FINGERPRINT_VERSION = "chrome:v1";
export const EMPTY_CHROME_LAYOUT = `${CHROME_FINGERPRINT_VERSION}|empty`;

const APP_MAP_KEY_CHARS = 32;
const TITLE_MAX_CHARS = 80;
const TITLE_CUT_CHARS = 79;
const TOKEN_MAX_CHARS = 32;
const BTN_PREFIX = "btn:";
const BTN_TOKEN_MAX_CHARS = TOKEN_MAX_CHARS - BTN_PREFIX.length;
const LAYOUT_MAX_CHARS = 240;
const HEADER_MAX_TOKENS = 6;
const FOOTER_MAX_TOKENS = 8;
const ACTION_MAX_TOKENS = 8;
const CONTAINMENT_TOLERANCE_PX = 2;

export interface FingerprintElement {
  cls: string;
  id?: string | null;
  text?: string | null;
  desc?: string | null;
  frame: readonly [number, number, number, number];
  interactive?: boolean;
  scrollable?: boolean;
  password?: boolean;
}

export interface FingerprintInput {
  app: string;
  size?: { width: number; height: number } | null;
  elements: readonly FingerprintElement[];
}

export interface StableChromeFingerprint {
  title: string;
  layout: string;
  key: string;
}

interface GeomElement {
  el: FingerprintElement;
  cls: string;
  rawTail: string;
  cleanTail: string;
  x: number;
  y: number;
  w: number;
  h: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  area: number;
  label: string;
}

const SCROLL_CLS_RE =
  /RecyclerView|ListView|GridView|ScrollView|NestedScrollView|ViewPager|WebView|Table|CollectionView/i;
const NAV_TAB_BAR_CLS_RE = /TabBar|TabLayout|BottomNavigation|NavigationBarView/i;
const NAV_TAB_BAR_RID_RE = /bottom_nav|tab_bar|tab_layout|nav_bar|navigation_bar/i;
const STATUS_BAR_RIDS = new Set([
  "statusbarbackground",
  "navigationbarbackground",
  "status_bar",
  "nav_bar_background",
]);
const KEYBOARD_CLS_RE = /^(?:XCUIElementType)?Key$/i;
const KEYBOARD_RID_RE = /^key_|keyboard|ime_/i;
const TRANSIENT_RID_RE =
  /insertion_handle|snackbar|toast|progress|tooltip|badge|unread|notification_dot|^popoverdismissregion$/i;
const TRANSIENT_CLS_RE = /ProgressBar|ProgressIndicator|ActivityIndicator/i;

const HEADER_BAR_CLS_RE = /Toolbar|NavigationBar/i;
const HEADER_BAR_RID_RE = /(?:^|_)(?:toolbar|action_?bar|app_?bar)$/i;
const BOTTOM_NAV_EXCL_RE = /NavigationBarView|BottomNavigation/i;
const EXPLICIT_HEADER_CLS_RE = /Toolbar|NavigationBar|Heading/i;
const EXPLICIT_TITLE_RID_RE =
  /(?:^|_)(?:title|toolbar_title|header_title|action_bar_title|page_title|screen_title|heading)(?:$|_)/i;
const STATIC_TEXT_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:TextView|AppCompatTextView|MaterialTextView|StaticText|Heading|text)$/i;

const HEADER_CONTROL_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:EditText|TextField|SearchField|SearchView|SearchAutoComplete|AutoCompleteTextView|SecureTextField|Button|ImageButton|MaterialButton|AppCompatButton|Tab|TabView|SegmentedControl|BackButton|button|icon|back|input)$/i;
const TAB_OR_BTN_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:Button|ImageButton|MaterialButton|AppCompatButton|Tab|TabView|ActionBar\$Tab|SegmentedControl|button|icon)$/i;
const TAB_OR_TEXT_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:Button|ImageButton|MaterialButton|AppCompatButton|Tab|TabView|ActionBar\$Tab|SegmentedControl|TextView|AppCompatTextView|MaterialTextView|StaticText|button|icon|text)$/i;
const BUTTON_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:Button|ImageButton|MaterialButton|AppCompatButton|button)$/i;

const PASSWORD_CLS_RE = /SecureTextField/i;
const SEARCH_CLS_RE = /SearchView|SearchField|SearchAutoComplete/i;
const INPUT_CLS_RE = /EditText|TextField|AutoCompleteTextView|^input$/i;
const SWITCH_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:Switch|SwitchCompat|MaterialSwitch|ToggleButton|switch)$/i;
const CHECKBOX_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:CheckBox|AppCompatCheckBox|MaterialCheckBox|checkbox)$/i;
const RADIO_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:RadioButton|AppCompatRadioButton|MaterialRadioButton|radio)$/i;
const SLIDER_CLS_RE = /(?:^|\.|XCUIElementType)(?:SeekBar|Slider|slider)$/i;
const PICKER_CLS_RE =
  /(?:^|\.|XCUIElementType)(?:PickerWheel|DatePicker|TimePicker|NumberPicker|Spinner|picker)$/i;
const TAB_CLS_RE = /(?:^|\.|XCUIElementType)(?:Tab|TabView|ActionBar\$Tab|SegmentedControl)$/i;

const CLOCK_RE = /^\d{1,2}:\d{2}(?:\s*(?:am|pm))?$/i;
const BATTERY_RE = /^\d{1,3}%$/i;
const NETWORK_RE = /^(?:5g|4g|3g|2g|lte|wi-?fi|edge|hspa\+?|vo?lte|no service|sos)$/i;
const LETTER_RE = /\p{L}/u;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const GENERATED_ALNUM_RE = /(?:^|[_\-.])(?=[a-z0-9]*\d)[a-z0-9]{16,}(?:$|[_\-.])/i;
const TEN_DIGITS_RE = /\d{10,}/;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const SEVEN_DIGIT_RUN_RE = /(?:\d[\s().-]*){7,}/;
const URL_RE = /https?:\/\/|www\./i;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;
const BEARER_RE = /\bbearer\s+\S+/i;
const API_KEY_RE =
  /\b(?:(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|(?:gh[pousr]|xox[abpr])_[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{20,})\b/i;
const OPAQUE_WORD_RE = /^[A-Za-z0-9_+=~/-]{20,}$/;

const CHROME_ICON_NAMES = new Set([
  "navigate up",
  "back",
  "close",
  "dismiss",
  "more options",
  "search",
  "menu",
  "share",
  "more",
]);

const GENERIC_HEADER_RIDS = new Set([
  "title",
  "toolbar",
  "toolbar_title",
  "header_title",
  "action_bar_title",
  "page_title",
  "screen_title",
  "heading",
  "container",
  "root",
  "content",
  "header",
  "action_bar",
  "app_bar",
  "nav_bar",
  "navigation_bar",
  "wrapper",
  "layout",
]);

const GENERIC_CHROME_RIDS = new Set([
  "container",
  "root",
  "content",
  "wrapper",
  "layout",
  "icon",
  "image",
  "label",
  "background",
  "overlay",
  "view",
  "frame",
  "scroll",
  "list",
  "bottom_nav",
  "tab_bar",
  "tab_layout",
  "nav_bar",
  "navigation_bar",
]);

function compareCodePoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cutLabel(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function collapseText(value: string | null | undefined): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function appMapKey(app: string, title: string, layout: string): string {
  return `k${createHash("sha256").update(JSON.stringify([app, title, layout])).digest("hex").slice(0, APP_MAP_KEY_CHARS)}`;
}

function rawRidTail(id: string | null | undefined): string {
  if (typeof id !== "string") return "";
  let s = id.trim();
  if (s === "") return "";
  const idIdx = s.lastIndexOf(":id/");
  if (idIdx >= 0) s = s.slice(idIdx + 4);
  const slashIdx = s.lastIndexOf("/");
  if (slashIdx >= 0) s = s.slice(slashIdx + 1);
  return s.trim().toLowerCase();
}

export function ridTail(id: string | null | undefined): string {
  const s = rawRidTail(id);
  if (s === "" || s.length > TOKEN_MAX_CHARS) return "";
  if (/^\d+$/.test(s)) return "";
  if (UUID_RE.test(s) || GENERATED_ALNUM_RE.test(s) || TEN_DIGITS_RE.test(s)) return "";
  return s;
}

function hasOpaqueHighEntropyToken(text: string): boolean {
  for (const part of text.split(/\s+/)) {
    const cleaned = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    if (OPAQUE_WORD_RE.test(cleaned) && /[A-Za-z]/.test(cleaned) && /\d/.test(cleaned)) {
      return true;
    }
  }
  return false;
}

function containsPiiOrSecret(text: string): boolean {
  if (text === "") return false;
  if (text.includes("@") || EMAIL_RE.test(text)) return true;
  if (SEVEN_DIGIT_RUN_RE.test(text)) return true;
  if (URL_RE.test(text)) return true;
  if (JWT_RE.test(text) || BEARER_RE.test(text) || API_KEY_RE.test(text)) return true;
  return hasOpaqueHighEntropyToken(text);
}

export function sanitizeScreenTitle(raw: string | null | undefined): string {
  const text = collapseText(raw);
  if (text === "" || text.length > TITLE_MAX_CHARS) return "";
  if (CLOCK_RE.test(text) || BATTERY_RE.test(text) || NETWORK_RE.test(text)) return "";
  if (!LETTER_RE.test(text)) return "";
  if (containsPiiOrSecret(text)) return "";
  if (CHROME_ICON_NAMES.has(text.toLowerCase())) return "";
  return cutLabel(text, TITLE_CUT_CHARS);
}

function stripTrailingBadge(label: string): string {
  return label.replace(/(?:\s+\d+\+?|\s*[\[(]\d+\+?[\])])+$/u, "").trim();
}

function sanitizeToken(raw: string, maxChars = TOKEN_MAX_CHARS): string {
  const trimmed = collapseText(raw);
  if (trimmed === "" || containsPiiOrSecret(trimmed)) return "";
  const normalized = trimmed
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]+/g, " ")
    .replace(/[\s_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (normalized === "" || /^\d+$/.test(normalized)) return "";
  const clipped = normalized.length > maxChars ? normalized.slice(0, maxChars).replace(/_+$/g, "") : normalized;
  return clipped === "" || /^\d+$/.test(clipped) ? "" : clipped;
}

function isNavTabBarElement(el: GeomElement): boolean {
  return NAV_TAB_BAR_CLS_RE.test(el.cls) || NAV_TAB_BAR_RID_RE.test(el.rawTail);
}

function isHeaderBarElement(el: GeomElement): boolean {
  if (BOTTOM_NAV_EXCL_RE.test(el.cls)) return false;
  if (HEADER_BAR_CLS_RE.test(el.cls)) return true;
  return (
    HEADER_BAR_RID_RE.test(el.rawTail)
    && el.el.interactive !== true
    && !HEADER_CONTROL_CLS_RE.test(el.cls)
    && !STATIC_TEXT_CLS_RE.test(el.cls)
  );
}

function isExcluded(el: GeomElement, screenHeight: number): boolean {
  if (el.y2 <= 0.04 * screenHeight || STATUS_BAR_RIDS.has(el.rawTail)) return true;
  if (KEYBOARD_CLS_RE.test(el.cls) || KEYBOARD_RID_RE.test(el.rawTail)) return true;
  if (TRANSIENT_RID_RE.test(el.rawTail) || TRANSIENT_CLS_RE.test(el.cls)) return true;
  return false;
}

function centerWithin(inner: GeomElement, outer: GeomElement): boolean {
  return (
    inner.cx >= outer.x - CONTAINMENT_TOLERANCE_PX
    && inner.cx <= outer.x2 + CONTAINMENT_TOLERANCE_PX
    && inner.cy >= outer.y - CONTAINMENT_TOLERANCE_PX
    && inner.cy <= outer.y2 + CONTAINMENT_TOLERANCE_PX
  );
}

function isInsideAny(el: GeomElement, containers: readonly GeomElement[]): boolean {
  for (const c of containers) {
    if (el !== c && el.area < c.area && centerWithin(el, c)) return true;
  }
  return false;
}

function hasSmallerLabeledChild(
  container: GeomElement,
  candidates: readonly GeomElement[],
): boolean {
  for (const child of candidates) {
    if (child !== container && child.label !== "" && child.area < container.area && centerWithin(child, container)) {
      return true;
    }
  }
  return false;
}

function headerRole(el: GeomElement): string | null {
  const lowerLabel = el.label.toLowerCase();
  const tail = el.cleanTail;
  if (
    SEARCH_CLS_RE.test(el.cls)
    || /(?:^|_)search(?:$|_)/.test(tail)
    || (!INPUT_CLS_RE.test(el.cls) && /^search(?:\b|$)/.test(lowerLabel))
  ) {
    return "search";
  }
  if (INPUT_CLS_RE.test(el.cls) || PASSWORD_CLS_RE.test(el.cls)) return "input";
  if (TAB_CLS_RE.test(el.cls)) return "tab";
  if (/BackButton/i.test(el.cls) || /^(?:navigate up|back|go back|up|backbutton)$/.test(lowerLabel) || /(?:^|_)(?:back|navigate_up|backbutton)(?:$|_)/.test(tail)) {
    return "back";
  }
  if (/^(?:close|dismiss|cancel|clear)$/.test(lowerLabel) || /(?:^|_)(?:close|dismiss)(?:$|_)/.test(tail)) {
    return "close";
  }
  if (/^(?:menu|open navigation drawer|navigation drawer|drawer)$/.test(lowerLabel) || /(?:^|_)(?:menu|drawer)(?:$|_)/.test(tail)) {
    return "menu";
  }
  if (lowerLabel === "share" || /(?:^|_)share(?:$|_)/.test(tail)) return "share";
  if (/^(?:more|more options|overflow)$/.test(lowerLabel) || /(?:^|_)(?:more|overflow)(?:$|_)/.test(tail)) {
    return "more";
  }
  if (lowerLabel === "settings" || /(?:^|_)settings(?:$|_)/.test(tail)) return "settings";
  if (/^(?:filter|filters|sort)$/.test(lowerLabel) || /(?:^|_)filter(?:$|_)/.test(tail)) return "filter";
  if (/^(?:add|new|create|compose)$/.test(lowerLabel) || /(?:^|_)(?:add|compose)(?:$|_)/.test(tail)) {
    return "add";
  }
  if (tail !== "" && !GENERIC_HEADER_RIDS.has(tail)) {
    const tok = sanitizeToken(tail);
    if (tok !== "" && !GENERIC_HEADER_RIDS.has(tok)) return tok;
  }
  return null;
}

function actionControlRole(el: GeomElement): string | null {
  if (el.el.password === true || PASSWORD_CLS_RE.test(el.cls)) return "password";
  if (SEARCH_CLS_RE.test(el.cls)) return "search";
  if (INPUT_CLS_RE.test(el.cls)) return "input";
  if (SWITCH_CLS_RE.test(el.cls)) return "switch";
  if (CHECKBOX_CLS_RE.test(el.cls)) return "checkbox";
  if (RADIO_CLS_RE.test(el.cls)) return "radio";
  if (SLIDER_CLS_RE.test(el.cls)) return "slider";
  if (PICKER_CLS_RE.test(el.cls)) return "picker";
  return null;
}

function assembleLayout(h: readonly string[], f: readonly string[], a: readonly string[]): string {
  const bands: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["h", h],
    ["f", f],
    ["a", a],
  ];
  let out = CHROME_FINGERPRINT_VERSION;
  let anyBand = false;
  for (const [name, tokens] of bands) {
    if (tokens.length === 0) continue;
    let bandStr = "";
    for (const tok of tokens) {
      const nextBand = bandStr === "" ? `${name}=${tok}` : `${bandStr},${tok}`;
      if (out.length + 1 + nextBand.length > LAYOUT_MAX_CHARS) break;
      bandStr = nextBand;
    }
    if (bandStr !== "") {
      out += `|${bandStr}`;
      anyBand = true;
    }
  }
  return anyBand ? out : EMPTY_CHROME_LAYOUT;
}

function resolveHeight(input: FingerprintInput): number {
  const explicit = input.size?.height;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  let maxBottom = 0;
  for (const el of input.elements) {
    const [x, y, w, h] = el.frame;
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      const bottom = y + h;
      if (bottom > maxBottom) maxBottom = bottom;
    }
  }
  return maxBottom;
}

function topLeftOrder(a: GeomElement, b: GeomElement): number {
  return a.y - b.y || a.x - b.x;
}

export function stableChromeFingerprint(input: FingerprintInput): StableChromeFingerprint {
  const screenHeight = resolveHeight(input);
  if (!Number.isFinite(screenHeight) || screenHeight <= 0) {
    return {
      title: "",
      layout: EMPTY_CHROME_LAYOUT,
      key: appMapKey(input.app, "", EMPTY_CHROME_LAYOUT),
    };
  }

  const valid: GeomElement[] = [];
  for (const el of input.elements) {
    const [x, y, w, h] = el.frame;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      continue;
    }
    const text = collapseText(el.text);
    const desc = collapseText(el.desc);
    const g: GeomElement = {
      el,
      cls: el.cls.trim(),
      rawTail: rawRidTail(el.id),
      cleanTail: ridTail(el.id),
      x,
      y,
      w,
      h,
      x2: x + w,
      y2: y + h,
      cx: x + w / 2,
      cy: y + h / 2,
      area: w * h,
      label: text !== "" ? text : desc,
    };
    if (!isExcluded(g, screenHeight)) valid.push(g);
  }

  const bottomBarContainers = valid.filter(
    (g) => isNavTabBarElement(g) && g.h <= 0.2 * screenHeight && g.cy >= 0.78 * screenHeight,
  );
  const bottomBarSet = new Set(bottomBarContainers);

  const scrollContainers = valid.filter(
    (g) =>
      (g.el.scrollable === true || SCROLL_CLS_RE.test(g.cls))
      && g.h >= 0.15 * screenHeight
      && !isNavTabBarElement(g),
  );
  const scrollContainerSet = new Set(scrollContainers);

  const isRootLikeScroll = (sc: GeomElement): boolean =>
    sc.y <= 0.05 * screenHeight && sc.h >= 0.75 * screenHeight;

  const isOnlyInRootLikeScrolls = (bar: GeomElement): boolean => {
    for (const sc of scrollContainers) {
      if (sc !== bar && bar.area < sc.area && centerWithin(bar, sc) && !isRootLikeScroll(sc)) {
        return false;
      }
    }
    return true;
  };

  const headerBarCandidates = valid.filter(
    (g) => isHeaderBarElement(g) && g.y <= 0.35 * screenHeight && g.h <= 0.25 * screenHeight,
  );
  const exemptChromeBars = [...headerBarCandidates, ...bottomBarContainers].filter(isOnlyInRootLikeScrolls);

  const inScroll = new Set<GeomElement>();
  const inBottomBar = new Set<GeomElement>();
  for (const g of valid) {
    const insideExemptChrome =
      exemptChromeBars.includes(g) || isInsideAny(g, exemptChromeBars);
    if (!insideExemptChrome && isInsideAny(g, scrollContainers)) inScroll.add(g);
    if (isInsideAny(g, bottomBarContainers)) inBottomBar.add(g);
  }

  const headerBars = headerBarCandidates.filter((g) => !inScroll.has(g));

  const tier1: Array<{ g: GeomElement; title: string }> = [];
  const tier2: Array<{ g: GeomElement; title: string }> = [];
  for (const g of valid) {
    if (inScroll.has(g) || inBottomBar.has(g) || bottomBarSet.has(g)) continue;
    const candidate = sanitizeScreenTitle(g.label);
    if (candidate === "") continue;

    if (g.y <= 0.35 * screenHeight) {
      const explicitCls = EXPLICIT_HEADER_CLS_RE.test(g.cls) && !BOTTOM_NAV_EXCL_RE.test(g.cls);
      const explicitRid = g.cleanTail !== "" && EXPLICIT_TITLE_RID_RE.test(g.cleanTail);
      const staticInHeaderBar = STATIC_TEXT_CLS_RE.test(g.cls) && isInsideAny(g, headerBars);
      if (explicitCls || explicitRid || staticInHeaderBar) {
        tier1.push({ g, title: candidate });
        continue;
      }
    }

    if (
      g.y <= 0.22 * screenHeight
      && g.y2 > 0.04 * screenHeight
      && g.el.interactive !== true
      && g.el.password !== true
      && STATIC_TEXT_CLS_RE.test(g.cls)
      && !TAB_CLS_RE.test(g.cls)
      && !BUTTON_CLS_RE.test(g.cls)
      && !INPUT_CLS_RE.test(g.cls)
    ) {
      tier2.push({ g, title: candidate });
    }
  }

  tier1.sort((a, b) => topLeftOrder(a.g, b.g));
  tier2.sort((a, b) => topLeftOrder(a.g, b.g));
  const title = tier1[0]?.title ?? tier2[0]?.title ?? "";

  const hSet = new Set<string>();
  for (const g of valid) {
    if (g.cy > 0.16 * screenHeight || inScroll.has(g) || isHeaderBarElement(g)) continue;
    if (g.el.interactive !== true && !HEADER_CONTROL_CLS_RE.test(g.cls)) continue;
    const role = headerRole(g);
    if (role !== null) hSet.add(role);
  }
  const hTokens = [...hSet].sort(compareCodePoints).slice(0, HEADER_MAX_TOKENS);

  const footerCandidates = valid.filter((g) => {
    if (bottomBarSet.has(g)) return false;
    if (inBottomBar.has(g)) return g.el.interactive === true || TAB_OR_TEXT_CLS_RE.test(g.cls);
    return !inScroll.has(g) && g.cy >= 0.82 * screenHeight && (g.el.interactive === true || TAB_OR_BTN_CLS_RE.test(g.cls));
  });
  const fSet = new Set<string>();
  for (const g of footerCandidates) {
    if (g.label !== "") {
      if (containsPiiOrSecret(g.label)) continue;
      const tok = sanitizeToken(stripTrailingBadge(g.label));
      if (tok !== "") fSet.add(tok);
    } else if (g.el.interactive === true || TAB_OR_BTN_CLS_RE.test(g.cls)) {
      if (hasSmallerLabeledChild(g, footerCandidates)) continue;
      if (g.cleanTail !== "" && !GENERIC_CHROME_RIDS.has(g.cleanTail)) {
        const tok = sanitizeToken(g.cleanTail);
        if (tok !== "" && !GENERIC_CHROME_RIDS.has(tok)) fSet.add(tok);
      }
    }
  }
  const fTokens = [...fSet].sort(compareCodePoints).slice(0, FOOTER_MAX_TOKENS);

  const actionCandidates = valid.filter(
    (g) =>
      g.cy > 0.16 * screenHeight
      && g.cy < 0.82 * screenHeight
      && !inScroll.has(g)
      && !inBottomBar.has(g)
      && !bottomBarSet.has(g)
      && !isHeaderBarElement(g),
  );
  const labeledActionControls = actionCandidates.filter(
    (g) => g.label !== "" && (BUTTON_CLS_RE.test(g.cls) || g.el.interactive === true),
  );
  const aSet = new Set<string>();
  for (const g of actionCandidates) {
    const role = actionControlRole(g);
    if (role !== null) {
      aSet.add(role);
      continue;
    }
    if (scrollContainerSet.has(g)) continue;
    if (!BUTTON_CLS_RE.test(g.cls) && g.el.interactive !== true) continue;
    if (g.label !== "") {
      if (containsPiiOrSecret(g.label)) continue;
      const words = g.label.split(/\s+/).filter(Boolean).length;
      if (g.label.length > 24 || words > 3) continue;
      const tok = sanitizeToken(g.label, BTN_TOKEN_MAX_CHARS);
      if (tok !== "") aSet.add(`${BTN_PREFIX}${tok}`);
    } else {
      if (hasSmallerLabeledChild(g, labeledActionControls)) continue;
      if (g.cleanTail !== "" && !GENERIC_CHROME_RIDS.has(g.cleanTail)) {
        const tok = sanitizeToken(g.cleanTail, BTN_TOKEN_MAX_CHARS);
        if (tok !== "" && !GENERIC_CHROME_RIDS.has(tok)) aSet.add(`${BTN_PREFIX}${tok}`);
      }
    }
  }
  const aTokens = [...aSet].sort(compareCodePoints).slice(0, ACTION_MAX_TOKENS);

  const layout = assembleLayout(hTokens, fTokens, aTokens);
  return {
    title,
    layout,
    key: appMapKey(input.app, title, layout),
  };
}
