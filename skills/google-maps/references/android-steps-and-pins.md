# Place info, Plus Codes, Share, dropped pins and turn-by-turn steps on Android

Use this on Android when reading a place's details or Plus Code, dismissing the Share sheet, inspecting a dropped pin or coordinate search, measuring straight-line distance, or reading route steps without starting navigation. Checked on an Android 15 emulator with Google Maps `11.129.0103` (signed out) and `phone-cli` `0.7.7`.

## Which snapshot to read

- `snapshot -i` lists controls and leaves out most plain text. Use it to find what to tap.
- Use a full `snapshot` to read the place title, rating, category, pin coordinates, measured distance, route totals and travel mode names.
- On `phone-cli` `0.7.6` and older, a full `snapshot` also marks the visible title, rating and coordinates on a collapsed place card as `[occluded by eN]`. Update to `0.7.7` or newer, which fixes this.
- Distances and times can contain non-breaking spaces (`U+00A0`, `U+202F`). Normalize them before matching text such as `0.6 mi` or `7:30 AM`.

## Cold start, signed out

- A sign-in screen can appear first. Tap `SKIP` to continue signed out.
- The bottom bar can show five tabs (`Explore`, `Go`, `Saved`, `Contribute`, `Updates`). Match tabs by label.

## Place details and Plus Code

1. Swipe the place sheet up until `"See all place information"` shows in `OVERVIEW`, then tap it. This opens the `ABOUT` tab.
2. Read the address, floor, status, website and Plus Code there (for example `Floor 1` and `P2X7+9P New York`).

- `Tickets` on a business card and `Add label` on a dropped pin can be unnamed buttons in `snapshot -i`. Read their labels from a full `snapshot`.
- A sponsored ticket card marked `"About this ad"` can sit above the other ticket prices. Skip it when reading prices.

## Share sheet

- `"Share <place>"` opens a sheet inside Google Maps. It shows share targets and `"Copy to clipboard"`, but no link or address text to read.
- Ask the user before tapping a share target or `"Copy to clipboard"`.
- Tap `"Close"` to dismiss it. You return to the tab you were on.

## Dropped pins and coordinates

1. Search `lat, lon`, for example `40.7580, -73.9855`. A small sheet opens with the coordinates as its title.
2. Tap that title to expand the sheet. A plain upward swipe moves the map and leaves the sheet closed.
3. Read the decimal coordinates and Plus Code (for example `Q257+5QX New York`). `"Measure distance"` is on the same sheet.

## Measure distance

- Panning the map updates the distance straight away, before you tap `"Add point"`. The first reading may not be zero.
- Take a new snapshot after every pan. The old refs return `stale_ref`.
- Two buttons are named `"Navigate up"`. Use the one inside `start_section` to leave the tool and return to the pin.

## Route steps

1. Open a directions link with the `travelmode=` you need.
2. Wait about 3.5 seconds after the route loads, then take a new snapshot. The screen keeps changing after `"Steps"` first appears, so tapping straight away can return `stale_ref`. If that happens, pick the ref again from the snapshot in the error.
3. Tap `button "Steps"`. Ignore the covered `text "Steps"` elsewhere on the sheet.
4. Read the steps, total time and distance from a full `snapshot`. The steps are open when the footer button reads `"Show map"`.

- In `snapshot -i`, unselected travel modes show only a time, so Driving, Ride service and Bicycling can all read `6 min`. Read the mode names from a full `snapshot` before switching.
- After you switch modes, `"Finding best route..."` can show for a second or two. Take another snapshot before reading the route. If it stays, reopen the link with the right `travelmode=`.
- Never tap `"Preview"` or `"Start"` unless the user asks for it.
