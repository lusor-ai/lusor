# YouTube iOS player, description, comments, mini player and Shorts

Tested on a real iPhone 13 running iOS 27.2.1 using the zero-Xcode native driver in `phone-cli` 0.7.7 over USB.

## Video player controls and Subscribe safety trap
- Below the player, `id.player.scrubber.slider` (`Track Position`) sits above a single button combining the title, abbreviated views, abbreviated likes, upload age, and `more`.
- **Critical safety trap:** On the channel action row, `id.ui.compact_channel_bar` (`32 pt` wide avatar/label) sits immediately next to an **unnamed `Other` node** (`[52, 335, 84, 48]`). Visually, that unnamed node is the **Subscribe** button. Never tap unnamed `Other` nodes beside the channel bar.
- Read the exact like count directly from the `Switch` `id.video.like.button` description (for example `like this video along with 1,172 other people`), without needing to open the description sheet. Note that it can differ by 1 from the expanded description sheet's snapshot cache (`1,171 likes`).
- `Ask` and `More actions` on the action row both share resource ID `id.elements.button`. Match by label and ref with the current sequence number.
- The `@handle` (for example `@letsgetrusty`) appears visually on the player page while the accessibility label shows the display name and subscriber count (`Let's Get Rusty 180K subscribers`).
- The collapsed comments header is `id.ui.carousel_header` (for example `Comments, 34`), giving the total comment count before opening the sheet.

## Auto-hiding player overlay and pre-roll ads
- Player controls hide after roughly 2 to 3 seconds. Cold CLI calls (`npx` startup per turn: `2.3 s` tap plus `3.7 s` snapshot, `5.9 s` total) consistently miss the overlay. Run through the warm local daemon (`132 ms` tap plus `2.7 s` snapshot, `2.9 s` total) so the snapshot lands while controls are still visible.
- While visible, the overlay controls can downgrade to `StaticText` with no resource ID, including `Collapse video`, `Cast`, `More actions`, `overflow vertical 24pt` (an internal icon name exposed as label), `Pause`, and `Fullscreen`. Match by label and upper-player frame (`y < 260`), because `More actions` also appears below the video.
- Pre-roll ads can render an `Ad info` button (`id.player.ad_info.button`) and an ad engagement panel with `Close ad panel` (`eml.ad_panel_header_close_button`), `Learn more` (`eml.ad_buttons.secondary`), and `Install` (`eml.ad_buttons.primary`). Never tap `Learn more`, `Install`, or advertiser links.

## Description sheet, sticky footer occlusion and Transcript
- Tap the combined title/stats/`more` button below the scrubber to open the description sheet.
- Visually, the sheet shows rounded stats (`1.1K Likes`, `78K Views`, `Nov 17 2026`), while the accessibility tree exposes exact unrounded `StaticText` values (`1,171 likes`, `78,082 views`, `Nov 17, 2026`).
- **Sticky footer occlusion trap:** The bottom `Summarize the video` pill (`y=760..808` on a `390x844` screen) stays pinned above scrollable content. Controls such as `Google Lens` (`y=753..793`) and scrolled channel bar rows (`id.ui.compact_channel_bar` and the unnamed `Subscribe` `Other` node at `y=761..815`) remain in the accessibility tree directly behind `Summarize the video`. Scroll until a target's bottom edge sits cleanly above `y=755` before tapping.
- The Transcript section provides a `Show transcript` button. Opening it shows `Back` (`id.ui.browse.back.button`), `Transcript settings` (`id.ui.generic.button`), `Close` (`id.ui.browse.close.button`), and `Search transcript` (`id.elements.components._text_input`, exposed as `StaticText`).
- **Single-tap Close (differs from Android):** Tapping `Close` (`id.ui.browse.close.button`) on the nested Transcript panel dismisses the entire engagement panel stack directly back to the video player in one tap. Use `Back` (`id.ui.browse.back.button`) only if you want to return to the parent description sheet.

## Comments sheet
- Tap `id.ui.carousel_header` (`Comments, <count>`) to open the Comments sheet.
- Sort chips `Top` and `Newest` share resource ID `id.elements.components.chip.primary_tap_container`. Unlike compact Android snapshots, iOS exposes `selected: true` on the active sort chip. Tap by text/ref with the current sequence number and confirm `Newest` flips to `selected: true`.
- When sorted by `Newest`, a `Pinned by @handle` comment remains pinned above the newest chronological comments.
- Small unnamed `Other` nodes inside comment rows (for example `[24, 774, 75, 18]`) are action/reply targets; verify visually before tapping them.
- Close the sheet with `Close` (`id.ui.browse.close.button`).

## Mini player
- Swipe downward across the upper video player area (for example from `(195, 100)` to `(195, 600)` on a `390x844` screen) to collapse playback into the floating mini player.
- iOS does not expose a `Minimized player` label. Verify the mini player using `id.player.pause.button` (`Pause`) and `id.miniplayer.close.button` (`Close`).
- The floating mini player (`y=638..694`) visually overlaps lower search result cards. Dismiss it with `id.miniplayer.close.button` before tapping cards beneath it.

## Shorts feed (read-only)
- On iOS 27.2.1, Shorts metadata is readable directly in the accessibility tree: `decorated-avatar-id` (`Go to channel @handle`), `eml.compact_subscribe_button`, `eml.shorts-video-title-new`, `id.reel_like_button`, `id.reel_comment_button`, `id.reel_share_button`, `id.reel_remix_button`, `id.reel_pivot_button` (sound), and `id.reel_more_button` (`More actions`).
- When a Short hides its like count, `id.reel_like_button` reads `Like this video` with no number instead of `like this video along with <count> other people`.
- An **unnamed numeric button** (for example `656` or `14K`) sits between `id.reel_comment_button` and `id.reel_share_button` with no semantic label. Do not assume its action or tap it without confirming visually.
- When present, `id.reel_multi_format_link` (`y=704..728`) overlaps `id.player.scrubber.slider` (`y=706..746`).
- On the top bar, `Ask` and `Search` share resource ID `id.elements.button` (`Ask` is not shown on every Short).
- Swipe upward (for example `(195, 650)` to `(195, 200)`) to advance to the next Short, and keep read-only runs strictly off Like, Subscribe, Comment, Share, and Remix.
