---
name: zillow
description: "Search homes for sale or rent in the Zillow Android app, apply price filters, read map and list results, and open a listing detail page. Use when the task involves finding homes by city, filtering by price, or reading a property's price, beds, baths, sqft or address."
keywords: [zillow, homes, real estate, house hunting, apartments, rent, property search]
platform: android
app_package: com.zillow.android.zillowmap
author: Rakesh9818
---

# Zillow (Android)

## Opening and moving around
- The app opens on the Search tab with a floating search bar ("Home features, school, location"), a Filters button at the right of the bar, a map, and a bottom sheet with the results count.
- The bottom tabs are Search, Updates, Favorites, Plan and Inbox. Every tab label shares the same id (`MainBottomNavigationBarTabTestTag`), so pick tabs by visible text, never by id.
- No sign-in is needed to search, filter or open listings. Do not sign in unless the user asks.
- Saving a home (heart icon), saving a search, contacting an agent and requesting a tour need an account or send information to a third party. Ask the user first.
- Without a location fix (common on emulators), the map can render black with "Zoom in to see results" and no pins. Do not rely on current location. Search by city name instead.

## Searching a city
1. Tap the floating search bar. The search screen shows an input (`SEARCH_INPUT`) and a back button (`SEARCH_INPUT_BACK`).
2. Type the city name only, for example Dallas. A state suffix or punctuation is not needed and can break argument parsing in some shells.
3. Wait for autocomplete, then tap the suggestion labeled like "Dallas TX homes". Suggestion rows share the id `SrpAutocompleteSuggestion`, so match by text.
4. Confirm the search bar text ("Dallas TX homes") and the results count in the bottom sheet, for example "4,507 results". Counts are live and change between runs. Never expect a fixed count.

Traps:
- After a search exists, reopening the search bar adds an "Add another location" row that pushes every suggestion down. Re-read the screen and find the suggestion by its current label. A tap at the old position can hit the For sale / For rent / Sold tabs and silently switch the listing type.
- The search bar text does not appear in markdown reads of the map screen. Check the search field description instead, for example "Search field, Searching for Dallas TX homes".
- The voice search microphone sits inside the search bar next to Filters. Tapping Filters before results load can hit the microphone and open the system voice app. Wait until the results count is visible.

## Map and list results
- Results show as price pins on the map plus a bottom sheet list. Drag the sheet handle up to expand the list, or read the property cards directly.
- The UI tree holds many map markers (descriptions like "Home Map Marker, $399999", often 150 or more). Ignore them unless the task is to open a specific pin. Read the results count and the property cards (`property_card_test_tag`) instead. Each card shows price, beds, baths, sqft and address.
- Reopening the app or starting a new session returns to the Search tab and can disturb the map, showing "No matching results" with a "Search here" button even right after a search with thousands of results. Filter pills (for example "$500k or less") persist. If results vanish, rerun the city search instead of trusting the empty state, and chain multi-step flows in one session.
- Tapping a property card opens the listing page: photos, price, beds, baths, sqft, address, estimated monthly payment, and Contact and Request a tour buttons. Read details here. Do not tap Contact or Request a tour without asking the user.

## Filtering by price
1. Tap Filters (`FLOATING_SEARCH_BAR_FILTERS_BUTTON_TEST_TAG`) after results have loaded.
2. Check the listing type tabs (For sale, For rent, Sold) at the top. The selected type persists between sessions and changes the Filters layout, including where the price fields sit. Confirm the right tab is selected, and re-read the screen after switching.
3. If a filter may already be set, tap Reset first. Typing into the Maximum price field appends to an existing value instead of replacing it, which can produce values like $500,000,500,000.
4. Tap the Maximum price field (`Max - InputPriceFilter`), type the amount as plain digits (for example 500000), then tap the keyboard checkmark to commit. Until it commits, the screen still shows "No maximum price entered" and the old count.
5. Check the updated text, for example "2914 homes within price range" and "See 2,914 results", then tap the apply button (`homes_filter_apply_button`). Avoid coordinate taps here, because the layout shifts when the keyboard closes.
6. Back on the map, confirm the filter pill (for example "$500k or less") and the new count. Open a listing and check its price is within the filter.

Traps:
- Filters can show "No results found" and "Apply (no results)" when the map was disturbed by reopening the app, even for a city with thousands of listings. Fix the search first, then reopen Filters.
- The price field ids (`Min - InputPriceFilter`, `Max - InputPriceFilter`) contain spaces, which break some command line argument parsers. Tap the field and type, or use a code file instead of inline JSON.
- Bedrooms and bathrooms use menu fields labeled Min, Max and Any. Their positions shift with listing type, so re-read the screen before tapping.

## Reading results reliably
- Prefer markdown reads. They return the visible labels without the hundreds of map markers in the raw UI tree.
- Treat every count, price and listing as live data. Report what the screen shows at read time.
- If a read disagrees with what you just did (for example the maximum price still reads "No maximum price entered" after typing), the value has not committed yet. Commit it and read again before treating the step as failed.
