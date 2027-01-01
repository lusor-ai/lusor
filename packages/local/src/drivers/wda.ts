import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type {
  CaptureOutcome, CaptureReply, CaptureRequest, ChannelShellOutcome, ClipboardOutcome, ClipboardRequest, DeviceDetails, DeviceDriver,
  ForegroundApp, ForegroundAppUnsupported, FrameOutcome, OpenIntentOutcome, OpenIntentRequest, RecorderOutcome, ScreenReadOutcome,
  ScreenshotOutcome, ScreenshotRequest,
  ShellOutcome, StreamFrameRequest, VaultCapability, VerbOutcome, VerbReply, VerbRequest,
} from "../device-driver.js";
import { ownerDir, writeOwnerFile } from "../owner-files.js";
import { validateOpenIntent } from "../shortcuts.js";

/** Options for {@link WdaDriver}. */
export interface WdaDriverOptions {
  /** HTTP client used for every driver call. Defaults to `globalThis.fetch`. */
  fetch?: typeof fetch;
  /** Per-call timeout in milliseconds. Defaults to 20 000. */
  timeoutMs?: number;
  /**
   * Binds every call to the runner process whose `/status` reports this `ios.runnerInstanceId`. Calls go to
   * `/runner/<id>/<route>`, which only that process runs, redirects are refused, and an answer without the id in its
   * `Lusor-Runner-Instance` header fails with `runner_mismatch`.
   */
  runnerInstanceId?: string;
}

type Params = Record<string, unknown>;
type Body = Record<string, unknown>;

interface Answer {
  status: number;
  ok: boolean;
  bytes: Uint8Array;
  json: unknown;
}

type Call = { reached: true; answer: Answer } | { reached: false; error: string; timedOut: boolean };

type Wire =
  | { kind: "http"; path: string; body: Body; timeoutMs?: number; reply?: (json: unknown) => VerbReply }
  | { kind: "local"; run: (signal?: AbortSignal) => Promise<VerbOutcome> };

class Refusal extends Error {
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

const missing = (field: string) => new Refusal("missing_param", field);
const invalid = (message: string) => new Refusal("invalid_param", message);

const DEFAULT_TIMEOUT_MS = 20_000;
const IDLE_MIN_MS = 100;
const IDLE_MAX_MS = 15_000;
const IDLE_MARGIN_MS = 5_000;
const SWIPE_DEFAULT_MS = 300;
const SWIPE_MAX_HOLD_MS = 2000;
const SWIPE_MAX_CATCH_AFTER_MS = 300;
const SWIPE_MIN_CATCH_HOLD_MS = 100;
const SWIPE_MAX_CATCH_HOLD_MS = 300;
const SWIPE_CATCH_DEFAULT_MS = 150;
const SWIPE_REST_MS = 80;
const SWIPE_MAX_CATCH_GESTURE_MS = 7000;
const LIST_VELOCITY_MIN = 300;
const LIST_VELOCITY_MAX = 4000;
const LIST_MAX_HOLD_MS = 950;
const LONG_PRESS_DEFAULT_MS = 1000;
const IOS_TYPING_SPEED_DEFAULT = 700;
const IOS_TYPING_SPEED_MAX = 2000;
const ERROR_TEXT_MAX = 200;
const RUNNER_INSTANCE_HEADER = "lusor-runner-instance";

const KEYS: Record<string, string> = {
  home: "home",
  back: "back",
  app_switcher: "app_switcher", recent: "app_switcher", recents: "app_switcher", app_switch: "app_switcher",
  enter: "enter", return: "enter", confirm: "enter",
  backspace: "backspace", delete: "backspace", del: "backspace",
  volume_up: "volume_up", volumeup: "volume_up", vol_up: "volume_up",
  volume_down: "volume_down", volumedown: "volume_down", vol_down: "volume_down",
  lock: "lock", power: "lock",
  tab: "tab",
  escape: "escape", esc: "escape",
};
const KEY_CODES: Record<number, string> = { 3: "home", 66: "enter", 67: "backspace", 61: "tab", 111: "escape" };
const KEY_VERBS: Record<string, string> = {
  home: "home", back: "back", recent: "app_switcher", recents: "app_switcher", app_switch: "app_switcher", app_switcher: "app_switcher",
};
const UNSUPPORTED_ON_REFUSAL = new Set(["set_value", "list_rows", "get_clipboard", "set_clipboard"]);
const FRAME_LINE = /\{\{\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\}\s*,\s*\{\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\}\}/;
const DRIVER_RECT = /^\{\{\s*([+-]?\d+)\s*,\s*([+-]?\d+)\s*\},\{\s*([+-]?\d+)\s*,\s*([+-]?\d+)\s*\}\}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const has = (v: unknown): boolean => v !== undefined && v !== null;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const shown = (v: unknown): string => JSON.stringify(v) ?? String(v);

function whole(v: unknown): number | undefined {
  return finite(v) && Number.isInteger(v) && v >= 0 ? v : undefined;
}

function firstNumber(p: Params, ...names: string[]): number | undefined {
  for (const name of names) {
    const value = p[name];
    if (finite(value)) return value;
  }
  return undefined;
}

function firstPresent(p: Params, ...names: string[]): unknown {
  for (const name of names) if (has(p[name])) return p[name];
  return undefined;
}

function rect(x: number, y: number, w = 0, h = 0): string {
  return `{{${Math.trunc(x)},${Math.trunc(y)}},{${Math.trunc(w)},${Math.trunc(h)}}}`;
}

function coord(p: Params, ...names: [string, ...string[]]): number {
  const v = firstNumber(p, ...names);
  if (v === undefined) throw missing(names[0]);
  return Math.trunc(v);
}

function explicitRect(p: Params): string | undefined {
  if (typeof p.rect === "string") {
    const m = DRIVER_RECT.exec(p.rect.trim());
    if (m) return rect(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]));
  }
  if (["x", "y", "w", "h"].some((k) => p[k] !== undefined)) {
    const n = (k: string) => firstNumber(p, k) ?? 0;
    return rect(n("x"), n("y"), n("w"), n("h"));
  }
  const bounds = isObject(p.target) ? p.target.bounds : undefined;
  if (isObject(bounds)) {
    const { left, top, right, bottom } = bounds;
    if (finite(left) && finite(top) && finite(right) && finite(bottom)) return rect(left, top, right - left, bottom - top);
  }
  return undefined;
}

function bundle(p: Params): string {
  for (const name of ["bundle_identifier", "bundle", "package", "app"]) {
    const v = p[name];
    if (typeof v === "string" && v !== "") return v;
  }
  throw missing("bundle_identifier");
}

function secretFlag(v: unknown): boolean {
  return v === true || (typeof v === "string" && v.toLowerCase() === "true");
}

function stateFlag(p: Params, key: string): boolean {
  const options = isObject(p.options) ? p.options : {};
  return (p[key] !== undefined ? p[key] : options[key]) === true;
}

function keyName(p: Params): string {
  let name: string;
  if (typeof p.key === "string") name = p.key;
  else {
    const code = firstNumber(p, "keyCode", "key_code");
    if (code === undefined) throw missing("key");
    name = KEY_CODES[code] ?? `keycode_${code}`;
  }
  const key = name.trim().toLowerCase();
  if (!Object.hasOwn(KEYS, key)) {
    throw new Refusal("invalid_key", `expected one of home|back|app_switcher|enter|backspace|volume_up|volume_down|lock|tab|escape, got '${key}'`);
  }
  return KEYS[key];
}

function boundedWhole(p: Params, key: string, min: number, max: number): number | undefined {
  if (!has(p[key])) return undefined;
  const n = whole(p[key]);
  if (n === undefined || n < min || n > max) throw invalid(`${key} must be a whole number of ms from ${min} to ${max}, got ${shown(p[key])}`);
  return n;
}

function oneOf(p: Params, key: string, allowed: readonly string[], phrase: string): string | undefined {
  const v = p[key];
  if (!has(v)) return undefined;
  if (typeof v === "string" && allowed.includes(v)) return v;
  throw invalid(`${key} must be ${phrase}, got ${shown(v)}`);
}

function idleMs(p: Params): number | undefined {
  return boundedWhole(p, "idle_timeout_ms", IDLE_MIN_MS, IDLE_MAX_MS);
}

function listRead(p: Params): string | undefined {
  return oneOf(p, "read", ["both", "default", "none"], "both, default or none");
}

function rowIndex(v: unknown): number {
  const n = whole(v);
  if (n === undefined) throw invalid(`index must be a row index from list_rows, got ${shown(v)}`);
  return n;
}

function strings(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((t) => typeof t === "string");
}

function rowBind(p: Params): Body {
  const out: Body = {};
  if (has(p.expect_texts)) {
    if (!strings(p.expect_texts) || p.expect_texts.length === 0) throw invalid(`expect_texts must be a non-empty array of strings, got ${shown(p.expect_texts)}`);
    out.expect_texts = p.expect_texts;
  }
  if (has(p.expect_types)) {
    if (!strings(p.expect_types)) throw invalid(`expect_types must be an array of strings, got ${shown(p.expect_types)}`);
    out.expect_types = p.expect_types;
  }
  if (has(p.expect_actionable)) {
    if (typeof p.expect_actionable !== "boolean") throw invalid(`expect_actionable must be a boolean, got ${shown(p.expect_actionable)}`);
    out.expect_actionable = p.expect_actionable;
  }
  if (has(p.expect_identifier)) {
    if (typeof p.expect_identifier !== "string") throw invalid(`expect_identifier must be a string, got ${shown(p.expect_identifier)}`);
    out.expect_identifier = p.expect_identifier;
  }
  return out;
}

function defined(body: Record<string, unknown>): Body {
  return Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
}

function swipeBody(p: Params): Body {
  const x1 = coord(p, "x1", "startX", "start_x"), y1 = coord(p, "y1", "startY", "start_y");
  const x2 = coord(p, "x2", "endX", "end_x"), y2 = coord(p, "y2", "endY", "end_y");
  const durationMs = Math.max(0, Math.trunc(firstNumber(p, "duration_ms", "durationMs", "ms") ?? SWIPE_DEFAULT_MS));
  const holdMs = boundedWhole(p, "hold_ms", 0, SWIPE_MAX_HOLD_MS);
  const catchAfterMs = boundedWhole(p, "catch_after_ms", 0, SWIPE_MAX_CATCH_AFTER_MS);
  const catchHoldMs = boundedWhole(p, "catch_hold_ms", SWIPE_MIN_CATCH_HOLD_MS, SWIPE_MAX_CATCH_HOLD_MS);
  if (catchAfterMs !== undefined || catchHoldMs !== undefined) {
    const total = SWIPE_REST_MS + Math.min(Math.max(durationMs, 50), 5000) + (holdMs ?? 0)
      + (catchAfterMs ?? SWIPE_CATCH_DEFAULT_MS) + (catchHoldMs ?? SWIPE_CATCH_DEFAULT_MS);
    if (total > SWIPE_MAX_CATCH_GESTURE_MS) {
      throw invalid(`a swipe with a catch must finish within ${SWIPE_MAX_CATCH_GESTURE_MS} ms `
        + `(80 ms rest + duration_ms + hold_ms + catch_after_ms + catch_hold_ms), got ${total}`);
    }
  }
  const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1);
  const direction = dy > dx ? (y2 < y1 ? "up" : "down") : x2 < x1 ? "left" : "right";
  return defined({
    rect: rect(x1, y1), direction, duration_ms: durationMs, end_x: x2, end_y: y2,
    hold_ms: holdMs, catch_after_ms: catchAfterMs, catch_hold_ms: catchHoldMs,
  });
}

function dragBody(p: Params): Body {
  const x1 = coord(p, "x1", "startX", "start_x"), y1 = coord(p, "y1", "startY", "start_y");
  const x2 = coord(p, "x2", "endX", "end_x"), y2 = coord(p, "y2", "endY", "end_y");
  return defined({
    rect: rect(x1, y1), end_x: x2, end_y: y2,
    press_ms: firstNumber(p, "press_ms", "pressMs"),
    duration_ms: firstNumber(p, "duration_ms", "durationMs"),
    hold_ms: firstNumber(p, "hold_ms", "holdMs"),
  });
}

const nonEmpty = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

function iosTypingSpeed(): number | undefined {
  const raw = process.env.LUSOR_IOS_TYPING_SPEED?.trim();
  if (raw === undefined || raw === "") return IOS_TYPING_SPEED_DEFAULT;
  if (["0", "false", "off"].includes(raw.toLowerCase())) return undefined;
  if (!/^\d+$/.test(raw)) return IOS_TYPING_SPEED_DEFAULT;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(n, IOS_TYPING_SPEED_MAX) : IOS_TYPING_SPEED_DEFAULT;
}

function typeBody(verb: string, p: Params, requestSessionId: string | undefined): { path: string; body: Body } {
  if (typeof p.text !== "string") throw missing("text");
  const base = { rect: explicitRect(p) ?? "", text: p.text, clear: p.clear === true };
  if (verb === "type_secret" || secretFlag(p.secret)) {
    const sessionId = nonEmpty(requestSessionId) || nonEmpty(p.session_id);
    if (sessionId === "") throw missing("session_id");
    const expect = typeof p.expect_bundle_id === "string" && p.expect_bundle_id !== "" ? { expect_bundle_id: p.expect_bundle_id } : {};
    return { path: "/inputs/secret", body: { ...base, ...expect, session_id: sessionId } };
  }
  const rawSpeed = finite(p.typing_speed) ? p.typing_speed : iosTypingSpeed();
  const typingSpeed = rawSpeed !== undefined ? Math.min(Math.trunc(rawSpeed), IOS_TYPING_SPEED_MAX) : undefined;
  return {
    path: "/inputs/type",
    body: typingSpeed !== undefined && typingSpeed > 0 ? { ...base, typing_speed: typingSpeed } : base,
  };
}

function listRowsBody(p: Params): Body {
  const scroll = oneOf(p, "scroll", ["down", "up"], "\"down\" or \"up\"");
  let distance: number | undefined;
  if (has(p.distance)) {
    if (!finite(p.distance) || p.distance < 0.05 || p.distance > 1) {
      throw invalid(`distance must be a fraction of the list from 0.05 to 1, got ${shown(p.distance)}`);
    }
    distance = p.distance;
  }
  let velocity: number | undefined;
  if (has(p.velocity)) {
    velocity = whole(p.velocity);
    if (velocity === undefined || (velocity !== 0 && (velocity < LIST_VELOCITY_MIN || velocity > LIST_VELOCITY_MAX))) {
      throw invalid(`velocity must be 0 or a whole number of points/s from ${LIST_VELOCITY_MIN} to ${LIST_VELOCITY_MAX}, got ${shown(p.velocity)}`);
    }
  }
  return defined({ scroll, distance, idle_timeout_ms: idleMs(p), velocity, hold_ms: boundedWhole(p, "hold_ms", 0, LIST_MAX_HOLD_MS) });
}

function listOpenBody(p: Params): Body {
  if (!has(p.index)) throw missing("index");
  const index = rowIndex(p.index);
  if (has(p.expect_text) && (typeof p.expect_text !== "string" || p.expect_text === "")) {
    throw invalid(`expect_text must be a non-empty string, got ${shown(p.expect_text)}`);
  }
  return defined({ index, expect_text: p.expect_text ?? undefined, ...rowBind(p), read: listRead(p), idle_timeout_ms: idleMs(p) });
}

function listScrollToBody(p: Params): Body {
  const index = has(p.index) ? rowIndex(p.index) : undefined;
  const bind = rowBind(p);
  if (bind.expect_texts === undefined && !bind.expect_identifier) throw missing("expect_identifier or expect_texts");
  return defined({
    index, ...bind,
    method: oneOf(p, "method", ["ax", "drag"], "\"ax\" or \"drag\""),
    align: oneOf(p, "align", ["middle"], "\"middle\""),
    idle_timeout_ms: idleMs(p),
  });
}

function base64Text(value: unknown): string | undefined {
  if (typeof value !== "string" || !BASE64.test(value)) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.from(value, "base64"));
  } catch {
    return undefined;
  }
}

function pngSize(png: Uint8Array): { width: number; height: number } | undefined {
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.length < 24 || magic.some((b, i) => png[i] !== b)) return undefined;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function safeSegment(value: string | undefined, fallback: string): string {
  const s = (value ?? "").replace(/[^A-Za-z0-9._-]/g, "_");
  return s === "" || /^\.+$/.test(s) ? fallback : s;
}

function errorText(answer: Answer): string {
  const json = isObject(answer.json) ? answer.json : {};
  const value = isObject(json.value) ? json.value : {};
  for (const v of [json.error, json.message, value.message]) if (typeof v === "string" && v !== "") return v;
  return new TextDecoder().decode(answer.bytes).slice(0, ERROR_TEXT_MAX);
}

function ok(verb: string, extra: Record<string, unknown> = {}): VerbReply {
  return { ok: true, verb, exit_code: 0, error: null, ...extra };
}

function failed(verb: string, exitCode: number, error: string): VerbReply {
  return { ok: false, verb, exit_code: exitCode, error };
}

/**
 * Drives an iPhone through a Lusor WebDriverAgent runner reachable over HTTP,
 * for example `http://127.0.0.1:8100` forwarded with `iproxy 8100 8100`.
 */
export class WdaDriver implements DeviceDriver {
  readonly baseUrl: string;
  private readonly fetch: typeof fetch;
  private readonly timeoutMs: number;
  private readonly runner: string | undefined;

  constructor(baseUrl: string, readonly artifactDir: string, options: WdaDriverOptions = {}) {
    const trimmed = baseUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(trimmed)) throw new Error(`WdaDriver: base URL must start with http:// or https://, got '${baseUrl}'`);
    this.baseUrl = trimmed;
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.runner = options.runnerInstanceId;
  }

  private url(path: string): string {
    return this.runner === undefined ? `${this.baseUrl}${path}` : `${this.baseUrl}/runner/${encodeURIComponent(this.runner)}${path}`;
  }

  private async call(method: "GET" | "POST", path: string, body?: Body, signal?: AbortSignal, timeoutMs = this.timeoutMs): Promise<Call> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const headers: Record<string, string> = path === "/vision/screenshot" ? { Connection: "close" } : {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    try {
      const resp = await this.fetch(this.url(path), {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(this.runner !== undefined ? { redirect: "error" as const } : {}),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const bytes = new Uint8Array(await resp.arrayBuffer());
      if (this.runner !== undefined && resp.headers.get(RUNNER_INSTANCE_HEADER) !== this.runner) {
        const error = `runner_mismatch: ${this.baseUrl} did not answer as iPhone runner ${this.runner}, the one this run is bound to`;
        return { reached: true, answer: { status: 409, ok: false, bytes: new Uint8Array(), json: { error } } };
      }
      let json: unknown;
      if (!(resp.headers.get("content-type") ?? "").startsWith("image/")) {
        try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { json = undefined; }
      }
      return { reached: true, answer: { status: resp.status, ok: resp.ok, bytes, json } };
    } catch (err) {
      if (signal?.aborted) return { reached: false, error: "driver_unreachable: cancelled by the caller", timedOut: false };
      if (timeout.aborted) return { reached: false, error: `driver_unreachable: ${path} timed out after ${timeoutMs} ms`, timedOut: true };
      return { reached: false, error: `driver_unreachable: ${err instanceof Error ? err.message : String(err)}`, timedOut: false };
    }
  }

  private listTimeout(body: Body): number {
    return finite(body.idle_timeout_ms) ? Math.max(this.timeoutMs, body.idle_timeout_ms + IDLE_MARGIN_MS) : this.timeoutMs;
  }

  private wire(verb: string, p: Params, request: VerbRequest): Wire | undefined {
    const http = (path: string, body: Body, extra: Partial<Extract<Wire, { kind: "http" }>> = {}): Wire => ({ kind: "http", path, body, ...extra });
    const capture = (json: unknown) => ok(verb, { capture: json });
    switch (verb) {
      case "tap": {
        const at = rect(coord(p, "x"), coord(p, "y"));
        const holdMs = whole(p.hold_ms);
        if (holdMs !== undefined && holdMs > 0) return http("/gestures/longPress", { rect: at, duration_ms: holdMs });
        return http("/gestures/tap", { rect: at, count: Math.max(1, whole(p.count) ?? 1), long_press: p.long_press === true });
      }
      case "long_press":
      case "longpress": {
        const at = rect(coord(p, "x"), coord(p, "y"));
        return http("/gestures/longPress", { rect: at, duration_ms: whole(firstPresent(p, "hold_ms", "duration_ms", "durationMs")) ?? LONG_PRESS_DEFAULT_MS });
      }
      case "swipe":
        return http("/gestures/swipe", swipeBody(p));
      case "drag":
        return http("/gestures/drag", dragBody(p));
      case "type":
      case "type_secret": {
        const { path, body } = typeBody(verb, p, request.sessionId);
        return http(path, body);
      }
      case "set_value": {
        if (typeof p.value !== "string") throw missing("value");
        const at = explicitRect(p);
        if (at === undefined) throw missing("rect");
        return http("/inputs/set_value", { rect: at, value: p.value });
      }
      case "open_app":
      case "start_app":
      case "startapp":
        return http("/inputs/launch", { bundle_identifier: bundle(p) });
      case "kill":
      case "stop_app":
      case "stopapp":
        return http("/inputs/kill", { bundle_identifier: bundle(p) });
      case "key":
        return http("/inputs/key", { key: keyName(p) });
      case "home":
      case "back":
      case "recent":
      case "recents":
      case "app_switch":
      case "app_switcher":
        return http("/inputs/key", { key: KEY_VERBS[verb] });
      case "state":
      case "get_ui_state": {
        const body = stateFlag(p, "full") ? { full: true } : stateFlag(p, "both") ? { both: true } : {};
        return http("/state", typeof p.purpose === "string" && p.purpose !== "" ? { ...body, purpose: p.purpose } : body, { reply: capture });
      }
      case "screenshot": {
        const commandId = typeof p.command_id === "string" && p.command_id !== "" ? p.command_id : undefined;
        return {
          kind: "local",
          run: async (signal) => {
            const shot = await this.takeScreenshot({ sessionId: request.sessionId, commandId }, signal);
            if (!shot.answered) return { answered: true, reply: failed(verb, shot.status, shot.body) };
            return { answered: true, reply: ok(verb, { ...shot.reply }) };
          },
        };
      }
      case "device_clock":
        return http("/device/clock", {}, {
          reply: (json) => (isObject(json) ? ok(verb, { device_clock: json }) : failed(verb, 1, "device_clock: the driver answered without a clock")),
        });
      case "list_rows": {
        const body = listRowsBody(p);
        return http("/list/rows", body, { timeoutMs: this.listTimeout(body), reply: capture });
      }
      case "list_open": {
        const body = listOpenBody(p);
        return http("/list/open", body, { timeoutMs: this.listTimeout(body), reply: capture });
      }
      case "list_scroll_to": {
        const body = listScrollToBody(p);
        return http("/list/scroll_to", body, { timeoutMs: this.listTimeout(body), reply: capture });
      }
      case "nav_back": {
        const body = defined({ read: listRead(p), idle_timeout_ms: idleMs(p) });
        return http("/nav/back", body, { timeoutMs: this.listTimeout(body), reply: capture });
      }
      case "get_clipboard":
        return http("/wda/getPasteboard", { contentType: "plaintext" }, {
          reply: (json) => {
            const text = base64Text(isObject(json) ? json.value : undefined);
            return text === undefined ? failed(verb, 1, "get_clipboard: the driver answered an unreadable clipboard") : ok(verb, { capture: { text } });
          },
        });
      case "set_clipboard":
        if (typeof p.text !== "string") throw missing("text");
        return http("/wda/setPasteboard", { contentType: "plaintext", content: Buffer.from(p.text, "utf8").toString("base64") });
      case "foreground_app":
        return {
          kind: "local",
          run: async (signal) => {
            const app = await this.foregroundApp(signal);
            return { answered: true, reply: app ? ok(verb, { capture: app }) : failed(verb, 1, "foreground_app: unable to read foreground app") };
          },
        };
      case "list_apps":
        return {
          kind: "local",
          run: async () => ({
            answered: true,
            reply: failed(verb, 501, "unsupported_verb: list_apps is not supported directly over WebDriverAgent"),
            unsupported: true,
          }),
        };
      default:
        return undefined;
    }
  }

  async dispatch(request: VerbRequest, signal?: AbortSignal): Promise<VerbOutcome> {
    const verb = request.verb.trim().toLowerCase();
    let wire: Wire | undefined;
    try {
      wire = this.wire(verb, request.params ?? {}, request);
    } catch (err) {
      if (err instanceof Refusal) return { answered: true, reply: failed(verb, 1, err.message) };
      throw err;
    }
    if (!wire) return { answered: false, status: 501, error: `unknown verb '${request.verb}': the wda driver does not support it` };
    if (wire.kind === "local") return wire.run(signal);

    const call = await this.call("POST", wire.path, wire.body, signal, wire.timeoutMs);
    if (!call.reached) {
      return {
        answered: false,
        status: 503,
        error: call.error,
        failure: call.timedOut && (verb === "type" || verb === "type_secret") ? "timed_out" : "driver_unreachable",
      };
    }
    const { answer } = call;
    if (answer.ok) {
      return { answered: true, reply: wire.reply ? wire.reply(answer.json) : ok(verb, answer.json !== undefined ? { capture: answer.json } : {}) };
    }
    const refused = answer.status === 403 || answer.status === 404;
    if (verb === "device_clock" && refused) {
      return {
        answered: true,
        reply: failed(verb, answer.status, "unsupported_verb: device_clock (the iPhone driver predates its clock route)"),
        unsupported: true,
      };
    }
    const unsupported = refused && UNSUPPORTED_ON_REFUSAL.has(verb);
    return { answered: true, reply: failed(verb, answer.status, errorText(answer)), ...(unsupported ? { unsupported: true as const } : {}) };
  }

  private async state(signal?: AbortSignal, body: Body = {}): Promise<{ json: Record<string, unknown> } | { status: number; error: string }> {
    const call = await this.call("POST", "/state", body, signal);
    if (!call.reached) return { status: 503, error: call.error };
    if (!call.answer.ok) return { status: call.answer.status, error: errorText(call.answer) };
    return isObject(call.answer.json) ? { json: call.answer.json } : { status: 502, error: "the driver answered /state without JSON" };
  }

  async capture(_request: CaptureRequest, signal?: AbortSignal): Promise<CaptureOutcome> {
    const state = await this.state(signal);
    if (!("json" in state)) return { answered: false, status: state.status, error: state.error };
    const tree = state.json.a11y_tree;
    if (typeof tree !== "string") return { answered: true, reply: { error: "the driver answered /state without an a11y_tree" } };
    const context = isObject(state.json.device_context) ? state.json.device_context : {};
    const bounds = isObject(context.screen_bounds) ? context.screen_bounds : {};
    const { width, height } = bounds;
    const reply: CaptureReply = {
      snapshot_id: `wda-${randomUUID()}`,
      elements: tree,
      element_count: tree.split("\n").filter((line) => FRAME_LINE.test(line)).length,
    };
    if (finite(width) && finite(height) && width > 0 && height > 0) {
      Object.assign(reply, { screen_dimensions: `${width}x${height}`, screen_width: width, screen_height: height });
    }
    return { answered: true, reply };
  }

  async shell(): Promise<ShellOutcome> {
    return { answered: false, status: 501, error: "the wda driver runs no shell commands" };
  }

  private async screenshotPng(signal?: AbortSignal): Promise<{ png: Uint8Array } | { status: number; body: string }> {
    const call = await this.call("GET", "/vision/screenshot", undefined, signal);
    if (!call.reached) return { status: 503, body: call.error };
    if (!call.answer.ok) return { status: call.answer.status, body: errorText(call.answer) };
    if (!pngSize(call.answer.bytes)) return { status: 502, body: "screenshot: the driver answered no PNG" };
    return { png: call.answer.bytes };
  }

  async takeScreenshot(request: ScreenshotRequest, signal?: AbortSignal): Promise<ScreenshotOutcome> {
    const commandId = request.commandId ?? randomUUID();
    const shot = await this.screenshotPng(signal);
    if (!("png" in shot)) return { answered: false, status: shot.status, body: shot.body };
    try {
      const dir = join(this.artifactDir, "sessions", safeSegment(request.sessionId, "local"), "screenshots");
      const path = join(dir, `${safeSegment(commandId, randomUUID())}.png`);
      await ownerDir(dir, this.artifactDir);
      await writeOwnerFile(path, shot.png);
      return { answered: true, reply: { ok: true, command_id: commandId, capture: { path, mime_type: "image/png", bytes: shot.png.length, ...pngSize(shot.png) } } };
    } catch (err) {
      return { answered: false, status: 500, body: err instanceof Error ? err.message : String(err) };
    }
  }

  async latestScreenshot(): Promise<FrameOutcome> {
    return { answered: false, status: 501, body: "the wda driver keeps no latest screenshot" };
  }

  async streamFrame(_request: StreamFrameRequest, signal?: AbortSignal): Promise<FrameOutcome> {
    const shot = await this.screenshotPng(signal);
    if (!("png" in shot)) return { answered: false, status: shot.status, body: shot.body };
    const size = pngSize(shot.png);
    return { answered: true, reply: { data: new Uint8Array(shot.png), mimeType: "image/png", takenAtMs: Date.now(), ...(size ? { displaySize: size } : {}) } };
  }

  async deviceDetails(signal?: AbortSignal): Promise<DeviceDetails | null> {
    const call = await this.call("GET", "/status", undefined, signal);
    if (!call.reached || !call.answer.ok) return null;
    const value = isObject(call.answer.json) ? call.answer.json.value : undefined;
    const ios = isObject(value) && isObject(value.ios) ? value.ios : {};
    const bounds = isObject(ios.screen_bounds) ? ios.screen_bounds : {};
    const { width, height } = bounds;
    const screen = finite(width) && finite(height) && width > 0 && height > 0 ? { screen_bounds: { width, height } } : {};
    if (isObject(value) && isObject(value.lusor_settings)) {
      return { device_info: { platform: "ios", tap_gestures_ios: { count_max: 2, long_press: true }, swipe_catch_schema: 2, ...screen } };
    }
    return { device_info: { platform: "ios", ...screen } };
  }

  async vaultCapability(): Promise<VaultCapability | null> {
    return null;
  }

  async foregroundApp(signal?: AbortSignal): Promise<ForegroundApp | ForegroundAppUnsupported | null> {
    const state = await this.state(signal, { purpose: "passcode_check" });
    if (!("json" in state)) return null;
    const phone = isObject(state.json.phone_state) ? state.json.phone_state : {};
    const bundleId = phone.packageName;
    if (typeof bundleId !== "string" || bundleId === "") return null;
    return { bundleId, name: typeof phone.currentApp === "string" ? phone.currentApp : "" };
  }

  async openIntent(request: OpenIntentRequest, signal?: AbortSignal): Promise<OpenIntentOutcome> {
    const checked = validateOpenIntent(request);
    if (!checked.ok) return { answered: false, status: 400, error: `open_intent: ${checked.error}` };
    const { url, app, action, extras } = checked.value;
    if (action !== undefined || extras !== undefined) {
      return { answered: false, status: 400, error: "open_intent: action and extras open an Android intent; this phone is an iPhone" };
    }
    if (url === undefined) return { answered: false, status: 400, error: "open_intent: an iPhone needs a url" };
    if (app !== undefined) {
      // `app` names the package that MUST handle the address. The runner opens it with
      // whichever app the system has registered for the scheme, so it cannot honour that.
      return { answered: false, status: 501, error: "open_intent: an iPhone opens the address with the app the system registered for it; app names an Android package", unsupported: true };
    }
    const call = await this.call("POST", "/inputs/open_url", { url }, signal);
    if (!call.reached) return { answered: false, status: 503, error: call.error };
    const { answer } = call;
    if (answer.ok) return { answered: true, reply: { ok: true } };
    // 403 covers both a scheme this runner does not open and a runner too old to have
    // registered the route; the published contract calls both of those not_supported.
    if (answer.status === 403 || answer.status === 404) {
      return { answered: false, status: 501, error: errorText(answer), unsupported: true };
    }
    return { answered: false, status: answer.status, error: errorText(answer) };
  }

  async channelShell(): Promise<ChannelShellOutcome> {
    return { answered: false, status: 501, error: "the wda driver runs no shell commands" };
  }

  async clipboard(request: ClipboardRequest, signal?: AbortSignal): Promise<ClipboardOutcome> {
    const body = request.action === "get"
      ? { contentType: "plaintext" }
      : { contentType: "plaintext", content: Buffer.from(request.text, "utf8").toString("base64") };
    const call = await this.call("POST", request.action === "get" ? "/wda/getPasteboard" : "/wda/setPasteboard", body, signal);
    if (!call.reached) return { answered: false, status: 503, body: JSON.stringify({ reason: call.error }) };
    const { answer } = call;
    if (answer.status === 403 || answer.status === 404) return { answered: false, status: 501, body: JSON.stringify({ unsupported: "driver" }) };
    if (!answer.ok) return { answered: false, status: answer.status, body: JSON.stringify({ reason: errorText(answer) }) };
    if (request.action === "set") return { answered: true, reply: { ok: true } };
    const text = base64Text(isObject(answer.json) ? answer.json.value : undefined);
    if (text === undefined) return { answered: false, status: 502, body: JSON.stringify({ reason: "the driver answered an unreadable clipboard" }) };
    return { answered: true, reply: { text } };
  }

  private async unsupportedRecorder(): Promise<RecorderOutcome> {
    return { ok: false, status: 501, reply: { error: "recording is not supported by the wda driver" } };
  }

  stopRecording(): Promise<RecorderOutcome> {
    return this.unsupportedRecorder();
  }

  startRecording(): Promise<RecorderOutcome> {
    return this.unsupportedRecorder();
  }

  holdSavedFrames(): Promise<RecorderOutcome> {
    return this.unsupportedRecorder();
  }

  async readScreen(): Promise<ScreenReadOutcome> {
    return { answered: false, status: 501, body: "the wda driver has no screen reader" };
  }
}
