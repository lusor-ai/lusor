# Transit timing, route options and preferred modes on Android

Use this guide on Android when a task asks for a transit route with a
particular route preference, chosen transport modes, or a depart, arrive or
last available time. Checked on an Android 14 emulator with phone-cli 0.7.2
and Google Maps 11.71.0300, signed out, in English (US).

## Keep taps working on a live route screen

Transit route cards refresh while the screen is open. The list shows lines
such as "Departures updated 5s ago" and "in 4 min (live)". A ref saved from an
earlier `phone read` can become stale between the read and the tap, and
`phone tap` then returns `error [stale_ref]` even though the chip has not
moved. Two ref taps on the same chip can fail in a row.

- Prefer selector taps for the route screen, sheet labels and picker buttons.
  `phone tap` accepts the visible label with its text selector, the content
  description with its desc selector, and a resource id with its res
  selector. A selector is resolved from a fresh snapshot at call time, so the
  saved sequence number is not part of the tap.
- Use `phone read` in Markdown format to get trip cards and labels. A plain
  snapshot hides most route text.
- Another client polling the same phone, such as a running live view, also
  advances the snapshot sequence. Stop it during scripted runs, or keep using
  selector taps.
- If a selector tap still returns `stale_ref`, wait a second and send the
  same selector tap again.

## Open the route and handle first run prompts

1. Open `com.google.android.apps.maps` with `phone open`.
2. On a clean install, "Make it your map" appears with "Sign in" and "SKIP".
   Tap "SKIP" for signed out tasks.
3. Open a directions link that already has both endpoints and the transit
   travel mode, for example
   `https://www.google.com/maps/dir/?api=1&origin=Times+Square+New+York&destination=Central+Park+New+York&travelmode=transit`.
   Wait about 10 seconds for the cards to load.
4. A directions screen that needs the phone's own position, such as one with
   no origin, can show "Allow Maps to access this device's location?". Tap
   "Don't allow" when the task supplies its own start point. The form then
   waits for a start point, so fill it in or open the complete link again.

## Read the transit route screen

- Check for the `transit directions` view and a mode tab such as
  `Transit mode: 9 min` marked `[selected]`.
- `phone read` lists the trip cards first, then the start and destination
  fields and mode tabs, and finally the control chips (time, modes and route
  preference). The tree order is not the on screen order, so find controls by
  label.
- Each `directions_trip_card` view holds a route line, duration, clock range,
  fare and frequency or next departure. A route line can be split across
  nodes, for example "Walk for 6 min, then D" followed by "6 (Walk for 6 min)"
  and "D". Read the whole card together.
- Section headings include "RECOMMENDED ROUTE", "MORE BY SUBWAY",
  "ALSO CONSIDER" and "OTHER OPTIONS". Read the cards before calling one the
  fastest. When a departure time is set, "ALSO CONSIDER" can hold a ride
  hailing estimate such as Lyft with "Estimate for Black SUV". That is not a
  transit trip, so skip it unless the task asks for a taxi.
- Card clock times use the route's local time zone. The default time chip
  uses the phone's clock, so on a phone in another zone the chip can read
  9:21 AM while the cards read 4:33 AM. Report the zone with any clock time
  and do not compare those two numbers as if they shared a zone.

## Change the route preference

The route preference chip starts as "Best route". After a choice is applied,
that chip is replaced by the active option such as "Wheelchair accessible
[checked]" or "Less walking [checked]".

1. Tap the route preference chip by its visible label with the text selector.
   The "Route options" sheet opens.
2. The sheet lists radio rows such as Best route, Fewer transfers, Less
   walking, Wheelchair accessible and Lowest cost. In the tree each radio
   carries a resource id starting with
   `com.google.android.apps.maps:id/transit_route_option_` and the row label
   sits on the next line. Tap the row label by text, or the radio ref while
   the sheet is static.
3. Read the sheet back and confirm the wanted radio is marked `[checked]`.
   Then tap "Apply". Cancel closes the sheet without changing the route.
4. Wait about 7 seconds for the route list to reload. Confirm the chip now
   shows the chosen option with `[checked]`, then read the new cards.

Only one route preference is active at a time, and a new choice replaces the
old chip. "Wheelchair accessible" here filters transit trips. For wheelchair
details at a venue, use [wheelchair-access.md](wheelchair-access.md) instead.
Route preferences stay on for later routes in the same session, so check the
chip before reporting a route the task did not ask to change.

## Change preferred modes

The modes chip reads "All modes" when every box is checked. After changes it
reads the number of checked options, such as "4 modes [checked]".

1. Tap the modes chip by label with the text selector, for example
   "All modes" or "4 modes". The "Preferred modes" sheet opens.
2. The sheet has checkboxes for Bus, Train, Subway, Drive and Ride service,
   plus a "Connections to transit" label with no checkbox node.
3. The checkbox nodes have no label or description, and each one sits on the
   line before its text row in `phone read`. Tap the row label itself by text
   ("Bus", "Train", "Subway", "Drive" or "Ride service"). That toggles the
   checkbox beside it.
4. Read the sheet back and match each label with the checkbox on the line
   above it. For example, an unchecked box above "Bus" means buses are off
   while the other boxes still show `[checked]`.
5. Tap "Apply" and wait about 7 seconds. Confirm the chip shows the checked
   mode count, then read the cards. Cancel discards the changes.

Preferred modes stay on for later routes in the same session. If a later
task did not ask for the mode change, check the chip and put the modes back
when finished.

## Set depart, arrive or last available time

The time chip sits beside the modes chip and has no stable resource id. Its
label is dynamic: "Depart at 9:21 AM" on a fresh route, then
"Arrive by Sat, Jan 2, 6:45 PM [checked]" or "Last available time [checked]"
after applying a choice. Read the route once, take the chip's current label,
and tap it with the text selector. Read again if the minute rolls over before
the tap lands.

The picker sheet has three tabs: Depart at, Arrive by and Last. Tap a tab by
its resource id with the res selector:
- `com.google.android.apps.maps:id/departat_button`
- `com.google.android.apps.maps:id/arriveby_button`
- `com.google.android.apps.maps:id/lastavailable_button`

Switching between Depart at and Arrive by keeps the time and date already in
the picker. The picker opens on the phone's current clock time, but the time
you set is applied in the route's local time zone. The chip and cards then
show the chosen local time.

### Depart at and Arrive by

- Three wheel columns show the hour, minute and AM/PM. In `phone read` they
  are `input` lines with numbers (hour first, minute second) and an `input`
  line with AM or PM. The adjacent value buttons are not needed.
- Tap the hour input using its ref from a fresh read, then run `phone type`
  with the hour, for example "6". The wheels do not refresh on their own, so
  a ref from the picker read is safe.
- After typing the hour the screen sequence changes. Tap the minute input by
  its current value with the text selector, or take a fresh read and use its
  ref, then run `phone type` with the two digit minute, for example "45".
- Tap the opposite "AM" or "PM" button by text to switch the half day. Read
  back to confirm the input line shows AM or PM.
- Move the day with the "Previous date" and "Next date" buttons. Tap "Next
  date" with the desc selector. The date line reads "Today (Today, Friday,
  January 1, 2027)" and changes to "Tomorrow (Tomorrow, Saturday, January 2,
  2027)". After applying, the chip shortens the day to "Sat, Jan 2" and the
  trip times add "(Saturday)".
- Read the picker back to confirm the tab, day, hour, minute and AM/PM. Then
  tap "Set" and wait about 8 seconds. Confirm the chip shows the chosen value
  with `[checked]`, then read the new cards. Cancel discards changes.

### Last available time

1. Open the picker from the time chip and tap the Last tab by its resource
   id with the res selector.
2. The wheels and date are replaced by the text "Last available transit" and
   only Cancel and Set remain. Read the sheet to confirm that text.
3. Tap "Set" and wait about 8 seconds. The chip reads "Last available time
   [checked]" and the cards show the last trips, which can fall after
   midnight and carry the next day name such as (Saturday).

## Before reporting

Report the start, destination, travel mode, the active time chip, modes chip
and route preference chip, then the first route card's route line, duration,
clock range, fare and frequency or next departure. Name the time zone for
clock times when the phone and route are in different zones. Never tap Start
or Preview for turn by turn navigation, and never book a ride service unless
the task explicitly asks for it.
