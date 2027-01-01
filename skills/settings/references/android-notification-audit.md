# Check notification history, bubbles and lock screen visibility

Tested in English on a Pixel 6 Android 15 emulator with Settings 15. Start on the main Settings list. Use a full tree snapshot after each navigation. The interactive snapshot included each row name but omitted the values below Bubbles and Notifications on lock screen.

Open Notifications. Confirm the page contains Notification history and Bubbles. Avoid the similarly named Notification read, reply & control row. If a tree dump fails, read again before acting. The previous tap might have worked. Stop if the screen cannot be identified.

## Is notification history enabled?

The row says “Show recent and snoozed notifications” even when history is off. Open Notification history and locate Use notification history. On the tested device the switch lacked a checked marker and the page explicitly said “Notification history turned off”. Prefer this corroborated result over inferring off from a missing marker. If the state is unclear, report uncertainty. Avoid reading or copying notification contents. Press Back once.

## Can conversations appear as bubbles?

Read the summary directly below Bubbles in a fresh full snapshot. “On / Conversations can appear as floating icons” confirms global permission. It does not guarantee that any particular conversation will bubble. If missing or ambiguous, open Bubbles, check the switch next to Allow apps to show bubbles and return with Back. Never tap the switch to inspect it.

## Which notification categories appear on the lock screen?

Read the summary for Notifications on lock screen. To verify the selected policy, open that exact row and look for three choices. In the tested dialog the checked marker was on the option text itself. “Hide silent conversations and notifications” was selected. Do not infer the selection from position or assume this determines whether sensitive content is visible. If the summary disagrees with the selection, report both. Dismiss with Back without choosing an option.

Verify the Notifications list has returned. Report only the three policy values. Do not change settings during this audit.
