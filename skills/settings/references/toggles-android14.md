# Android 14 Settings: toggle flows

Observed on an Android 14 emulator with phone-cli 0.7.6 and the DEX engine off.

## Rules
- Start clean: force stop `com.android.settings`, then start `android.settings.SETTINGS`.
- A row below the fold, even at the bottom edge ("Display" on the main page), returns `not_found`. Tap it, and if that fails, scroll down by an amount of 0.5, wait 3 s and tap again, up to three times. The scroll amount cannot exceed 1.0.
- Wait 5 s after opening a page.
- Switches and radios have no title of their own. Tap the row title, or select the "Dark theme" switch by its description.

## Flows
- Dark theme: Display, then the switch described "Dark theme".
- Screen timeout: Display, Screen timeout, "5 minutes".
- Airplane mode: Network & internet, "Airplane mode".
- Do Not Disturb: Notifications, Do Not Disturb, "Turn on now".

## Safety
Ask before changing connectivity on a real phone. Airplane mode cuts wireless debugging.
