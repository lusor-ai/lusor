---
name: airbnb
description: Search and compare stays and experiences in the Airbnb app on Android and iPhone. Use when the task involves finding a place to stay or an experience by destination, dates and guests, filtering by price or amenities, reading a listing's price, rating, check-in times or details, or switching between the map and the list.
keywords: [airbnb, stay, rental, vacation rental, listing, book, dates, guests, price range, filters, map, wishlist, experiences, check-in]
platform: [android, ios]
app_package: com.airbnb.android
bundle_id: com.airbnb.app
---

# Airbnb

## Opening and moving around
- Open it with `phone_open({app: "com.airbnb.android"})` on Android or `phone_open({app: "com.airbnb.app"})` on iPhone.
- The bottom bar holds Explore, Wishlists, Trips, Messages and Profile, or Log in when no one is signed in. Pick tabs by label, not position.
- Explore opens on the search bar ("Where to?" or "Start your search") with category icons under it.
- On Android, a signed-out first launch shows a notification prompt, a full-screen Log in or sign up page and a one-price notice, in that order. Clear them as in Interruptions before you search.
- On Android, Explore has All, Homes, Experiences and Services tabs. For an experience, tap the Experiences tab by ref, because a "Continue your search" card can carry the same label, then tap the search bar.
- On Android, Back from the results goes straight to Explore, and Back on Explore closes the app. Read the screen after each Back.

## Searching
1. Tap the search bar. The search sheet has three steps: Where, When and Who.
2. Where: type the destination and tap the matching suggestion. Always tap a suggestion. On iPhone, a neighborhood and city that match no suggestion can leave the previous destination active. The sheet moves on to When once you tap a suggestion. On Android the search field is an unlabeled input near the end of the snapshot: type into it by ref.
3. When: pick the check-in date and then the check-out date in the calendar, then tap Next. Dates, Months and Flexible are separate tabs, and Android shows only Dates and Flexible. Use Dates when the task gives exact dates. The iPhone calendar has no month arrows: drag up inside the calendar to reach later months.
   On Android, close the price legend if it covers the calendar. Each day shows only its number as text, and the full date, such as "Friday, January 01. Available.", is in its description. Find the cell by its description and tap it by ref, never by the number. One scroll down moves the Homes calendar more than a month, so read after each scroll. Scroll up does nothing there: if you pass the month, tap Where and then When to reopen it on the current month. The Experiences calendar does not scroll: drag up inside its day grid. Read the selected days back: they describe themselves as Check In Date and Check Out Date.
4. Who: set Adults, Children, Infants and Pets with each row's plus and minus buttons. Read each count back after tapping. On iPhone each guest row is a Slider node with its buttons drawn inside. If a tap or `phone_type` does not change the count, drag the plus button by one point and read the count back. On Android the buttons are described "increment" and "decrement" and come in row order, so tap the right row's button by ref.
5. Tap Search.
- Check the summary at the top of the results (place, dates, guests) before reading any result. It must match the task.

## Map and list
- Results show as a list over a map. Drag the list sheet up for more listings, or tap Map or List at the bottom to switch views.
- On iPhone, results open on the map with the list collapsed. Tap List to expand it. If a scroll does not move the list, drag inside the list sheet to load more cards.
- On Android, results open on the map with one card in a collapsed sheet and no List button. Drag the sheet up from its top edge, the line with the home count, and read again: its height changes, and a drag that starts on the card does nothing. The expanded list has a Map button. Each card's description holds the type, area, rating with review count, rooms and the price for the whole stay, so read it rather than a screenshot.
- On Android, tap a map pin by its price text, such as `phone_tap({text: "$120"})`. Pin refs go stale quickly while the map redraws.
- Moving the map runs a new search for the area on screen. Leave the map alone unless the task asks to search a different area.
- On iPhone, dragging down past the top of the results sheet or an open listing collapses it back onto the map, and extra drags move the map to a new area. Never run a blind multi-swipe scroll-up loop to return to the top. Scroll up one swipe at a time and check the screen after each, or use `phone_crawl` to collect listings from the list, and tap List to reopen the sheet if it collapses.

## Filters and price range
- Tap Filters (the sliders button) beside the search summary. The sheet has Type of place, Price range, Rooms and beds, Amenities and more below. Scroll the sheet to reach a section.
- Price range has a two-handle slider over a bar chart, with Minimum and Maximum fields under it.
- Set the price by typing into the Minimum and Maximum fields with `phone_type` when they accept text. Otherwise set the slider with `phone_type` and a range value such as "50 to 200".
- After either method, read both fields back. They must show the task's numbers before you apply.
- On iPhone, Price range has Total and Nightly tabs over the two-handle slider, with Minimum and Maximum number input fields underneath. Type into those fields with `phone_type` first. Only drag a slider handle in small steps if `phone_type` fails on both the fields and the slider. After you apply, read the price chip above the results back.
- On Android, Filters is the round button at the top right of the results, described "Filters, N filters applied" with N from 0. Type of place offers Any, Home, Room and Hotel, and Home is the entire place. Price has Trip price (the default) and Nightly price tabs: pick the one the task asks for before you type into the Minimum or Maximum input, then press Enter and read the input back. For amenities, tap a listed one's checkbox by ref (Show more lists more), or tap the magnifier described "Search all filters", type the amenity and tap its row under the field by ref.
- Check whether the prices are per night or the total for the stay. The "Display total price" switch and the sheet's labels say which. Use the one the task asks for.
- Tap "Show N places" at the bottom to apply. On Android it reads "Show N homes" once Home is picked. "Clear all" resets every filter.

## Reading a listing
- A result card shows the photos, the place and type, the rating with the review count, the dates and the price. Total and per night prices may both appear. Report the one the task asks for.
- On iPhone, cards show the total price for the stay even when you filter by nightly price, and they leave out the dates. Read the dates from the search summary at the top.
- On Android, cards also show the total for the stay when you filter by nightly price.
- Tap a card to open the listing: the title, rating, host, beds and baths, amenities ("Show all amenities"), the cancellation policy and the price with Reserve at the bottom.
- On Android, a Translation on sheet can appear a few seconds after a listing opens. Read the screen again and close it before you scroll, or the scrolls do nothing.
- On Android, move through a listing with `phone_scroll` and read after each scroll. Check-in and checkout times are under Things to know near the bottom, with the cancellation policy just below. Read them there: House rules opens a login page. Tap the price in the bottom bar for Price details.
- Tapping the heart on a card saves it to a wishlist. Don't tap it unless the task asks.

## Do not book unless explicitly asked
- When the task asks you to book a listing for given dates, book it: tap Reserve or Request to book and complete the payment confirmation.
- Otherwise never tap Reserve, Request to book or a payment button, and never start a booking.
- The one exception is a task that asks only what Reserve shows. Tap Reserve once, read the screen, leave the payment options and Next alone, and go back. On Android, signed out, Reserve opens Review and continue (Step 1 of 3) with the total including taxes and a Details link.
- A booking prompt the task did not ask for stops the run, and you ask the person.

## Interruptions
- A cookie sheet with Accept all, Only necessary and Manage preferences can open at launch. Tap Only necessary. If a tap on its text misses, tap the button where the screenshot shows it.
- Log in or sign up prompts: close them with the X. If the task needs the person's account, stop and ask. Sign in or create an account only when the task asks for it and gives the details. Then follow the guide below.
- On Android, the X on Log in or sign up and the close buttons on promotion, Explore hotels for your trip and Translation on sheets all match `phone_tap({desc: "Close"})`. A text selector for Close misses them. The one-price notice closes with Got it.
- A notification or location prompt: tap Don't allow or Not now unless the task needs the phone's location.
- On Android, the notification prompt spells Don't allow with a curly apostrophe, so a text selector typed with a straight one misses it. Tap the button by ref.
- On Android, "Airbnb isn't responding" can appear after scrolls or drags. Wait did not bring the app back in testing. Tap Close app by text, again if the dialog stays, and open the app. Clear the first-launch screens, then check the search summary and the Filters count: the last search can come back without its filters.

## Reference guides
- [references/sign-in-and-signup.md](references/sign-in-and-signup.md): signing in or creating an account on iPhone when the task asks for it, including the email code field, the birthdate wheels, the two consent screens and the identity check.
- [references/android-search-filters-listing.md](references/android-search-filters-listing.md): the Android app signed out, step by step: first-launch screens, both calendars and the guest buttons, map-first results and pins, filters with nightly price, bedrooms and amenities, the listing's Things to know and price details, the Reserve review screen, and Experiences.
