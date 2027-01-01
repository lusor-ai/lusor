# Android search, filters and flights

Use this guide for a full stay search, a sorted and filtered list, or a flight search in Expedia on Android. Checked signed out with Expedia 2026.50.0 and phone-cli 0.7.6 on an Android 16 (API 36) emulator with a 1080x2400 screen. It hasn't been checked on a real phone.

CLI options are described in words here. "Text selector", "desc selector" and "res selector" mean the matching long option of `phone tap`, and "amount" is the option of `phone scroll`.

## Three commands that print ok and do the wrong thing

- **Tapping a hotel name under the floating buttons.** Map and Compare float over the bottom of the results list. If a hotel name sits under Compare, a tap on that name opens the "Select stays" compare screen. Look at the ref in the `occluded by` note before tapping a card. If it belongs to Map or Compare, scroll down by amount 0.3 and read again. If you land on "Select stays", press back.
- **Scrolling up the results list by the default amount.** The swipe starts on the fixed search header, so the list stays where it is. Use amount 0.4.
- **Scrolling down in "Sort & Filter" by amount 0.8.** The swipe starts on the fixed Done bar. Use the default amount or 0.4.

After each scroll, check that the names on screen changed.

Most labels in Expedia carry an `occluded by` note because a transparent button covers the whole row. Those labels are safe to tap. The note matters when the ref belongs to a different control.

## Finding the right selector

- The Home fields are descriptions, so use the desc selector. A text selector returns not found.
- The search form comes in two versions, and we saw both on the same phone image. In one, the descriptions are plain: "Where to?", "Leaving from", "Going to", "Dates" and "Travelers". The values sit on other lines.
- In the other version, each description includes the current value, such as "Where to?, Chicago" or "Travelers, 3 travelers, 1 room". The value can get longer after a search ("Where to?, Chicago, Illinois, United States of America"). Read Home again and copy the label just before you tap it.
- "Search" matches the form button and the bottom tab. Try the res selector "SearchButton" if the read lists it. If it doesn't, tap the ref in the `occluded by` note of the first "Search" line.

## Searching stays

1. Read Home. If the location or notification prompt is up, close it first, because it hides the form.
2. Tap the "Where to?" field and type the city with the clear option. Check that the input shows the city before you choose a row.
3. Read the second line of each suggestion. The first row can be a district, such as Downtown Chicago. Pick the row for the whole city and tap the ref in its `occluded by` note.
4. Tap the Dates field. Scroll down by amount 0.4 and read after each scroll. Dates have full descriptions, such as "Friday, February 12, 2027, Available". Don't tap until both dates are in the same read. If you went past the first one, scroll up by amount 0.2. After the taps, check that the top line shows both dates, then tap Done.
5. Tap the Travelers field. Every child needs an age. Without one, Done leaves the panel open with "Please correct the error to continue". Open the age list, tap the number, and check that the line ends with that age.
6. Read Home and compare the place, dates and travelers with the task. Then search.

## Sort and filter

- The chip row and the order of sections in the sheet change with the search. A search with a child puts family filters first. Look for the section heading and don't rely on its position.
- If the filter you need has its own chip, use that chip. If it doesn't, open All filters with its full description ("All filters, 0 filters applied.").
- Tap "Sort by" and pick the order by text. Do this first, because the box is at the top of the sheet.
- Scroll down by the default amount until the section heading appears. A heading at the bottom of the screen means its options are just below, so scroll down by amount 0.4 next.
- Guest rating options are descriptions with a count, such as "Guest rating: Wonderful 9+ (920)". Free cancellation is "Fully refundable property" under "Property cancellation options".
- Tap Done, then check the filter's own chip on the results page. The number on All filters doesn't include the sort order. To confirm the sort, open the sheet again and read the "Sort by" line.

## Reading the list

- "Ad" appears on its own line above the hotel name. In testing the label was missing while the card was only partly on screen, so wait until the card's total is visible before you call a hotel "not an ad". The first three results were all ads.
- Scroll by amount 0.3 when you need every hotel in order. The default amount can jump past a whole card.
- A card isn't finished until you've read its name, rating and total. Totals come with "Total with taxes and fees".
- Use the list to compare hotels. Pins overlap on the map, and a tap can open a neighbor. Map and List keep the dates, travelers and filters.

## Rooms and cancellation

- Tap the hotel name, check the name on its page, then tap "Select a room" to jump to the rooms.
- The hotel and each room have separate ratings. Report the one the task asks for.
- The cancellation deadline is on the room card, such as "Fully refundable" and "Before Wed, Feb 10". Stop before Reserve.

## Flights

1. On Home, tap Flights. The app may fill in a departure airport near the phone, so always read it and replace it if it's wrong.
2. Tap each airport field by its desc selector (the field name, or the airport it shows now), type the code, and pick the row that has the code in brackets. "JFK" also lists airports in Boston and Dallas.
3. Tap the date line and pick dates as you would for stays. Check both airports, both dates and the traveler count, then search.
4. For nonstop flights, open the Stops chip. The row's label includes a count, such as "Nonstop (30)", so a text selector for "Nonstop" returns not found. Read and tap the ref. The checkbox didn't report its state in testing, so tap Done and check that the Stops chip is checked.
5. Each flight's description has the airline, times, stops and price. The price on a round trip search covers both directions, so don't report it as a one way fare.
6. Use the prices on the flight cards. The date strip described the chosen day as $373 while the screen showed $462.
7. Tapping a flight starts choosing a fare. Stop at the list unless the task asks for more.
