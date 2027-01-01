# Older Android layout and slow screen recovery

Checked on Maps 11.71.0300 in English, signed out, on an Android 14
Pixel 5 emulator, not a real phone. Use this when the search hint cannot
be selected, a map transition interrupts the screen tree, the place
has several tabs ahead of Reviews, or a multi-stop route shows only
one leg at the bottom.

## Search and wait for the result

- The Explore screen can expose Search here as an input hint, not as
  normal text. If the text selector finds no match, take a fresh snapshot
  and tap the input's current ref. Check that the search edit input is
  focused before typing.
- If the query is already known, a public Maps search link with the
  URL-encoded query is another way to open the app on that query.
  Confirm the actual search input or place title before reading results.
- On a slow emulator the app can open successfully even when the
  launch command reports a timeout. Inspect the foreground app before
  opening it again.
- If a snapshot fails during a place or route transition, take a screenshot
  to check the current screen, then obtain a fresh snapshot. Do not assume
  the failed snapshot means the action failed. If Android shows a System UI
  not responding dialog, use Wait once and inspect again; if persistent,
  stop and report the device blocker.

## Filter search results

- After Apply, verify both rating and hours chips are checked. On this
  older version, an ad has the short label Ad followed by a dot. Other
  parts of the same card can remain visible after the Ad label scrolls
  above the viewport. Track which card belongs to each ad while scrolling.
- Do not count the first visible rating or name as an organic result.
  Scroll past each ad card and verify an actual result's rating and open
  status. Report holiday-hour warnings and mismatches.

## Multi-stop routes and modes

- Verify origin, each stop and destination in order. On this version the
  lower card can show only the first leg while the driving mode header
  shows total time. Steps reveals the leg times beside their waypoints.
- Report total distance only if every selected leg distance is visible
  or a total is shown. Do not relabel the first leg as the full route.
- When the transit list appears without the mode header, wait for the
  header to render and take another fresh snapshot before switching modes.
  Confirm both endpoints and the selected mode after switching.

## Reveal the Reviews tab

- If Reviews is missing, expand the place sheet and inspect the horizontal
  tab strip. Cultural venues can show Overview, Tickets, and Directory
  first. A horizontal swipe beginning near the screen edge may trigger
  Android Back and collapse the sheet instead.
- Use a short horizontal swipe well inside the tab strip, away from both
  screen edges and the bottom action buttons. Check that Reviews is
  exposed, tap it and verify selection. Use the regular Android reviews
  guide for sorting and reading cards.
- If the sheet collapses, tap the visible place rating to expand it again,
  scroll to the tab strip, and use the inward swipe. Avoid Call, Tickets,
  the rating stars, posting and sharing.

## Sort reviews without tapping hidden controls

- The tab strip may need more than one inward swipe. Recheck after each
  swipe and do not select a tab until it is present.
- Reviews can expose a Sort by button in the snapshot while it is covered
  by the sticky topic-filter strip or bottom action bar. If a ref is marked
  occluded, or a screenshot shows the button partly covered, scroll the
  review content a little until the full sort chip is visible.
- Select Newest using the fresh ref, then verify Newest is checked. A tap
  can report success but select a topic chip instead. If that happens,
  deselect the unintended topic, return to Sort by and repeat with the
  visible chip. Verify no topic is selected for an unfiltered review list.
- Scroll within the review content, not from the screen edge. Read the
  current review's rating, date and text together. Do not tap rating
  stars or helpful buttons. Do not include reviewer names in the answer.
