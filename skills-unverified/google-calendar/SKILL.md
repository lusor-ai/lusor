---
name: google-calendar
description: Read and navigate Google Calendar on Android, check availability, find a free 60-minute meeting slot next workweek, and prepare an event for approval. Use when the task involves viewing a schedule, checking free time or drafting a calendar event.
keywords: [calendar, google calendar, availability, meeting, scheduling, schedule, event, free time]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar

## 1. Safety rules

- Ask before saving, changing or deleting an event.
- Ask before inviting people or changing sync settings.
- Stop at sign-in. Never enter credentials or bypass account controls.
- Keep private event details and account names out of reports.

## 2. Rules for every step

- Take a fresh snapshot after each action, because `eN` refs change between screens.
- Match exactly one control and use its current ref and seq.
- Ignore controls marked `[occluded by ...]` while a bottom sheet is open.
- Stop if a screen, dialog or control is unexpected or unclear.

## 3. Open the app

1. Open Google Calendar and wait for the screen to settle. A cold start can take about 30 seconds.
2. If `You're not properly signed in` shows, tap `Not now`. Never tap `Fix the problem`, because it opens account recovery.
3. After dismissing that dialog, treat remote calendars as possibly out of date.

## 4. Read the calendar

1. Open `Show Calendar List and Settings drawer`.
2. Choose `Schedule view`, `Day view`, `Week view` or `Month view`.
3. Read event titles and times. Normalize spacing and leave out account suffixes.

Notes:

- Month view shows item counts, not busy times. Tapping a date can show its events, but the list may be incomplete.
- Tapping an empty date can open an editor. Cancel it only if it is blank and you opened it by mistake, then check that the item count is unchanged.
- Never cancel or change an existing draft.

## 5. Find a free 60-minute slot

1. Use the device's local time zone.
2. Check Monday to Friday of next workweek, in order.
3. Include all relevant calendars, repeating events, events that cross midnight, and busy times within 30 minutes of the day's boundaries.
4. Merge overlapping busy times. Treat events marked free as free.
5. Choose the earliest slot that meets every rule:
   - It is between 09:00 and 17:00.
   - It does not overlap 12:00 to 13:00.
   - It is at least 30 minutes away from every busy time.
6. Stop at the first fully checked day with a slot, once all earlier days are ruled out.

Stop and explain what is missing if a sync-off banner shows, only local calendars are visible, or the check is incomplete. A banner that disappears does not prove that sync is back.

Say there is no slot only after all five days are fully checked.

Use a local-only test calendar only with approval, and label the result local-only.

## 6. Create an event

1. Show the title, calendar, local date and time. Wait for approval.
2. Check the same days again for changes or a matching event. If anything changed, matches or is unclear, stop and ask.
3. Prefill the event with Android `ACTION_INSERT`.
4. Check the title, date, time, time zone and calendar. Confirm `Does not repeat` and no guests. Stop if anything differs.
5. Tap `Save` once only.
6. Confirm that the event appears exactly once with the right details. If unsure, inspect the calendar and never tap `Save` again.

## 7. Delete an event

1. Continue only if the person explicitly asked to delete it.
2. Open `More options` or `Delete` and wait for `Delete this event?`.
3. Ask the person to confirm.
4. Take a fresh snapshot, then tap `Delete`.

## 8. Known problems and fixes

- `could not get idle state`: retry with a fresh snapshot. If the sign-in dialog is blocking, press Back.
- `stale_ref`: during safe navigation, read again and find the control once. Never retry `Save`.
- `type` warns that nothing is focused: target the title field by its ref.
- `scroll down` returns `ok` but the Create Event sheet does not move: use `Collapse event sheet` or Back to exit.

## 9. Android phones tested

Recorded by earlier contributors on real phones over USB ADB.

### OnePlus Nord CE 4

- **Model:** CPH2613, Android 16
- **Calendar:** `2026.48.0-1037621101-release`, tested with `lusor-ai` `0.2.11`
- **Found:** slow startup (`30829 ms`), sign-in dialog and idle state failure
- **Reports:**
  - <https://github.com/lusor-ai/lusor/issues/226>
  - <https://github.com/lusor-ai/phone-cli/issues/52>

### OnePlus 15

- **Model:** CPH2747, 1080x2400, tested with `phone-cli`
- **Found:** changing refs, occluded controls, unfocused typing, sheet scrolling and the delete flow
