---
name: blinkit
description: "Navigate and read product data in the Blinkit Android app. Use for searching groceries, comparing prices and pack sizes, and checking delivery ETAs without placing orders."
keywords: [blinkit, grofers, grocery, groceries, delivery, milk, cart, price]
platform: android
app_package: com.grofers.customerapp
---

# Blinkit (Android)

Read-only navigation guide for Blinkit (`com.grofers.customerapp`). Stop before checkout, payment, address changes, or placing orders.

## Core Navigation

- **Bottom navigation bar** (`com.grofers.customerapp:id/bottom_nav_bar`):
  - `Home tab` (uses a Lottie icon)
  - `Order Again tab`
  - `Categories tab`
  - `Print tab`
- **Home screen search bar** (`com.grofers.customerapp:id/z_search_bar`):
  - Input placeholder reads `Search for atta, dal, coke and more`.
  - When scrolled, Blinkit renders a duplicate search bar and category tabs inside `com.grofers.customerapp:id/sticky_header` over `com.grofers.customerapp:id/cw_recycler_view`. Prefer the non-occluded search input.
- **Search results screen**:
  - Top bar includes `Navigate up`, the query input, `Clear all`, and `Voice search button`.
  - Quick tabs (`All`, `Full cream`, `Buffalo`, `Toned`, `Low fat`) and filter chips (`Filters`, `Sort`, `Quantity`, `Brand`, `Fat Profile`) appear under `com.grofers.customerapp:id/sticky_header`.
  - Each product card exposes a full summary label in the format `<Product Name> is available for ₹<price>, <pack size>`.
  - Individual card controls include `uom_bg_view` (pack size), `price_mrp_flow` (price and MRP), `highlight_badges_container` (variant tag), `stepper_container` (`ADD` button), and `View nutritional information`.

## Known Quirks and Traps

- **Lottie animations disrupt `uiautomator dump`**: The Home screen uses Lottie animations (`bottom_clip_lottie_image_view` and the bottom nav `lottie` view). On lower-end Android devices, `uiautomator dump` can return `ERROR: null root node returned by UiTestAutomationBridge`. Disable system animations in Developer Options or retry `snapshot` after the screen settles.
- **Occluded sticky headers and filter chips**: On the Home screen, underlying tabs can be marked `[occluded]` by `sticky_header`. On Search results, quick category tabs and filter chips (`Filters`, `Sort`, `Quantity`, `Brand`, `Fat Profile`) are reported as `[occluded by ...]` behind `cw_recycler_view`.
- **Snapshot ref invalidation**: Calling `tap <ref>` can re-run `uiautomator dump` and return `stale_ref` even when the UI tree is unchanged. Check the fresh snapshot sequence before retrying.
- **Do not tap `ADD` unless requested**: The `stepper_container` `ADD` button mutates cart state immediately without confirmation.
