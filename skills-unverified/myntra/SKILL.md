---
name: myntra
description: Shop on the Myntra Android app. Use to search fashion products, sort and filter results, read product details and ratings, pick an in-stock size, and add an item to the bag while stopping before Place Order.
keywords: [myntra, fashion, shopping, clothes, shoes, sneakers, search, sort, filter, size, bag, cart, india]
platform: android
app_package: com.myntra.android
author: bhargavi-46
---

# Myntra

Myntra is a React Native app. Full snapshots contain hundreds of unlabeled `view` nodes, so use `snapshot -i` to find controls and `read` to see the text labels that `-i` hides. Most controls have stable labels, listed below. Prefer desc or text selector taps over refs.

## Home and search
- The home slideshow auto advances every 5 seconds, which bumps the snapshot `seq`. A ref tap from a home snapshot often fails with `stale_ref`. Tap home controls by label instead.
- Open search with a desc tap on `HPSearchBar`. The search page focuses the input `search_default_search_text_input`, so typing the query with submit goes straight to results. On a product page the search box is labeled `Search in Myntra` instead.
- Bottom navigation buttons: `Home`, `Under ₹999`, `From 30 min`, `Elite Picks`, and `<n>, Bag`. Some home banners are occluded by this bar; do not tap occluded banners.
- The search page lists the user's recent searches. Do not repeat them in reports.

## Results list
- Each card exposes `text_brand`, `text_plp_product_info` (name), `text_mrp`, `text_price` and `text_discount_percentage`. Open a product with a text tap on `<product name>`.
- Each card also has a `touchable_wishlist` heart. Do not tap it unless asked.
- The sticky bottom bar `touchability_Sort`, `touchability_Brand`, `touchability_Size`, `touchability_Color`, `touchability_Filters` covers the second row of cards. Scroll before reading lower cards.

## Sort and filter
- A desc tap on `touchability_Sort` opens a sheet whose rows are only `view_item-0` to `view_item-5` in `snapshot -i`. Run `read` to see labels. The order is not intuitive (`Price - high to low` comes before `Price - low to high`), so tap by text, for example a text tap on `Price - low to high`. The sheet closes by itself. No "sorted by" label appears, so verify by checking that `text_price` values are in order.
- Color, Size and Brand sheets are multi select. Checkboxes are unlabeled; tap the option text. The `apply_filters` (Apply) button appears only after something is ticked, so `read` again after ticking, then a desc tap on `apply_filters`.
- The applied filter shows only as a dot on the bottom bar button, which is not in the accessibility tree. Verify with a screenshot or by reading the results (product titles usually include the colour).
- Colour words in the query already narrow results, so the Color sheet may offer only a few options.

## Product page
- Title is in `title_container`. The price is split across nodes; the node starting `Price details. MRP` holds the full price string. Rating and count are in `ratings_pdp`.
- The sticky footer has two similar IDs: `buy_button` is **Add to Bag**, and `buy_now_button` is **Buy Now**, which goes toward checkout. Never tap `buy_now_button`.
- Cross sell carousels further down the page also show `Add to Bag` buttons for other products. Do not use a text tap on `Add to Bag`; use a desc tap on `buy_button`.

## Choosing a size
- Tapping `buy_button` without a size opens a **Select Size** sheet with buttons `size_select-item-0`, `size_select-item-1`, and so on. The size value is only in child text, so `read` to map index to size. Tap `size_select-item-N` by desc, not by the bare number.
- Sold out sizes look identical to available ones in the tree (no disabled state). Tapping a sold out size silently does nothing, and `buy_done_button` (DONE) then leaves the sheet open. If the sheet is still open after DONE, the size is unavailable; pick another or take a screenshot. A `size_left` hint such as `1 left` marks a size that is in stock.
- After a successful add, the sheet closes and the header `bag` badge count goes up by one. No toast text appears in the tree, so use the badge count as proof. The page also scrolls down to cross sell items with their own `Add to Bag` buttons; do not tap them.

## Bag and safety
- Open the bag with a desc tap on `bag`. The first `read` often shows only the header (`cart_back_button`, `address-selector`, `nav_wishlist_button`). The bag body can take more than 3 seconds to load. Read again every 2 to 3 seconds, up to about 10 seconds, until `Place Order` appears.
- The bag pre-selects every item already in it (for example `7/7 Items Selected`), not only the one just added. Place Order would order all of them. Item checkboxes and remove controls are unlabeled images.
- A "Deals just for you" strip at the top has `add` buttons that add other products. Do not tap them.
- Stop at the bag. Never tap `Place Order`, `buy_now_button`, or any payment step without explicit user approval.
- `address-selector`, the home `Deliver to` line and the results list expose the user's name and full delivery address. Do not read them aloud or repeat them in reports. Do not change the address or tap `location-selector` unless asked.
