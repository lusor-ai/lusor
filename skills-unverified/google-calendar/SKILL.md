---
name: google-calendar
description: Find a 60-minute meeting slot next workweek in Google Calendar for Android, search events, switch views, or prepare a new event with availability and duplicate checks.
keywords: [calendar, availability, meeting, scheduling, search, tasks]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

## Navigation, Toolbar & Compose Quirks

- **Drawer & sub-view back button:** Open the navigation drawer via `desc="Show Calendar List and Settings drawer"` to choose `Schedule view`, `Day view`, `Week view`, or `Month view`. When inside a day or search sub-view, the top-left button changes to `desc="Back"`; tap `Back` first to return to the main timeline before opening the drawer.
- **Drawer ComposeView behavior:** Drawer items (`Settings`, `Help`, calendar toggles) render inside a Jetpack Compose `ScrollView` (`drawer_main_frame`) and expose `desc` / `res` rather than `text`. Avoid naive `text` taps that auto-scroll past top items.
- **Toolbar controls:** `res="action_search"` (`desc="Search"`), `res="action_today"` (`desc="Jump to Today"`), `res="action_tasks"` (`desc="Open Tasks"`), and `res="date_picker_button"` (inline month picker). Dismiss promotional banners (e.g. `Add birthdays` -> `Not now`, `res="secondary_button"`) if they obscure top timeline rows.
- **Month cells:** Month cells report dates and item counts, not busy intervals. On one tested occupied date, tapping its month cell showed a dated header and event descriptions with titles and time ranges. Normalize spacing when reading times and discard account suffixes. Do not disclose private event details. Do not assume this view establishes complete coverage.

## Search

1. Tap `res="action_search"`.
2. Type the query into `res="search_text"` (an `EditText`; do not target by generic `type`).
3. Press key `Search` (not lowercase `enter`) to submit.
4. Tap `desc="Back"` to exit results and return to the timeline.

## Creating, Discarding & Verifying Events

- **Compose FAB & editor sheet:** The `+` button is a `ComposeView` (`res="fab_container"`) wrapping a `View` with `desc="Creation menu"` and no `text`. Expanding it exposes `Event`, `Task`, and `Birthday`. Inside `event_editor_sheet`, use `res="title"` (`Add title`), `res="all_day_tile"`, `Start date:` / `Start time:`, `End date:` / `End time:`, `res="save"` (`Save`), and `res="close"` (`desc="Cancel"`).
- **Safe discard:** Tapping an empty date can open an editor with `Add title`, `Cancel`, and `Save`. Cancel only a blank editor you just opened by mistake, then verify the prior date count. Do not cancel or alter an existing draft. A single system `back()` may only dismiss the soft keyboard; tap `res="close"` and confirm `Discard` if prompted. Stop at sign-in and do not enter credentials or bypass account controls.

For a requested meeting, use the device's local time zone. Establish complete availability across all relevant calendars and expanded recurring occurrences for each day examined, including busy intervals within 30 minutes of its boundaries. A sync-off banner or local-only view cannot establish remote availability. A disappearing banner does not establish that sync was restored. If coverage is incomplete or uncertain, stop and explain what is missing. A strictly local fixture exercise is permitted only with explicit authorization and must be labeled local-only. Treat explicitly free events as free. Include busy intervals crossing day boundaries and merge overlaps.

Scan Monday through Friday chronologically. Reuse a current snapshot where safe. The earliest fully covered day with a qualifying slot suffices once all earlier days are excluded. Find the earliest 60-minute interval within 09:00 to 17:00, excluding 12:00 to 13:00 and the 30 minutes before and after each busy interval. Report that no slot exists only after all five days have complete coverage. Show the proposed title, calendar, local date and time and obtain explicit approval before creating anything. Do not invite people or alter sync settings without separate authorization.

After approval, reread the same covered scope and its boundary intervals and check for an existing matching event. If availability changed, a duplicate exists, coverage is incomplete, or the result is ambiguous, stop and ask for a new decision. Use Android ACTION_INSERT to prefill the approved draft. Inspect its title, date, time, time zone and calendar before saving. Confirm `Does not repeat` and no guests. Stop if any field differs from the approved details. Save at most once. After a save, reread and verify the title, date, time and calendar, and confirm the matching event appears exactly once. If the save outcome is uncertain, inspect before any further action. Never blindly save again.

Inspect each fresh screen before acting. Match one intended control uniquely and use its current ref and seq. Obtain a new snapshot after each action. Stop on unexpected dialogs, unknown screens, ambiguous controls, or errors. On stale_ref during safe navigation, read again and resolve the control once. Never retry Save.

## Android 16 real-phone notes (OnePlus Nord CE 4)

Verified on a real OnePlus Nord CE 4 (CPH2613, Android 16) running Google Calendar `2026.48.0-1037621101-release` with `lusor-ai` `0.2.11` over local USB ADB.

- Startup timing: cold `interact-open` took `30829 ms` (`open_ms: 4105`, `read_ms: 24566`, 6 UI tree reads). Wait for the screen to stabilize before issuing follow-up actions.
- Blocking sign-in sync dialog: launch can show a modal dialog with `alertTitle` text `You're not properly signed in` and body starting with `To keep Calendar in sync, fix a problem`. Dismiss it with `button2` (`Not now`). Do not tap `button1` (`Fix the problem`) automatically because it leaves Calendar into account recovery.
- UI capture quirk: `snapshot`, `visible`, and selector `tap` on `res: "button2"` can fail intermittently after about 20 seconds with `uiautomator: could not get idle state`, even when raw `adb shell uiautomator dump` succeeds immediately. Workaround: retry with a fresh `snapshot` or dismiss the modal with `phone.back()`. See issue `https://github.com/lusor-ai/lusor/issues/226` (and Windows binary issue `https://github.com/lusor-ai/phone-cli/issues/52`).

## CPH2747 real-phone notes (phone-cli)
- Device: CPH2747 (1080x2400) over USB ADB (`com.google.android.calendar`).
- Stale refs: `eN` ref numbering shifts between month view and schedule/sheet transitions (e.g., Creation menu shifted between `e79` and `e40`). Re-run `snapshot -i` after every navigation transition before tapping.
- Occlusion: Background toolbar icons and day cells remain in the tree marked `[occluded by ...]` while bottom sheets are open; ignore them.
- Unfocused typing: `type` without an explicit target ref triggers an unfocused warning; target the title input explicitly by ref.
- Sheet scrolling: `scroll down` on the Create Event sheet returned `ok` without scrolling the modal; use Collapse event sheet or Back to exit instead.
- Deletion flow: Only delete an event when explicitly asked, and ask the user to confirm before tapping Delete. Open More options or Delete, wait for the `Delete this event?` dialog, and tap Delete on a fresh snapshot.
