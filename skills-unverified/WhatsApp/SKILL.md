# WhatsApp — Lusor iPhone agent skill (unverified)

Device: iPhone (own), iOS. App: WhatsApp.

## Verified navigation paths

All paths below were exercised on a real iPhone and recorded as pass/fail.

### Open WhatsApp to Chats tab

1. Home screen → tap app row `WhatsApp` (desc=`WhatsApp`, id=`WhatsApp`)
2. App opens to Chats tab (tab bar: Chats, Calls, Communities, Status, More)

**Status:** PASS. Latency: <2s from tap to Chats list render.

### Open a chat thread

1. From Chats list → tap chat row `My notes (You)` (desc=`My notes (You)`)
2. Thread header shows `My notes (You)`; composer bar at bottom

**Status:** PASS.

### Send a message

1. From open thread → tap composer field `Compose message` (desc=`Compose message`, id=`ChatBar_ComposerTextView`)
2. Type text via keyboard
3. Send via keyboard Return key

**Status:** PASS. Message `Lusor baseline test` sent at 10:15PM (confirmation: message bubble appears with timestamp).

## Selectors (verified)

| Element | Selector | Notes |
|---------|----------|-------|
| WhatsApp app icon | desc=`WhatsApp` / id=`WhatsApp` | Home screen row |
| Chats tab | id=`TabBarButton_Chats` | Bottom tab bar, value `41 unread chats` |
| Chat row | desc=`My notes (You)` | Id = `My notes (You)` |
| Composer field | desc=`Compose message` / id=`ChatBar_ComposerTextView` | Bottom composer bar |
| Send | keyboard Return key | After typing into focused composer |

## Edge cases observed

- iPhone auto-locks to passcode screen after inactivity; session resumes on unlock.
- Transient `native_session_lost` / transport timeout can occur on tap; retry the action after re-reading screen state.
- Composer field gains keyboard focus on tap; keyboard Return key sends the message.

## Failure recoveries

| Failure | Recovery |
|---------|----------|
| Tap returns `native_session_lost` / timeout | Re-read screen state via `lusor_screen_state`, then retry the tap |
| Composer not focused | Re-tap `Compose message` desc before typing |
| App not on Chats tab | Tap `TabBarButton_Chats` to return to Chats list |

## Not verified (could not complete — phone locked)

The following planned baseline tasks were not executed because the iPhone returned to the passcode/lock screen and no passcode was provided:

- Start a new chat (New Chat button)
- Search chats (Search bar)
- Open archived chats
- Send media / voice message

These remain unverified and are intentionally absent from the verified paths above.
