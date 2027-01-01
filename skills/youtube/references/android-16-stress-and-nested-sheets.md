# YouTube Android 16 stress evaluation and nested sheets

Observed on a physical realme RMX5101 (Realme 15 Pro 5G) running Android 16 (SDK 36, 1080x2362), YouTube 21.51.370 and phone-cli 0.7.7 over USB ADB. Use alongside [android-search-and-filters.md](android-search-and-filters.md) and [android-description-and-player.md](android-description-and-player.md).

## CLI selector rules on phone-cli 0.7.7
- Use the resource ID selector flag (`res` option), not the session alias flag (`id` option). Passing a package resource ID to the session alias flag fails immediately with a `bad_request` error.
- While a video or pre-roll ad is playing, the time bar slider updates every second and advances the snapshot sequence number. Guarded refs with `seq` fail with `stale_ref` between turns. Prefer live selectors (`res` for `com.google.android.youtube:id/skip_ad_button`, or exact `desc` for stable controls) during active playback.

## Unlabeled 2-column Shorts grid in unfiltered search
- Unfiltered searches can render a 2-column Shorts grid above organic long-form videos (observed on `"rust programming"`).
- Every visible card in that grid and the section heading below it appear as bare unnamed `view` nodes in both compact (`-i`) and full accessibility snapshots, making the results container look empty or stuck loading.
- Verify with a screenshot before assuming search failed. To reach labeled organic videos reliably, apply `Search filters` with `Type` set to `Videos` first, or scroll down once past the 2-column grid.
- A single Sponsored card can appear above organic results, and a second Sponsored card can appear mid-feed after scrolling. Skip any node whose description starts with `Sponsored`.

## Multi-filter search and reset behavior
- In `Search filters`, the `Features` chips (`Live`, `4K`, `HD`, `Subtitles/CC`, `Creative Commons`, `360°`, `VR180`, `3D`, `HDR`, `Location`, `Purchased`) are directly labeled `button` nodes on Android 16 / YouTube 21.51.370. After toggling `Subtitles/CC`, the button exposes both `checked` and `selected` states, so verify those attributes before tapping `Apply`.
- Watch exact punctuation in dropdown labels: `Upload date` shows `Any time` (two words), and `Duration` shows `3` to `20 minutes` separated by Unicode en dash (U+2013) with no spaces. Match the exact current option or use the snapshot ref from the open dropdown.
- Tapping `Clear` inside the search bar and submitting a new query automatically resets all Search filters back to defaults (`All`, `Any`, `Any time`, `Relevance`, and all Feature chips off). Always re-apply filters after each new query when a task requires multiple filtered searches.

## Auto-hiding player controls and nested Settings sheets
- Player controls hide after roughly 2 to 3 seconds during playback. Inserting a snapshot command between tapping `com.google.android.youtube:id/player_overlays` and tapping `More options` exceeds the auto-hide window and fails with `not_found`.
- Chain the reveal tap and the gear tap back-to-back without an intermediate snapshot, targeting index 0 of `More options` (so inline Sponsored cards below the player are not opened). Use the warm local phone-cli daemon to keep each call fast.
- Top-level Settings sheet rows expose combined content descriptions rather than plain text (for example `Quality Higher picture quality (720p60)` and `Playback speed 1x`). Text selectors and substring description selectors fail; match the full `desc` string or use the snapshot ref from the settled Settings sheet.
- Nested **Quality** and **Quality -> Advanced** bottom sheets are completely unlabeled:
  - Both compact and full snapshots list every row inside `com.google.android.youtube:id/bottom_sheet_list` as bare unnamed `view` nodes (header, `Auto (recommended)`, `Higher picture quality`, `Data saver`, `Advanced`, disclaimer, and all resolution rows such as `2160p60` through `144p`).
  - Even phone-cli 0.7.7 hybrid vision mode with Apple Vision active failed to OCR these sheet rows, returning only the status bar clock.
  - Always take a screenshot to read the current rows visually before interacting. On `Quality for current video`, the fourth option row opens `Advanced`. Never change quality or speed defaults unless the user explicitly asked.
- By contrast, the nested **Playback speed** sheet is fully accessible and exposes `Decrease playback speed`, `slider "1.00x"`, `Increase playback speed`, and preset nodes with trailing commas (`"1.0, Normal,"`, `"1.25,"`, `"1.5,"`, `"2.0,"`, `"Premium, 3.0"`). Stop before tapping `Premium, 3.0` (paywall gate).
- Pressing Android Back from a nested sub-sheet (`Quality -> Advanced` or `Playback speed`) dismisses the entire Settings modal stack straight back to the video player in one action.

## Description sheet, Chapters and en-IN / en-GB labels
- On the watch page, the metadata line containing `@handle`, views, likes, age and `more` can render as unnamed `view` nodes, so a text selector for `more` fails with `not_found`. Capture a screenshot to locate `more` visually and tap it.
- On `en-IN` and `en-GB` locales, YouTube uses British spellings and slightly different wording:
  - `Summarise the video` (not `Summarize`)
  - `Minimise`, `Minimised player` and `Close minimised player` (not `Minimize` or `Minimized`)
  - `Auto-play is on` (hyphenated, not `Autoplay is on`)
  - `Enter full screen` (two words, not `Enter fullscreen`)
  - `Ask` on the video action row (not `Ask Gemini`)
  - Dates inside Description use day-month-year (for example `28 May 2024`)
- Inside the Description sheet, the action row like count can differ slightly from the exact Description sheet count (observed `3,713 other people` vs `3,712 likes`). Report the settled Description sheet value when exact counts are requested.
- Inside the **Chapters** sub-sheet, individual chapter rows are unnamed `view` nodes; take a screenshot before selecting one. Dismissing Chapters with `Close` can briefly fail with `not_found` during sheet animation. Re-read the snapshot and tap `Close` again: the first `Close` uses role `image` (returning to the parent Description sheet) and the second `Close` uses role `view` (returning to the player).

## Channel horizontal tab overflow and playlist verification
- On channels with multiple content types, `com.google.android.youtube:id/tabs_bar` can overflow horizontally (`Home`, `Videos`, `Shorts`, `Live`, `Podcasts`, `Courses`), leaving `Playlists` off-screen to the right.
- Swiping horizontally just below `tabs_bar` switches the underlying `ViewPager` tab instead of scrolling the tab strip. Locate the exact vertical center of `tabs_bar` from a screenshot (around 46% of screen height on 1080x2362) and swipe left directly across that strip until `Playlists` appears in the accessibility tree.
- On channels with memberships, the `Videos` tab renders a `Latest` dropdown alongside `Members only` and `Public` filter chips instead of flat `Latest`, `Popular` and `Oldest` chips.
- Inside an opened playlist, verify the header total (for example `Playlist`, `2 videos`) against the distinct video rows, ignoring `Action menu for <title>` buttons that repeat each video title.

## Transient SystemUI focus theft
- On Realme UI / Android 16, a transient `com.android.systemui` window can briefly steal the accessibility snapshot between two YouTube calls and trigger `stale_ref` or unexpected nodes.
- Never parse or report system notification content. Check that the snapshot header reports `app=com.google.android.youtube` before acting; if it shows `com.android.systemui`, take a fresh snapshot and retry the semantic selector.
