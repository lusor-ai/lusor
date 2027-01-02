# Booking.com flights on Android

Observed as a signed out guest on a Pixel 8 emulator, Android 15, app 71.8.2.

## Open flights
1. On first launch, tap "Not now" for notifications and close the sign in sheet (description "Close").
2. Tap the "Flights" tab.

## Matching controls
Many controls expose their label as a description, not as text: "Close", "Where to?", calendar dates and sort options. If a text match fails, match by description.
"Search" matches two elements (form button and bottom tab). Use the ref of the form button under "FlightsSearchBoxCta".

## Search form
Pick "One-way" or "Round-trip" first. Round trip is selected by default.
A city can have several airports. Goa lists GOI (Dabolim) and GOX (Mopa), and each search covers only the airport picked. Check both when the task says Goa.

## Dates
Date descriptions look like "Friday, February 12, 2027".
A round trip may already have a default range. After picking a new date, check the "Departure date" and "Return date" fields: the tap can set the departure date when you meant the return date.
While the return date is being picked, descriptions end in ", Select return date".
To fix a wrong departure date, tap the "Departure date" field, pick the departure, then the return. Then tap "Done" and read the form back.

## Travellers and cabin
Open the line that reads like "1 adult, Economy".
"Adults" and "Children" are sliders and tapping their refs does nothing. Take a screenshot and tap the plus control on the Adults row.
Cabin options are radio buttons. Tap "Done", then read the form back.

## Results
The first read after Search may show only the header. Read again until the flight count appears.
Each flight's description holds times, stops, duration, airline, baggage and price. Check whether the price says "for all travelers".
Sort opens from "Sort by". Choose an option, then tap "Done".

## Filters
Stop and departure time options are in "Filter". After applying, check the result count against the counts shown beside the options.
If it shows no flights although both options had matches, report the mismatch. Do not report zero as the true number without checking again.

## Flight details
Scroll to "Fare and extras" for baggage. Tap "View the full price breakdown" for the total.
With 2 adults, the bottom bar showed about half of the breakdown total while saying "for all travelers". Report the breakdown total.

## Stop point
Never tap "Select" unless the user asked to book. Stop before traveller details and payment.
