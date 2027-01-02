---
name: expedia
description: Search and compare stays in the Expedia app on Android and iPhone. Use when the task involves finding a hotel or home by destination, dates and travelers, sorting or filtering by price, rating or cancellation policy, or reading a listing's price and rating.
keywords: [expedia, hotel, stay, home, vacation rental, travelers, dates, sort, filter, price, guest rating, flights, cars, packages]
platform: [android, ios]
app_package: com.expedia.bookings
bundle_id: com.expedia.bookings
---

# Expedia

## Opening and moving around
- Open it with `phone_open({app: "com.expedia.bookings"})`. The id is the same on Android and iPhone.
- Searching works without signing in.
- The bottom bar holds Home, Search, Trips, Inbox and Account. Home has the categories Stays, Flights, Cars, Packages and Things to do at the top. Pick them by label, not position.
- On Android, read [references/android-stays-and-flights-guide.md](references/android-stays-and-flights-guide.md) before filling Stays dates, child ages, Sort and Filter price fields, switching Map and List views, or searching Flights.

## Searching stays
1. On Home, select Stays and tap the "Where to" field.
2. Type the city and tap the suggestion that names the place (city, state, country). Don't tap the "Search for" line: it writes that whole phrase into the field.
3. Set the dates and the travelers, then search.
- Check the results header (place and count, for example 300+ properties) before reading any result.

## Sort and filter
- Any, Hotels and Homes sit above a row of filter chips: AI filters, the All filters button (labelled `"All filters, N filters applied."` in the accessibility tree), Price, Popular or Family and Property cancellation options. The row scrolls sideways, so swipe it to reach later chips.
- There is no sort button on the Stays results page. Open All filters: the "Sort & Filter" sheet has a "Sort by" dropdown, default Recommended for you, with Price: low to high, Price: high to low, Distance from downtown, Guest rating and Star rating. Flights results have a dedicated Sort button alongside Stops and Airlines.
- The Popular chip opens "Popular filters", not a sort menu.
- After applying, check the chip shows the filter count and the results changed.

## Reading a listing
- On Android, read [room rate checks](references/android-room-rate-checks.md) when changing travelers or filters, checking cancellation terms or comparing a result with a room rate.
- A card shows the photo, name, area, guest rating with the review count and the price. Check whether the price is per night or the total, and whether taxes are included, from the card's labels.
- Tap a card to open the property and its rooms.

## Do not book unless explicitly asked
- When the task asks you to book a stay or flight for given dates, complete the selection and payment confirmation only as requested.
- Otherwise never tap Reserve, Book, Select (on a flight fare sheet) or a payment button, never toggle paid add-ons such as Price Drop Protection, and never start a booking.
- A booking prompt the task did not ask for stops the run, and you ask the person.

## Interruptions
- A sign-in prompt: close it unless the task needs the person's account. If it does, stop and ask the person.
- A notification or location prompt: tap Don't allow or Not now unless the task needs the phone's location.
