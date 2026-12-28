---
name: apple-health
description: Log one body weight in the Apple Health app on iPhone and prove it saved exactly once. Use when the task asks to add, record or check a weight entry in Health, including for a past date or time.
keywords: [health, apple health, weight, body mass, log weight, body measurements, ios, duplicate]
platform: ios
bundle_id: com.apple.Health
author: rohangandotra18
---

# Log one weight in Apple Health

Use only for an explicit request about a weight entry. You need a number and a unit; ask if either is missing. The date and time default to now. Health data is private: report only the entry you were asked about, never other readings.

If a notification or other permission prompt covers the app, stop and ask the user which answer they want. Leave setup offers such as Medical ID alone.

## Open Weight

1. Tap `Browse` (id `UIA.Health.Tab.Browse`). If a detail page is showing, tap the back button (id `BackButton`) until `Health Categories` appears. If Search was left open there is no back button, so tap `Close` (id `UIA.Health.Search.SearchBar.CancelButton`) first.
2. Tap `Body Measurements`. Do not rely on Search: with no weight logged yet it can show an empty page for `Weight`.
3. Open the Weight row. It changes once data exists:
   - No data yet: label `Weight`, id `UIA.Health.Category.NoData.HKQuantityTypeIdentifierBodyMass`, in the list under `No Data Available`.
   - Has data: label such as `Weight, 7:30 AM, 150.5 lbs`, sometimes with `Average`, id `UIA.Health.Snippet.HKQuantityTypeIdentifierBodyMass`, near the top.
   `Body Mass Index` and `Lean Body Mass` are different rows.

## Check before writing

1. On the Weight page, scroll to `Unit` and read its value: `lbs`, `kg` or `st`. If it differs from the requested unit, convert the number and tell the user. Do not change the setting, because it changes how every past entry is shown.
2. Tap `Show All Data`. Each row reads `value, date at time, source`, such as `150.5, Dec 28 at 1:29 AM, Health`. The unit is the heading above the rows. The space before `AM` or `PM` is a narrow one, so normalize whitespace before comparing.
3. If a row already has the requested value, date and time, report it and stop. If the same value is there for that day at another time, ask before adding.
4. Go back to the Weight page.

## Add the entry

1. Tap the plus button by its id, `UIA.Health.BarItem.Add.Button`. Its text reads `Add Data Add Data`, so an exact text match on `Add Data` fails.
2. The form opens over the Weight page, which stays in the tree behind it. Use only the form: `Cancel`, `Add`, `Date Picker`, `Time Picker` and the one text field. The id `UIA.Health.AddData.View` is shared by several of these, so do not tap by it.
3. For another date, tap `Date Picker` and then the full day label, such as `Sunday, December 27`. For another time, tap `Time Picker` and set each wheel to its row, such as `7`, `30`, `AM`. Close each picker by tapping the `Weight` heading, because it covers the value field.
4. Fill the text field with the number only. Check the unit label beside it, the value, the date and the time.
5. Tap `Add` (id `UIA.Health.AddData.Add`) once. With no value the form stays open and nothing is saved.

## Verify

1. Open `Show All Data` again and count the rows with your value, date and time. Exactly one means success.
2. Never verify with the large number on the Weight page. With several entries it is an `AVERAGE` for the period shown, and can be a weight nobody entered.
3. Health accepts exact duplicates without a warning. If the result is unclear, read the list again. Do not tap `Add` again.

## Remove an entry

Ask the user first, even for an entry you just made. In `Show All Data`, swipe that row left and tap the button labeled `trash` inside the same row. It deletes at once, with no confirmation. Swiping also shows `Delete All` at the top left: never tap it. Read the list again and confirm only that row is gone.
