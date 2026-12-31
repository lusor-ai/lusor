## PR Title

[Lusor] Add WhatsApp iPhone agent skill — baseline eval + before/after

## PR Body

### Summary
Adds `skills-unverified/WhatsApp/SKILL.md` documenting verified navigation paths, selectors, edge cases, and failure recoveries for operating WhatsApp on a real iPhone via Lusor MCP tools / phone-cli. Includes baseline App Evaluation results and before-vs-after comparison.

### Device / environment
- iPhone (own), iOS — model and OS version to be confirmed from Settings (phone was locked during eval)
- WhatsApp — app version to be confirmed from App Store / Settings
- Connection: lusor_link, online/idle

### App selection (TARGET-APPS.md)
Selected WhatsApp (Tier 2 core app, installed). Indicators: `192 new items` badge on home screen; `41 unread chats` in Chats tab.

### Baseline evaluation — Task 1 (only task completable; phone locked after)

| Step | Action | Selector | Result | Latency | Notes |
|------|--------|----------|--------|---------|-------|
| 1 | Open WhatsApp | desc=`WhatsApp`, id=`WhatsApp` | PASS | <2s | Chats tab rendered |
| 2 | Open chat thread | desc=`My notes (You)` | PASS | <1s | Thread header shown |
| 3 | Focus composer | desc=`Compose message`, id=`ChatBar_ComposerTextView` | PASS | <1s | Keyboard appeared |
| 4 | Type message | keyboard type | PASS | <1s | `Lusor baseline test` |
| 5 | Send message | keyboard Return | PASS | <1s | Sent at 10:15PM |

**Baseline result: PASS (5 steps).** Message sent successfully.

### Bugs / quirks observed
- Transient `native_session_lost` / transport timeout on tap (CoreDeviceError 9022 / channel recv timeout). Recovery: re-read screen state via `lusor_screen_state`, retry tap.
- iPhone auto-locks to passcode screen after inactivity; session resumes only after unlock.
- Composer must be focused before typing; Return key sends the message.

### Before-vs-after (SKILL.md)
- Before: No documented path; agent must discover selectors by trial.
- After: `skills-unverified/WhatsApp/SKILL.md` provides verified selectors, edge cases, and failure recoveries for Tasks 1 path.

**Re-run status:** Could not complete the post-SKILL re-run because the iPhone returned to the passcode/lock screen and no passcode was provided. Tasks 2–5 (new chat, search, archived chats, media/voice) remain unverified.

### Sensitive data scrubbed
All observed personal data (names, phone numbers, card fragments, donation amounts, URLs, email addresses, message contents) has been scrubbed from this PR and from `skills-unverified/WhatsApp/SKILL.md`. Only generic selectors and verified paths are retained.

### Files changed
- `challenges/TARGET-APPS.md` (new)
- `skills/README.md` (new)
- `skills-unverified/WhatsApp/SKILL.md` (new)

### Review needed
- Confirm iPhone model, iOS version, WhatsApp app version from device Settings
- Complete Tasks 2–5 baseline + post-SKILL re-run once phone is unlocked
- Verify selectors against a fresh WhatsApp session
