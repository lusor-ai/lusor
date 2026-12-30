# YouTube Android description sheet, player settings and mini player

Tested on Android 13 with YouTube 21.51.370.

## Pre-roll ads and player mealbar
- Video playback may start with one or two skippable pre-roll ads before the main video loads.
- When "Skip ad" appears, two overlapping accessibility nodes share the skip button bounds (`skip_ad_button_container` and `modern_skip_ad_icon`), and two outer wrapper nodes say "Skip". An unqualified selector for "Skip ad" fails as ambiguous. Tap the first match by index, or tap by snapshot ref with the current sequence number, and re-check whether playback moved to the main video (an ad can auto-end between turns).
- On devices with an accessibility helper active, YouTube may display a bottom mealbar asking "Turn on accessibility controls for the video player?" with buttons "Dismiss" and "SETTINGS". Tap "Dismiss" so the player remains unchanged.

## Expanding and reading the description sheet
- On the player page, the title, @handle, compact stats line (`114K views  4K likes  7mo ago  more`) and collapsed Comments card can appear as unnamed view nodes in the accessibility tree. Take a screenshot to locate "more" on the metadata line if it is missing from the tree, and tap it.
- Inside the expanded description sheet, read exact values from the accessibility descriptions of the stat blocks rather than shortened child text nodes:
  - Likes: e.g. `4,022 likes`
  - Views: e.g. `114,068 views`
  - Upload date: e.g. `May 8, 2026` (the child text node may show only `May 8`)
  - Mid-animation child text nodes can briefly show stale abbreviated counts that disagree with the accessibility description and the settled screenshot. Verify against a screenshot when numbers differ.

## Sticky footer occlusion trap (Chapters and Show transcript)
- The description sheet pins a sticky footer (`com.google.android.youtube:id/footer`) containing the "Summarize the video" pill across the bottom of the screen.
- Items such as "Chapters" and "Show transcript" appear in the accessibility tree while still scrolled behind that sticky footer. Tapping them by selector while occluded reports success but presses "Summarize the video", opening the "Ask about this video" panel instead.
- Before tapping "Chapters" or "Show transcript", scroll the sheet upward until the element's vertical frame sits cleanly above the footer (or confirm visually in a screenshot that it sits above "Summarize the video").
- The inline "Chapters" preview carousel auto-scrolls to the currently playing chapter. Tap the "Chapters" heading above the footer to view the full chapter list from the start.
- Close the description sheet (or an accidental "Ask about this video" panel) with the "Close" button at the top right of the sheet. If you opened the "Chapters" sub-sheet, tapping "Close" returns to the parent description sheet first, so tap "Close" a second time to reach the video player without stopping playback.

## Auto-hiding player controls and Settings sheet
- Player controls hide automatically after roughly 2 to 3 seconds during playback.
- Cold CLI invocations that add several seconds of startup overhead per command (such as running via `npx` each turn, even with the warm daemon enabled) still take around 3.5 to 4.5 seconds per call and cannot reliably capture the overlay before it hides. Use a globally installed `phone` binary with the warm local daemon so `tap` and the follow-up `tap` or `snapshot` finish well inside the auto-hide window.
- Sending media pause or play/pause hardware keys can report success without pausing YouTube playback. Tap the upper video area directly, verify the overlay is actually visible (look for "Autoplay is on", "Captions" or "Pause video"), then immediately tap the gear icon.
- The player settings gear icon is labeled `"More options"` (not `"Settings"`). Do not blindly tap the first `"More options"` match when controls are hidden: inline Sponsored cards below the video also carry a `"More options"` label, which opens "My Ad Center" instead of player settings. On the revealed overlay, neighbor controls include `"Autoplay is on"` (switch), `"Captions"`, `"Pause video"` and `"Enter fullscreen"`.
- Inside the Settings bottom sheet (`com.google.android.youtube:id/design_bottom_sheet`), read labels directly:
  - `Quality ...` (for example `Quality Auto (720p)`)
  - `Playback speed ...` (for example `Playback speed 1x`)
  - `Captions` (present without an appended status string when off or unselected)
  - `Lock screen`, `On-the-go` (marked `Premium`), `More`
- This bottom sheet has no "Close" button; it has a drag handle and `touch_outside`. Dismiss it with Back without changing playback defaults.

## Mini player
- Swipe downward across the upper video player area (for example from upper center toward the lower half of the screen) to collapse the video into the mini player.
- Verify the mini player is active by checking for `"Minimized player"`, `"Pause video"` (or `"Play video"`) and `"Close minimized player"`.
- Tap `"Close minimized player"` to dismiss the mini player and return to the underlying browse or search screen.
