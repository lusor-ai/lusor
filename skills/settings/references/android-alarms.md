# Check missed alarms and reminders on Android

Tested in English on an Android 15 emulator with Settings 15. Start at the Settings home screen and choose the check that answers the question. None of these checks proves that an alarm was scheduled or sounded.

Use a full tree read after each action. Verify `com.android.settings` and the page heading before using a fresh ref and its sequence. On a stale ref, read again and resolve the intended navigation row once. Stop if the page or target is ambiguous. Leave switches and sliders alone. Ask before making any change.

## Can an app show a full-screen alert while locked?

1. Open Apps > All apps and choose the named app. This avoids the Most recent filter in Notifications > App notifications, where an app with no recent alerts can be missing. In that list the app label and its switch can share a name. Only the label opens details.
2. Verify the app name and App info. Open the Notifications row. On Clock, two text nodes said Notifications. One was the title above a weekly count. The other was a summary under Permissions. Use the title with the count, or stop if you cannot distinguish them.
3. Read All Clock notifications (substitute the app name) and Allow full-screen notifications separately. Pair each label with the checked switch in its own row. The message that the app has not posted any notifications can appear even with both switches on. If the full-screen row is missing, report it as unknown.

## Can the app schedule alarms and reminders?

1. Open Apps > Special app access. Scroll down to Alarms & reminders. Stop scrolling when the last visible rows repeat. Full-screen notifications is a separate entry on this page.
2. Read the status directly below the requested app. If absent, check More options > Show system when available and search the expanded list. Clock was absent from both lists here. Report an unlisted app as unknown.
3. Open the named app and verify its name and the Alarms & reminders heading. Find Allow setting alarms and reminders. On Maps, the enclosing `android.view.View` carried `checked` and appeared before the label. A switch-only search misses it. Match the checked container whose bounds enclose the label. Require agreement with the list status. If they disagree or the state is missing, reread and report uncertainty if unresolved.

## Would Do Not Disturb silence reminders but allow alarms?

1. Open Sound & vibration. Record the current Do Not Disturb status, then open its row without pressing Turn on now or Turn off now.
2. Open Alarms & other interruptions even if the summary mentions alarms. The Apps summary describes a different exception.
3. Match Alarms, Reminders and Calendar events to the switches aligned with their respective rows. The switches share the same resource ID. Report the current mode separately from what would interrupt it when enabled. For example, with the mode off, a disabled Reminders exception cannot by itself explain a missed reminder now.
