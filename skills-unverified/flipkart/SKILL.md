---
name: flipkart
description: Search and compare products in the Flipkart Android app, and read product pages, variants, specifications, seller and delivery info, and reviews. Use for read-only product lookup on Flipkart.
keywords: [flipkart, shopping, search, price, compare, variants, specifications, seller, delivery, rating, reviews]
platform: android
app_package: com.flipkart.android
author: techykaif
---
# Flipkart: search and read products

Tested on one phone: Android 16, 1080 x 2392, Flipkart 9.18.

## Rules

- This is a read-only skill. Never tap Buy now, Add to cart, Notify Me, Add plan, Add address, Select delivery location, See other sellers, Apply on an offer, wishlist, share, payment, account settings, or review submission, voting, and reporting controls. These workflows are outside this skill's scope, even when requested. If asked for any of them, decline and explain they are outside scope.
- Never enter a pincode, address, OTP, or payment detail. Do not report displayed pincodes or reviewer names and locations.
- Read the screen again after every action and scroll. Element refs and positions change, and controls lack useful resource IDs.

## Open and search

- `open_app` with `com.flipkart.android`. The app may resume on its last screen, so read the screen before navigating.
- On Home, the search placeholder rotates and can invalidate a saved ref between turns. Tap the search bar from the latest screen.
- `type` the query without clearing first (the rotating hint appears as text), then `key` Enter.

## Read results

- Search Results cards expose `AD` in both the parent description prefix and a child text item when sponsored. Organic cards omit `AD`. Skip sponsored cards when organic results are requested.
- Visual titles may be truncated while the parent description holds the full title, rating, discount, MRP, selling price, and delivery estimate. Say which price you report.
- `Assured`, rating stars, and discount arrows are visual only and missing from the UI tree.
- Scroll the main vertical results list separately from the horizontal filter and brand carousels. Scrolling collapses the top filter bar and invalidates refs.

## Product page and variants

- `swipe` up to reach price, bank offer, delivery estimate, seller, specifications, and ratings.
- Do not read the price from the `Buy now` button. Its rolling digits expose placeholder text (`0 1 2 3 ...` or mismatched digits). Use the price text near the title, and distinguish selling price, MRP, and bank-offer price (`Buy at ...`).
- Colour swatches omit colour names and always report `selected: false` in the UI tree. Never assume a disabled swatch means selected. Read the `Selected Color:` text when available and cross-check the screenshot and visual selection border.
- Switching colour can change price, bank-offer price, seller, delivery estimate, stock status, hero image, and the bottom CTA (`Add to cart` / `Buy now` vs `Notify Me`). Swatch order, stock, and prices can change between visits.

## Reviews

- `swipe` up to `Ratings and reviews`, then open `Show all reviews`.
- `All Reviews` lists the star rating distribution and sort chips (`Most Helpful`, `Latest`, `Positive`, `Negative`). The numeric overall rating is omitted at the top left of `All Reviews`; read it from the product page.
- `Latest` visually highlights the chip and re-orders reviews, but all sort chips still report `selected: false` in the UI tree.
- Thumbs-up, thumbs-down, and overflow menu controls are inconsistently labelled. Do not tap vote, report, write-review, or rating submission controls.

## Specifications

- `swipe` up to `All details` (`Features, description and more`) and `tap` it. It expands inline with `Specifications`, `Warranty`, and `Manufacturer info` tabs.
- All tabs report `selected: false` in the UI tree, so inspect a screenshot to confirm which tab is active.
- Names and values are ungrouped sibling text items paired by row position. `See more` reveals extra rows.
- The sticky bottom CTA bar can cover visible rows that still appear in the UI tree.

## Seller and delivery

- Read `Delivery by ...`, `Seller` name and rating, returns, `Cash on Delivery`, and `Flipkart Assured` directly from the product page.
- Do not tap `Select delivery location` or `See other sellers`.
- Delivery dates and sellers can change between visits and across variants. Out-of-stock variants omit the delivery estimate.
- `Seller` may clip behind the top status bar visually while remaining readable in the UI tree. Never report the displayed pincode.

## Going back

- Use `key` with keyCode 4 (or `back`), then read the screen again.
- On the Search screen with the soft keyboard open, the first Back only closes the keyboard. Press Back again to reach Home.
- Returning from `All Reviews` to the product page can scroll slightly upward.
- Returning from the product page to Search Results keeps the top scroll position, but sponsored `AD` cards may rotate and shift layout positions. Re-resolve items by name or description.

## Timing and recovery

- Moving content, such as an autoplaying `Top influencer picks` video, can stall UI-tree reads for about 20 seconds.
- When a read or tap times out, take a screenshot to verify the current screen. Act from the screenshot only when the target is safe and unambiguous, then read the screen again.
- Do not reuse stale refs or repeat a tap blindly after a timeout or `stale_ref` error.

## Before answering

- Confirm the item is not an ad when organic results were requested, and name the price type you report (selling price, MRP, or bank-offer price).
- If the user asked for filtering, note that applying filters is outside this skill's tested scope.
- State the selected variant and stock status if checked, and verify no pincode, address, or reviewer personal data appears in the reply.
