---
name: google-calendar
description: Navigate, switch views, search entries, inspect settings, draft events, and find a 60-minute meeting slot next workweek in Google Calendar for Android, or explain why availability cannot be verified.
keywords: [google calendar, calendar, availability, meeting, scheduling, schedule, agenda, week view, month view, event, reminder, tasks, holidays, search calendar, settings]
platform: android
app_package: com.google.android.calendar
author: towtu
---

# Google Calendar (Android)

## Opening and sign-in gate
- Open Google Calendar using package `com.google.android.calendar`.
- Stop at any welcome, sign-in, 2FA, or account permission gate. Never enter credentials, sign in, or bypass account controls.

## View switching and date navigation
- Open `"Show Calendar List and Settings drawer"` to switch views.
- View labels vary slightly by app version: an earlier draft observed `"Schedule view"`, `"Day view"`, `"Week view"`, and `"Month view"`, while `2024.13.0-620698557-release` shows `"Schedule"`, `"Day"`, `"3 days"`, `"Week"`, and `"Month"`, followed by `"Refresh"`, calendar visibility toggles, `"Settings"`, and `"Help & feedback"`.
- Tapping a view closes the drawer and switches immediately.
- Tap the toolbar button `"Jump to Today"` to return to today's date in the active view.

## Reading Month cells and empty-date taps
- Month cells report dates and item counts, not busy intervals.
- On an occupied date, tapping its month cell can show a dated header and event descriptions with titles and time ranges. Normalize spacing when reading times and discard account suffixes. Do not disclose private event details, and do not assume Month view establishes complete coverage.
- Tapping an empty date can open an editor with `"Add title"`, `"Cancel"`, and `"Save"`. Cancel only a blank editor you just opened by mistake, then verify the prior date count. Do not cancel or alter an existing draft.

## Searching entries
- Tap the toolbar button `"Search"`.
- Target the search input by resource ID `com.google.android.calendar:id/search_text` (it has no placeholder label in interactive-only snapshots), type the query, and submit.
- Read the full UI tree (not interactive-only) to verify results or the empty state: when nothing matches, the non-interactive text node `"No entries found for ..."` inside `com.google.android.calendar:id/no_result_layout` is omitted from interactive-only snapshots.
- To clear and exit search: tap `"Clear search"`, then tap the toolbar `"Back"` button to return directly to the main calendar view.

## Finding a 60-minute meeting slot next workweek
- Use the device's local time zone.
- Establish complete availability across all relevant calendars and expanded recurring occurrences for each day examined, including busy intervals within 30 minutes of its boundaries.
- A sync-off banner or local-only view cannot establish remote availability. A disappearing banner does not establish that sync was restored.
- If coverage is incomplete or uncertain, stop and explain what is missing.
- A strictly local fixture exercise is permitted only with explicit authorization and must be labeled local-only.
- Treat explicitly free events as free. Include busy intervals crossing day boundaries and merge overlaps.
- Scan Monday through Friday chronologically. Reuse a current snapshot where safe. The earliest fully covered day with a qualifying slot suffices once all earlier days are excluded.
- Find the earliest 60-minute interval within 09:00 to 17:00, excluding 12:00 to 13:00 and the 30 minutes before and after each busy interval.
- Report that no slot exists only after all five days have complete coverage.
- Show the proposed title, calendar, local date, and time and obtain explicit approval before creating anything. Do not invite people or alter sync settings without separate authorization.

## Creating or drafting an event
- **Manual UI drafting and discard flow:**
  - Tap the floating action button `"Create new event or other calendar entries"` to expand the speed-dial menu.
  - Both speed-dial action icons share the unlabeled resource ID `com.google.android.calendar:id/speed_dial_icon`; tap the labeled `"Event"` (or `"Task"`) row instead.
  - Enter the title in resource ID `com.google.android.calendar:id/title` (unlabeled in interactive-only snapshots).
  - First-run tooltip quirk: when the event editor opens, a `"Got it"` tooltip overlay can occlude the start date, start time, and end time fields. Focusing and typing into the title field dismisses it, or tap `"Got it"` explicitly before tapping date or time controls.
  - Start date and end date show identical text when on the same day; target the first match for start date and the second match for end date.
  - Material radial time picker (`com.google.android.calendar:id/material_timepicker_view`): tapping the start time opens the hour clock face (`"1"` to `"12"`). Selecting an hour automatically advances to the minute clock face in zero-padded 5-minute increments (`"00"`, `"05"`, ..., `"55"`). For minutes not divisible by 5, `"Switch to text input mode for the time input."` is available (observed in UI tree; not exercised in this run). Tap `"OK"` to confirm; Google Calendar automatically shifts the end time to preserve the default duration.
  - Inspect all form fields (title, start date and time, end date and time, time zone, repeat, calendar, and guests) to confirm every value.
  - To exit without saving: tap `"Cancel"`, then tap `"Discard"` on the `"Discard"` / `"Keep editing"` confirmation dialog.
- **Post-approval creation flow (`ACTION_INSERT`):**
  - After explicit user approval, reread the same covered scope and its boundary intervals and check for an existing matching event.
  - If availability changed, a duplicate exists, coverage is incomplete, or the result is ambiguous, stop and ask for a new decision.
  - Use Android `ACTION_INSERT` to prefill the approved draft.
  - Inspect its title, date, time, time zone, and calendar before saving. Confirm `"Does not repeat"` and no guests. Stop if any field differs from the approved details.
  - Save at most once. After a save, reread and verify the title, date, time, and calendar, and confirm the matching event appears exactly once.
  - If the save outcome is uncertain, inspect before any further action. Never blindly save again.

## Calendar filters and Settings inspection
- Open `"Show Calendar List and Settings drawer"`.
- Calendar filter checkboxes share the unlabeled resource ID `com.google.android.calendar:id/color_square`. Tap the labeled parent row instead, whose content description includes its state (for example, `"Holidays, checked"` or `"Holidays, unchecked"`). The drawer remains open after toggling a filter.
- Open `"Settings"`, then `"General"`.
- Read the full UI tree (not interactive-only) to inspect preference values such as `"Start of the week"` (whose current value, e.g., `"Sunday"`, is a non-interactive text node hidden by interactive-only filtering).
- Tapping `"Start of the week"` opens a radio list (`"Saturday"`, `"Sunday"`, `"Monday"`) with `"Cancel"`. Tap `"Cancel"` if only inspecting.
- Press Back twice from General (once to return to Settings, once to return to the main calendar view).

## General safety and permission gates
- Inspect each fresh screen before acting. Match one intended control uniquely and use its current ref and seq (or a unique content description, text, or resource ID selector). Obtain a new snapshot after actions when verifying state or resolving refs.
- Stop on unexpected dialogs, unknown screens, ambiguous controls, or errors. On `stale_ref` during safe navigation, read again and resolve the control once. Never retry `"Save"`.
- Never tap `"Save"` to create or modify an event, never add guests or send invitations, never delete an event, and never leave Settings or calendar visibility toggles permanently altered without explicit user approval.

## Troubleshooting and observed UI quirks
- **Shifting refs and occluded background nodes:** Google Calendar keeps underlying calendar views in the accessibility tree behind the navigation drawer, event editor sheet, and Settings General panel (marked occluded). Switching views or toggling a calendar filter changes the background node count and shifts drawer element refs, while mutating actions invalidate cached snapshot refs (`stale_ref`). Prefer unique content description, visible text, or resource ID selectors over positional refs across actions.
- **Duplicate container and toggle IDs:** Settings General overlays a second `com.google.android.calendar:id/recycler_view` over the main Settings list, and all switches share `com.google.android.calendar:id/switchWidget`. Match by visible row text rather than resource ID alone.
- **Interactive-only snapshots hide status text:** Always use a full snapshot when reading Search empty states or Settings summary values.
- **FAB speed-dial expansion latency:** Expanding `"Create new event or other calendar entries"` can take noticeably longer than ordinary taps; allow the speed-dial overlay to settle before selecting `"Event"`.

## Android 16 real-phone notes (OnePlus Nord CE 4)

Verified on a real OnePlus Nord CE 4 (CPH2613, Android 16) running Google Calendar `2026.48.0-1037621101-release` with `lusor-ai` `0.2.11` over local USB ADB.

- Startup timing: cold `interact-open` took `30829 ms` (`open_ms: 4105`, `read_ms: 24566`, 6 UI tree reads). Wait for the screen to stabilize before issuing follow-up actions.
- Blocking sign-in sync dialog: launch can show a modal dialog with `alertTitle` text `You're not properly signed in` and body starting with `To keep Calendar in sync, fix a problem`. Dismiss it with `button2` (`Not now`). Do not tap `button1` (`Fix the problem`) automatically because it leaves Calendar into account recovery.
- UI capture quirk: `snapshot`, `visible`, and selector `tap` on `res: "button2"` can fail intermittently after about 20 seconds with `uiautomator: could not get idle state`, even when raw `adb shell uiautomator dump` succeeds immediately. Workaround: retry with a fresh `snapshot` or dismiss the modal with `phone.back()`. See issue `https://github.com/lusor-ai/lusor/issues/226` (and Windows binary issue `https://github.com/lusor-ai/phone-cli/issues/52`).
