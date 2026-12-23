---
name: loop-habit-tracker
description: Create a measurable daily habit in Loop Habit Tracker on Android, set today's absolute total, or check it without counting a repeated request twice.
keywords: [loop, uhabits, habit tracker, measurable, daily total, progress]
platform: android
app_package: org.isoron.uhabits
author: tdelen06
---

# Loop Habit Tracker

## Identify the habit

1. Start on **Habits**. Confirm the exact name, unit and intended action. A target is the goal, not today's entry. For "add" or "another", clarify the desired final total before writing. For a read request, never create, edit or save. In the numeric editor, read the value and use Back.
2. Match one visible row by name and unit. A filter, archived habit or truncated name can hide a match. If the list is incomplete, check the filter with permission or ask. Stop on duplicates or a different unit. Never create a second row to fix a mismatch.
3. Create only when explicitly requested and absence is clear. Use **Add habit** (plus), then **Measurable**. On **Create habit**, fill **Name**, **Unit** and **Target**. Check **Every day** and **At least** match the request. Leave reminders off and optional fields alone unless requested. Verify the fields, select **SAVE** once, then confirm one matching row. If the result is uncertain, inspect the list before retrying.

## Record or verify today's total

1. Check the device date against the visible weekday and day above the grid. Use a screenshot if needed. Loop draws day cells as unlabeled views. Do not infer a zero from missing text, assume a column position or reuse an old reference. If the date, row or unit is unclear, stop.
2. Tap the intersection of that row and today's column once. Confirm a numeric editor with **Notes**, a value and **SAVE**. If another screen appears, read it before acting. Do not change gesture preferences. Refresh element references after every transition.
3. Read the numeric value, not the notes field. For a read or an already matching total, leave with Back without saving. If only the keyboard closes, check the editor is still open before using Back again.
4. If the user authorized a replacement, replace the entire number with the requested total. Confirm it before **SAVE**. Preserve notes. Ask before overwriting an unexpected value. Never add the target to the existing number.
5. Verify the same date and row on **Habits**. Reopen the cell to confirm the stored number when the grid is unreadable or the save outcome is uncertain. On a stale reference, refresh and check for an existing change before retrying. If the value still differs, report it and stop.

Return the habit, local date, unit, previous and observed totals, and whether the result was created, updated, unchanged or unverified.
