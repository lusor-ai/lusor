---
name: temu
description: Browse and search the Temu Android app, read product cards and check cart state. Use when the task involves shopping, product search or price comparison on Temu.
keywords: [temu, shopping, search, cart, deals, product]
platform: android
app_package: com.einnovation.temu
author: apavlik02-blip
---

Open with `phone open com.einnovation.temu`, wait several seconds, then `phone snapshot`. The home feed loads signed out. Product cards expose title, price, sold count, rating and an Add to cart button in the snapshot.

Top category tabs are All, Women, Home, Men, Sports, Industrial and Crafts. Tap them by description, for example `phone tap --desc "Women Tab"`. Do not tap by text "Home": it matches both the top Home tab and the bottom Home button and fails with ambiguous_match.

Bottom tabs are Home, Categories, You and Cart. Tap by text, for example `phone tap --text "Categories"`.

Search entrance is the bar at the top with rotating suggestion text. Tap it by resource id `com.einnovation.temu:id/ll_search_entrance`, not by the suggestion text, which changes.

Traps:

- A rewards promo overlay can cover the home feed on first launch. Its close control is described as "Close button". Tapping it can fail with a uiautomator dump error. Snapshot again and retry, or continue under the overlay since feed rows still appear in the snapshot.
- Categories can show "Oops! Slow connection" with a Try Again button on slow networks. Snapshot, tap Try Again once, and wait before judging the flow failed.
- Cart while signed out opens a sign in sheet instead of the cart. Back does not dismiss it. The close image is described as "close". Tapping it shows a leave confirmation with Continue and Leave. Leave returns to the sign in sheet, and reopening the app resumes the sheet. Stop and ask the user to sign in instead of looping.
- Ask the user before signing in, adding to cart, claiming rewards or buying. Reading prices and browsing needs no account.
