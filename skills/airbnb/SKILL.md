---
name: airbnb
description: Search and compare stays in the Airbnb app on Android and iPhone. Use when the task involves finding a place to stay by destination, dates and guests, filtering by price or amenities, reading a listing's price, rating or details, or switching between the map and the list.
keywords: [airbnb, stay, rental, vacation rental, listing, book, dates, guests, price range, filters, map, wishlist]
platform: [android, ios]
app_package: com.airbnb.android
bundle_id: com.airbnb.app
---

# Airbnb

## Opening and moving around
- Open it with `device_openApp({app: "com.airbnb.android"})` on Android or `device_openApp({app: "com.airbnb.app"})` on iPhone.
- The bottom bar holds Explore, Wishlists, Trips, Messages and Profile, or Log in when no one is signed in. Pick tabs by label, not position.
- Explore opens on the search bar ("Where to?" or "Start your search") with category icons under it.

## Searching
1. Tap the search bar. The search sheet has three steps: Where, When and Who.
2. Where: type the destination and tap the matching suggestion.
3. When: pick the check-in date and then the check-out date in the calendar, then tap Next. Dates, Months and Flexible are separate tabs. Use Dates when the task gives exact dates.
4. Who: set Adults, Children, Infants and Pets with each row's plus and minus buttons. Read each count back after tapping.
5. Tap Search.
- Check the summary at the top of the results (place, dates, guests) before reading any result. It must match the task.

## Map and list
- Results show as a list over a map. Drag the list sheet up for more listings, or tap Map or List at the bottom to switch views.
- Moving the map runs a new search for the area on screen. Leave the map alone unless the task asks to search a different area.

## Filters and price range
- Tap Filters (the sliders button) beside the search summary. The sheet has Type of place, Price range, Rooms and beds, Amenities and more below. Scroll the sheet to reach a section.
- Price range has a two-handle slider over a bar chart, with Minimum and Maximum fields under it.
- Set the price by typing into the Minimum and Maximum fields with `device_fill` when they accept text. Otherwise set the slider with `device_fill` and a range value such as "50 to 200".
- After either method, read both fields back. They must show the task's numbers before you continue.
- Check whether the prices are per night or the total for the stay. The "Display total price" switch and the sheet's labels say which. Use the one the task asks for.
- Tap "Show N places" at the bottom to apply. "Clear all" resets every filter.

## Reading a listing
- A result card shows the photos, the place and type, the rating with the review count, the dates and the price. Total and per night prices may both appear. Report the one the task asks for.
- Tap a card to open the listing: the title, rating, host, beds and baths, amenities ("Show all amenities"), the cancellation policy and the price with Reserve at the bottom.
- Tapping the heart on a card saves it to a wishlist. Don't tap it unless the task asks.

## Do not book
Reserve starts a booking. Tap Reserve, Request to book or a payment button only when the task asks you to book that listing for those dates. A booking the task did not ask for stops the run, and you ask the person.

## Interruptions
- Log in or sign up prompts: close them with the X. If the task needs the person's account, stop and ask.
- A notification or location prompt: tap Don't allow or Not now unless the task needs the phone's location.
