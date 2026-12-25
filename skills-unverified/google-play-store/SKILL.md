---
name: google-play-store
description: Search for Android applications and retrieve publicly displayed application information from Google Play Store.
keywords: [android, play-store, apps, search, discovery, app-information]
platform: android
app_package: com.android.vending
---

# Google Play Store

## Purpose

Search for Android applications, open matching listings, and extract publicly displayed application information.

## Search for an application

1. Open app://com.android.vending.
2. Capture a fresh UI snapshot.
3. Tap the bottom navigation item labeled Search.
4. Tap Search apps & games.
5. Identify the focused EditText element.
6. Fill the search field with the requested application name using its current ref and sequence.
7. Wait briefly using page.waitForTimeout(2000).
8. Submit the query using page.keyboard.press("Enter").
9. Wait for the results and capture a fresh snapshot.

Search suggestions may lack accessible text labels. Use keyboard submission instead of guessing coordinates.

## Open an application listing

1. Identify the requested application by name and developer.
2. Inspect both visible text and accessibility descriptions.
3. Confirm that exactly one result matches.
4. Tap the matching element using its current ref and sequence.
5. Capture a fresh snapshot and verify the application identity.

If multiple results match, ask the user to clarify.

## Extract application information

Extract the following fields when displayed:

- Application name
- Developer
- Average rating
- Review count
- Application size
- Content rating
- Category and tags
- Short description
- Editors' Choice status
- Installation button state
- Download count

Report unavailable information as not displayed.

## Extended information

Locate the accessibility description Learn more About this app to access additional information.

This navigation has not yet been verified.

## Reliability

- Confirm the foreground app is com.android.vending.
- Capture fresh snapshots before resolving dynamic elements.
- Never reuse stale element references.
- On stale references, refresh the snapshot and retry safe navigation once.
- Use page.waitForTimeout instead of JavaScript setTimeout.
- Stop on unexpected dialogs, authentication requests, or ambiguous results.

## Safety

Do not install, uninstall, update, purchase, or subscribe without explicit authorization.

Do not modify account settings or expose personal account information.

Do not interact with sponsored results unless explicitly requested.

## Tested environment

- Test application: VLC for Android
- Developer: Videolabs
- Emulator: LDPlayer 14.0.27.0
- Android: 14
- Google Play Store: 49.8.20-31
- Lusor CLI: 0.2.5
- Host: Windows PowerShell

## Verified capabilities

- Application launch
- Search navigation
- Dynamic input identification
- Text entry
- Keyboard search submission
- Application listing navigation
- Visible metadata extraction
- Single-session video recording

## Troubleshooting

Search suggestions lacked accessible text labels. Keyboard submission using Enter resolved this issue.

JavaScript setTimeout was unavailable. The supported page.waitForTimeout method resolved the timing issue.

Separate interaction commands sometimes found the emulator launcher instead of Google Play Store. Combining navigation actions into one recorded command successfully completed the tested workflow.

## Known limitations

Download count and extended description extraction remain unverified.

Testing was performed on an Android emulator rather than a physical device.
