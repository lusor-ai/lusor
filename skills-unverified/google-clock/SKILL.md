---
name: google-clock
description: Inspect alarms, local time, timers and the stopwatch in Google Clock on Android in English or Turkish. Ask before changing anything.
keywords: [google clock, alarm, saat, timer, stopwatch, kronometre]
platform: android
app_package: com.google.android.deskclock
author: RizgarOzan
---

# Google Clock

Open Google Clock and take a phone snapshot. Check for `com.google.android.deskclock`. Use the bottom navigation label below, then take another snapshot. Match the selected tab and its content before reporting a result. If a title and a tab share a label, target the navigation element by its current reference. If the tab is already selected, read it directly.

Use the exact visible spelling, including punctuation. Older phone-cli versions can miss Turkish dotted İ and dotless ı in case insensitive matches. For example, retry `iptal` as the visible `İptal` only if cancellation was approved. See [phone-cli PR 126](https://github.com/lusor-ai/phone-cli/pull/126). If a selector fails, refresh the snapshot and check the target again. A button label may be an accessibility description. Use the description selector when appropriate. If a tab is selected but its content is missing, wait for the transition and take another snapshot. Never guess from coordinates.

Ask for confirmation immediately before any change. State the target and action. If anything is ambiguous, stop and ask. After an approved change, verify the result in a fresh snapshot. Never repeat an uncertain action.

## Alarm (both languages)

Read the requested row's time, repeat days and switch state. A listed alarm may be off. Report unknown if the switch state is missing. To create an alarm, confirm the time, AM or PM and days before tapping Add alarm (Alarm ekle). Check the hour and minutes in the picker and verify AM or PM if shown. Ask before saving with OK (Tamam). Check the new time in the list or its switch description. If the user wants to discard the draft, confirm Cancel (İptal) and verify the original list. To delete, expand the matching row if needed, ask specifically before Delete (Sil) and verify that the row disappears. Ask before toggling an alarm too.

## Clock (Saat)

Read the local time and date together. For a city comparison, use the named rows and include any day difference. If a city is missing, ask before using Add city (Şehir ekleyin). Match the country before selecting the city.

## Timer (Zamanl.)

Distinguish the duration keypad from an active countdown. On the Turkish keypad, read the full accessibility description because both hours and seconds can appear as s. Read the remaining time and available control for the requested timer. To start one, confirm the duration before entering it, check hours, minutes and seconds, then ask before tapping Start (Başlat). Take two snapshots a moment apart. The display can change from 1:00 to seconds alone. Check the descriptions for a decrease and look for Pause (Duraklat). Ask before pausing, resuming or removing a timer. A running countdown can invalidate a reference between snapshots. For an approved removal, verify the target again and use the unique Delete (Sil) description. If this was the only timer, verify the keypad shows zero hours, minutes and seconds. Otherwise check that only the requested timer disappeared.

## Stopwatch (Kronometre)

Read the elapsed time and main button together. Start (Başlat) indicates readiness, Pause (Duraklat) indicates a running stopwatch and Resume (Devam ettir) indicates a paused one. If either field is missing, report the state as unverified. Never press a control to test the state. Ask before starting, pausing, resuming, recording a lap or resetting.
