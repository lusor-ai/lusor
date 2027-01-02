# Changelog

Full release notes are on [GitHub Releases](https://github.com/lusor-ai/lusor/releases).
The SDK keeps its own changelog in [`packages/sdk/CHANGELOG.md`](packages/sdk/CHANGELOG.md),
with the same versions as [`@lusor/sdk`](https://www.npmjs.com/package/@lusor/sdk) on npm.

## 0.7.37 (2027-01-02)

### Added

- **Verified iOS Safari and iOS Settings guides with Korean parity (`skills/`).**
  - Added the iOS Safari reference guide with iOS 27.3 verification and Korean parity, and updated the iPhone new-tab step. [#454](https://github.com/lusor-ai/lusor/pull/454) by [@rohitsux](https://github.com/rohitsux).
  - Added the iOS Settings reference guide with iOS 27.3 verification and Korean parity, and fixed the search field step. [#470](https://github.com/lusor-ai/lusor/pull/470) by [@rohitsux](https://github.com/rohitsux).
- **Community app skill updates (`skills-unverified/`).**
  - Added Apple Reminders iOS 27.2.1 and iOS 26 notes. [#461](https://github.com/lusor-ai/lusor/pull/461) by [@Kavyaansh-28](https://github.com/Kavyaansh-28); [#472](https://github.com/lusor-ai/lusor/pull/472) by [@rohitsux](https://github.com/rohitsux).
  - Updated Apple Calendar iOS notes to match search results to their dates. [#425](https://github.com/lusor-ai/lusor/pull/425) by [@PulkitSardana](https://github.com/PulkitSardana).
  - Added Android Google Clock guide covering four tabs and the stopwatch in English and Turkish. [#376](https://github.com/lusor-ai/lusor/pull/376) by [@RizgarOzan](https://github.com/RizgarOzan).
  - Improved Telegram Android navigation notes. [#363](https://github.com/lusor-ai/lusor/pull/363) by [@ramanydv795](https://github.com/ramanydv795).
- **Scrollable metadata on Rust driver snapshot elements (`crates/lusor-drivers`, `crates/lusor-cli`).** Preserved `scrollable` metadata on `InteractElement` across Android `uiautomator` and iOS WDA snapshots so scroll helpers can identify active scroll containers accurately.

### Changed

- **Lusor CLI `0.2.14` (`packages/cli`).** Bumped `lusor-ai` (npm) to `0.2.14`, shipping the Samsung One UI notification timestamp fix in the bundled `@lusor/local` parser.
- **Verified skill reference polish and `@lusor/format` test coverage (`skills/`, `packages/format`).** Clarified Slack Korean `clear` option notes, wrapped Uber angle-bracket placeholders in inline code with pickup-address privacy guidance, labeled iOS 26.5 and iOS 27.3 Safari steps clearly, and added `@lusor/format` unit test coverage for `on`/`off` state markers ([#234](https://github.com/lusor-ai/lusor/pull/234) by [@notsomeonebutnoone](https://github.com/notsomeonebutnoone)).

### Fixed

- **Samsung One UI notification timestamps with date suffixes (`packages/local`).** Preserved Samsung notification timestamps that include date suffixes in `positiveTime()` inside `packages/local/src/shortcuts.ts`. [#453](https://github.com/lusor-ai/lusor/pull/453) by [@omkarjainak](https://github.com/omkarjainak).
- **TypeScript SDK `Request` preservation in `client.fetch()` (`packages/sdk`).** Preserved a `Request` object's method, body, and headers when `client.fetch()` receives a second `init` argument. [#463](https://github.com/lusor-ai/lusor/pull/463) by [@RizwanAhamed13](https://github.com/RizwanAhamed13).
- **Python SDK implicit workspace lookup retries (`packages/sdk-python`).** Retried implicit workspace lookup on transient read errors instead of failing the first device call immediately. [#466](https://github.com/lusor-ai/lusor/pull/466) by [@Swastikthakur](https://github.com/Swastikthakur); fixes [#465](https://github.com/lusor-ai/lusor/issues/465).
- **Degraded iOS Accessibility retry budget and hint-only `EditText` caret moves (`crates/lusor-ios-native`, `crates/lusor-drivers`).** Bounded degraded iOS Accessibility retries against the soft deadline, reused the initial render on healthy reads, and skipped caret-move shell calls when an Android `EditText` value matches its hint.
- **iOS Safari text selector wording (`skills/web-browser`).** Corrected `references/ios-safari.md` and its Korean mirror to document whole-label text selector matching. [#471](https://github.com/lusor-ai/lusor/pull/471) by [@rohitsux](https://github.com/rohitsux).

## 0.7.36 (2027-01-02)

### Added

- **Verified NAVER Maps, Uber, and Slack Android guides with Korean parity (`skills/`).**
  - Added the NAVER Maps Android search, place details, filters, and directions guide with Korean parity. [#390](https://github.com/lusor-ai/lusor/pull/390) by [@safwatch](https://github.com/safwatch).
  - Added the Uber Android stops, pickup change, and scheduled price guide with Korean parity. [#434](https://github.com/lusor-ai/lusor/pull/434) by [@PavanSuryaChintada](https://github.com/PavanSuryaChintada).
  - Refreshed the Slack Android guide for `phone-cli` 0.7.9 with Korean parity. [#444](https://github.com/lusor-ai/lusor/pull/444) by [@shiv-slbs](https://github.com/shiv-slbs).
- **Community Google Calendar Android 12 notes (`skills-unverified/google-calendar`).** Added Android 12 Samsung SM-A125M notes and a redacted evaluation log for Google Calendar. [#433](https://github.com/lusor-ai/lusor/pull/433) by [@raulrodriguezmesia-blip](https://github.com/raulrodriguezmesia-blip).
- **Password field metadata in Rust driver snapshots (`crates/lusor-drivers`).** Preserved the `password` flag and hint text on snapshot elements so agents can detect password fields reliably. [lusor-ai/phone-cli#168](https://github.com/lusor-ai/phone-cli/pull/168) by [@Ashish11828](https://github.com/Ashish11828).

### Changed

- **Lusor CLI `0.2.13` (`packages/cli`).** Bumped `lusor-ai` (npm) to `0.2.13`, shipping zero-width space label fallback, nested and numeric secret redaction in local recordings, `AutoCompleteTextView` send-guard coverage, upfront `fill` validation and `longTap` duration guards, and `shellFailure` `am`/`monkey` echo filtering.
- **Public CI Gradle caching and localized docs refinements (`.github/workflows/ci.yml`, `docs/`).** Cached Gradle wrapper and Maven dependencies in public CI for faster Android builds, and refined localized January 1 changelog and NAVER Maps Korean copy.

### Security

- **Nested and numeric secret redaction in local step recordings (`packages/local`).** Redacted secrets inside nested action payloads and numeric secret values in `LocalStepRecorder` so those sensitive fields are redacted in saved recordings. [#442](https://github.com/lusor-ai/lusor/pull/442) by [@omkarjainak](https://github.com/omkarjainak).
- **`AutoCompleteTextView` recognition in `send-guard` (`packages/local`).** Treated `AutoCompleteTextView` fields as editable inputs in `send-guard` so recipient and send-screen checks cover autocomplete compose fields. [#435](https://github.com/lusor-ai/lusor/pull/435) by [@omkarjainak](https://github.com/omkarjainak).

### Fixed

- **Android accessibility subtree drops on node hash collisions (`apps/android-engine`).** Replaced hash-code-only visited tracking in `UiCapture.Walker` with node equality tracking and deferred identity-deduplicated recycling so sibling calendar and list subtrees are not dropped on `hashCode()` collisions. [#255](https://github.com/lusor-ai/lusor/pull/255) by [@murtazabaanihali](https://github.com/murtazabaanihali); real-device regression testing by [@tawakuliKH](https://github.com/tawakuliKH) ([#396](https://github.com/lusor-ai/lusor/pull/396)); fixes [lusor-ai/phone-cli#71](https://github.com/lusor-ai/phone-cli/issues/71).
- **Zero-width space screen label fallback (`packages/format`, `crates/lusor-format`).** Ignored zero-width spaces and ECMAScript whitespace when selecting screen labels so formatted nodes fall back to readable `content_desc` labels across TypeScript and Rust. [#315](https://github.com/lusor-ai/lusor/pull/315) by [@omkarjainak](https://github.com/omkarjainak).
- **Upfront `fill` validation before tapping (`packages/local`).** Validated `fill` text before tapping the target element in `InteractEngine` so invalid input fails without focusing the field. [#438](https://github.com/lusor-ai/lusor/pull/438) by [@omkarjainak](https://github.com/omkarjainak).
- **Sub-millisecond `longTap` duration guard (`packages/local`).** Rejected `longTap` `durationMs` values below 1 ms in `InteractEngine` instead of rounding them down to zero. [#443](https://github.com/lusor-ai/lusor/pull/443) by [@omkarjainak](https://github.com/omkarjainak).
- **Android `am` and `monkey` command-echo false failures (`packages/local`).** Skipped echoed `am` and `monkey` command lines in `AdbDriver.shellFailure` so valid app launches do not fail on echoed output. [#452](https://github.com/lusor-ai/lusor/pull/452) by [@omkarjainak](https://github.com/omkarjainak).
- **TypeScript SDK passthrough URL composition (`packages/sdk`).** Composed relative query strings and fragments cleanly against custom `baseUrl` values in `makePassthroughRequest` instead of producing duplicate `?` separators or burying query parameters inside a base fragment.
- **TypeScript SDK SSE event name preservation (`packages/sdk`).** Preserved SSE `event:` names in install stream frames instead of dropping custom event types. [#410](https://github.com/lusor-ai/lusor/pull/410) by [@185259536](https://github.com/185259536).
- **Unique temp paths and `--compressed` retry in Rust ADB dumps (`crates/lusor-drivers`).** Used unique temporary dump paths and retried with `--compressed` on Android `could not get idle state` failures in `dump_ui_xml`. [#446](https://github.com/lusor-ai/lusor/pull/446) by [@omkarjainak](https://github.com/omkarjainak).
- **Rotation-aware Android swipe bounds (`crates/lusor-drivers`).** Used `current_display_size()` in `swipe_direction()` so landscape swipes stay within the rotated display bounds. [#448](https://github.com/lusor-ai/lusor/pull/448) by [@omkarjainak](https://github.com/omkarjainak).
- **Android editable class matching in clear and selector helpers (`crates/lusor-drivers`).** Matched Android editable class suffixes in `focused_edit_text_len` ([#437](https://github.com/lusor-ai/lusor/pull/437) by [@omkarjainak](https://github.com/omkarjainak)) and matched simple editable class names in `InteractEngine` selector disambiguation ([#441](https://github.com/lusor-ai/lusor/pull/441) by [@omkarjainak](https://github.com/omkarjainak)).
- **Append-mode typing after existing field text (`crates/lusor-drivers`).** Moved the caret to the end of non-empty text fields on iPhone and Android when filling without `--clear`, while keeping humanized tap and typing cadence intact. [lusor-ai/phone-cli#134](https://github.com/lusor-ai/phone-cli/pull/134) by [@ReljaDev3](https://github.com/ReljaDev3).
- **Android clear fallback, key-chord errors, and Windows `adb` server startup (`crates/lusor-drivers`).** Distinguished Android 13+ `input keycombination` rejections from minimum-SDK errors, exported shared `focused_edit_text_len` and `CLEAR_FALLBACK_DEL_COUNT` helpers for Android 12 and older clear fallbacks, and prestarted the Windows `adb` server to avoid pipe handle leaks.
- **iOS Accessibility snapshot retention across transitions (`crates/lusor-ios-native`).** Retained the last healthy Accessibility snapshot across degraded transition dumps so transient iOS screen updates do not wipe element refs. [lusor-ai/phone-cli#167](https://github.com/lusor-ai/phone-cli/pull/167) by [@jiangzhenhua](https://github.com/jiangzhenhua).
- **iOS tree value quoting (`crates/lusor-drivers`).** Quoted iOS tree values ending like state markers so snapshot tokenization remains unambiguous. [lusor-ai/phone-cli#135](https://github.com/lusor-ai/phone-cli/pull/135) by [@ReljaDev3](https://github.com/ReljaDev3).

## 0.7.35 (2027-01-01)

### Added

- **CLI `--direct-file` input and PowerShell JSON guidance (`packages/cli`).** Added `--direct-file <path>` (including `-` for `stdin`) to `lusor interact` so direct action JSON payloads work on Windows PowerShell and POSIX shells without quoting issues, and documented PowerShell JSON usage in `packages/cli/README.md`. [#321](https://github.com/lusor-ai/lusor/pull/321) by [@kunalnios44-ctrl](https://github.com/kunalnios44-ctrl).
- **Simplified Chinese README, onboarding, and docs (`README.zh-CN.md`, `onboarding.zh-CN.md`, `docs/zh/`).** Added `README.zh-CN.md`, `onboarding.zh-CN.md`, top language switchers across English, Simplified Chinese, and Korean, and 132 Simplified Chinese docs pages under `docs/zh/`.
- **English count units in verified JSON scrapes (`packages/local`, `apps/agent-service`).** Extended `ShownNumbers` (`packages/local/src/shown-numbers.ts`) to read `K`, `M`, `B`, `thousand`, `million`, and `billion` units with exact decimal scaling so verified scrapes preserve formatted counters. [#223](https://github.com/lusor-ai/lusor/pull/223) by [@CodingMava](https://github.com/CodingMava).
- **iOS snapshot occlusion hints (`crates/lusor-drivers`).** Extended in-memory snapshot occlusion hints to iOS bars, overlays, and `Keyboard`. [#217](https://github.com/lusor-ai/lusor/pull/217) reported by [@Christopher4113](https://github.com/Christopher4113); [lusor-ai/phone-cli#50](https://github.com/lusor-ai/phone-cli/issues/50) reported by [@rohitsux](https://github.com/rohitsux); [lusor-ai/phone-cli#58](https://github.com/lusor-ai/phone-cli/pull/58) by [@deepanshu1422](https://github.com/deepanshu1422).
- **Row-context hints on `ambiguous_match` errors (`crates/lusor-drivers`).** Included neighboring row context on `ambiguous_match` errors so agents can pick the right selector index. [lusor-ai/phone-cli#127](https://github.com/lusor-ai/phone-cli/pull/127) by [@Lokkuchakreshkumar](https://github.com/Lokkuchakreshkumar).
- **Clear-only `phone type --clear` (`crates/lusor-drivers`).** Allowed clearing a text field without typing replacement text via `phone type --clear`. [lusor-ai/phone-cli#142](https://github.com/lusor-ai/phone-cli/pull/142) by [@onoja123](https://github.com/onoja123); fixes [lusor-ai/phone-cli#118](https://github.com/lusor-ai/phone-cli/issues/118) reported by [@sandeep97reddy](https://github.com/sandeep97reddy).
- **Android system app aliases (`crates/lusor-drivers`).** Resolved common Android system app aliases (`clock`, `camera`, `phone`, `dialer`, `contacts`, `maps`, `mail`, `email`, `calculator`, `files`) via device intent handlers. [lusor-ai/phone-cli#160](https://github.com/lusor-ai/phone-cli/pull/160) by [@SumantxD](https://github.com/SumantxD); fixes [lusor-ai/phone-cli#158](https://github.com/lusor-ai/phone-cli/issues/158).
- **Android 13+ `ctrl`, `shift`, and `alt` key chords in `phone press` (`crates/lusor-drivers`, `crates/phone-cli`).** Parsed `ctrl`, `shift`, and `alt` key chords into Android `KeyEvent` keycodes and dispatched `input keycombination` on Android 13 (API 33) and newer across `adb` and Direct ADB, mapping `home` and `end` inside chords to text cursor movement. [lusor-ai/phone-cli#163](https://github.com/lusor-ai/phone-cli/pull/163) by [@SumantxD](https://github.com/SumantxD).
- **Verified app skill guides with Korean parity (`skills/`).** Added real-device verified guides and Korean translations across:
  - Maps and travel: Google Maps Android reviews ([#219](https://github.com/lusor-ai/lusor/pull/219) by [@clintgalendez](https://github.com/clintgalendez)), quirks ([#245](https://github.com/lusor-ai/lusor/pull/245) by [@Reckgun87](https://github.com/Reckgun87)), screen recovery and review sorting ([#326](https://github.com/lusor-ai/lusor/pull/326) by [@Haedeskerbex](https://github.com/Haedeskerbex)), rating and review-count filters ([#341](https://github.com/lusor-ai/lusor/pull/341) by [@chinmayarvind23](https://github.com/chinmayarvind23)), transit timing and route options ([#343](https://github.com/lusor-ai/lusor/pull/343) by [@chaitu25127](https://github.com/chaitu25127)), stops along route and drag reorder ([#359](https://github.com/lusor-ai/lusor/pull/359) by [@ali4359](https://github.com/ali4359)), and equal-time route identity ([#386](https://github.com/lusor-ai/lusor/pull/386) by [@LegendaryAkshat](https://github.com/LegendaryAkshat)); Booking.com Android 16 stays ([#257](https://github.com/lusor-ai/lusor/pull/257) by [@iamdpsingh](https://github.com/iamdpsingh)); Airbnb Android stays ([#289](https://github.com/lusor-ai/lusor/pull/289) by [@AadarshSinha](https://github.com/AadarshSinha)); Expedia Android room rates and cancellation filters ([#379](https://github.com/lusor-ai/lusor/pull/379) by [@Rahul-Sahani04](https://github.com/Rahul-Sahani04)); and Uber Android ride list and prices ([#394](https://github.com/lusor-ai/lusor/pull/394) by [@ayan-05](https://github.com/ayan-05)).
  - Video, social, and messaging: YouTube Android Shorts ([#248](https://github.com/lusor-ai/lusor/pull/248) by [@msherazsadiq](https://github.com/msherazsadiq)), channel sorting, playlists, and duration filters ([#271](https://github.com/lusor-ai/lusor/pull/271) by [@miniarora4399-wq](https://github.com/miniarora4399-wq)), CLI reliability and recovery ([#274](https://github.com/lusor-ai/lusor/pull/274) by [@harshxo42](https://github.com/harshxo42)), iOS reference guides ([#297](https://github.com/lusor-ai/lusor/pull/297) by [@prathamsharma-01](https://github.com/prathamsharma-01)), search suggestions and Shorts notes ([#313](https://github.com/lusor-ai/lusor/pull/313) by [@hemkumae](https://github.com/hemkumae)), Android 16 stress findings and nested sheets ([#318](https://github.com/lusor-ai/lusor/pull/318) by [@ankitraj111](https://github.com/ankitraj111)), and tablet Filter button, channel sorting, and playlists ([#369](https://github.com/lusor-ai/lusor/pull/369) by [@riaayadav](https://github.com/riaayadav)); Reddit Android search fix, communities, and comments ([#251](https://github.com/lusor-ai/lusor/pull/251) by [@maazmuhammad713](https://github.com/maazmuhammad713)); LinkedIn Android job search and filters ([#284](https://github.com/lusor-ai/lusor/pull/284) by [@IrsyadOrchFlow](https://github.com/IrsyadOrchFlow)); X Android navigation and recovery ([#316](https://github.com/lusor-ai/lusor/pull/316) by [@AkashKalakuntla](https://github.com/AkashKalakuntla)); Instagram Android 16 search, Reels, comments, and stale profile recovery ([#355](https://github.com/lusor-ai/lusor/pull/355) by [@OmkarD09](https://github.com/OmkarD09); [#393](https://github.com/lusor-ai/lusor/pull/393) by [@atharv-gaikwad](https://github.com/atharv-gaikwad)); Gmail Android search, drawer, and Compose ([#309](https://github.com/lusor-ai/lusor/pull/309) by [@omkarjainak](https://github.com/omkarjainak)); and Slack Android search, threads, drafts, and saved items ([#391](https://github.com/lusor-ai/lusor/pull/391) by [@shiv-slbs](https://github.com/shiv-slbs)).
  - Shopping, browser, and system: Amazon Shopping Android search, filters, and cart ([#225](https://github.com/lusor-ai/lusor/pull/225) by [@Sameer200506](https://github.com/Sameer200506)); Etsy Android search filters and real prices ([#292](https://github.com/lusor-ai/lusor/pull/292) by [@rawahulislam](https://github.com/rawahulislam)); Android Chrome guide, Incognito history fix, saved pages, history, and downloads ([#247](https://github.com/lusor-ai/lusor/pull/247) by [@ratishoberoi](https://github.com/ratishoberoi); [#303](https://github.com/lusor-ai/lusor/pull/303) by [@nevilsonani](https://github.com/nevilsonani)); and Samsung Display Android 16 settings ([#263](https://github.com/lusor-ai/lusor/pull/263) by [@kimtour](https://github.com/kimtour)).
- **Community app skills (`skills-unverified/`).** Added and updated community app skills across:
  - Calendar, reminders, files, and productivity: Apple Reminders ([#217](https://github.com/lusor-ai/lusor/pull/217) by [@Christopher4113](https://github.com/Christopher4113); [#287](https://github.com/lusor-ai/lusor/pull/287) by [@Rishabhticker](https://github.com/Rishabhticker)), Apple Calendar ([#221](https://github.com/lusor-ai/lusor/pull/221) by [@rohitsux](https://github.com/rohitsux); [#236](https://github.com/lusor-ai/lusor/pull/236) by [@cayde-6](https://github.com/cayde-6); [#294](https://github.com/lusor-ai/lusor/pull/294) by [@sushantydv07-code](https://github.com/sushantydv07-code)), Google Calendar ([#228](https://github.com/lusor-ai/lusor/pull/228) by [@Prabhat1702002](https://github.com/Prabhat1702002); [#276](https://github.com/lusor-ai/lusor/pull/276) by [@arnav4o4](https://github.com/arnav4o4); [#302](https://github.com/lusor-ai/lusor/pull/302) by [@cys-1408](https://github.com/cys-1408); [#307](https://github.com/lusor-ai/lusor/pull/307) by [@MuhmmdRiZwaN](https://github.com/MuhmmdRiZwaN); [#312](https://github.com/lusor-ai/lusor/pull/312) by [@Ayushd172005](https://github.com/Ayushd172005); [#350](https://github.com/lusor-ai/lusor/pull/350) by [@Sinchana03](https://github.com/Sinchana03); [#381](https://github.com/lusor-ai/lusor/pull/381) by [@Suriya1903](https://github.com/Suriya1903); [#400](https://github.com/lusor-ai/lusor/pull/400) by [@riyatomer302-bool](https://github.com/riyatomer302-bool); [#402](https://github.com/lusor-ai/lusor/pull/402) by [@tawakuliKH](https://github.com/tawakuliKH)), Samsung Calendar ([#329](https://github.com/lusor-ai/lusor/pull/329) by [@arasadaf](https://github.com/arasadaf)), Google Drive and Google Play Store ([#296](https://github.com/lusor-ai/lusor/pull/296) and [#300](https://github.com/lusor-ai/lusor/pull/300) by [@omkarjainak](https://github.com/omkarjainak)), AOSP Files ([#362](https://github.com/lusor-ai/lusor/pull/362) by [@roshanm20](https://github.com/roshanm20)), and Notion ([#340](https://github.com/lusor-ai/lusor/pull/340) by [@shreyashbansod2004-creator](https://github.com/shreyashbansod2004-creator)).
  - Messaging, social, and media: Telegram ([#220](https://github.com/lusor-ai/lusor/pull/220) by [@BibekPathak](https://github.com/BibekPathak); [#282](https://github.com/lusor-ai/lusor/pull/282) by [@shashvat-singham](https://github.com/shashvat-singham); [#291](https://github.com/lusor-ai/lusor/pull/291) by [@omkarjainak](https://github.com/omkarjainak); [#361](https://github.com/lusor-ai/lusor/pull/361) by [@Rishav2512](https://github.com/Rishav2512); [#368](https://github.com/lusor-ai/lusor/pull/368) by [@Daddy-Myth](https://github.com/Daddy-Myth); [#397](https://github.com/lusor-ai/lusor/pull/397) by [@TusharSoni014](https://github.com/TusharSoni014)), Facebook ([#235](https://github.com/lusor-ai/lusor/pull/235) by [@shivaml](https://github.com/shivaml); [#262](https://github.com/lusor-ai/lusor/pull/262) by [@rafiq11235](https://github.com/rafiq11235)), Facebook Messenger ([#279](https://github.com/lusor-ai/lusor/pull/279) by [@IrsyadOrchFlow](https://github.com/IrsyadOrchFlow)), Snapchat ([#269](https://github.com/lusor-ai/lusor/pull/269) by [@Suyog9402](https://github.com/Suyog9402)), Apple Messages ([#270](https://github.com/lusor-ai/lusor/pull/270) by [@salogamer2002](https://github.com/salogamer2002)), LINE ([#288](https://github.com/lusor-ai/lusor/pull/288) by [@bhaskarbachi](https://github.com/bhaskarbachi)), Bumble ([#383](https://github.com/lusor-ai/lusor/pull/383) by [@TusharSoni014](https://github.com/TusharSoni014)), VLC ([#268](https://github.com/lusor-ai/lusor/pull/268) by [@BennyPerumalla](https://github.com/BennyPerumalla)), and YouTube Music ([#310](https://github.com/lusor-ai/lusor/pull/310) by [@Zish19](https://github.com/Zish19)).
  - Dining, shopping, and payments: Resy ([#218](https://github.com/lusor-ai/lusor/pull/218) by [@clarity-digital-development](https://github.com/clarity-digital-development)), OpenTable ([#229](https://github.com/lusor-ai/lusor/pull/229) by [@govindsain13](https://github.com/govindsain13); [#231](https://github.com/lusor-ai/lusor/pull/231) by [@rishavnaskar](https://github.com/rishavnaskar); [#244](https://github.com/lusor-ai/lusor/pull/244) by [@NoureddinBakir](https://github.com/NoureddinBakir)), Yelp ([#351](https://github.com/lusor-ai/lusor/pull/351) by [@yugdipro](https://github.com/yugdipro)), Zomato ([#354](https://github.com/lusor-ai/lusor/pull/354) by [@123-Amir](https://github.com/123-Amir)), Depop ([#233](https://github.com/lusor-ai/lusor/pull/233) by [@deepanshu1422](https://github.com/deepanshu1422)), PayPal ([#258](https://github.com/lusor-ai/lusor/pull/258) by [@iamdpsingh](https://github.com/iamdpsingh)), Mercari ([#260](https://github.com/lusor-ai/lusor/pull/260) by [@putthepieceawaywalter](https://github.com/putthepieceawaywalter)), and Shopify ([#423](https://github.com/lusor-ai/lusor/pull/423) by [@anuraag45](https://github.com/anuraag45)).

### Changed

- **Lusor CLI `0.2.12` (`packages/cli`).** Bumped `lusor-ai` (npm) to `0.2.12`, shipping `--direct-file`, graceful `SIGINT` and `SIGTERM` recording flush and cleanup, clearer local model setup errors, Hindi and international phone-number `send-guard` updates, off-screen tap coordinate guards, Android 16 `uiautomator` `--compressed` fallback diagnostics, `--humanize` motion, and `lusor doctor` and `lusor init` fixes.
- **Public READMEs, hiring challenge docs, and multilingual docs (`README.md`, `README.ko.md`, `README.zh-CN.md`, `challenges/`, `docs/`).** Added the GitHub Trending badge and switched product video links to YouTube across public READMEs, updated the engineering hiring challenge guide to lead with `phone-cli` and `lusor` CLI/SDK code PRs alongside App Skills, scoped hosted MCP `stale_ref` recovery and Baemin and KakaoTalk verified skill guides across English, Korean, and Simplified Chinese docs, and published the December 31, 2026 and January 1, 2027 changelogs across `docs/changelog.mdx`, `docs/ko/changelog.mdx`, and `docs/zh/changelog.mdx`.

### Security

- **Hindi send and pay controls in `send-guard` (`packages/local`).** Extended `send-guard` (`packages/local/src/send-guard.ts`) to recognize Hindi send and payment confirmation controls so irreversible actions in Hindi UIs trigger confirmation checks. [#380](https://github.com/lusor-ai/lusor/pull/380) by [@AnshChhikara001](https://github.com/AnshChhikara001).
- **International phone numbers without a country code in `send-guard` (`packages/local`).** Stopped refusing valid local or international phone numbers that lack a leading country code prefix in `send-guard`. [#358](https://github.com/lusor-ai/lusor/pull/358) by [@Ankushyadav1712](https://github.com/Ankushyadav1712).

### Fixed

- **Graceful recording flush and device cleanup on `SIGINT` and `SIGTERM` (`packages/cli`, `packages/local`).** Handled `SIGINT` and `SIGTERM` during local CLI runs so active recordings flush cleanly and temporary device files are removed instead of leaving corrupted files behind. [#337](https://github.com/lusor-ai/lusor/pull/337) by [@RachitSrivastava12](https://github.com/RachitSrivastava12).
- **Clearer local model setup errors (`apps/agent-service`).** Surfaced actionable missing API key and unknown model errors directly instead of hiding them behind generic runtime exit messages. [#404](https://github.com/lusor-ai/lusor/pull/404) by [@AryanThakur01](https://github.com/AryanThakur01); fixes [#373](https://github.com/lusor-ai/lusor/issues/373) reported by [@AryanThakur01](https://github.com/AryanThakur01).
- **Off-screen tap coordinate guards (`packages/local`, `crates/lusor-drivers`).** Rejected rounded off-screen tap coordinates in `InteractEngine` ([#401](https://github.com/lusor-ai/lusor/pull/401) by [@am-selenephose](https://github.com/am-selenephose)) and rejected off-screen element midpoints in `InteractElement::frame_center` ([lusor-ai/phone-cli#89](https://github.com/lusor-ai/phone-cli/pull/89) by [@am-selenephose](https://github.com/am-selenephose)).
- **Android 16 `uiautomator` not-idle fallback and diagnostics (`packages/local`).** Retried `AdbDriver.dumpXml` with `--compressed` on Android `could not get idle state` failures and preserved fallback error diagnostics. Reported by [@Prabhat1702002](https://github.com/Prabhat1702002) in [#226](https://github.com/lusor-ai/lusor/issues/226).
- **CLI diagnostics and `lusor init` TOML matching (`packages/cli`).** Surfaced malformed MCP client configs ([#298](https://github.com/lusor-ai/lusor/pull/298) by [@omkarjainak](https://github.com/omkarjainak)), incomplete video reader configs ([#305](https://github.com/lusor-ai/lusor/pull/305) by [@omkarjainak](https://github.com/omkarjainak)), and missing local prerequisites in `lusor doctor` ([#334](https://github.com/lusor-ai/lusor/pull/334) by [@omkarjainak](https://github.com/omkarjainak)), and matched quoted and spaced `[mcp_servers.lusor]` TOML headers in `lusor init` ([#333](https://github.com/lusor-ai/lusor/pull/333) by [@omkarjainak](https://github.com/omkarjainak)).
- **Local driver, XML parser, and crawl reliability (`packages/local`, `apps/android-engine`, `apps/agent-service`).** Parsed quoted `>` characters in `activeWindowXml` window and root tags ([#299](https://github.com/lusor-ai/lusor/pull/299) by [@omkarjainak](https://github.com/omkarjainak)), mapped rows inserted above a persistent `Load more` row in `crawl-walk` ([#304](https://github.com/lusor-ai/lusor/pull/304) by [@omkarjainak](https://github.com/omkarjainak)), handled swipe coordinate aliases and `key_code` in repeat-cycle detection ([#331](https://github.com/lusor-ai/lusor/pull/331) by [@omkarjainak](https://github.com/omkarjainak)), reported `timed_out` for WebDriverAgent `type_secret` timeouts and routed `hold_ms: 0` taps to `/gestures/tap` ([#335](https://github.com/lusor-ai/lusor/pull/335) and [#338](https://github.com/lusor-ai/lusor/pull/338) by [@omkarjainak](https://github.com/omkarjainak)), kept sibling `RecyclerView` lists inside one Android `ScrollView` ([#342](https://github.com/lusor-ai/lusor/pull/342) by [@omkarjainak](https://github.com/omkarjainak)), emitted and read top-level `package_name` from `android-engine` captures, surfaced `409 screen_locked` frame errors as `PHONE_LOCKED`, and skipped `node_modules` in check scripts on Windows ([#207](https://github.com/lusor-ai/lusor/pull/207) by [@devazya](https://github.com/devazya)).
- **Screen format parity across TypeScript and Rust (`packages/format`, `crates/lusor-format`).** Recognized `XCUIElementTypeTextView` inputs ([#237](https://github.com/lusor-ai/lusor/pull/237) by [@cayde-6](https://github.com/cayde-6)), fell back to `content_desc` when `text` is whitespace-only ([#301](https://github.com/lusor-ai/lusor/pull/301) by [@omkarjainak](https://github.com/omkarjainak)), escaped double quotes in `resource_id` attributes ([#339](https://github.com/lusor-ai/lusor/pull/339) by [@omkarjainak](https://github.com/omkarjainak)), and aligned Rust `display_text` whitespace trimming with ECMAScript `trim()`.
- **SDK timeouts and abort-aware retries (`packages/sdk`).** Enforced `timeoutSeconds` across `scrape` and `crawl` status reads ([#345](https://github.com/lusor-ai/lusor/pull/345) by [@RachitSrivastava12](https://github.com/RachitSrivastava12)) and stopped retry waits immediately when the caller aborts ([#348](https://github.com/lusor-ai/lusor/pull/348) by [@RachitSrivastava12](https://github.com/RachitSrivastava12)).
- **Python SDK SSE `Content-Type` validation (`packages/sdk-python`).** Validated that event stream responses return `text/event-stream` `Content-Type` before parsing SSE frames instead of silently failing on non-event-stream responses. [#424](https://github.com/lusor-ai/lusor/pull/424) by [@rudra0812](https://github.com/rudra0812).
- **Android selector matching, typing, and ADB discovery in Rust drivers (`crates/lusor-drivers`).** Disambiguated declarative `tap` and `fill` selectors by editability via `SelectorIntent` ([lusor-ai/phone-cli#146](https://github.com/lusor-ai/phone-cli/pull/146) by [@dipit-sharma](https://github.com/dipit-sharma)), reported structured `screen_off` errors with a `phone press wakeup` hint when Android screen reads fail while the screen is asleep ([lusor-ai/phone-cli#161](https://github.com/lusor-ai/phone-cli/pull/161) by [@SumantxD](https://github.com/SumantxD); fixes [lusor-ai/phone-cli#159](https://github.com/lusor-ai/phone-cli/issues/159)), waited for Android fake-omnibox text fields before typing ([lusor-ai/phone-cli#91](https://github.com/lusor-ai/phone-cli/pull/91) by [@francis-codex](https://github.com/francis-codex); fixes [lusor-ai/phone-cli#77](https://github.com/lusor-ai/phone-cli/issues/77) reported by [@akhil27](https://github.com/akhil27)), matched Turkish dotted and dotless `i` in selectors and walk denylists ([lusor-ai/phone-cli#126](https://github.com/lusor-ai/phone-cli/pull/126) by [@RizgarOzan](https://github.com/RizgarOzan)), folded Unicode hyphens and stripped zero-width and BOM characters in `normalize_words` ([lusor-ai/phone-cli#67](https://github.com/lusor-ai/phone-cli/issues/67) reported by [@huzaifa943](https://github.com/huzaifa943); [lusor-ai/phone-cli#84](https://github.com/lusor-ai/phone-cli/issues/84) reported by [@Tamishsri](https://github.com/Tamishsri); [lusor-ai/phone-cli#86](https://github.com/lusor-ai/phone-cli/issues/86) reported by [@pragati-jain340](https://github.com/pragati-jain340)), resolved Windows `adb.exe` on WSL2 and stripped UTF-8 BOMs ([lusor-ai/phone-cli#80](https://github.com/lusor-ai/phone-cli/pull/80) by [@clarity-digital-development](https://github.com/clarity-digital-development)), discovered `adb` from `ANDROID_HOME` and hinted `--desc` on `--text` misses ([lusor-ai/phone-cli#111](https://github.com/lusor-ai/phone-cli/issues/111) and [lusor-ai/phone-cli#112](https://github.com/lusor-ai/phone-cli/issues/112) reported by [@vishwajeetfr](https://github.com/vishwajeetfr)), deduplicated wireless ADB IP:port and mDNS TLS entries ([lusor-ai/phone-cli#74](https://github.com/lusor-ai/phone-cli/issues/74) reported by [@iamdpsingh](https://github.com/iamdpsingh)), scoped Android 12 `--clear` deletes to focused `EditText` length ([lusor-ai/phone-cli#62](https://github.com/lusor-ai/phone-cli/pull/62) by [@cyber1830](https://github.com/cyber1830)), recovered Compose `View` icon labels and avoided classifying non-foldable emulators as foldable ([lusor-ai/phone-cli#66](https://github.com/lusor-ai/phone-cli/issues/66) and [lusor-ai/phone-cli#68](https://github.com/lusor-ai/phone-cli/issues/68) reported by [@huzaifa943](https://github.com/huzaifa943)), and kept Android scroll gestures above open keyboards and inside system gesture insets ([lusor-ai/phone-cli#81](https://github.com/lusor-ai/phone-cli/pull/81) by [@maazmuhammad713](https://github.com/maazmuhammad713); [lusor-ai/phone-cli#78](https://github.com/lusor-ai/phone-cli/issues/78) reported by [@akhil27](https://github.com/akhil27)).
- **Snapshot continuity, occlusion accuracy, and iOS 27 driver stability (`crates/lusor-drivers`, `crates/lusor-ios-native`).** Kept snapshot refs valid while on-screen clocks advance ([lusor-ai/phone-cli#102](https://github.com/lusor-ai/phone-cli/pull/102) by [@Himanshusingh9647](https://github.com/Himanshusingh9647)), preserved warm snapshot refs after failed selector lookups ([lusor-ai/phone-cli#65](https://github.com/lusor-ai/phone-cli/pull/65) by [@farazkhaf](https://github.com/farazkhaf)), stabilized hybrid vision ref continuity ([lusor-ai/phone-cli#63](https://github.com/lusor-ai/phone-cli/issues/63) reported by [@NoureddinBakir](https://github.com/NoureddinBakir)), reported `searched_seq` and element count on missing-ref errors ([lusor-ai/phone-cli#82](https://github.com/lusor-ai/phone-cli/pull/82) by [@kimtour](https://github.com/kimtour)), refined Android occlusion classification for non-interactive layout containers, `TextView` labels, unlabeled wrappers, `ComposeView` hosts, sibling `drawing-order`, strict-interior bounds, and navigation drawer panels ([#220](https://github.com/lusor-ai/lusor/pull/220) reported by [@BibekPathak](https://github.com/BibekPathak); [lusor-ai/phone-cli#60](https://github.com/lusor-ai/phone-cli/issues/60) reported by [@rishavnaskar](https://github.com/rishavnaskar); [lusor-ai/phone-cli#76](https://github.com/lusor-ai/phone-cli/issues/76) reported by [@putthepieceawaywalter](https://github.com/putthepieceawaywalter); [lusor-ai/phone-cli#85](https://github.com/lusor-ai/phone-cli/pull/85) by [@BennyPerumalla](https://github.com/BennyPerumalla); [lusor-ai/phone-cli#94](https://github.com/lusor-ai/phone-cli/issues/94), [lusor-ai/phone-cli#103](https://github.com/lusor-ai/phone-cli/issues/103), and [lusor-ai/phone-cli#114](https://github.com/lusor-ai/phone-cli/pull/114) by [@omkarjainak](https://github.com/omkarjainak); [lusor-ai/phone-cli#132](https://github.com/lusor-ai/phone-cli/pull/132) by [@TusharSoni014](https://github.com/TusharSoni014)), heap-boxed large iOS RemotePairing async futures to prevent 1 MiB stack overflows on Windows ([lusor-ai/phone-cli#51](https://github.com/lusor-ai/phone-cli/issues/51) reported by [@Sameer200506](https://github.com/Sameer200506)), and waited 500 ms after the first video frame on cold iOS 27 streams before accepting input ([lusor-ai/phone-cli#59](https://github.com/lusor-ai/phone-cli/pull/59) by [@deepanshu1422](https://github.com/deepanshu1422)).

## 0.7.34 (2026-12-30)

### Added

- **Verified YouTube Android guides (`skills/youtube`).** Added verified English and Korean YouTube Android guides for search filters, video descriptions, comments, and player controls (`SKILL.md`, `SKILL.ko.md`, and `references/android-*.md`) with a live Android verification pass. [#215](https://github.com/lusor-ai/lusor/pull/215) by [@jaggureddy11](https://github.com/jaggureddy11).
- **Community Yelp Android skill (`skills-unverified/yelp`).** Added the Yelp Android community skill for search, comparisons, and map navigation. [#212](https://github.com/lusor-ai/lusor/pull/212) by [@natasha-tullos](https://github.com/natasha-tullos).
- **Canonical `chrome:v1` app-map screen fingerprinting (`packages/local`, `apps/agent-service`).** Upgraded app-map screen fingerprinting to canonical `chrome:v1` (`packages/local/src/screen-fingerprint.ts`) with golden test vectors so stable screen chrome hashes consistently across runs.
- **Sticky-overlay occlusion detection on Android snapshots (`crates/lusor-drivers`).** Added in-memory sticky-overlay occlusion detection (`occluded_by_later_element` and `compute_occluders` in `crates/lusor-drivers/src/interact.rs`) to identify Android snapshot elements covered by later sticky overlays with no extra ADB calls. Reported by [@jaggureddy11](https://github.com/jaggureddy11) in [lusor-ai/phone-cli#40](https://github.com/lusor-ai/phone-cli/issues/40).

### Changed

- **Public README comparison matrix and feature overview (`README.md`, `README.ko.md`).** Upgraded the comparison matrix across English and Korean READMEs, updated the Mobilerun comparison row, and surfaced prompt caching, Vault secrets, and zero telemetry.
- **Spotify Android sign-up guides (`skills/spotify`).** Updated English and Korean Spotify skill guides (`SKILL.md`, `SKILL.ko.md`, and `references/sign-in-and-guest-gates*.md`) with explicit free sign-up steps, observed sign-up screens, and date override guidance.
- **Documentation updates (`docs/`).** Added the native Lusor Zapier app guide in English and Korean (`docs/connect/zapier.mdx`, `docs/ko/connect/zapier.mdx`), published the December 30, 2026 English and Korean docs changelog (`docs/changelog.mdx`, `docs/ko/changelog.mdx`), and fixed broken cross-page anchors and Korean MCP URL links.

### Fixed

- **Non-clickable screen header taps (`packages/local`, `apps/agent-service`).** Added `isNonInteractiveHeaderTarget` and `preferInteractiveMatches` in `packages/local/src/interact-engine.ts` and `apps/agent-service/src/extensions/device-tools.ts` so unindexed `text` or `desc` taps prefer interactive controls and avoid tapping non-clickable toolbar headers when an open keyboard hides a submit button.
- **Physical display size in Android Helper DEX snapshots (`apps/android-engine`, `crates/lusor-drivers`).** Updated `UiCapture.java` (`apps/android-engine`) and `crates/lusor-drivers/src/uiautomator.rs` to report the rotation-adjusted physical display size instead of the focused accessibility root's bounding extent, so popup windows, Spinner dropdowns, and tall scroll containers do not report distorted screen sizes. Reported by [@jaggureddy11](https://github.com/jaggureddy11) in [lusor-ai/phone-cli#39](https://github.com/lusor-ai/phone-cli/issues/39) and [lusor-ai/phone-cli#41](https://github.com/lusor-ai/phone-cli/issues/41).
- **Android media key dispatch (`crates/lusor-drivers`).** Routed Android media keys (`play_pause`, `media_play`, `media_pause`, `media_next`, `media_prev`, `rewind`, `fast_forward`) through `cmd media_session dispatch` with automatic `input keyevent` fallback in `crates/lusor-drivers/src/adb.rs`. Reported by [@jaggureddy11](https://github.com/jaggureddy11) in [lusor-ai/phone-cli#42](https://github.com/lusor-ai/phone-cli/issues/42).
- **Cold `type --res` resolution and cross-turn continuity (`crates/lusor-drivers`).** Hardened `InteractEngine::resolve_selector` in `crates/lusor-drivers/src/interact.rs` with `id/<name>` resource-id shorthand, one fast retry on empty, chrome-only, or IME-only `NotFound` reads, and expanded Android continuity chrome filtering. Reported by [@jaggureddy11](https://github.com/jaggureddy11) in [lusor-ai/phone-cli#43](https://github.com/lusor-ai/phone-cli/issues/43).
- **Android `uiautomator dump` idle-state failure hints (`crates/lusor-drivers`).** Surfaced an actionable error hint and error detection in `crates/lusor-drivers/src/adb.rs` when `uiautomator dump` prints `ERROR: could not get idle state.` with exit code 0 on moving media screens. [lusor-ai/phone-cli#32](https://github.com/lusor-ai/phone-cli/pull/32) by [@FUNGI432](https://github.com/FUNGI432).
- **WDA HTTP 404 diagnostic hint (`crates/lusor-drivers`).** Added a clear HTTP 404 diagnostic hint in `crates/lusor-drivers/src/wda.rs` clarifying that `--wda-url` requires Lusor's `apps/ios-wda` runner (`/state` and `/inputs/launch`) rather than stock Appium WebDriverAgent. Reported by [@Christopher4113](https://github.com/Christopher4113) in [#217](https://github.com/lusor-ai/lusor/pull/217).
- **Cloud walk tap ref and seq dispatch (`crates/lusor-drivers`).** Updated `crates/lusor-drivers/src/interact.rs` to dispatch server-issued `ref` and `seq` values on cloud walk taps for `stale_ref` safety.

## 0.7.33 (2026-12-30)

### Changed

- **Rust CLI `0.2.12` (`crates/lusor-cli`).** Bumped `lusor-cli` to `0.2.12` in the source release so `lusor --version` distinguishes builds containing the loopback host validation fix. The npm `lusor-ai` package remains at `0.2.11`.
- **Community app skill (`skills-unverified/shop`).** Updated the Shop Android community skill. [#210](https://github.com/lusor-ai/lusor/pull/210) by [@chetansaini53](https://github.com/chetansaini53).

### Security

- **Loopback host validation in Rust CLI (`crates/lusor-cli`).** Replaced prefix-based `127.` host matching in `is_loopback_host` (`crates/lusor-cli/src/lib.rs`) with exact `localhost` matching and parsed `IpAddr::is_loopback` validation, canonicalized resolved cloud origins in `doctor`, and bypassed environment HTTP proxies on permitted plaintext loopback requests in `doctor` and `skills` so domains starting with `127.` cannot pass loopback checks for plaintext HTTP API or skill archive requests. Reported by [@rohitsux](https://github.com/rohitsux).

### Fixed

- **Android horizontal tab input refusal (`packages/local`, `crates/lusor-drivers`, `crates/lusor-cli`).** Rejected horizontal tab (`\t`) characters upfront before tapping, clearing, or typing on Android in `AdbDriver`, `AndroidEngineDriver`, `lusor-drivers` (`validate_android_text`), and `lusor-cli`, directing callers to `key` or `press` `tab` instead of shifting focus out of the active field while keeping Apple text typing unchanged. Reported by [@juanjosezap](https://github.com/juanjosezap) in [lusor-ai/phone-cli#33](https://github.com/lusor-ai/phone-cli/issues/33).
- **Decimal and numeric boundaries in `RowReading` (`packages/local`).** Preserved numeric token and decimal boundaries in `rowReading` and `sameReading` (`packages/local/src/row-reading.ts`) so distinct numeric values such as `Storage 1.25 GB` and `Storage 12.5 GB` do not collapse to identical digits and match as equal. Reported by [@AkhilTrivediX](https://github.com/AkhilTrivediX).

## 0.7.32 (2026-12-30)

### Added

- **Indian lakh and crore shorthand number verification (`packages/local`, `apps/agent-service`).** Extended `ShownNumbers` (`packages/local/src/shown-numbers.ts`) to recognize unambiguous Indian `lakh`/`lac`, rupee-prefixed `L`, `crore`/`crores`, and compound `Cr` plus `L`/`lakh` amounts with exact decimal scaling in verified JSON scrapes, while keeping standalone abbreviated `Cr` out of crore matching to avoid false matches on bank credit amounts. [#203](https://github.com/lusor-ai/lusor/pull/203) by [@devazya](https://github.com/devazya).

### Fixed

- **Android identical-bounds sibling overlay labels (`crates/lusor-drivers`).** Extended display-only label recovery (`recover_control_names` and `parse_uiautomator_internal` in `crates/lusor-drivers/src/uiautomator.rs`) across plain ADB XML and Android Helper DEX captures so unnamed clickable Android controls with no descendant label also check identical-bounds non-actionable sibling overlay nodes, while skipping actionable, editable, password, focused, and page-sized siblings. Reported in [lusor-ai/phone-cli#29](https://github.com/lusor-ai/phone-cli/issues/29).

## 0.7.31 (2026-12-30)

### Fixed

- **Plain-ADB ASCII typing reliability (`packages/local`, `crates/lusor-drivers`).** Lowered the clipboard-paste threshold to 12 characters in `AdbDriver` (`packages/local/src/drivers/adb.ts`) and 16 characters in `AdbClient::text` (`crates/lusor-drivers/src/adb.rs`), and split fallback `adb shell input text` calls into 12-character chunks (with 50 ms pacing in Rust drivers) so medium and long ASCII strings do not drop characters on Android. Reported by [@Anas-Saifi](https://github.com/Anas-Saifi) in [lusor-ai/phone-cli#28](https://github.com/lusor-ai/phone-cli/issues/28).
- **Guarded `swipe_catch` hazard detection (`crates/lusor-drivers`).** Marked clickable Android `TextView` elements at the catch point as `end_on_control` and treated empty UI trees as `end_not_readable`.

## 0.7.30 (2026-12-30)

### Fixed

- **Android `clearFocused` SDK guard on Android 12 and older (`packages/local`).** Guarded `input keycombination` Ctrl+A in `AdbDriver.clearFocused` (`packages/local/src/drivers/adb.ts`) behind an Android 13 (API 33) SDK check so Android 12 and older builds skip the broken keycombination call and fall back to `KEYCODE_MOVE_END` plus `KEYCODE_DEL` instead of typing a literal `a` and leaving existing text intact. [#201](https://github.com/lusor-ai/lusor/pull/201) by [@rohitsux](https://github.com/rohitsux).
- **Android button and row display names in Rust drivers (`crates/lusor-drivers`).** Extended display-only label recovery (`recover_control_name` and `recover_control_names` in `crates/lusor-drivers/src/uiautomator.rs`) to name unnamed clickable Android buttons and multi-child rows by prioritizing title `TextView` nodes, readable `TextView` nodes, and `ImageView` descriptions while skipping password or editable fields, scroll or page containers, and nested interactive controls. [lusor-ai/phone-cli#27](https://github.com/lusor-ai/phone-cli/pull/27) by [@SakifAzwad](https://github.com/SakifAzwad); fixes [lusor-ai/phone-cli#26](https://github.com/lusor-ai/phone-cli/issues/26).

## 0.7.29 (2026-12-30)

### Added

- **MIT `--humanize` natural touch motion (`apps/android-engine`, `packages/local`, `packages/cli`, `apps/agent-service`, `apps/android-app`, `crates/lusor-drivers`).** Added opt-in natural touch motion (jittered taps, curved swipes, and paced typing, plus `swipe_catch` in `crates/lusor-drivers`) across the Android engine, `AndroidEngineDriver`, `lusor-local`, `lusor` CLI (`--humanize` or `LUSOR_HUMANIZE=1`), Android companion app, and Rust drivers. Local Android CLI runs use the local Android engine DEX (`apps/android-engine/out/classes.dex` or `LUSOR_ANDROID_ENGINE_DEX`) and fall back to standard `adb` input with a warning when unavailable.
- **Native MIT Zapier integration app (`integrations/zapier`).** Added the Lusor Zapier Developer Platform app with workspace API-key authentication, dynamic phone selection, `Run Phone Task` (supporting `max_credits`, retry handling, raw task responses, and clear auth or pause errors), and `Get Phone Task Result` actions.

### Changed

- **Legacy documentation redirects and direct-turn migration guidance (`docs/`).** Added 40 HTTP 301 redirects in `docs/docs.json` for retired `/api-reference/deviceverbs/*`, `/api-reference/devices/*`, and legacy Korean routes, and added direct-turn migration notes in English and Korean `docs/interact/direct.mdx`.

### Fixed

- **Unnamed Android clickable wrapper labels in Rust drivers (`crates/lusor-drivers`).** Recovered display names for unnamed clickable Android containers from a single inert same-bounds direct `TextView` or `ImageView` child in `crates/lusor-drivers/src/uiautomator.rs` so interactive snapshots show readable labels instead of bare `view` entries. [lusor-ai/phone-cli#20](https://github.com/lusor-ai/phone-cli/pull/20) by [@r-scheele](https://github.com/r-scheele).

## 0.7.28 (2026-12-30)

### Breaking Changes

- **Hosted Web API namespace rename and `@lusor/sdk` `3.0.0` (`packages/sdk`, `packages/sdk-python`, `docs/`).** Moved all 29 hosted lookup operations from `/v1/data/*` and `client.data.*` to `/v1/web/*` and `client.web.*` across OpenAPI, `@lusor/sdk` `3.0.0`, the Python `lusor` SDK, and English and Korean docs, with 62 redirects preserving `/core/data-api` and `/api-reference/data/*`.

### Added

- **AI Search lookup endpoints (`packages/sdk`, `packages/sdk-python`, `docs/`).** Added six hosted AI search endpoints under `/v1/web/ai-search/*` and `client.web.aiSearch` (`chatgpt`, `claude`, `perplexity`, `gemini`, `google`, `bingCopilot`) that return structured answer text, citations, and model metadata.
- **Four MIT runnable mobile automation Kits (`kits/`).** Added `kits/ai-search-visibility`, `kits/ebay-cross-border-listings`, `kits/instagram-trial-reels`, and `kits/whatsapp-business-crm` with English and Korean `SKILL.md`, typed `@lusor/sdk` `run.ts`, `output.schema.json`, and real-Android `sample-output.json`. The catalog now includes 10 Kits.
- **Chinese and Japanese shorthand number verification (`packages/local`, `apps/agent-service`).** Extended `ShownNumbers` (`packages/local/src/shown-numbers.ts`) to recognize `万` and `億` shorthand units with exact decimal scaling in verified JSON scrapes. [#188](https://github.com/lusor-ai/lusor/pull/188) by [@jzx-bit](https://github.com/jzx-bit).

### Changed

- **Task-based 9-section API Reference and refreshed guides (`docs/`).** Reorganized English and Korean API Reference navigation (`docs/docs.json`) into 9 task-based sections across all 195 operations, added `core/web-api.mdx` (English and Korean), clarified Crawl, Map, and local `phone walk` boundaries, refreshed `compare-mobile-mcp.mdx`, added contextual Lusor Earn waitlist links in `phones/personal-vs-cloud.mdx`, and regenerated `docs/llms.txt`.
- **Lusor Earn visibility (`README.md`).** Surfaced the Lusor Earn pilot waitlist near the top of `README.md`.

### Fixed

- **iOS WebDriverAgent HTTP status diagnostics in `lusor doctor` (`packages/cli`).** Distinguished non-2xx HTTP status responses from network connection failures when checking local iOS WebDriverAgent endpoints (`packages/cli/src/doctor.ts`). [#187](https://github.com/lusor-ai/lusor/pull/187) by [@jzx-bit](https://github.com/jzx-bit).
- **Cold-launch iOS scrape scroll handling (`apps/agent-service`).** Skipped the unnecessary warm move-up scroll when iOS WebDriverAgent reports `app_not_running` on a `freshLaunch: true` scrape (`apps/agent-service/src/scrape.ts`). [#189](https://github.com/lusor-ai/lusor/pull/189) by [@jzx-bit](https://github.com/jzx-bit).
- **Android system-bar continuity check in Rust drivers (`crates/lusor-drivers`).** Changed `el.checked.is_none()` to `el.checked != Some(true)` in `crates/lusor-drivers/src/interact.rs` so unlabeled Android status and navigation bar views reporting `checked="false"` are recognized as transient system chrome and do not stale active snapshot refs. [#196](https://github.com/lusor-ai/lusor/pull/196) by [@rohitsux](https://github.com/rohitsux).

## 0.7.27 (2026-12-29)

### Added

- **Live Android display size helper in Rust drivers (`crates/lusor-drivers`).** Added `ANDROID_DISPLAY_SIZE_COMMAND`, `parse_current_display_size`, `AdbClient::current_display_size` (reading the active default-display `cur=` dimensions in the current orientation with `wm_size` fallback), and the default `InteractBackend::current_screen_size` trait method so callers such as `phone-cli` can query live display bounds when no snapshot is active. [lusor-ai/phone-cli#19](https://github.com/lusor-ai/phone-cli/pull/19) by [@SakifAzwad](https://github.com/SakifAzwad); fixes [lusor-ai/phone-cli#16](https://github.com/lusor-ai/phone-cli/issues/16).

## 0.7.26 (2026-12-29)

### Changed

- **Documentation changelog updates (`docs/changelog.mdx`, `docs/ko/changelog.mdx`).** Added the December 29, 2026 English and Korean changelog entries and refined December 28 wording.

### Fixed

- **Cross-command snapshot verification hook and Android system-bar chrome filtering (`crates/lusor-drivers`).** Added `InteractEngine::begin_turn()` in `crates/lusor-drivers` so callers such as warm `phone-cli` daemon sessions can mark retained snapshots unverified before dispatching refs or selectors, and ignored transient unlabeled Android navigation and status bar background views that do not intersect the target element during snapshot continuity checks (`is_snapshot_continuous`). [lusor-ai/phone-cli#14](https://github.com/lusor-ai/phone-cli/pull/14) by [@juanjosezap](https://github.com/juanjosezap); reported in [lusor-ai/phone-cli#12](https://github.com/lusor-ai/phone-cli/issues/12) by [@juanjosezap](https://github.com/juanjosezap).
- **Long Android `adb input text` chunking (`crates/lusor-drivers`).** Chunked ASCII `input text` calls in `encode_adb_text_args` (`adb.rs`) to at most 50 characters (`MAX_INPUT_TEXT_CHARS`) per call so long text inputs stay within Android's `InputDispatcher` window and do not drop trailing characters. [lusor-ai/phone-cli#15](https://github.com/lusor-ai/phone-cli/pull/15) by [@juanjosezap](https://github.com/juanjosezap); reported in [lusor-ai/phone-cli#13](https://github.com/lusor-ai/phone-cli/issues/13) by [@juanjosezap](https://github.com/juanjosezap).

## 0.7.25 (2026-12-29)

### Fixed

- **Short iOS idle wait timeouts (`apps/ios-wda`, `crates/lusor-ios-runner`).** Moved the `LusorWaitForIdle` timeout check into `lusor-ios-runner` (`idle_wait_used_bound` / `lusor_runner_idle_wait_used_bound`) and capped the slack at the lesser of 100 ms and one tenth of the bound so sub-second waits down to the 100 ms floor distinguish instant settles from timeouts while bounds of 1 s and above keep existing behavior. [#194](https://github.com/lusor-ai/lusor/pull/194) by [@rohitsux](https://github.com/rohitsux).
- **Unfolded dual-display iPhone screenshots, orientation, and HID targeting (`crates/lusor-ios-native`).** Added active-display discovery and candidate selection, black-frame validation, dynamic portrait and landscape bounds tracking, and target-confirmed active-display HID touch routing (returning display_unavailable rather than touching the cover display when the active screen cannot be confirmed) so unfolded dual-display iPhones (`iPhone Duo` / `iPhone19,4`) capture live screenshots and route touches to the active screen instead of returning black frames or targeting the cover display. [lusor-ai/phone-cli#11](https://github.com/lusor-ai/phone-cli/issues/11); reported by [@vladimirstibr](https://github.com/vladimirstibr).

## 0.7.24 (2026-12-29)

### Fixed

- **Android targeted fill append overwrites (`packages/local`, `apps/agent-service`).** Parsed XML `hint` attributes in `uiautomator.ts`, added focused append support in `AdbDriver` (`Ctrl+End` via `input keycombination` on Android 13+ when `clear` is `false`, failing safely on older Android builds without typing), and verified prior text on read-back in `android.ts` and `typing.ts` so targeted `fill(..., clear: false)` appends instead of silently overwriting existing field text. [#186](https://github.com/lusor-ai/lusor/pull/186) by [@justhamzashahid](https://github.com/justhamzashahid).

## 0.7.23 (2026-12-29)

### Added

- **App install check and uninstall helpers in Rust drivers (`crates/lusor-drivers`, `crates/lusor-ios-native`).** Added Android package check, app-info, and uninstall helpers (`adb.rs`), iOS WebDriverAgent app-state and removal helpers (`wda.rs`), and native iOS installed-app inventory and uninstall methods (`InstalledApp`, `list_installed_apps`, `is_app_installed`, `uninstall_app`) in `lusor-ios-native`.

### Changed

- **Consolidated Omarchy plugin (`NOTICE`).** Removed the duplicate `integrations/omarchy/` (`omarchy-lusor-phones`) plugin from this repository in favor of the standalone `phone-cli` Omarchy plugin (`github.com/lusor-ai/omarchy-phone-cli`).

### Fixed

- **iOS chunked typing retry duplication (`apps/agent-service`).** Tracked completed chunks on failed chunked iOS `type` calls (`dispatch.ts`) and restricted `no HID key mapping` punctuation-folding retries (`ios.ts`) to zero-completed-chunk failures so a later chunk refusal stops with exact progress instead of replaying and duplicating already-typed chunks. [#190](https://github.com/lusor-ai/lusor/pull/190) by [@justhamzashahid](https://github.com/justhamzashahid).

## 0.7.22 (2026-12-29)

### Changed

- **Lusor CLI `0.2.11` (`packages/cli`, `crates/lusor-cli`).** Bumped `lusor-ai` (npm) and `lusor-cli` to `0.2.11`, shipping the Android permission-prompt typing guard, `lusor doctor --check-input`, Android `uiautomator dump --windows` popup capture, iOS WDA `POST /inputs/open_url`, fast synthesized iOS typing, host-side app skill preloading, and Korean/CJK scrape fixes in the npm CLI package.

## 0.7.21 (2026-12-29)

### Added

- **iOS WebDriverAgent URL opening (`apps/ios-wda`, `crates/lusor-ios-runner`, `packages/local`).** Added `POST /inputs/open_url` to the iOS WebDriverAgent runner and `lusor-ios-runner` (allowing `http://` and `https://` URLs with strict host, bracketed IPv6, and port validation, direct launch without Siri fallback, redacted verbose logs, and scheme-plus-host responses) and wired `WdaDriver.openIntent` to open web addresses on local iPhones and iOS Simulators. [#180](https://github.com/lusor-ai/lusor/pull/180) by [@rohitsux](https://github.com/rohitsux).
- **Omarchy 4.5/4.6+ plugin (`integrations/omarchy`).** Added the MIT-licensed Lusor Phones bar-widget and keyboard-navigable panel plugin (`io.github.lusor-ai.lusor-phones`) with local device discovery, optional Lusor Cloud device listing over hardened `curl` with redirect and `.curlrc` isolation, and per-device quick actions.

### Fixed

- **Android open dropdown and popup capture in Rust drivers (`crates/lusor-drivers`, `crates/lusor-cli`).** Updated `dump_ui_xml` to query `uiautomator dump --windows /dev/tty` and merge active-window application popups on display 0 so open dropdown menus appear in Rust CLI snapshots, falling back to plain `uiautomator dump` when a window dump has no usable active window. [lusor-ai/phone-cli#10](https://github.com/lusor-ai/phone-cli/pull/10) by [@juanjosezap](https://github.com/juanjosezap).
- **Short Korean, Chinese, and Japanese labels in scrape markdown (`apps/agent-service`).** Exempted 1 and 2 character Hangul, Han, Hiragana, and Katakana labels from `rowIcon` filtering in `pageMarkdown` so real CJK labels and tabs stay in markdown output while icon font glyphs and bullets remain filtered out. [#183](https://github.com/lusor-ai/lusor/pull/183) by [@dudco](https://github.com/dudco); fixes [#182](https://github.com/lusor-ai/lusor/issues/182).
- **Korean number units in verified JSON scrapes (`packages/local`, `apps/agent-service`).** Taught `ShownNumbers` to read Korean unit suffixes (`천`, `만`, `천만`, `억`, `천억`), decreasing-unit compounds (`3만 5천원`, `1억 2,000만원`), and leading negatives with exact decimal exponent scaling so `verifiedJson` keeps valid extracted numbers. [#184](https://github.com/lusor-ai/lusor/pull/184) by [@dudco](https://github.com/dudco); fixes [#181](https://github.com/lusor-ai/lusor/issues/181).

## 0.7.20 (2026-12-29)

### Security

- **iOS 27 RemotePairing peer identity verification (`crates/lusor-ios-native`).** Verified the peer Ed25519 identity key on RemotePairing reconnects and hardened local pairing record storage.

### Fixed

- **Serialized `rustup` target installs in WebDriverAgent Xcode builds (`apps/ios-wda`).** Serialized `rustup target add` across parallel `WebDriverAgentLib` and `WebDriverAgentBroadcast` Xcode build phases in `Scripts/build-ios-runner-lib.sh` using a per-user `mkdir` lock with stale-PID recovery and signal cleanup, and stopped redirecting `rustup` output to `/dev/null` so install errors surface in the build log. [#178](https://github.com/lusor-ai/lusor/pull/178) by [@rohitsux](https://github.com/rohitsux).
- **Screen-checker fallback validation (`packages/local`, `apps/agent-service`).** Required primary screen-checker replies to pass caller-level answer validation before skipping fallback in interruption checks and `check_image`.

## 0.7.19 (2026-12-29)

### Added

- **Opt-in Android input check in `lusor doctor` (`packages/cli`).** Added `--check-input` to `lusor doctor` to probe `input keyevent 0` and print remediation steps when an OEM device blocks `INJECT_EVENTS`. Default `lusor doctor` runs still send no device input. [#175](https://github.com/lusor-ai/lusor/pull/175) by [@jzx-bit](https://github.com/jzx-bit); fixes [#165](https://github.com/lusor-ai/lusor/issues/165) reported by [@juanjosezap](https://github.com/juanjosezap).
- **Authenticated iOS 27 RemotePairing network transport (`crates/lusor-ios-native`).** Exposed authenticated iOS 27 RemotePairing network discovery and transport support in `lusor-ios-native` alongside `doctor` diagnostics.
- **Lusor Earn waitlist link (`README.md`).** Added a link to the Lusor Earn waitlist (`https://lusor.ai/earn`) in `README.md`.

### Changed

- **Pi extension documentation and cleanup (`packages/pi`).** Updated `@lusor/pi-phone-use` to `0.5.3`, separated Pi Terminal and Pi Roam documentation, and removed the bundled `/lusor-rex` viewer wrapper from the Pi extension.

### Security

- **Android permission-prompt guard on bare untargeted typing (`crates/lusor-drivers`, `crates/lusor-cli`, `packages/local`, `apps/agent-service`).** Refused bare untargeted Android `type` and `fill` calls when an Android system permission controller, package installer, or `GrantPermissions` dialog is in front so blind typing cannot accept a permission dialog. Targeted `fill` keeps zero extra device calls and normal apps such as Termux continue working unchanged. Reported by [@juanjosezap](https://github.com/juanjosezap).

### Fixed

- **Attached Android popup windows in `uiautomator` dumps (`packages/local`).** Updated `AdbDriver` to query `uiautomator dump --windows` and merge the active window with its higher-layer application popups on display 0 so dropdowns and popup menus appear in local accessibility trees. Older Android builds fall back to single-window dumps. [#176](https://github.com/lusor-ai/lusor/pull/176) by [@jzx-bit](https://github.com/jzx-bit); fixes [#164](https://github.com/lusor-ai/lusor/issues/164) reported by [@Sohaibasif8532](https://github.com/Sohaibasif8532).
- **Duplicate actionable iOS accessibility nodes (`apps/ios-wda`, `crates/lusor-ios-runner`).** Deduplicated identical actionable iOS accessibility nodes in `LusorCompressedTree` and `lusor-ios-runner` (`!isRoot && !fullTree`) while preserving distinct selection, enabled, and focus state and leaving `fullTree` unchanged. [#177](https://github.com/lusor-ai/lusor/pull/177) by [@rohitsux](https://github.com/rohitsux).

## 0.7.18 (2026-12-29)

### Added

- **Fast synthesized iOS typing (`apps/ios-wda`, `packages/local`, `docs/`).** Added an optional `typing_speed` parameter on `POST /inputs/type` in WebDriverAgent (clamped to `1..=2000` characters per second, passed directly to `FBTypeText` without mutating global runner settings) and wired `WdaDriver` to send `700` characters per second by default with `LUSOR_IOS_TYPING_SPEED` override and `0`/`false`/`off` opt-out. `/inputs/secret` stays at the default 60 characters per second cadence, and older WDA runners ignore `typing_speed`. Documented the setting in English and Korean local CLI docs. [#174](https://github.com/lusor-ai/lusor/pull/174) by [@leonhelfinger](https://github.com/leonhelfinger).
- **Host-side app skill preload on initial screen (`apps/agent-service`, `docs/`).** Preloaded the matching installed `SKILL.md` into the initial screen payload under `APP SKILL ALREADY LOADED` by bundle ID, package name, app display name, or task keywords (including 2-character non-ASCII keywords), preferring an explicit task-named app over a stale foreground app. Documented the behavior in English and Korean local CLI docs. [#174](https://github.com/lusor-ai/lusor/pull/174) by [@leonhelfinger](https://github.com/leonhelfinger).

### Fixed

- **Faster `phone_goto` navigation and clearer missing-row diagnostics (`apps/agent-service`, `skills/settings`).** Stopped `phone_goto` settle polling as soon as the next route target appears, bounded vertical scroll searches, listed visible navigation candidate rows when a target row is missing, and updated `skills/settings/SKILL.md` with iOS Appearance and tree-only `phone_goto` guidance. [#174](https://github.com/lusor-ai/lusor/pull/174) by [@leonhelfinger](https://github.com/leonhelfinger).
- **Object-argument compatibility for `phone.wait` and `phone.press` (`apps/agent-service`).** Accepted `{ ms }` on `phone.wait` and `{ key, ... }` on `phone.press` in code-mode scripts alongside existing positional signatures. [#174](https://github.com/lusor-ai/lusor/pull/174) by [@leonhelfinger](https://github.com/leonhelfinger).

## 0.7.17 (2026-12-29)

### Added

- **Google Maps Android directions guide (`skills/google-maps`).** Added `skills/google-maps/references/android-directions.md` and linked it from `skills/google-maps/SKILL.md` to cover directions links, saved route options, transit trip checks, and multi-stop routes on Android, backed by a real-phone Android verification run. [#173](https://github.com/lusor-ai/lusor/pull/173) by [@Moinvyrn](https://github.com/Moinvyrn).

## 0.7.16 (2026-12-28)

### Fixed

- **iOS keyboard scroll clamping and occlusion guidance (`packages/local`, `apps/agent-service`).** Added in-memory iOS keyboard geometry (`iosKeyboardRect`, `iosFocusedEditableBottom`, `iosKeyboardGuard`) so downward scrolls shift above an active iPhone keyboard instead of tapping keys, matching Android `swipeOffKeyboard`, and documented keyboard occlusion in `apps/agent-service/skills/platform/ios.md`. [#171](https://github.com/lusor-ai/lusor/pull/171) by [@Adrian93Box](https://github.com/Adrian93Box).

## 0.7.15 (2026-12-28)

### Fixed

- **Secret typing path for `type` with `secret: true` on Android (`packages/local`).** Routed `AdbDriver` `type` requests carrying `secret: true` through the same secret path as `type_secret`. Long ASCII secrets stay on `adb shell input text` without touching the clipboard, and non-ASCII secrets use `set-secret-file` with clipboard cleanup. [#160](https://github.com/lusor-ai/lusor/pull/160) by [@Adrian93Box](https://github.com/Adrian93Box).
- **iOS accessibility timeout visual fallback during hybrid scrape (`apps/agent-service`).** Extended guarded visual fallback on iOS accessibility timeouts to hybrid `scrape` captures, preserving device-state guards, explicit `phone_screenshot` refusals, and `tree` mode behavior.
- **Standalone test environment for background verification teardown (`apps/agent-service`).** Stubbed screen-checker environment variables in `judge-shadow-teardown.test.ts` so the `apps/agent-service` test suite runs cleanly without hosted credentials.

## 0.7.14 (2026-12-28)

### Added

- **Community app skill (`skills-unverified/`).** Added Material Files for Android ([#162](https://github.com/lusor-ai/lusor/pull/162) by [@Refaat2020](https://github.com/Refaat2020)).

### Fixed

- **ADB server startup diagnostics in Rust `lusor doctor` (`crates/lusor-cli`, `crates/lusor-drivers`).** Reported the underlying `adb` daemon fatal log line and port-conflict recovery hint when the ADB server fails to start, matching `@lusor/cli`. [#170](https://github.com/lusor-ai/lusor/pull/170) by [@juanjosezap](https://github.com/juanjosezap).
- **Screen capture and visual fallback reliability (`apps/agent-service`).** Added guarded native screenshot fallback when a live video stream misses a frame or rejects capture, visual fallback when Android accessibility returns an empty window (`null` root) or when iOS accessibility times out, and cleaner teardown of background verification tasks.
- **Public Cloud changelog updates (`docs/`).** Published the December 28 Lusor Cloud reliability updates in the English and Korean changelogs (`docs/changelog.mdx`, `docs/ko/changelog.mdx`).

## 0.7.13 (2026-12-28)

### Added

- **Fixed-port Android Chrome CDP forwarding (`packages/cli`, `packages/local`, `README.md`, `docs/`).** Added optional `--port <n>` on `lusor browser` (validated `1` to `65535`, rejected under `--cloud`) using `adb forward --no-rebind` so existing forwards are never overwritten. [#142](https://github.com/lusor-ai/lusor/pull/142) by [@BoutaharYouness](https://github.com/BoutaharYouness).
- **Community app skill (`skills-unverified/`).** Added Markor for Android ([#167](https://github.com/lusor-ai/lusor/pull/167) by [@fayzkk889](https://github.com/fayzkk889)).

### Fixed

- **ADB server startup diagnostics in `lusor doctor` (`packages/cli`).** Reported the underlying `adb` stderr/stdout reason when `lusor doctor` cannot start or reach the ADB server. [#166](https://github.com/lusor-ai/lusor/pull/166) by [@juanjosezap](https://github.com/juanjosezap).

## 0.7.12 (2026-12-28)

### Added

- **Target apps list and App Evaluation guides (`TARGET-APPS.md`, `challenges/`, `skills/`, `skills-unverified/`).** Added `TARGET-APPS.md` with Tier 1 missing apps and Tier 2 stress-evaluation targets, and updated the challenge and skill guides to the three-part App Evaluation, Skill, and Proof bar.
- **Community health and contributor guides (`CODE_OF_CONDUCT.md`, `CONTRIBUTORS.md`, `AGENTS.md`, `CLAUDE.md`, `.github/pull_request_template.md`, `CONTRIBUTING.md`).** Added the Contributor Covenant Code of Conduct, pull request template, contributor recognition list, agent contributor guides, and updated contributing instructions covering per-contributor `Co-authored-by:` commit credit and AI-assisted pull request disclosure.
- **Resident Android engine daemon (`apps/android-engine`).** Added local-socket and stdio daemon mode (`LocalMain --serve --stdio`).
- **Opt-in local latency tracing, persistent Android engine driver, and Android screen-read elision (`packages/local`, `apps/agent-service`).** Added `--trace <file>` (`LUSOR_BENCH_TRACE`) metadata-only JSONL tracing, opt-in `AndroidEngineDriver` (`LUSOR_ANDROID_ENGINE=1`) over `LocalMain --serve --stdio`, and Android JSON screen-read elision. [#155](https://github.com/lusor-ai/lusor/pull/155) by [@leonhelfinger](https://github.com/leonhelfinger).
- **Multi-form-factor and `phone-cli` starter examples (`examples/`).** Added `examples/device-cli-multi-form-factor` and updated `examples/phone-cli-starter`.
- **Community app skills (`skills-unverified/`).** Added Simple Time Tracker ([#156](https://github.com/lusor-ai/lusor/pull/156) by [@justhamzashahid](https://github.com/justhamzashahid)) and Catima ([#163](https://github.com/lusor-ai/lusor/pull/163) by [@Sohaibasif8532](https://github.com/Sohaibasif8532)) for Android.

### Changed

- **MIT license for `apps/android-engine` and `apps/android-app` (`apps/android-engine`, `apps/android-app`, `NOTICE`, `README.md`, `README.ko.md`).** Re-licensed both standalone Android folders from `AGPL-3.0-only` to `MIT` so all Lusor-authored directories under the repository ship under MIT, while keeping `BSD-3-Clause` on upstream `apps/ios-wda`, and simplified `apps/android-engine` input injection to fast direct gestures and typing.
- **Local Android typing, settle, and screen-guard latency (`packages/local`, `apps/agent-service`, `apps/android-engine`).** Pasted long non-secret ASCII strings (`>= 24` characters) through the clipboard with a 10-second `input text` timeout cap, tightened plain keystroke delays in `InputInjector`, reused fresh send-gate UI trees for up to 10 seconds before non-send taps, reused single slow captures during Android adaptive settle, and reused known foreground app metadata in the local foreign-app guard. [#155](https://github.com/lusor-ai/lusor/pull/155) by [@leonhelfinger](https://github.com/leonhelfinger).

### Security

- **POSIX shell denylist hardening (`apps/shared-adb-lib`).** Hardened `parse_chain` and `validate_command` to enforce POSIX single-quote and double-quote escape rules, reject newlines, carriage returns, NUL bytes, unclosed quotes, and unquoted or double-quoted shell expansions (`$(...)`, backticks, `${...}`, `$[...]`), expand blocked shell commands, and unwrap prefix wrappers (`env`, `command`, `builtin`, `nohup`, `time`, `nice`, `timeout`) with path and `--user` normalization. Reported by Pruthvi ([@pruthvikx](https://github.com/pruthvikx)).

### Fixed

- **Local `awaiting_human` parked run payload (`apps/agent-service`).** Reported `status: "awaiting_human"` with `question` and optional `options` when a local run parks for human input, and skipped session-channel relay retries when no channel is attached. [#103](https://github.com/lusor-ai/lusor/pull/103) by [@WTFitsmemyself](https://github.com/WTFitsmemyself).
- **Covered unnamed toolbar overflow twin in Android paint order (`packages/local`).** Hid covered unnamed toolbar overflow twins in `paintedUnder` so obscured duplicate overflow buttons do not intercept taps. [#154](https://github.com/lusor-ai/lusor/pull/154) by [@kaustumbh7](https://github.com/kaustumbh7).
- **Android shell exception details in Rust `lusor-drivers` (`crates/lusor-drivers`).** Preserved the exception reason below Android's `Exception occurred while executing` header in `adb.rs` to match `@lusor/local`. [#158](https://github.com/lusor-ai/lusor/pull/158) by [@juanjosezap](https://github.com/juanjosezap).

## 0.7.11 (2026-12-28)

### Added

- **README and pricing docs updates (`README.md`, `README.ko.md`, `docs/`).** Replaced the README demo GIF with a static SnapMotion header linked to the product video, switched the README badge row to reliable `badgen.net` badges, and updated Cloud iPhone pricing documentation in English and Korean to $80/month or $65/month billed annually ($780/year).
- **Local `phone_*` action events (`packages/local`, `apps/agent-service`).** Emitted `phone_*` action events for direct and intercepted code interact turns.
- **Community app skills (`skills-unverified/`).** Added community-contributed skills for Google Calculator ([#116](https://github.com/lusor-ai/lusor/pull/116) by [@dhrumilrana25](https://github.com/dhrumilrana25)), Fossify Calculator ([#122](https://github.com/lusor-ai/lusor/pull/122) by [@jikeokwu](https://github.com/jikeokwu)), BookMyShow ([#123](https://github.com/lusor-ai/lusor/pull/123) by [@Krishduttm](https://github.com/Krishduttm)), Google Contacts ([#125](https://github.com/lusor-ai/lusor/pull/125) by [@S-Sahanii0](https://github.com/S-Sahanii0)), Fossify Paint ([#128](https://github.com/lusor-ai/lusor/pull/128) by [@HaseebUllahButt](https://github.com/HaseebUllahButt)), Apple Files ([#130](https://github.com/lusor-ai/lusor/pull/130) by [@kapunakap](https://github.com/kapunakap)), Google Photos ([#133](https://github.com/lusor-ai/lusor/pull/133) by [@Dialo-clouds](https://github.com/Dialo-clouds)), Notion ([#134](https://github.com/lusor-ai/lusor/pull/134) by [@SpandanM110](https://github.com/SpandanM110)), Traveloka ([#135](https://github.com/lusor-ai/lusor/pull/135) by [@Yuda-witanto](https://github.com/Yuda-witanto)), AbhiBus ([#136](https://github.com/lusor-ai/lusor/pull/136) by [@raj921](https://github.com/raj921)), Quran for Android ([#138](https://github.com/lusor-ai/lusor/pull/138) by [@ahmed-shorbagy](https://github.com/ahmed-shorbagy)), and Apple Health ([#144](https://github.com/lusor-ai/lusor/pull/144) by [@rohangandotra18](https://github.com/rohangandotra18)).

### Fixed

- **iOS Home Screen cross-turn `stale_ref` continuity (`crates/lusor-drivers`).** Allowed cross-turn ref continuity when both snapshots have no foreground app bundle ID (such as the iOS Home Screen) and a non-empty matching tree, and prevented unrelated sibling `value` ticks (such as the Clock icon updating) from invalidating unaffected refs.
- **Android shell exception details and Xiaomi `INJECT_EVENTS` hint (`packages/local`).** Preserved the exception reason below Android's `Exception occurred while executing` header and added an actionable Xiaomi `USB debugging (Security settings)` hint when `INJECT_EVENTS` is denied. [#151](https://github.com/lusor-ai/lusor/pull/151) by [@juanjosezap](https://github.com/juanjosezap).
- **PAX byte-length slicing for non-ASCII skill archive paths (`packages/cli`).** Sliced PAX extended header records by byte offset before UTF-8 decoding so Korean and other non-ASCII skill filenames extract cleanly. [#146](https://github.com/lusor-ai/lusor/pull/146) by [@kostis500](https://github.com/kostis500).
- **IPv6 SSE transport bind parsing (`packages/local`).** Parsed bracketed IPv6 `[host]:port` bind strings (such as `[::1]:port`) in the SSE streaming transport. [#147](https://github.com/lusor-ai/lusor/pull/147) by [@kostis500](https://github.com/kostis500).
- **WHATWG SSE line framing in Python SDK (`packages/sdk-python`).** Split SSE streams strictly on CR, LF, and CRLF boundaries so Unicode line separators inside event data are preserved. [#148](https://github.com/lusor-ai/lusor/pull/148) by [@kostis500](https://github.com/kostis500).
- **Raycast `phone_*` tool step labels (`integrations/raycast/`).** Labeled `phone_*` tool steps cleanly in Raycast task formatting. [#149](https://github.com/lusor-ai/lusor/pull/149) by [@kostis500](https://github.com/kostis500).
- **Rust CLI `browser` Android recovery hints (`crates/lusor-cli`).** Surfaced actionable `adb` recovery steps in `lusor browser` when a device is offline, unauthorized, or missing USB permissions. [#150](https://github.com/lusor-ai/lusor/pull/150) by [@kostis500](https://github.com/kostis500).
- **Android `no permissions` state in Roam, Rex, and Herdr (`packages/pi/roam/`, `integrations/rex/`, `integrations/herdr/`).** Parsed `adb`'s `no permissions` device state consistently across Roam, Rex, and Herdr integrations. [#132](https://github.com/lusor-ai/lusor/pull/132) by [@rockaneroll](https://github.com/rockaneroll).
- **Covered Android leaf `Button` slot collision (`packages/format`, `packages/local`).** Hid covered Android leaf `Button` elements on exact slot collisions so tapping a visible control does not activate an obscured button behind it. [#131](https://github.com/lusor-ai/lusor/pull/131) by [@kapunakap](https://github.com/kapunakap).
- **Android `uiautomator` not-idle error reporting (`packages/local`).** Reported when an Android screen did not go idle in `AdbDriver.dumpXml` instead of a generic aborted error. [#127](https://github.com/lusor-ai/lusor/pull/127) by [@Krishduttm](https://github.com/Krishduttm).
- **Scrape number grounding, short-number rows, and Indian digit grouping (`packages/local`).** Compared numeric scrape fields by value rather than text ([#120](https://github.com/lusor-ai/lusor/pull/120) by [@Krishduttm](https://github.com/Krishduttm)), preserved short numbers at the start of a row ([#121](https://github.com/lusor-ai/lusor/pull/121) by [@Krishduttm](https://github.com/Krishduttm)), and parsed Indian digit grouping such as `1,29,999` as a single number ([#126](https://github.com/lusor-ai/lusor/pull/126) by [@Krishduttm](https://github.com/Krishduttm)).
- **Local BYOK error copy and bounded send-check reasoning (`packages/local`, `apps/agent-service`).** Showed local BYOK provider error copy on HTTP 401/402/429 responses and bounded reasoning in the local send check.
- **Live-screen stream recovery (`apps/agent-service`).** Rechecked the screen stream after a transient `no_stream` response before stopping or downgrading.

## 0.7.10 (2026-12-26)

### Breaking Changes

- **Flat `phone.*` code mode and `phone_*` agent tools (`packages/local`, `packages/cli`, `apps/agent-service`, `lusor-ai@0.2.10`).** Replaced `page.*` with flat `phone.*` methods in `lusor interact --code` and renamed internal mobile-agent tools from `device_*` to `phone_*`. Update `lusor interact --code` scripts from `page.*` to `phone.*` and rename custom `device_*` tool calls to `phone_*`.

### Added

- **Local app skill testing via `lusor run --skill <path>` (`packages/cli`, `apps/agent-service`, `lusor-ai@0.2.10`).** Added `--skill <path>` on `lusor run` to load and test a local app skill directly on a connected device. [#108](https://github.com/lusor-ai/lusor/pull/108) by [@chiragdhunna](https://github.com/chiragdhunna).
- **Open-source mobile agent runtime guidelines (`apps/agent-service/skills/`).** Published the mobile agent runtime guidelines and platform addenda (`agent-guidelines.md`, `platform/android.md`, and `platform/ios.md`).
- **Unified `lusor-ios-runner` Rust static library and experimental Blood C-ABI target (`crates/lusor-ios-runner`, `apps/ios-wda`, `experimental/lusor-blood/`).** Linked `liblusor_ios_runner.a` into `apps/ios-wda` for native screen-tree formatting, denylist checks, ReplayKit broadcast pipeline, and secret masking, and added an experimental C-ABI static library target in `experimental/lusor-blood/`.
- **Documentation and pairing guides (`docs/`).** Added standalone `phone-cli` documentation, reorganized `docs.lusor.ai` navigation, added the `@lusor/agent-device` provider guide, and updated iOS Wi-Fi pairing guides in English and Korean.
- **RexPhone and Raycast updates (`integrations/rex/`, `integrations/raycast/`).** Added real-time Cloud video streaming and target-bound pane reuse in RexPhone, plus Raycast AI Chat `view-screen` screenshot and task-link responses.
- **Verified Google Maps wheelchair-access guide (`skills/google-maps/`).** Added a verified wheelchair-access guide for Google Maps. [#118](https://github.com/lusor-ai/lusor/pull/118) by [@AsadullahMansoor](https://github.com/AsadullahMansoor).
- **Community app skills (`skills-unverified/`).** Added community-contributed skills for Google Play Store ([#81](https://github.com/lusor-ai/lusor/pull/81) by [@MichaelTeele](https://github.com/MichaelTeele)), Grab ([#91](https://github.com/lusor-ai/lusor/pull/91) by [@saurabh](https://github.com/saurabh)), Google Messages ([#98](https://github.com/lusor-ai/lusor/pull/98) by [@dprolificanthropos](https://github.com/dprolificanthropos)), Pinterest ([#104](https://github.com/lusor-ai/lusor/pull/104) by [@Vivekagent47](https://github.com/Vivekagent47)), talabat ([#106](https://github.com/lusor-ai/lusor/pull/106) by [@ahmednfwela](https://github.com/ahmednfwela)), IMDb ([#110](https://github.com/lusor-ai/lusor/pull/110) by [@StarGaze870](https://github.com/StarGaze870)), Todoist ([#111](https://github.com/lusor-ai/lusor/pull/111) by [@Nodenovax](https://github.com/Nodenovax)), Zillow ([#113](https://github.com/lusor-ai/lusor/pull/113) by [@Rakesh9818](https://github.com/Rakesh9818)), Shazam ([#114](https://github.com/lusor-ai/lusor/pull/114) by [@AsadullahMansoor](https://github.com/AsadullahMansoor)), Termux ([#115](https://github.com/lusor-ai/lusor/pull/115) by [@juanjosezap](https://github.com/juanjosezap)), and Android Files ([#117](https://github.com/lusor-ai/lusor/pull/117) by [@syedmustafan](https://github.com/syedmustafan)).

### Security

- **Hardened iOS secret masking (`apps/ios-wda`, `crates/lusor-ios-runner`).** Added canonical Unicode (NFC/NFD) secret matching, combining-mark boundary preservation, and NUL-safe byte-length FFI across `ios-wda` and `lusor-ios-runner`.

### Fixed

- **Android Unicode paste in Flutter apps (`packages/local`, `crates/lusor-drivers`, `lusor-ai@0.2.10`).** Pasted non-ASCII text on Android using Ctrl+V with `KEYCODE_PASTE` fallback so Unicode input lands reliably in Flutter apps across both `@lusor/local` ([#105](https://github.com/lusor-ai/lusor/pull/105) by [@ahmednfwela](https://github.com/ahmednfwela)) and the Rust `adb` driver ([#107](https://github.com/lusor-ai/lusor/pull/107) by [@ahmednfwela](https://github.com/ahmednfwela)).
- **Shared Android `no permissions` parsing (`packages/local`, `packages/cli`, `lusor-ai@0.2.10`).** Shared `adb` `no permissions` state parsing across `lusor devices`, `lusor run`, `lusor doctor`, and `lusor browser`. [#102](https://github.com/lusor-ai/lusor/pull/102) by [@rockaneroll](https://github.com/rockaneroll).
- **Local agent runtime reliability (`apps/agent-service`, `lusor-ai@0.2.10`).** Hardened local `stale_ref` retry matching, top-level `phone_type` text payloads, Android prefilled placeholder clearing, and trailing iOS stream-miss handling.

## 0.7.9 (2026-12-25)

### Added

- **Native Rust crates and CLI (`crates/lusor-format`, `crates/lusor-drivers`, `crates/lusor-cli`, MIT).** Added a zero-`unsafe` MIT Cargo workspace with `@lusor/format` parity (`wasm32` clean), Android `adb`/`uiautomator` and iPhone WDA drivers, and a `3.75 MiB` static `lusor` CLI binary (`1.17 ms` median cold `--version` startup).
- **Experimental Blood port and 3-way benchmarks (`experimental/lusor-blood/`, MIT).** Added a pure Blood (`0.0.22`) pre-alpha port of the deterministic Lusor Local core (`1.25 MiB` stripped binary, `1.04 ms` cold start) with reproducible TypeScript vs Rust vs Blood benchmarks and byte-exact SHA-256 parity.
- **Raycast extension (`integrations/raycast/`, MIT).** Added the open-source macOS Raycast extension on `@lusor/sdk@2.3.0` with live task steps, inline screenshots, and recent tasks.
- **Korean docs, onboarding, and examples (`docs/ko/`, `onboarding.ko.md`, `examples/**/README.ko.md`).** Added 129 Korean documentation pages with Mintlify's language switcher, Korean onboarding and 14 example guides, and the tightened 7-tool Claude Directory MCP guide (`docs/connect/claude-directory.mdx`).
- **iPhone picker-wheel `fill` (`packages/local`, `lusor-ai@0.2.9`).** Let iPhone `fill` set `XCUIElementTypePickerWheel` values via WebDriverAgent `set_value`. [#94](https://github.com/lusor-ai/lusor/pull/94) by [@pavel-zolotov](https://github.com/pavel-zolotov).

### Security

- **Hybrid send guard and user-confirmed override (`packages/local`, `apps/agent-service`, `lusor-ai@0.2.9`).** Added explicit `irreversible` marking, an 8-language backstop, local BYOK confirmation checking, and closed-vocabulary single-use screen-scoped send overrides.

### Fixed

- **RexPhone discovery and public CI stability (`integrations/rex/`).** Prevented host `adb` daemon hangs in RexPhone device discovery and tests.

## 0.7.8 (2026-12-25)

### Added

- **Korean skills catalog and CLI language flags (`skills/`, `kits/`, `plugins/lusor/`, `packages/cli`, `apps/agent-service`, `lusor-ai@0.2.8`).** Added Korean translations (`SKILL.ko.md`, 12 translated reference guides, and `README.ko.md`) across all 38 verified app skills, public Kits, and core plugin skills, plus `lusor skills list|install --lang en|ko` and `--lang en|ko` runtime selection.
- **Full Korean README (`README.ko.md`, `README.md`).** Completed the 1:1 Korean `README.ko.md` with the top `English | 한국어 (Korean)` language switcher.
- **Read-to-Mobile Data API, SDK 2.3.0, and Cloud API docs (`packages/sdk`, `packages/sdk-python`, `docs/`).** Shipped `@lusor/sdk@2.3.0`, documented the Read-to-Mobile `/v1/data/*` and dual-platform Tier 2 launch in `docs/changelog.mdx`, added the standalone read-only Claude Search MCP guide (`docs/connect/claude-search.mdx`), and synced OpenAPI and SDK types for multi-region Cloud Android locations and prepaid device routes.
- **Community app skills (`skills-unverified/`).** Added community-contributed skills for Fossify Notes, Duolingo, and Obsidian.

### Security

- **Local destination check hardening (`packages/local`, `lusor-ai@0.2.8`).** Updated local destination checks (`send-guard`) to inspect enclosing clickable controls, sibling chip labels, and multi-word labelled icon buttons so suggested-reply chips trigger destination verification. Reported by [@dprolificanthropos](https://github.com/dprolificanthropos).

### Fixed

- **macOS and Linux Bash test stability (`packages/local`, `lusor-ai@0.2.8`).** Fixed concurrent test flakes in the local Android `adb` test suite on macOS and Linux Bash.

## 0.7.7 (2026-12-24)

- **Local Android Hangul/Unicode typing and foldable display sizing (`packages/local`, `packages/cli`, `lusor-ai@0.2.7`).** Local Android `adb` runs now type Korean Hangul and full Unicode via an embedded MIT clipboard helper and `KEYCODE_PASTE` (with `EXTRA_IS_SENSITIVE` marking and clipboard cleanup for Unicode secrets, while pure ASCII stays on `input text`), and refresh `wm size` on every capture so foldables update bounds mid-run without clipping.
- **Korean app recognition and Korean README (`packages/format`, `README.ko.md`, `README.md`).** Added 9 Korean app names (Baemin, CatchTable, Coupang, KakaoMap, KakaoTalk, KORAIL, Naver, Naver Map, Olive Young) to `@lusor/format`, added `README.ko.md`, and linked it from the top of `README.md`.
- Updated lusor doctor to show different recovery steps for offline Android devices, missing USB permissions and pending authorization. [#87](https://github.com/lusor-ai/lusor/pull/87) by [@leonhelfinger](https://github.com/leonhelfinger).

## 0.7.6 (2026-12-23)

- **MIT License for root, CLI, local driver, and agent runner (`LICENSE`, `NOTICE`, `packages/cli`, `packages/local`, `apps/agent-service`).** Switched the repository root, `lusor-ai` CLI, `@lusor/local`, and `apps/agent-service` to the MIT License while keeping `BSD-3-Clause` on `apps/ios-wda`.
- **CLI `--code-file` and snapshot field docs (`packages/cli`, `lusor-ai@0.2.6`).** Added `--code-file` (and `-` for stdin) for multi-line `lusor interact` scripts and clarified direct-action vs snapshot field names.
- Fixed Android screen reads that skipped elements with single-quoted XML attributes. [#71](https://github.com/lusor-ai/lusor/pull/71) by [@kaustumbh7](https://github.com/kaustumbh7).
- Added Android 16 drawing order to local screen reads so Lusor can compare overlapping controls. [#77](https://github.com/lusor-ai/lusor/pull/77) by [@kaustumbh7](https://github.com/kaustumbh7).
- **Mobile README preview and integrations (`README.md`, `integrations/n8n/`, `skills-unverified/`).** Replaced the bare hero video URL in `README.md` with a clickable animated GIF preview for mobile web, added `n8n-nodes-lusor@0.2.0` webhook triggers, and merged new community app skills.

## 0.7.5 (2026-12-22)

- **First-run CLI GitHub star nudge (`packages/cli`, `lusor-ai@0.2.5`).** Local `run`, `scrape`, `crawl`, and `interact` runs now print a once-per-user GitHub star nudge to `stderr` after the first successful run. It is suppressed on non-TTY `stderr` and when `CI`, `--json`, `LUSOR_NO_STAR_NUDGE`, or `DO_NOT_TRACK` is set, and persists state at `~/.lusor/star-nudge-shown` (or under `$LUSOR_STATE_DIR` or `$XDG_STATE_HOME`).
- **Post-first-run GitHub star onboarding updates (`onboarding.md`, `docs/llms.txt`, `challenges/README.md`, `skills-unverified/README.md`).** Updated onboarding, challenge, and skill guides with a post-first-run GitHub star prompt.
- **Workflow, IDE, and framework integrations (`integrations/`, `examples/`, `docs/connect/`).** Added integration packages for `n8n`, `dify`, `crewai`, `activepieces`, `langflow`, `flowise`, `zed`, `continue`, `roo-code`, and `vscode`, runnable examples under `examples/`, and 31 new `docs/connect/` guides.

## 0.7.4 (2026-12-21)

- **1-prompt agent onboarding (`README.md`, `onboarding.md`).** Added a copyable 1-prompt setup box to the top of `README.md` and a standalone `onboarding.md` guide covering local Android and iPhone setup (`npx lusor-ai`) and Remote MCP (`https://mcp.lusor.ai/mcp`) for Claude Code, Codex, Cursor, ChatGPT, Hermes, OpenCode, and Pi.
- **Local CLI Windows and Android launch fixes (`packages/local`, `packages/cli`, `lusor-ai@0.2.4`).** Avoided unsupported directory and file `fchmod` calls on Windows while keeping symlink refusal and POSIX permission enforcement intact, and updated Android package-only `open_app` to resolve the launcher activity via `cmd package resolve-activity --brief` and launch with `am start -W` (`MAIN`/`LAUNCHER`) before falling back to `monkey`.

## 0.7.3 (2026-12-21)

- **Pi extension phone discovery (`packages/pi`, `@lusor/pi-phone-use@0.3.4`).** `lusor_devices` validates local CLI JSON output, keeps local phones visible with `cloudError` when Lusor Cloud fails to load, reports distinct recovery guidance for missing `lusor`, missing `adb`, unauthorized, or offline local Android phones, and preserves `device_route_unavailable` when `adb` cannot run.
- **Offline engineering challenges (`challenges/`, MIT).** Added both offline challenge tracks that run locally with Node.js 18+ or Python 3.9+ and no phone, emulator, or account: Track 1 (`mobile-agent-debug`, four UI-tree debugging tasks) and Track 2 (`custom-app-eval`, build and validate a custom offline mobile-agent eval scenario) with fork-and-PR submission rules under `challenges/submissions/`.
- **Documentation and OpenAPI updates (`docs/`, `skills/README.md`).** Documented pay-as-you-go Cloud Android pricing and API controls (`docs/api-reference/openapi.yaml`, `docs/billing/credits-and-minutes.mdx`, `docs/phones/personal-vs-cloud.mdx`), added BrowseApps directory links (`browseapps.sh`), shortened `docs/llms.txt`, aligned local video-scraping loop-detection wording (`docs/core/video-scraping.mdx`), and updated `docs/changelog.mdx`.

## 0.7.2 (2026-12-20)

- **iPhone `recent` action (`packages/local`, `apps/agent-service`).** `InteractEngine` now supports the `recent` (App Switcher) action on iPhone as well as Android.
- **Gemini CLI and Skillshare manifests (`gemini-extension.json`, `skillshare-hub.json`).** Added `gemini-extension.json` for Gemini CLI Extensions and `skillshare-hub.json` for Skillshare skill installs.
- **Documentation and client guides (`docs/`, `README.md`, `context7.json`).** Added the Playwright on real phones hub (`docs/playwright.mdx`) and root `context7.json`, upgraded AI client guides (Claude, Cursor, Codex, ChatGPT, Hermes, and Grok Build Cloud Agents MCP), and updated overview and comparison pages.
- **SDK docstrings and public CI (`packages/sdk`, `packages/sdk-python`, `.github/workflows/ci.yml`).** Updated OpenAPI-generated SDK docstrings for iPhone `recent` and single-phone Cloud iPhone removal preview, and upgraded public CI actions to `actions/checkout` v7.0.1 and `actions/setup-node` v7.2.0.

## 0.7.1 (2026-12-18)

- **Local Android lock-state detection (`packages/local`, `lusor-ai@0.2.3`).** `AdbDriver.deviceDetails()` reads Android lock state (`isKeyguardShowing`, `mDreamingLockscreen`, and `mAwake`) over `adb` and reports it to the screen guard. Unlocked local Android phones and emulators no longer fail app launches with a false locked-phone error, while locked phones stay refused.

## 0.7.0 (2026-12-18)

- **CLI diagnostics and client setup (`packages/cli`, `lusor-ai@0.2.2`).** Added `npx lusor-ai doctor` to check the Node runtime, attached ADB devices, iPhone WebDriverAgent and `iproxy`, `ffmpeg`, local model keys, Lusor Cloud auth, and MCP client configs in one command. Added `npx lusor-ai init` (`--all`, `--client`, `--auth oauth|api-key`, `--scope user|project`, `--dry-run`) to configure Claude Code, Cursor, Codex, and Pi idempotently without writing raw secrets to disk.
- **Strict JSON checkout approval gate (`kits/authenticated-purchase`).** Replaced freeform checkout total parsing with a strict JSON-only approval payload that validates totals and rejects duplicate JSON keys before human confirmation.
- **Pi package update (`@lusor/pi-phone-use@0.3.2`).** Published `0.3.2` on npm with an updated preview banner and versioned asset URLs.
- **Thirteen new documentation guides (`docs/`).** Added five Lusor Local guides (Local CLI, Kits and App Skills, Built on Pi, Video Scraping, and Safety and Human Approvals) and eight AI client connection guides (OpenClaw, Gemini CLI, Copilot CLI, Cline, Windsurf, Kiro, LangChain, and Vercel AI SDK).

## 0.6.0 (2026-12-18)

- **Loop-aware local video watching (`--formats video`).** `apps/agent-service` and `packages/local` stop early when a loop is detected (playbar resets or repeated audio) during local short-video scrapes and crawls, and otherwise honor `--max-seconds`.
- **Official agent plugins (`plugins/lusor/`, MIT).** Added the MIT-licensed Lusor plugin (v1.3.0) with Claude Code (`.claude-plugin/`), Cursor (`.cursor-plugin/`), Factory (`.factory-plugin/`), and Hermes Marketplace manifests, updated skills and commands, and the Hermes Marketplace banner.
- **README demos and comparison (`README.md`).** Replaced the top hero video with Demo Video v4, added real-phone TikTok and Airbnb demo clips with sanitized `sample-steps.json` traces under `kits/`, and added the framework comparison table.
- **Android screenshot fallback and session budget fixes (`apps/agent-service`).** `InteractEngine.takeScreenshot` falls back to `take_screenshot` on Android stream misses, and sessions enforce pre-send request caps alongside credit-cap compaction fixes.
- **Pi package update and docs changelog.** Published `@lusor/pi-phone-use@0.3.1` on npm alongside `@lusor/sdk@2.1.0` and `lusor-ai@0.1.0`, and updated `docs/changelog.mdx` through December 17.

## 0.5.1 (2026-12-17)

- **Five runnable Kits (`kits/`, MIT).** Added `mobile-qa-checkout`, `amazon-price-compare`, `airbnb-stay-finder`, `tiktok-video-research`, and `authenticated-purchase` with `SKILL.md` guides, runnable `run.ts` scripts built on `@lusor/sdk` 2.1.0, JSON schemas, and sample outputs. Install them alongside app skills with `npx skills add lusor-ai/lusor`.
- **Modernized examples (`examples/`, MIT).** Updated `run-agent`, `structured-output`, and `direct-control` onto `@lusor/sdk` 2.1.0 (`lusor.agent()` and `lusor.interact()` with `page.*` and generational snapshot refs).
- **Updated README (`README.md`).** Added the Built on Pi architecture section, zero-signup `npx lusor-ai` quickstart with real outputs, the Kits index, Lusor Cloud capabilities, and the v3 demo video.
- **Public npm releases.** Published `@lusor/sdk@2.1.0` and `@lusor/pi-phone-use@0.3.0` on npm alongside `lusor-ai@0.1.0`.
- **Docs and CI updates.** Replaced static SVG architecture graphs in `docs/` with native Mermaid diagrams and isolated the screen-reader provider fixture in `apps/agent-service` tests.

## 0.5.0 — 2026-12-17

Open-source release of Lusor's local mobile agent runtime, CLI, Android and iPhone drivers, and terminal integrations. The CLI publishes on npm as [`lusor-ai@0.1.0`](https://www.npmjs.com/package/lusor-ai) while this repository release is `v0.5.0`.

- [`packages/cli`](packages/cli) (`lusor-ai@0.1.0`, AGPL-3.0-only): run `npx lusor-ai` (`devices`, `run`, `scrape`, `crawl`, `interact`, `browser`, `rex`) on your own Android phone over USB `adb`, Wi-Fi `adb connect`, or an emulator, on your own iPhone over USB `iproxy`, an isolated tunnel (`--wda-url`), or an iOS Simulator, or on Lusor Cloud with `--cloud`. Installing globally with `npm install -g lusor-ai` provides both `lusor` and `lusor-ai`.
- [`packages/local`](packages/local) and [`apps/agent-service`](apps/agent-service) (AGPL-3.0-only): local Android and iPhone drivers, multi-page crawl walker, generational snapshot-ref `interact` engine (`--direct`, `--code`, `--prompt`), opt-in `--record` local recording (`recording.mp4` and `steps.json`), and local BYOK video and audio scraping (`scrape`, `crawl`, and `interact` with `--formats video`).
- [`apps/ios-wda`](apps/ios-wda) (BSD-3-Clause) and [`apps/shared-adb-lib`](apps/shared-adb-lib) (MIT): standalone iPhone WebDriverAgent runner with ReplayKit Broadcast H.264 video and app-audio streaming (`LusorBroadcastPipeline`) and the Rust command denylist library.
- [`packages/sdk-python`](packages/sdk-python) (MIT), [`packages/format`](packages/format) (MIT), and [`packages/pi`](packages/pi) (MIT): Python SDK for the Lusor API, UI tree formatter (`@lusor/format`), and standalone Pi extension (`@lusor/pi-phone-use`).
- [`integrations/herdr`](integrations/herdr) and [`integrations/rex`](integrations/rex) (MIT): live phone panes and quick-launch commands for Herdr and Superlogical Rex.
- [`docs`](docs) (MIT): Mintlify documentation source for [docs.lusor.ai](https://docs.lusor.ai).

## 0.4.1 — 2026-12-06

- Crawl is live for every workspace: start at an `app://` address to read that page and the pages its rows and tabs open, filter with `includePaths` and `excludePaths`, and resume stopped crawls with `continueFrom` and `resume`.
- Structured error codes (`<code>: <detail>`) on failed `scrape`, `crawl`, `agent`, and `interact` tasks, documented under `x-lusor-error-codes` in `https://api.lusor.ai/openapi.yaml`.
- Every MCP tool now uses the `lusor_` prefix, and the server adds `lusor_scrape`, `lusor_map`, `lusor_crawl`, and `lusor_interact`.

## 0.4.0 — 2026-12-05

- [`@lusor/sdk`](packages/sdk) 2.0.0: read data from phone apps with `agent`, `scrape`, `map`, `crawl` and `interact`, the calls Firecrawl uses for the web, drive each phone through one handle, `lusor.device(id)`, and follow each run through another, `lusor.session(id)`. Calls on one phone or one run moved onto those handles, some errors now arrive as other error classes, and two error classes are deprecated. Read the [SDK changelog](packages/sdk/CHANGELOG.md) before you upgrade.
- A [web browser skill](skills/web-browser) opens a site on another domain in a new tab, and leaves a tab that shows Lusor alone.
- The [Amazon shopping](skills/amazon-shopping) and [Instagram](skills/instagram) skills open their app with `open_app`.

## 0.3.0 — 2026-11-15

- [`@lusor/sdk`](packages/sdk) 1.3.0: read your plan and remaining credits, see where each run came from and list runs started from other AI apps, read a phone's activity, and preview a deploy with your own proxy. See the [SDK changelog](packages/sdk/CHANGELOG.md).
- The [Amazon shopping skill](skills/amazon-shopping) uses "Buy Now" when you ask to buy now, and otherwise adds to cart.

## 0.2.0 — 2026-11-13

- [`@lusor/sdk`](packages/sdk) 1.2.0: routines can be given a name. See the [SDK changelog](packages/sdk/CHANGELOG.md).

## 0.1.0 — 2026-11-12

The first open-source release.

- [`@lusor/sdk`](packages/sdk) 1.1.0, the TypeScript client for the Lusor API.
- Three app skills in [`skills`](skills): Instagram, Amazon shopping and Google account sign-in.
- Runnable TypeScript [`examples`](examples): run an agent, get structured output, and drive a phone directly.
- The six skills from the 9 November 2026 AndroidWorld run, in [`benchmarks/androidworld/skills`](benchmarks/androidworld/skills).
