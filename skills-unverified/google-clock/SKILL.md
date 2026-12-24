---
name: google-clock
description: Use Google Clock on Android to set and manage alarms and timers, and access the stopwatch.
keywords: [google clock, clock, alarm, timer, stopwatch, android]
platform: android
app_package: com.google.android.deskclock
author: YYY1536
---

# Google Clock for Android

Use the bottom navigation tabs to access Alarm, Clock, Timer, Stopwatch, and Bedtime.

## Alarms

- Open the Alarm tab to view existing alarms.
- Select Add alarm to open the time picker.
- The time picker initially uses a clock face. Select an hour, then select the minute when the picker advances to minute selection.
- Check the displayed time before confirming.
- Cancel exits without saving the new alarm.
- Ask the user to confirm the intended time and recurrence before saving an alarm.
- Do not modify or delete existing alarms without explicit user permission.

## Timers

- Open the Timer tab.
- Enter the duration using the numeric keypad. Enter digits and inspect the displayed hours, minutes, and seconds before starting.
- Use Backspace to remove the most recently entered digit.
- The Start control appears when the duration is nonzero.
- Ask the user before starting the timer.
- When the timer reaches zero, it can alert and display overtime while continuing to run.
- Use the timer's stop control when the user asks to stop it. Verify the resulting screen before reporting completion.

## Stopwatch

- Open the Stopwatch tab.
- Select Start to begin timing.
- Select Pause to pause the stopwatch.
- Confirm the displayed state after each action. If the screen changes too quickly for automation to capture, take a fresh snapshot or recover the app before continuing.

## Reliable interaction

- Take a fresh UI snapshot after navigating to another screen.
- Use visible labels and accessibility descriptions to identify controls.
- UI references are tied to a particular snapshot. Do not reuse old references after navigation or a new snapshot.
- Prefer visible text selectors. If a control has no usable text, identify it from the latest snapshot and use its current reference.
- Verify the displayed time or timer state before completing a task.
- Ask for confirmation before creating alarms, starting timers, or changing or deleting existing alarms.
