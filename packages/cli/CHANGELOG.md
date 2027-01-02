# Changelog

## [0.2.14] (2027-01-02)

### Fixed

- **Samsung One UI notification timestamps with date suffixes.** Preserved Samsung notification timestamps that include date suffixes in `positiveTime()` inside the bundled `@lusor/local` shortcut parser. [#453](https://github.com/lusor-ai/lusor/pull/453) by [@omkarjainak](https://github.com/omkarjainak).

## [0.2.13] (2027-01-02)

### Security

- **Nested and numeric secret redaction in local step recordings.** Redacted secrets inside nested action payloads and numeric secret values in `LocalStepRecorder` so those sensitive fields are redacted in saved recordings. [#442](https://github.com/lusor-ai/lusor/pull/442) by [@omkarjainak](https://github.com/omkarjainak).
- **`AutoCompleteTextView` recognition in `send-guard`.** Treated `AutoCompleteTextView` fields as editable inputs in `send-guard` so recipient and send-screen checks cover autocomplete compose fields. [#435](https://github.com/lusor-ai/lusor/pull/435) by [@omkarjainak](https://github.com/omkarjainak).

### Fixed

- **Android accessibility subtree drops on node hash collisions (when paired with the updated Android engine DEX).** Replaced hash-code-only visited tracking in `apps/android-engine` `UiCapture.Walker` with node equality tracking and deferred identity-deduplicated recycling so sibling calendar and list subtrees are not dropped on `hashCode()` collisions. [#255](https://github.com/lusor-ai/lusor/pull/255) by [@murtazabaanihali](https://github.com/murtazabaanihali); real-device regression testing by [@tawakuliKH](https://github.com/tawakuliKH) ([#396](https://github.com/lusor-ai/lusor/pull/396)); fixes [lusor-ai/phone-cli#71](https://github.com/lusor-ai/phone-cli/issues/71).
- **Zero-width space screen label fallback.** Ignored zero-width spaces and ECMAScript whitespace when selecting screen labels so formatted nodes fall back to readable `content_desc` labels. [#315](https://github.com/lusor-ai/lusor/pull/315) by [@omkarjainak](https://github.com/omkarjainak).
- **Upfront `fill` validation before tapping.** Validated `fill` text before tapping the target element in `InteractEngine` so invalid input fails without focusing the field. [#438](https://github.com/lusor-ai/lusor/pull/438) by [@omkarjainak](https://github.com/omkarjainak).
- **Sub-millisecond `longTap` duration guard.** Rejected `longTap` `durationMs` values below 1 ms in `InteractEngine` instead of rounding them down to zero. [#443](https://github.com/lusor-ai/lusor/pull/443) by [@omkarjainak](https://github.com/omkarjainak).
- **Android `am` and `monkey` command-echo false failures.** Skipped echoed `am` and `monkey` command lines in `AdbDriver.shellFailure` so valid app launches do not fail on echoed output. [#452](https://github.com/lusor-ai/lusor/pull/452) by [@omkarjainak](https://github.com/omkarjainak).

## [0.2.12] (2027-01-01)

### Added

- **CLI `--direct-file` input and PowerShell JSON guidance.** Added `--direct-file <path>` (including `-` for `stdin`) to `lusor interact` so direct action JSON payloads work on Windows PowerShell and POSIX shells without quoting issues, and documented PowerShell JSON usage in `README.md`. [#321](https://github.com/lusor-ai/lusor/pull/321) by [@kunalnios44-ctrl](https://github.com/kunalnios44-ctrl).
- **Opt-in `--humanize` natural touch motion.** Added `--humanize` (or `LUSOR_HUMANIZE=1`) for jittered taps, curved swipes, and paced typing on local Android runs using the local Android engine DEX (`apps/android-engine/out/classes.dex` or `LUSOR_ANDROID_ENGINE_DEX`), falling back to standard `adb` input with a warning when unavailable.
- **Canonical `chrome:v1` app-map screen fingerprinting.** Upgraded local app-map screen fingerprinting to canonical `chrome:v1` so stable screen chrome hashes consistently across runs.
- **Expanded number verification in JSON scrapes.** Extended `ShownNumbers` to recognize Chinese and Japanese `万` and `億` units ([#188](https://github.com/lusor-ai/lusor/pull/188) by [@jzx-bit](https://github.com/jzx-bit)), Indian `lakh` and `crore` units ([#203](https://github.com/lusor-ai/lusor/pull/203) by [@devazya](https://github.com/devazya)), and English `K`, `M`, `B`, `thousand`, `million`, and `billion` units ([#223](https://github.com/lusor-ai/lusor/pull/223) by [@CodingMava](https://github.com/CodingMava)) with exact decimal scaling.

### Security

- **Hindi send and pay controls and international phone numbers in `send-guard`.** Extended `send-guard` to recognize Hindi send and payment confirmation controls ([#380](https://github.com/lusor-ai/lusor/pull/380) by [@AnshChhikara001](https://github.com/AnshChhikara001)) and stopped refusing valid local or international phone numbers that lack a leading country code prefix ([#358](https://github.com/lusor-ai/lusor/pull/358) by [@Ankushyadav1712](https://github.com/Ankushyadav1712)).

### Fixed

- **Graceful recording flush and device cleanup on `SIGINT` and `SIGTERM`.** Handled `SIGINT` and `SIGTERM` during local CLI runs so active recordings flush cleanly and temporary device files are removed instead of leaving corrupted files behind. [#337](https://github.com/lusor-ai/lusor/pull/337) by [@RachitSrivastava12](https://github.com/RachitSrivastava12).
- **Clearer local model setup errors.** Surfaced actionable missing API key and unknown model errors directly instead of hiding them behind generic runtime exit messages. [#404](https://github.com/lusor-ai/lusor/pull/404) by [@AryanThakur01](https://github.com/AryanThakur01); fixes [#373](https://github.com/lusor-ai/lusor/issues/373) reported by [@AryanThakur01](https://github.com/AryanThakur01).
- **Off-screen tap and header tap guards.** Rejected rounded off-screen tap coordinates in `InteractEngine` ([#401](https://github.com/lusor-ai/lusor/pull/401) by [@am-selenephose](https://github.com/am-selenephose)) and avoided Tier 1 taps on non-clickable screen headers when an interactive control is available.
- **CLI diagnostics and `lusor init` TOML matching.** Surfaced malformed MCP client configs ([#298](https://github.com/lusor-ai/lusor/pull/298) by [@omkarjainak](https://github.com/omkarjainak)), incomplete video reader configs ([#305](https://github.com/lusor-ai/lusor/pull/305) by [@omkarjainak](https://github.com/omkarjainak)), missing local prerequisites ([#334](https://github.com/lusor-ai/lusor/pull/334) by [@omkarjainak](https://github.com/omkarjainak)), and non-2xx iOS WebDriverAgent HTTP status responses ([#187](https://github.com/lusor-ai/lusor/pull/187) by [@jzx-bit](https://github.com/jzx-bit)) in `lusor doctor`, and matched quoted and spaced `[mcp_servers.lusor]` TOML headers in `lusor init` ([#333](https://github.com/lusor-ai/lusor/pull/333) by [@omkarjainak](https://github.com/omkarjainak)).
- **Android capture, typing, and clearing reliability.** Retried `AdbDriver.dumpXml` with `--compressed` on Android 16 `could not get idle state` errors with fallback diagnostics (reported by [@Prabhat1702002](https://github.com/Prabhat1702002) in [#226](https://github.com/lusor-ai/lusor/issues/226)), guarded `clearFocused` Ctrl+A behind an Android 13 SDK check ([#201](https://github.com/lusor-ai/lusor/pull/201) by [@rohitsux](https://github.com/rohitsux)), supported targeted `fill(..., clear: false)` appends ([#186](https://github.com/lusor-ai/lusor/pull/186) by [@justhamzashahid](https://github.com/justhamzashahid)), refused horizontal tab (`\t`) input upfront on Android (reported by [@juanjosezap](https://github.com/juanjosezap) in [lusor-ai/phone-cli#33](https://github.com/lusor-ai/phone-cli/issues/33)), chunked fallback ASCII `adb shell input text` calls at 12 characters (reported by [@Anas-Saifi](https://github.com/Anas-Saifi) in [lusor-ai/phone-cli#28](https://github.com/lusor-ai/phone-cli/issues/28)), and read top-level `package_name` from `android-engine` captures.
- **Local iOS, XML parsing, format, and crawl reliability.** Tracked completed chunks on iOS typing retries ([#190](https://github.com/lusor-ai/lusor/pull/190) by [@justhamzashahid](https://github.com/justhamzashahid)), skipped warm navigation when iOS WDA reports app stopped ([#189](https://github.com/lusor-ai/lusor/pull/189) by [@jzx-bit](https://github.com/jzx-bit)), reported `timed_out` for WDA `type_secret` timeouts and routed `hold_ms: 0` taps to `/gestures/tap` ([#335](https://github.com/lusor-ai/lusor/pull/335) and [#338](https://github.com/lusor-ai/lusor/pull/338) by [@omkarjainak](https://github.com/omkarjainak)), parsed quoted `>` in `activeWindowXml` ([#299](https://github.com/lusor-ai/lusor/pull/299) by [@omkarjainak](https://github.com/omkarjainak)), mapped rows inserted above a persistent `Load more` row in `crawl-walk` ([#304](https://github.com/lusor-ai/lusor/pull/304) by [@omkarjainak](https://github.com/omkarjainak)), kept sibling `RecyclerView` lists inside one Android `ScrollView` ([#342](https://github.com/lusor-ai/lusor/pull/342) by [@omkarjainak](https://github.com/omkarjainak)), handled swipe coordinate aliases and `key_code` in repeat-cycle detection ([#331](https://github.com/lusor-ai/lusor/pull/331) by [@omkarjainak](https://github.com/omkarjainak)), recognized `XCUIElementTypeTextView` inputs ([#237](https://github.com/lusor-ai/lusor/pull/237) by [@cayde-6](https://github.com/cayde-6)), fell back to `content_desc` when `text` is whitespace-only ([#301](https://github.com/lusor-ai/lusor/pull/301) by [@omkarjainak](https://github.com/omkarjainak)), escaped double quotes in `resource_id` attributes ([#339](https://github.com/lusor-ai/lusor/pull/339) by [@omkarjainak](https://github.com/omkarjainak)), preserved decimal boundaries in `RowReading` (reported by [@AkhilTrivediX](https://github.com/AkhilTrivediX)), surfaced `409 screen_locked` frame errors as `PHONE_LOCKED`, and skipped `node_modules` in Windows check scripts ([#207](https://github.com/lusor-ai/lusor/pull/207) by [@devazya](https://github.com/devazya)).

## [0.2.11] (2026-12-29)

### Added

- **Opt-in Android input check in `lusor doctor`.** Added `--check-input` to probe `input keyevent 0` and print remediation steps when an OEM device blocks `INJECT_EVENTS`. Default `lusor doctor` runs still send no device input. [#175](https://github.com/lusor-ai/lusor/pull/175) by [@jzx-bit](https://github.com/jzx-bit); fixes [#165](https://github.com/lusor-ai/lusor/issues/165) reported by [@juanjosezap](https://github.com/juanjosezap).
- **iOS WebDriverAgent URL opening.** Wired `WdaDriver.openIntent` to `POST /inputs/open_url` so local iPhones and iOS Simulators open `http://` and `https://` web addresses directly. [#180](https://github.com/lusor-ai/lusor/pull/180) by [@rohitsux](https://github.com/rohitsux).
- **Fast synthesized iOS typing and host-side skill preload.** Wired `WdaDriver` to send `700` characters per second by default on `/inputs/type` (overridable via `LUSOR_IOS_TYPING_SPEED`, keeping `/inputs/secret` at the default cadence) and preloaded matching installed `SKILL.md` files into initial screens under `APP SKILL ALREADY LOADED`. [#174](https://github.com/lusor-ai/lusor/pull/174) by [@leonhelfinger](https://github.com/leonhelfinger).

### Security

- **Android permission-prompt guard on bare untargeted typing.** Refused bare untargeted Android `type` and `fill` calls when an Android system permission controller, package installer, or `GrantPermissions` dialog is in front so blind typing cannot accept a permission dialog. Targeted `fill` keeps zero extra device calls and normal apps continue working unchanged. Reported by [@juanjosezap](https://github.com/juanjosezap).

### Fixed

- **Attached Android popup windows in `uiautomator` dumps.** Queried `uiautomator dump --windows` and merged higher-layer application popups on display 0 so dropdowns and popup menus appear in local accessibility trees, falling back to single-window dumps on older Android builds. [#176](https://github.com/lusor-ai/lusor/pull/176) by [@jzx-bit](https://github.com/jzx-bit); fixes [#164](https://github.com/lusor-ai/lusor/issues/164) reported by [@Sohaibasif8532](https://github.com/Sohaibasif8532).
- **Short Korean, Chinese, and Japanese labels in scrape markdown.** Exempted 1 and 2 character Hangul, Han, Hiragana, and Katakana labels from `rowIcon` filtering in `pageMarkdown` while keeping icon font glyphs and bullets filtered out. [#183](https://github.com/lusor-ai/lusor/pull/183) by [@dudco](https://github.com/dudco); fixes [#182](https://github.com/lusor-ai/lusor/issues/182).
- **Korean number units in verified JSON scrapes.** Taught `ShownNumbers` to read `천`, `만`, `천만`, `억`, and `천억` units, decreasing-unit compounds, and leading negatives with exact decimal exponent scaling so `verifiedJson` keeps valid extracted numbers. [#184](https://github.com/lusor-ai/lusor/pull/184) by [@dudco](https://github.com/dudco); fixes [#181](https://github.com/lusor-ai/lusor/issues/181).
- **Screen-checker fallback validation and CLI archive hygiene.** Required primary screen-checker replies to pass caller-level answer validation before skipping fallback, hardened skill tarball PAX extraction ([#142](https://github.com/lusor-ai/lusor/pull/142) by [@BoutaharYouness](https://github.com/BoutaharYouness)), and fixed `adb` screenshot error reporting and `lusor doctor` edge cases ([#160](https://github.com/lusor-ai/lusor/pull/160), [#171](https://github.com/lusor-ai/lusor/pull/171) by [@Adrian93Box](https://github.com/Adrian93Box); [#166](https://github.com/lusor-ai/lusor/pull/166), [#170](https://github.com/lusor-ai/lusor/pull/170) by [@juanjosezap](https://github.com/juanjosezap)).

## [0.2.10] (2026-12-26)

### Breaking Changes

- Replaced `page.*` with flat `phone.*` methods in `lusor interact --code` and renamed internal mobile-agent tools from `device_*` to `phone_*`. Update `lusor interact --code` scripts from `page.*` to `phone.*` and rename custom `device_*` tool calls to `phone_*`.

### Added

- Added `lusor run --skill <path>` to load and test a local app skill directly on a connected device. [#108](https://github.com/lusor-ai/lusor/pull/108) by [@chiragdhunna](https://github.com/chiragdhunna).

### Fixed

- Pasted non-ASCII text on Android using Ctrl+V with `KEYCODE_PASTE` fallback so Unicode input lands reliably in Flutter apps across both `@lusor/local` ([#105](https://github.com/lusor-ai/lusor/pull/105) by [@ahmednfwela](https://github.com/ahmednfwela)) and the Rust `adb` driver ([#107](https://github.com/lusor-ai/lusor/pull/107) by [@ahmednfwela](https://github.com/ahmednfwela)).
- Shared `adb` `no permissions` state parsing across `lusor devices`, `lusor run`, `lusor doctor`, and `lusor browser`. [#102](https://github.com/lusor-ai/lusor/pull/102) by [@rockaneroll](https://github.com/rockaneroll).
- Hardened local `stale_ref` retry matching, top-level `phone_type` text payloads, Android prefilled placeholder clearing, and trailing iOS stream-miss handling.

## [0.2.9] (2026-12-25)

### Added

- Added iPhone `fill` support for native `XCUIElementTypePickerWheel` controls via WebDriverAgent `set_value`. [#94](https://github.com/lusor-ai/lusor/pull/94) by [@pavel-zolotov](https://github.com/pavel-zolotov).

### Security

- Added a hybrid send guard with an explicit `irreversible` flag, an 8-language backstop, a local BYOK confirmation checker, and a user-confirmed single-use screen-scoped send override.

## [0.2.8] (2026-12-25)

### Added

- Added `lusor skills list` and `lusor skills install` with `--lang en|ko` (defaulting to `en`, normalizing `en-*` and `ko-*` tags) for single-language skill installs (`SKILL.ko.md` installed as `SKILL.md`, translated `references/*.ko.md` replacing English counterparts, per-skill English fallback, clean `en` and `ko` switching, bounded downloads, and target confinement checks).
- Added `--lang en|ko` on local `lusor run` and `lusor interact` commands (forwarded through `LUSOR_SKILL_LANG`, normalized cleanly, and refused with exit code 2 on invalid values or with `--cloud`).

### Security

- Updated local destination checks (`send-guard`) to inspect enclosing clickable controls, sibling chip labels, and multi-word labelled icon buttons so suggested-reply chips trigger destination verification. Reported by [@dprolificanthropos](https://github.com/dprolificanthropos).

### Fixed

- Fixed concurrent test flakes in the local Android `adb` test suite on macOS and Linux Bash.

## [0.2.7]

- Added local Android Korean Hangul and full Unicode typing over `adb` via an embedded MIT clipboard helper and `KEYCODE_PASTE`, keeping pure ASCII on the fast `input text` path. Unicode `type_secret` inputs are marked `EXTRA_IS_SENSITIVE` on Android 13+ so system UI hides clipboard previews, then cleared after pasting.
- Refreshed Android `wm size` dynamically on every screen capture so foldable phones (such as Galaxy Z Fold and Flip) update display bounds mid-run without clipping elements.
- Added 9 Korean app names (Baemin, CatchTable, Coupang, KakaoMap, KakaoTalk, KORAIL, Naver, Naver Map, Olive Young) to `@lusor/format`.
- Updated lusor doctor to show different recovery steps for offline Android devices, missing USB permissions and pending authorization. [#87](https://github.com/lusor-ai/lusor/pull/87) by [@leonhelfinger](https://github.com/leonhelfinger).

## [0.2.6]

- Switched `lusor-ai`, `@lusor/local`, and `@lusor/agent-service` from `AGPL-3.0-only` to the MIT License.
- Added `--code-file <path>` (including `-` for stdin) to `lusor interact` so multi-line `page.*` scripts run reliably on Windows and POSIX shells without quoting issues, and documented direct-action vs snapshot field names.
- Fixed Android screen reads that skipped elements with single-quoted XML attributes. [#71](https://github.com/lusor-ai/lusor/pull/71) by [@kaustumbh7](https://github.com/kaustumbh7).
- Added Android 16 drawing order to local screen reads so Lusor can compare overlapping controls. [#77](https://github.com/lusor-ai/lusor/pull/77) by [@kaustumbh7](https://github.com/kaustumbh7).

## [0.2.5]

- Added a once-per-user GitHub star nudge written to `stderr` after the first successful local `run`, `scrape`, `crawl`, or `interact` run. The nudge is suppressed when `stderr` is not a TTY or when `CI`, `--json`, `LUSOR_NO_STAR_NUDGE`, or `DO_NOT_TRACK` is set, and completion is persisted at `~/.lusor/star-nudge-shown` (or under `$LUSOR_STATE_DIR` or `$XDG_STATE_HOME`).

## [0.2.4]

- Local Windows runs no longer fail with `EPERM` from directory or file `fchmod` during artifact and session directory setup, while still refusing symlink and non-directory targets on Windows and enforcing `0o700`/`0o600` permissions on POSIX.
- Local Android `open_app` and `start_app` now resolve the app launcher activity via `cmd package resolve-activity --brief` and launch with `am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n` before falling back to `monkey`, avoiding long `monkey` hangs on devices that stall on package-only launches.

## [0.2.3]

- Local Android `adb` runs now read the device's real lock and screen-on state from `dumpsys window`, so unlocked local Android phones and emulators are no longer refused as locked during `lusor scrape`, `lusor crawl`, `lusor interact`, and `lusor run`.

## [0.2.2]

- `lusor init` now strips pre-existing `Authorization` headers from Codex `[mcp_servers.lusor.http_headers]` and `[mcp_servers.lusor.env_http_headers]` subtables while keeping unrelated headers and TOML comments, and refuses non-patchable inline or dotted header forms instead of carrying static credentials across auth modes or MCP origins.

## [0.2.1]

- `lusor doctor` now refuses non-loopback plaintext `http://` values for `LUSOR_API_URL` and `LUSOR_MCP_URL` before sending requests, and `lusor init` refuses non-loopback `http://` `LUSOR_MCP_URL` values with exit code 2.
- `lusor doctor` now matches AI client MCP entries against the exact target Lusor MCP endpoint, reports `ready.mcpConfigured` alongside `ready.mcp`, and marks OAuth-only configs as `warn` until sign-in completes in the client.
- `lusor doctor` validates Codex token environment variable references without echoing untrusted config values, and `lusor init` omits parser excerpts when reporting malformed JSON or TOML configs.
- `lusor init` now preserves unrelated per-server settings, custom JSON headers, and TOML comments when updating existing Lusor entries, refuses non-patchable inline or dotted TOML forms, and refuses to replace symbolic links.

## [0.2.0]

- Added `lusor doctor` to inspect local runtime, Android `adb` devices (Wi-Fi, USB, and emulators), iPhone WebDriverAgent and `iproxy`, `ffmpeg`, model provider keys, Lusor Cloud `LUSOR_API_KEY` auth, and MCP client configuration in one JSON report with fix hints and readiness exit codes.
- Added `lusor init` to configure Lusor's remote MCP server in Claude Code, Cursor, Codex, and Pi with auto-detection, `--all`, `--client`, `--auth oauth|api-key`, `--scope user|project`, and `--dry-run`. Existing config entries and TOML comments are preserved, unchanged files are skipped, and raw API keys are never written to disk.

## [0.1.0]

First release of `lusor-ai` (installs the `lusor` and `lusor-ai` commands).

- `lusor devices`, `lusor run`, `lusor scrape` and `lusor crawl` drive your own phone with your own model key, with no Lusor account. An Android phone connects over `adb`. An iPhone or iOS Simulator connects through the Lusor WebDriverAgent runner: pass `--wda-url <url>` or set `LUSOR_WDA_URL`.
- `--read tree` reads the phone's UI tree and is the default. `--read hybrid` also shows your model screenshots, and `--read screen` shows it screenshots only. `lusor scrape --read hybrid --formats markdown,screenshot` returns a page's text and a screenshot of its first screen.
- `lusor crawl` on an Android phone opens the rows of its start page and reads the pages they open. `--limit` sets the most pages to read, 10 by default, with no maximum, and `--max-depth` caps the depth at 0 to 2.
- `--record` saves a video of the run as `recording.mp4` and its steps as `steps.json` on your computer. On an iPhone the video carries the app's audio when ReplayKit Broadcast sends it; the screenshot stream and saved screenshots are video only. Nothing is uploaded.
- `lusor scrape <app://tiktok|instagram/reels|youtube/shorts> --formats video` watches one video of a feed app on your own phone, and `lusor crawl <address> --formats video` watches up to `--limit` videos, one document each. Your own vision model reads each video's frames and your own Whisper-compatible transcriber its speech. `--max-seconds` sets how long each video is watched and `--prompt` what to ask it. Set `LUSOR_VIDEO_READER_*` and `LUSOR_VIDEO_TRANSCRIBER_*`, or `OPENAI_API_KEY`.
- `lusor interact` works on a screen turn by turn. `--direct` runs phone actions and `--code` runs a `page` script, both with no Lusor account and no model key, and `--prompt` has the agent do the steps. `--id` continues the interact, and a tap or fill by snapshot ref reuses the last screen read. `--formats markdown,screenshot` reads the screen a turn ends on, `--formats video` watches the video on it, and `--stop` ends the interact. Add `--cloud` to run it on Lusor Cloud.
- `lusor browser` prints the Chrome DevTools Protocol address of Chrome on an Android phone for Playwright. Over `adb` it forwards a local port until Ctrl-C, and with `--cloud` it prints the phone's Lusor Cloud address.
- Add `--cloud` to run `devices`, `run`, `scrape` and `crawl` on Lusor Cloud with `LUSOR_API_KEY`, along with `lusor map` and `lusor search`.

Every command prints JSON and exits 0 when it completed, 1 when the run failed and 2 when the request was refused.
