# Android quirks: Google Maps

Observed with phone-cli 0.7.5 on Android Emulator (Medium_Phone_API_35, Android 15 / API 35) and on a real Samsung Galaxy A13 (SM-A135F, Android 14, Google Maps 26.50.01.1037654286).

## 1. Search results occlusion

After a search, the results bottom sheet over the map is reported as occluded. In `phone snapshot -i` output the results container and cards show `[occluded by eNNN]`, and the place names and ratings inside the cards are often missing from the UI tree entirely. `phone tap` with the text selector then fails with `not_found` even though the card is visible on screen. The same occlusion marks appear on the place sheet after opening a result; taps by ref still reach the place sheet controls.

**Workaround:** Take a `phone screenshot` and tap the visible result card by coordinates, or tap "View map" when the results sheet offers it to reveal map pins and tap a pin. Do not rely on the result card text being present in the snapshot.

Example from the real-phone run:
- Searched "coffee shop" then results sheet occluded by e99, tapping by text for "Grapi" returned `not_found`
- Tapped the visible first card at its screen position then Grapi place sheet opened
- Place sheet showed refs occluded by e161, the "Directions to Grapi..." ref still opened directions

## 2. Save-to-lists requires sign-in

On a signed-out device, tapping "Save [place] to lists" on a place sheet opens an "Add account" dialog with "Cancel" as the only non-account option. The save does not proceed without a Google account. On a signed-in device Save opens the list picker instead, so do not tap Save unless the task asks to save.

**Workaround:** Tap "Cancel" on the Add account dialog. Do not sign in unless the task explicitly asks for it. If the task needs saving, stop and ask the person.

Example from the emulator evaluation:
- Opened Empire State Building place sheet → tapped "Save Empire State Building to lists" → "Add account" dialog appeared → tapped Cancel → aborted save per rules.

## 3. Directions sign-in nag (non-blocking)

On a signed-out device, the directions screen may show an occluded "Sign in" button (e.g. `[occluded by e77]`). It does not block viewing routes, travel modes, or distances. Ignore it unless the task needs saved route options or account-linked features.
