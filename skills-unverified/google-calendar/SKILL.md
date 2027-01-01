---
name: google-calendar
description: Navigate months, search entries, preview a blank event or check next-week meeting availability in Google Calendar for Android.
keywords: [calendar, availability, meeting, scheduling, search, month, preview]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

## Month navigation, search and blank previews on Android 13

Tested in English on a Samsung SM-A127F with Calendar 2026.48.0-1037621101-release. Request a JSON tree with the `read` command and check `app` is `com.google.android.calendar` before acting. Stop if the foreground changes. A successful tap alone does not verify navigation. Use fresh refs with their matching sequence numbers. The same ref identified Search and Jump to Today on different reads.

### Run consecutive tasks efficiently

Read once at the start. Use the verified end grid of one task as the starting grid of the next only during uninterrupted execution. Read again after any pause, app change, overlay or unexpected state. Verify each control is unique and visible. Tap toolbar and editor buttons by accessibility description. For dates and drawer choices, pass the current reference and sequence number to `tap`. A focused Back button is valid. Reject occluded controls. Never cache a ref across actions. Use one read after each action to check the outcome and resolve the next control. For a batch, preview last because Cancel can leave Day view open.

### Check next month and return

Start with the current month grid. Look for dated cells with item counts. The drawer can leave toolbar controls visible underneath it, so check for a checked view option first. If needed, choose `Month view` from `Show Calendar List and Settings drawer`. Use `swipe left` once. Verify the next month in the toolbar, checking the year at rollover. Adjacent-month dates also appear in the grid. Tap `Jump to Today` and verify the current month header and grid again.

### Check for a search match

Tap `Search`. Require a focused input ending in `:id/search_text` before typing. With the field empty, use the submit option of `type` to enter and submit the query in one call. If submission is uncertain, read again. Only press Enter separately if the exact query remains focused and unsubmitted. Verify the input and wait for results or an explicit `No entries found for` message matching the query. A blank pane is inconclusive. Report only what this search returned. Tap `Back` and verify the grid. `Clear search` only targets the query. A query may remain in search history.

### Preview an empty date without creating an event

For a requested preview, resolve one unoccluded cell by weekday, date and month with zero items. Tap its fresh ref once. Verify the full date, `New event`, empty `Add title`, `Cancel` and `Save`. Stop on an existing draft or an unexpected date. Tap `Cancel` only for your own untouched preview. Confirm the editor has closed. On this build the dated header then offered `Open Schedule View` and the drawer showed `Day view` checked. Let the drawer settle before reading it (450 ms worked here). On a stale drawer ref, reread and resolve once. Restore `Month view` via the drawer and check the original cell count. Never tap the same screen position again to close the sheet.

## Meeting availability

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

## vivo 1935 real-phone notes (phone-cli, Android 10)
- Device: vivo 1935 (`1080x2340`, Android 10) over USB via `phone-cli v0.7.7` (direct ADB mode).
- Direct ADB one-shot workaround: Sequential one-shot direct ADB calls failed intermittently with out-of-order `AUTH` (`0x48545541`) / `WRTE` (`0x45545257`) frames and public-key rejection errors (tracked in `https://github.com/lusor-ai/phone-cli/issues/109`). Starting the persistent warm daemon (`phone daemon start`) and passing the daemon and direct ADB flags resolved `open`, `snapshot`, `tap`, and `screenshot` (`166844` bytes PNG) on the same USB session.
- Lock screen detection: If the screen locks mid-session, `snapshot` reports `app=com.android.systemui` (with `com.vivo.magazine` / `Emergency calls only`). Unlock the device before issuing app actions.
- Promo banner & ref shifts: Launch displayed a top promo banner (`Not now` / `Add a birthday`). Dismissing `Not now` shifted all subsequent Month view day-cell refs down by 14 (e.g., `Friday 01 January` `e51` -> `e37`; `Creation menu` `e93` -> `e79`), and switching to Schedule view shifted `Creation menu` again (`e79` -> `e37`). Always re-run an interactive snapshot after banner dismissal or view changes.
- Navigation drawer occlusion: While the navigation drawer is open, background Month view cells remain in the accessibility tree marked `[occluded by eN]`. Ignore occluded refs and target drawer controls (`Schedule view`, `Day view`, `3-days view`, `Week view`, `Month view`) explicitly.
- Schedule view interactive snapshot omission: An interactive snapshot in Schedule view returned only the toolbar icons and `Creation menu`, omitting event rows. Use `read` (or a non-interactive snapshot) when verifying events or time slots in Schedule view.
- Privacy: The top-bar account button (`Account and settings`) and drawer calendar toggles expose the signed-in email address; redact emails and personal event details before committing logs or screenshots.

## Day, cross-month Week and recurring drafts on Android 15

Observed on an English ARM64 emulator with Calendar 2024.13.0-620698557-release. Use a fresh interactive snapshot after each action. Match unique, unoccluded labels in the foreground Calendar screen and pass the current ref and sequence to each tap. Stop at sign-in. Omit account rows and unrelated events from evidence.

### Select a date from Day

A single dated header offering Open Schedule View indicates Day. Tap the toolbar month, then the target month chip if visible. Check the year on the resulting grid before selecting the exact weekday and date. The month chip alone can select the first of the month. Verify the selected cell and the dated header agree. Allow the grid to settle before reading (try 1.6 seconds). When both month labels match, distinguish the toolbar view from the checked month button. For a Day check, collapse the grid with the month label and verify the header again. Jump to Today returns to the device date.

### Check a week spanning two months

From the selected Day with the grid closed, open Show Calendar List and Settings drawer. A read at 700 ms produced a stale Week ref here. Allow about 1.6 seconds, then resolve Week inside the drawer. On stale_ref stop the action chain, read again and resolve once. Verify both boundary dates in the same seven Open Day View headers, even if the toolbar names only one month. Tap the target dated header to return directly to Day. Verify Open Schedule View before jumping to Today.

### Preview and discard a weekly event

Only for a requested disposable draft, use Create new event or other calendar entries directly from the selected grid, then Event. Verify the start date and a blank title. A first-use Got it overlay may cover time fields. Dismiss it only after identifying the tip. Enter the requested title and reread immediately before editing times.

Open Start time, check AM or PM and select the hour by its clock description. The dial changes to minutes. Check or select the minutes before OK. Recheck End time separately because changing the start preserved a one-hour duration here. For a 10:00 to 10:30 AM preview choose 10 on the end dial, then 30 minutes and OK. Choose Does not repeat → Every week. Verify the weekday from the dated draft summary together with both times, title and Every week. The recurrence label alone omits the weekday.

Never save, invite or alter an existing event during a preview. For this disposable draft only, choose Cancel, then Discard if prompted. Verify the editor closed, the intended date remains selected and no new matching entry is visible. Stop on an ambiguous prompt or unexpected draft.
