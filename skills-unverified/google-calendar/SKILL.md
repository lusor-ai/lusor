---
name: google-calendar
description: Find a 60-minute meeting slot next workweek in Google Calendar for Android, or explain why availability cannot be verified.
keywords: [calendar, availability, meeting, scheduling]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

## Navigating views on Android

Start with `phone snapshot -i` and confirm the foreground app is Calendar. Open `Show Calendar List and Settings drawer`, then choose `Day view`, `Week view`, `Schedule view`, or `Month view` by label. Read a fresh snapshot after each tap. The drawer can remain visible alongside the previous view in the tree. Verify the destination after closing the drawer.

- Week view exposes dated nodes ending in `Open Schedule View`. Read the full dates, including the year when a week crosses New Year. Day view uses the same suffix for the selected day. A swipe left in Day view moves to the next day. Use `Jump to Today` to return and verify the date shown.
- Schedule view can show a dated node ending in `Open Day View` for today. After scrolling, the first visible nodes may instead be a month heading such as `February 2027` and week ranges such as the first week of February. Use those labels to identify the visible period. Do not require a dated day node after every scroll. Use `Jump to Today` and verify the today heading before continuing.
- A first visit to a view may show a `Got it` tip with only a button panel in the tree. If the screen confirms it is Calendar's introductory tip, tap `Got it` once and read the new tree. If the dialog is unfamiliar, stop and inspect it.
- Month view exposes dates with item counts. Zero items and a `Sign in` label do not establish availability. In a signed out session, report only what the local screen shows. Do not sign in or change sync settings.
- Search opens a focused `Search` input. Enter the requested query and submit, then verify the input and inspect the results. `Clear search` returns the input to `Search`; use `Back` to return to the prior view and verify it. An empty result tree cannot establish that no matching remote event exists.

For safe navigation, reselect a unique visible label from a fresh snapshot if a ref is stale. Retry once after confirming the same screen and control. If Calendar has left the foreground, return home and reopen it once, then verify the screen. Google account setup can interrupt launch. Stop at account or permission prompts and ask the user when access is required. Never retry a save or other consequential action blindly. Ask before creating, editing, deleting, inviting, or sending anything.

For example, to inspect a later period, open `Schedule view` from the drawer. After the view settles, use `phone scroll down` and `phone snapshot -i`. Read the visible month heading and week ranges even if the today node has disappeared. Tap `Jump to Today` using the current snapshot ref and sequence, then confirm the today date is visible again. Return to the requested view through the drawer.

Open Google Calendar, then open `Show Calendar List and Settings drawer` to choose `Schedule view`, `Day view`, `Week view`, or `Month view`. Month cells report dates and item counts, not busy intervals. On one tested occupied date, tapping its month cell showed a dated header and event descriptions with titles and time ranges. Normalize spacing when reading times and discard account suffixes. Do not disclose private event details. Do not assume this view establishes complete coverage.

Tapping an empty date can open an editor with `Add title`, `Cancel`, and `Save`. Cancel only a blank editor you just opened by mistake, then verify the prior date count. Do not cancel or alter an existing draft. Stop at sign-in and do not enter credentials or bypass account controls.

For a requested meeting, use the device's local time zone. Establish complete availability across all relevant calendars and expanded recurring occurrences for each day examined, including busy intervals within 30 minutes of its boundaries. A sync-off banner or local-only view cannot establish remote availability. A disappearing banner does not establish that sync was restored. If coverage is incomplete or uncertain, stop and explain what is missing. A strictly local fixture exercise is permitted only with explicit authorization and must be labeled local-only. Treat explicitly free events as free. Include busy intervals crossing day boundaries and merge overlaps.

Scan Monday through Friday chronologically. Reuse a current snapshot where safe. The earliest fully covered day with a qualifying slot suffices once all earlier days are excluded. Find the earliest 60-minute interval within 09:00 to 17:00, excluding 12:00 to 13:00 and the 30 minutes before and after each busy interval. Report that no slot exists only after all five days have complete coverage. Show the proposed title, calendar, local date and time and obtain explicit approval before creating anything. Do not invite people or alter sync settings without separate authorization.

After approval, reread the same covered scope and its boundary intervals and check for an existing matching event. If availability changed, a duplicate exists, coverage is incomplete, or the result is ambiguous, stop and ask for a new decision. Use Android ACTION_INSERT to prefill the approved draft. Inspect its title, date, time, time zone and calendar before saving. Confirm `Does not repeat` and no guests. Stop if any field differs from the approved details. Save at most once. After a save, reread and verify the title, date, time and calendar, and confirm the matching event appears exactly once. If the save outcome is uncertain, inspect before any further action. Never blindly save again.

Inspect each fresh screen before acting. Match one intended control uniquely and use its current ref and seq. Obtain a new snapshot after each action. Stop on unexpected dialogs, unknown screens, ambiguous controls, or errors. On stale_ref during safe navigation, read again and resolve the control once. Never retry Save.
