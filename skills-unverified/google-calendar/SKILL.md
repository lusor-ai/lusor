---
name: google-calendar
description: Use Google Calendar on Android to verify availability, distinguish same-title events, inspect multi-day events, or check calendar visibility.
keywords: [calendar, availability, meeting, scheduling, search, visibility, all-day]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

Open Google Calendar, then open `Show Calendar List and Settings drawer` to choose `Schedule view`, `Day view`, `Week view`, or `Month view`. Month cells report dates and item counts, not busy intervals. On one tested occupied date, tapping its month cell showed a dated header and event descriptions with titles and time ranges. Normalize spacing when reading times and discard account suffixes. Do not disclose private event details. Do not assume this view establishes complete coverage.

Tapping an empty date can open an editor with `Add title`, `Cancel`, and `Save`. Cancel only a blank editor you just opened by mistake, then verify the prior date count. Do not cancel or alter an existing draft. Stop at sign-in and do not enter credentials or bypass account controls.

For a requested meeting, use the device's local time zone. Establish complete availability across all relevant calendars and expanded recurring occurrences for each day examined, including busy intervals within 30 minutes of its boundaries. A sync-off banner or local-only view cannot establish remote availability. A disappearing banner does not establish that sync was restored. If coverage is incomplete or uncertain, stop and explain what is missing. A strictly local fixture exercise is permitted only with explicit authorization and must be labeled local-only. Treat explicitly free events as free. Include busy intervals crossing day boundaries and merge overlaps.

Scan Monday through Friday chronologically. Reuse a current snapshot where safe. The earliest fully covered day with a qualifying slot suffices once all earlier days are excluded. Find the earliest 60-minute interval within 09:00 to 17:00, excluding 12:00 to 13:00 and the 30 minutes before and after each busy interval. Report that no slot exists only after all five days have complete coverage. Show the proposed title, calendar, local date and time and obtain explicit approval before creating anything. Do not invite people or alter sync settings without separate authorization.

After approval, reread the same covered scope and its boundary intervals and check for an existing matching event. If availability changed, a duplicate exists, coverage is incomplete, or the result is ambiguous, stop and ask for a new decision. Use Android ACTION_INSERT to prefill the approved draft. Inspect its title, date, time, time zone and calendar before saving. Confirm `Does not repeat` and no guests. Stop if any field differs from the approved details. Save at most once. After a save, reread and verify the title, date, time and calendar, and confirm the matching event appears exactly once. If the save outcome is uncertain, inspect before any further action. Never blindly save again.

Inspect each fresh screen before acting. Match one intended control uniquely and use its current ref and seq. Obtain a new snapshot after each action. Stop on unexpected dialogs, unknown screens, ambiguous controls, or errors. On stale_ref during safe navigation, read again and resolve the control once. Never retry Save.

## Find the correct saved event

Open Search from the main toolbar. Wait for the search field to appear, enter the title and submit. If the focused field ref becomes stale while the keyboard opens, reread and target the unique search field by its resource ID, `search_text`. When several results share a title, find the intended date header and open the event row in that group using its current ref. The search field can contain the same text as the result rows. Wait for the detail screen before verifying the title, date and distinguishing detail. Keep calendar account identifiers out of reports and evidence.

## Check a calendar's visibility

Get permission before changing calendar visibility. From a date with a known event, identify the event's calendar and keep that identity only in the current run. Open the Calendar List and Settings drawer. Match the calendar button under the corresponding account to the event's calendar. The row can be labeled with its account rather than Events, and its description can say checked or unchecked without a separate checkbox field. Exclude the Tasks row and stop if the calendar is ambiguous.

Read the original state. If testing a temporary hide, turn the calendar off once and reread the drawer to verify unchecked. Close the drawer and confirm the target event disappears on the same date. Reopen the drawer, resolve the matching row again and restore its original state. Confirm checked and verify the event reappears on the same date. If a ref becomes stale, reread the matching row and retry once only if it still shows the pre-action state. If the state is unclear, stop and report it.

## Verify a saved all-day span

In Day view, read the full date header and open the all-day row. Its description can include the occurrence number and number of days. In event details, verify the title and displayed date range. Return to Day view and check the header again. Swipe horizontally across the middle of the day grid, away from the all-day row. Let the view settle and confirm the new date on each swipe. Stop if the date moves unexpectedly. Open the row on the last expected day and confirm that it shows the same event and range.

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
