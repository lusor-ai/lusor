# Place tabs and transit departures on Android

Use this on Android when opening the `About`, `Photos`, `Directory`, or `Tickets`
tabs on a place sheet, searching from Explore, or reading a transit station
departure board. Checked on Google Maps `25.36.02.800913331` (signed out) on an
Android 16 emulator (`sdk_gphone64_x86_64`, API 36) with `phone-cli 0.7.6`.

## Starting Maps and searching from Explore

- Cold launch with `open` can time out after 10 seconds, and an immediate
  snapshot can fail with `uiautomator dump failed: exit 137`. Check the active
  activity and retry after a few seconds. Warm `open` calls with a Maps search
  URL succeed cleanly.
- On the signed-out onboarding screen, the dismiss control is labeled `Skip`
  (beside `Sign in`). Tap `Skip` to stay signed out.
- Explore feed cards load asynchronously and shift element refs between turns,
  so `stale_ref` errors are common on `Search here`.
- Selector matching on text `"Search here"` fails with `not_found` because the
  label lives on a non-clickable inner `TextView` while the clickable `EditText`
  carries resource id `search_omnibox_text_box` and `content-desc` `"Search
  here"`. Target resource id `search_omnibox_text_box` (or `desc` `"Search
  here"`), confirm the focused `search_omnibox_edit_text`, then type and press
  Enter.

## Read full screen text and verify ads visually

- Interactive-only snapshots on the half sheet and Overview omit the rating,
  review count, category, open status, `Official Site` badge, ticket prices,
  and `From the owner` notes. Use `phone read` (full tree) on the expanded
  sheet and on `About`, `Directory`, and `Tickets`.
- Even `phone read` can omit the merchant name, rating, category, and hours of
  a `Sponsored` card in search results, leaving only `Sponsored`, `About this
  ad`, and `Visit Site`. Take a screenshot whenever you inspect a search result
  list and skip Sponsored cards unless explicitly asked for them.

## Navigating place sheet tabs

- Swipe the place sheet up before looking for tabs. Tabs such as `Updates` and
  `About` can sit off screen to the right, so swipe left along the tab row
  itself rather than lower inside the card body.
- `Tickets` appears in three places on the same screen: the action button, the
  place tab, and the section header inside Overview. Pick the tab by its fresh
  ref rather than by text alone.
- `phone-cli 0.7.6` can mark visible tabs, `Activate to expand`, `9 more
  options`, and transit action labels as occluded by sticky headers or hidden
  map controls (`Location services disabled...`, `View Street view imagery...`).
  Confirm visually when unsure, and target tabs by resource id where available
  (such as `photos_tab_view`).

## About tab

- Use `phone read` to capture `From the owner`, `Details`, address, hours,
  website, phone number, Plus Code, and structured feature sections (`Service
  options`, `Highlights`, `Accessibility`, `Amenities`, `Planning`, `Children`).
- Hours strings contain a narrow no-break space (`U+202F`) before `AM` or `PM`.
  Normalize whitespace before comparing times.
- Stay read-only. Never tap `Suggest an edit` or `Edit features` unless asked.

## Photos tab

- Filter cards live inside `collection_sets_carousel` (`All`, `Latest`,
  `Videos`, and venue topic collections). Confirm the `selected` state after
  tapping a collection card.
- In compact snapshots, video thumbnails (`photo_gallery_video_thumbnail`) can
  show only their duration (such as `0:27`) instead of `Thumbnail #N`.
- Under `Latest`, multiple thumbnails can share the identical label `"Just
  now"` even when the collection chip reports an older age (such as `Latest 2
  days ago`).
- In the fullscreen lightbox (`lightbox_view_pager`), swiping horizontally may
  leave the contributor metadata label unchanged. Verify visually before
  reporting that a swipe moved to a new photo, and press Back to return to the
  grid.
- Ask before liking, sharing, saving, or tapping `Add a photo`. Omit
  contributor names from reports unless the task asks for them.

## Directory tab

- Use `placesheet_search_box` to search inside a venue.
- Category chips (`Food & Drink`, `Shopping`, `Recreations`, `Services`) expose
  duplicate button nodes. Read indoor venue ratings, price ranges, and
  accessibility notes with `phone read`.

## Tickets tab

- Use `phone read` to distinguish the venue's `Official Site` (`Free` or direct
  price) from third-party resellers and `Experiences`, along with cancellation
  and extra-option counts (`9 more options`, `2 more options`).
- Stop before tapping any external ticket, booking, or `Experiences` purchase
  link unless the user explicitly approves.

## Transit station departure boards

- In search results for a major station, skip any leading `Sponsored` card and
  match the exact station name and street address.
- Station-level accessibility on the search card can differ from individual
  departure rows (`Not wheelchair accessible` on the station card versus
  `Wheelchair accessible` on listed trains). Report the scope of each claim.
- `phone read` exposes live service alerts, upcoming departures with status
  and countdowns, crowding icons, and `Previous departures` (which toggles to
  `Hide previous departures` when tapped by text).
- Google Maps wraps transit line filter chip labels and departure line badges
  in zero-width spaces (`U+200B`, for example leading and trailing `U+200B`
  around `Harlem`). Selectors matching by text or content-desc fail with
  `not_found`. Select line chips by fresh snapshot ref only after confirming
  the chip is unclipped and visible on screen.
