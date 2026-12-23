---
name: google-clock
description: Create, check and delete named alarms, and run timers and the stopwatch, in the Google Clock app on Android. Use when the task asks to set an alarm for a time with a name, confirm an alarm exists, start or pause a timer, or time something with the stopwatch.
keywords: [clock, alarm, alarm name, label, timer, stopwatch, wake up, android]
platform: android
app_package: com.google.android.deskclock
author: amrmhassan
---

# Google Clock (Android)

The bottom bar has five tabs: Alarms, World Clock, Timers, Stopwatch and Bedtime. Tap a tab by its description. The tabs report no selected state; the open tab's name is in the page title, and its bar label is the only one with id `navigation_bar_item_large_label_view`. The app can open on World Clock. Leave Bedtime alone unless the task asks for it.

The tree reports no checked state for switches, radio buttons or checkboxes in this app. Read state from descriptions and texts instead, as below.

## Alarms: create an alarm with a name

1. Open Alarms and note every alarm card, so you can show at the end that only yours changed. Each card's description holds its state, such as "Alarm Monday to Friday 8:30 AM Alarm is currently disabled." If a card with the requested time and name is already enabled, report that and stop. If the task only asks whether an alarm exists, answer from the list and stop.
2. Tap Add alarm (the floating button). A "Select time" dialog opens on a clock dial, preset to the next hour. Tap "Switch to text input mode for the time input" and type the time instead of using the dial.
3. Only the focused field is an EditText. Fill the hour EditText with `clear`. Then tap the Minute field and read the tree again: the keyboard opens and moves the dialog up, so refs read before that are stale. Fill the new EditText with the minutes.
4. Tap AM or PM even if it looks selected, because neither reports its state. Tap OK.
5. The list re-sorts by time and the new card is enabled, named "Alarm", with "Tomorrow" or its day under it. Read the tree again before the next tap; old refs fail as stale.
6. To name it, tap the card's day text (such as "Tomorrow") or its name. An editor screen opens with the time and Edit, day checkboxes (descriptions Sunday to Saturday), Alarm name, Sound, Vibrate, Routines, Delete and Save. Tap a day only when the task asks for a repeating alarm.
7. Tap Alarm name. It turns into an EditText (`alarm_label_edit`) holding "Alarm". Fill it with `clear` and the requested name, then tap Save.
8. Confirm in the list a card whose description reads "Alarm <name>." with the requested time and "Alarm is currently enabled.", and that every other card is unchanged.

## Deleting an alarm

- Ask the user before deleting any alarm, including one you created, unless the task asked for that deletion.
- Open the card by its day text or name, and check that the editor shows the right time and Alarm name. Tap Delete. It deletes at once with no confirmation and returns to the list. Read the list again and confirm only that card is gone.

## Timers

1. Open Timers. The setup screen shows hours, minutes and seconds, the presets 1m, 5m, 10m and 15m, a keypad and Start.
2. A preset starts a timer immediately (description "Start 1 minute timer"). Use one only when the task wants that exact length started now.
3. For any other length, tap the keypad digits. They fill from the right: 1, 3, 0 gives 00:01:30. Check `minute_text` and `second_text`, then tap Start.
4. While a timer runs, reading the tree usually fails with "The operation was aborted", because the screen never goes idle. Each failed read costs about 10 seconds, so a short timer can finish while you retry. Take a screenshot instead: the card shows the time left with a pause icon just below it. Tap that icon right away; with no tree, a coordinate tap from the screenshot is the only way.
5. Once paused, the tree reads again. `timer_text` shows the time left (description such as "2 seconds remaining") and the play/pause button's description starts with "Start", which means paused.
6. The card's close button (description "Delete 1 minute 30 seconds timer") removes the timer at once, without confirmation. Do not remove timers you did not create without asking.

## Stopwatch

- Start is one large button. After you tap it, the same place shows Stop, with Reset and Lap below. The tree cannot be read while it runs, as with timers, so use a screenshot and tap Stop where Start was.
- After Stop the tree reads again: `stopwatch_time_text` shows the elapsed time (such as "00:34.87") and Start and Reset are back. Report the time before tapping Reset.
