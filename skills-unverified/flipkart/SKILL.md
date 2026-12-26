
---
name: flipkart
description: Search, filter and compare products in the Flipkart Android app, and read a product page and its reviews. Use for finding or comparing products on Flipkart.
keywords: [flipkart, shopping, search, price, compare, rating, reviews, filter]
platform: android
app_package: com.flipkart.android
author: techykaif
---
# Flipkart: search, filter and read products

Tested on one phone: Android 16, 1080 x 2392, Flipkart 9.18.

## Rules

- Read only. Do not tap Buy now, Add to cart, Notify Me, Add plan, Add address, Select delivery location or Apply on an offer unless the task asks.
- Never enter a pincode, address, OTP or payment detail. Do not report the pincode shown on screen.
- Read the screen again after every action. Refs and positions change.

## Open and search

- `open_app` with `com.flipkart.android`. The app may resume on its last page, so check where you are.
- On Home, the search placeholder rotates, so a saved ref can go stale. Tap the search bar from the latest screen.
- `type` the query without clearing first (the placeholder looks like text), then `key` Enter.

## Read results

- Skip product cards marked `AD` or `Sponsored`.
- A brand banner marked `AD` can hold product cards with no `AD` label of their own. Skip everything inside the banner.
- A card's long description holds name, rating, discount and prices. Cards can show a list price, a selling price and a lower WOW offer price. Say which one you report.

## Filter by price

1. `tap` `Sort & Filter`. Once a filter is on, this button shows only a count, so tap the count button beside Compare.
2. `tap` `Price` by name. The filter list moves between reads.
3. `tap` one range, for example `Rs. 100000 - Rs. 150000`. Ranges are fixed.
4. Check the box is ticked and read the count on `See ... products`. The `Selected Price Range` header did not change after ticking, so do not rely on it.
5. `tap` `See ... products`.

- Results behind the open panel still appear in the screen read. Do not tap them.
- The filter appeared to use the selling price, not the WOW offer price.
- After `Clear All Filters`, read the screen again. The panel may have closed.

## Product page

- `swipe` up to reach price, delivery date, seller and ratings.
- Do not read the price from the `Buy now` button. Its rolling digits are read as `0 1 2 3 ...`. Use the price text near the title.
- A colour swatch that is disabled is the selected one. Switching colour can change price, seller, delivery and stock.
- Price, stock and swatch order can change between visits.

## Reviews

- `swipe` up to `Ratings and reviews`, then open all reviews.
- `Latest` re-orders reviews, although the chip is not reported as selected.
- Do not report reviewer names or places.

## Specifications

- `swipe` up to `All details` (`Features, description and more`) and `tap` it. It expands in place.
- Tabs are `Specifications`, `Warranty` and `Manufacturer info`. The screen read does not say which tab is selected, so check a screenshot.
- Names and values are separate text items. Pair them by row position. `See more` shows extra rows.
- The bottom buy bar can cover rows that the screen read still lists.

## Seller and delivery

- Read the delivery date, `Seller` name and rating, returns and Cash on Delivery from the product page. Do not open `See other sellers`.
- Delivery dates change between visits, so report the one shown now.

## Going back

- Use `key` with keyCode 4, then read the screen.
- On the search screen, the first back only closes the keyboard. Press again to reach Home.
- Ads on the results page can change when you return, so cards move. Find the item again by name.

## When a screen read times out

- Moving content, such as an autoplaying video, can stop the UI dump (about 20 seconds).
- Take a screenshot to see the screen, act from it, then read the screen again. Do not repeat a tap blindly.

## Before answering

- Confirm the filter is on, the item is not an ad, and name the price type you report.
