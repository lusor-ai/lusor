---
name: messenger
description: Navigate the Facebook Messenger Android app across Chats, People, Notifications, Menu, Message requests, Archive, Search, Settings, and the New message composer while handling obfuscated resource IDs, stale refs from rotating prompts, duplicate Menu selectors, and occluded overlay stacks.
keywords: [messenger, facebook messenger, orca, chats, people, notifications, menu, search, message requests, archive, settings, compose]
platform: android
app_package: com.facebook.orca
author: IrsyadOrchFlow
---

# Facebook Messenger (Android)

Open `app://com.facebook.orca`. Tested on Xiaomi Redmi Note 10 (Android 12, `com.facebook.orca` version `591.1.0.72.94`).

## Privacy and Safety Gates

- Treat all account labels, profile usernames, story names, friend suggestions, message previews, and thread contents as private user data. Do not echo them in replies, logs, or pull requests.
- Stop and ask the user on login, account switch, 2FA, PIN, or end-to-end encrypted chat PIN screens. Never bypass security checks or CAPTCHAs.
- Ask the user for explicit confirmation before sending a message, placing a voice or video call, accepting, deleting, or blocking a message request, adding a friend, or toggling any account or privacy setting.
- Open read-only screens (`Settings`, `Message requests`, `Archive`, `New message` search) freely when requested, and stop strictly before selecting a real recipient or pressing send.

## Obfuscated IDs and Dynamic Screen State

1. Messenger obfuscates resource IDs as `com.facebook.orca:id/(name removed)`. Never target controls by resource ID. Always use visible labels, content descriptions (`desc`), element roles, and fresh snapshot refs.
2. **Rotating prompt causes frequent `stale_ref` errors:** On the `Chats` tab, the Note prompt tile rotates its label automatically every few seconds (for example between `What's up?, Leave a note`, `Post a note..., Leave a note`, `Share a song, Leave a note`, and `Drop a thought, Leave a note`), and the active contacts carousel updates live. Each update increments snapshot `seq`, invalidating cached refs between turns.
3. Prefer exact `desc` selectors read directly from the latest snapshot for stable controls, or take a fresh snapshot immediately before tapping a ref.

## Bottom Tab Bar Navigation

On `591.1.0.72.94`, the bottom bar exposes four tabs with live badge suffixes and inconsistent capitalization:

- Tab 1: `Chats, Tab 1 of 4` (or `Chats, N unread message, Tab 1 of 4`)
- Tab 2: `People tab, Tab 2 of 4` (note lowercase `t`, or `People tab, N new updates, Tab 2 of 4`)
- Tab 3: `Notifications, Tab 3 of 4` (or `Notifications, N new updates, Tab 3 of 4`)
- Tab 4: `Menu Tab, Tab 4 of 4` (note capital `T`, or `Menu Tab, N new update, Tab 4 of 4`)

Rules for switching tabs reliably:

1. Never hardcode a badge count or omit the suffix in an exact `desc` match. Read the full `desc` string from the latest snapshot before tapping (the unread suffix disappears right after visiting the tab).
2. On `Chats`, a hint row reads `Swipe down on the screen to access the All, Unread, and Groups tabs.` Those filter tabs are hidden until a swipe-down gesture reveals them.
3. The floating `Meta AI` button in the lower right can overlap nearby list cards, marking them `[occluded by ...]` in the snapshot. Scroll first before tapping any card flagged as occluded.
4. `Create story` appears twice in the `Chats` header tray. Select by role and position from a fresh snapshot instead of a bare label match.
5. On the `People` tab, top sub-tabs include `N active` (dynamic count prefix), `Friend requests`, `All`, and `Current city`.

## Menu Tab, Duplicate Selectors, and Stacked Layers

1. Top bar contains `QR code tool bar button`. The profile row (`Logged in as, ..., Tap to switch profile`) contains private account details; do not read or echo it unnecessarily.
2. Menu rows append positional suffixes:
   - `Settings, 1 of 1`
   - `Marketplace, 1 of 4`
   - `Communities, 2 of 4`
   - `Message requests, 3 of 4`
   - `Archive, 4 of 4`
   - `Chat with AIs, 2 of 2`
   - `Facebook Plus, 1 of 1`
   - `Facebook Reels, 1 of 2`
3. **Avoid index 0 on `ambiguous_match`:** Tapping `Settings, 1 of 1`, `Message requests, 3 of 4`, or `Archive, 4 of 4` by `desc` can return `ambiguous_match` matching 2 elements because Messenger keeps duplicate layers inside the accessibility tree. Passing index `0` can hit a hidden or underneath layer and open an unintended screen (including an underlying thread). Always inspect the snapshot for occluded markers and pick the non-occluded, topmost matching element (typically the last match, index `1` when 2 elements match).
4. **Overlay tree retention:** Sub-screens such as `Archive` and `Message requests` (`You may know` and `Spam` tabs) keep the underlying `Menu` nodes in the accessibility tree marked `[occluded by ...]`. Filter out occluded nodes when checking the active screen, and exit via the top `Back` button before navigating to another `Menu` item.
5. **Back-stack exit trap:** Pressing hardware `Back` once on the `Menu` tab switches back to `Chats`. Pressing hardware `Back` a second time exits Messenger into the previous app. Prefer tapping the in-app `Back` button on sub-screens and verify `app=com.facebook.orca` in the snapshot afterward.

## Search Flow

1. On `Chats`, `Ask Meta AI or search` is a `button`, not an input field, and can match 2 elements (`ambiguous_match`). Select the non-occluded match to open the search screen.
2. On the search screen, wait briefly for the focused `input` field to settle before typing. If the `input` ref goes stale between turns due to list refreshes, take a fresh snapshot and re-select the focused `input` ref (or type into the currently focused field) and verify the typed text appears.
3. Pressing hardware `Back` once dismisses the soft keyboard while keeping the search screen open. Tap the top-left `Back` button to return cleanly to `Chats`.

## Settings (Read-Only Inspection)

1. From `Menu`, tap the topmost non-occluded `Settings, 1 of 1` entry.
2. Top-level items visible on scroll include `Meta Account. Password, security, personal details, cross-profile experiences, ad preferences`, `Manage accounts`, `Dark mode, System`, and `Active status On`.
3. Do not toggle `Dark mode`, `Active status`, or any account/privacy control unless the user explicitly asked for that change. Return with the in-app `Back` button.

## New Message Composer (Pre-Send Gate)

1. From `Chats`, tap `New message`. The composer displays `Back`, `New message`, a focused recipient `input`, and `Group chat` above suggested contacts.
2. Type a query into the focused `input` to filter recipients. Verify no unintended recipient is selected before continuing.
3. **Stop before sending:** Never tap a real recipient, initiate a call, or tap send without explicit user confirmation. To cancel safely, tap the in-app `Back` button and confirm the snapshot returns to `Chats` (`app=com.facebook.orca`).

## Recovery Checklist

- If a command returns `stale_ref`, take a fresh snapshot, match the control by its current `desc` or non-occluded ref, and retry once.
- If a snapshot shows a different package name after pressing `Back`, reopen `app://com.facebook.orca` before retrying.
- If a popup such as a permission or settings prompt appears unexpectedly (for example showing `Change settings`), dismiss or stop and ask the user before changing any device setting.
