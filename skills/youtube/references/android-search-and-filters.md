# YouTube Android search, filters and channel sorting

Tested on Android 13 with YouTube 21.51.370. Channel sorting, creator playlists and the duration filter were also tested on a Moto g64 5G running Android 15 with the same app version.

## Opening search and typing a query
- Tap the magnifying glass labeled "Search" at the top right.
- The query box is `com.google.android.youtube:id/search_edit_text` and normally opens focused.
- On dynamic suggestion lists, transient views near the bottom bar can bump the snapshot sequence number between turns and reject a stale ref. Prefer typing into the focused box with the current sequence number or using the resource ID selector when running with the warm local daemon.
- If a cold call says no element was focused after a prior failed selector call, check a fresh snapshot to confirm the query actually submitted.
- When already on a results page, tap "Clear" inside the search box to enter a new query rather than pressing Back repeatedly.

## Selecting an organic result
- Top search slots frequently contain a large Sponsored card (for example a product ad or course ad) that pushes both the first organic video and official channel cards down the page. Scroll past Sponsored cards before reading or tapping a result.
- Result card accessibility descriptions combine title, duration, channel name, view count, upload age and "play video" into one long string. An exact description match fails when given only the video title, so tap by snapshot ref with the current sequence number or pass the full description string.

## Search filters dialog
1. From the results page toolbar, tap "More options" at the top right (use the first match if a Sponsored card also renders a "More options" menu button). A small popup opens with "Search filters" and "Help & feedback".
2. Wait briefly if the popup snapshot initially shows only one root view, then tap "Search filters".
3. The Search filters dialog exposes four dropdown spinners and a Features chip grid:
   - Type (`com.google.android.youtube:id/spinner_0`): `All`, `Videos`, `Shorts`, `Channels`, `Playlists`, `Movies`. Note the plural `Videos`, not `Video`.
   - Duration (`com.google.android.youtube:id/spinner_1`): `Any`, `Under 3 minutes`, `3 - 20 minutes`, `Over 20 minutes`.
   - Upload date (`com.google.android.youtube:id/spinner_2`): `Anytime`, `Today`, `This week`, `This month`, `This year`.
   - Prioritize (`com.google.android.youtube:id/spinner_3`): `Relevance`, `Popularity`. YouTube labels sort order as `Prioritize`, and view-based sorting is `Popularity`, not `View count`.
   - Features (`com.google.android.youtube:id/dialog_clouds`): `Live`, `4K`, `HD`, `Subtitles/CC`, `Creative Commons`, `360°`, `VR180`, `3D`, `HDR`, `Location`, `Purchased`. Each chip has an unnamed button sibling right before its text label.
   - Match the exact label from the current screen. YouTube 21.51.370 on Android 15 showed `Any time` and a 3 to 20 minute range with U+2013 between the numbers and no spaces around it. Read the current value beside Duration before tapping. It may retain the last selection. If it already matches the request, tap Apply and verify the results. Otherwise open the current value and choose the requested range. Match `Any` exactly when it is the default, since `Any time` belongs to Upload date.
4. Selecting an option from a spinner dropdown automatically closes the dropdown back to the Search filters dialog. Do not press Back after picking an option, because Back dismisses the entire Search filters dialog without applying.
5. Popup menus and dialogs report window-extent dimensions instead of the physical screen size in snapshot headers. If a text selector reports no usable bounds inside a dropdown menu, tap the option by its snapshot ref with the current sequence number.
6. Tap "Apply" when done, or "Cancel" to discard changes.

After applying a duration filter, scroll past ads and read durations on organic results. For example, 19:39 falls within the 3 to 20 minute range. Report how many results you checked.

## Channel page and Videos tab sorting
- Search for the channel name, scroll past any top Sponsored card, and tap the official channel card (not an individual video) to open the channel page.
- Read the subscriber count and video count from the accessibility tree, and take a screenshot if you need the @handle, because the handle can render as an unnamed view node.
- From a video result, look for the separate `Go to channel <creator>` description. Tap it and verify the channel heading before choosing a tab.
- In Lusor direct mode, use a top-level description for the Videos tab and sort chips when the screen exposes them that way. For example, `{"type":"tap","desc":"Popular"}` worked on YouTube 21.51.370 on Android 15 where a text lookup failed. Follow with `{"type":"state"}` to read the new list.
- Sort chips on the Videos tab are `Latest`, `Popular` and `Oldest`. Compact snapshots do not expose a selected state for these chips, so verify the order changed from a fresh snapshot of the top video after tapping `Popular`.
- Read the top video's title, duration, view count and upload age from its combined accessibility description.

## Inspect a creator playlist on Android

1. Confirm the channel heading and open `Playlists` in the channel tab strip. The strip can shift horizontally. Read the screen again before selecting a row.
2. Check the row type, title and creator. A Course may precede the first Playlist. For example, the tested row read `Playlist - Mini Python Projects! - Tech With Tim - 2 videos`. Use the current row reference or its full description because counts can change.
3. Open the playlist and compare its title, byline and video count with the row. If they disagree, return to the channel and refresh the list before reporting.
4. Read the video rows below the header. Ignore action menus that repeat the titles. Count distinct rows even if two uploads share a title. For longer lists, distinguish the advertised total from the entries you inspected.
5. Leave Save playlist and playback controls untouched for a read-only request.
