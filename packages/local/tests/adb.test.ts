import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readClipboard, writeClipboard } from "../src/clipboard.js";
import {
  ANDROID_PERMISSION_PROMPT_PACKAGES,
  androidPermissionPromptTypeError,
  isAndroidPermissionPrompt,
} from "../src/index.js";
import type { ClipboardOutcome, OpenIntentOutcome, OpenIntentRequest } from "../src/device-driver.js";
import { AdbDriver, parseAndroidWindowLockState } from "../src/drivers/adb.js";
import { CLIP_HELPER_CLASS, CLIP_HELPER_DEX_SHA256 } from "../src/drivers/android-clip-helper/clip-helper-dex.js";
import { activeWindowXml, parseUiautomatorXml, uiautomatorRotation } from "../src/drivers/uiautomator.js";
import { CLIPBOARD_MAX_BYTES } from "../src/shortcuts.js";

const dir = mkdtempSync(join(tmpdir(), "lusor-adb-"));
const readArgvLog = (logPath: string): string[][] =>
  existsSync(logPath)
    ? readFileSync(logPath, "utf8").split("--\n").filter(Boolean).map((c) => c.trimEnd().split("\n"))
    : [];

function argvLogScript(scriptBody = ""): string {
  const lines = [
    "#!/bin/sh",
    'while ! ( set -C; exec > "$0.lock" ) 2>/dev/null; do :; done',
    `trap 'trap - EXIT INT TERM; rm -f "$0.lock"; exit 130' INT`,
    `trap 'trap - EXIT INT TERM; rm -f "$0.lock"; exit 143' TERM`,
    `trap 'rm -f "$0.lock"' EXIT`,
    `{ for a in "$@"; do printf '%s\\n' "$a"; done; printf '%s\\n' "--"; } >> "$0.log"`,
    'rm -f "$0.lock"',
    "trap - EXIT INT TERM",
  ];
  if (scriptBody) lines.push(scriptBody);
  return `${lines.join("\n")}\n`;
}

function makeArgvAdbStub(name: string, scriptBody: string): { driver: AdbDriver; readCalls: () => string[][] } {
  const bin = join(dir, name);
  const logPath = `${bin}.log`;
  writeFileSync(bin, argvLogScript(scriptBody), { mode: 0o755 });
  return { driver: new AdbDriver("emulator-5554", dir, bin), readCalls: () => readArgvLog(logPath) };
}

const fakeAdb = join(dir, "adb");
const log = `${fakeAdb}.log`;
writeFileSync(fakeAdb, argvLogScript());
chmodSync(fakeAdb, 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const driver = new AdbDriver("emulator-5554", dir, fakeAdb);
const send = (verb: string, params: Record<string, unknown>) => driver.dispatch({ verb, params });
const calls = (): string[][] => readArgvLog(log);

beforeEach(() => rmSync(log, { force: true }));

describe("AdbDriver Chrome CDP forwarding", () => {
  test("rejects invalid ports before invoking adb", async () => {
    const stub = makeArgvAdbStub("adb-invalid-cdp-port", "");
    for (const port of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 65_536, Number.MAX_SAFE_INTEGER + 1]) {
      const outcome = await stub.driver.openBrowserCdp(undefined, port);
      expect(outcome).toMatchObject({
        answered: false,
        status: 400,
        error: "browser: --port must be an integer from 1 to 65535",
      });
    }
    expect(stub.readCalls()).toEqual([]);
  });

  test("accepts both valid port boundaries", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(
      async () => new Response(JSON.stringify({
        webSocketDebuggerUrl: "ws://localhost:9222/devtools/browser/test",
      }), { headers: { "content-type": "application/json" } }),
      { preconnect: originalFetch.preconnect },
    );
    try {
      for (const port of [1, 65_535]) {
        const stub = makeArgvAdbStub(
          `adb-cdp-boundary-${port}`,
          `if [ "$3" = "forward" ] && [ "$4" = "--no-rebind" ]; then
  exit 0
fi
if [ "$3" = "forward" ] && [ "$4" = "--remove" ]; then
  exit 0
fi`,
        );
        const outcome = await stub.driver.openBrowserCdp(undefined, port);
        expect(outcome).toMatchObject({
          answered: true,
          handle: { port, endpointUrl: `http://127.0.0.1:${port}` },
        });
        if (!outcome.answered) throw new Error("expected CDP endpoint");
        await outcome.handle.close();
        expect(stub.readCalls()[0]).toEqual([
          "-s",
          "emulator-5554",
          "forward",
          "--no-rebind",
          `tcp:${port}`,
          "localabstract:chrome_devtools_remote",
        ]);
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("keeps the ephemeral-port behavior when no port is requested", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(
      async () => new Response(JSON.stringify({
        webSocketDebuggerUrl: "ws://localhost:9222/devtools/browser/test",
      }), { headers: { "content-type": "application/json" } }),
      { preconnect: originalFetch.preconnect },
    );
    try {
      const stub = makeArgvAdbStub(
        "adb-default-cdp-port",
        `if [ "$3" = "forward" ] && [ "$4" = "tcp:0" ]; then
  printf '41234\\n'
  exit 0
fi
if [ "$3" = "forward" ] && [ "$4" = "--remove" ]; then
  exit 0
fi`,
      );
      const outcome = await stub.driver.openBrowserCdp();
      expect(outcome).toMatchObject({
        answered: true,
        handle: { port: 41234, endpointUrl: "http://127.0.0.1:41234" },
      });
      if (!outcome.answered) throw new Error("expected CDP endpoint");
      await outcome.handle.close();
      expect(stub.readCalls()[0]).toEqual([
        "-s",
        "emulator-5554",
        "forward",
        "tcp:0",
        "localabstract:chrome_devtools_remote",
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("removes the ADB forward when the connection probe is aborted", async () => {
    const originalFetch = globalThis.fetch;
    const controller = new AbortController();
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    globalThis.fetch = Object.assign(
      (_input: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) throw new Error("expected an abort signal");
        markStarted?.();
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
      { preconnect: originalFetch.preconnect },
    );
    try {
      const stub = makeArgvAdbStub(
        "adb-aborted-cdp-probe",
        `if [ "$3" = "forward" ] && [ "$4" = "tcp:0" ]; then
  printf '41234\\n'
  exit 0
fi
if [ "$3" = "forward" ] && [ "$4" = "--remove" ]; then
  exit 0
fi`,
      );
      const opening = stub.driver.openBrowserCdp(controller.signal);
      await started;
      controller.abort();
      const outcome = await opening;
      expect(outcome).toMatchObject({ answered: false, status: 503 });
      expect(stub.readCalls()).toContainEqual([
        "-s",
        "emulator-5554",
        "forward",
        "--remove",
        "tcp:41234",
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("accepts fixed-port forwarding when adb prints no port and removes it on close", async () => {
    const { server, port } = await listenOnEphemeralPort();
    try {
      const stub = makeArgvAdbStub(
        "adb-fixed-cdp",
        `if [ "$3" = "forward" ] && [ "$4" = "--no-rebind" ]; then
  exit 0
fi
if [ "$3" = "forward" ] && [ "$4" = "--remove" ]; then
  exit 0
fi`,
      );
      const outcome = await stub.driver.openBrowserCdp(undefined, port);
      expect(outcome).toMatchObject({
        answered: true,
        handle: { port, endpointUrl: `http://127.0.0.1:${port}` },
      });
      if (!outcome.answered) throw new Error("expected CDP endpoint");
      await outcome.handle.close();
      expect(stub.readCalls()).toContainEqual([
        "-s",
        "emulator-5554",
        "forward",
        "--remove",
        `tcp:${port}`,
      ]);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  test("does not remove an existing fixed forward when no-rebind refuses the occupied port", async () => {
    const stub = makeArgvAdbStub(
      "adb-occupied-cdp",
      `if [ "$3" = "forward" ] && [ "$4" = "--no-rebind" ]; then
  printf 'cannot rebind existing tunnel\\n' >&2
  exit 1
fi`,
    );
    const outcome = await stub.driver.openBrowserCdp(undefined, 9222);
    expect(outcome).toMatchObject({ answered: false, status: 503 });
    expect(outcome.answered ? "" : outcome.error).toContain("adb forward failed");
    expect(stub.readCalls()).not.toContainEqual([
      "-s",
      "emulator-5554",
      "forward",
      "--remove",
      "tcp:9222",
    ]);
  });
});

async function listenOnEphemeralPort(): Promise<{ server: Server; port: number }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ webSocketDebuggerUrl: "ws://localhost:9222/devtools/browser/test" }));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("missing local test server address");
  }
  return { server, port: address.port };
}

describe("AdbDriver input", () => {
  test("a focused append moves to the end of the whole field without tapping it again", async () => {
    const { driver, readCalls } = makeArgvAdbStub("append", 'if [ "$4" = getprop ]; then echo 33; fi');
    const target = { bounds: { left: 32, top: 208, right: 688, bottom: 296 } };
    const result = await driver.dispatch({ verb: "type", params: { target, text: " draft", clear: false, append_at_end: true } });
    expect(result).toMatchObject({ answered: true, reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keycombination", "113", "123"],
      ["text", "%sdraft"],
    ]);
  });

  test.each(["32", "unknown"])("does not type when Ctrl+End is unreliable on SDK %s", async (sdk) => {
    const { driver, readCalls } = makeArgvAdbStub("append-" + sdk, `if [ "$4" = getprop ]; then echo ${sdk}; fi`);
    const result = await driver.dispatch({ verb: "type", params: { text: "draft", clear: false, append_at_end: true } });
    expect(result).toMatchObject({ answered: false, unsupported: true, error: expect.stringContaining("clear: true") });
    expect(readCalls().filter((c) => c[3] === "input")).toEqual([]);
  });

  test.each([
    { name: "nonzero exit", first: "echo 33; exit 1" },
    { name: "invalid output", first: "echo 33broken" },
  ])("retries a transient SDK probe failure and caches the valid result, $name", async ({ name, first }) => {
    const { driver, readCalls } = makeArgvAdbStub("append-" + name, `
if [ "$4" = getprop ]; then
  if [ ! -f "$0.probed" ]; then
    touch "$0.probed"
    ${first}
  else
    echo 33
  fi
fi`);
    const append = () => driver.dispatch({ verb: "type", params: { text: "draft", clear: false, append_at_end: true } });
    expect(await append()).toMatchObject({ answered: false, unsupported: true });
    expect(readCalls().filter((c) => c[3] === "input")).toEqual([]);
    expect(await append()).toMatchObject({ reply: { ok: true } });
    expect(await append()).toMatchObject({ reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "getprop")).toHaveLength(2);
  });

  test("keeps long ASCII appends marked secret off the clipboard", async () => {
    const { driver, readCalls } = makeArgvAdbStub("append-sensitive", 'if [ "$4" = getprop ]; then echo 33; fi');
    const text = "abcdefghijklmnopqrstuvwxyz";
    const params = { text, clear: false, append_at_end: true, secret: true };
    expect(await driver.dispatch({ verb: "type", params })).toMatchObject({ reply: { ok: true } });
    expect(readCalls().map((c) => c.slice(3))).toEqual([
      ["getprop", "ro.build.version.sdk"],
      ["input", "keycombination", "113", "123"],
      ["input", "text", "abcdefghijkl"],
      ["input", "text", "mnopqrstuvwx"],
      ["input", "text", "yz"],
    ]);
  });

  test("does not type if positioning the cursor fails", async () => {
    const { driver, readCalls } = makeArgvAdbStub("append-error", 'if [ "$4" = getprop ]; then echo 33; else exit 1; fi');
    const result = await driver.dispatch({ verb: "type", params: { text: "draft", clear: false, append_at_end: true } });
    expect(result).toMatchObject({ answered: true, reply: { ok: false } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c[4])).toEqual(["keycombination"]);
  });

  const DELETE_ALL = ["keyevent", ...Array<string>(200).fill("67")];

  test.each(["31", "32"])("clearing a field on Android 12/12L (API %s) never invokes keycombination", async (sdk) => {
    const { driver, readCalls } = makeArgvAdbStub("clear-api-" + sdk, `if [ "$4" = getprop ]; then echo ${sdk}; fi`);
    expect(await driver.dispatch({ verb: "clear", params: {} })).toMatchObject({ answered: true, reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keyevent", "123"],
      DELETE_ALL,
    ]);
  });

  test("clearing a field on Android 13+ selects all with Ctrl+A and deletes once", async () => {
    const { driver, readCalls } = makeArgvAdbStub("clear-api-33", 'if [ "$4" = getprop ]; then echo 33; fi');
    expect(await driver.dispatch({ verb: "clear", params: {} })).toMatchObject({ answered: true, reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keycombination", "113", "29"],
      ["keyevent", "67"],
    ]);
  });

  test("clearing a field falls back to 200 deletes when Ctrl+A is rejected", async () => {
    const { driver, readCalls } = makeArgvAdbStub(
      "clear-combo-rejected",
      'if [ "$4" = getprop ]; then echo 33; fi\nif [ "$4" = input ] && [ "$5" = keycombination ]; then exit 1; fi',
    );
    expect(await driver.dispatch({ verb: "clear", params: {} })).toMatchObject({ answered: true, reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keycombination", "113", "29"],
      ["keyevent", "123"],
      DELETE_ALL,
    ]);
  });

  test("clearing a field still tries Ctrl+A when the SDK level cannot be read", async () => {
    const { driver, readCalls } = makeArgvAdbStub("clear-no-sdk", 'if [ "$4" = getprop ]; then exit 1; fi');
    expect(await driver.dispatch({ verb: "clear", params: {} })).toMatchObject({ answered: true, reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keycombination", "113", "29"],
      ["keyevent", "67"],
    ]);
  });

  // The SDK probe gets the driver's own 15 s per-call timeout, so this waits for it on purpose:
  // a wedged getprop must not cost the caller the clear it asked for.
  test("clearing a field still tries Ctrl+A when the SDK probe never answers", async () => {
    const { driver, readCalls } = makeArgvAdbStub("clear-sdk-hangs", 'if [ "$4" = getprop ]; then exec sleep 60; fi');
    expect(await driver.dispatch({ verb: "clear", params: {} })).toMatchObject({ answered: true, reply: { ok: true } });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keycombination", "113", "29"],
      ["keyevent", "67"],
    ]);
  }, 30_000);

  test("a type with clear: true on Android 12 empties the field before typing", async () => {
    const { driver, readCalls } = makeArgvAdbStub("clear-type-api-31", 'if [ "$4" = getprop ]; then echo 31; fi');
    expect(await driver.dispatch({ verb: "type", params: { text: "draft", clear: true } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls().filter((c) => c[3] === "input").map((c) => c.slice(4))).toEqual([
      ["keyevent", "123"],
      DELETE_ALL,
      ["text", "draft"],
    ]);
  });

  test("a targeted retype after clearing still focuses the field without moving to the end", async () => {
    const target = { bounds: { left: 32, top: 208, right: 688, bottom: 296 } };
    expect(await send("type", { target, text: "draft", clear: false })).toMatchObject({ reply: { ok: true } });
    expect(calls().map((c) => c.slice(3))).toEqual([
      ["input", "tap", "360", "252"],
      ["input", "text", "draft"],
    ]);
  });

  test("refuses NUL bytes before running adb", async () => {
    const out = await send("type", { text: "pass\0word", clear: true, target: { bounds: { left: 0, top: 0, right: 10, bottom: 10 } } });
    expect(out).toMatchObject({ answered: true, reply: { ok: false, error: "type: text may not contain NUL bytes" } });
    expect(calls()).toEqual([]);
  });

  test("refuses tab characters before running adb across type, type_secret, targeted fill, long ASCII, and Unicode", async () => {
    const target = { bounds: { left: 32, top: 208, right: 688, bottom: 296 } };
    const cases: Array<{ verb: "type" | "type_secret"; params: Record<string, unknown> }> = [
      { verb: "type", params: { text: "a\tb c", clear: true, target } },
      { verb: "type", params: { text: "a\tb", clear: false, append_at_end: true, target } },
      { verb: "type", params: { text: "longer_than_twelve\tchars", clear: true } },
      { verb: "type", params: { text: "caf\u00e9\tlatte" } },
      { verb: "type", params: { text: "secret_flag\t123456", secret: true, clear: true, target } },
      { verb: "type_secret", params: { text: "secret_verb\t123456", clear: true, target } },
    ];
    for (const { verb, params } of cases) {
      const out = await send(verb, params);
      expect(out).toEqual({
        answered: true,
        reply: {
          ok: false,
          verb,
          exit_code: 1,
          error: `${verb}: text may not contain tab characters (\\t) because Tab moves focus out of the field; use key/press "tab" instead`,
        },
      });
    }
    expect(calls()).toEqual([]);
  });

  test("passes shell metacharacters as one escaped argument", async () => {
    const out = await send("type", { text: "a;b $(id)" });
    expect(out).toMatchObject({ answered: true, reply: { ok: true } });
    expect(calls()).toEqual([["-s", "emulator-5554", "shell", "input", "text", "a\\;b%s\\$\\(id\\)"]]);
  });

  test("keeps a literal %s apart from a typed space", async () => {
    await send("type", { text: "50%s" });
    expect(calls().map((c) => c.at(-1))).toEqual(["50\\%", "s"]);
  });

  test("sends a tap as fixed arguments", async () => {
    await send("tap", { x: 540.4, y: 1200 });
    expect(calls()).toEqual([["-s", "emulator-5554", "shell", "input", "tap", "540", "1200"]]);
  });

  test("refuses a package or activity name that is not one", async () => {
    expect(await send("start_app", { package: "com.app;reboot" })).toMatchObject({ reply: { ok: false, error: "start_app: 'com.app;reboot' is not a package id" } });
    expect(await send("start_app", { package: "com.example.app", activity: "Main';reboot" })).toMatchObject({ reply: { ok: false } });
    expect(await send("stop_app", { package: "$(reboot)" })).toMatchObject({ reply: { ok: false } });
    expect(calls()).toEqual([]);
  });

  test("answers 501 for a verb it does not know", async () => {
    expect(await send("shell", { command: "reboot" })).toMatchObject({ answered: false, status: 501 });
    expect(calls()).toEqual([]);
  });

  test("delegates dispatch('open_intent') through subclass openIntent override after validating params", async () => {
    const seen: OpenIntentRequest[] = [];
    class CustomAdbDriver extends AdbDriver {
      override async openIntent(request: OpenIntentRequest): Promise<OpenIntentOutcome> {
        seen.push(request);
        return { answered: true, reply: { ok: true, activity: "com.example.app/.DeepLinkActivity" } };
      }
    }

    const custom = new CustomAdbDriver("emulator-5554", dir, fakeAdb);
    const ok = await custom.dispatch({
      verb: "open_intent",
      params: { url: "https://example.com/item", package: "com.example.app" },
    });
    expect(ok).toEqual({
      answered: true,
      reply: { ok: true, verb: "open_intent", exit_code: 0, error: null, activity: "com.example.app/.DeepLinkActivity" },
    });
    expect(seen).toEqual([{ url: "https://example.com/item", app: "com.example.app" }]);

    const bad = await custom.dispatch({ verb: "open_intent", params: {} });
    expect(bad).toMatchObject({ answered: true, reply: { ok: false, error: expect.stringContaining("open_intent:") } });
    expect(seen).toHaveLength(1);
    expect(calls()).toEqual([]);
  });
});

describe("AdbDriver shell command failures", () => {
  const INJECT_EVENTS = "java.lang.SecurityException: Injecting input events requires the caller (or the source of the instrumentation, if any) to have the INJECT_EVENTS permission.";
  const failing = (name: string, lines: string[], code = 255) => makeArgvAdbStub(name,
    `cat >&2 <<'EOF'\n${lines.join("\n")}\nEOF\nexit ${code}`).driver;
  const errorOf = async (adb: AdbDriver, verb: string, params: Record<string, unknown>): Promise<string> => {
    const out = await adb.dispatch({ verb, params });
    if (!out.answered || out.reply.ok) throw new Error(`expected ${verb} to fail`);
    return out.reply.error ?? "";
  };

  test.each([
    ["text", "type", { text: "hi" }],
    ["tap", "tap", { x: 1, y: 2 }],
  ])("names the missing permission when Android refuses input %s", async (command, verb, params) => {
    const adb = failing(`adb-inject-${command}`, [
      "",
      `Exception occurred while executing '${command}':`,
      INJECT_EVENTS,
      "\tat com.android.server.input.InputManagerService.injectInputEventToTarget(InputManagerService.java:922)",
    ]);
    const error = await errorOf(adb, verb, params);
    expect(error).toContain(`Exception occurred while executing '${command}': ${INJECT_EVENTS}`);
    expect(error).toContain("USB debugging (Security settings)");
    expect(error).not.toContain("InputManagerService.java");
  });

  test("gives the reason for any other exception, without the permission hint", async () => {
    const reason = "java.lang.NullPointerException: Attempt to get length of null array";
    const adb = failing("adb-npe", ["", "Exception occurred while executing 'text':", reason, "\tat com.android.server.input.InputShellCommand.sendText(InputShellCommand.java:319)"]);
    expect(await errorOf(adb, "type", { text: "hi" })).toBe(`Exception occurred while executing 'text': ${reason}`);
  });

  test("keeps the header when no reason follows it", async () => {
    const adb = failing("adb-header-only", ["Exception occurred while executing 'text':"]);
    expect(await errorOf(adb, "type", { text: "hi" })).toBe("Exception occurred while executing 'text':");
  });

  test("keeps only the first line of other failures", async () => {
    const adb = failing("adb-offline", ["adb: device offline", "second line"], 1);
    expect(await errorOf(adb, "type", { text: "hi" })).toBe("adb: device offline");
  });

  test("skips monkey argument echo lines to report the real abort reason", async () => {
    const adb = makeArgvAdbStub("adb-monkey-abort", `if [ "$4" = "cmd" ]; then exit 1; fi
cat <<'EOF'
  bash arg: -p
  bash arg: com.example.Error
  bash arg: -c
  bash arg: android.intent.category.LAUNCHER
  bash arg: 1
args: [-p, com.example.Error, -c, android.intent.category.LAUNCHER, 1]
 arg: "-p"
 arg: "com.example.Error"
data="com.example.Error"
** No activities found to run, monkey aborted.
EOF
exit 252`).driver;
    expect(await errorOf(adb, "start_app", { package: "com.example.Error" })).toBe(
      "** No activities found to run, monkey aborted.",
    );
  });

  test("skips am start echo and Error type lines to report the real error", async () => {
    const adb = failing("adb-am-missing", [
      "Starting: Intent { cmp=com.android.settings/.DoesNotExist }",
      "Error type 3",
      "Error: Activity class {com.android.settings/com.android.settings.DoesNotExist} does not exist.",
    ], 0);
    expect(await errorOf(adb, "start_app", { package: "com.android.settings", activity: ".DoesNotExist" })).toBe(
      "Error: Activity class {com.android.settings/com.android.settings.DoesNotExist} does not exist.",
    );
  });

  test("preserves exception header and reason when preceded by Starting: Intent", async () => {
    const reason = "java.lang.SecurityException: Permission Denial: starting Intent";
    const adb = failing("adb-am-security", [
      "Starting: Intent { cmp=com.example.app/.PrivateActivity }",
      "Exception occurred while executing 'start':",
      reason,
      "\tat com.android.server.wm.ActivityTaskSupervisor.checkStartAnyActivityPermission(ActivityTaskSupervisor.java:100)",
    ], 255);
    expect(await errorOf(adb, "start_app", { package: "com.example.app", activity: ".PrivateActivity" })).toBe(
      `Exception occurred while executing 'start': ${reason}`,
    );
  });
});

describe("AdbDriver capture", () => {
  // Android lists a PopupWindow both above the activity and as a child of it.
  const tree = (text: string, pkg = "demo.editor", rotation = 0) =>
    `<hierarchy rotation="${rotation}"><node package="${pkg}" bounds="[0,0][300,300]" text="${text}" /></hierarchy>`;
  const win = (id: number, layer: number, body: string, active = false, type = "TYPE_APPLICATION") =>
    `<window id="${id}" layer="${layer}" active="${active}" type="${type}">${body}</window>`;

  test("reads the active app's higher popup once and excludes unrelated windows", async () => {
    const popup = win(12, 2, `<hierarchy rotation="1"><node package="demo.editor" bounds="[0,0][600,200]">`
      + `<node text="Same as ID" clickable="true" bounds="[400,0][600,100]" />`
      + `<node text="Set barcode value" clickable="true" bounds="[400,100][600,200]" />`
      + `</node></hierarchy>`);
    const children = popup
      + win(15, 5, tree("Notification"), false, "TYPE_SYSTEM")
      + win(14, 4, tree("Keyboard"), false, "TYPE_INPUT_METHOD")
      + win(13, 3, tree("Other app", "other.app"))
      + win(10, 0, tree("Lower layer"));
    const xml = '<displays><display id="0">'
      + win(16, 6, tree("Another instance of this app"))
      + popup + win(11, 1, children + tree("Edit card", "demo.editor", 1), true)
      + '</display><display id="1">' + win(20, 6, tree("Other display"), true) + '</display></displays>';
    const { driver, readCalls } = makeArgvAdbStub("adb-popup",
      `if [ "$4" = "wm" ]; then echo "Physical size: 360x720"; else echo '${xml}'; fi`);
    const out = await driver.capture({ captureType: "state" });
    if (!out.answered) throw new Error(out.error);
    expect(out.reply.nodes?.map((n) => n.text).filter(Boolean)).toEqual(["Edit card", "Same as ID", "Set barcode value"]);
    expect(out.reply.nodes?.map((n) => n.depth)).toEqual([0, 0, 1, 1]);
    expect(out.reply.nodes?.[3]?.flags.clickable).toBe(true);
    expect(out.reply.package_name).toBe("demo.editor");
    expect(out.reply.screen_dimensions).toBe("720x360");
    expect(readCalls()).toContainEqual(["-s", "emulator-5554", "exec-out", "uiautomator", "dump", "--windows", "/dev/tty"]);
  });

  test("accepts legacy single trees without treating incomplete or unknown window dumps as one tree", () => {
    const single = tree("Editor");
    expect(activeWindowXml(`<?xml version='1.0' ?>${single}UI hierchary dumped to: /dev/tty`)).toBe(single);
    expect(activeWindowXml(single + tree("Unrelated"))).toBeUndefined();
    expect(activeWindowXml(`<windows>${win(1, 0, single, true)}</windows>`)).toBeUndefined();
    expect(activeWindowXml(`<displays><display id="0">${win(1, 0, single, true)}</display>`)).toBeUndefined();
    const broken = win(1, 0, single, true).replace("<hierarchy rotation=\"0\">", "");
    expect(activeWindowXml(`<displays><display id="0">${broken}</display></displays>`)).toBeUndefined();
  });

  test("keeps attached popups when window or root node attributes contain literal '>'", () => {
    const popupXml = `<hierarchy rotation="0"><node text="Popup > item" package="demo.editor" bounds="[0,0][400,200]" /></hierarchy>`;
    const popup = `<window id="12" layer="2" title="Menu > options" type="TYPE_APPLICATION">${popupXml}</window>`;
    const activeXml = `<hierarchy rotation="0"><node text="Compare A > B" package="demo.editor" bounds="[0,0][1080,2400]" /></hierarchy>`;
    const dump = `<displays><display id="0"><window id="11" layer="1" active="true" title="Editor > main" type="TYPE_APPLICATION">${popup}${activeXml}</window></display></displays>`;
    expect(activeWindowXml(dump)).toBe(activeXml + popupXml);
  });

  test("uses the single-window dump when the window list has no active window", async () => {
    const xml = '<displays><display id="0">' + win(10, 1, tree("Background")) + '</display></displays>';
    const { driver } = makeArgvAdbStub("adb-no-active",
      `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then echo '${xml}'\n`
      + `elif [ "$4" = "cat" ]; then echo '${tree("Focused")}'; fi`);
    const out = await driver.capture({ captureType: "state" });
    if (!out.answered) throw new Error(out.error);
    expect(out.reply.nodes?.map((n) => n.text)).toEqual(["Focused"]);
  });

  test("dumps a fallback tree to a fresh file on the phone and removes it", async () => {
    const oneLineAdb = join(dir, "adb-one-line");
    writeFileSync(oneLineAdb, `#!/bin/sh\necho "$*" >> "$0.log"\n`, { mode: 0o755 });
    const dumping = new AdbDriver("emulator-5554", dir, oneLineAdb);
    await dumping.capture({ captureType: "state" });
    await dumping.capture({ captureType: "state" });

    const lines = readFileSync(`${oneLineAdb}.log`, "utf8").trimEnd().split("\n");
    const paths = lines.flatMap((line) => /^-s emulator-5554 shell uiautomator dump (\S+)$/.exec(line)?.[1] ?? []);
    expect(paths).toHaveLength(2);
    expect(paths[0]).not.toBe(paths[1]);
    for (const path of paths) {
      expect(path).toMatch(/^\/data\/local\/tmp\/lusor-ui-[0-9a-f-]{36}\.xml$/);
      const read = lines.indexOf(`-s emulator-5554 exec-out cat ${path}`);
      expect(read).toBeGreaterThan(-1);
      expect(lines.indexOf(`-s emulator-5554 shell rm -f ${path}`)).toBeGreaterThan(read);
    }
  });
});

describe("clipboard", () => {
  test("reads and writes through shell-quoted cmd clipboard over adb", async () => {
    expect(await readClipboard({ driver, platform: "android" })).toEqual({ ok: true, text: "" });
    expect(await writeClipboard({ driver, platform: "android", text: "hi" })).toEqual({ ok: true });
    expect(calls()).toEqual([
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'get-text'"],
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", "'hi'"],
    ]);
  });

  test("reads and writes through a driver that answers", async () => {
    const answering = { clipboard: async (): Promise<ClipboardOutcome> => ({ answered: true, reply: { text: "hello", ok: true } }) };
    expect(await readClipboard({ driver: answering, platform: "android" })).toEqual({ ok: true, text: "hello" });
    expect(await writeClipboard({ driver: answering, platform: "android", text: "hello" })).toEqual({ ok: true });
  });
});

const XML = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="1">`
  + `<node class="android.widget.FrameLayout" resource-id="" text="" scrollable="true" enabled="true" bounds="[0,0][1080,2400]">`
  + `<node class="android.widget.TextView" resource-id="android:id/title" text="Network &amp; internet" clickable="true" enabled="true" bounds="[0,200][1080,400]" />`
  + `<node class="android.widget.TextView" text="Below the screen" bounds="[0,2400][1080,2600]" />`
  + `<node class="android.widget.Button" content-desc="Say &quot;hi&quot;" bounds="[0,2300][1080,2500]" />`
  + `</node></hierarchy>`;

describe("parseUiautomatorXml", () => {
  test("reads visible nodes with their depth, words and flags", () => {
    const nodes = parseUiautomatorXml(XML, { width: 1080, height: 2400 });
    expect(nodes.map((n) => [n.stable_id, n.class_name, n.depth, n.visibility_pct])).toEqual([
      ["node_001", "android.widget.FrameLayout", 0, 100],
      ["node_002", "android.widget.TextView", 1, 100],
      ["node_003", "android.widget.Button", 1, 50],
    ]);
    expect(nodes[0]).toMatchObject({ resource_id: null, text: null, flags: { scrollable: true, clickable: false } });
    expect(nodes[1]).toMatchObject({ resource_id: "android:id/title", text: "Network & internet", flags: { clickable: true, enabled: true } });
    expect(nodes[2]).toMatchObject({ content_desc: 'Say "hi"', bounds: { left: 0, top: 2300, right: 1080, bottom: 2500 } });
  });

  test("keeps nodes whose attributes Android writes in single quotes", () => {
    const xml = `<hierarchy rotation="0">`
      + `<node class="android.widget.FrameLayout" text="" content-desc='Open "Sleep" folder' bounds="[0,0][1080,2400]">`
      + `<node text='No results were found for "tea &amp; toast"' resource-id="android:id/empty" class="android.widget.TextView" package="com.example" bounds="[0,0][1080,2169]" />`
      + `<node text="It's here" class="android.widget.TextView" package="com.example" bounds="[0,200][1080,400]" />`
      + `</node></hierarchy>`;
    const nodes = parseUiautomatorXml(xml, { width: 1080, height: 2400 });
    expect(nodes.map((n) => [n.text, n.content_desc, n.depth])).toEqual([
      [null, 'Open "Sleep" folder', 0],
      ['No results were found for "tea & toast"', null, 1],
      ["It's here", null, 1],
    ]);
  });

  test("reports paint order only where siblings can be compared", () => {
    const xml = `<hierarchy rotation="0">`
      + `<node class="Root" bounds="[0,0][1080,2400]" drawing-order="1">`
      + `<node class="Player" bounds="[0,0][1080,2169]" drawing-order="2" />`
      + `<node class="Page" bounds="[0,0][1080,2001]" drawing-order="1" />`
      + `<node class="Unordered" bounds="[0,2169][1080,2337]" drawing-order="0" />`
      + `<node class="Dropped" bounds="[0,2400][1080,2600]" drawing-order="3">`
      + `<node class="Orphan" bounds="[0,2300][1080,2400]" drawing-order="1" />`
      + `</node></node></hierarchy>`;
    const nodes = parseUiautomatorXml(xml, { width: 1080, height: 2400 });
    expect(nodes.map((n) => [n.class_name, n.drawing_order])).toEqual([
      ["Root", undefined], ["Player", 2], ["Page", 1], ["Unordered", undefined], ["Orphan", undefined],
    ]);
    expect(parseUiautomatorXml(XML, { width: 1080, height: 2400 }).some((n) => "drawing_order" in n)).toBe(false);
  });

  test("decodes a field hint independently of its text", () => {
    const xml = '<hierarchy><node class="android.widget.EditText" text="Plan" hint="Title &amp; date" bounds="[0,0][1080,200]"/></hierarchy>';
    expect(parseUiautomatorXml(xml, { width: 1080, height: 2400 })[0]).toMatchObject({ text: "Plan", hint: "Title & date" });
  });

  test("keeps the words of a password field out of the tree", () => {
    const xml = `<hierarchy rotation="0"><node class="android.widget.EditText" resource-id="com.example:id/password" text="hunter2" `
      + `content-desc="hunter2" hint="private hint" password="true" focusable="true" bounds="[0,0][1080,200]" /></hierarchy>`;
    const [field] = parseUiautomatorXml(xml, { width: 1080, height: 2400 });
    expect(field).toMatchObject({ resource_id: "com.example:id/password", text: null, content_desc: null, flags: { focusable: true, password: true } });
    expect(JSON.stringify(field)).not.toContain("hunter2");
    expect(JSON.stringify(field)).not.toContain("private hint");
    expect(parseUiautomatorXml(XML, { width: 1080, height: 2400 }).map((n) => n.flags.password)).toEqual([undefined, undefined, undefined]);
  });

  test("reads the rotation", () => {
    expect(uiautomatorRotation(XML)).toBe(1);
    expect(uiautomatorRotation("<hierarchy>")).toBe(0);
  });
});

const ANDROID_15_POLICY_UNLOCKED = `WINDOW MANAGER POLICY STATE (dumpsys window policy)
    mSafeMode=false mSystemReady=true mSystemBooted=true
    mAwake=true
    mScreenOnEarly=true mScreenOnFully=true
    mKeyguardDrawComplete=true mWindowManagerDrawComplete=true
    mShowingDream=false mDreamingLockscreen=false
    isKeyguardShowing=false
    KeyguardServiceDelegate
      showing=false
      inputRestricted=false
      occluded=false
      secure=false
      dreaming=false
      screenState=SCREEN_STATE_ON
      interactiveState=INTERACTIVE_STATE_AWAKE
`;

describe("parseAndroidWindowLockState", () => {
  test("returns unlocked for Android 15 unlocked dumpsys window policy output", () => {
    expect(parseAndroidWindowLockState(ANDROID_15_POLICY_UNLOCKED)).toBe("unlocked");
  });

  test("returns locked when keyguard, lockscreen, dreaming, or screen-off flags are set", () => {
    expect(
      parseAndroidWindowLockState(`mAwake=true\nmScreenOnFully=true\nmDreamingLockscreen=false\nisKeyguardShowing=true`),
    ).toBe("locked");
    expect(
      parseAndroidWindowLockState(`mAwake=true\nmScreenOnFully=true\nmDreamingLockscreen=true\nisKeyguardShowing=false`),
    ).toBe("locked");
    expect(
      parseAndroidWindowLockState(`mAwake=false\nmScreenOnFully=false\nmDreamingLockscreen=false\nisKeyguardShowing=false`),
    ).toBe("locked");
    expect(
      parseAndroidWindowLockState(`mAwake=true\nmScreenOnFully=false\nisKeyguardShowing=false`),
    ).toBe("locked");
    expect(
      parseAndroidWindowLockState(`mInteractive=false\nisKeyguardShowing=false`),
    ).toBe("locked");
    expect(
      parseAndroidWindowLockState(`mShowingLockscreen=true\nmAwake=true`),
    ).toBe("locked");
  });

  test("handles legacy mShowingLockscreen and mCurrentFocus fallback", () => {
    expect(parseAndroidWindowLockState(`mShowingLockscreen=false\nmAwake=true`)).toBe("unlocked");
    expect(
      parseAndroidWindowLockState(`mShowingLockscreen=false\nmCurrentFocus=Window{a1b2c3 u0 com.android.settings/com.android.settings.Settings}`),
    ).toBe("unlocked");
    expect(
      parseAndroidWindowLockState(`mShowingLockscreen=false\nmCurrentFocus=Window{a1b2c3 u0 StatusBar}`),
    ).toBe("uncertain");
    expect(parseAndroidWindowLockState(`mShowingLockscreen=false\nmCurrentFocus=null`)).toBe("uncertain");
  });

  test("scopes showing=true/false to KeyguardServiceDelegate", () => {
    expect(
      parseAndroidWindowLockState(`KeyguardServiceDelegate\n  showing=true\n  screenState=SCREEN_STATE_ON`),
    ).toBe("locked");
    expect(
      parseAndroidWindowLockState(`KeyguardServiceDelegate\n  showing=false\n  screenState=SCREEN_STATE_ON\n  interactiveState=INTERACTIVE_STATE_AWAKE`),
    ).toBe("unlocked");
    expect(
      parseAndroidWindowLockState(`InputMethod\n  showing=true\nmAwake=true\nmScreenOnFully=true\nisKeyguardShowing=false`),
    ).toBe("unlocked");
  });

  test("returns uncertain for empty, garbage, or incomplete output", () => {
    expect(parseAndroidWindowLockState("")).toBe("uncertain");
    expect(parseAndroidWindowLockState("   \n\t  ")).toBe("uncertain");
    expect(parseAndroidWindowLockState("error: device offline")).toBe("uncertain");
    expect(parseAndroidWindowLockState("mAwake=true\nmScreenOnFully=true")).toBe("uncertain");
    expect(parseAndroidWindowLockState("isKeyguardShowing=false")).toBe("uncertain");
  });
});

describe("AdbDriver.deviceDetails", () => {
  function makeStubAdb(name: string, scriptBody: string): { driver: AdbDriver; logPath: string } {
    const bin = join(dir, name);
    const logPath = `${bin}.log`;
    writeFileSync(bin, `#!/bin/sh\necho "$*" >> "${logPath}"\n${scriptBody}\n`, { mode: 0o755 });
    return { driver: new AdbDriver("emulator-5554", dir, bin), logPath };
  }

  test("returns unlocked details from dumpsys window policy in one adb call", async () => {
    const { driver: stub, logPath } = makeStubAdb(
      "adb-unlocked",
      `cat <<'EOF'\n${ANDROID_15_POLICY_UNLOCKED}EOF`,
    );
    const details = await stub.deviceDetails();
    expect(details).toEqual({
      status: "connected",
      locked: false,
      screen_lock_state: "unlocked",
      device_info: { platform: "android", slow_drag_ms: 800, screen_lock_events: true },
    });
    expect(readFileSync(logPath, "utf8").trimEnd().split("\n")).toEqual([
      "-s emulator-5554 shell dumpsys window policy",
    ]);
  });

  test("returns locked details when keyguard is showing", async () => {
    const { driver: stub } = makeStubAdb(
      "adb-locked",
      `printf 'mAwake=true\\nmScreenOnFully=true\\nisKeyguardShowing=true\\n'`,
    );
    expect(await stub.deviceDetails()).toEqual({
      status: "connected",
      locked: true,
      screen_lock_state: "locked",
      device_info: { platform: "android", slow_drag_ms: 800, screen_lock_events: true },
    });
  });

  test("falls back to full dumpsys window when policy output is uncertain", async () => {
    const { driver: stub, logPath } = makeStubAdb(
      "adb-fallback",
      `if [ "$*" = "-s emulator-5554 shell dumpsys window policy" ]; then\n  printf ''\nelse\n  printf 'mShowingLockscreen=false\\nmCurrentFocus=Window{1 u0 com.android.settings/.Settings}\\n'\nfi`,
    );
    expect(await stub.deviceDetails()).toEqual({
      status: "connected",
      locked: false,
      screen_lock_state: "unlocked",
      device_info: { platform: "android", slow_drag_ms: 800, screen_lock_events: true },
    });
    expect(readFileSync(logPath, "utf8").trimEnd().split("\n")).toEqual([
      "-s emulator-5554 shell dumpsys window policy",
      "-s emulator-5554 shell dumpsys window",
    ]);
  });

  test("preserves fail-closed details when adb fails or output is unparseable", async () => {
    const { driver: failing } = makeStubAdb("adb-fail", "exit 1");
    expect(await failing.deviceDetails()).toEqual({
      device_info: { platform: "android", slow_drag_ms: 800 },
    });

    const { driver: empty } = makeStubAdb("adb-empty", "printf ''");
    expect(await empty.deviceDetails()).toEqual({
      device_info: { platform: "android", slow_drag_ms: 800 },
    });
  });
});

describe("AdbDriver app launch", () => {
  const makeLaunchStub = makeArgvAdbStub;

  test("resolves launcher activity and launches via am start -W with MAIN/LAUNCHER flags for .DefaultIcon and inner classes", async () => {
    const { driver: aliasDriver, readCalls: aliasCalls } = makeLaunchStub(
      "adb-launch-alias",
      `if [ "$4" = "cmd" ]; then\n  printf 'priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true\\r\\ncom.example.app/.DefaultIcon\\r\\n'\nelse\n  printf 'Starting: Intent { act=android.intent.action.MAIN cat=[android.intent.category.LAUNCHER] cmp=com.example.app/.DefaultIcon }\\nStatus: ok\\nComplete\\n'\nfi`,
    );

    const out = await aliasDriver.dispatch({ verb: "open_app", params: { package: "com.example.app" } });
    expect(out).toMatchObject({ answered: true, reply: { ok: true, verb: "open_app" } });
    expect(aliasCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
      ["-s", "emulator-5554", "shell", "am", "start", "-W", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "-n", "'com.example.app/.DefaultIcon'"],
    ]);

    const { driver: innerDriver, readCalls: innerCalls } = makeLaunchStub(
      "adb-launch-inner",
      `if [ "$4" = "cmd" ]; then\n  printf 'priority=0 preferredOrder=0\\ncom.example.app/com.example.app.MainActivity$DefaultIcon\\n'\nelse\n  printf 'Status: ok\\nComplete\\n'\nfi`,
    );

    const innerOut = await innerDriver.dispatch({ verb: "start_app", params: { app: "com.example.app" } });
    expect(innerOut).toMatchObject({ answered: true, reply: { ok: true, verb: "start_app" } });
    expect(innerCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
      ["-s", "emulator-5554", "shell", "am", "start", "-W", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "-n", "'com.example.app/com.example.app.MainActivity$DefaultIcon'"],
    ]);

    const { driver: explicitDriver, readCalls: explicitCalls } = makeLaunchStub(
      "adb-launch-explicit",
      `printf 'Status: ok\\nComplete\\n'`,
    );
    const explicitOut = await explicitDriver.dispatch({ verb: "open_app", params: { package: "com.example.app", activity: ".SettingsActivity" } });
    expect(explicitOut).toMatchObject({ answered: true, reply: { ok: true, verb: "open_app" } });
    expect(explicitCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "am", "start", "-W", "-n", "'com.example.app/.SettingsActivity'"],
    ]);
  });

  test("falls back to monkey when resolve-activity fails, prints No activity found, or am start fails", async () => {
    const { driver: noActDriver, readCalls: noActCalls } = makeLaunchStub(
      "adb-launch-no-activity",
      `if [ "$4" = "cmd" ]; then\n  printf 'No activity found\\n'\nfi`,
    );
    expect(await noActDriver.dispatch({ verb: "startapp", params: { package: "com.example.app" } })).toMatchObject({
      answered: true,
      reply: { ok: true, verb: "startapp" },
    });
    expect(noActCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
      ["-s", "emulator-5554", "shell", "monkey", "-p", "com.example.app", "-c", "android.intent.category.LAUNCHER", "1"],
    ]);

    const { driver: failResolveDriver, readCalls: failResolveCalls } = makeLaunchStub(
      "adb-launch-resolve-fail",
      `if [ "$4" = "cmd" ]; then\n  printf 'Unknown command\\n' >&2\n  exit 1\nfi`,
    );
    expect(await failResolveDriver.dispatch({ verb: "start_app", params: { package: "com.example.app" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(failResolveCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
      ["-s", "emulator-5554", "shell", "monkey", "-p", "com.example.app", "-c", "android.intent.category.LAUNCHER", "1"],
    ]);

    const { driver: failAmDriver, readCalls: failAmCalls } = makeLaunchStub(
      "adb-launch-am-fail",
      `if [ "$4" = "cmd" ]; then\n  printf 'com.example.app/.BrokenActivity\\n'\nelif [ "$4" = "am" ]; then\n  printf 'Error: Activity class does not exist.\\n'\nfi`,
    );
    expect(await failAmDriver.dispatch({ verb: "open_app", params: { package: "com.example.app" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(failAmCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
      ["-s", "emulator-5554", "shell", "am", "start", "-W", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "-n", "'com.example.app/.BrokenActivity'"],
      ["-s", "emulator-5554", "shell", "monkey", "-p", "com.example.app", "-c", "android.intent.category.LAUNCHER", "1"],
    ]);
  });

  test("rejects spoofed packages and unsafe characters in resolve-activity output and falls back safely", async () => {
    const unsafeOutputs = [
      ["spoofed-pkg", "com.other.app/.MainActivity"],
      ["quote-inject", "com.example.app/.Main';reboot"],
      ["subshell-inject", "com.example.app/.Main$(id)"],
      ["space-inject", "com.example.app/.Main --es k v"],
    ] as const;

    for (const [label, output] of unsafeOutputs) {
      const { driver: stub, readCalls } = makeLaunchStub(
        `adb-launch-${label}`,
        `if [ "$4" = "cmd" ]; then\n  cat <<'EOF'\n${output}\nEOF\nfi`,
      );
      expect(await stub.dispatch({ verb: "open_app", params: { package: "com.example.app" } })).toMatchObject({
        answered: true,
        reply: { ok: true },
      });
      expect(readCalls()).toEqual([
        ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
        ["-s", "emulator-5554", "shell", "monkey", "-p", "com.example.app", "-c", "android.intent.category.LAUNCHER", "1"],
      ]);
    }
  });

  async function waitForFile(path: string, timeoutMs = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!existsSync(path)) {
      if (Date.now() >= deadline) throw new Error(`timed out waiting for ${path}`);
      await Bun.sleep(10);
    }
  }

  test("does not swallow caller abort during resolve-activity or am start", async () => {
    const controller = new AbortController();
    controller.abort(new Error("caller cancelled"));
    const { driver: stub, readCalls } = makeLaunchStub("adb-launch-abort", "exit 0");
    const out = await stub.dispatch({ verb: "open_app", params: { package: "com.example.app" } }, controller.signal);
    expect(out).toMatchObject({ answered: false, status: 503 });
    expect(readCalls()).toEqual([]);
  });

  test("aborts cleanly while resolve-activity is in flight without falling back to monkey", async () => {
    const marker = join(dir, "resolve-in-flight.started");
    const controller = new AbortController();
    const { driver: stub, readCalls } = makeLaunchStub(
      "adb-launch-abort-resolve-inflight",
      `if [ "$4" = "cmd" ]; then\n  printf 'started\\n' > "${marker}"\n  exec sleep 30\nfi`,
    );
    const pending = stub.dispatch({ verb: "open_app", params: { package: "com.example.app" } }, controller.signal);
    await waitForFile(marker);
    controller.abort(new Error("cancelled during resolve-activity"));
    const out = await pending;
    expect(out).toMatchObject({ answered: false, status: 503 });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
    ]);
  });

  test("aborts cleanly while am start -W is in flight without falling back to monkey", async () => {
    const marker = join(dir, "am-start-in-flight.started");
    const controller = new AbortController();
    const { driver: stub, readCalls } = makeLaunchStub(
      "adb-launch-abort-am-inflight",
      `if [ "$4" = "cmd" ]; then\n  printf 'com.example.app/.MainActivity\\n'\nelif [ "$4" = "am" ]; then\n  printf 'started\\n' > "${marker}"\n  exec sleep 30\nfi`,
    );
    const pending = stub.dispatch({ verb: "open_app", params: { package: "com.example.app" } }, controller.signal);
    await waitForFile(marker);
    controller.abort(new Error("cancelled during am start"));
    const out = await pending;
    expect(out).toMatchObject({ answered: false, status: 503 });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "com.example.app"],
      ["-s", "emulator-5554", "shell", "am", "start", "-W", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", "-n", "'com.example.app/.MainActivity'"],
    ]);
  });
});

describe("AdbDriver dynamic foldable screenSize", () => {
  const makeCaptureStub = makeArgvAdbStub;

  test("refreshes wm size across capture() calls on foldable unfold and Override size changes without dropping expanded nodes", async () => {
    const sizeFile = join(dir, "wm-size.txt");
    const foldableXml = `<hierarchy rotation="0">`
      + `<node class="android.widget.FrameLayout" text="" bounds="[0,0][1856,2160]">`
      + `<node class="android.widget.TextView" text="Left pane" bounds="[40,100][900,300]" />`
      + `<node class="android.widget.TextView" text="Mid pane" bounds="[1050,100][1400,300]" />`
      + `<node class="android.widget.TextView" text="Right pane" bounds="[1500,100][1820,300]" />`
      + `</node></hierarchy>`;

    const { driver: stub, readCalls } = makeCaptureStub(
      "adb-foldable-wm-size",
      `if [ "$3" = "shell" ] && [ "$4" = "wm" ] && [ "$5" = "size" ]; then\n`
        + `  cat "${sizeFile}"\n`
        + `elif [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' '${foldableXml}'\n`
        + `fi`,
    );

    writeFileSync(sizeFile, "Physical size: 968x2376\n");
    const folded = await stub.capture({ captureType: "state" });
    expect(folded.answered).toBe(true);
    if (!folded.answered) throw new Error("expected capture reply");
    expect(folded.reply.screen_dimensions).toBe("968x2376");
    expect(folded.reply.screen_width).toBe(968);
    expect(folded.reply.screen_height).toBe(2376);
    expect(folded.reply.nodes?.map((n) => n.text).filter(Boolean)).toEqual(["Left pane"]);

    writeFileSync(sizeFile, "Physical size: 1856x2160\n");
    const unfolded = await stub.capture({ captureType: "state" });
    expect(unfolded.answered).toBe(true);
    if (!unfolded.answered) throw new Error("expected capture reply");
    expect(unfolded.reply.screen_dimensions).toBe("1856x2160");
    expect(unfolded.reply.screen_width).toBe(1856);
    expect(unfolded.reply.screen_height).toBe(2160);
    expect(unfolded.reply.nodes?.map((n) => n.text).filter(Boolean)).toEqual(["Left pane", "Mid pane", "Right pane"]);

    writeFileSync(sizeFile, "Physical size: 1856x2160\nOverride size: 1440x2160\n");
    const overridden = await stub.capture({ captureType: "state" });
    expect(overridden.answered).toBe(true);
    if (!overridden.answered) throw new Error("expected capture reply");
    expect(overridden.reply.screen_dimensions).toBe("1440x2160");
    expect(overridden.reply.screen_width).toBe(1440);
    expect(overridden.reply.screen_height).toBe(2160);
    expect(overridden.reply.nodes?.map((n) => n.text).filter(Boolean)).toEqual(["Left pane", "Mid pane"]);

    const wmCalls = readCalls().filter((c) => c[2] === "shell" && c[3] === "wm" && c[4] === "size");
    expect(wmCalls).toHaveLength(3);
  });

  test("propagates abort during screenSize() instead of swallowing it", async () => {
    const controller = new AbortController();
    controller.abort(new Error("cancelled"));
    const { driver: stub, readCalls } = makeCaptureStub("adb-wm-abort", "exit 0");
    const out = await stub.capture({ captureType: "state" }, controller.signal);
    expect(out).toMatchObject({ answered: false, status: 503 });
    expect(readCalls()).toEqual([]);
  });
});

describe("AdbDriver Unicode/Hangul typing and ClipHelper fallback", () => {
  const expectedDexPath = `/data/local/tmp/lusor-clip-${CLIP_HELPER_DEX_SHA256.slice(0, 12)}.dex`;
  const makeAdbStub = makeArgvAdbStub;

  test("keeps pure ASCII type and type_secret strictly on adb shell input text with zero clipboard calls", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-ascii-only", "exit 0");
    expect(await stub.dispatch({ verb: "type", params: { text: "hello world" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type_secret", params: { text: "s3cr3t-pass" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "input", "text", "hello%sworld"],
      ["-s", "emulator-5554", "shell", "input", "text", "s3cr3t\\-pass"],
    ]);
  });

  test("pastes non-secret ASCII lines of 12 to 23 chars (including Lusor Eval C WithSkill) via clipboard", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-ascii-medium", 'if [ "$4" = getprop ]; then echo 33; fi');
    const short11 = "12345678901";
    const exact12 = "123456789012";
    const query22 = "Lusor Eval C WithSkill";
    expect(await stub.dispatch({ verb: "type", params: { text: short11 } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: exact12 } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: query22 } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "input", "text", short11],
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", `'${exact12}'`],
      ["-s", "emulator-5554", "shell", "getprop", "ro.build.version.sdk"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", `'${query22}'`],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
    ]);
  });

  test("pastes long non-secret ASCII lines (>=12 chars) via clipboard", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-ascii-long", "exit 0");
    const text = "A long ASCII sentence that should paste in one action.";
    expect(await stub.dispatch({ verb: "type", params: { text } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", `'${text}'`],
      ["-s", "emulator-5554", "shell", "getprop", "ro.build.version.sdk"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
    ]);
  });

  test("keeps long ASCII type_secret strictly on chunked adb shell input text without touching clipboard", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-ascii-long-secret", "exit 0");
    const secretText = "super-long-ascii-secret-password-over-24-chars";
    expect(await stub.dispatch({ verb: "type_secret", params: { text: secretText } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "input", "text", "super\\-long\\-a"],
      ["-s", "emulator-5554", "shell", "input", "text", "scii\\-secret\\-"],
      ["-s", "emulator-5554", "shell", "input", "text", "password\\-ove"],
      ["-s", "emulator-5554", "shell", "input", "text", "r\\-24\\-chars"],
    ]);
  });

  test("keeps long ASCII type with secret: true strictly on chunked adb shell input text without touching clipboard", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-ascii-long-secret-flag", "exit 0");
    const secretText = "super-long-ascii-secret-password-over-24-chars";
    expect(await stub.dispatch({ verb: "type", params: { text: secretText, secret: true } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "input", "text", "super\\-long\\-a"],
      ["-s", "emulator-5554", "shell", "input", "text", "scii\\-secret\\-"],
      ["-s", "emulator-5554", "shell", "input", "text", "password\\-ove"],
      ["-s", "emulator-5554", "shell", "input", "text", "r\\-24\\-chars"],
    ]);
  });

  test("chunks input text cleanly when clipboard paste fails on pure-ASCII lines", async () => {
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-ascii-clip-fallback",
      `if [ "$3" = "shell" ] && [ "$4" = "'cmd'" ] && [ "$5" = "'clipboard'" ]; then\n`
        + `  printf 'clipboard blocked by ROM\\n' >&2\n`
        + `  exit 1\n`
        + `fi\n`
        + `exit 0`,
    );
    const text = "Long pure ASCII fallback line over 24 chars";
    expect(await stub.dispatch({ verb: "type", params: { text } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", `'${text}'`],
      ["-s", "emulator-5554", "shell", "input", "text", "Long%spure%sAS"],
      ["-s", "emulator-5554", "shell", "input", "text", "CII%sfallback"],
      ["-s", "emulator-5554", "shell", "input", "text", "%sline%sover%s2"],
      ["-s", "emulator-5554", "shell", "input", "text", "4%schars"],
    ]);
  });

  test("preserves %s space escapes and literal %s splits across 12-char chunk boundaries", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-ascii-chunk-boundaries", "exit 0");
    expect(await stub.dispatch({ verb: "type", params: { text: "12345678901 abcdef", secret: true } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: "Lusor Eval C WithSkill", secret: true } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: "123456789012%sxyz", secret: true } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "input", "text", "12345678901%s"],
      ["-s", "emulator-5554", "shell", "input", "text", "abcdef"],
      ["-s", "emulator-5554", "shell", "input", "text", "Lusor%sEval%sC"],
      ["-s", "emulator-5554", "shell", "input", "text", "%sWithSkill"],
      ["-s", "emulator-5554", "shell", "input", "text", "123456789012"],
      ["-s", "emulator-5554", "shell", "input", "text", "\\%"],
      ["-s", "emulator-5554", "shell", "input", "text", "sxyz"],
    ]);
  });

  test("surfaces failure: timed_out in dispatch when an adb command times out", async () => {
    const { driver: stub } = makeAdbStub("adb-dispatch-timeout", "exit 0");
    const controller = new AbortController();
    controller.abort(new Error("command timed out after 10000ms"));
    const out = await stub.dispatch({ verb: "tap", params: { x: 10, y: 20 } }, controller.signal);
    expect(out).toMatchObject({
      answered: false,
      status: 503,
      failure: "timed_out",
    });
    if (out.answered) throw new Error("expected unanswered timeout outcome");
    expect(out.error).toContain("timed out");
  });

  test("surfaces failure: timed_out when the deadline passes while adb input text is still running", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-type-hangs", "exec sleep 30");
    const out = await stub.dispatch({ verb: "type", params: { text: "hello" } }, AbortSignal.timeout(1_000));
    expect(out).toMatchObject({ answered: false, status: 503, failure: "timed_out" });
    expect(readCalls()).toEqual([["-s", "emulator-5554", "shell", "input", "text", "hello"]]);
  });

  test("does not report timed_out when the caller cancels a running adb command", async () => {
    const { driver: stub } = makeAdbStub("adb-type-cancelled", "exec sleep 30");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    const out = await stub.dispatch({ verb: "type", params: { text: "hello" } }, controller.signal);
    expect(out).toMatchObject({ answered: false, status: 503 });
    expect(out).not.toHaveProperty("failure");
  });

  test("types Korean Hangul, mixed Unicode, multi-line, leading dash, quotes, and emoji via cmd clipboard when supported", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-cmd-clip-ok", 'if [ "$4" = getprop ]; then echo 33; fi');

    expect(await stub.dispatch({ verb: "type", params: { text: "강남 맛집" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: "쿠팡" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: "강남 맛집\nASCII line\n-쿠팡 'quote' \"dbl\" 🔥" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });

    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", "'강남 맛집'"],
      ["-s", "emulator-5554", "shell", "getprop", "ro.build.version.sdk"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", "'쿠팡'"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", "'강남 맛집'"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
      ["-s", "emulator-5554", "shell", "input", "keyevent", "66"],
      ["-s", "emulator-5554", "shell", "input", "text", "ASCII%sline"],
      ["-s", "emulator-5554", "shell", "input", "keyevent", "66"],
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", "'-쿠팡 '\\''quote'\\'' \"dbl\" 🔥'"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
    ]);
  });

  test("falls back automatically to ClipHelper when cmd clipboard returns No shell command implementation and caches helper backend", async () => {
    const dexStagedFlag = join(dir, "dex-staged.flag");
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-clip-helper-fallback",
      `if [ "$3" = "shell" ] && [ "$4" = "'cmd'" ] && [ "$5" = "'clipboard'" ]; then\n`
        + `  printf 'No shell command implementation.\\n'\n`
        + `  exit 0\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "test" ] && [ "$5" = "-f" ]; then\n`
        + `  [ -f "${dexStagedFlag}" ] && exit 0 || exit 1\n`
        + `elif [ "$3" = "push" ]; then\n`
        + `  exit 0\n`
        + `elif [ "$3" = "shell" ]; then\n`
        + `  case "$4" in\n`
        + `    chmod\\ 0444*)\n`
        + `      touch "${dexStagedFlag}"\n`
        + `      exit 0\n`
        + `      ;;\n`
        + `    *"${CLIP_HELPER_CLASS} get"*)\n`
        + `      printf 'text:%s\\n' "${Buffer.from("강남 맛집", "utf8").toString("base64")}"\n`
        + `      exit 0\n`
        + `      ;;\n`
        + `  esac\n`
        + `fi\n`
        + `exit 0`,
    );

    const first = await stub.dispatch({ verb: "type", params: { text: "강남 맛집" } });
    expect(first).toMatchObject({ answered: true, reply: { ok: true } });

    const second = await stub.dispatch({ verb: "type", params: { text: "쿠팡" } });
    expect(second).toMatchObject({ answered: true, reply: { ok: true } });

    const readBack = await readClipboard({ driver: stub, platform: "android" });
    expect(readBack).toEqual({ ok: true, text: "강남 맛집" });

    const all = readCalls();
    const cmdProbeCalls = all.filter((c) => c[3] === "'cmd'" && c[4] === "'clipboard'");
    expect(cmdProbeCalls).toHaveLength(1);

    const pushCalls = all.filter((c) => c[2] === "push");
    expect(pushCalls).toHaveLength(1);
    expect(pushCalls[0]![4]).toMatch(/^\/data\/local\/tmp\/\.lusor-clip-[0-9a-f-]{36}\.tmp$/);

    const installCall = all.find((c) => c[2] === "shell" && c[3]?.startsWith("chmod 0444 "));
    expect(installCall?.[3]).toContain(`mv -f '${pushCalls[0]![4]}' '${expectedDexPath}'`);

    const helperSetCalls = all.filter((c) => c[2] === "shell" && c[3]?.includes(`${CLIP_HELPER_CLASS} set `));
    expect(helperSetCalls.map((c) => c[3])).toEqual([
      `CLASSPATH='${expectedDexPath}' app_process / ${CLIP_HELPER_CLASS} set '${Buffer.from("강남 맛집", "utf8").toString("base64")}'`,
      `CLASSPATH='${expectedDexPath}' app_process / ${CLIP_HELPER_CLASS} set '${Buffer.from("쿠팡", "utf8").toString("base64")}'`,
    ]);

    const pasteCalls = all.filter((c) => c[2] === "shell" && c[3] === "input" && c[4] === "keycombination");
    expect(pasteCalls).toHaveLength(2);
  });

  test("type_secret with Hangul routes directly to ClipHelper set-secret-file with umask 077 pre-create, cleans local/remote temps, and clears clipboard", async () => {
    const secret = "비밀번호-강남-2026!";
    const capturedSecretFile = join(dir, "pushed-secret.txt");
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-secret-hangul",
      `if [ "$3" = "shell" ] && [ "$4" = "test" ] && [ "$5" = "-f" ]; then\n`
        + `  exit 0\n`
        + `elif [ "$3" = "push" ]; then\n`
        + `  cp "$4" "${capturedSecretFile}"\n`
        + `  exit 0\n`
        + `fi\n`
        + `exit 0`,
    );

    const out = await stub.dispatch({ verb: "type_secret", params: { text: secret } });
    expect(out).toMatchObject({ answered: true, reply: { ok: true } });

    const all = readCalls();
    expect(all.some((c) => c[3] === "'cmd'" && c[4] === "'clipboard'")).toBe(false);

    const flatCmds = all.map((c) => c.join(" "));
    const secretB64 = Buffer.from(secret, "utf8").toString("base64");
    for (const cmd of flatCmds) {
      expect(cmd).not.toContain(secret);
      expect(cmd).not.toContain(secretB64);
    }

    expect(readFileSync(capturedSecretFile, "utf8")).toBe(secret);

    const pushIdx = all.findIndex((c) => c[2] === "push");
    expect(pushIdx).toBeGreaterThan(-1);
    const localTemp = all[pushIdx]![3]!;
    const remoteTemp = all[pushIdx]![4]!;
    expect(remoteTemp).toMatch(/^\/data\/local\/tmp\/\.lusor-clip-secret-[0-9a-f-]{36}\.txt$/);
    expect(existsSync(localTemp)).toBe(false);

    const preCreateIdx = all.findIndex((c) =>
      c[2] === "shell" && c[3] === `umask 077 && : > '${remoteTemp}'`,
    );
    expect(preCreateIdx).toBeGreaterThan(-1);
    expect(preCreateIdx).toBeLessThan(pushIdx);

    const setSecretIdx = all.findIndex((c) =>
      c[2] === "shell" && c[3] === `chmod 0600 '${remoteTemp}' && CLASSPATH='${expectedDexPath}' app_process / ${CLIP_HELPER_CLASS} set-secret-file '${remoteTemp}'`,
    );
    expect(setSecretIdx).toBeGreaterThan(pushIdx);

    const rmIdx = all.findIndex((c) => c[2] === "shell" && c[3] === "rm" && c[4] === "-f" && c[5] === `'${remoteTemp}'`);
    expect(rmIdx).toBeGreaterThan(setSecretIdx);

    const pasteIdx = all.findIndex((c) => c[2] === "shell" && c[3] === "input" && c[4] === "keycombination");
    expect(pasteIdx).toBeGreaterThan(rmIdx);

    const clearIdx = all.findIndex((c) =>
      c[2] === "shell" && c[3] === `CLASSPATH='${expectedDexPath}' app_process / ${CLIP_HELPER_CLASS} set ''`,
    );
    expect(clearIdx).toBeGreaterThan(pasteIdx);
  });

  test("type verb with secret: true uses set-secret-file and clears clipboard like type_secret", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-type-secret-flag", "exit 0");
    const out = await stub.dispatch({ verb: "type", params: { text: "비밀번호", secret: true } });
    expect(out).toMatchObject({ answered: true, reply: { ok: true } });
    const all = readCalls();
    expect(all.some((c) => c[2] === "shell" && c[3]?.includes(`${CLIP_HELPER_CLASS} set-secret-file `))).toBe(true);
    expect(
      all.some((c) => c[2] === "shell" && c[3] === `CLASSPATH='${expectedDexPath}' app_process / ${CLIP_HELPER_CLASS} set ''`),
    ).toBe(true);
  });

  test("type_secret does not push secret bytes when remote umask 077 pre-create fails, and still cleans up", async () => {
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-secret-precreate-fail",
      `if [ "$3" = "shell" ] && [ "$4" = "test" ] && [ "$5" = "-f" ]; then\n`
        + `  exit 0\n`
        + `elif [ "$3" = "shell" ]; then\n`
        + `  case "$4" in\n`
        + `    umask\\ 077*)\n`
        + `      printf 'Read-only file system\\n' >&2\n`
        + `      exit 1\n`
        + `      ;;\n`
        + `  esac\n`
        + `fi\n`
        + `exit 0`,
    );

    const out = await stub.dispatch({ verb: "type_secret", params: { text: "비밀번호" } });
    expect(out).toMatchObject({
      answered: true,
      reply: { ok: false, error: expect.stringContaining("could not create input") },
    });

    const all = readCalls();
    expect(all.some((c) => c[2] === "push")).toBe(false);
    expect(all.some((c) => c[2] === "shell" && c[3] === "rm" && c[4] === "-f")).toBe(true);
    expect(all.some((c) => c[2] === "shell" && c[3] === "input")).toBe(false);
  });

  test("type_secret still clears clipboard to empty string in finally when pasting fails", async () => {
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-secret-paste-fail",
      `if [ "$3" = "shell" ] && [ "$4" = "input" ]; then\n`
        + `  printf 'Error: paste failed\\n' >&2\n`
        + `  exit 1\n`
        + `fi\n`
        + `exit 0`,
    );

    const out = await stub.dispatch({ verb: "type_secret", params: { text: "비밀번호" } });
    expect(out).toMatchObject({ answered: true, reply: { ok: false, error: "Error: paste failed" } });

    const all = readCalls();
    expect(
      all.some((c) => c[2] === "shell" && c[3] === `CLASSPATH='${expectedDexPath}' app_process / ${CLIP_HELPER_CLASS} set ''`),
    ).toBe(true);
  });

  test("returns explicit error without silently dropping text when both cmd clipboard and ClipHelper fail", async () => {
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-clip-both-fail",
      `if [ "$3" = "shell" ] && [ "$4" = "'cmd'" ] && [ "$5" = "'clipboard'" ]; then\n`
        + `  printf 'No shell command implementation.\\n'\n`
        + `  exit 0\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "test" ]; then\n`
        + `  exit 0\n`
        + `elif [ "$3" = "shell" ]; then\n`
        + `  case "$4" in\n`
        + `    *"${CLIP_HELPER_CLASS}"*)\n`
        + `      printf 'UnsupportedOperationException: no compatible setPrimaryClip method on IClipboard\\n' >&2\n`
        + `      exit 1\n`
        + `      ;;\n`
        + `  esac\n`
        + `fi\n`
        + `exit 0`,
    );

    const out = await stub.dispatch({ verb: "type", params: { text: "강남 맛집" } });
    expect(out).toMatchObject({
      answered: true,
      reply: { ok: false, error: expect.stringContaining("clipboard helper") },
    });
    const pasteCalls = readCalls().filter(
      (c) =>
        c[2] === "shell" &&
        c[3] === "input" &&
        ((c[4] === "keyevent" && c[5] === "279") ||
          (c[4] === "keycombination" && c[5] === "113" && c[6] === "50")),
    );
    expect(pasteCalls).toEqual([]);
  });

  test("rejects oversized non-ASCII text before calling adb", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-oversized-unicode", "exit 0");
    const huge = "가".repeat(Math.ceil(CLIPBOARD_MAX_BYTES / 3) + 1);
    const out = await stub.dispatch({ verb: "type", params: { text: huge } });
    expect(out).toMatchObject({
      answered: true,
      reply: { ok: false, error: expect.stringContaining(`at most ${CLIPBOARD_MAX_BYTES} fit`) },
    });
    expect(readCalls()).toEqual([]);
  });

  test("uses ClipHelper set-file (not set-secret-file) for large non-secret payloads over 16384 bytes", async () => {
    const large = "가".repeat(6000);
    const { driver: stub, readCalls } = makeAdbStub("adb-large-clip", "exit 0");
    const res = await writeClipboard({ driver: stub, platform: "android", text: large });
    expect(res).toEqual({ ok: true });

    const all = readCalls();
    expect(all.some((c) => c[3] === "'cmd'" && c[4] === "'clipboard'")).toBe(false);
    expect(all.some((c) => c[2] === "shell" && c[3]?.includes(`${CLIP_HELPER_CLASS} set-file `))).toBe(true);
    expect(all.some((c) => c[2] === "shell" && c[3]?.includes(`${CLIP_HELPER_CLASS} set-secret-file `))).toBe(false);
    expect(all.some((c) => c[2] === "shell" && c[3] === "rm" && c[4] === "-f")).toBe(true);
  });

  test("pastes non-ASCII text with Ctrl+V, which Flutter text fields handle and KEYCODE_PASTE does not", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-paste-ctrl-v", "exit 0");
    expect(await stub.dispatch({ verb: "type", params: { text: "شاورما" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([
      ["-s", "emulator-5554", "shell", "'cmd'", "'clipboard'", "'set-text'", "'شاورما'"],
      ["-s", "emulator-5554", "shell", "getprop", "ro.build.version.sdk"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
    ]);
  });

  test("falls back to KEYCODE_PASTE when input has no keycombination command", async () => {
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-paste-no-combo",
      `if [ "$5" = "keycombination" ]; then echo 'Error: Unknown command: keycombination'; fi\nexit 0`,
    );
    expect(await stub.dispatch({ verb: "type", params: { text: "쿠팡" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls().slice(1)).toEqual([
      ["-s", "emulator-5554", "shell", "getprop", "ro.build.version.sdk"],
      ["-s", "emulator-5554", "shell", "input", "keycombination", "113", "50"],
      ["-s", "emulator-5554", "shell", "input", "keyevent", "279"],
    ]);
  });

  test("uses KEYCODE_PASTE directly on Android 12/12L (API 31-32) and caches SDK level across pastes", async () => {
    for (const api of ["31", "32"]) {
      const { driver: stub, readCalls } = makeAdbStub(
        `adb-paste-api-${api}`,
        `if [ "$3" = "shell" ] && [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then\n`
          + `  printf '${api}\\n'\n`
          + `fi\n`
          + `exit 0`,
      );
      expect(await stub.dispatch({ verb: "type", params: { text: "강남" } })).toMatchObject({
        answered: true,
        reply: { ok: true },
      });
      expect(await stub.dispatch({ verb: "type", params: { text: "쿠팡" } })).toMatchObject({
        answered: true,
        reply: { ok: true },
      });

      const calls = readCalls();
      expect(calls.filter((c) => c[2] === "shell" && c[3] === "getprop")).toHaveLength(1);
      expect(calls.filter((c) => c[2] === "shell" && c[3] === "input" && c[4] === "keycombination")).toEqual([]);
      expect(calls.filter((c) => c[2] === "shell" && c[3] === "input" && c[4] === "keyevent" && c[5] === "279")).toHaveLength(2);
    }
  });

  test("uses Ctrl+V on Android 13+ (API 33+) and caches SDK level across pastes", async () => {
    const { driver: stub, readCalls } = makeAdbStub(
      "adb-paste-api-33",
      `if [ "$3" = "shell" ] && [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then\n`
        + `  printf '33\\n'\n`
        + `fi\n`
        + `exit 0`,
    );
    expect(await stub.dispatch({ verb: "type", params: { text: "강남" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(await stub.dispatch({ verb: "type", params: { text: "쿠팡" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });

    const calls = readCalls();
    expect(calls.filter((c) => c[2] === "shell" && c[3] === "getprop")).toHaveLength(1);
    expect(calls.filter((c) => c[2] === "shell" && c[3] === "input" && c[4] === "keycombination" && c[5] === "113" && c[6] === "50")).toHaveLength(2);
    expect(calls.filter((c) => c[2] === "shell" && c[3] === "input" && c[4] === "keyevent" && c[5] === "279")).toEqual([]);
  });

  test("supports key verb with 'paste' key name (KEYCODE_PASTE = 279)", async () => {
    const { driver: stub, readCalls } = makeAdbStub("adb-key-paste", "exit 0");
    expect(await stub.dispatch({ verb: "key", params: { key: "paste" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(readCalls()).toEqual([["-s", "emulator-5554", "shell", "input", "keyevent", "279"]]);
  });
});

describe("AdbDriver capture of a screen that does not go idle", () => {
  const IDLE = "ERROR: could not get idle state.";
  const capture = (name: string, fallback: string, signal?: AbortSignal) => makeArgvAdbStub(name,
    `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then echo "${IDLE}"\n`
    + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ]; then ${fallback}\n`
    + `elif [ "$3" = "exec-out" ] && [ "$4" = "cat" ]; then echo "cat: no such file"; exit 1\n`
    + "fi").driver.capture({ captureType: "test", sessionId: "test" }, signal);

  test("names the cause when the second dump runs out of time", async () => {
    const out = await capture("adb-not-idle-timeout", "exec sleep 5", AbortSignal.timeout(500));
    expect(out).toMatchObject({ answered: false, status: 503, error: expect.stringContaining("could not get idle state") });
  });

  test("names the cause when the second dump fails too", async () => {
    const out = await capture("adb-not-idle-twice", `echo "${IDLE}"`);
    expect(out).toMatchObject({ answered: false, status: 503, error: expect.stringContaining("could not get idle state") });
  });

  test("falls back directly to a single-window compressed file dump on not-idle and removes the file", async () => {
    const xml = '<hierarchy rotation="0"><node package="demo.app" bounds="[0,0][300,300]" text="Recovered" /></hierarchy>';
    const { driver: stub, readCalls } = makeArgvAdbStub(
      "adb-not-idle-compressed-ok",
      `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' "${IDLE}"\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ] && [ "$5" = "dump" ] && [ "$6" = "--compressed" ]; then\n`
        + `  printf 'UI hierchary dumped to: %s\\n' "$7"\n`
        + `elif [ "$3" = "exec-out" ] && [ "$4" = "cat" ]; then\n`
        + `  printf '%s\\n' '${xml}'\n`
        + `fi`,
    );
    const out = await stub.capture({ captureType: "state" });
    if (!out.answered) throw new Error(out.error);
    expect(out.reply.nodes?.map((n) => n.text)).toEqual(["Recovered"]);

    const all = readCalls();
    const fileDumps = all.filter((c) => c[2] === "shell" && c[3] === "uiautomator" && c[4] === "dump");
    expect(fileDumps).toHaveLength(1);
    expect(fileDumps[0]?.[5]).toBe("--compressed");
    const dumpPath = fileDumps[0]?.[6] ?? "";
    expect(dumpPath).toMatch(/^\/data\/local\/tmp\/lusor-ui-[0-9a-f-]{36}\.xml$/);
    expect(fileDumps[0]).not.toContain("--windows");

    const catIdx = all.findIndex((c) => c[2] === "exec-out" && c[3] === "cat" && c[4] === dumpPath);
    const rmIdx = all.findIndex((c) => c[2] === "shell" && c[3] === "rm" && c[4] === "-f" && c[5] === dumpPath);
    expect(catIdx).toBeGreaterThan(-1);
    expect(rmIdx).toBeGreaterThan(catIdx);
  });

  test("preserves distinct fallback error detail alongside not-idle and skips cat when dump fails", async () => {
    const { driver: stub, readCalls } = makeArgvAdbStub(
      "adb-not-idle-compressed-denied",
      `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' "${IDLE}"\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf 'Permission denied\\n' >&2\n`
        + `  exit 1\n`
        + `fi`,
    );
    const out = await stub.capture({ captureType: "state" });
    expect(out).toMatchObject({ answered: false, status: 503 });
    if (out.answered) throw new Error("expected capture to fail");
    expect(out.error).toContain("could not get idle state");
    expect(out.error).toContain("Permission denied");

    const all = readCalls();
    expect(all.some((c) => c[2] === "exec-out" && c[3] === "cat")).toBe(false);
    const fileDump = all.find((c) => c[2] === "shell" && c[3] === "uiautomator" && c[4] === "dump");
    expect(fileDump?.[5]).toBe("--compressed");
    const dumpPath = fileDump?.[6] ?? "";
    expect(all).toContainEqual(["-s", "emulator-5554", "shell", "rm", "-f", dumpPath]);
  });

  test("preserves cat error detail alongside not-idle when reading the compressed dump fails", async () => {
    const { driver: stub, readCalls } = makeArgvAdbStub(
      "adb-not-idle-cat-failed",
      `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' "${IDLE}"\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf 'UI hierchary dumped to: %s\\n' "$7"\n`
        + `elif [ "$3" = "exec-out" ] && [ "$4" = "cat" ]; then\n`
        + `  printf 'cat: Permission denied\\n' >&2\n`
        + `  exit 1\n`
        + `fi`,
    );
    const out = await stub.capture({ captureType: "state" });
    expect(out).toMatchObject({ answered: false, status: 503 });
    if (out.answered) throw new Error("expected capture to fail");
    expect(out.error).toContain("could not get idle state");
    expect(out.error).toContain("Permission denied");

    const all = readCalls();
    const fileDump = all.find((c) => c[2] === "shell" && c[3] === "uiautomator" && c[4] === "dump");
    const dumpPath = fileDump?.[6] ?? "";
    expect(all).toContainEqual(["-s", "emulator-5554", "shell", "rm", "-f", dumpPath]);
  });

  test("stops before cat on exit-0 uppercase ERROR not-idle without duplicating fallback detail", async () => {
    const { driver: stub, readCalls } = makeArgvAdbStub(
      "adb-not-idle-exit0-uppercase",
      `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' "${IDLE}"\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' "${IDLE}"\n`
        + `fi`,
    );
    const out = await stub.capture({ captureType: "state" });
    expect(out).toMatchObject({ answered: false, status: 503 });
    if (out.answered) throw new Error("expected capture to fail");
    expect(out.error).toContain("could not get idle state");
    expect(out.error).not.toContain("fallback:");
    expect(readCalls().some((c) => c[2] === "exec-out" && c[3] === "cat")).toBe(false);
  });

  test("retries once with --compressed when no-active-window uncompressed fallback hits not-idle", async () => {
    const noActive = '<displays><display id="0"><window id="10" layer="1" active="false" type="TYPE_APPLICATION">'
      + '<hierarchy rotation="0"><node package="demo.app" bounds="[0,0][300,300]" text="Background" /></hierarchy>'
      + '</window></display></displays>';
    const compressedXml = '<hierarchy rotation="0"><node package="demo.app" bounds="[0,0][300,300]" text="Compressed" /></hierarchy>';
    const { driver: stub, readCalls } = makeArgvAdbStub(
      "adb-no-active-uncompressed-not-idle",
      `if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then\n`
        + `  printf '%s\\n' '${noActive}'\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ] && [ "$5" = "dump" ] && [ "$6" = "--compressed" ]; then\n`
        + `  printf 'UI hierchary dumped to: %s\\n' "$7"\n`
        + `elif [ "$3" = "shell" ] && [ "$4" = "uiautomator" ] && [ "$5" = "dump" ]; then\n`
        + `  printf '%s\\n' "${IDLE}"\n`
        + `elif [ "$3" = "exec-out" ] && [ "$4" = "cat" ]; then\n`
        + `  printf '%s\\n' '${compressedXml}'\n`
        + `fi`,
    );
    const out = await stub.capture({ captureType: "state" });
    if (!out.answered) throw new Error(out.error);
    expect(out.reply.nodes?.map((n) => n.text)).toEqual(["Compressed"]);

    const all = readCalls();
    const fileDumps = all.filter((c) => c[2] === "shell" && c[3] === "uiautomator" && c[4] === "dump");
    expect(fileDumps).toHaveLength(2);
    const dumpPath = fileDumps[0]?.[5] ?? "";
    expect(dumpPath).toMatch(/^\/data\/local\/tmp\/lusor-ui-[0-9a-f-]{36}\.xml$/);
    expect(fileDumps[0]).toEqual(["-s", "emulator-5554", "shell", "uiautomator", "dump", dumpPath]);
    expect(fileDumps[1]).toEqual(["-s", "emulator-5554", "shell", "uiautomator", "dump", "--compressed", dumpPath]);
    expect(all).toContainEqual(["-s", "emulator-5554", "exec-out", "cat", dumpPath]);
    expect(all).toContainEqual(["-s", "emulator-5554", "shell", "rm", "-f", dumpPath]);
  });
});

describe("argvLogScript", () => {
  test("serializes concurrent stub invocations without interleaving records or leaving a lock file", async () => {
    const bin = join(dir, "adb-concurrent-log");
    const logPath = `${bin}.log`;
    writeFileSync(bin, argvLogScript(), { mode: 0o755 });

    const count = 20;
    const expected = Array.from({ length: count }, (_, i) => [
      "-s",
      "emulator-5554",
      "shell",
      `cmd-${i}`,
      `arg-${i}`,
    ]);

    const exits = await Promise.all(
      expected.map(async (args) => {
        const proc = Bun.spawn([bin, ...args], { stdout: "ignore", stderr: "ignore" });
        return proc.exited;
      }),
    );

    expect(exits).toEqual(Array<number>(count).fill(0));
    expect(existsSync(`${bin}.lock`)).toBe(false);

    const recorded = readArgvLog(logPath);
    expect(recorded).toHaveLength(count);
    const sortKey = (args: string[]) => args.join("\0");
    expect([...recorded].sort((a, b) => sortKey(a).localeCompare(sortKey(b)))).toEqual(
      [...expected].sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
    );
  });
});

describe("Android permission-prompt untargeted typing guard", () => {
  test("isAndroidPermissionPrompt matches all 4 packages case-insensitively, OEM GrantPermissionsActivity, and excludes com.termux", () => {
    const packages = [
      "com.google.android.permissioncontroller",
      "com.android.permissioncontroller",
      "com.google.android.packageinstaller",
      "com.android.packageinstaller",
    ];
    expect(ANDROID_PERMISSION_PROMPT_PACKAGES.size).toBe(4);
    for (const pkg of packages) {
      expect(ANDROID_PERMISSION_PROMPT_PACKAGES.has(pkg)).toBe(true);
      expect(isAndroidPermissionPrompt(pkg)).toBe(true);
      expect(isAndroidPermissionPrompt(`  ${pkg.toUpperCase()}  `)).toBe(true);
    }
    expect(
      isAndroidPermissionPrompt(
        "com.lbe.security.miui",
        "com.lbe.security.miui/com.android.packageinstaller.permission.ui.GrantPermissionsActivity",
      ),
    ).toBe(true);
    expect(isAndroidPermissionPrompt("com.termux")).toBe(false);
    expect(isAndroidPermissionPrompt("com.termux", "com.termux/.app.TermuxActivity")).toBe(false);
  });

  test("AdbDriver.guardUntargetedType refuses permission prompts and OEM GrantPermissionsActivity", async () => {
    const cases = [
      {
        name: "adb-guard-google-perm",
        pkg: "com.google.android.permissioncontroller",
        line: "topResumedActivity=ActivityRecord{1 u0 com.google.android.permissioncontroller/com.android.permissioncontroller.permission.ui.GrantPermissionsActivity t1}",
      },
      {
        name: "adb-guard-aosp-perm",
        pkg: "com.android.permissioncontroller",
        line: "mResumedActivity: ActivityRecord{2 u0 com.android.permissioncontroller/.permission.ui.GrantPermissionsActivity t2}",
      },
      {
        name: "adb-guard-google-installer",
        pkg: "com.google.android.packageinstaller",
        line: "topResumedActivity=ActivityRecord{3 u0 com.google.android.packageinstaller/com.android.packageinstaller.permission.ui.GrantPermissionsActivity t3}",
      },
      {
        name: "adb-guard-aosp-installer",
        pkg: "com.android.packageinstaller",
        line: "topResumedActivity=ActivityRecord{4 u0 com.android.packageinstaller/.PackageInstallerActivity t4}",
      },
      {
        name: "adb-guard-oem-grant",
        pkg: "com.lbe.security.miui",
        line: "topResumedActivity=ActivityRecord{5 u0 com.lbe.security.miui/com.android.packageinstaller.permission.ui.GrantPermissionsActivity t5}",
      },
    ];
    for (const c of cases) {
      const stub = makeArgvAdbStub(c.name, `printf '%s\\n' "${c.line}"`);
      expect(await stub.driver.guardUntargetedType()).toEqual({
        ok: false,
        error: androidPermissionPromptTypeError(c.pkg),
      });
    }
  });

  test("AdbDriver.guardUntargetedType allows com.termux and fails open on empty or failing dumpsys", async () => {
    const termux = makeArgvAdbStub(
      "adb-guard-termux",
      `printf 'topResumedActivity=ActivityRecord{6 u0 com.termux/.app.TermuxActivity t6}\\n'`,
    );
    expect(await termux.driver.guardUntargetedType()).toEqual({ ok: true });

    const empty = makeArgvAdbStub("adb-guard-empty", "exit 0");
    expect(await empty.driver.guardUntargetedType()).toEqual({ ok: true });

    const failing = makeArgvAdbStub("adb-guard-fail", "echo 'dumpsys failed' >&2; exit 1");
    expect(await failing.driver.guardUntargetedType()).toEqual({ ok: true });
  });

  test("AdbDriver.guardUntargetedType rethrows when caller signal is aborted and verb('type') stays zero extra dumpsys calls", async () => {
    const controller = new AbortController();
    controller.abort(new Error("caller aborted"));
    const abortedStub = makeArgvAdbStub("adb-guard-aborted", "exit 0");
    await expect(abortedStub.driver.guardUntargetedType(controller.signal)).rejects.toThrow("caller aborted");
    expect(abortedStub.readCalls()).toEqual([]);

    const typeStub = makeArgvAdbStub("adb-type-no-dumpsys", "exit 0");
    expect(await typeStub.driver.dispatch({ verb: "type", params: { text: "hello" } })).toMatchObject({
      answered: true,
      reply: { ok: true },
    });
    expect(typeStub.readCalls()).toEqual([["-s", "emulator-5554", "shell", "input", "text", "hello"]]);
  });
});
