# Android messaging, reply drafts and connection invites

Use this guide on the LinkedIn Android app when the person is signed in and the task is to find a conversation, read it, prepare a reply, prepare a connection invite with a note, or check pending invitations. Checked with phone-cli on a real OnePlus Nord 4 (CPH2661, Android 16, 1080x2414) running LinkedIn 4.1.1288, first over Wireless Debugging and then over USB adb.

Selector notes: this file avoids double hyphens, so flags are written in words. Desc selector and text selector mean the long options of `phone tap` named desc and text. The ref selector uses ref with its seq value.

## Bottom bar on this build

- The bottom bar here is `Home 1 of 5`, `Network 2 of 5`, `Notifications 3 of 5`, `Video 4 of 5` and `Jobs 5 of 5`. Other builds put Jobs second and end with More, so read the tab labels before tapping by position.
- Tab labels carry unread suffixes, for example `Network 2 of 5, 1 new notification available`, and the suffix disappears once it is read. A desc tap needs the exact current label, so copy it from a fresh snapshot.
- Refs on Home go stale fast because the feed keeps updating (`stale_ref`). Tap tabs by desc instead of by ref.

## Open Messaging

- Messaging is the speech bubble at the top right of Home (`button "messaging"`, res `com.linkedin.android:id/home_messaging`). Over USB adb a desc tap on `messaging` opens the inbox.
- Over Wireless Debugging on OnePlus, each new adb connection shows a system notification saying wireless debugging is on (tap to turn it off) across the top of the screen. Taps on the LinkedIn top bar (`messaging`, `Post`, the search bar, `Search messages`) land on that notification instead, return `ok`, and open Developer options or the notification settings. The notification cannot be turned off on that phone.
- Fallback that works on any connection: `phone open "https://www.linkedin.com/messaging/"`. The app handles the link itself and lands on the inbox in about 2 seconds.
- Confirm the inbox by `com.linkedin.android:id/conversation_list` and the filter chips `Focused`, `Jobs`, `Unread` and `Drafts`. If the foreground app is `com.android.settings` or `com.oplus.notificationmanager` after a tap, press Back and retry over USB or wait a few seconds for the notification to hide.

## Find a conversation and read it

1. Tap desc `Search messages`. A list of recent names appears and the field `Search messages` is already focused.
2. Run `phone type "<name>"` with no submit. Results filter as you type.
3. Results have two parts: a row of people (`view "<name>"`) and the conversation rows (`Button, <name>, You: <last message>, <day>`). Tap the conversation row, not the person, to open the thread.
4. In the thread, the accessibility tree lists messages newest first, while the screen shows them oldest first. Date separators such as `THURSDAY` are missing from the interactive snapshot. Use the time inside each sender line to tell which message is latest, or take a screenshot.
- Each inbox row also carries hidden swipe actions `More`, `Unread` and `Other` marked occluded. Ignore them and tap the row button itself.
- The sender line can include badge text such as `LOGOS_BUGS_LINKEDIN_BUG_PREMIUM_V2_XXSMALL+PREMIUM_INBUG`. Strip it before reporting a name.

## Prepare a reply without sending

1. Tap desc `Write a message…` (the placeholder ends in a single ellipsis character) and type the draft.
2. As soon as the field has text, `Record a voice message` is replaced by `Send` (res `com.linkedin.android:id/keyboard_send_button`). Never tap it unless the person asked to send this exact text.
3. To clear the draft, do not press backspace once per character. It took 24 presses in testing. Type one character with the clear option on `phone type`, then press backspace once.
4. Confirm the field is back to `Write a message…` and the mic button has returned.
- Leaving a thread with text in the field saves it under the `Drafts` chip in the inbox.

## Prepare a connection invite with a note

- On a profile, the top buttons are usually `Message`, `Follow <name>` and `More`. Connect is inside More for many people.
- The More sheet has both `Connect` and `Personalize invite`. `Connect` can send the invite at once with no note. Use `Personalize invite` when a note is wanted.
- Each sheet label is a `view` with an unlabeled `button` right after it. Tap that button ref, not the label.
- The note screen is titled `Personalize invitation`. The field hint reads `Ex: We know each other from…` and the counter shows `<n>/300`.
- The send button on this screen is labeled `Connect`, not `Send`. Treat it as the send action.
- Over 300 characters the app keeps the extra text, the counter turns red (for example `303/300`) and Connect greys out, but the snapshot does not mark the button disabled. Read the counter before reporting that a note fits.
- To back out, press Back twice. A dialog asks `Cancel invite` or `Continue editing`. Tap `Cancel invite`, then check the profile still shows `Follow` and no `Pending`.

## Check invitations

1. Open the Network tab. The first card is `Invitations (<n>)`, which is the received count.
2. Each invite row has `Ignore an invitation to connect from <name>` and `Accept <name>'s invitation` as labels, each followed by an unlabeled button. Do not tap either unless asked.
3. Tap the button right after `Invitations (<n>)` to open the full list with `Received` and `Sent` tabs. Received shows chips like `Focused <n>`, `Verified <n>` and `Mutual Connections <n>`.
4. Tap text `Sent`. The chip `People <n>` gives the sent count. Rows show `Withdraw invitation sent to <name>` followed by an unlabeled button, and the note preview ends in `show more`.

## Permission gates

- Stop before `Send` in a thread, `Connect` on the profile sheet or the note screen, `Accept`, `Ignore` and `Withdraw`. These act in the person's name.
- Opening a profile can tell its owner who viewed it. Open only the profiles the task needs.
- Do not read out private message text beyond what the task asks for.
