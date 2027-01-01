# Stock Android Settings: search, apps, display and connections

Observed on an Android 13 Google APIs emulator (sdk_gphone64_arm64) with Settings 13 and phone-cli 0.7.7 over local adb. Other versions, makers and locales may differ. Read a fresh screen and check switch, radio and check states before reporting any value.

## Search settings

- Tap `Search settings` on the home list. The search overlay runs in another package, `com.google.android.settings.intelligence`, and opens a focused input (`open_search_view_edit_text`). Do not treat that package change as leaving Settings.
- Type the query only while that input is focused. Typing with no focused field once opened the system brightness dialog on this emulator.
- Each result pairs a title with a breadcrumb summary, for example `Dark theme` and `Display > Dark theme`.
- Text selectors in `tap` match case-insensitively. When the query text equals a result title, the selector matches both the input and the title and fails with `ambiguous_match`. Re-read and tap the title by its snapshot ref, or pass index 1 to the text selector; index 0 selected the focused input on this build. A switch inside a result, such as the Dark theme switch, can be tapped live by resource id `android:id/switch_widget`.
- After typing, the first back press hides the keyboard and a second returns to Settings home. Opening a result pushes a SubSettings page: one back returns to the search overlay with the query still there, and another returns home.

## Apps, notifications and permissions

- On the Apps page the full list row reads `See all <count> apps`; on this build it was `See all 23 apps`. The static text `See all apps` is not found. Read the current count from the screen or tap the row ref instead of reusing an old label.
- Recently opened rows and summaries such as `Screen time` change between calls, so a guarded ref can go stale. Prefer the live text selector for unique rows and re-read after each screen.
- The All apps list is alphabetical and shows the storage size under each app name. Off-screen rows are not in the tree, so scroll until the app row is visible.
- App info shows `Open`, `Disable` and `Force stop` buttons, then rows for `Notifications`, `Permissions`, `Storage & cache`, `Mobile data & Wi-Fi`, `Screen time` and `App battery usage`. Do not tap `Force stop`, `Disable`, `Clear storage` or `Clear cache` unless the task asks for exactly that. `Storage & cache` shows the app version under the app name plus App size, User data, Cache and Total.
- The Notifications page title is the app name. Its master row is `All <App> notifications` and its switch uses `android:id/switch_widget`; the category switches below use `com.android.settings:id/switchWidget`. In a JSON snapshot the master switch has an empty `text`, and its label sits in the neighboring text node. Turning the master switch on reveals category rows such as `Other` and `Subscriptions`; turning it off restores `You haven't allowed notifications from this app`.
- The Permissions row opens `com.google.android.permissioncontroller` (`App permissions`) with `Allowed` and `Not allowed` groups. Tapping a permission opens a radio page such as `Camera permission` with `Allow only while using the app`, `Ask every time` and `Don’t allow`. The deny label uses a curly apostrophe (U+2019); the straight-apostrophe text `Don't allow` is not found. Radio nodes often have empty text in a JSON snapshot; read the `checked` field from JSON or the `[checked]` marker from `read`.
- On this build tapping `Ask every time` or `Don’t allow` applied the change immediately with no dialog. Re-read the radio page before reporting the new state.

## Display, timeout and font size

- The Display page has a `Dark theme` switch with resource id `com.android.settings:id/switchWidget` and description `Dark theme`. This differs from the `android:id/switch_widget` switch used by search results and network pages.
- To change dark theme from the Display page tap resource id `com.android.settings:id/switchWidget`; from a search result use `android:id/switch_widget`. Verify the `[checked]` marker or the JSON `checked` boolean after each tap. On this build the mode switched immediately and the search overlay stayed open, but the overlay re-renders: an immediate read can return a partial tree without the switch, and a quick second tap can be `not_found`. Re-read until the result row and switch return before toggling again or reporting state.
- `Display size and text` holds two sliders with `android:id/seekbar` and descriptions `Font size` and `Display size`. Sliders expose no value, range or checked state in any snapshot format. Each slider has description-only buttons `Make smaller` and `Make larger`. Tapping the description `Make larger` with index 0 changed Font size and index 1 changed Display size; the tree does not change, so verify with the preview, a screenshot or a state probe. Restore the original size when the task only asks for a check.
- The `Screen timeout` page on the emulator listed `15 seconds` to `10 minutes` radio rows with every radio reported unchecked and the Display summary `After null of inactivity`. Report the summary as the screen shows it and do not claim a selected timeout from checkmarks; a checked radio may be present on other builds.

## Network, battery and device pages

- Network & internet > Internet has one `android:id/switch_widget` for Wi-Fi plus a row for the connected network and a `Saved networks` row. While Wi-Fi is off the connected network row disappears and the mobile network is shown instead. Toggling the switch off and on reconnected the emulator network within about 6 seconds; re-read until the network row shows `Connected` before reporting success.
- Battery Saver is a row on Battery, not an inline switch. It opens a Battery Saver page with `Use Battery Saver` and `Turn off when charged` switches that share `android:id/switch_widget`. While the device reports charging above 90 percent with `Turn off when charged` on, `Use Battery Saver` is `[disabled]`. Do not try to toggle it; report the state as shown.
- Date & time has several switches that all use `android:id/switch_widget`. Do not rely on that resource id alone on pages with more than one switch; use refs or descriptions or the row label.
- Some pages are renamed on emulators, for example `About emulated device` instead of `About phone`, so the text selector for `About phone` can be `not_found`. Read the visible row name before tapping. Tapping `Android version` opens a page with `Android version`, `Android security update`, `Google Play system update`, `Kernel version` and `Build number`. Redact phone number, IMEI, IP and MAC addresses from notes and proofs.

## Reliable reads and retries

- `phone read` prints `[checked]`, `[disabled]` and `[selected]` markers. The JSON snapshot format gives per-element `checked`, `desc`, `res` and `text`; switch labels often sit in `desc` or a neighboring text node.
- A visible row returned `not_found` once right after a snapshot on this emulator; retrying the same live text selector after a fresh `read` succeeded. Retry once before reporting a missing control.
- A stale ref error for a screen that changed includes a fresh compact tree. `not_found` and `ambiguous_match` print only the error, so run `read` or a snapshot before choosing the next selector.
