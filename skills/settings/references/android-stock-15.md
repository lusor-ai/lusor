# Stock Android 15 and Pixel Settings navigation and verification

Observed on Android 15 (API 35, Settings version 15) on a Pixel 7 emulator (`1080x2400`) in English. Other device makers, Android versions and locales may differ.

## Resetting to the Settings home screen
- Opening `com.android.settings` resumes whatever subpage was left open (for example App info or Display & touch) instead of resetting to the root list.
- Before scrolling for a top-level category, check the snapshot for `Search settings`. If it is missing, press Back until `Search settings` appears.
- Leaving App info after filtering All apps can require up to five Back presses (App info, filtered All apps, soft keyboard, collapsed search bar, Apps, then Settings home). Check the screen after Back presses instead of assuming a fixed count.

## Reading values and avoiding interactive-only blind spots
- Interactive-only snapshots list row titles such as `Brightness level`, `Screen timeout`, `Dark theme` and `Navigation mode`, but omit their current values and subtitles.
- Use a full snapshot or screen read whenever you need to report a value, verify a toggle change or inspect a subpage.
- Ignore the top-right `Profile picture, double tap to open Google Account` button unless the task explicitly asks about the Google account.

## Top-level row labels on stock Android 15
- `Display` is labeled `Display & touch` on stock Android 15.
- Additional root rows appear between `Display & touch` and `System`, including `Wallpaper & style`, `Location`, `Safety & emergency`, `Passwords, passkeys & accounts`, `Digital Wellbeing & parental controls` and `Google`.
- The device info row is labeled `About phone` on physical phones, `About emulated device` on Android emulators and `About tablet` on tablets. Read the visible bottom rows instead of assuming `About phone`.
- When a root row's title scrolls partially under the pinned `Search settings` bar, the row can expose its subtitle as the accessibility label (for example `App security, device lock, permissions` for `Security & privacy`). Scroll up slightly or match by ref.

## Settings search (`com.google.android.settings.intelligence`)
- Tapping `Search settings` switches the foreground package from `com.android.settings` to `com.google.android.settings.intelligence`.
- Live result updates while typing can drop trailing characters during rapid text injection, even when typing reports success (for example `screen timeout` truncated to `scr`), and submitting with Enter can move focus onto the first result instead of opening it.
- After typing into the search input, always take a snapshot and verify the input field holds the expected query before trusting the result list. If characters were dropped, tap `Clear text` and re-enter a shorter unique prefix or navigate directly through the category list instead.
- Opening a search result such as `Screen timeout` lands on its parent page (`Display & touch`), not directly on the picker.
- Pressing Back from a search-opened page returns to `com.google.android.settings.intelligence` with the previous query still filled. Press Back a second time to return to the Settings home screen.

## Apps and App info
- Under `Apps`, the full list button includes the dynamic app count (for example `See all 25 apps`). Match it by snapshot ref or substring (`See all`) rather than exact `See all apps`.
- On `All apps`, the toolbar search button is exposed by content description `Search` (not text, and not `Search apps`), paired with unnamed child `button` nodes beside `Navigate up`, `Search` and `More options`. Tap it by content description or snapshot ref, confirm the `input` node is `[focused]` before typing, and then tap the matching app row by snapshot ref because the search input holds the same exact text as the app name.
- Android 15 App info exposes `Open`, `Archive`, `Disable` and `Force stop`, plus `Notifications`, `Permissions`, `Storage & cache`, `Mobile data usage`, `Screen time` and `App battery usage`.
- For read-only audits, read summary lines on `App info` and inside `Storage & cache` (`App size`, `User data`, `Cache`, `Total`) without tapping `Archive`, `Disable`, `Force stop`, `Clear storage` or `Clear cache`. Stop and ask the user before performing any of those destructive actions.

## Split rows, unlabeled switches and radio pickers
- On `Display & touch`, `Dark theme` is a split row: tapping the `view "Dark theme"` opens the Dark theme subpage (which shows `Schedule`), while the separate `switch "Dark theme"` toggles the theme immediately. Use the snapshot ref for the exact control you intend to act on.
- Inside the `Dark theme` subpage, the main switch exposes only resource ID `android:id/switch_widget` with `Use Dark theme` as a sibling text node. Confirm the switch state from that widget rather than the description text.
- Inside `Screen timeout`, every option row contains an unlabeled `radio` (`android:id/checkbox`) followed by its duration label (`15 seconds` through `30 minutes`). Match the checked state to the label in the same row container. When the timeout is `Not set` (common on emulators), no radio button is checked.

## Network and Internet async loading
- Opening `Network & internet` and then `Internet` briefly renders only `Fix connectivity` in the toolbar and `Loading...` while Android scans networks. Wait and refresh the snapshot until `Loading...` clears and the `Wi-Fi` switch (`com.android.settings:id/switchWidget`) appears.
- Never tap `Fix connectivity` unless the user explicitly asks to reset network connectivity.
- Once loaded, both the mobile carrier row and the connected Wi-Fi row expose identical `Settings` gear buttons (`image "Settings"`). Never tap by bare `Settings` text; tap by snapshot ref paired with the target row.
- Connected Wi-Fi status (network name, connection state and signal strength) is exposed in the row's accessibility description.

## About device and privacy redaction
- `Android version` sits below the initial fold on `About phone` / `About emulated device`; scroll down once before tapping it. `Android security update`, `Google Play system update`, `Kernel version` and `Build number` live inside the `Android version` subpage.
- Never tap `Build number` repeatedly unless the user asks to enable Developer options.
- Opening `About` exposes sensitive device identifiers in the accessibility tree (`Phone number`, `IMEI`, `IP address`, `Wi-Fi MAC address`, `Device Wi-Fi MAC address` and `Bluetooth address`). Note also that `Wi-Fi` labels can contain a non-breaking hyphen (U+2011). Redact all personal and device identifiers from logs, screenshots and replies unless the user explicitly asks for them.

## Safety and permission gates
- Stop and ask the user before toggling `Airplane mode`, `Wi-Fi`, `Dark theme`, `Data Saver`, `Private DNS`, app permissions or notification switches, or before tapping `Fix connectivity`, `Archive`, `Disable`, `Force stop`, `Clear storage`, `Clear cache`, `Forget` or any Reset option.
