# Filters, results and layers on Android

Use this on Android to filter a search, read the filtered results or change map
layers. Checked on a real phone with Google Maps 26.50 in English.

## What the screen tree leaves out

Take a screenshot for these, because the tree doesn't list them:
- The name, rating, review count, price and hours on a result card.
- The options of an open day or time menu, on versions that leave them out.
- The days and times in a place's Hours card.

## Set filters

1. Search, then tap the "More filters" icon at the left of the chip row. The
   icon and its button share that label, so tap it by its ref.
2. Choose in the Filters sheet. Refs change after each choice, so take a new
   snapshot before the next tap.
3. Read the checked options back, then tap Apply.
4. Check the chips above the list. Active chips are checked, and some sit off
   screen to the right. Swipe along the chip row to see them all.

- The sections depend on the search. Restaurants may offer Cuisine. Hotels
  offer dates, guests and price per night, with dates and two adults already
  filled in. Name those values when you report a hotel price.
- Price: drag the handle, then read the slider's value back.
- To remove one filter, tap its checked chip.
- To remove them all, tap Clear and then Apply. Clear alone changes nothing in
  the results.
- A new search starts without the old filters. Set them again.

## Check a rating and a minimum review count together

On Android 17 with Maps 26.14.09 in landscape, the results pane showed
a checked rating while the review count filter was out of view.

1. In More filters, find Rating and Number of reviews. If only the second
   heading fits above Apply, scroll inside the sheet to reveal its choices.
   Both groups have an Any option.
2. Read both checked labels together before Apply, for example "4.5 stars"
   under Rating and "1000+" under Number of reviews. After selection,
   "1000+" can swap positions with "Any" in the tree. Match by group and
   label each time.
3. After Apply, check "4.5+", then swipe left along the chip row and take
   another snapshot. Look for a checked "1,000+ reviews". The sheet says
   "1000+" but the chip adds a comma and a word. The rating may have
   scrolled out of view by then. Keep both readings from the same search.
   If the count is still unclear, report it as unverified.
4. Scroll the list pane and compare each card's star rating and count in
   parentheses with both limits. Keep the name and both values together.
   Nearby map pins can show lower ratings and omit the count.

## Filter by day and time

1. Under Hours tap Custom, then tap the day.
2. Tap the day you need in the open menu. If the tree doesn't list the days, take
   a screenshot to find it.
3. Do the same for the time. Swipe up inside the menu to reach later hours.
4. Read both values back, then tap Apply.

The filter uses the next date with that weekday, as the chip shows ("Open Jan 1,
Fri 8PM"). Each card then shows that day's hours. If the date is a holiday, open
the place and check its Hours card for "Holiday hours" or "Hours may differ",
and report the note.

## Read the results

- Several ads can come first, and more can sit between results. Some are for
  another kind of place, and ads ignore the filters. Skip every card marked
  "Sponsored" unless the task explicitly asks for the first result of any kind.
- A checked filter doesn't prove that a result meets it. With "4.5+" checked, the
  list can still hold places rated 4.2 that aren't ads. A price limit also lets
  through a range that only starts below it, such as £20 to £70 under £50.
- When the task asks for the first result, report the first card that isn't an
  ad and stop there (unless the task explicitly asks for the first result of any
  kind). Read its rating and price, and if they miss the limit, say so in the
  answer.
- Call, Website and Reserve buttons and reservation times sit among the results.
  Start a swipe on a card's text or the gap beside it, never on those buttons.

## Read a place's hours

1. Swipe the place sheet up to the Hours card in Overview.
2. When it stops moving, take a new snapshot and tap the card's arrow by its ref.
   The tree labels it "Collapsed". Links to the place's website can sit just
   below it, so don't tap by position.
3. Take a screenshot to read the week.

Tapping the open status line under the name doesn't show the hours.

## Change layers

1. Tap Layers and note every checked option before you change anything.
2. Tap the option you need, then read all of them again. One layer can switch
   others off: Traffic and "Public transit" replace each other, and "Raised
   buildings" switches off "Public transit" and Bicycling.
3. Tap "Close menu".

After Maps is closed and reopened, Satellite goes back to Default while Traffic
stays on. To put things back, restore each option you noted and read the sheet
once more.

### Check a layer change that appears to do nothing

On Maps 25.11.01.735126028, signed out on an Android 16 emulator, a tap on
Traffic succeeded at country scale but the checkbox stayed off. The brief
warning about zoom or region was visible on screen and absent from the
interactive tree.

1. If Traffic stays unchecked, stop tapping. Close the menu and center the
   requested area at city scale. For example, for central San Francisco,
   open `geo:37.7749,-122.4194?z=14`. Reopen Layers and check the state
   before retrying once. If Traffic is still unavailable, report that.
2. For a cycling view with Terrain as the base and Bicycling as the
   only travel overlay, check Traffic too. Switching from Satellite to
   Terrain left Traffic on, and selecting Bicycling did not clear it.
   Clear only the checked overlays the user wants removed.
3. When switching from cycling to transit, check Bicycling again after
   choosing Default and Public transit. Both travel overlays can stay on.
   If the tree is empty, take another snapshot before acting. A second
   tap could undo a change that already worked.
4. Close and reopen Layers to verify the requested combination. Report
   which controls are checked. A checked box alone cannot confirm live
   road conditions.
