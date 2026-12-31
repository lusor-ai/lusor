# Schedule a transit trip on Android

Open directions, check both endpoints and select Transit. Tap the time chip
under the mode tabs. It starts with `Leave`, `Arrive` or `Last available time`.
If the chip or the route rows are below the screen edge, pull up the Public
transport sheet by its handle.

## Depart at or arrive by a given time

1. Choose `Leave` for a departure or `Arrive` for an arrival deadline. Use the
   date arrows and read the full date, including its weekday. Read the hour,
   minute and AM or PM from the center row of the picker.
2. Check what the app applied before reporting. On Maps 25.11, the initial
   chip and picker can show the device clock, but an explicit `Arrive` time was
   applied in the itinerary's time zone. For a New York deadline of 7:00 AM,
   enter 7:00 AM, then read the date and time on the applied chip and verify a
   public transport itinerary arrives by that deadline in New York time.
3. Tap `Set`, wait for the public transport list to refresh, then read both
   the applied chip and the trip row. Use the arrival in the row for the
   itinerary and the chip for the requested deadline.

## Last service or return to current departures

- `Last` replaces the date and time controls with `Last available transit`.
  Read the new dialog before tapping `Set`, since the button moves. Check for
  `Last available time` on the result screen and read any weekday in the trip
  row. It may show a departure after midnight. The `Last` dialog has no date
  control, so don't use it to claim last service for a specified future date.
- To return to current departures, reopen the chip and tap `Reset to current
  time`. If `Last` hides that control, switch to `Leave` first. Reset selects
  `Leave` and `Today` while the picker is still open.
  Tap `Set` and check that the chip shows `Leave` with a time, and that public
  transport rows have refreshed. An upcoming trip may be scheduled even when
  other rows show live departures.
- If a ref goes stale, take a fresh snapshot of the current screen and find
  the chip or dialog control again. Live route cards can update while the
  chip is still visible. Keep the task in directions preview.
