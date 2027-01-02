---
name: google-calendar
description: Navigate months, search entries, preview a blank event, check next-week meeting availability, or create, edit and delete recurring events in Google Calendar for Android.
keywords: [calendar, availability, meeting, scheduling, search, month, preview, recurring, repeat, series]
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

## Android 15 emulator draft and navigation flows

Observed on `sdk_gphone64_x86_64` with Google Calendar `2024.13.0-620698557-release` and `phone-cli` `0.7.7`. These steps cover unsaved drafts and navigation. They do not verify meeting availability.

- From Schedule view, open `Create new event`, then choose `Event` from the expanded menu. The editor opens as a sheet with a focused title input. A first-run `Manage time more easily` tip may cover date controls; dismiss it with `Got it`, then take a fresh snapshot. Enter a synthetic title and verify it appears in the input.
- Tap the labeled start date, select the intended day in the date picker, and confirm with `OK`. The end date moved with the start date in this run. Tap the labeled start time to open the clock picker. Selecting an hour advances to minute selection; confirm with `OK`. Changing the start time preserved the one-hour duration in this run. Read both date and time fields afterward instead of assuming either adjustment.
- For a weekly draft, tap `Does not repeat`, choose `Every week`, and verify that the editor shows `Every week`. Stop before `Save` unless the user has explicitly authorized saving. To clean up only a draft created for this exercise, tap the editor's `Cancel` button by a fresh ref, then `Discard` in the `Discard this event?` dialog. A text-label tap on `Cancel` returned `not_found` in the baseline. Never discard a pre-existing draft.
- Use `Show Calendar List and Settings drawer` to select Schedule, Day, or Week. In Week view, a week spanning two months may show the preceding month in the collapsed header. For a nearby future date, swipe left one week at a time, verify the visible date headers, then tap the desired day header. This reached a future date when a screenshot of the expanded header picker was black. The header picker's day numbers were also absent from both `snapshot` and a raw Android UI dump in another run. If a usable screenshot is available, visual selection is another option; verify the resulting date in a fresh snapshot. Use `Jump to Today` to return.
- After a screen transition, take a fresh snapshot before tapping an element ref. Two baseline attempts returned `stale_ref` after the screen changed. For safe navigation, refresh the snapshot and select the intended control again. In the drawer, the Week ref shifted repeatedly even after refresh; tapping its uniquely visible text label succeeded. Use a unique label when refs keep changing. Do not retry a save automatically.

## Android 17 emulator checks for search and unsaved drafts

Observed in English with Calendar `2026.03.0-857911644-release` and `phone-cli` `0.7.6` on an Android 17 emulator. These checks cover draft fields only. Stop before saving or inviting anyone.

- Search results can repeat the same title across years. Match the requested day, month and year to the date heading, then inspect the entries below it up to the next date heading. Distinguish the exact title from holiday substitutes. Open the match and verify the title and date together. Close returns to results. Back exits Search.
- To enter a room name, tap `Add location`. If Calendar asks for approximate location, manual entry worked after declining. Do not grant location access just to enter text. When suggestions are unrelated, press Enter with the exact room name in the field. Verify the room in the event editor.
- If the keyboard covers the description, dismiss it with Back only while it is visible. Verify the editor remains open. Swipe up within the form to expose the description input, then enter and verify the text. Recheck the title after scrolling. In one run a scroll with the title focused left extra text in that field.
- For a weekly reminder, verify the start weekday and `Every week` together. If tapping an existing reminder leaves the editor unchanged, use `Add notification` to add the requested offset. Verify both offsets before removing anything. Each row has an identically labeled `Remove notification` button. Use the current ref and sequence for the button in the old offset's row. Stop if the pairing is unclear. Verify the requested offset appears once and unrelated reminders remain unchanged.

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

### Check an event across midnight and configure reminders

Tested on an Infinix HOT 60 Pro+ with Android 16 and Calendar 2026.48.0. Use this flow for unsaved timed drafts.

1. Set the start date and time first. Read both date rows again. In the test, setting December 31 to 11:30 PM moved the end to January 1 at 1:00 AM.
2. Open the end time and switch to text input if needed. Enter the minute value and verify the hour and checked AM or PM option. Confirm the picker, then read the end date and time. For 1:15 AM on January 1, the tested duration was 105 minutes.
3. If the end date is wrong, open its date picker and select the requested date. Verify both rows again. Stop if the date or time zone is ambiguous.
4. Reveal the notification rows by swiping up within the editor. Tap Add notification and select the requested interval. Repeat for each additional interval. In the test, 1 hour before and 15 minutes before were available.
5. To remove an unwanted default in your own draft, match its label to the Remove notification button on the same row. Check the remaining labels after removal. Do not remove reminders from an existing event without authorization.
6. After a picker closes, read the editor again before targeting another field. If a reference is stale, resolve the control from a fresh snapshot. If the title is offscreen, scroll toward the top of the editor. Press Back to dismiss the keyboard only after confirming it is visible.
7. Verify the title, both dates and times, recurrence and reminder labels. Leave the draft unsaved unless the user explicitly authorizes saving.

### Safe draft cleanup

For a test draft created by the current task, select Cancel and inspect the confirmation dialog. Select Discard only after confirming that it refers to the test draft. Verify that Calendar returns to its normal view.

Never discard an unrelated existing draft or delete an existing event without explicit authorization.
## SM-S711B real-phone notes (Samsung Galaxy S23 FE, phone-cli)
- Device: Samsung Galaxy S23 FE (`SM-S711B`) over USB ADB (`com.google.android.calendar`).
- First-launch package check: On Samsung devices, `com.google.android.calendar` may not be preinstalled (only `com.samsung.android.calendar` and `com.google.android.syncadapters.calendar` are present by default), causing `phone-cli open com.google.android.calendar` to fail with `android-dex remote error (open): failed to launch package`. Additionally, `adb shell pm list packages` can print a `SecurityException` for secondary profiles (for example, Secure Folder / `user 152`). Install Google Calendar in the main profile (`user 0`) before evaluating.
- Occlusion in Month view: The floating `Creation menu` button overlaps the bottom-right day cell (for example, `Saturday 06 February: 0 items [occluded by e92]`). Avoid tapping occluded day cells directly.
- Shifting element refs: Expanding `Creation menu` shifts its own ref (for example, `e92` to `e100`) and exposes `Birthday`, `Task`, and `Event` as `text` elements paired with unlabeled `view` containers. Always run a fresh `snapshot` after expanding the menu.
- Unlabeled wrapper controls on the New Event sheet: The `All-day` toggle is an unlabeled `switch` paired with a sibling `text` label (`All-day`) inside `all_day_tile`, and rows such as `Does not repeat`, `Add video conferencing`, `Add location`, and `Add notification` pair unlabeled `button` parents with sibling `text` labels. Date and time pickers expose `desc=` attributes (`Start date:`, `Start time:`, `End date:`, `End time:`). Match by visible text, `desc=`, or resource ID rather than expecting a label on the button/switch itself.
- CLI text input syntax: Passing the target ref as a positional argument fails with `error [bad_request]: type requires a single <text> argument`. Pass the ref option explicitly when typing text, or focus the field with `tap` first and then call `type "text"`.
- Privacy: The New Event sheet displays the signed-in account email address in a `text` node above the calendar selector; redact emails and personal event titles before committing logs or screenshots.

## Recurring events on Android (create, edit, delete)

Tested on an `sdk_gphone64_x86_64` emulator (720x1280, India Standard Time, English) with `phone-cli` `0.7.8`. Android version: 17. Calendar version: 2026.03.0-857911644-release.

Ask for explicit approval before every Save or Delete. The approval must name every title and date that the action can change. Do not add guests.

### Create a series on chosen weekdays

1. Create an event draft and set the title, start date, start time and end time. The start date sets the preselected weekday and may default to the date last selected in Month view. A new event lasts one hour, so set the end time separately for other durations. After typing, take a new snapshot because refs go stale.
2. If you type a date into the picker, use digits only, for example `01042027` for 4 January 2027 in month-day-year format. Typed slashes are added twice and disable OK.
3. In the clock picker, tap by description (`3 o'clock`, `45 minutes`), tap `AM` or `PM` if needed, then `OK`.
4. Tap `--text "Does not repeat"`, then `--text "Custom…"`.
5. Add each extra weekday with `tap --desc`, for example `Thursday`. Take a new snapshot afterwards, because earlier refs go stale.
6. To end after N occurrences, select the "ends after" radio button by its ref. Two elements share the description `Ends after one occurrence`, so `--desc` returns `ambiguous_match`.
7. Enter N in the count field with `type N --ref <ref> --clear`, then tap `Done`.
8. Confirm that the editor shows the weekdays and the count before asking to save.

### Verify a series

After a Save or Delete, run `read` first. The app can return to Month view or to search results, and an immediate Search tap can return `not_found`. Confirm that a search field is open before `type`: `type --submit` returned `ok` once with no field open.

Tap `--desc Search`, run `type "<title>" --submit`, then `read`. This lists the date and time of each occurrence. Check the count, and scroll to make sure there are no extra ones. If two titles exist, check both.

### Edit occurrences

1. Open the occurrence from the search results and tap `--desc Edit`.
2. Make only the approved change. Changing the start time also moves the end time.
3. Tap `--text Save`. A scope dialog opens with `This event` preselected.
4. For one occurrence keep `This event`. For this and later ones tap `--text "This and following events"`. Confirm using the ref of the dialog's confirm button.
5. Verify every occurrence, including the ones that should not have changed.

### Delete occurrences

1. Open the occurrence and tap `--desc "More options"`.
2. The menu items are missing from the snapshot tree. Use `tap --text Delete`, and take a screenshot if you need to see the menu.
3. Select the scope. On the first occurrence of a series the dialog offered only `This event` and `All events`. Confirm using the dialog's confirm button.
4. Verify with Search what was removed and what remains.

### Warning: "All events" after a split series

After `This and following events` renamed the later occurrences, choosing `All events` on the original first occurrence also deleted the renamed ones. This happened in both test runs. The cause was not investigated and the web calendar was not checked.

- Before choosing `All events`, search for both the old and new titles and list every date in the approval request.
- If the user wants to keep any later occurrence, do not use `All events`. Delete each unwanted occurrence with `This event`.
- To delete both parts with clear approvals, delete the later part first: open its first occurrence and choose `This and following events`. Then use `All events` on the original series. This worked in one run. The first occurrence of the split-off series offered all three scopes.

### Privacy

Snapshot and read output can include the account email address. Remove it from logs and reports.
