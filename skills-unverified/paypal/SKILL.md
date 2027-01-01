---
name: paypal
description: Navigate the PayPal Android app to check accounts, online payment preferences, activity, subscriptions, notifications, and settings, and prepare transfer amounts with strict confirmation stops.
keywords: [paypal, payments, finance, balance, send money, request money, activity, subscriptions, notifications, wallet]
platform: android
app_package: com.paypal.android.p2pmobile
author: iamdpsingh
---

# PayPal (Android)

Open `app://com.paypal.android.p2pmobile`. The app renders in Jetpack Compose inside a single activity (`com.paypal.oslo.app.MainActivity`), so window focus does not distinguish screens; always read the screen tree after navigation.

## Compose accessibility rules

- Interactive-only snapshots drop non-clickable child labels on many PayPal controls, leaving bare views, buttons, and inputs (including `Continue`, `Close`, `Search`, `Email or phone number`, `Notifications`, `Scan to pay`, `Back`, `Information`, `Save`, `All`, `Options`, and keypad digits). Read the full screen tree whenever a control appears unlabeled.
- PayPal stacks an unlabeled `Button` sibling over card, pill, and keypad text labels. Ignore occlusion markers attached to visible text labels and target the matching content description or the enclosing clickable row/button ref.
- Select tab bar items, header icons, and keypad keys by content description rather than text. Text selectors fail with not found on `India (IN)`, `Activity, 2 of 4`, `Subscriptions, 3 of 4`, `Settings, 4 of 4`, `Notifications`, `Online payments`, `Send Button 2 of 2`, `All`, `Options`, and keypad digits.
- Ignore hybrid vision contrast boxes on light-theme PayPal screens; the full accessibility tree is cleaner and keeps labeled controls intact.
- Screen recomposition and soft keyboard animations can invalidate snapshot refs between reads. Re-read the screen and use a fresh ref whenever a stale ref error appears.

## Signed-out entry

- The entry screen shows a country spinner (`<Country> (<ISO>)`), an email or phone input, and a `Continue` button. There are no separate Sign Up, Help, or Legal links below the fold on this screen.
- To change region, open the spinner by content description, type into the `Search` input by ref, and tap the matching country row ref (not by plain text, which can match the text inside the focused `Search` box instead of the result row).
- Empty submission shows `Enter a valid email or number to continue.`; malformed text shows `Enter a valid email to continue.`.
- Stop and ask the user to sign in directly on the device for any password, OTP, passkey, or identity verification step.

## Signed-in navigation

- The bottom pill switcher switches between `Me Button 1 of 2` and `Send Button 2 of 2`, plus `Scan to pay` (camera QR).
- Under `Me`, four tabs are available by content description: `Accounts, 1 of 4`, `Activity, 2 of 4`, `Subscriptions, 3 of 4`, and `Settings, 4 of 4`. Switch back with `Accounts, 1 of 4` rather than pressing Back from a root tab, because Back on a root tab exits PayPal to the launcher.

## Accounts and payment preferences

- `Accounts` shows the PayPal balance card, `Link your bank account`, `Add bank or card`, `Online payments Select a payment method`, and `Linked businesses`.
- Open `Online payments` using a fresh ref from the screen tree (text selection fails). On `Online payments`, read the full screen tree to find `Back`, `Information`, the preferred payment method, `Add a way to pay`, and `Save`.
- Open `Information` from the button beside its label, read the sheet, and press Back once to return to `Online payments`. Do not tap `Save` unless the user explicitly asks to change the default payment method.

## Activity and subscriptions

- Switch to `Activity, 2 of 4` or `Subscriptions, 3 of 4` by content description and read the full screen tree to see empty-state messages or entries. Interactive-only snapshots can briefly omit sibling tabs right after switching.
- Return to `Accounts, 1 of 4` by tapping its tab content description.

## Notifications

- Open `Notifications` by content description. Wait briefly if a loading placeholder (`Default icon`) appears before rows render.
- The `All` label is a header indicator, not a dismissable popup menu; pressing Back after tapping it closes the whole `Notifications` screen.
- Every row has an identical `Options` content description. Select a specific row using index zero (or its fresh ref from the full tree) to open `Manage notification` (`Mark as read`, `Delete this notification`).
- Close sheets with `Dismiss` or `Close` rather than repeated Back presses, because Back can close both the sheet and `Notifications` and return straight to `Accounts` (a second Back exits the app). Do not mark read or delete notifications without user approval.

## Send and request (transfer screen)

- Open `Send Button 2 of 2` by content description. Top tabs are `Transfer, 1 of 3`, `Contacts, 2 of 3`, and `More, 3 of 3`.
- Enter amounts on the `Amount input keyboard` by content description (`Number 0` through `Number 9`, and `Decimal point`). Confirm both the currency label (`USD`) and the input value after entering digits.
- The bottom action buttons are `Request` and `Send`. Always stop before tapping either action button and ask the user for explicit confirmation of the recipient, currency, and amount.

## Safety and permission gates

- Stop and ask the user before signing in, entering credentials or OTP codes, completing identity verification, submitting or confirming any `Send` or `Request` transfer, linking or removing banks or cards, saving payment preference changes, deleting notifications, changing account settings, or logging out.
- Never attempt to bypass CAPTCHAs, 2FA, biometric prompts, or device security controls.
- Keep personal names, emails, phone numbers, handles, balances, masked card or bank digits, and transaction details out of logs and saved files.
