# Lusor Android engine

Lusor Android engine is a headless on-device Android UI capture and input engine compiled into a single DEX file (`out/classes.dex`). Push it to a phone or emulator and invoke it with `app_process` over ADB, with no APK install, no accessibility service enrollment, and no IME setup.

It works over Wi-Fi ADB (`adb connect` or Wireless Debugging), USB ADB, or an Android Emulator.

## Requirements

- JDK 17 (`javac`) to compile
- Android SDK platform API 34 (`platforms/android-34/android.jar`) to compile
- Android SDK build-tools 34.0.0 (`build-tools/34.0.0/d8`) to build the DEX
- Zero third-party JAR dependencies
- `adb` and `python3` on the host to run `run-local-smoke.sh`

## Build

```bash
bash build.sh
```

`build.sh` compiles `src/` and `local/` (including `local/com/lusor/agent/LocalMain.java`) with `javac -source 11 -target 11` and packages them with `d8 --min-api 26` into `out/classes.dex`. Override tool paths with `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `JAVA_HOME`, `ANDROID_JAR`, `D8`, or `JAVAC`.

## Run on a device

Push `out/classes.dex` to any device connected over Wi-Fi ADB, USB ADB, or an Android Emulator, then invoke `com.lusor.agent.LocalMain`:

```bash
DEVICE=emulator-5554
adb -s "$DEVICE" push out/classes.dex /data/local/tmp/lusor-android-engine.dex
adb -s "$DEVICE" shell "CLASSPATH=/data/local/tmp/lusor-android-engine.dex /system/bin/app_process /system/bin com.lusor.agent.LocalMain --help"
adb -s "$DEVICE" shell "CLASSPATH=/data/local/tmp/lusor-android-engine.dex /system/bin/app_process /system/bin com.lusor.agent.LocalMain ping"
adb -s "$DEVICE" shell "CLASSPATH=/data/local/tmp/lusor-android-engine.dex /system/bin/app_process /system/bin com.lusor.agent.LocalMain capture"
```

Remove the temporary file when finished:

```bash
adb -s "$DEVICE" shell rm -f /data/local/tmp/lusor-android-engine.dex
```

## Smoke check

Run the local Settings read, tap, and back smoke script against an unlocked device or emulator by passing its explicit ADB serial:

```bash
DEVICE=emulator-5554 bash run-local-smoke.sh
```

The smoke script requires `adb`, `python3`, and English Settings homepage labels (such as `Network & internet`, `Connections`, `Battery`, `Display`, `Storage`, `Apps`, or `System`). Each run pushes `out/classes.dex` to a unique temporary file at `/data/local/tmp/lusor-android-engine-smoke-<pid>-<rand>.dex` and writes device stderr to a matching `.err` file. It then opens Android Settings, confirms the Settings homepage and an exact visible navigation row, taps that row, checks destination-specific evidence on the opened screen, presses Back, and confirms return to Settings home. Finally, it removes only its own temporary `.dex` and `.err` files, verifies their removal, and prints JSON evidence.

The JSON smoke report includes the device serial, model, and visible screen labels. Redact sensitive values before sharing it.

## Supported commands

`com.lusor.agent.LocalMain` accepts one-shot CLI arguments, legacy newline-delimited JSON on stdin (`serve-stdin`), or resident daemon mode (`serve` / `--serve`). CLI commands enforce strict argument counts; passing unexpected extra or missing arguments exits with status 2 without running any input or capture action.

| Command | Arguments | What it does |
| --- | --- | --- |
| `--help`, `-h`, `help` | none | Prints CLI usage and exits 0 |
| `ping` | none | Prints local mode, PID, UID, and logical display dimensions (`null` if unavailable) |
| `display` | none | Prints logical display width and height, or returns `"ok": false` if unavailable |
| `clock` | none | Prints device epoch time, local timestamp, timezone, and UTC offset |
| `capture` | none | Captures the current structured accessibility UI tree as JSON, including interactive overlay and IME windows |
| `tap` | `[--humanize] x y [hold_ms]` | Injects a tap or long press at non-negative coordinates (`hold_ms` integer `300` to `3000`; `--humanize` uses jittered coordinates and natural hold timing and cannot combine with `hold_ms`) |
| `swipe` | `[--humanize] x1 y1 x2 y2 [duration_ms]` | Injects a swipe (`duration_ms` integer `1` to `5000`, default `300`; `--humanize` follows a curved eased path) |
| `swipe-catch` | `x1 y1 x2 y2 [duration_ms [after_ms [hold_ms [back_px]]]]` | Injects a guarded flick followed by a catch that stops list glide (`duration_ms` integer `1` to `5000`, default `300`) |
| `held-drag` | `x1 y1 x2 y2 [duration_ms [hold_ms]]` | Injects a drag that holds stationary before lift (`duration_ms` integer `1` to `5000`, default `300`; `hold_ms` clamped to `150` to `500`) |
| `key` | `code\|back\|home\|recents\|enter\|del` | Injects an Android key event (`code` integer `0` to `1000`) |
| `type` | `[--humanize] text` | Types text into the focused field (max `4096` characters, or `750` with `--humanize`) |
| `clear` | none | Clears text in the focused field |
| `serve-stdin` | none | Reads one JSON request per line (`{"op": "..."}`, max `65536` characters per line) and writes one JSON reply per line until EOF or `{"op": "quit"}` |
| `serve`, `--serve` | `[--socket <name>\|--stdio] [--idle-secs <N>] [--client-timeout-ms <N>]` | Runs a warm resident daemon over an Android abstract Unix socket (`LocalServerSocket`, default `lusor-local-engine`) or stdio NDJSON (`--stdio`) |

### Resident daemon mode (`serve` / `--serve`)

Resident mode keeps `UiAutomation` and `UiCapture` warm across requests in a single `app_process` instance, avoiding cold JVM startup on every action.

Start on a device and forward the abstract socket over ADB (Wi-Fi ADB, USB ADB, or Android Emulator):

```bash
DEVICE=emulator-5554
adb -s "$DEVICE" push out/classes.dex /data/local/tmp/lusor-android-engine.dex
adb -s "$DEVICE" shell "CLASSPATH=/data/local/tmp/lusor-android-engine.dex /system/bin/app_process /system/bin com.lusor.agent.LocalMain --serve --socket lusor-local-engine --idle-secs 300"
adb -s "$DEVICE" forward tcp:27183 localabstract:lusor-local-engine
```

Flags:

- `--socket <name>`: Abstract Unix socket name matching `[A-Za-z0-9._-]{1,64}` (default `lusor-local-engine`). Cannot be combined with `--stdio`. Connections are restricted to peers with the same UID (such as `shell` through `adb forward`) or `root`.
- `--stdio`: Serves the same NDJSON protocol on stdin and stdout instead of opening a local socket.
- `--idle-secs <N>`: Automatic idle shutdown timeout in seconds (`0` to `86400`, default `300`). Set `0` to stay alive until `shutdown`. Applies to `--socket` mode.
- `--client-timeout-ms <N>`: Per-client socket read timeout in milliseconds (`100` to `300000`, default `15000`).

When `--socket` mode finishes binding, it writes one ready line to stdout:

```json
{"ok":true,"event":"ready","mode":"daemon","transport":"local-socket","socket":"lusor-local-engine","pid":12345,"uid":2000,"idle_secs":300,"client_timeout_ms":15000,"protocol_version":1,"warm":true}
```

#### Daemon NDJSON protocol

Each line is a strict JSON object (at most `65536` characters) with optional `id` (string or exact integer), required `op`, and optional `args` object. Successful replies include `ok: true`, `op`, a monotonic `seq` screen revision counter (incremented on `state`/`snapshot`/`capture` reads and on screen-mutating actions), and `data`. Error replies return `ok: false` and `error` without echoing malformed input or typed text.

```json
{"id": "1", "op": "ping"}
{"id": "2", "op": "version"}
{"id": "3", "op": "snapshot", "args": {"ime_window": true}}
{"id": "4", "op": "tap", "args": {"x": 540, "y": 1200, "humanize": false}}
{"id": "5", "op": "longTap", "args": {"x": 540, "y": 1200, "duration_ms": 600}}
{"id": "6", "op": "type", "args": {"text": "hello", "clear": false, "humanize": false}}
{"id": "7", "op": "swipe", "args": {"x1": 540, "y1": 1800, "x2": 540, "y2": 500, "duration_ms": 300, "humanize": false}}
{"id": "8", "op": "swipe_catch", "args": {"x1": 540, "y1": 1800, "x2": 540, "y2": 500}}
{"id": "9", "op": "held_drag", "args": {"x1": 540, "y1": 1800, "x2": 540, "y2": 500, "hold_ms": 200}}
{"id": "10", "op": "press", "args": {"key": "back"}}
{"id": "11", "op": "open", "args": {"package": "com.android.settings"}}
{"id": "12", "op": "open", "args": {"url": "https://example.com"}}
{"id": "13", "op": "screenshot", "args": {"format": "png"}}
{"id": "14", "op": "shutdown"}
```

Supported daemon ops: `ping`, `version`, `display`, `clock`, `state` (aliases: `snapshot`, `capture`), `tap`, `longTap` (`long_tap`, `long-tap`), `swipe`, `swipe_catch` (`swipe-catch`), `held_drag` (`held-drag`), `press` (`key`), `type`, `clear`, `open` (`package`/`app`, optional `activity`, `url`/`uri`, or `target`), `screenshot` (`format`: `png`, `jpeg`, or `rgb24`; optional `quality` and `max_width`), and `shutdown` (`quit`, `exit`).

### JVM protocol tests

Run the host JVM protocol, flag validation, timeout, and idle shutdown checks:

```bash
bash run-jvm-tests.sh
```

### `serve-stdin` JSON protocol

Each request line must be a single strict JSON object with a string `op` field and no trailing tokens. Explicit `null` values are rejected rather than replaced with defaults, and integer parameters require exact whole-number JSON values. Malformed lines return a fixed `"invalid JSON request"` error without echoing the input line, and oversized lines are drained safely without buffering the full line.

```json
{"op": "ping"}
{"op": "capture", "opts": {"ime_window": true, "max_depth": 40}}
{"op": "tap", "x": 540, "y": 1200, "count": 2, "interval_ms": 120}
{"op": "tap", "x": 540, "y": 1200, "hold_ms": 600}
{"op": "swipe", "x1": 540, "y1": 1800, "x2": 540, "y2": 500, "duration_ms": 300}
{"op": "swipe_catch", "x1": 540, "y1": 1800, "x2": 540, "y2": 500, "duration_ms": 300, "catch_after_ms": 150, "catch_hold_ms": 150, "catch_back_px": 40}
{"op": "held_drag", "x1": 540, "y1": 1800, "x2": 540, "y2": 500, "duration_ms": 300, "hold_ms": 200}
{"op": "key", "key_code": 4}
{"op": "type", "text": "hello", "secret": false}
{"op": "quit"}
```

Parameter bounds and reply details:

- **Tap gestures.** `count` accepts integers `1` to `10`, `interval_ms` accepts integers `40` to `500` (default `120`), and `hold_ms` accepts integers `300` to `3000`. `hold_ms` cannot be combined with `count > 1`. Optional boolean `humanize` (default `false`) applies coordinate jitter and 45 to 110 ms hold timing, and cannot be combined with `count > 1` or `hold_ms`.
- **Input focus after a tap (`await_focus`).** `version` includes `"tap_focus"` in `capabilities`. In daemon mode, `tap` accepts optional boolean `await_focus` (default `false`) for a tap that is meant to focus a text field. It cannot be combined with `count > 1` or `hold_ms`. The daemon reads the node with input focus before and after the tap and adds `focus` to the reply: `taken` (input focus is at the tap point, or left the node that had it), `kept` (the node that had input focus still has it and is not at the tap point, so typed text would go there; `focus_bounds` gives its left, top, right, and bottom), `none` (no node has input focus), or `unknown` (input focus could not be read). The reply stays `"ok": true` in every case, because the tap was sent. The daemon reads once after the tap and waits only in the `kept` case, for at most 500 ms, in case the app moves focus a moment later. `focus_wait_ms` reports the wait.
- **Humanized motion (`humanize`).** `version` advertises `"humanize": true` and includes `"humanize"` in `capabilities`. `tap`, `swipe`, and `type` accept optional boolean `humanize` (default `false`) in daemon mode and `serve-stdin`, and `--humanize` on the CLI. Humanized swipes follow a curved eased path with variable touch contact. Humanized typing adds per-key timing within a 6000 ms budget and accepts up to `750` characters.
- **Guarded flick-catch (`swipe_catch`).** Optional `catch_after_ms` clamps to `0` to `300` (default `150`), `catch_hold_ms` clamps to `100` to `300` (default `150`), and `catch_back_px` defaults to `0`. Replies include `skip_reason` (`null` when the catch ran, or a reason such as `end_on_toggle`, `end_on_control`, `end_on_overlay`, `end_outside_list`, `end_not_readable`, or `no_room` when the catch was skipped to avoid pressing a control or open keyboard).
- **Text entry (`type`).** `text` must be a JSON string (at most `4096` characters). Android's virtual keyboard key map only injects characters that map directly to key events; supplementary characters (such as emoji) and unmappable characters are rejected before any key event is sent. If the input system rejects or fails an event mid-string, `type` stops injecting, releases any pressed keys, returns `"ok": false` with `injected` and `expected` counts, and never echoes the text.

## License

MIT License. See [LICENSE](LICENSE).
