---
name: fud-ai
description: Log meals and read calories and macros in the Fud AI Android calorie tracker. Use when the task involves adding a food by hand or from a description, checking what was eaten or how many calories are left on a day, or correcting or deleting a diary entry.
keywords: [fud ai, calorie, calories, meal, food, diary, macros, protein, nutrition]
platform: android
app_package: com.apoorvdarshan.calorietracker
author: apoorvdarshan
---

# Fud AI

Open it by package: `app://com.apoorvdarshan.calorietracker`. No account is needed. If the welcome or setup screens appear, stop and ask: they set the user's body data, goals and AI consent.

## Check the day first
- The title at the top left of Home is the open day: `Today` or a date such as `Thu, Dec 24`. The app reopens on the last day viewed, so read the title before logging or reporting.
- To change day, tap its number in the week strip, or `Date` for older days. Read the title again. New meals go to the open day.

## Read a day
- Calories eaten are the large number under `CALORIES`. The goal and what is left are on the line below it.
- `View More` opens every nutrient. A dash means the value is unknown, not zero. `Done` closes it.
- Meals are grouped by type. Scroll before saying a meal is missing.

## Log a meal with known numbers
Uses no AI scan.
1. Look for the same meal on that day first. If it is there, ask before adding it again.
2. Tap `Add food`, `Describe Meal`, `Manual Entry`.
3. Fill the name, then `Calories`, `Protein (g)`, `Carbs (g)`, `Fat (g)` and `Fiber (g)`. The fields have no id, and a label disappears once its field has a value. Read the screen after each fill and check values by order: name, calories, protein, carbs, fat, fiber.
4. An empty macro is saved as 0. Tell the user which ones you left out.
5. `Meal Type` is preset from the clock, so a lunch logged at night says `Snack`. Tap it and choose the right one.
6. Tap `Save`.

## Log a meal from a description
Each analysis uses an AI scan. The free plan has 3 in total, so ask first unless the user requested it.
1. Tap `Add food`, `Describe Meal`, `Text Input`.
2. Type the meal, then read the field back before `Analyze`. On a slow phone the end of a long text can be missing even though typing reported ok. If so, clear the field and type it in pieces of about 10 characters.
3. Wait for `Review Food`. Nothing is saved yet. Check name, quantity and calories. `Meal Type`, `Date` and `Time` are further down.
4. Tap `Log` to save. `Cancel` discards the result, and the scan may still count.

## Correct or delete
- Tap a meal to open `Edit Food`. Changing `Quantity` scales the calories and macros. Tap `Save`. Do not tap `Estimate Missing Nutrients` unless asked, because it uses an AI scan.
- Swiping a meal left opens `Delete Food Log?`. Swiping right changes its favorite mark. Never swipe sideways on a meal to scroll. Tap `Delete` only when the user asked to delete that meal.

## Before finishing
After saving, find the meal under the right day and meal type, and check that the day's calories changed by the expected amount. If the save is unclear, look for the meal before trying again, so it is not logged twice.

If a plans page appears, tap `Close`. Never buy a plan. Report estimates as estimates, and give no medical advice.
