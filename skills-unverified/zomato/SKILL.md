---
name: zomato
description: Navigate and automate the Zomato Android app. Use when the task involves browsing food delivery, switching between Delivery and History tabs, searching restaurants or dishes, or checking the cart aerobar.
keywords: [zomato, food, delivery, restaurant, search, cart, order, history]
platform: android
app_package: com.application.zomato
author: beyondmarks-ai
---

Use `phone read --format markdown` instead of `phone snapshot -i` when inspecting Zomato screens. The Delivery feed uses Compose/custom views that leave most interactive nodes unlabeled in `snapshot -i`, while `read` exposes child text labels such as `Delivery`, `History`, and `View Cart`.

## Navigation and Search

1. Open the app with `phone open com.application.zomato`.
2. Switch bottom tabs using `phone tap --text "History"` or `phone tap --text "Delivery"`.
3. To search restaurants or dishes reliably, switch to the `History` tab first if the Delivery home search bar is unlabeled, then target the search input directly by resource ID:
   - `phone tap --res com.application.zomato:id/edittext`
   - `phone type "<query>"`
   - `phone read --format markdown` to inspect matching dishes and restaurants under `com.application.zomato:id/search_recyclerview`.
4. Avoid `phone tap --text "Double tap to open search page"`: that string is exposed as `content-desc` (`desc="Double tap to open search page"`) rather than `text`.

## UI Tree and Aerobar Quirks

- **Auto-rotating aerobar (`stale_ref`):** `com.application.zomato:id/viewpager_aerobar` sits above the bottom navigation bar and rotates between cards (for example, `View Cart` and `How was your food?`) every few seconds. Each rotation increments the snapshot `seq`, causing `tap <ref>` from an earlier snapshot to fail with `error [stale_ref]`. Prefer `--res` or `--text` selectors over bare `<ref>` IDs when the aerobar is visible.
- **Occluded controls:** The aerobar close icon (`com.application.zomato:id/right_icon_container`) and underlying list buttons (such as `Reorder`) are frequently reported `[occluded by ...]` by `com.application.zomato:id/progress_bar` or `com.application.zomato:id/compound_action_container`.
- **Silent unfocused typing:** Calling `phone type "<query>"` before focusing `com.application.zomato:id/edittext` prints `ok: typed text` with a warning and drops the input. Always tap `--res com.application.zomato:id/edittext` first.
- **Cart access:** `phone tap --text "View Cart"` only succeeds while the cart card is active in `viewpager_aerobar`; if the aerobar rotated to a rating prompt, wait or swipe the aerobar before tapping.
- **Safety:** Never proceed past cart inspection to place an order or modify payment/address details unless explicitly instructed by the user.
