---
name: line
description: Navigate the LINE app on Android. Use when the task involves notification settings, Keep Memo, finding an official account, or browsing the Sticker Shop.
keywords:
  - line
  - settings
  - notifications
  - keep memo
  - official account
  - stickers
platform: android
app_package: jp.naver.line.android
author: bhaskarbachi
---

# LINE

## Opening
Open with phone_open({app: "jp.naver.line.android"}). The Home tab has a header with "Keep Memo" and "Settings" buttons, a Search bar and service tiles.
Element refs change between screens. Take a fresh snapshot and prefer text or description selectors.

## Running with the lusor-ai CLI
- The first `interact` code turn needs the address `"app://jp.naver.line.android"`. Later turns reuse the session id (see the CLI help).
- `phone.snapshot()` is async: use `return await phone.snapshot()`.
- Swipe with points as objects: `await phone.swipe({x:540,y:1800},{x:540,y:700})` (1080x2340 screen).
- Go back with `await phone.back()`, not `phone.press('back')`.
- In PowerShell, prefer the code option to the direct JSON option to avoid quoting errors.

## Notification settings
1. On Home, tap the button described "Settings button".
2. "Notifications" is below the first screen. Swipe up until it appears.
3. Tap "Notifications". Check that the title reads "Notifications".
Do not change any switch unless asked.

## Keep Memo (own notes)
1. On Home, tap "Keep Memo button".
2. Type into the field "Enter your message".
3. Read the field back. A "Send" button appears. Do not tap it unless asked to send.

## Find an official account
1. On Home, tap the Search bar. Do not use the "Official Accounts" tile: it opens a web view that may show only a loading screen.
2. Type the account name and press Enter.
3. Results may open on a stickers view. Switch to the "Official accounts" tab, using the tab picker or by swiping the category tabs left.
4. Tap the account's title, not the button beside it (that adds the account).
The profile is a web view with little readable text. Use a screenshot to confirm it.
Use phone.back() to go back.

## Sticker Shop
1. On Home, tap "Stickers". The shop is a web view with little or no readable content.
2. It may show "Unable to process your request due to a temporary error". Tap "Retry" once. If the error stays, stop and report it.

## Safety
Ask before sending a message, adding an account, buying or downloading stickers, or changing a setting.
