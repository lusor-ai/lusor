# Android stops, pickup changes and scheduled rides

Use this guide to add or remove a stop, change the pickup point, or read prices
for a later time. Checked on a real Moto G60 with Android 12, Uber 4.661.10004
and phone-cli 0.7.8, in English in Visakhapatnam, India. Other versions and
regions can differ.

This file avoids double hyphens, so options are named in words: the desc, text,
res and index options of `phone tap`, and the ms option of `phone swipe`.

## Never book by accident

- `"Choose <ride>"` requests a ride now. `"Reserve <ride>"` books a scheduled ride.
  Tap either only when the task asks you to book.
- Setting a stop, a pickup or a time books nothing. Report it as a price check,
  not as a booked or scheduled ride.

## Choosing places

[ride-list-and-prices.md](ride-list-and-prices.md) covers entering a route and
reading prices. For these flows, also:

- Before typing, take a snapshot and check which box is `[focused]`. If the tap
  on a box failed, typing still returns ok and fills the other box.
- Choose results with the desc option and the full label. Results move while
  they load, so a ref often fails with `stale_ref`.
- Always pick a result. Typed text that was not picked is lost when you open the
  stop editor.

## Change the pickup

1. In "Plan your ride", tap the pickup box by its resource id,
   `com.ubercab:id/ub__location_edit_search_container_pickup`. Its label
   contains the current address, so a fixed label does not match.
2. Check that the focused input is under `ub__location_edit_search_pickup_edit`.
3. Type with the clear option and pick a result.
4. From the ride list, tap the `"<pickup> to <destination>"` title to edit. With
   no stops, this opens the planner with the **pickup** box focused, not the
   destination.
5. Check the new pickup in the ride list title and read the prices again. With
   no stops, the title is enough and the planner need not be reopened.

## Add or remove a stop

1. In the planner, tap "Add another destination". The label matches twice, so
   pass index 1.
2. The editor lists the pickup, then the stops in order. The last one is the
   final destination. Fill the first "Add stop" row, then the next one.
3. Check the order in a snapshot, then tap "Done". This opens the ride list and
   books nothing.
4. The ride list title shows only the first and last place, with or without a
   stop. The check in step 3 is enough. If you are unsure later, tap the title
   and read the editor.
5. To remove a stop, tap `"Remove <place> <number>"` in the editor, check the
   remaining rows, and tap "Done". The numbers change after each removal.

## Prices for a later time

1. On Home, tap "Later", then "Where to?" with the text option on the "Reserve a
   ride" page. Set the pickup, then the destination. "Choose a time" opens when
   both are picked.
2. If you are already in the planner, tap the "Pickup time" button, then "Later",
   then "Done". "Pickup later" does not mean a time is set. Pick the pickup
   result again to open "Choose a time".
3. The wheels show as "Date", "Hour" and "Minute" with no values in any
   snapshot. **Take a screenshot to read them.** The drop-off line shows a time
   but not the date, so it does not change when only the date is wrong.
4. Measure the height of one row on the screenshot, about 83 pixels on the test
   phone. Swipe up on one wheel by rows to move times the row height, and down
   to go back. One slow swipe can move many rows: 830 pixels in 2500 ms moved
   10. Start each swipe on the wheel itself, not below it. Set all three wheels,
   then take one screenshot and correct any that are off.
5. Tap "Continue". This opens the ride list and books nothing. The selected ride
   shows the date and time, for example "Pickup at 23:34, Sat, 2 Jan". Check
   both there. Other rows show only the time.
6. Stop before `"Reserve <ride>"` and report the prices.

On the scheduled list, tapping the title did nothing. Use "Back" to reach the
time picker. **A second "Back" opens the list for a ride right now**, while the
planner can still say "Pickup later". When the price is read, you are done: no
cleanup is needed. If you go on to another trip, check the "Pickup time" button
first.

## Report

Give the stops in order, destination, date and time, and each price as shown.
Include the pickup address only when the task asks for it or asks you to confirm
a pickup change, matching the top-level Uber skill rule. Prices change within
minutes, so compare routes close together. Leave out saved places, recent
addresses and the distance shown beside results.
