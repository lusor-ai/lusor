---
name: snapchat
description: Navigate the Snapchat Android app across Chat, Camera, Stories, Discover, Spotlight, Search, and Lens Explorer, with ask-before-acting gates for messaging, posting, and friend actions.
keywords: [snapchat, camera, stories, discover, spotlight, lenses, search, chat, snap]
platform: android
app_package: com.snapchat.android
author: Suyog9402
---

# Snapchat (Android)

Open `com.snapchat.android` (tested on `14.37.1.0`, Android 13). Launching Snapchat can land on the **Camera** viewfinder or the **Chat** tab, so always read the screen tree after opening to see which root tab is active.

## Accessibility and targeting rules

- **Target bottom tabs by snapshot ref, not text:** The five bottom navigation tabs (`Map`, `Chat`, `Camera`, `Stories`, `Spotlight`) are exposed as `view` nodes with content descriptions, not `text` nodes. Text selectors fail with `not_found` (observed on `Camera`). Take a snapshot and tap the tab by its current ref (with sequence guard).
- **Do not rely on occlusion markers alone:** On Chat, Camera, Spotlight, Stories, and Search, snapshots often mark active controls as occluded even though taps or text entry still work. Some marked controls do not respond, so take a fresh snapshot after each action to confirm the result.
- **Distinguish Story Viewer from the underlying feed:** When a full-screen Story or Discover viewer opens, the underlying Stories feed and bottom navigation stay in the accessibility tree underneath it with occlusion markers. Confirm you are in the viewer by checking for foreground viewer chrome (`chrome_profile_image_icon`, story title or timestamp, and `context_vertical_actions` controls) rather than relying on the presence of bottom tab labels.
- **Unlabeled icons and obfuscated IDs:** Many interactive controls use `com.snapchat.android:id/0_resource_name_obfuscated`. Spotlight right-rail action buttons and the Lens Explorer search icon have no text or content description labels. Camera mode images (`camera_mode_icon_image_view`) are also unlabeled, but sibling `view` nodes carry labels such as `Flip Camera`, `Flash`, `Sounds`, `Hands-free`, and `More`.

## Camera and Lens Explorer

- Switch to the viewfinder by tapping the `Camera` tab ref in the bottom bar.
- Camera controls include `Camera Capture`, `Memories`, `AI`, `Explore`, `Search`, `Notification`, `Add friends`, and the horizontal lens carousel (`lenses_camera_carousel_list_view`).
- Tap `Explore` beside `Camera` to open **Lens Explorer** (`lenses_explorer_feed_recycler_view`).
- Main Lens Explorer items expose numeric lens IDs and internal uppercase category keys (`OFFLINE_MODE`, `RECENT`, `FAVORITES`, `AR_BAR_DEFAULT`, `LE_HOLIDAY_BRANDED`, `LE_HOLIDAY_V2`, `LENS_CATEGORY_APPEARANCE`) rather than readable titles.
- **Opening the search sheet inside Lens Explorer:** The Lens Explorer search button is an unlabeled `image` (`ImageView`) node with resource ID `com.snapchat.android:id/0_resource_name_obfuscated` and no text or content description (marked occluded by the full-screen overlay). Identify it structurally without hardcoded refs or coordinates by finding `com.snapchat.android:id/ar_bar_close_button_view` (bottom-left of the AR bar) and tapping the sibling `image` node immediately following it at the same vertical band on the far right of the AR bar (take a JSON snapshot to confirm both frames share the same top and height). Tapping it does not reliably open **Trending Lenses** on `14.37.1.0` (it can go to `camera_page`, and pressing Back from there can surface `lens_plus_upsell_modal_card`). Take a fresh snapshot and require `search-textfield` to be present before treating Lens Search as open (alongside `Cancel` (`dismiss-button`) and `lens-result-cell` items with readable lens names). If `lens_plus_upsell_modal_card` appears, stop and ask the user; never subscribe or purchase.
- **Exit trap from Lens Search / Trending Lenses:** Apply these exit steps only when Lens Search actually opened (`search-textfield` confirmed). Pressing Back once only dismisses the soft keyboard. A second Back press does not close Lens Search, and tapping the occluded `ar_bar_close_button_view` while Lens Search is open also does nothing. Tap `Cancel` (`dismiss-button`) first to return to Lens Explorer, and then press Back to restore the Camera viewfinder.

## Spotlight (public short videos)

- Tap the `Spotlight` tab ref in the bottom bar and allow a short settle pause before reading.
- Active Spotlight overlays expose the creator text, sound label (`Original Sound ...`), optional caption, and right-rail engagement counts.
- Swipe up to advance to the next video, then capture a fresh snapshot to verify the creator or sound label updated. A swipe can land on a sponsored ad (`sc_composer_ad_button` or `Ad`); do not tap it, swipe up again, and take a fresh snapshot.
- Do not tap unlabeled Spotlight right-rail action buttons unless explicitly requested and confirmed by the user.

## Stories and public Discover

- Tap the `Stories` tab ref in the bottom bar.
- The top row shows `Friends` story circles (`friend_story_circle_thumbnail`). To inspect public content without opening private friend stories, scroll down past `Friends` to the `Discover` section (`df_large_story` tiles and `Sponsored` cards).
- Tap a public `Discover` tile by ref to open it, verify the viewer chrome (`chrome_profile_image_icon` and `context_vertical_actions`) appears, and press Back once plus re-read the screen to verify the viewer closed back to `Stories`.

## Global Search

- Tap `Search` in the top bar (present on Chat, Camera, Stories, and Spotlight).
- Before typing, Search lists `Best friends`, `Recents`, and `Follow a Snap Star`. Target `search-textfield` by its fresh snapshot ref, type the query, and submit.
- Results appear under `Top Results` (`snap-pro-result-cell`, `lens-result-cell`, `spotlight_topic_result_cell`), `Spotlight` storycards, music tracks, lenses, publisher editions, and place cards.
- **Exit behavior:** Tap `Cancel` (`dismiss-button`) to exit Search in one step. If using Back instead, the first Back press only dismisses the soft keyboard (revealing more result sections below), and a second Back press exits Search to the prior tab.

## Safety and permission gates

- Stop and ask the user before opening or replying to private Chats, opening private Friend stories, capturing or sending Snaps, posting to Stories or Spotlight, tapping `Add` or subscribing, opting into notifications, favoriting/commenting/sharing on Spotlight or Discover, or changing account settings.
- Never attempt to bypass login prompts, CAPTCHAs, 2FA, or device security controls.
- Keep contact names, friend handles, streak counts, and device or session identifiers out of logs and saved files.
