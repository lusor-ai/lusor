import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readClipboard, writeClipboard } from "../src/clipboard.js";
import { WdaDriver } from "../src/index.js";

type Sent = { method: string; path: string; headers: Record<string, string>; body: unknown };
type Route = (body: unknown) => Response | Promise<Response>;

const dir = mkdtempSync(join(tmpdir(), "lusor-wda-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let sent: Sent[] = [];
let routes: Record<string, Route> = {};
let savedTypingSpeed: string | undefined;
beforeEach(() => {
  sent = [];
  routes = {};
  savedTypingSpeed = process.env.LUSOR_IOS_TYPING_SPEED;
  delete process.env.LUSOR_IOS_TYPING_SPEED;
});
afterEach(() => {
  if (savedTypingSpeed === undefined) delete process.env.LUSOR_IOS_TYPING_SPEED;
  else process.env.LUSOR_IOS_TYPING_SPEED = savedTypingSpeed;
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  const key = `${init?.method ?? "GET"} ${url.pathname}`;
  sent.push({ method: init?.method ?? "GET", path: url.pathname, headers: { ...(init?.headers as Record<string, string>) }, body });
  const route = routes[key];
  return route ? route(body) : json({ message: "ok" });
}) as typeof fetch;

const driver = new WdaDriver("http://127.0.0.1:8100/", dir, { fetch: fakeFetch });
const send = (verb: string, params: Record<string, unknown> = {}) => driver.dispatch({ verb, params, sessionId: "s1" });

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe("WdaDriver construction", () => {
  test("trims trailing slashes and refuses a non-HTTP base URL", () => {
    expect(driver.baseUrl).toBe("http://127.0.0.1:8100");
    expect(() => new WdaDriver("127.0.0.1:8100", dir)).toThrow();
  });
});

describe("WdaDriver gestures", () => {
  test("sends a tap as a point rect", async () => {
    expect(await send("tap", { x: 120.7, y: 300 })).toMatchObject({ answered: true, reply: { ok: true, verb: "tap", exit_code: 0 } });
    expect(sent).toEqual([{ method: "POST", path: "/gestures/tap", headers: { "Content-Type": "application/json" }, body: { rect: "{{120,300},{0,0}}", count: 1, long_press: false } }]);
  });

  test("turns a tap with hold_ms > 0 into a long press and keeps hold_ms: 0 as a tap", async () => {
    await send("tap", { x: 10, y: 20, hold_ms: 0 });
    await send("tap", { x: 10, y: 20, hold_ms: 800 });
    await send("long_press", { x: 10, y: 20 });
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/gestures/tap", { rect: "{{10,20},{0,0}}", count: 1, long_press: false }],
      ["/gestures/longPress", { rect: "{{10,20},{0,0}}", duration_ms: 800 }],
      ["/gestures/longPress", { rect: "{{10,20},{0,0}}", duration_ms: 1000 }],
    ]);
  });

  test("sends a swipe with its direction, end point and catch", async () => {
    await send("swipe", { startX: 200, startY: 700, endX: 210, endY: 200, durationMs: 250, catch_after_ms: 40, catch_hold_ms: 150 });
    expect(sent[0]).toMatchObject({
      path: "/gestures/swipe",
      body: { rect: "{{200,700},{0,0}}", direction: "up", duration_ms: 250, end_x: 210, end_y: 200, catch_after_ms: 40, catch_hold_ms: 150 },
    });
  });

  test("keeps the driver's JSON answer as the capture", async () => {
    routes["POST /gestures/swipe"] = () => json({ catch_check_ms: 42 });
    expect(await send("swipe", { x1: 0, y1: 700, x2: 0, y2: 200 })).toMatchObject({ reply: { ok: true, capture: { catch_check_ms: 42 } } });
    routes["POST /inputs/set_value"] = () => json({ value: "PM" });
    expect(await send("set_value", { value: "PM", rect: "{{10,20},{30,40}}" })).toMatchObject({ reply: { ok: true, capture: { value: "PM" } } });
  });

  test("refuses out-of-range swipe timings without calling the driver", async () => {
    const swipe = { x1: 0, y1: 0, x2: 0, y2: 100 };
    expect(await send("swipe", { ...swipe, hold_ms: 2001 })).toMatchObject({ answered: true, reply: { ok: false, exit_code: 1, error: expect.stringContaining("invalid_param: hold_ms") } });
    expect(await send("swipe", { ...swipe, catch_hold_ms: 50 })).toMatchObject({ reply: { error: expect.stringContaining("invalid_param: catch_hold_ms") } });
    expect(await send("swipe", { ...swipe, duration_ms: 5000, hold_ms: 2000, catch_after_ms: 0 })).toMatchObject({ reply: { error: expect.stringContaining("within 7000 ms") } });
    expect(await send("swipe", { x1: 0, y1: 0 })).toMatchObject({ reply: { error: "missing_param: x2" } });
    expect(sent).toEqual([]);
  });

  test("sends a drag from its start point", async () => {
    await send("drag", { start_x: 5, start_y: 6, end_x: 50, end_y: 60, press_ms: 400 });
    expect(sent[0]).toMatchObject({ path: "/gestures/drag", body: { rect: "{{5,6},{0,0}}", end_x: 50, end_y: 60, press_ms: 400 } });
  });
});

describe("WdaDriver inputs", () => {
  test("types into a target's bounds and routes secrets to the secret route", async () => {
    await send("type", { text: "hello", clear: true, target: { bounds: { left: 10, top: 20, right: 110, bottom: 60 } } });
    await send("type", { text: "open sesame", secret: "TRUE", expect_bundle_id: "com.example.app" });
    await send("type_secret", { text: "hunter2" });
    await driver.dispatch({ verb: "type", params: { text: "pin", secret: true, session_id: " s2 " } });
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/inputs/type", { rect: "{{10,20},{100,40}}", text: "hello", clear: true, typing_speed: 700 }],
      ["/inputs/secret", { rect: "", text: "open sesame", clear: false, expect_bundle_id: "com.example.app", session_id: "s1" }],
      ["/inputs/secret", { rect: "", text: "hunter2", clear: false, session_id: "s1" }],
      ["/inputs/secret", { rect: "", text: "pin", clear: false, session_id: "s2" }],
    ]);
  });

  test("honours explicit typing_speed, clamps above 2000, and omits on 0 or secrets", async () => {
    await send("type", { text: "a", typing_speed: 300 });
    await send("type", { text: "b", typing_speed: 5000 });
    await send("type", { text: "c", typing_speed: 0 });
    await send("type", { text: "s1", secret: true, typing_speed: 300 });
    await send("type_secret", { text: "s2", typing_speed: 300 });
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/inputs/type", { rect: "", text: "a", clear: false, typing_speed: 300 }],
      ["/inputs/type", { rect: "", text: "b", clear: false, typing_speed: 2000 }],
      ["/inputs/type", { rect: "", text: "c", clear: false }],
      ["/inputs/secret", { rect: "", text: "s1", clear: false, session_id: "s1" }],
      ["/inputs/secret", { rect: "", text: "s2", clear: false, session_id: "s1" }],
    ]);
  });

  test("reads LUSOR_IOS_TYPING_SPEED env overrides with clamping and fallback", async () => {
    const prev = process.env.LUSOR_IOS_TYPING_SPEED;
    try {
      for (const offValue of ["off", "0", "FALSE"]) {
        process.env.LUSOR_IOS_TYPING_SPEED = offValue;
        await send("type", { text: offValue });
      }
      process.env.LUSOR_IOS_TYPING_SPEED = "450";
      await send("type", { text: "custom" });
      process.env.LUSOR_IOS_TYPING_SPEED = "5000";
      await send("type", { text: "clamped" });
      for (const invalidValue of ["bogus", "-10", "300ms"]) {
        process.env.LUSOR_IOS_TYPING_SPEED = invalidValue;
        await send("type", { text: invalidValue });
      }
    } finally {
      if (prev === undefined) delete process.env.LUSOR_IOS_TYPING_SPEED;
      else process.env.LUSOR_IOS_TYPING_SPEED = prev;
    }
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/inputs/type", { rect: "", text: "off", clear: false }],
      ["/inputs/type", { rect: "", text: "0", clear: false }],
      ["/inputs/type", { rect: "", text: "FALSE", clear: false }],
      ["/inputs/type", { rect: "", text: "custom", clear: false, typing_speed: 450 }],
      ["/inputs/type", { rect: "", text: "clamped", clear: false, typing_speed: 2000 }],
      ["/inputs/type", { rect: "", text: "bogus", clear: false, typing_speed: 700 }],
      ["/inputs/type", { rect: "", text: "-10", clear: false, typing_speed: 700 }],
      ["/inputs/type", { rect: "", text: "300ms", clear: false, typing_speed: 700 }],
    ]);
  });

  test("refuses a secret write without a session id and never types it in the clear", async () => {
    const refused = { answered: true, reply: { ok: false, exit_code: 1, error: "missing_param: session_id" } };
    expect(await driver.dispatch({ verb: "type_secret", params: { text: "hunter2" } })).toMatchObject(refused);
    expect(await driver.dispatch({ verb: "type", params: { text: "hunter2", secret: true }, sessionId: " " })).toMatchObject(refused);
    expect(sent).toEqual([]);
  });

  test("opens an app on the launch route and kills by bundle id", async () => {
    await send("open_app", { package: "com.apple.Preferences" });
    await send("kill", { bundle: "com.apple.Preferences" });
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/inputs/launch", { bundle_identifier: "com.apple.Preferences" }],
      ["/inputs/kill", { bundle_identifier: "com.apple.Preferences" }],
    ]);
  });

  test("maps key names, Android key codes and key verbs", async () => {
    await send("key", { key: " Return " });
    await send("key", { keyCode: 67 });
    await send("recents");
    expect(sent.map((s) => s.body)).toEqual([{ key: "enter" }, { key: "backspace" }, { key: "app_switcher" }]);
    expect(await send("key", { keyCode: 24 })).toMatchObject({ reply: { ok: false, error: expect.stringContaining("invalid_key:") } });
    expect(sent).toHaveLength(3);
  });

  test("answers 501 for a verb it does not know", async () => {
    expect(await send("shell", { command: "reboot" })).toMatchObject({ answered: false, status: 501 });
    expect(sent).toEqual([]);
  });
});

describe("WdaDriver reads", () => {
  const state = {
    a11y_tree: "[1] Button \"General\" {{0,100},{390,44}}\n[2] StaticText \"About\" {{16,160},{200,20}}\nno frame here",
    phone_state: { packageName: "com.apple.Preferences", currentApp: "Settings" },
    device_context: { screen_bounds: { width: 390, height: 844 } },
  };

  test("returns the state reply as the capture and honours full", async () => {
    routes["POST /state"] = () => json(state);
    expect(await send("get_ui_state", { options: { full: true } })).toMatchObject({ answered: true, reply: { ok: true, capture: state } });
    expect(sent[0]!.body).toEqual({ full: true });
  });

  test("captures the tree with its element count and screen size", async () => {
    routes["POST /state"] = () => json(state);
    const out = await driver.capture({ captureType: "get_ui_state" });
    expect(out).toMatchObject({ answered: true, reply: { elements: state.a11y_tree, element_count: 2, screen_dimensions: "390x844", screen_width: 390, screen_height: 844 } });
    expect(await driver.foregroundApp()).toEqual({ bundleId: "com.apple.Preferences", name: "Settings" });
  });

  test("lifts the device clock and reports an older driver as unsupported", async () => {
    const clock = { epoch_ms: 1, local: "1970-01-01T00:00:00+00:00", tz: "UTC", utc_offset_minutes: 0 };
    routes["POST /device/clock"] = () => json(clock);
    expect(await send("device_clock")).toMatchObject({ answered: true, reply: { ok: true, device_clock: clock } });
    routes["POST /device/clock"] = () => json({ error: "not found" }, 404);
    expect(await send("device_clock")).toMatchObject({ answered: true, unsupported: true, reply: { ok: false, exit_code: 404 } });
  });

  test("validates list verbs and sends only the keys given", async () => {
    expect(await send("list_rows", { scroll: "sideways" })).toMatchObject({ reply: { error: expect.stringContaining("invalid_param: scroll") } });
    expect(await send("list_rows", { velocity: 100 })).toMatchObject({ reply: { error: expect.stringContaining("invalid_param: velocity") } });
    expect(await send("list_scroll_to", { index: 2 })).toMatchObject({ reply: { error: "missing_param: expect_identifier or expect_texts" } });
    expect(sent).toEqual([]);
    routes["POST /list/rows"] = () => json({ rows: [] });
    expect(await send("list_rows", { scroll: "down", distance: 0.8, idle_timeout_ms: 2000 })).toMatchObject({ reply: { ok: true, capture: { rows: [] } } });
    await send("list_open", { index: 3, expect_texts: ["Wi-Fi"], read: "both" });
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ["/list/rows", { scroll: "down", distance: 0.8, idle_timeout_ms: 2000 }],
      ["/list/open", { index: 3, expect_texts: ["Wi-Fi"], read: "both" }],
    ]);
  });

  test("advertises gestures only for a runner that reports its settings", async () => {
    routes["GET /status"] = () => json({ value: { ready: true, lusor_settings: { version: 0 } } });
    expect(await driver.deviceDetails()).toEqual({ device_info: { platform: "ios", tap_gestures_ios: { count_max: 2, long_press: true }, swipe_catch_schema: 2 } });
    routes["GET /status"] = () => json({ value: { ready: true } });
    expect(await driver.deviceDetails()).toEqual({ device_info: { platform: "ios" } });
    routes["GET /status"] = () => json({}, 500);
    expect(await driver.deviceDetails()).toBeNull();
  });

  test("saves a screenshot over a fresh connection", async () => {
    routes["GET /vision/screenshot"] = () => new Response(png(1170, 2532), { headers: { "content-type": "image/png" } });
    const out = await driver.takeScreenshot({ sessionId: "s1", commandId: "c1" });
    expect(out).toMatchObject({ answered: true, reply: { ok: true, command_id: "c1", capture: { mime_type: "image/png", width: 1170, height: 2532 } } });
    expect(sent[0]!.headers).toEqual({ Connection: "close" });
    const path = (out as { reply: { capture: { path: string } } }).reply.capture.path;
    expect(path).toBe(join(dir, "sessions", "s1", "screenshots", "c1.png"));
    expect(existsSync(path) && readFileSync(path).length).toBe(33);
  });
});

describe("WdaDriver failures", () => {
  test("passes the driver's error through and marks a refused optional route unsupported", async () => {
    routes["POST /inputs/set_value"] = () => json({ error: "denied_by_policy: route not allowed" }, 403);
    expect(await send("set_value", { value: "PM", rect: "{{10,20},{30,40}}" })).toEqual({
      answered: true,
      reply: { ok: false, verb: "set_value", exit_code: 403, error: "denied_by_policy: route not allowed" },
      unsupported: true,
    });
    routes["POST /gestures/tap"] = () => json({ value: { message: "no_app: no foreground application" } }, 400);
    expect(await send("tap", { x: 1, y: 2 })).toEqual({ answered: true, reply: { ok: false, verb: "tap", exit_code: 400, error: "no_app: no foreground application" } });
  });

  test("reports an unreachable driver and a timed-out type or type_secret", async () => {
    const down = new WdaDriver("http://127.0.0.1:1", dir, { fetch: (async () => { throw new TypeError("connection refused"); }) as unknown as typeof fetch });
    expect(await down.dispatch({ verb: "home", params: {} })).toEqual({ answered: false, status: 503, error: "driver_unreachable: connection refused", failure: "driver_unreachable" });
    const hung = (async (_: unknown, init?: RequestInit) => new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
    const slow = new WdaDriver("http://127.0.0.1:1", dir, { fetch: hung, timeoutMs: 20 });
    expect(await slow.dispatch({ verb: "type", params: { text: "hi" } })).toMatchObject({ answered: false, status: 503, failure: "timed_out" });
    expect(await slow.dispatch({ verb: "type_secret", params: { text: "hunter2" }, sessionId: "s1" })).toMatchObject({ answered: false, status: 503, failure: "timed_out" });
  });
});

describe("WdaDriver clipboard", () => {
  test("reads and writes UTF-8 text as base64", async () => {
    routes["POST /wda/getPasteboard"] = () => json({ value: Buffer.from("héllo ✓", "utf8").toString("base64") });
    expect(await readClipboard({ driver, platform: "ios" })).toEqual({ ok: true, text: "héllo ✓" });
    expect(await writeClipboard({ driver, platform: "ios", text: "héllo ✓" })).toEqual({ ok: true });
    expect(sent.map((s) => s.body)).toEqual([
      { contentType: "plaintext" },
      { contentType: "plaintext", content: Buffer.from("héllo ✓", "utf8").toString("base64") },
    ]);
  });

  test("answers not_supported for a runner without the clipboard routes", async () => {
    routes["POST /wda/getPasteboard"] = () => json({ error: "not found" }, 404);
    expect(await readClipboard({ driver, platform: "ios" })).toMatchObject({ ok: false, code: "not_supported" });
  });
});

describe("WdaDriver openIntent", () => {
  test("posts http and https URLs to /inputs/open_url", async () => {
    routes["POST /inputs/open_url"] = () => json({ ok: true });
    expect(await driver.openIntent({ url: "http://example.com/path?a=1" })).toEqual({ answered: true, reply: { ok: true } });
    expect(await driver.openIntent({ url: "https://example.com/welcome" })).toEqual({ answered: true, reply: { ok: true } });
    expect(sent.map((s) => [s.method, s.path, s.body])).toEqual([
      ["POST", "/inputs/open_url", { url: "http://example.com/path?a=1" }],
      ["POST", "/inputs/open_url", { url: "https://example.com/welcome" }],
    ]);
  });

  test("rejects invalid URLs, missing url, action, and extras with 400 and zero HTTP calls", async () => {
    for (const invalidUrl of ["javascript:alert(1)", "file:///etc/passwd", "data:text/plain,hi", "not-a-url", "https://", "https://user:pass@example.com"]) {
      expect(await driver.openIntent({ url: invalidUrl })).toMatchObject({ answered: false, status: 400, error: expect.stringContaining("open_intent:") });
    }
    expect(await driver.openIntent({})).toMatchObject({ answered: false, status: 400, error: expect.stringContaining("open_intent:") });
    expect(await driver.openIntent({ action: "android.settings.WIFI_SETTINGS" })).toMatchObject({ answered: false, status: 400, error: expect.stringContaining("open_intent:") });
    expect(await driver.openIntent({ url: "https://example.com", action: "android.intent.action.VIEW" })).toMatchObject({ answered: false, status: 400, error: expect.stringContaining("open_intent:") });
    expect(await driver.openIntent({ url: "https://example.com", extras: { key: "value" } })).toMatchObject({ answered: false, status: 400, error: expect.stringContaining("open_intent:") });
    expect(sent).toEqual([]);
  });

  test("returns 501 unsupported for app pinning with zero HTTP calls", async () => {
    expect(await driver.openIntent({ url: "https://example.com", app: "com.example.browser" })).toMatchObject({
      answered: false,
      status: 501,
      unsupported: true,
      error: expect.stringContaining("open_intent:"),
    });
    expect(sent).toEqual([]);
  });

  test("maps runner 403 and 404 responses to 501 unsupported", async () => {
    routes["POST /inputs/open_url"] = () => json({ error: "scheme_not_allowed: tel" }, 403);
    expect(await driver.openIntent({ url: "tel:+15551234567" })).toEqual({
      answered: false,
      status: 501,
      unsupported: true,
      error: "scheme_not_allowed: tel",
    });

    routes["POST /inputs/open_url"] = () => json({ error: "route not found" }, 404);
    expect(await driver.openIntent({ url: "https://example.com" })).toEqual({
      answered: false,
      status: 501,
      unsupported: true,
      error: "route not found",
    });
  });

  test("preserves runner 400 errors and maps unreachable runner to 503", async () => {
    routes["POST /inputs/open_url"] = () => json({ error: "invalid_url: bad host" }, 400);
    expect(await driver.openIntent({ url: "https://example.com" })).toEqual({
      answered: false,
      status: 400,
      error: "invalid_url: bad host",
    });

    const down = new WdaDriver("http://127.0.0.1:1", dir, {
      fetch: (async () => { throw new TypeError("connection refused"); }) as unknown as typeof fetch,
    });
    expect(await down.openIntent({ url: "https://example.com" })).toEqual({
      answered: false,
      status: 503,
      error: "driver_unreachable: connection refused",
    });
  });
});
