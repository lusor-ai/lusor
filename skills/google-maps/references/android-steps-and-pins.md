# Place info, Plus Codes, Share, dropped pins and turn-by-turn steps on Android

Use this on Android when reading a place's full details or Plus Code, dismissing the Share sheet safely, inspecting a dropped pin or coordinate search, measuring straight-line distance, or reading turn-by-turn route steps without starting navigation. Checked on an Android 15 emulator with Google Maps `11.129.0103` (signed out) and `phone-cli` `0.7.6` (warm local daemon).

## Cold start and signed-out layout (`11.129.0103`)

- Cold launch can show a sign-in screen with `button "Sign in"` and a focused `button "SKIP"`. Tap `SKIP` to continue signed out.
- The bottom bar on `11.129.0103` has five tabs (`Explore`, `Go`, `Saved`, `Contribute`, `Updates`), not three (`Explore`, `You`, `Contribute`). Match tabs by label.
- On the first half-sheet place card, a coaching tooltip (`"To see the full map, swipe up on the search bar"`) can appear and legitimately cover `"See nearby attractions"`.

## Place half-sheet false occlusion and full details

- On collapsed half-sheet place cards (both named businesses and dropped pins), `phone-cli` `0.7.6` marks the visible title, rating, category, wheelchair icon, verified badge and coordinates as `[occluded by eN]`, where `eN` is the sibling `com.google.android.apps.maps:id/header` `android.view.View` (`clickable=false`, bounds overlapping the top of `business_place_card`).
- Because `snapshot -i` drops occluded nodes, always run a full `snapshot` (or take a screenshot) to confirm the place title, rating, category and coordinates before expanding the sheet.
- On the action button row, `Tickets` (business cards) and `Add label` (dropped-pin cards) can appear as unnamed `button` nodes in `snapshot -i`. Run full `snapshot` to read their child label nodes.
- Phone numbers, floor info and the Plus Code are tucked under `button "See all place information"` in `OVERVIEW`. Tapping it switches to the `ABOUT` tab, where the Plus Code (for example `P2X7+9P New York`) and floor label (for example `Floor 1`) appear alongside the full description, address, status and website.
- In `OVERVIEW`, a sponsored ticket ad block marked `"About this ad"` can sit directly above `"Better to book in advance"`. Skip sponsored cards when reading prices or booking links.
- Normalize non-breaking spaces (`U+00A0` and narrow no-break space `U+202F`) when matching times (`7:30 AM`) or distances (`0.6 mi`, `500 ft`).

## Share sheet (read-only and safety)

- Tapping `"Share <place>"` opens an in-app Google Maps share sheet (`app=com.google.android.apps.maps`), not the system share sheet.
- The accessibility tree exposes `"Sharing as"` (blank when signed out), share app targets and `"Copy to clipboard"`, with no URL or address preview text in either `snapshot -i` or full `snapshot`.
- Ask the user before tapping any share target or `"Copy to clipboard"`.
- Dismiss with `"Close"`. Note that `snapshot -i` labels the outer wrapper `"Close"`, while full `snapshot` shows an inner `image "Close"`; target the current ref from the snapshot you just read. Closing returns directly to the same tab (`ABOUT`, `OVERVIEW`, etc.).

## Dropped pins and coordinate lookups

- Searching `lat, lon` (for example `40.7580, -73.9855`) opens a dropped-pin half-sheet showing DMS (`40°45'28.8"N 73°59'07.8"W`) and 6-decimal coordinates (`40.758000, -73.985500`). Both can be marked `[occluded by eN]` by `com.google.android.apps.maps:id/header` in `phone-cli` `0.7.6`.
- Swipe the sheet upward to expose `"Measure distance"`, 7-decimal coordinates (`40.7580000, -73.9855000`), the Plus Code (`Q257+5QX New York`) and `"Add a missing place"`.

## Measure distance quirks

- Tapping `"Measure distance"` opens the ruler tool with two nodes labeled `"Navigate up"` in the top app bar: the left arrow in `start_section` exits the tool, while the right `X` icon in `end_section` is also mislabeled `"Navigate up"`. Never match `"Navigate up"` by bare text; target the `start_section` button by ref (or verify with a screenshot).
- Panning the map updates the live distance readout immediately (for example `0 ft` to `0.1 mi`, with `U+00A0` before the unit) even before tapping `"Add point"`. `snapshot -i` omits the distance text, so read it from full `snapshot` or a screenshot.
- `"Add point"` appears twice: `text "Add point"` (label) and `view "Add point"` (the FAB inside `footer_fab_container`). Always re-snapshot after panning because `swipe` invalidates the previous snapshot refs.

## Mode tabs, stuck loading and turn-by-turn Steps

- In `snapshot -i`, unselected mode tabs drop their mode name and show only the duration (so `Driving mode: 6 min`, `Ride service: 6 min` and `Bicycling mode: 6 min` all read `view "6 min"`). Always read `directions_mode_tabs` from a full `snapshot` before switching modes.
- Switching from a `travelmode=` deep link (such as `travelmode=walking`) to another mode tab (such as `Driving`) can update the tab duration (`5 min`) while leaving the bottom sheet stuck on `"Finding best route..."` with skeleton placeholders. If `"Finding best route..."` persists past a few seconds, reopen the directions link directly with the target `travelmode=` parameter (for example `travelmode=driving`).
- After a route loads, `com.google.android.apps.maps:id/scalebar_widget` can auto-hide and shift element refs, causing `stale_ref` when tapping `Steps`. Wait roughly 3.5 seconds after opening a directions link so the map settles (or re-read the fresh snapshot returned by `stale_ref`) and pass the current `seq` with the ref for `button "Steps"` inside `trip_details_footer_layout`.
- The route summary sheet also contains an occluded duplicate `text "Steps"` behind `button "Preview walking navigation"` (or `"Preview driving navigation"`). Tap `button "Steps"` in the footer, never bare `"Steps"`.
- Full `snapshot` is required to read route totals (`15 min`, `(0.6 mi)`, `Mostly flat`, `via E 42nd St and 5th Ave`), `Traffic predictions` and every turn-by-turn instruction row inside `details_cardlist`. `snapshot -i` omits all of them.
- On the Steps sheet, the footer button switches from `"Steps"` to `"Show map"`. Never tap `"Preview"` or `"Start"` unless the user explicitly asks to start navigation or step through preview mode.
