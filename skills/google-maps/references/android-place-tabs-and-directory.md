# Place sheet tabs, Menu, Directory and About on Android

Use this on Android when expanding a place sheet, reading full contact details or Plus Code in About, checking a venue's Directory, reading structured restaurant menu prices, verifying negative attribute rows, or opening the Share sheet safely. Observed on an Android 14 emulator (Pixel 6 AVD, SDK 34), Google Maps 11.71.0300 and phone-cli 0.7.7, signed out.

## Cold start and search reliability

1. After a cold start, dismiss any Sign in prompt by tapping `SKIP` unless the user asked to sign in.
2. When no place card is open, tap the search box before typing. When a place card is already open, use the top toolbar `Search` button (by description) to open search directly rather than tapping the outer `com.google.android.apps.maps:id/search_omnibox_container`, which can leave a prior place card active.
3. Type into `com.google.android.apps.maps:id/search_omnibox_edit_text` by resource ID with the submit option, then take a full snapshot to verify the opened place title before reading details. Interactive-only snapshots omit the place title, rating, review count, category, price range and open status because they are plain text nodes.
4. A first-run coaching bubble ("To see the full map, swipe up on the search bar") can steal accessibility focus and mark nearby chips as occluded. Ignore the bubble and act on the place sheet directly.

## Expand the place sheet reliably

- On taller cards such as restaurants with price ranges and separate Takeout hours, a generic upward coordinate swipe across the lower half can land inside the horizontal photo carousel and fail silently.
- Do not expand the sheet by matching the place name as plain text when it equals your search query: the search bar at the top carries the same text, causing `ambiguous_match` (index 0 re-focuses Search).
- Expand deterministically by tapping `com.google.android.apps.maps:id/business_place_card` by resource ID, or by tapping the place title's snapshot ref from a fresh full snapshot.

## Jump to About, Plus Code and weekly hours

- On Android 11.71.x, place tabs appear in all caps (`OVERVIEW`, `TICKETS`, `DIRECTORY`, `MENU`, `REVIEWS`, `UPDATES`, `ABOUT`) and `ABOUT` frequently overflows off the right edge of the tab strip.
- Rather than swiping blindly across the tab strip, scroll `OVERVIEW` down once and tap `See all place information` (by description). This jumps straight to `ABOUT` and reveals fields omitted from `OVERVIEW`, including Phone Number, Plus Code and any "From the owner" note.
- Order matters: expanding the Hours row on `OVERVIEW` exposes all seven days and holiday notices in the full snapshot, but pushes `See all place information` below the viewport. Either open `See all place information` first, or scroll past `Suggest new hours` before tapping it.
- On landmarks with a Tickets card in `OVERVIEW`, check the `Official Site` row first (which may read `Free`) before quoting paid third-party reseller rows below it.

## Avoid duplicate selector collisions

- Text selectors in `phone-cli` are case-insensitive. When a tab shares a name with a pinned bottom action button (such as `DIRECTORY` and `Directory`, or `TICKETS` and `Tickets`), tapping by text alone fails with `ambiguous_match`. Pass index 0 for the tab, or tap the tab's current snapshot ref.
- Pinned bottom action controls (`Call`, `Directory`, `Share`, `Save`, `Reserve`) nest an inner button inside an outer button with the exact same content description, so bare description selectors also fail with `ambiguous_match`. Pass index 0 or use the snapshot ref.

## Venue Directory tab

- Inside `DIRECTORY`, distinguish the in-venue search field (`com.google.android.apps.maps:id/placesheet_search_box`, which has no text or description label) from the top toolbar `Search` button (which launches a global map search).
- Partial free-text terms in `placesheet_search_box` (such as searching "shop" for a gift shop) can hide the filter chips and return "No results found". Clear the box with `Clear`, then tap a category chip (`Food & Drink`, `Shopping`, `Recreations`, `Services`) once.
- Check that the chip shows `checked` in the next snapshot. Tapping an active chip a second time toggles the filter back off.
- Report a sub-listing's own name, rating and closing hours separately from the parent venue, since indoor shops and restaurants often keep different hours from the main attraction.

## Restaurant Menu sub-tabs

- Tapping `MENU` opens on `Highlights` by default, which shows popular dish titles with no prices or dietary markers.
- Switch to the category sub-tabs directly beneath the main tab strip (such as `All Day`, `Breakfast`, `Drinks`) and take a full snapshot to read dish names, descriptions, dietary markers such as `(V)` or `(Ve, V)`, and exact prices directly from the accessibility tree without opening external links.

## Read About attributes with polarity

- Across all `ABOUT` sections (`Service options`, `Highlights`, `Accessibility`, `Amenities`, `Planning`, `Payments`), always read the enclosing parent view's description, never the child text label alone.
- A negative attribute can wrap a bare positive-looking child text node (for example, parent `Does not have assistive hearing loop` wrapping child text `Assistive hearing loop`) or appear as a parent node with no child text (for example, `No wheelchair accessible parking lot`).

## Permission gates

- Never tap `Reserve a table` (which appears both inside `OVERVIEW` and in the pinned bottom action bar), `Call`, `Add to contacts`, `Suggest an edit`, `Edit features`, `Save ... to lists`, or `Add photos` without asking the user first.
- If the user asks to inspect sharing options, open `Share` with index 0 and stop at the Maps Share sheet (`Messages`, `Gmail`, `Quick Share`, `Copy to clipboard`). Never send to any app or contact without explicit confirmation; dismiss with Android Back.
