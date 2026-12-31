# Android Settings: search, dark theme and text size

Tested on an Android 14 emulator (AOSP Settings for API 34).

## Search settings
- The search screen belongs to another package, com.android.settings.intelligence, so the app name in the snapshot changes while it is open. That is expected.
- The query box opens focused. Results appear under it, each with its parent page below the title.
- A text selector for a result also matches the query you typed, because matching ignores case, and the tap fails as ambiguous. Tap the result row by snapshot ref.
- A result opens its parent page with the setting on screen, not the setting itself. "Dark theme" opens Display.
- Navigate up from a page opened through search goes back to the search screen. Tap Navigate up there once more to reach the main list.

## Dark theme
- On Display, the Dark theme row has two targets. Its text opens the Dark theme page with the schedule options. Its switch, named "Dark theme" in the snapshot, turns the theme on or off.
- Changing the theme redraws the page for about two seconds, and a snapshot taken in that time can show only the switch. Wait, take a new snapshot, then read the switch state.

## Font size and display size
- Display > Display size and text has two sliders, "Font size" and "Display size", each with its own "Make smaller" and "Make larger" buttons. A selector for either button matches both pairs: the first match belongs to Font size and the second to Display size.
- A preview carousel at the top keeps changing the screen. Refs from an earlier snapshot go stale, and the same ref can name a different control in the next snapshot (the Bold text switch, for example). Use a description selector with a match index, or act on a snapshot right away with its sequence number.
- The snapshot does not show where a slider sits. Each "Make larger" tap moves the slider one step, so count your taps and confirm with the preview or a screenshot.
- The first font size change opens a tooltip, "Font size added to Quick Settings". An interactive snapshot then shows one unnamed view, because the tooltip has no buttons. Read the screen to see its text, then press Back once, which closes only the tooltip.
- To undo, tap "Make smaller" the same number of times.
