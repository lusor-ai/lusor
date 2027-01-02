# Gmail on Android: Search, Drawer and Compose

Observed on a real Samsung Galaxy M32 (`SM-M325F`, Android 13 / One UI 5.1) with Gmail `2026.11.02.1015914183.Release` (`versionCode` `66160149`) and `phone-cli 0.7.7`.

## Search bar and filter chips
- On the inbox, the search bar input (`com.google.android.gm:id/open_search`) and inner text label (`open_search_bar_text_view`) have **empty** `text` and `content-desc`. Matching `"Search in mail"` fails as not found on Gmail `2026.11.02`. Tap `com.google.android.gm:id/open_search` (or `open_search_container`) by resource ID instead.
- Inside the expanded search overlay (`open_search_view`), `open_search_view_edit_text` also has empty text/description, the top-left exit button is labeled **`Back`** (description `"Back"`), and **`Start voice search`** sits on the right.
- Filter chips under the search input (**`Labels`**, **`From`**, **`To`**, **`Attachment`**) are real `button` roles matched by text.
- After submitting a query, the header collapses back into `open_search` holding the query string, with **`Clear search text`** (`open_search_bar_clear_button`) and **`Navigate up`** (description `"Navigate up"`, not `"Back"`).
- Empty results display `"Try a different search"`.

## Navigation drawer and tap-through trap
- Immediately after tapping **`Navigate up`** from search results, tapping **`Open navigation drawer`** can fail with `invalid_frame` (no usable bounds) while the toolbar settles. Take a fresh snapshot before opening the drawer.
- Drawer items (`hub_drawer_label_container`) expose unread/new counts in their container description, for example `"Primary, 66"`, `"Promotions, 18 new"`, `"Updates, 31 new"` and `"All mail, 129"`.
- Sections observed above the fold: **Primary**, **Promotions**, **Social**, **Updates**, then **All labels** (**Starred**, **Snoozed**, **Important**, **Purchases**, **Sent**, **Scheduled**, **Outbox**, **Drafts**, **All mail**, **Spam**). **Settings** sits below the fold under **Spam** on a 1080x2400 screen; scroll inside the left drawer to reach it.
- **Open-drawer tap-through:** Snapshots do not flag underlying inbox controls (such as **`Compose`**) as occluded by the open drawer. Tapping `"Compose"` while the drawer is open reports success (`rc=0`) and actually hits the drawer row underneath (for example opening **Drafts**). Confirm the drawer is closed before tapping inbox controls.

## Bottom bar and inbox interruptions
- The active **`Mail`** bottom tab emits 5 unlabeled Material3 `selected` internal wrapper nodes (`navigation_bar_item_*`) alongside `"Mail, <N> new notifications"` and **`Meet`**. Ignore those wrapper nodes when reading interactive snapshots.
- First-time tip banners such as `"Tap a sender image to select that conversation."` appear above the message list with a **`Dismiss tip`** button (`dismiss_icon`).
- Pressing hardware Back on the inbox exits Gmail to the previous app with no error.

## Compose screen (read-only and draft safety)
- Open Compose with `com.google.android.gm:id/compose_button` only after confirming the navigation drawer is closed.
- Verified controls: **`Attach files`** (`add_attachment`), **`Send`** (`send`), **`More options`**, **`Navigate up`**, **`From`** (`from_label`), **`To`** (`to_prefix_text`) and **`Add Cc/Bcc`** (`add_cc_bcc`).
- Exit an empty draft with **`Navigate up`**. Never tap **`Send`** unless the user explicitly asks to send a reviewed message, and never leak email addresses, senders or subjects in logs or public output.
