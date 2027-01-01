# Directions, transit and stops on Android

Use this on Android for a travel time, a transit trip or a route with
stops. Checked on Google Maps 26.50 with English (Pakistan). Wording follows
the phone's language: "Avoid motorways" may read "Avoid highways", and
"Public transport mode" may read "Transit mode".

## Open the route with a link

1. Open Google Maps first and wait for "Search here". A link that starts
   the app cold can show a route that ignores the saved route options.
2. Open a directions link instead of filling in the fields:

`https://www.google.com/maps/dir/?api=1&origin=Utrecht+Centraal&destination=Rotterdam+Centraal&travelmode=driving`

- `travelmode` is `driving`, `transit`, `walking` or `bicycling`.
- Put stops between the start and the destination in `waypoints`. Separate
  several stops with `%7C`.
- Read the start, stops and destination back from the screen. Two or more
  stops collapse into a row such as "2 stops". Tap it to see their names.
- A vague name such as "Springfield" opens a list of places instead of a
  route. Pick one only if the task makes clear which, otherwise ask.

## Check the route options

Avoid tolls, motorways and ferries stay on after the app is closed and apply
to later drives. Before you report a driving time, look for a checked chip
such as "Avoid motorways".

- The chip alone doesn't prove the route obeys it. After a cold start it can
  be checked beside a selected route that reads "has tolls". If they
  disagree, open the link again and read the new route.
- If the task didn't ask for the option, the time is wrong for a normal
  drive. Say that the setting is on. If you may change it, open Options, tap
  the row that reads "Avoid motorways, ON", check that it reads OFF and tap
  Close. Put the option back as you found it when you finish.

## Read the right travel mode

- Each mode tab's label holds the mode and its time, such as "Walking mode:
  34 minutes". The time changes, so find the tab by the start of its label
  in a fresh snapshot and tap its ref. The visible text is only the time.
- Check that the tab you want is selected before you read anything. Transit
  doesn't support stops: its tab reads "not available", and a transit link
  with stops opens the driving route without a warning. For transit with a
  stop, look up each leg on its own and say so.
- Routes drawn on the map have labels such as "Alternative route 50 minutes
  via A12". With stops, those labels cover only one leg. Take the total from
  the selected mode tab or the route card.

## Read a transit trip

- Read every trip in the list before you call one the fastest. The time on
  the transit tab belongs to the first trip listed.
- A "Ride service" card can follow the trips and show a shorter time. It is a
  car, not public transport, and its Arrive time uses the phone's clock.
- Departure and arrival times are in the local time of the trip. The "Leave"
  chip uses the phone's clock. When the phone is in another time zone, don't
  mix the two, and name the time zone you report.

## Add a stop by hand

"Add stops" searches for places along the route. To add a named place, open
the Overflow menu and tap "Edit stops".

1. Tap the blank "Choose destination" row, type the place and press Enter.
   Read the screen. If it shows suggestions instead of the stop list, tap
   the matching one.
2. The new place goes last, so it is now the destination. Swipe from its
   "Drag stop" handle to the handle of the row it should replace.
3. Read the order again, then tap Done.

Tap Preview only when the task asks to step through the route.

## Remove a stop

1. Open the Overflow menu and tap "Edit stops".
2. Take a fresh snapshot. Tap the remove control whose label names the stop,
   such as "Remove waypoint Connaught Place". Use the ref from this snapshot,
   because an older ref can fail as stale.
3. Take another snapshot. Check that the named stop is gone and the other
   places are in the right order.
4. Tap Done, then read the route and the selected mode tab again.

The remove label was seen on Google Maps 25.11 on an Android 16 emulator, with
the stop last in the list. Removing a middle stop was not checked.
