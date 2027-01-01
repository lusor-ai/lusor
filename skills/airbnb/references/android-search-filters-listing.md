# Android search, filters, listing and Experiences

Use this guide for a signed-out search on the Airbnb Android app. Checked
with phone-cli 0.7.6 and 0.7.7 on an Android 15 emulator (Pixel 8 system
image, 1080x2400) against Airbnb 26.51.1, signed out, prices in US dollars.
Labels come from the accessibility tree. Prices, ratings and times in the
examples are placeholders, not values to report.

Selector notes: this file avoids double hyphens, so calls are written in the
tool form, such as `phone_tap({desc: "Close"})`. With the `phone` command the
same call is `phone tap` with the option named desc. Text and desc selectors
match the whole label, ignoring case and extra spaces, and fail when two
elements match. A desc selector also matches an element's text, but a text
selector never matches a description. An interactive snapshot shows one
label per element, the text when there is one. `phone read` shows the
description in parentheses after the text, and from phone-cli 0.7.7 a full
`phone snapshot` shows it as desc. Every snapshot or read renumbers the refs,
so tap with a ref from the latest one.

## Launch and first screens

- Open the app with `phone_open({app: "com.airbnb.android"})`.
- After a fresh install or cleared app data, three screens come in order:
  1. "Allow Airbnb to send you notifications?" with Allow and Don't allow.
     The app spells Don't with a curly apostrophe, so a text selector typed
     with a straight one returns not_found. Tap the button by its ref.
  2. A full-screen "Log in or sign up" page with Continue, "Continue with
     Google" and "Continue with Apple". Its X has no text, only the
     description Close: `phone_tap({desc: "Close"})`. A text selector for
     Close returns not_found here.
  3. A notice that you now see one price for the trip with all fees
     included. Tap "Got it".
- Later sheets close the same way, with `phone_tap({desc: "Close"})`: a
  "Take 10% off" promotion, "Explore hotels for your trip" after the first
  search (don't tap "Show featured hotels") and "Translation on" the first
  time a listing opens. No cookie sheet appeared on this build.
- Explore has the tabs All, Homes, Experiences and Services, the "Start your
  search" bar, "Prices include all fees" and a bottom bar with Explore,
  Wishlists, Trips, Messages and Log in.
- On a phone that ran Airbnb before, Explore can offer "Continue your search",
  recent searches and an unfinished reservation even after the app data was
  cleared. Don't use them. Start a new search so the summary matches the task.

## Search sheet

- Tap "Start your search". The sheet has Homes, Experiences and Services
  tabs, Close, "Clear all" and "Search", and three steps, each with a
  description: "Location picker, Step 1 of 3", "Date Picker, Step 2 of 3"
  and "Guest Picker, Step 3 of 3".
- Where: the search field is an unlabeled input, listed near the end of an
  interactive snapshot. Tapping the "Where?" text did not focus it, so type
  into the input by ref. Then tap the suggestion by its full text, such as
  "Lisbon, Portugal". Typing took 10 to 17 seconds, and the field has shown
  the word one letter short or with its first letter doubled, but the right
  suggestions still appeared. Check the Where row after.
- The list under the field also has "Recent searches" and "Suggested
  destinations", which follow the phone's location. Don't tap them unless
  they match the task.

## Homes calendar

- The calendar opens on the current month under two tabs, Dates (selected)
  and Flexible. Stay on Dates for exact dates. Under the grid, "Exact dates"
  is checked, and the "1 day", "2 days" and "3 days" options widen the
  search: leave them. The first time, a price legend (Lower price, Higher
  price, "How it works") can cover the calendar. Close it with its Close
  image by ref, or read again: it can close on its own, which makes its ref
  stale.
- Each day shows only its number as text. The full date is in the
  description, such as "Friday, January 01. Available.", and some days add a
  price hint after it. Numbers repeat across months, so never tap a day by
  its number. Read the screen, find the cell whose description has the date
  and tap it by ref.
- One `phone_scroll({direction: "down"})` moves more than a month: from the
  whole current month to the last week of the next month and most of the
  month after it. A second scroll went two months further. Read after every
  scroll and check the month in the day descriptions, because the target
  day is often on screen already. Month headers are not in the tree.
- A scroll up did nothing in this calendar, and "Reset" clears the dates
  without moving it. If you pass the month you need, tap the Where row and
  then the When row: the calendar opens on the current month again.
- Tap check-in, then checkout. Selected days describe themselves as
  "Selected, , Check In Date," and "Selected, , Check Out Date," followed by
  the date. A tap on a day before the current check-in makes it the new
  check-in. Read both back, then tap "Next".

## Experiences calendar

- The When step for Experiences has the chips Today, Tomorrow and This
  weekend over a one-month grid, with Skip and Next below, and no legend.
- `phone_scroll` did not move this grid. Drag inside it instead:
  `phone_swipe({startX: 540, startY: 1750, endX: 540, endY: 1050})` on a
  1080x2400 screen moved about one month. Scale the points for other
  screens. With the `phone` command the points are the four numbers after
  `phone swipe`.
- Day descriptions use the same form as the Homes calendar. Tap one day by
  ref and read it back: it describes itself as "Selected, , Check In Date,"
  followed by the date. Next with no day selected moves on to Who without a
  date.

## Who

- Rows: Adults (ages 13 or above), Children, Infants and Pets. Experiences
  has no Pets row.
- Each row has minus and plus buttons described "decrement" and "increment",
  with the count as plain text between them. The "increment" buttons come in
  row order, so tap the right one by ref. With phone-cli the index option
  picks it: `phone_tap({desc: "increment", index: 0})` adds an adult, index 1
  a child, 2 an infant and 3 a pet.
- Read every count back before tapping "Search".

## Results: map and list

- Homes results open on the map ("Google Map", with pins described "Map
  Marker") and a sheet collapsed at the bottom that holds the place, a count
  such as "Over 1,000 homes" and one card. There is no List button.
- At the top, the search summary is a button with "Homes in" and the place,
  the dates and the guest count. Check it against the task. Tap it to change
  the search. A row of quick filter chips sits under it.
- To read more cards, drag the sheet up from its top edge, the line with the
  count such as "Over 1,000 homes". Its height changes between sessions. On
  a 1080x2400 screen the count sat at y 1317 in one session. In another, a
  drag from y 1330 landed on the card photo and did nothing, and
  `phone_swipe({startX: 540, startY: 1200, endX: 540, endY: 300})` worked.
  Read after the drag. The expanded list keeps about two cards in the tree
  at a time, and a "Map" button at the bottom returns to the map. If the
  count and one card are still there, start the drag just above the count.
- A banner, "Unlock lower hotel prices", with a Log in button can sit over
  the results. Leave it.
- Each card is a button whose description holds everything: badges, the type
  and area ("Apartment in" and the area), "N out of 5 average rating, N
  reviews", bedrooms and beds, and the price, such as "$X for 3 nights,
  originally $Y". Read it instead of a screenshot.
- Card prices are for the whole stay, even with the Nightly price filter on.
  Report per night only when the task asks, and say which one you report.
- Pins show their price as text, such as "$120". Tap a pin with
  `phone_tap({text: "$120"})`. Pin refs go stale quickly because the map keeps
  redrawing. A card opens with the type, "Rating N (N) out of 5.0.", the
  title and the price. Tap the card to open the listing. Leave "Save to
  wishlist" alone.
- Moving or zooming the map runs a new search. Leave the map still.

## Filters

- Open them with the round button at the top right of the results. Its
  description always carries the count, such as "Filters, 0 filters applied"
  or "Filters, 5 filters applied". Tap it by ref.
- "Recommended for you" chips come first, then "Type of place" with the
  options Any, Home, Room and Hotel. Home means the entire place. There is no
  "Entire home" label.
- "Price" has two tabs, "Trip price" (selected by default) and "Nightly
  price". Pick the one the task names before typing. Under the bar chart and
  its "Minimum Price" and "Maximum Price" sliders are two inputs described
  like "Minimum Price $10." and "Maximum Price $440+." (the numbers follow
  the search). One scroll down brings them on screen. If a scroll does not
  move the sheet, drag from a blank part of it instead, such as
  `phone_swipe({startX: 540, startY: 1850, endX: 540, endY: 1000})`. Type the
  number into the input by ref, replacing its text (with phone-cli, the clear
  option), then `phone_press({key: "enter"})`. The input then reads the new
  value, such as "Maximum Price $200.", and the keyboard closes. Read it back:
  once, typing one value gave a different one, and typing it again fixed it.
- "Rooms and beds" has Bedrooms, Beds and Bathrooms rows with "decrement" and
  "increment" buttons and the value "Any". With that section on screen,
  Bedrooms holds the first "increment": tap it by ref (with phone-cli,
  index 0). Two taps give "2+".
- Amenities lists a few common ones first, such as Wifi, Washer and Air
  conditioning, each label followed by its checkbox, and "Show more" under
  them adds others, such as Kitchen and Dryer. Tap the checkbox by ref. The
  sheet stays where it is and the count on the apply button drops.
- For an amenity that is not listed, tap the magnifier at the top, described
  "Search all filters", type the amenity and tap the matching row under the
  field by ref. A text selector for the word also matches the field itself
  (with phone-cli, index 1 is the row). The sheet then returns to the top
  with the amenity on.
- The apply button reads "Show N places", or "Show N homes" once Home is
  picked. Report N if the task asks, then tap it. Check the count on the
  Filters button afterwards. "Clear all" resets every filter.

## Listing page

- The first listing opened shows a "Translation on" sheet, sometimes a few
  seconds after the page itself. Read the screen again before the first
  scroll and close the sheet: scrolls made while it is open do nothing.
- The top has the photos, the type and area ("Entire rental unit in" and the
  area), guests, bedrooms, beds and baths, the rating ("Rated N out of 5
  stars.") and the review count ("N reviews"). The top bar has Navigate Up,
  Share and Save to wishlist. The bottom bar has the price for the stay with
  the dates, and Reserve.
- Move down with `phone_scroll({direction: "down"})` and read after each
  scroll. If "Airbnb isn't responding" appears, see "If the app freezes"
  below.
- The sections come in this order: reviews, "What this place offers", the
  sleeping arrangements, the location map, "Meet your host", "Availability"
  and "Things to know". The host section names the host. Keep that name out
  of reports unless the task asks for it.
- "Things to know" shows the check-in window and checkout time as text, such
  as "Check-in: 3:00 PM - 9:00 PM" and "Check out before 11:00 AM". It took
  8 scrolls with amount 0.7 from the top. The cancellation policy text is one
  scroll below it. Read the times from these lines: the House rules button
  opens a "Log in or sign up" page when signed out.
- Tap the price line in the bottom bar to open "Price details": the nights
  times the nightly rate, any discounts and the total before taxes. Close it
  with `phone_tap({desc: "Close"})`.

## Reserve screen

- Reserve starts the booking flow. Never tap it unless the task explicitly
  asks to book and the person has confirmed.
- Signed out, it opened "Review and continue" (Step 1 of 3): the dates, the
  guests, "Total price $X including taxes", a "Details" link, the refund
  deadline and "Choose when to pay" with the pay now option already selected.
- "Details" opens the price details with taxes: the nights times the rate,
  any discounts, "Taxes" and "Total USD".
- To leave without booking, close the details with
  `phone_tap({desc: "Close"})` and press Back to return to the listing. Don't
  change the payment options or tap Next on the way. Back again returns to
  the results with the filters kept.

## Experiences

- On Explore, "Experiences" can match both the tab and a "Continue your
  search" card, so tap the tab in the top row by ref. Then tap "Start your
  search". Where works as for Homes. For When and Who, see the sections
  above.
- The results header reads "Explore N experiences in" and the place. The
  summary shows the place, the date and the guests.
- Each card is a view whose description holds the title, length, start time,
  "From $X, per guest, previously, $Y" and "N out of 5 average rating".
  Cards in the top carousel end with a position such as "1 of 12" and leave
  out the number of ratings. Cards in the list under the "Explore N
  experiences" header end with it, such as "N ratings".

## If the app freezes

- In each of four evaluation runs on this emulator, the app froze at least
  once ("Airbnb isn't responding", with "Close app" and "Wait") or closed to
  the home screen. It happened after quick flings on a listing, after plain
  scrolls on a listing, and after drags or scrolls in a calendar. Once the
  emulator's own "System UI isn't responding" came up too.
- Wait never brought the app back. In two runs, four and then six taps on it
  over up to five minutes changed nothing. Tap "Close app" (once it took a
  second tap), then open the app again. The dialog redraws itself, so its
  refs go stale: tap its buttons by text.
- `phone_open` once reported a launch timeout while the app was starting.
  Read the screen before opening it again.
- After the restart the notification prompt and the login page came back.
  Clear them as in "Launch and first screens". The one-price notice did not
  come back.
- Twice, the results for the last search came back with its place, dates
  and guests but no filters ("Filters, 0 filters applied"). Check the summary
  and the Filters count, and set again what the task still needs.

## Permission gates

- Never tap "Save to wishlist" or a heart unless the task asks.
- Never sign in or create an account unless the task gives the details and
  asks for it. Close login pages with `phone_tap({desc: "Close"})`.
- Never tap Reserve or Request to book, and on the Reserve screen never
  choose a payment option, tap Next or enter payment details, unless the task
  explicitly asks to book and the person confirmed.
- Don't grant notification or location access for a search by place.

## phone-cli notes

- A screen dump sometimes timed out after 20 seconds, failed once with exit
  137, or found the device offline. Retrying once worked.
- A ref also goes stale when the screen changes by itself, such as a field
  taking focus or suggestions arriving after typing. Read again and use the
  new ref.
- A read during the frozen app screen returned no elements without an error.
  Take a screenshot when a read comes back empty.
