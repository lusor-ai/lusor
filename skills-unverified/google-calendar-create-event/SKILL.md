---
name: google-calendar
description: Create a timed event in the Google Calendar app on Android. Use when the task asks to add an event, meeting or appointment with a title, a date, a start time and an end time, and to check that it was saved on the right day.
keywords: [google calendar, calendar, event, meeting, appointment, schedule, start time, end time, date, add event, create event]
platform: android
app_package: com.google.android.calendar
author: soriano-kimrussel
---

# Google Calendar

## Opening
- Open it with `device_openApp({app: "com.google.android.calendar"})`.
- The home screen shows the month name at the top left, "Search", "Jump to Today" and "Open Tasks" at the top right, and a round "Creation menu" button at the bottom right.
- Before you start, write down the title, the date, and the start and end times with AM or PM, taken from the task's own words.

## Creating an event
Check each step on screen before you take the next one.
1. Tap "Creation menu". Check that "Birthday", "Task" and "Event" appear above it.
2. Tap "Event". Check that the editor opens with an "Add title" field, a "Save" button, and Start and End rows.
3. Type the title into "Add title". Check that the field shows exactly the text you typed.
4. Check that the "Event" chip under the title is the selected one. "Task" and "Birthday" have no end time. If the End row is missing, tap "Event".
5. Leave "All-day" off. If the Start and End rows show no times, "All-day" is on. Tap it once and check that the times come back.
6. Tap the start date. In "Select Date", use "Change to next month" or "Change to previous month" until the right month and year show, tap the day, check the header shows the date you want, then tap "OK". Check that the Start row shows that date. The end date follows it.
7. Tap the start time and set it (see Time picker). Check that the Start row shows the time with the right AM or PM.
8. Tap the end time and set it. Always do this after the start time, because changing the start time moves the end time to keep the same length. Check that the End row shows the time you want and is later than the Start row.

## Time picker
- "Select time" opens as a clock dial. Tap the hour. The dial then switches to minutes in steps of five. Tap the minutes.
- The same number can mean an hour or a minute. Read the two large fields at the top to see which one you are setting.
- Tap "AM" or "PM" every time. The picker keeps the period of the time it opened with.
- For minutes that are not on the dial, tap "Switch to text input mode for the time input." and type into "Minute". The picker opens as a dial again next time.
- Tap "OK", then read the time back from the editor row, not from the picker.

## Before saving
- An end time earlier than the start time is accepted without a message. The only sign is a red start row. Compare the two rows yourself.
- Tell the person the title, date, start time and end time as the editor shows them, and wait for a clear yes before you tap "Save". Saving creates the event on their calendar.
- Never tap "Add people", "View schedules" or "Add video conferencing" unless the task asks. Adding people sends invitations.
- Leave "Does not repeat", the time zone, the notification, the color and the location as they are unless the task names them.
- The close button at the top left and the phone's Back button both ask "Discard this event?". Tap "Keep editing" unless the person asked you to cancel. "Discard" throws the draft away.

## Interruptions
- "Allow Calendar to send you notifications?" can appear right after "Save". The event is already saved. Choosing either button changes a phone permission, so press Back to close it, or ask the person.

## Before reporting
1. Open the day you saved to. In the month view, tap that day's cell, which reads the weekday, the date and an item count.
2. Check that the day view lists the event with the title and the start and end times you set.
3. Report the title, date and times as the screen shows them. The event's label also ends with the calendar's account address. Leave that out of your report.
4. If the event is missing or the times differ, say so. Never tap "Save" a second time to fix it, because that creates a duplicate.
