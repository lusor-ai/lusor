# YouTube iOS search, filters and navigation

Tested on a real iPhone 13 running iOS 27.2.1 using the zero-Xcode native driver in `phone-cli` 0.7.7 over USB.

## Bottom pivot bar and interactive snapshots
- On this iOS build, the floating bottom pivot bar shows four tabs: `Home` (`id.ui.pivotbar.FEwhat_to_watch.button`), `Shorts` (`id.ui.pivotbar.FEshorts.button`), `Create` (`id.ui.pivotbar.FEuploads.button`), and `You` (`id.ui.pivotbar.FElibrary.button`). There is no separate Subscriptions tab on this bar.
- **Interactive filter trap:** YouTube exposes all four pivot-bar tabs with class `StaticText` and role `text` rather than `Button`, so an interactive-only snapshot keeps only the currently selected tab (`Home`) and drops `Shorts`, `Create`, and `You`. Take a full snapshot without the interactive filter whenever you need to switch tabs.
- The floating bottom bar visually overlaps the lower half of the bottom search result cards. Confirm target bounds stay above `y=750` (on a `390x844` screen) before tapping a result row.

## Opening search and typing a query
- Tap `Search` at the top right (on Shorts it shares resource ID `id.elements.button` with `Ask`, so match by label or latest snapshot ref and sequence number).
- The search box is `id.navigation.search.text_field` (`SearchField`, placeholder `Search YouTube`), and clears via `id.search.cleartext.button` labeled `Clear search` (not `Clear`).
- While typing, element refs in an interactive-only snapshot can be non-contiguous because keyboard keys occupy intervening indices. Always target using the ref and sequence number from the latest snapshot.
- **Verify typed multi-word queries:** On one cold call with submit enabled, `type` returned success after `10.6 s` while dropping all spaces (`rustprogrammingtutorial`, causing YouTube to show `Showing results for rust programming tutorial, Search instead for rustprogrammingtutorial`). Later runs preserved spaces. After typing a multi-word query, inspect `SearchField` value in the next snapshot and clear and retype if spaces were dropped.
- **Transient accessibility degradation right after typing:** Immediately after typing while autocomplete updates, a tree read (`read: "tree"`) can temporarily return every visible node, including `Back`, `Search YouTube`, `Clear search`, and keyboard keys, as `StaticText` with no resource ID. After a brief settle, a fresh snapshot restores proper `Button`, `SearchField`, and `Key` classes and resource IDs.

## Results and overflow controls
- The top bar on results exposes `Back` (`id.ui.browse.back.button`), `Search YouTube` (`id.navigation.search.text_field`), `Clear search` (`id.search.cleartext.button`), `Voice Search`, and `More actions` (`id.settings.overflow.button`, labeled `More actions` on iOS rather than `More options`).
- Organic video result cards use resource ID `eml.vwc` and combine title, duration, channel name, view count, and upload age into one description string. Tap by ref and current sequence number instead of an exact title match.
- Shorts grid items use `short-item-index-0`, `short-item-index-1`, and so on.
- Individual video card three-dot overflow menus are drawn visually without accessibility nodes in the tree.

## Search filters (full-screen list, no Apply button)
1. Tap `More actions` (`id.settings.overflow.button`) in the top right of the results bar. The popup shows `Search filters` and `Help & feedback` with ephemeral numeric resource IDs (`36`, `22`). Match by label text, never by numeric ID.
2. Tap `Search filters`. Unlike Android's dropdown-spinner dialog with `Apply` and `Cancel`, iOS opens a **full-screen flat scrollable list** with `Type`, `Duration`, `Upload date`, `Prioritize`, and `Features`.
3. Every option is a direct `Button` row whose active choice carries `selected: true`:
   - Type: `All`, `Videos`, `Shorts`, `Channels`, `Playlists`, `Movies`
   - Duration: `Any`, `Under 3 minutes`, `3 - 20 minutes` (uses an ASCII hyphen on iOS), `Over 20 minutes`
   - Upload date: `Anytime`, `Today`, `This week`, `This month`, `This year`
   - Prioritize: `Relevance`, `Popularity`
   - Features: `Live`, `4K`, `HD`, `Subtitles/CC`, `Creative Commons`, `360°`, `VR180`, `3D`, `HDR`, `Location`, `Purchased`
4. **Sticky header occlusion:** When scrolled down to `Prioritize` and `Features`, scrolled rows such as `This year` (`y=66`) stay in the accessibility tree underneath the sticky `Search filters` header (`y=45..93`). Confirm a row's top edge is below `y=93` before tapping.
5. There is **no `Apply` button**. Tap `Back` (`id.ui.browse.back.button`) to return to results with your selections applied.
6. After returning, a horizontal filter chip strip (`All`, `Unwatched`, `Watched`, `Videos`, `Recently uploaded`) appears around `y=99..131`. Verify results directly from video durations and card types rather than the chip highlight, because `All` can remain visually highlighted even when `Type: Videos` is applied.
