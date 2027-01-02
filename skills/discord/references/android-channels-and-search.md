# Discord Android channels, search, and drafts

Tested on Android 14 with Discord 359.24 - Stable, signed in on a private test server.

## Opening and layout
- Cold launch restores the last open channel instead of a server list or home tab. Tap the Back button in the top left (matched by accessibility description `Back`, not `text`) to reach the channel list and server rail.
- Discord 359.24 uses a floating bottom pill with your profile button (`<username>, Online`, resource ID `you_bar_profile_button`) and a `Notifications` button instead of a traditional multi-tab bottom bar.
- Inside channels and Search, Back is a `button` with description `Back`. On Notifications, Back is a `view` labeled `Back`.

## Server rail and channels
- The selected server rail button can carry a leading space in its description (for example `" server-name"`), while the server header button has no leading space (`"server-name"`). Confirm the server header text after switching servers.
- Uncategorized text channels appear above the `Text Channels` category header in both layout and accessibility tree order.
- A text channel row exposes its accessibility description (`"<channel> (text channel)"`) on the button with no `text` field on the button itself. Target the button by its ref or description (`desc`), not by `text`.
- **Voice channel trap:** A voice channel can share the same name as a text channel without a `(voice channel)` suffix. In testing, text `#general` was labeled `"general (text channel)"`, while voice `General` was labeled `"General"` with no type suffix. Always verify the `(text channel)` suffix before tapping, and never tap a bare channel name if the task did not ask to join voice.
- **Collapsed categories:** After switching to another channel, Discord can collapse a category such as `Text Channels` and omit its child channels from the tree entirely. The category header exposes no expanded or collapsed state. If an expected channel is missing from the list, tap the category header once and take a fresh snapshot.

## Reading messages and channel details
- Full snapshots and Markdown reads include message text. Interactive-only snapshots keep sender and media containers while dropping static message text nodes, so use a full read when extracting message content.
- Tapping `"<channel>, Member List"` in the channel header opens the details sheet with tabs `Members`, `Media`, `Pins`, `Threads`, `Links`, and `Files`, plus `Invite Members`, `Search`, `Mute`, and `Settings`. Tap the Back button in the sheet to return to the channel.
- Tapping `Notifications` in the bottom pill opens notifications with `Bookmarks`, `Reminders`, and `More`. Use Back to return to the server channel list.

## Server search and filters
- From the server channel list, tap `Search` (description `Search`). Search opens with tabs `Recent`, `Members`, `Channels`, `Media`, `Pins`, `Links`, and `Files`, plus a `Suggested` channel list and `Photos & Media`.
- Tap `Search Filters` to open the `"Filter results..."` popup, which includes `Dismiss popup window` and eight options: `From a specific person`, `In a specific channel`, `Has specific data`, `Mention someone`, `Sent on a date`, `Before a date`, `After a date`, and `By author type`.
- **Popup dismissal trap:** Do not tap `Dismiss popup window` by ref or label; its full-screen overlay center sits directly on top of the filter list and can tap `By author type` instead, inserting an `authorType:` chip into the search box. Use hardware `back` to dismiss the filter popup cleanly.
- Typing a query into the `Search` field and submitting switches to results (for example `Messages, (1)`). Dismiss the filter popup with `back` before typing, and **always verify the `Search` input text after submitting**: in testing, typing into the search field dropped a character (`Hello` became `Helo` and `Hllo` on separate runs) and falsely showed zero results. `Clear` removes typed query text but can leave an inserted filter chip behind, so verify the search field is empty before retrying.
- Just like channel chat, search result message snippets are omitted from interactive-only snapshots; take a full read to capture the matched message body, channel name, sender, and relative time.

## Drafts and permission gates
- Focus the composer using resource ID `com.discord:id/chat_input_edit_text`. Android may auto-capitalize the first letter of typed text.
- **Empty composer** shows `Send a gift`, `Toggle emoji keyboard`, and `Record Voice Message`.
- **Non-empty draft (keyboard closed)** shows `Send a gift`, `Toggle emoji keyboard`, and `Send`.
- **Non-empty draft (keyboard open)** hides `Send a gift` and leaves `Toggle emoji keyboard` and `Send`.
- Stop before tapping `Send` unless the task explicitly asked to send that exact message to that exact channel. Re-read snapshot refs after typing or toggling the keyboard, because ref numbers shift when buttons swap.
