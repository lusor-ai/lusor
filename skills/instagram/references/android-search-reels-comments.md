# Instagram Android search, profile tabs, Reels, and comments (read-only)

Tested on a real Samsung SM-G990B2 (Android 16, SDK 36, One UI 8, `1080x2340`) with Instagram `460.0.0.45.74` and `phone-cli 0.7.7` over USB `adb`, using public accounts only (`@nasa`).

## Bottom navigation bar

- Newer Android builds reorder the bottom bar to `Home` (`feed_tab`), `Reels` (`clips_tab`), `Message` (`direct_tab`), `Search and explore` (`search_tab`), and `Profile` (`profile_tab`). `Create` sits in the top bar (`action_bar_left_button`).
- All bottom tabs expose content descriptions only. Text selectors fail with `not_found` on `Search and explore` and other bottom tabs. Target them by resource id (such as `com.instagram.android:id/search_tab`) or a fresh snapshot ref.
- Never open `Message`, `Notifications`, `Create`, or `Profile` unless the task asks for them.

## Search (Meta AI layout)

- Opening `Search and explore` can land directly on a focused `action_bar_search_edit_text` input. Re-read the screen before tapping a search bar, and keep personal recent searches out of logs.
- Submitting a query opens the Meta AI search view:
  - Chip tabs expose visible text labels and can be selected by text or ref: `For you` (default, `selected: true`), `Accounts`, `Features`, `Audio`, `Tags` (additional chips scroll off the right edge).
  - Two editable search boxes exist on the results screen at the same time: `action_bar_search_edit_text` (top, holds the active query) and `bottom_bar_search_edit_text` (floating `"Ask a follow-up..."` pill at the bottom). Always target the top box by resource id when changing the query.
  - The floating bottom pill physically covers the bottom row of cards and account rows (marked occluded in `phone-cli`). Scroll up before tapping any row near the bottom.
  - A Meta AI summary card (`meta_ai_hcm_body`) appears above the results grid.
- To open an account from results, tap `row_search_user_container` (center clears both side controls). Avoid `row_search_avatar_with_ring` (opens the Story) and `row_search_user_follow_button` (follows the account).

## Profile header and tabs

- Header counts expose content descriptions without spaces (`5,076posts`, `104Mfollowers`, `92following`).
- **Follow state trap:** `profile_header_user_action_follow_button` reports `selected: true` even when the account is not followed. Read the child `profile_header_follow_button` text/description (`Follow` vs `Following`) to verify follow state.
- Profile tabs now include four tabs sharing `com.instagram.android:id/profile_tab_icon_view`: `Grid view`, `Reels`, `Reposted`, and `Photos of you`. They expose content descriptions only (text selector lookups for `Reels` fail with `not_found`). Match by `desc` or fresh snapshot ref, and confirm `selected: true` after tapping.
- **Pinned posts override recency:** Check each grid tile description for `, Pinned` before treating the top-left post as the latest post.

## Post view and Likes sheet

- **Collab `"User avatars"` trap:** Older guidance recommends tapping `User avatars` (`feed_header_avatar_tap_target`) to open Likes. On posts where no `"Liked by"` row appears, the next visible `User avatars` node belongs to the *following* collab post header below and opens that collaborator's profile instead.
- To open the full `Likes` bottom sheet on posts without a `"Liked by"` row, tap the inline like-count button immediately right of `row_feed_button_like` (for example `489K`), not the heart button (`row_feed_button_like` likes the post).
- Verify the `Likes` sheet opened by checking for the `Likes` title and `search_edit_text` (`Search username or display name`), which appear *after* the underlying post elements in the snapshot. Do not tap `row_follow_button`. Press Back once to close the sheet.
- Note cached counts: `media_group` descriptions can report stale counts in locale-specific grouping (for example `4,89,228 likes` in Indian English locale) while the live action-bar button shows updated abbreviated counts (`490K`).

## Comments bottom sheet

- Tapping `row_feed_button_comment` opens `layout_container_bottom_sheet` (`Comments`) with the soft keyboard **auto-opened**, shrinking `sticky_header_list` from `1769 px` to `788 px`.
- **Two-step exit:** Press Back **once** to dismiss only the soft keyboard (keeping `Comments` open at full height for reading and scrolling). Press Back a **second** time to close the sheet back to `Posts`.
- **Missing comment text in accessibility:** On `460.0.0.45.74`, Litho-rendered comment rows expose only timestamps (`17h`), `Reply`, like counts, and `View N more replies` in both raw `uiautomator` XML and `phone-cli` snapshots. Comment body text and comment author names are absent from the tree. Use a screenshot or hybrid mode whenever the task needs comment wording.
- **Un-occluded post header leak:** While `Comments` covers the full screen (`drawing-order=4` over `layout_container_main_panel` `drawing-order=1`), `phone-cli 0.7.7` leaves underlying header controls (`action_bar_button_back`, `action_bar_title`, `follow_button`, `row_feed_photo_profile_name`) without occlusion markers. Only interact with elements inside `layout_container_bottom_sheet` / `sticky_header_list` while `Comments` is open; do not tap `Follow` or the underlying `Back`.
- Swipe inside `sticky_header_list` to scroll comments. Do not tap `Join the conversation...` or quick-reaction emoji buttons unless the user explicitly asked to comment. Leave random commenter usernames out of logs and reports.

## Reels viewer

- During video playback, raw `adb` UI dumps with the `windows` flag can fail with `ERROR: could not get idle state.`, while `phone-cli` snapshot still succeeds.
- The Reels right rail shows `like_button` / `like_count` (`View likes`), `comment_button` / `comment_count` (`View comments`), `Repost`, `direct_share_button` (`Reshare number`), and `save_button` (`Save number`), plus a persistent `comment_composer_text_view` (`Add comment...`) at the bottom. A visually rendered bottom-right two-line options icon below `Save` is absent from interactive snapshots.
- Press Back once to return to the profile `Reels` tab (`selected: true`).

## Quick symptom recovery

| Symptom | Cause | Action |
| --- | --- | --- |
| `not_found` on `Search and explore` or `Reels` tab | Tabs use `content-desc`, not `text` | Tap by resource id (`search_tab`) or `desc` / fresh ref |
| `selected: true` on a blue `Follow` button | Container flag does not reflect follow state | Check child `profile_header_follow_button` text |
| Typing in Search hits the wrong box | Top query box and bottom Meta AI pill are both `EditText` | Target `action_bar_search_edit_text` explicitly |
| Tapping `User avatars` opens another user's profile | Reused header ID on the next collab post | Tap the inline like-count button right of the heart |
| Comments look blank except `17h` and `Reply` | Comment text is absent from accessibility XML | Read via screenshot or hybrid mode |
| Comments list is tiny when scrolling | Soft keyboard auto-opened | Press Back once to dismiss keyboard, keep sheet open |
| Raw `uiautomator dump` says `could not get idle state.` | Live video animation on Reels | Use `phone-cli snapshot` or a screenshot |
| `Follow` or `Posts` appears while `Comments` is open | Underlying header leaks through un-occluded | Check for `Comments` title and stay inside `sticky_header_list` |

## Permission gates

Stop and ask the user before liking, unliking, commenting, replying, reacting with emoji, reposting, sharing, saving, following, opening DMs, opening private friend stories, subscribing, or tapping `Create`. Keep personal handles, mutual-friend rows (`Followed by ...`), notifications, and device serials out of logs and screenshots.
