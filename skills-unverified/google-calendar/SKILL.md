---
name: google-calendar
description: Find a 60-minute meeting slot next workweek in Google Calendar for Android, navigate calendar search and views, or review an event draft before saving.
keywords: [calendar, availability, meeting, scheduling, search, month view, week view, event draft]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

## Find availability

Open Google Calendar, then open `Show Calendar List and Settings drawer` to choose `Schedule view`, `Day view`, `Week view`, or `Month view`. Month cells report dates and item counts, not busy intervals. On one tested occupied date, tapping its month cell showed a dated header and event descriptions with titles and time ranges. Normalize spacing when reading times and discard account suffixes. Do not disclose private event details. Do not assume this view establishes complete coverage.

For a requested meeting, use the device's local time zone. Establish complete availability across all relevant calendars and expanded recurring occurrences for each day examined, including busy intervals within 30 minutes of its boundaries. A sync-off banner or local-only view cannot establish remote availability. A disappearing banner does not establish that sync was restored. If coverage is incomplete or uncertain, stop and explain what is missing. A strictly local fixture exercise is permitted only with explicit authorization and must be labeled local-only. Treat explicitly free events as free. Include busy intervals crossing day boundaries and merge overlaps.

Scan Monday through Friday chronologically. Reuse a current snapshot where safe. The earliest fully covered day with a qualifying slot suffices once all earlier days are excluded. Find the earliest 60-minute interval within 09:00 to 17:00, excluding 12:00 to 13:00 and the 30 minutes before and after each busy interval. Report that no slot exists only after all five days have complete coverage. Show the proposed title, calendar, local date and time and obtain explicit approval before creating anything. Do not invite people or alter sync settings without separate authorization.

After approval, reread the same covered scope and its boundary intervals and check for an existing matching event. If availability changed, a duplicate exists, coverage is incomplete, or the result is ambiguous, stop and ask for a new decision. Use Android ACTION_INSERT to prefill the approved draft. Inspect its title, date, time, time zone and calendar before saving. Confirm `Does not repeat` and no guests. Stop if any field differs from the approved details. Save at most once. After a save, reread and verify the title, date, time and calendar, and confirm the matching event appears exactly once. If the save outcome is uncertain, inspect before any further action. Never blindly save again.

## Search and calendar views

Open Search from the calendar toolbar and wait for its search field. Enter the query, inspect results, and clear the query with the clear control. If that control is missing, refresh the screen and clear the search field directly. Use the app bar Back control to leave search. System Back may only hide the keyboard and leave Search open. Take a fresh snapshot after each transition because search controls can become stale when results update.

Open the view menu with the toolbar navigation button. The date title opens date navigation, not the view switcher. Choose the requested labelled view and wait for the calendar to redraw. To move to another view, reopen the navigation drawer and choose its exact label. Schedule, Day, 3 days, Week, and Month are available. Use Jump to Today to return to the current date, then confirm the calendar is visible.

## Draft and discard safely

Tapping an empty date can open an editor with `Add title`, `Cancel`, and `Save`. Cancel only a blank editor you just opened by mistake, then verify the prior date count. Do not cancel or alter an existing draft. Stop at sign-in and do not enter credentials or bypass account controls.

Ask before creating a draft or changing its date. If the plus button is not exposed as a usable accessibility control, ask the user to open a blank composer and continue from that screen. After handoff, verify the composer is a new blank event: the title field is empty and no user-entered details are present. If the screen or draft is unfamiliar, do not type or discard; leave it open and ask what to do. Enter only the approved title. To change the date, open the start date field, choose the month and year, and verify the displayed month and year after each navigation. Select the intended day and inspect the full selected date before confirming it. Review the title and date. Never tap Save without approval. Only discard a draft created for this task when the user explicitly asked to discard it. If the user asked only for a preview, or the draft is not clearly yours, leave it open and ask. Do not add guests or send invitations without explicit approval.

## Interaction notes

Inspect each fresh screen before acting. Match one intended control uniquely and use its current ref and seq. Obtain a new snapshot after each action. Stop on unexpected dialogs, unknown screens, ambiguous controls, or errors. On stale_ref during safe navigation, read again and resolve the control once. Never retry Save.

Some event composer controls may be missing from the accessibility tree. Do not guess a tap target or send a calendar screen to a model without the user's informed approval. Use synthetic data for evaluation and avoid exposing account names, email addresses, or event contents in logs or proof.
