---
name: google-calendar
description: Navigate Google Calendar for Android, search events, inspect availability, and configure recurring, time-zone and multi-day event drafts.
keywords: [calendar, availability, meeting, scheduling, recurrence, timezone, reminders, all-day]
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

## Event drafts and navigation

Use a full snapshot when an expected label is missing from the interactive snapshot. In the tested Android version, the time-zone search result appeared only in the full tree. Allow the screen transition to finish before reading. Reacquire refs after every transition.

In Month view, horizontal swipes change months. Verify the month and year in the toolbar before choosing the desired date by its complete accessible label. Tapping a date can open its day panel. An empty date can open a blank event editor. Use Back to return to the grid. Month cells and the day panel can be marked occluded by the Creation menu while still responding to taps. Inspect the resulting screen to determine whether navigation succeeded.

For event search, open Search, enter the requested query, submit it, and inspect the result. The no-results message contains the query. A synthetic query with no match tests search navigation only. It does not verify event-detail inspection.

To start an event draft, open Creation menu, then Event. If an earlier draft is present, ask the user how to handle it before editing. Dismiss the keyboard with Back when it covers controls, and verify the editor remains open. Repeated taps on Does not repeat had no visible effect while the keyboard was shown in the tested run.

For a bounded weekly recurrence, choose Does not repeat, Custom, and week. Verify the selected weekday, choose Ends on, check the end date, and choose Done. Verify the editor's summary includes the intended weekday and final date. Done applies the recurrence to the draft.

For a different time zone, open the currently displayed time-zone button, search the city, and read the full tree. Select the matching standard-time name, then verify the editor shows it. The tested Tokyo result was Japan Standard Time. Inspect start and end times again after changing zones. For an additional reminder, choose Add notification, select the desired interval, and verify its text in the full tree.

For a multi-day all-day draft, turn on the switch beside All-day and verify it is checked. Open the end date, select the requested date in the date picker, and choose OK. Read the editor again to verify both displayed dates and All-day. Confirm the requested inclusive date range with the user before saving.

For an evaluation that stops before saving, cancel only the draft created during that evaluation. If prompted, choose Discard and verify the previous Calendar screen returns. A configured draft demonstrates editor behavior only. Saved event persistence, notification delivery, and recurrence expansion require separate validation.
