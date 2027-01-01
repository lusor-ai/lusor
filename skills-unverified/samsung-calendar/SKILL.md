---
name: samsung-calendar
description: Open Samsung Calendar, search events, create an event, and verify it by search on a Samsung Galaxy A73.
keywords: [calendar, samsung calendar, events, search, create event, android]
app_package: com.samsung.android.calendar
platform: android
---

# Samsung Calendar

Use this skill for Samsung Calendar (`com.samsung.android.calendar`) on a Samsung Galaxy A73 (1080x2400). This is the stock Samsung app, not Google Calendar (`com.google.android.calendar`), which may not be installed. Coordinates below are approximate for that display; confirm each screen with a screenshot before tapping.

## Permission gates

- Ask before creating, editing, or deleting any event, and confirm the title, date, and start and end times.
- Ask before saving an event that invites attendees or sends notifications.
- Do not read out or share personal event titles found during search unless the user asked for them.

## Open

Open the app with `phone_open` for `com.samsung.android.calendar`, then take a screenshot to confirm the month view before tapping anything.

The app opens to a month view, with search at the top right and a `+` button near the bottom right.

## Search events

1. Tap the search icon at the top right (about 989,136).
2. Tap the search field, type the query, and submit.
3. Screenshot the results. Matching events appear in an agenda list with date and time.
4. Tap the back arrow at the top left (about 64,141) to return to the month view.

If there are no results, say so rather than guessing. Clear or edit the query before searching again.

## Create an event

Only after the user confirms the details:

1. Tap `+` near the bottom right (about 989,2246) to open the event editor.
2. Tap the title field (about 540,320) and type the title.
3. Set the start date and time, then the end date and time. The time picker may open with the keyboard visible; dismiss the keyboard before using the wheel if needed.
4. Tap Save at the top right (about 990,142).
5. Screenshot to confirm the editor closed and the event appears, or verify by search below.

## Verify by search

1. Open search as above and search for a distinctive part of the new event title.
2. Confirm the result shows the expected date and start and end times.
3. If the event is missing, check that the correct calendar account was selected and that the date was not set in a different month or year before retrying. Ask before creating a duplicate.

## Inspect event details

1. Search for the event and tap the matching result.
2. Screenshot the detail view and report the title, date, time, location, and attendees shown.
3. Do not tap edit or delete unless the user asks.

## Quirks

- The month grid does not reliably show event titles; search is the dependable way to verify an event.
- Search results are an agenda list, which is easier to read than the month view.
- Times are shown in 12-hour format with am or pm; check am/pm carefully when setting times near midday.
