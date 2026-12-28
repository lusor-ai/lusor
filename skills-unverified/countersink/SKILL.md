---
name: countersink
description: Use Countersink on Android to create a named tally with a custom step, add or subtract counts, or resume an interrupted update without counting twice.
keywords: [countersink, tally, counter, increment, decrement, step]
platform: android
app_package: com.superdavelab.countersink
---

# Countersink

Open `app://com.superdavelab.countersink`. On the requested group tab (initially `Counters`), read the card description. The first line is the name, the second is the count, and a hint can follow. Match the full name. If the group, card or value is unclear, refresh and stop if still unsure. Pair each control’s `ref` with the latest state’s `seq`. Refresh after every action.

## Update a tally

1. Read the step from both buttons. `Add 2 to Boxes` and `Take 2 from Boxes` each change Boxes by two. `Add counter` opens the creation form.
2. Calculate the target once from the original count. Stop if already there. If the step cannot reach the target exactly, such as 2 to 3 in steps of 2, leave the tally unchanged and explain why.
3. Tap the named Add or Take button once. Verify the count moved exactly one step in the requested direction and neighboring counts stayed put. Repeat only for the remaining steps. Report the confirmed value.
4. After an interruption, reread the same card. If the expected next value is present, continue toward the original target without repeating that tap. Retry only after a confirmed rejection with the old value still visible. Stop on any unexplained change or uncertain outcome.

## Create only on request

Check the group for an existing match first. Tap `Add counter`. If field labels are missing from the tree, confirm them visually. The form starts with Name, optional Description, Step (initially 1) and optional Goal. Fill Name and any requested step. Verify both fields. After editing Step, the previous Add reference can point to `Cancel`. Find `Add` again and tap once. Confirm one new card at zero with the requested step in its buttons. If unsure, recheck the group without resubmitting.

Leave the requested tally in place. For an authorized test, reverse only confirmed changes with the opposite button and verify the original count. Ask before deleting counters or history.
