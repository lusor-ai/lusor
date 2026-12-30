# YouTube Android comments and replies (read-only)

Tested on Android 13 with YouTube 21.51.370.

## Opening comments and reading the total count
- On the video watch page, read the total comment count from the collapsed Comments preview card (for example `Comments 248`) via screenshot before opening the sheet.
- The open Comments sheet header displays only `Comments` without the total count.
- The collapsed preview card itself can appear as an unnamed view node in the accessibility tree, so take a screenshot to locate it if needed.

## Sorting comments
- Inside the Comments sheet, sort chips include `Top` and `Newest`, and some videos also show `Timed` and a `Topics` pill.
- Compact snapshots do not expose a selected state for `Top` or `Newest`. Verify the sort switch succeeded by checking that the first non-pinned comment changes in a fresh snapshot (note that a pinned creator comment can remain at the top under both sorts).
- Read comment text bodies carefully: bodies and commenter handles may be unnamed view nodes in the accessibility tree and require a screenshot for visual confirmation.
- Do not record personal commenter usernames or handles in evaluation logs or shared reports.

## Expanding replies and closing cleanly
- Scroll down inside the Comments sheet to find a comment that shows an inline reply or a `"More replies"` toggle.
- The `"More replies"` control can appear as an unnamed view node; locate it via screenshot if absent from the tree and tap it to confirm additional replies render.
- Keep comments strictly read-only: never tap `"Comment..."`, like, dislike or reply unless the user explicitly asks.
- Tap `"Close"` at the top right of the Comments sheet header to return cleanly to the open video player. Do not swipe down across the whole screen or press Back repeatedly, which can minimize or exit the video.
