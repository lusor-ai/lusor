---
name: google-calendar
description: Navigate months, search entries, preview a blank event or check next-week meeting availability in Google Calendar for Android.
keywords: [calendar, availability, meeting, scheduling, search, month, preview]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

## Read-only date and view checks on Android

Tested on realme RMX1971, Android 11, Calendar 2026.48.1-1045062891-release in English with phone-cli 0.7.8. Confirm the foreground package and local date. Stop at authentication, permissions or an unexpected overlay. Never change calendar visibility or save anything during navigation. Keep event and account data private.

- Open `Show Calendar List and Settings drawer` by description. Check the selected row. On this build the view IDs were `Month`, `Week`, `Day`, `3-days` and `Schedule`. Match one visible row and confirm the drawer closes. After transitions allow one fresh read and at most one retry of a safe navigation step.
- If a full snapshot lacks dates, repeat the read once with `PHONE_CLI_ANDROID_DEX=0` for that process. Resolve a unique weekday, day and month in the new tree. For a Week header use its fresh ref with the matching sequence number. In Month, tapping even the numeral can open an empty editor on this build. Verify the date before any further action. If labels remain absent, inspect the visible date strip locally in memory. Match the toolbar month, weekday column and day number. Stop on ambiguity. Avoid adjacent-month cells, event areas and saved coordinates.
- **Month to Day or 3 days.** Swipe left for next month or right for previous month. Confirm the destination month and year across January and December. Select only the intended day number. If a dated preview replaces the drawer icon with `Back`, check the date. Stop for an existing draft, unexpected content or a discard prompt. Only for an untouched blank preview just opened by this step, tap toolbar `Back` by description. System Back left the preview open here. Confirm the editor closed and the drawer button returned. Verify the checked Month row. Select the target view and confirm the date in one column or among three consecutive headers.
- **Week to Day.** A week containing January 1 showed December of the prior year in the toolbar. Swipe left for the next week. Check all seven dates, select the intended weekday in the header and verify the single date and checked Day row.
- **Day to Schedule.** Swipe left once per day. Verify the destination before switching to Schedule. Use `Jump to Today` and check both the highlighted device date and the checked Schedule row.

Restore the starting view and date after a test.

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

## Android 15 emulator draft and navigation flows

Observed on `sdk_gphone64_x86_64` with Google Calendar `2024.13.0-620698557-release` and `phone-cli` `0.7.7`. These steps cover unsaved drafts and navigation. They do not verify meeting availability.

- From Schedule view, open `Create new event`, then choose `Event` from the expanded menu. The editor opens as a sheet with a focused title input. A first-run `Manage time more easily` tip may cover date controls; dismiss it with `Got it`, then take a fresh snapshot. Enter a synthetic title and verify it appears in the input.
- Tap the labeled start date, select the intended day in the date picker, and confirm with `OK`. The end date moved with the start date in this run. Tap the labeled start time to open the clock picker. Selecting an hour advances to minute selection; confirm with `OK`. Changing the start time preserved the one-hour duration in this run. Read both date and time fields afterward instead of assuming either adjustment.
- For a weekly draft, tap `Does not repeat`, choose `Every week`, and verify that the editor shows `Every week`. Stop before `Save` unless the user has explicitly authorized saving. To clean up only a draft created for this exercise, tap the editor's `Cancel` button by a fresh ref, then `Discard` in the `Discard this event?` dialog. A text-label tap on `Cancel` returned `not_found` in the baseline. Never discard a pre-existing draft.
- Use `Show Calendar List and Settings drawer` to select Schedule, Day, or Week. In Week view, a week spanning two months may show the preceding month in the collapsed header. For a nearby future date, swipe left one week at a time, verify the visible date headers, then tap the desired day header. This reached a future date when a screenshot of the expanded header picker was black. The header picker's day numbers were also absent from both `snapshot` and a raw Android UI dump in another run. If a usable screenshot is available, visual selection is another option; verify the resulting date in a fresh snapshot. Use `Jump to Today` to return.
- After a screen transition, take a fresh snapshot before tapping an element ref. Two baseline attempts returned `stale_ref` after the screen changed. For safe navigation, refresh the snapshot and select the intended control again. In the drawer, the Week ref shifted repeatedly even after refresh; tapping its uniquely visible text label succeeded. Use a unique label when refs keep changing. Do not retry a save automatically.

## RMX3868 real-phone evaluation (phone-cli 0.7.7)

Tested on a real RMX3868 running Android 16 over USB ADB.

### Adaptive element targeting
- Explicitly open com.google.android.calendar at the beginning of the task, even if Calendar is already visible.
- Read the screen after opening Calendar and verify that the expected app is active before interacting.
- If an app interaction is refused, do not repeatedly tap or swipe. Inspect the reported restriction and use the supported app launch action when appropriate.
- Respect all app restrictions and human confirmation requirements. Never bypass a safety gate.
- Read the current screen before selecting a control. Element references can change even when the visible dialog appears unchanged.
- On a stale_ref error, refresh the screen and resolve the intended control by its semantic label. Never reuse an old reference blindly.
- If references remain unstable during safe navigation, use a unique visible text selector. Verify the resulting screen immediately.
- Weekly recurrence selection succeeded using the visible text Every week after repeated stale reference errors.
- Text targeting may fail for accessibility-labelled icon buttons such as Cancel. Refresh the screen and use the current accessibility reference instead.
- Ignore background elements marked as occluded while an editor or modal is open.
- Never retry Save blindly or use fallback targeting to bypass permission gates.

### Navigate to a date

1. Open the month selector from the calendar header.
2. Verify the displayed year and select the requested month.
3. Inspect the requested date and its item count.
4. Avoid tapping an empty date for a read-only query when the visible information is sufficient. Tapping it can open an event editor.
5. If a blank editor opens accidentally, cancel only the editor opened by the current task.
6. Use Jump to Today when the task requires returning to the current date.

Date item counts alone do not establish meeting availability.

### Search for an existing event

1. Open Search from the calendar toolbar.
2. Inspect the search input. If it is already focused, enter the requested query.
3. Wait for results to populate. A separate submission action may not be necessary.
4. Match the requested event title and date. Do not assume the first result is correct.
5. Open the matching event and verify its title, date and calendar.
6. Close the event details without modifying the event.
7. If system Back only dismisses the keyboard, use the search screen's Back control to return to Calendar.

Do not disclose unrelated private events or account details.

### Prepare an event draft

1. Open Creation menu and select Event.
2. Inspect the title input and enter the requested title when focused.
3. Open the start date picker, select the requested date and confirm.
4. Inspect both dates before changing the end date. Calendar may automatically adjust the end date.
5. Open the start time picker and change only the required hour, minute and AM or PM values.
6. Verify both start and end times. Calendar may preserve the existing event duration automatically.
7. Dismiss the keyboard and swipe upward within the editor to reveal additional fields.
8. Enter the requested description if applicable and verify the resulting text.
9. Verify title, date, start time, end time, time zone, recurrence and calendar before presenting the draft.

Do not save, invite guests or add conferencing without explicit user approval. Stop if any required field cannot be verified.

### Configure weekly recurrence

1. Prepare the event title, date and time using the event draft workflow.
2. Dismiss the keyboard and reveal the recurrence setting.
3. Open Does not repeat using its current interactive control.
4. Select Every week from the recurrence dialog.
5. If repeated stale references prevent selection, target the unique visible text Every week.
6. Read the editor again and verify that Every week is displayed.
7. Present the configured draft for approval before saving.

Do not infer that other recurrence patterns work identically without inspecting their controls.

### Safe draft cleanup

For a test draft created by the current task, select Cancel and inspect the confirmation dialog. Select Discard only after confirming that it refers to the test draft. Verify that Calendar returns to its normal view.

Never discard an unrelated existing draft or delete an existing event without explicit authorization.
