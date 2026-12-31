---
name: opentable
description: "Navigate and automate the OpenTable Android app. Use when searching restaurants, applying filters, changing party size, date, or time, and viewing available reservation slots."
keywords: [opentable, restaurant, dining, reservation, food]
platform: android
app_package: com.opentable
author: InfernoTJ
---

## Navigation & Key Controls

- Read the bottom sheet and header controls first; ignore occluded Google Map pins at the top of the snapshot.
- Quick filter bar: tap visible cuisine labels (for example "Italian") to filter immediately.
- All Filters sheet: tap `com.opentable:id/search_results_header_contextual_all` even if `snapshot -i` marks it `[occluded]` by the quick-filter recycler view. The filter sheet exposes Sort and Distance radio buttons plus expandable sections (Price, Neighborhood, Offers, Seating Options, Award-winning, Accessibility, Special Features) and Cancel, Clear all, and Apply buttons.
- Party size, date, and time: tap the top pill (for example "2 • Tonight at 7:00 PM"). Party size options 1 through 8 are individual radio buttons. Tap "Done" to apply.
- Search bar: tap the search header field (`com.opentable:id/search_results_header_text` or the visible "Search <city>" text), type into the focused input ("Search for places, foods, and special days"), and submit.
- Pre-confirmation stop: tap a restaurant card to inspect details or tap an available time slot button (for example "5:45 PM" or "9:00 PM") to view seating options. Stop at the reservation confirmation screen and ask the user before booking.

## Traps & Quirks to Avoid

- Map pin pollution: `snapshot -i` lists dozens of `[occluded]` Google Map marker views before interactive controls. Filter them out when selecting refs.
- Occluded All-Filters icon: the sliders icon is flagged `[occluded]` by `search_results_header_contextual_recycler`, yet tapping its ref still opens the full Filters sheet.
- Opaque date and time wheels: in the date/time bottom sheet, both spinning wheels collapse into a single `picker` node (`com.opentable:id/bottom_sheet_dtp`). Individual dates and times cannot be tapped by ref, whereas party size radios (1 through 8) work reliably.
- Missing active filter state: a selected quick filter (such as "Italian") does not expose a `selected` flag in `snapshot -i`. Confirm active filters by checking for "Clear filters" or "Revert search" text instead.
- Raw resource IDs and empty slots: unavailable timeslot boxes appear as `com.opentable:id/timeslot_empty`, and promo badges expose `com.opentable:id/timeslot_pop_points` instead of readable labels.
- Silent location reset on search: submitting a keyword search (such as "Pasta") can reset the displayed location from a city name (for example "San Mateo") to "Current Location" and replace "Clear filters" with "Revert search".
- Stale refs: OpenTable updates the screen asynchronously. Always re-read `snapshot -i` after a sheet transition or `stale_ref` error before tapping the next element.

## Verification Checks

- Confirm the top pill reflects the requested party size, date, and time before reading results.
- Confirm the location text and active filter indicator ("Clear filters" or "Revert search") match the request after any keyword search.
- Verify the target restaurant name and time slot on the pre-confirmation screen and stop before confirming any reservation or entering personal details.
