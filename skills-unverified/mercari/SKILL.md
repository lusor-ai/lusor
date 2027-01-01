---
name: mercari
description: Search, filter, sort and compare listings, read listing details and shipping, and check sold prices in the Mercari Android app. Use when the task involves finding or pricing second-hand items on Mercari. Stops before carts, offers, messages and purchases.
keywords: [mercari, resale, secondhand, used, listing, sold, price, shipping, seller, shopping]
platform: android
app_package: com.mercariapp.mercari
---

# Mercari

Use this skill to search, filter, compare and price listings. It was tested signed in on the US app; signed-out behaviour is untested.

## Ask first
- Ask the user before `Add to cart`, `Buy now`, `Make offer`, `Message`, `Like`, following a seller, saving a search, selling, or any checkout step. Likes and offers can notify a real seller.
- Decline the `Save this search` popup with `No thanks`. It sometimes covers the first results after a search. Leave the save search switch above the results off.
- Do not open `Inbox`, `Profile` or the cart unless the task needs them. Stop if a login, code or CAPTCHA appears.

## Tapping and reading
- Tap by content description with the full label, for example `Open filter menu`. Most labels are descriptions, so a text selector often returns `not_found`. Refs go stale quickly on Home because the feed keeps reloading.
- A tap that reports ok may have done nothing. Read the screen after each tap, and confirm a listing opened (look for the `itemDetailScreen` ids) before pressing back. Extra back presses leave the app. Do not chain key presses or back after a tap that might fail.
- Card labels read `title, price`, or `title, discount percent, price`. A card cut off at the bottom reads `title, Like` with no price. Scroll it fully into view before tapping, so you do not hit the heart. A card cut off at the top can lose `SOLD` or the discount from its label, so take a fresh snapshot if a full label stops matching. Different listings can share the same title and price; tap those by a fresh ref or by index.
- With a filter sheet open, the snapshot marks the sheet's own rows as occluded and also lists the results behind it. Ignore that flag on the sheet, and only use controls that belong to the sheet.
- `Back` can match twice while a sheet is open. Use index 0 for the sheet.

## Search
1. Tap `Search for anything` and check that it is focused before typing. Text typed without focus can lose its first word. Clear the field first, because it can still hold the previous query.
2. Submit, or pick a suggestion, then handle the save popup.
3. Results mix in other models, accessories, parts, empty cases and broken units. Check every title for the exact model and for words such as case, case only, cable, pads, parts, repair or untested. Open a vague title only if its price makes it a candidate.
4. The real results end at the text `Items related to:`. Everything after it is a recommendation that ignores your filters, so stop there.

## Moving through results
- **Work downward only.** Scrolling back up a long list often reports ok without moving. Read each screen once, open a good candidate as soon as it is fully visible, then press back; the list keeps its place.
- **Know when to stop.** With `Lowest price` set, the first listing that meets every requirement the user gave is the cheapest by item price. Open at most about ten candidates, then report the best one and what you did not check. Do not open the same listing twice; note its details the first time.
- If the first card is the same after two scrolls up, stop trying. To restart from the top, scroll up a little until `Open filter menu` shows, then change a filter value such as the minimum price. Applying unchanged filters does not reset the list, and submitting the search again can clear the filters.

## Filters
Tap `Open filter menu`. If it is missing, scroll up a little to bring the header back. Set filters in this order:
1. **Status first.** The default is `Any`, which can include sold items. Tap `For sale` or `Sold`. Once other filters are set, a row of chips pushes Status down behind `Show results`, and taps on it do nothing. If that happens, swipe up inside the sheet, then tap.
2. **Condition.** Several can be selected. `Poor` includes for-parts items, so for a working item choose from `New`, `Like new`, `Good` and `Fair`. Sellers mislabel, so still read the description.
3. **Brands.** Use the `Search brands` field and choose the exact brand; similar names are separate entries.
4. **Price.** Use a preset, or type the custom range: type `Min`, press enter, type `Max`, press enter. Without enter, the keyboard leaves `Max` behind `Show results`, so typing the maximum closes the sheet and applies only the minimum. Once set, the fields are labelled with their values instead of `Min` and `Max`, so target them by a fresh ref and clear them first, or choose `Any` and enter both again. Press enter only while a price field is focused, because focus can land on a `Like` button behind the sheet.
5. **Sort by.** Options are `Best match`, `Newest`, `Highest price`, `Lowest price` and `Recently sold`. `Lowest price` lists cables, cases and parts first, so also set a minimum of about a third of the item's usual used price. If the task asks for the cheapest, lower the minimum once at the end and check that nothing suitable was hidden.

Use the sheet's `Back` to return to the main filter list. Row labels include the current value, for example `Condition, Any` or `Price, $20 - $50`, and Status chips read `For sale, For sale`. Before tapping `Show results`, read back each row and check which Status chip is selected. A new search from Home starts with filters cleared.

## Listing details
- The top shows title, condition, brand and price. Scroll for Details, Description, seller rating with its count, and then Delivery with shipping cost and ship-from location.
- Delivery comes after the seller section. Long descriptions and bundle offers push it down, so keep scrolling in short steps until `Shipping` shows a price. Do not go back before you have it.
- Report item price and shipping separately, then the sum. Tax and fees are not included.
- Read the description for faults and missing parts, and tell the user when a listing excludes the case, cable or other accessories. Note a seller cancellation rate if one is shown, and the `Posted` date, because listings that are years old can still show as for sale.
- `Add to cart` starts a purchase and `Make offer` starts an offer. Some listings show only `Make offer`. Stop before either.

## Sold prices
- Set Status to `Sold` and sort by `Recently sold`. Sold cards include `SOLD` in the label.
- Collect five to ten sold prices for the exact model from the result cards while scrolling down. Exclude parts, accessories, bundles and new units.
- Open three to check condition: the lowest, the highest and one near the median. Open more only if one of those does not belong.
- Give the median and the range, and say how many listings you opened. `Posted` is not the sale date; some listings also show a `SOLD` age such as `SOLD 4d ago`. Treat the prices as listed amounts, since the app does not show whether an offer changed them.
- Avoid the large `Sell a similar item` button at the bottom. Scroll by less than half a screen here, because a longer scroll can report ok without moving.

## Before finishing
Check that the exact model, condition, price and shipping came from the open listing, and that no item was liked, saved or added to the cart.
