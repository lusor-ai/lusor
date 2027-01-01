# Android Stays stress guide

Use this guide for multi-step guest browsing, date and occupancy changes, nested filters, room rate checks, guest review subscores, and map recovery on Booking.com for Android. Checked on a real Samsung Galaxy Tab A9 (SM-X115) running Android 16 (API 36) against Booking.com 71.8.2 with phone-cli 0.7.6, signed out.

Selector notes: this file avoids double hyphens, so CLI options are described in words. Where it says text selector, desc selector, or res selector, pass the quoted value to the matching long option of `phone tap`. Where it says index option, pass the zero-based match number when a selector matches more than one element. Always prefer a full snapshot over interactive-only or hybrid snapshots on Booking.com Compose screens.

## Reading screens cleanly

- Avoid hybrid snapshot mode on Booking.com Home. In testing, interactive hybrid mode took 24.59 s (versus 1.57 s for standard interactive), dropped every labeled accessibility view (Stays, Flights, destination, dates, occupancy, Search, Saved, Bookings, Sign in), and injected 20 false contrast-ui-box targets.
- Use a full snapshot on Calendar, Filter, Choose your stay, and Reviews screens. Interactive-only snapshots hide date labels, filter checkbox labels, room prices, cancellation terms, and review subscore text because Compose places unlabeled buttons, checkboxes, or full-card radio nodes on top of labeled siblings and marks the text as occluded.
- On Home, top tabs include five services: Stays, Flights, Car rental, Transfers, and Attractions.

## Destination, dates, and occupancy

1. On Home, open the destination box with the desc selector on "Enter your destination" (or its current city name when editing, since reopening the app retains the prior search), or tap its snapshot ref. Do not use a text selector for "Enter your destination": it is a content description, so a text lookup fails with not found after a long search.
2. On the destination screen, the search input is already focused. Type the city name directly into the focused box, wait briefly for autocomplete results, take a fresh interactive snapshot, and tap the matching suggestion by ref.
3. Selecting a destination suggestion automatically opens the Calendar bottom sheet ("Select dates") on a fresh search. When dates are already filled from a previous search, it returns straight to Home; tap the dates row by ref to open the Calendar.
4. Take a full snapshot of the Calendar sheet. Interactive-only snapshots show every day cell as an unlabeled view or button. Scroll down inside the sheet until the target month appears, then read the full weekday and date content description (for example "Monday, 15 February 2027").
5. Tap check-in with the desc selector on that exact string. Booking.com immediately appends ", Your check-out date" to every later date's content description (for example "Thursday, 18 February 2027, Your check-out date"). Tap check-out with that updated suffix, or re-read the snapshot and tap by ref.
6. Confirm the range by tapping "Select dates" with the text selector and index option 1 (index 0 is the sheet header title), or tap the bottom button ref directly.
7. Open the occupancy sheet ("Select rooms and guests") using the desc selector on the current summary line (for example "1 room, 2 adults, 0 children").
8. On the occupancy sheet, Rooms, Adults, and Children are exposed as SeekBar sliders ("pp_occupancy_rooms_stepper", "pp_occupancy_adults_stepper", "pp_occupancy_children_stepper") with no separate minus or plus buttons and no current integer count in the accessibility tree or JSON output. On an 800x1340 screen, tapping near the right end of a row increments it by 1 (roughly x + width - 31 at vertical center). Tap "Apply" with the text selector, then read the updated summary line back on Home to verify the exact room, adult, and child counts before searching.
9. Submit the search with the text selector on "Search" and index option 0, or tap the ref next to "search_box_cta_test_tag". Do not use a bare text selector on "Search": it matches both the form button and the bottom Search tab.

## Results, filters, and sort

- Confirm the toolbar header shows the target destination and date range (for example "Tokyo · 15 Feb - 18 Feb") and read the property count line before reading cards.
- Sponsored listings sit inside the organic list and carry the line "Ad." inside the card content description. Skip "Ad." cards when comparing organic results.
- Open the Filter sheet with the text selector on "Filter". Interactive-only snapshots drop every filter label. Read a full snapshot to map each label (note that filter counts contain Unicode isolate characters U+2066 before the opening parenthesis, such as "Free cancellation \u2066(5502)"). On repeat searches, Booking.com can prepend a "Your previous filters" section that duplicates labels such as "Free cancellation" above "Popular filters"; tap the matching checkbox ref directly.
- Every checkbox toggle inside the Filter sheet invalidates the previous snapshot sequence (stale ref), recalculates counts, and can shift or insert rows. Take a fresh full snapshot after each toggle before tapping the next checkbox or confirming.
- The checked state on a filter row sits on the occluded parent container view, not on the checkbox node itself. Verify activation from that container line or from the active chip line on the results screen.
- On the Filter footer, "Show results" is marked occluded by an overlapping unlabeled button. If a text selector on "Show results" returns not found, tap the unlabeled button ref directly below the "Show results" text line in a fresh full snapshot.
- Open Sort with the text selector on "Sort", take a full snapshot to read the radio options ("Entire homes & apartments first", "Distance from city centre", "Top picks for groups", "Property rating (high to low)", "Property rating (low to high)", "Guest review score", "Price (low to high)"), tap the target radio ref, then tap "Apply" with the text selector.
- Price sorting can place a higher headline price above a lower one when tax display differs between cards (for example a card showing "Includes taxes and charges." above a lower card showing "Additional charges may apply."). Always report each price with its exact currency code and tax wording.

## Property details, room options, and safety gates

- Open a property card by its snapshot ref from the results list.
- Read the title, star rating, review score, address, and highlights from a full snapshot.
- Tap the room options button with the text selector on "See your options" or "Select rooms" (different properties vary the label, though both sit inside "pp_cta_select_rooms"). If one returns not found, check the bottom button text in the full snapshot and tap the other.
- On "Choose your stay", every label, cancellation deadline, payment schedule, breakfast note, price, and "Select" label inside a room card is marked occluded by a full-card radio element. Always use a full snapshot here.
- Check the occupancy label inside each room rate card carefully. For multi-adult searches on hostel or dormitory listings, the room card can quote a single-bed price labeled "Price for 1 adult" even when the search results card showed the combined group total. Always report whether a room price is per adult or for the full party, together with original price, current price, discount badge, currency, cancellation deadline, and tax wording.
- Never tap "Select", "room_details_select_action", "Reserve", or payment buttons unless the user explicitly asked to book. Stop at inspection.
- In guest mode, the Saved tab opens with "Save your favourites to help plan, compare and book a trip." and a "Create a list" button; stop before creating lists or signing in unless requested.

## Guest reviews and Map recovery

- On a property detail page, tap the review score card with the desc selector matching its full label (for example "Review score of 8.1 out of 10 click to show more reviews").
- On the Reviews page, category subscores (Cleanliness, Comfort, Facilities, Location, Staff) are hidden under "Rating section collapsed". Tap that row by ref to expand them, then take a full snapshot to read each rating.
- Opening "Map" from results renders every pin only as "Map Marker" with no property names or prices. Use the List view to compare properties and prices.
- On the Map screen, the top-left return button uses the desc selector "Back" instead of "Navigate up" (used on destination, Filter, property, room options, and Reviews pages). After returning to List, verify the header destination, dates, active filter chips, and property count are still present.
