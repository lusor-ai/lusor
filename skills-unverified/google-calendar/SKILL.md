---
name: google-calendar
description: Find a 60-minute meeting slot next workweek in Google Calendar for Android, check a date, or preview weekly recurrence and custom notifications in a new event draft.
keywords: [calendar, availability, meeting, scheduling, recurrence, notifications]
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

## Date selection and event previews on Android

Tested on Vivo V2132, Android 14, Calendar 2026.48.0-1037621101-release with phone-cli 0.7.7. These steps start on a dated screen with a month heading and Creation menu. Stop on an existing editor or an unexpected account prompt.

### Check a date

1. Read the current date with `snapshot -i`. Tap the current month heading by its fresh ref. In the month strip, match the full month by accessibility description. Check the year before crossing a year boundary.
2. After choosing the month, wait for the transition to settle. Look for the checked month and the full weekday, day, month and year in the grid. A cell can include a changing item count. Use its current ref, never a partial text match or a stored number. If the grid is missing, read again before acting.
3. Check the selected date against the dated header. A successful tap can still land on the wrong day. Close the strip via the month heading and recheck the date before creating a draft.

### Preview a weekly event

1. Target Creation menu by accessibility description. Select Event from the expanded menu. Verify New event, the requested date and the selected calendar. Ignore background controls behind the sheet.
2. In a fresh draft, tap Does not repeat, then Every week. Read the event sheet again and verify Every week on the intended start date. Stop before Save.

### Preview a custom notification

1. Start a separate new Event as above. If the title keyboard is open, press Back once to hide it and verify the editor remains visible. An upward swipe over the keyboard can type into the title. Stop if unexpected input appears.
2. Swipe up inside the sheet with the keyboard hidden. Choose Add notification, then Custom. Preserve existing alerts. A previously previewed offset can reappear as a preset even after discard, moving Custom down the list. Check the number, unit and delivery method. For a ten-hour alert, select Hours with 10 in the field and verify Hours before and As notification are checked.
3. Done applies the choice inside the draft. Use a full `snapshot` to verify the exact offset alongside any defaults. Interactive output can omit static alert text.

### Finish safely

Ask before saving, inviting guests or changing existing events. For an explicitly disposable preview created in this run, tap Cancel, wait for Keep editing and Discard, then select Discard by text and verify the original date screen. If another app or System UI takes focus, pause until Calendar returns and verify the draft. If the tree is empty or a ref goes stale, read again. Never discard another draft. Keep account labels, event titles, attendees and device identifiers out of logs.
