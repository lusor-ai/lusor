import type { IntentExtras, OpenIntentRequest } from "./device-driver.js";

export type { IntentExtras, OpenIntentRequest } from "./device-driver.js";

export const CLIPBOARD_MAX_BYTES = 64 * 1024;
export const DEVICE_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const INTERACT_FILE_MAX_BYTES = 192 * 1024;
export const INTENT_MAX_EXTRAS = 16;
export const NOTIFICATION_LIST_MAX = 100;
export const NOTIFICATION_TEXT_MAX = 4096;

const VIEW_ACTION = "android.intent.action.VIEW";
const URL_MAX = 2048;
const NAME_MAX = 256;
const EXTRA_KEY = /^[A-Za-z0-9_.-]{1,128}$/;
const EXTRA_STRING_MAX = 1024;
const PATH_MAX = 512;
const PATH_ROOTS = ["/sdcard/", "/storage/emulated/0/", "/data/local/tmp/"];
const UNSAFE = /[\u0000-\u001f\u007f'"`\\<>$;|&]/;
const URL_UNSAFE = /[\u0000-\u001f\u007f'"`\\<>$;|]/;
const URL_CHARS = /^[A-Za-z0-9\-._~:/?#[\]@!()*+,=%&]+$/;
const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):(.+)$/s;
const BLOCKED_SCHEMES = new Set(["file", "javascript", "data"]);
const DOTTED_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/;
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;
const REQUEST_FIELDS = new Set(["url", "app", "action", "extras"]);

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function checkUrl(url: unknown): string | undefined {
  if (typeof url !== "string" || url === "") return "url must be a non-empty string";
  if (url.length > URL_MAX) return `url is longer than ${URL_MAX} characters`;
  if (/\s/.test(url) || URL_UNSAFE.test(url)) return "url may not contain whitespace, control characters, quotes, backticks, backslashes, <, >, $, ; or |";
  if (!URL_CHARS.test(url)) return "url may hold only RFC 3986 characters; percent-encode anything else";
  if (/%(?![0-9A-Fa-f]{2})/.test(url)) return "url has a malformed percent escape";
  const m = SCHEME.exec(url);
  if (!m) return "url needs an RFC 3986 scheme followed by a target, such as spotify:track:… or https://…";
  const scheme = m[1]!.toLowerCase();
  if (BLOCKED_SCHEMES.has(scheme)) return `the ${scheme}: scheme is not allowed`;
  if (scheme === "http" || scheme === "https") {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return "url is not a valid web address";
    }
    if (parsed.hostname === "" || !/^https?:\/\/[^/?#]/i.test(url)) return "a web address needs a host";
    if (parsed.username !== "" || parsed.password !== "") return "a web address may not carry a user name or password";
  }
  return undefined;
}

function checkName(kind: "action" | "app", value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return `${kind} must be a non-empty string`;
  if (value.length > NAME_MAX) return `${kind} is longer than ${NAME_MAX} characters`;
  const pattern = kind === "action" ? DOTTED_NAME : PACKAGE;
  if (!pattern.test(value)) return kind === "action" ? `'${value}' is not an Android action name such as android.settings.WIFI_SETTINGS` : `'${value}' is not a package name`;
  return undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function checkExtras(extras: unknown): string | undefined {
  if (!isPlainObject(extras)) return "extras must be an object of string, number or boolean values";
  const entries = Object.entries(extras);
  if (entries.length > INTENT_MAX_EXTRAS) return `extras holds ${entries.length} keys; at most ${INTENT_MAX_EXTRAS} are allowed`;
  for (const [key, value] of entries) {
    if (!EXTRA_KEY.test(key)) return `extras key '${key.slice(0, 40)}' must be 1 to 128 of A-Z, a-z, 0-9, _, . and -`;
    if (typeof value === "boolean") continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return `extras.${key} must be a finite number`;
      continue;
    }
    if (typeof value !== "string") return `extras.${key} must be a string, number or boolean`;
    if (value.length > EXTRA_STRING_MAX) return `extras.${key} is longer than ${EXTRA_STRING_MAX} characters`;
    if (UNSAFE.test(value)) return `extras.${key} may not contain control characters, quotes, backticks, backslashes, <, >, $, ;, | or &`;
  }
  return undefined;
}

export function validateOpenIntent(input: unknown): Checked<OpenIntentRequest> {
  if (!isPlainObject(input)) return refuse("the request must be an object");
  const unknown = Object.keys(input).filter((k) => !REQUEST_FIELDS.has(k));
  if (unknown.length) return refuse(`unknown field(s): ${unknown.join(", ")}`);
  const { url, app, action, extras } = input;
  if (url === undefined && action === undefined) return refuse("give url, action or both");
  const problem = (url !== undefined ? checkUrl(url) : undefined)
    ?? (action !== undefined ? checkName("action", action) : undefined)
    ?? (app !== undefined ? checkName("app", app) : undefined)
    ?? (extras !== undefined ? checkExtras(extras) : undefined);
  if (problem) return refuse(problem);
  const value: OpenIntentRequest = {};
  if (url !== undefined) value.url = url as string;
  if (app !== undefined) value.app = app as string;
  if (action !== undefined) value.action = action as string;
  if (extras !== undefined) value.extras = { ...(extras as IntentExtras) };
  return { ok: true, value };
}

function extraArgs(key: string, value: string | number | boolean): string[] {
  if (typeof value === "boolean") return ["--ez", key, String(value)];
  if (typeof value === "string") return ["--es", key, value];
  if (Number.isInteger(value)) return [value >= INT32_MIN && value <= INT32_MAX ? "--ei" : "--el", key, String(value)];
  return ["--ef", key, String(value)];
}

export function buildAmStartArgs(input: OpenIntentRequest): string[] {
  const checked = validateOpenIntent(input);
  if (!checked.ok) throw new TypeError(checked.error);
  const { url, app, action, extras } = checked.value;
  const argv = ["am", "start", "-W", "-a", action ?? VIEW_ACTION];
  if (url !== undefined) argv.push("-d", url);
  if (app !== undefined) argv.push("-p", app);
  for (const [key, value] of Object.entries(extras ?? {})) argv.push(...extraArgs(key, value));
  return argv;
}

export function validateDeviceFilePath(path: unknown): Checked<string> {
  if (typeof path !== "string" || path === "") return refuse("path must be a non-empty string");
  if (path.length > PATH_MAX) return refuse(`path is longer than ${PATH_MAX} characters`);
  if (UNSAFE.test(path)) return refuse("path may not contain control characters, quotes, backticks, backslashes, <, >, $, ;, | or &");
  const root = PATH_ROOTS.find((r) => path.startsWith(r));
  if (!root) return refuse(`path must start with ${PATH_ROOTS.join(", ")}`);
  const rest = path.slice(root.length);
  if (rest === "" || path.endsWith("/")) return refuse("path must name a file, not a directory");
  if (rest.split("/").some((part) => part === "" || part === "." || part === "..")) return refuse("path may not contain empty, . or .. segments");
  return { ok: true, value: path };
}

export function decodeFileBase64(contentBase64: unknown, maxBytes = DEVICE_FILE_MAX_BYTES): Checked<Buffer> | { ok: false; error: string; tooLarge: true } {
  if (typeof contentBase64 !== "string") return refuse("contentBase64 must be a string");
  const padding = contentBase64.endsWith("==") ? 2 : contentBase64.endsWith("=") ? 1 : 0;
  const bytes = Math.floor(contentBase64.length / 4) * 3 - padding;
  if (bytes > maxBytes) return { ok: false, error: `the file is ${bytes} bytes; at most ${maxBytes} are allowed`, tooLarge: true };
  if (!isCanonicalBase64(contentBase64)) return refuse("contentBase64 is not canonical base64 (A-Z, a-z, 0-9, +, / and = padding, no whitespace)");
  return { ok: true, value: Buffer.from(contentBase64, "base64") };
}

export function isCanonicalBase64(raw: string): boolean {
  return raw.length % 4 === 0 && BASE64.test(raw) && Buffer.from(raw, "base64").toString("base64") === raw;
}

export interface NotificationEntry {
  key: string;
  app: string;
  package: string;
  title: string;
  text: string;
  postedAt?: number;
  replyable?: boolean;
  actions?: string[];
}

export interface NotificationFilter {
  package?: string;
  replyableOnly?: boolean;
}

export interface NotificationList {
  notifications: NotificationEntry[];
  truncated: boolean;
}

interface RecordState {
  header: string;
  attrIndent?: number;
  block: "notification" | "public" | "other";
  mode: "plain" | "ticker" | "actions" | "extras";
  tickerIndent: number;
  extrasOpenIndent: number;
  extrasKeyIndent?: number;
  currentExtra?: string[];
  extras: Map<string, string[]>;
  attrs: Map<string, string>;
  when?: number;
  actions: string[];
  replyable: boolean;
}

const EXTRA_LINE = /^([A-Za-z_][\w.$-]*)=(.*)$/;
const ATTR_LINE = /^(key|postTime|mUpdateTimeMs|mCreationTimeMs)=(.*)$/;
const ACTION_LINE = /^\[\d+\] "(.*)" -> /;
const TEXT_TYPE = /^(?:String|SpannableString|SpannedString|SpannableStringBuilder|StringBuilder|CharSequence)$/;

const indentOf = (line: string): number => line.length - line.trimStart().length;

function newRecord(header: string): RecordState {
  return {
    header, block: "other", mode: "plain", tickerIndent: 0, extrasOpenIndent: 0,
    extras: new Map(), attrs: new Map(), actions: [], replyable: false,
  };
}

function feedRecord(r: RecordState, line: string): void {
  const ind = indentOf(line);
  const t = line.trim();
  if (r.mode === "extras") {
    if (t === "}" && ind === r.extrasOpenIndent) {
      r.mode = "plain";
      return;
    }
    const m = EXTRA_LINE.exec(t);
    if (m && t !== "" && (r.extrasKeyIndent === undefined ? ind > r.extrasOpenIndent : ind === r.extrasKeyIndent)) {
      r.extrasKeyIndent = ind;
      r.currentExtra = [m[2]!];
      if (r.block === "notification") r.extras.set(m[1]!, r.currentExtra);
      return;
    }
    r.currentExtra?.push(line);
    return;
  }
  if (t === "") return;
  if (r.mode === "ticker") {
    if (ind === r.tickerIndent && /^[A-Za-z]\w*=/.test(t)) r.mode = "plain";
    else return;
  }
  if (r.mode === "actions") {
    if (t === "}") r.mode = "plain";
    else if (r.block === "notification") {
      const m = ACTION_LINE.exec(t);
      if (m) r.actions.push(m[1]!);
    }
    return;
  }
  r.attrIndent ??= ind;
  if (ind === r.attrIndent) {
    r.block = t === "notification=" ? "notification" : t === "publicNotification=" ? "public" : "other";
    const m = ATTR_LINE.exec(t);
    if (m && !r.attrs.has(m[1]!)) r.attrs.set(m[1]!, m[2]!.trim());
  }
  if (/remoteInputs?=/i.test(t) && r.block !== "public" && !/remoteInputs?=(?:null|\[\]|\{\}|0)?\s*$/i.test(t)) r.replyable = true;
  if (t.startsWith("tickerText=")) {
    r.mode = "ticker";
    r.tickerIndent = ind;
  } else if (t === "actions={") {
    r.mode = "actions";
  } else if (t === "extras={") {
    r.mode = "extras";
    r.extrasOpenIndent = ind;
    r.extrasKeyIndent = undefined;
    r.currentExtra = undefined;
  } else if (r.block === "notification" && r.when === undefined) {
    const w = /^when=(-?\d+)/.exec(t);
    if (w) r.when = Number(w[1]);
  }
}

function extraText(lines: string[] | undefined): string | undefined {
  if (!lines) return undefined;
  const [first = "", ...rest] = lines;
  if (/^[\w$.]+\[\] \(\d+\)\s*$/.test(first)) {
    const items = rest.map((l) => /^\s*\[\d+\] ?(.*)$/.exec(l)?.[1]).filter((s): s is string => s !== undefined);
    return items.length ? items.join("\n") : undefined;
  }
  const m = /^([\w$.]+)(?: \(([\s\S]*)\))?\s*$/.exec(lines.join("\n"));
  if (!m || m[2] === undefined || !TEXT_TYPE.test(m[1]!)) return undefined;
  return m[2];
}

function positiveTime(value: string | number | undefined): number | undefined {
  // Samsung One UI appends a human-readable date to epoch milliseconds.
  if (typeof value === "string") {
    value = value.replace(/^(\d+)\(\d{4}-\d{2}-\d{2} [^()]+\)$/, "$1");
  }
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function cap(text: string): { text: string; cut: boolean } {
  return text.length > NOTIFICATION_TEXT_MAX ? { text: text.slice(0, NOTIFICATION_TEXT_MAX), cut: true } : { text, cut: false };
}

function toEntry(r: RecordState): (NotificationEntry & { cut: boolean }) | undefined {
  const pkg = /\bpkg=(\S+)/.exec(r.header)?.[1];
  const key = r.attrs.get("key") || /\bkey=(.+?)(?:appImportanceLocked=\w+)?: Notification\(/.exec(r.header)?.[1];
  if (!pkg || !key) return undefined;
  const title = cap(extraText(r.extras.get("android.title")) ?? extraText(r.extras.get("android.title.big")) ?? "");
  const text = cap(extraText(r.extras.get("android.bigText")) ?? extraText(r.extras.get("android.text")) ?? extraText(r.extras.get("android.textLines")) ?? "");
  const postedAt = positiveTime(r.attrs.get("postTime")) ?? positiveTime(r.attrs.get("mUpdateTimeMs"))
    ?? positiveTime(r.attrs.get("mCreationTimeMs")) ?? positiveTime(r.when);
  const entry: NotificationEntry & { cut: boolean } = { key, app: pkg, package: pkg, title: title.text, text: text.text, cut: title.cut || text.cut };
  if (postedAt !== undefined) entry.postedAt = postedAt;
  if (r.replyable) entry.replyable = true;
  if (r.actions.length) entry.actions = r.actions;
  return entry;
}

function notificationRecords(dumpsys: string): RecordState[] {
  const lines = dumpsys.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((l) => /^\s*Notification List:\s*$/.test(l));
  if (start < 0) return [];
  const sectionIndent = indentOf(lines[start]!);
  const records: RecordState[] = [];
  let current: RecordState | undefined;
  for (const line of lines.slice(start + 1)) {
    const busy = current !== undefined && (current.mode === "extras" || current.mode === "ticker");
    const t = line.trim();
    if (!busy && t !== "" && indentOf(line) <= sectionIndent) break;
    if (!busy && t.startsWith("NotificationRecord(")) {
      current = newRecord(t);
      records.push(current);
      continue;
    }
    if (current) feedRecord(current, line);
  }
  return records;
}

export function parseAndroidNotifications(dumpsys: string, filter: NotificationFilter = {}): NotificationList {
  const all = notificationRecords(dumpsys)
    .map(toEntry)
    .filter((e): e is NotificationEntry & { cut: boolean } => e !== undefined)
    .filter((e) => (filter.package === undefined || e.package === filter.package) && (!filter.replyableOnly || e.replyable === true))
    .sort((a, b) => (b.postedAt ?? -1) - (a.postedAt ?? -1));
  const kept = all.slice(0, NOTIFICATION_LIST_MAX);
  const truncated = all.length > kept.length || kept.some((e) => e.cut);
  return { notifications: kept.map(({ cut: _cut, ...entry }) => entry), truncated };
}
