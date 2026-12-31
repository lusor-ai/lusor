# Additional Android flows and v11.129.0103 differences

Use this guide on Android when a task involves place photos, the sticky action strip, Share, signed-out Save, in-app directions with a future departure or arrival time, full About attributes outside Accessibility, Directory browsing, Search this area, or Offline maps. Checked on Google Maps 11.129.0103 in English (US), signed out, on Android 15 (API 35).

## Version differences: v11.129.0103 vs 26.x

Earlier Google Maps reference guides were checked on 26.14 and 26.50. Older builds such as 11.129.0103 differ in several controls and labels:

- Bottom navigation bar: v11.129.0103 has five tabs (Explore, Go, Saved, Contribute, Updates), while 26.x reference guides have three tabs (Explore, You, Contribute).
- Explore category chips: v11.129.0103 shows Restaurants, Gas, Parks, Groceries, while 26.x shows Restaurants, Hotels, Coffee, Shopping.
- Place sheet tabs: v11.129.0103 uses uppercase text with title case description (OVERVIEW, TICKETS, DIRECTORY, MENU, REVIEWS, UPDATES, ABOUT) and had no PHOTOS tab on the landmark or restaurant tested, while 26.x uses title case tabs including Photos.
- Signed-out Save prompt: v11.129.0103 opens an "Add account" dialog with only a "Cancel" button, while 26.x offers "Not now" or close.
- Transit time picker tabs: v11.129.0103 shows Leave, Arrive, and Last rather than "Depart at" or "Arrive by".
- About Accessibility labels: v11.129.0103 (English US) omits hyphens (for example "Has wheelchair accessible entrance" and "restroom"), while 26.x regional guides use "Has wheelchair-accessible entrance" and "toilet".

Normalize Unicode whitespace when matching or parsing labels: time strings use narrow no-break spaces (for example `10\u202fPM`, `11:59\u202fAM`), distances and file sizes use non-breaking spaces (for example `2.1\xa0mi`, `415\xa0MB`), and transit route names contain zero-width spaces (`\u200b`).

## Reliable screen reads and controls

- Use full snapshots instead of interactive-only snapshots on search result lists. In v11.129.0103, interactive-only output omits place titles, ratings, addresses, and hours while keeping only action buttons such as Directions, Menu, and Call.
- Focus fake search boxes before typing. Tapping "Search here" opens a separate input screen; typing immediately after the tap in one combined fill call can drop the first characters (for example, typing a full landmark name can land missing its prefix). Tap "Search here" first, wait until the search input screen settles, take a fresh snapshot, type into the active input, verify the text landed intact, and then submit.
- Ignore false occlusion tags on expanded place sheets. With the place sheet expanded, the Android hierarchy can still include hidden map buttons (such as Street view or the location services button) later in sibling order, causing occlusion annotators to mark completely visible foreground nodes (the place title, REVIEWS, ABOUT) as occluded. Verify visibility from the sheet layout or a screenshot before skipping a tab.
- Keep scroll amounts at 0.45 to 0.50 when scrolling inside sheets or lists. Using an amount of 0.90 starts inside the Android status bar gesture zone and pulls down the Quick Settings shade instead of scrolling Maps. If `com.android.systemui` appears, press Back once or twice until `com.google.android.apps.maps` returns.
- Never chain a swipe after a tap without checking that the tap succeeded. On dynamic Maps screens (Directions, search results, Explore, Offline maps), the snapshot sequence can bump between reads and return a stale ref error. A blind follow-up swipe lands on the previous screen (for example scrolling a Sponsored card carousel instead of panning the map). Re-read the snapshot and retry the fresh ref first.

## Place photos and Updates on v11.129.0103

1. Open the place sheet and confirm the title at the top.
2. Scroll the tab strip horizontally at the tab row height to verify available tabs. On v11.129.0103 there is no standalone PHOTOS tab on the tested landmark or restaurant; photos open from the hero media carousel above the tabs, and visitor or owner posts sit under UPDATES.
3. Tapping a hero photo thumbnail opens the fullscreen viewer directly (with React, Share place, Save, Overflow menu, and Close). It does not show a photo category chip grid on v11.129.0103. If a task asks for category chips (such as Menu or Inside), report explicitly that this version opens fullscreen directly and check whether MENU or UPDATES covers the request.
4. Tap Close to exit fullscreen back to the exact place sheet. Confirm the place title is still shown.
5. Under UPDATES, two sub-tabs appear: "By owner" and "By visitors" (selected by default). Do not report reviewer or visitor names unless the task explicitly asks for them.

## Sticky action strip, Share, and signed-out Save

- While scrolling inside Overview, Directory, or About, a sticky action strip sits at the bottom of the screen (Directions, Tickets if available, Call, Directory if available, Share, Save). Buttons beyond the right edge are clipped or absent from the tree until you swipe left along the strip height.
- Duplicate labels occur inside each button (both a button container and child view share the same description). Pick the button ref uniquely from a fresh snapshot.
- Tapping Share opens an in-app Maps share bottom sheet (with Close, app targets, and Copy to clipboard). Inspect options without sending or copying unless asked, then tap Close.
- Closing Share resets the sticky action strip back to the left edge, hiding Save off screen again. On a Directory tab, tenant cards expose their own "Save <tenant> to lists" buttons, so a generic text match for Save will hit a tenant instead of the parent place. Always re-scroll the sticky strip and match the exact description "Save <place name> to lists".
- When signed out with no Google account, tapping Save opens an "Add account" dialog with only a "Cancel" button. Tap Cancel and confirm the parent place sheet is still open. Do not attempt to add an account. Unlike closing Share (which resets the strip left), cancelling Add account leaves the sticky strip scrolled right, so swipe right along the strip before tapping Directions again.

## In-app directions and future Leave, Arrive, or Last time

1. Start from the place sheet or Explore and tap Directions. On the empty route form, tap "Choose start location", wait for the search input screen to settle, type the origin, verify the full text landed, and submit.
2. Confirm both start location and destination text on the route screen before switching modes.
3. Select the travel mode tab by the start of its label (for example "Transit mode:"). If a stale ref error occurs due to live traffic updates bumping the sequence, take a fresh snapshot and retry once. Confirm the tab reports selected.
4. On Transit, the time chip reads "Leave <time>" (using the device clock). Note that trip cards display local trip time, which can differ from the device time zone.
5. Tap the Leave chip to open the picker. The three tabs are Leave, Arrive, and Last (not "Depart at" or "Arrive by"). Adjust Hour, Minute, AM or PM, and the Previous date or Next date buttons. Note that whichever AM or PM value is currently selected appears as an input while the opposite choice appears as a button. Re-read the picker after toggling AM/PM or date to confirm values landed.
6. Tap Set and wait for route cards to refresh. The Leave chip now shows the scheduled date and time (and its description appends ", Some options already applied"). Verify the new trip times and durations against the trip's local time zone, and note the mode tab duration can differ slightly from the first trip card duration.
7. Stop before tapping Preview or Start unless the user explicitly asks to start navigation.

## Full About attributes and Directory

1. Open the ABOUT tab and confirm it is selected. Do not tap "Suggest an edit" or "Edit features".
2. Scroll with an amount of 0.45 to 0.50 so section headings (such as Service options, Highlights, Popular for, Accessibility, Offerings, Dining options, Amenities, Atmosphere, Crowd, Planning, Children, Parking, Pets) are not skipped across frames.
3. Always read the parent row's accessibility description, not only the child text. Negated rows omit the negation from the visible text:
   - Description "No takeout" has text "Takeout".
   - Description "No delivery" has text "Delivery".
   - Description "Doesn't accept reservations" has text "Accepts reservations".
   Never report a positive claim from child text alone.
4. Report absent sections (such as Payments or Questions & answers) explicitly as not listed on Maps rather than assuming a value.
5. On venues with a DIRECTORY tab, tapping DIRECTORY can snap the horizontal tab strip back to the left edge, moving UPDATES and ABOUT off screen again. Swipe the tab strip again before returning to ABOUT.

## Map pan, Search this area, and Offline maps (signed out)

1. After tapping a category chip such as Restaurants, Google Maps opens the results list over the map. Check for Sponsored cards before reading results.
2. Tap "View map" (handle any stale ref error before continuing), confirm the tap succeeded, and then pan the map horizontally away from the center.
3. Wait for the "Search this area" pill to appear above the map, tap it, and confirm it disappears as results refresh. "View list" returns to the updated list.
4. To check Offline maps while signed out, tap Clear on search (if needed) to return to Explore, then tap the account avatar labeled "Sign in" (retry once on stale ref).
5. Tap "Offline maps". Note the warning that any map downloaded while signed out will be deleted when signing in.
6. Tap "SELECT YOUR OWN MAP" (all caps). Wait 2 to 3 seconds for the asynchronous text "Download will use up to <size> of your free space" to appear before reading the estimated size or tapping Close or Download. The size row inserts above the footer and shifts button refs, causing a stale ref error if tapped too early.
7. Stop before tapping Download unless the user explicitly approves the storage download. Tap the button with description "Close" (its text field is empty; the visible "Close" text sits on a child view) to cancel back to Offline maps.
