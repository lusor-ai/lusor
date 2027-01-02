---
name: apple-calendar
description: Find, compare, create or edit iPhone Calendar events. Distinguish matching titles by date, check timed conflicts and verify changes to timed or all-day events.
keywords: [calendar, apple calendar, ios, event, all day, repeat, schedule, duplicate, search, overlap, conflict, edit, discard]
platform: ios
bundle_id: com.apple.mobilecal
author: rohitsux
---

# Find, compare, create or edit events in Apple Calendar

Use only for an explicit request about a calendar event, date or calendar list. For writing an event, you need a title and a date, and a timed event also needs a start time; ask if any is missing. Calendar data is private, so report only the event you were asked about, never other entries. Never fill `Location or Video Call` or add an invitee, because that can send mail. Stop for a shared or subscribed calendar, an account change, or any request to delete.

If a permission prompt covers the app, stop and ask the user which answer they want. A cold start can show a What’s New sheet and contacts, location or notification prompts in varying order, and the app can read as `com.apple.springboard` until the permission prompts are answered. The answers sit in a different order in each prompt, so match the one the user chose by its label, never by its position.

## Target ids, not refs

Refs move here for reasons that are invisible on screen. Typing a title inserts a `Clear text` button and shifts every later ref by one, leaving the field shifts them back, opening a date or time picker rewrites or removes the rows below it, and the `All-day` switch collapses both date rows. A ref captured before any of that stays valid and points at the wrong element. Always pass `seq` with a ref; without it the staleness check is skipped and the wrong element is tapped with no error.

Use the stable ids instead. On the day, month and year views: `add-plus-button`, `searchbar-button`, `BackButton`, `today-button`, `calendars-button`, `toggle-month-view`, `toggle-day-list-view`, `current-month-year`. In the editor: `title-field`, `add-button` for Done, `cancel-button`, `all-day-switch`, `start-date-picker-cell`, `end-date-picker-cell`, `repeat-cell`, `calendar-selection-cell`, `alert-cell`, `travel-time-cell`. A saved event is `event-shown:` followed by its title. Each repeat option is `repeat-item:` followed by `never`, `every-day`, `every-week`, `every-two-weeks`, `every-month`, `every-year` or `custom`.

`BackButton` is labeled with what it returns to, such as `Jan 2027` or `5 Jan`, never `Back`, and it moves up one level through event, day, month, year. The date and time buttons inside a date cell have no id, so reach those by label and pick between the two identical ones by index, where the first is the start.

## Check before writing

1. Open the month view with the button at the top left, labeled with the month. Every day button carries its own count as a value, reading `No events`, `1 event` or `2 events`. Read the target day there. Do not scan the day view's hour grid, which spans three screens and shows all day events above it rather than in it.
2. A count can come from a calendar the user did not create. Open the day and read the event label, which reads title, then a time range or `All day`, then `Repeats` when it recurs, then the calendar name. Leave anything from a holiday or other subscribed calendar alone, and do not report its contents.
3. If an event with the requested title is already on that day, report it and stop. If the same title sits on a nearby day, ask before writing.

## Add the event

1. Tap `add-plus-button`. The editor opens over the view behind it, which stays in the tree with its own `Add`, `Today` and hour rows. Work only inside the editor. Its first ref depends on the view behind it, so do not assume a fixed offset.
2. Always set the date, and set it before the title so the title's `Clear text` button cannot shift it. The editor's own default date comes from where the month view happens to be scrolled, not from the day you selected, so never keep it. Tap the date button in `start-date-picker-cell`, taking the first of the two identical date labels. Move with `Next Month` or `Previous Month`, then tap the full day label such as `Monday, 11 January`. The view behind the editor carries the same day labels: the one in the picker has no value, while the one in the month view behind it carries an event count as its value. Take the one with no value and confirm the month heading first.
3. Collapse the date grid by tapping that same date button again. While it is open the time button is gone from the tree and the rows below it cannot be tapped.
4. For an all day event, tap `all-day-switch` and check it reads `1`. Both date rows lose their time button and the control renames to `Date Picker`.
5. For a timed event, tap the start time button, then set each wheel by typing its value, the hour, then the minutes, then `AM` or `PM` if present. Typing a wheel is reliable; swiping one is not. Ends follows Starts and keeps the gap, so touch it only when a different length was asked for. A narrow space sits before `AM` and `PM`, so normalize whitespace before comparing a time.
6. To repeat, collapse any open picker, tap `repeat-cell`, then tap the option by its id. The collapsed row and the open list both show `Never`, so a label match there is ambiguous. Check that `repeat-cell` now reads the option you chose.
7. Type the title into `title-field` last, addressing it by that id rather than a ref. Done can become enabled after a date change even before a title exists; explicitly read the title value instead of using Done as proof.
8. Read back the title, date, time and repeat value, then tap `add-button` once.

## Verify

1. Saving returns to the view you opened the editor from, unchanged, and never to the event's own date, so a future event is not on that screen. Seeing nothing there does not mean the save failed. Never add again from it.
2. Open the month view, read the target day's count, then open that day and confirm exactly one event with the requested title and time, and `All day` where that was asked. For a repeat, check the count on the next two matching days too.
3. An event low in the hour grid sits under the bottom toolbar, and a tap aimed at its middle lands on the toolbar and reports success while doing nothing. The same happens to a month cell scrolled part way off the top. An id does not help here, because the tap still goes to the middle of the element it found, so scroll the target clear of both edges and only then tap it.
4. A reported success means the tap was sent, not that the app acted. Read fresh state after every transition and confirm the change before moving on. On `stale_ref`, use the returned screen and its current `ref` and `seq`; the status bar clock alone changes `seq` once a minute, so a screen that looks identical can still refuse a ref.

## iOS 27.3 localized controls and editing

Observed on an iPhone 18 Pro Max simulator with a local calendar; do not assume the same layout on physical phones. The date in the editor may be `31.12.2026`, and the day view may use 24-hour times. Match the actual visible format. Use a fresh snapshot with each ref and its matching `seq`.

- The day strip behind the editor and the open Starts picker may both expose the same date label. For cross-month selection, find the day after the Starts picker and its month header in the current tree, not the earlier background day. A bare text selector can return `ambiguous_match`. Verify the new Starts and Ends dates before the next step.
- A labelled All-day switch can wrap a second, unlabelled switch. A tap on the labelled parent can succeed without changing its value. If the parent is `0` and the immediately nested switch also reads `0`, target the inner switch using a current ref and seq; verify both values become `1` and time buttons disappear. Do not keep tapping the parent.
- Search opens over the day view. Focus the Search field and type the specific title. Select the exact result in the search list, not the background day event. In event details verify title, Date and Time before choosing Edit. For an explicitly requested edit to an existing event, clear and replace the Title field, read the new value and select Done only after verifying the rest of the event stays the same. Ask before changes to shared calendars, invitees, recurring series or deletion.
- The details sheet and search overlay can expose `Close` and `close` at the same time; bare text matching is case-insensitive and may be ambiguous. Use the current ref for the details sheet Close (next to Edit), then dismiss the search overlay.
- After renaming, the search list can retain the old title or return No Results for the new title even while event details show the new title. The day accessibility tree can expose the updated event twice, even though the screenshot has one event. Do not create a second event or assume duplicates. Dismiss search, navigate up to month view, read the day count, reopen the date and verify the exact updated event. A fresh month count and event details are stronger proof than stale search results.
- To discard an accidental or explicitly cancelled edit, inspect again after typing: the Close button becomes Cancel. Tap Cancel, then Discard Changes only if the user wanted to discard the edit. The editor can still appear for an immediate snapshot after dismissal; take a new snapshot until details stabilize, and verify the previously saved title/date. Never tap Done to exit a cancelled edit.

## Same title on different dates and overlapping meetings

For the requested events on iOS 27.3, use the role and date together. The day grid can remain in the tree behind Search.

- In Single Day, read a timed event from a `button` under the selected day.
- In Search, read a timed event from a `cell` under its date heading, a `view`.

1. Confirm the month, year and selected day before reading times. If the next date is outside the visible week, swipe left once from Single Day for the next day. Read the new selection before comparing the two days. Identical labels alone cannot confirm a date change.
2. In Search, verify the query field value. Match each visible result cell to its own date section. Use the heading immediately above that group of cells, even when the same date also appears earlier in the background grid. Ignore the input, covered rows and background buttons. If the heading or year is ambiguous, verify in details or report the uncertainty.
3. Match the complete title before the time range. Both a day button and a search cell can read `Title, from … to …, Calendar`. Allow a narrow space or no space before AM and PM. Check the date, title, time range and calendar before treating two rows as the same occurrence. Never infer a recurring series from repeated titles.
4. For two timed events on the same date in the same time zone, compare the later start with the earlier end. Report the intersection only if the later start is strictly earlier. If one meeting ends when the other starts, they do not overlap. Keep a conflict check read only.

## iOS 27.3 read-only navigation and search recovery

Observed on an iPhone 18 Pro simulator running iOS 27.3, Calendar 1.0, using phone-cli 0.7.7 over WebDriverAgent. Keep the existing permission gates above.

- After the user answers a permission prompt, read a fresh tree. Calendar can briefly return before another system prompt appears. A stale ref for a day or toolbar button may then be rejected because the foreground app changed to `com.apple.springboard`. Do not retry the old ref; inspect the new alert, ask before any additional permission decision, and reselect the original target only after Calendar returns.
- To inspect a visible day, match the full weekday and date in the day strip. The selected day can have role `view` rather than `button` and exposes `selected: true`. Verify that state after changing dates. Use `today-button` to return to today only if today is not already selected; tapping it unnecessarily can animate the hour grid and change refs even when the date stays the same. On `stale_ref`, get a fresh snapshot, find the same semantic target by id or unique label and pass the new seq.
- For read-only search, use the visible `Search` toolbar button if its resource id is missing. The overlay can initially show unfiltered results and background day events. A focused `SearchField` may use role `search`; verify its value after typing. Count only an exact visible title in the results list, not a background `event-shown:` button. In this simulator, the search field appeared after the overlay transition and the result list refreshed after typing.
- When a search-only task is finished, use the overlay button labeled lowercase `close` from the current snapshot. Do not look only for `Cancel` or `Back`. Verify that the search field and overlay have disappeared and the main `today-button` is available before starting another task.
- For a read-only calendar-list request, tap `calendars-button` and find the requested calendar in an actual list cell, not in a background event label. The public test calendar appeared as `India Holidays, Subscribed` in a distinct cell. Do not toggle checkmarks, add calendars, or modify subscriptions or sharing. The list dismisses via `done-button` labeled lowercase `close`; after dismissal verify the list cell is absent and the main toolbar is available.
