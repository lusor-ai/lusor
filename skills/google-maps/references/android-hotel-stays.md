# Hotel dates and guests on Android

Use this for a hotel search, not an individual hotel's booking page. Checked
signed out in English (US), Maps 25.11 on an Android 16 emulator.

## Change the stay

1. Search for hotels in the city. Read the date and guest chips before
   editing. Both can already be checked. Tap the date range by fresh ref.
2. Read a full snapshot. The interactive list can omit the active date.
   The checked day marks the field being edited, not the whole stay.
   To change only checkout, tap the current checkout date at the top first.
   Otherwise your new date can replace check-in and move checkout a day later.
3. For a new stay, pick check-in first. Read both headers again. Maps can
   keep a later checkout or advance to the next day. With checkout active,
   earlier taps can do nothing even when the tap succeeds. To move arrival
   earlier, tap the check-in header first.
4. Match the full day description in the JSON snapshot (for example,
   "06 January 2027"). The grid can jump to the old checkout month after
   a new check-in. Read the month and year again. Use Previous month or
   Next month as needed before choosing the second day.
5. If a visible day is missing, compare a screenshot with the tree. In
   phone-cli 0.7.6 the Android helper skipped the 30th and, after Next
   month, an entire grid. With adb, retry the snapshot and date tap with
   `PHONE_CLI_ANDROID_DEX=0` in the command environment. Match the full
   date again instead of reusing a ref from the other tree.
6. Check both headers before Done, then verify the range on the results.
   If either date is wrong, correct it or cancel. Don't infer availability
   from a missing day or a disabled Done button.

## Check who the price covers

- After Done or Apply, the guest chip can disappear and More filters can
  show only dates. If you need the guest controls, repeat the city search
  once. Recheck all filters: a new search kept the dates but showed two
  adults after the editor showed three.
- Open the guest chip and read the full sheet. If it lists only Adults,
  cancel and say child occupancy isn't confirmed. Never count a child as
  an adult to make the totals match.
- To change the count, use the button ref for Increase or Decrease. A
  second view shares its label. Read the number in a full snapshot, not
  just the interactive controls. In More filters, check both dates and
  the count together before Apply.
- Verify the count on the results for those dates. A value in the editor
  alone doesn't prove which stay was priced. If the count disappears or
  reverts, don't quote a rate for the requested party. Stop before opening
  an offer, contacting a hotel or booking without explicit approval.
