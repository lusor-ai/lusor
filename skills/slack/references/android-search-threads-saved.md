# Android search, threads, drafts and saved items

Use this guide on the Slack Android app when the person is signed in and the task searches one channel, reads a thread, keeps or clears a reply draft, or uses Saved. Tested with phone-cli 0.7.7 on an Android emulator running Android 16 and Slack 26.12.30.0.

Commands: a text selector is `phone tap` with the text option and the full, exact label. A long press is `phone tap` with the long option. `phone type` takes the submit and clear options. A ref tap takes the ref and the seq of the latest observation.

## Launch state
- Slack reopens on the last screen used: Home, a channel, a thread or search results. Observe before acting.
- Slack Home shows the Saved row and the channel list, above a bottom bar with Home and Search tabs.
- From a thread or channel, press Back once per level to reach Home. From search results, tap the Home tab. With the keyboard open, the first Back only closes it.
- Home can still be settling just after launch, so a ref from the first snapshot can fail with stale_ref.

## Read the screen
- `phone snapshot -i` leaves out message text and reply counts, and shows search results with only their channel name. Use `phone read` to see them. Use a full `phone snapshot` for exact text, because `read` turns line breaks into spaces.
- In `phone read`, search results, Saved items and a message's sheet options start with an unlabelled `view` ref, then their text lines. A Saved item's sheet options start with `com.Slack:id/container`, and messages with `com.Slack:id/message_layout`. Tap or long press that first ref, not the avatar icon ref inside the row.
- Hyphenated channel names carry invisible zero-width characters in their text. A text selector opened a channel without a hyphen. For other channels, tap the row ref from a fresh snapshot.

## Search one channel
1. Tap the Search tab. The field "Jump to or search…" takes focus.
2. Type `<words> in:#<channel>` into it with the submit option.
3. Results open on the Messages tab. Each tab label carries its count: `Messages N`, `DMs N`, `Files N`, `Canvases N`, `Channels N`.
4. `phone read` shows each result's channel, author, time and text. Long text ends in "…". Tap the result row to open the channel at that message and read it in full. Back returns to the same results.
- Report the count from `Messages N` and the channel above each result. "From a thread" also marks parent messages, so it does not mean the result is a reply.

## Open and read a thread
- The reply count under a message ("1 reply" or "N replies") opens the thread. Find it with `phone read` and tap it with a text selector.
- The text selector needs the whole label. While a reply draft exists, the label gains " & 1 draft" and the shorter label returns not_found.
- A search result opens the channel, not the thread.
- The thread screen is titled "Thread" over "Message in #<channel>". The parent comes first, then the replies, then the input "Add a reply". The last reply is the last message above the input.
- Consecutive replies from one author show no name or time after the first.
- The thread header shows "Clear from saved items" even when the message is not saved. It is not saved state. Don't tap it.

## Drafts
- Check the parent message with `phone read`, then type into the reply input without the submit option. Never tap Send, and leave "Also send to #<channel>" unticked.
- Press Back twice to leave (keyboard, then thread). The draft stays: the channel label shows " & 1 draft", and the reopened thread has the text in the input and the same reply count.
- Clear a draft. `phone type` with empty text is rejected with `type text must not be empty`, so:
  1. In the channel, tap the reply count with its full label, including " & 1 draft".
  2. Take the input ref from `phone snapshot -i` and type one character into it with the clear option.
  3. Run `phone press backspace`.
  4. Confirm the input shows "Add a reply" and Send is disabled. Press Back twice. The label has dropped " & 1 draft" and the last reply time is back.

## Saved items
- Save: long press the message row, read the sheet, tap More actions, read again, then tap Save for later. The first sheet has no save option. The sheet also holds reactions, Edit message and Delete message, and for a reply "Send reply to this channel", so tap only the exact row. Confirm the "Saved for later" tag above the message.
- On a message tagged "To-do", the sheet showed "Move to saved" instead of Save for later.
- Find: on Slack Home, `phone read` shows the count next to Saved, such as "N items". Tap "Saved" to open the list, where `phone read` shows each item's channel, time, author and text.
- Remove: long press the item, then tap Clear saved. It removes only that item and shows the toast "Item cleared".
- Confirm by the missing item and the lower Saved count on Slack Home, and that the message lost its tag. Empty list texts vary.
- Tapping "Close sheet" left a message sheet open. Press Back to close it.

## Stale refs and recovery
- stale_ref means the screen changed since the last observation, so the tap did not run. Observe again and retry with the new ref and seq.
- The "Item cleared" toast disappears a moment later and makes the last ref stale. Observe again, or leave with `phone press back`, which needs no ref.
- A text selector tap needs no seq but uses one up, so observe again before the next ref tap.

## Ask first
Ask the person before you send, react, edit, delete or clear a saved item, and do it only when they asked for that exact action on that item. The same applies to Move to saved, Move to to-dos and Send reply to this channel. The parent skill's other gates still apply.
