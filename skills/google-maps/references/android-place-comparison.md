# Compare public places and preview a route on Android

Use this to read two public place pages and preview a route between them
without using the phone's location. The flow was observed signed out on an
Android emulator with Google Maps 26.45 and 26.50. App labels and results can
change.

## Find and check each place

1. Open Maps and check that Explore and "Search here" are present. If an old
   place page is open, close it before starting.
2. Tap "Search here", type the first place and submit. Search suggestions can
   include the device's history. Do not select or report them unless asked.
3. Check the place title and location before reading its details. A unique
   match can open a place page without a results list. If the title is hidden
   behind another element, inspect the full screen tree and a labeled action
   such as "Directions to" for the place. Do not treat an obscured value as
   visually confirmed. If the location is not available, say it is
   unverified rather than treating the search text as proof.
4. Read the rating, review count, category and status that are actually
   available. Swipe the place sheet up to inspect Overview when needed.
   Record the values against the first place before moving on.
5. Clear the first search and verify Explore is back. Tap "Search here" again
   before entering the second place. Confirm its identity and read its
   requested details separately. Report holiday-hours warnings as shown.

## Preview a route between the places

1. Use explicit start and destination names supplied by the person. Do not
   use the device's location or select its re-center control. For Android
   route links and saved route-option checks, read
   [android-directions.md](android-directions.md).
2. Check both endpoints and the selected travel mode on the route screen.
   Read the duration, distance and any toll notice from the selected route.
   If a value is missing or obscured, say so instead of inferring it.
3. If the person asks for a route preview, tap Preview and verify that the
   screen says "Route preview". Report the displayed instruction as a preview,
   not as live navigation. Do not tap Start or share the route unless asked.

## Recover safely

Screen contents can update between a snapshot and an action. If phone-cli
rejects a stale ref, reselect the intended control from the fresh screen
before retrying. If Maps is no longer in the foreground, reopen the requested
public place or route and verify its context before acting. Stop and ask if
login, location access or another permission is required for the task.
