---
name: apple-notes
description: "Unverified draft for Apple Notes on iPhone (iOS): identify the app, open a new note, handle editor/keyboard/checklist controls, refresh stale snapshot references, detect text-entry loops, and verify saved notes. Real-device creation test failed due to repeated erase/rewrite behavior."
keywords: [apple notes, notes, ios notes, note, checklist, new note, mobilenotes]
platform: ios
bundle_id: com.apple.mobilenotes
---

# Apple Notes (iOS)

Unverified draft skill for automating Apple Notes on iPhone. Based on real-device testing over USB with `phone-cli` (`devices`, `read`, `snapshot`, `tap`, `type`) and the Lusor iOS app. End-to-end note and checklist creation did **not** pass in real-device testing (see Known Limitations).

## Test Status and Environment

Observed on:
- Host: MacBook Air M4 with Node.js installed
- Device: iPhone 16 running iOS 27.3.1
- Connection: Lusor iOS app (TestFlight) paired, Workspace VPN connected, recognized as ready over USB by `npx phone-cli devices`
- Developer Mode: Already enabled (no settings changed); Lusor successfully read visible UI elements on the Developer Mode screen

Observed vs. unverified:
- **Observed**: Reading UI elements, entering the Notes editing interface, seeing multiple editor pages and keyboard controls, observing the Checklist control with state `Off`, seeing stale `snapshot` references after actions, observing a repeated erase/rewrite loop lasting about 3 minutes 33 seconds, stopping manually, seeing malformed title text (`L My Lusor Challengee`), and seeing `Take control` in the Lusor app to return manual control.
- **Unverified / assumed**: Exact iOS Notes button labels for creating a note, navigating back to the notes list, reopening a saved note, and confirming Checklist toggle transitions on iOS 27.3.1 were not independently verified in the failed run.

## Rules and Safety

- Never open, edit, append to, move, or delete an existing note unless the user explicitly identifies that note and asks to modify it.
- Do not assume a text-entry or toolbar action succeeded until a fresh `read` or `snapshot` confirms the expected UI state.
- Treat element references from `snapshot` as single-use when an action can mutate the screen. Always refresh with `read` or `snapshot` after each `tap`, `type`, or screen change.
- Stop immediately and yield control to the user (using `Take control` in the Lusor app when running interactively) if the agent repeats typing, erasing, or rewriting.
- Do not include credentials, personal identifiers, or private note content in logs or skills.

## App Identification

- App name: Notes (Apple Notes)
- iOS bundle ID: `com.apple.mobilenotes`
- Confirm you are inside Apple Notes (rather than a similarly named third-party notes app or a Settings screen) using a fresh `read` or `snapshot` before creating content.

## Step-by-Step Workflow

### 1. Pre-flight check

1. Confirm device readiness with `npx phone-cli devices`.
2. Run a fresh `read` or `snapshot` to inspect the current screen and verify you are in Apple Notes or on the Home Screen where you can open Notes.
3. If the screen shows an existing note already open in edit mode, do not type into it. Navigate back to the notes list or folder view first.

### 2. Create a new note safely

1. Take a fresh `read` or `snapshot` on the notes list screen.
2. Locate the New Note control by its visible label or accessibility role (avoid screen coordinates) and trigger it with `tap`.
3. Immediately take a fresh `read` or `snapshot` to verify the Notes editing interface opened on a **blank** note.
4. Abort if the editor contains unexpected existing text; do not overwrite it.

### 3. Handle keyboard, toolbar, and multiple editor pages

1. Take a fresh `read` or `snapshot` after entering the editor.
2. Expect the Notes editor to expose multiple pages/containers and keyboard accessory controls alongside toolbar actions (observed in testing).
3. If a target control (such as the Checklist button or formatting toolbar) is not visible or appears obscured by the keyboard, refresh the UI snapshot and inspect keyboard/toolbar controls before retrying.
4. Do not reuse element references captured before the keyboard appeared, dismissed, or changed state.

### 4. Enter title and body text

1. Focus the title area with a single `tap` using a fresh reference, then refresh with `read` or `snapshot`.
2. Enter the requested title using a single `type` call.
3. Immediately run a fresh `read` or `snapshot` and compare the visible title text character by character against the target string.
4. **Loop guard**: If the title is malformed (for example, stray leading/trailing characters or duplicated letters), do **not** enter an automatic erase-and-retype cycle more than once. Stop after 1 failed correction attempt and report the exact text seen on screen.
5. Move focus to the note body only after the title matches. Re-read the screen before entering body content or checklist items.

### 5. Create native checklist items

1. Take a fresh `read` or `snapshot` and locate the Checklist control.
2. Check its reported state before tapping. In testing, the Checklist control was observed with state `Off`.
3. Tap the Checklist control once using the fresh reference, then immediately run a fresh `read` or `snapshot`.
4. Confirm that the Checklist control state updated or that a checklist row appeared before typing the first item.
5. Type one checklist item at a time, refreshing the snapshot and verifying each line before moving to the next item.
6. If toggling Checklist does not visibly change state, stop and report that checklist mode could not be confirmed instead of typing plain text and claiming success.

### 6. Save, reopen, and verify

Apple Notes saves changes automatically in normal iOS usage (assumed platform behavior; not independently verified during the failed run).

1. After finishing entry, run a fresh `read` or `snapshot` to capture the full visible text and checklist state inside the editor.
2. Exit the note back to the notes list using the navigation/back control (found via a fresh snapshot).
3. Refresh with `read` or `snapshot` on the notes list to confirm the newly created note appears with the expected title.
4. Reopen the note from the list using a fresh reference.
5. Take a final `read` or `snapshot` and verify:
   - Exact title matches the user request (no extra or missing characters).
   - Every requested checklist item is present, complete, and uncorrupted.
   - Checklist items are native checklist items, not plain paragraphs, if a checklist was requested.
   - No existing notes were altered.

## Stale Reference Prevention

`phone-cli snapshot` element references were observed to become stale after actions. Follow this strict loop for every interaction:

1. `read` or `snapshot`
2. Choose one target control from the latest output only
3. Perform one `tap` or `type`
4. `read` or `snapshot` again before choosing the next action

Never batch multiple `tap` or `type` calls against references from a single earlier snapshot.

## Detecting Loops and Stopping Safely

Stop the run right away when any of these conditions occur:
- The agent erases and rewrites the same field or note content more than once.
- A text field shows repeated corruption after a single correction attempt.
- The same control is tapped repeatedly without a verified state change in a fresh snapshot.
- Elapsed time grows without forward progress toward verified items. (In real-device testing, an unchecked loop ran approximately 3 minutes 33 seconds before manual stop.)

Recovery procedure:
1. Stop issuing `tap` or `type` commands.
2. Take one final `read` or `snapshot` to capture the exact current state (partial or malformed text, Checklist state, active screen).
3. Report the failure honestly, including what was written, what remains unverified, and whether the user should inspect or clean up the draft note manually.
4. If running interactively through the Lusor app, direct the user to `Take control` to resume manual control of the iPhone.

## Success Conditions

Report success **only** if all of the following are confirmed by a fresh `read` or `snapshot` after reopening the note:
- A new note was created without modifying any existing note.
- The title matches the requested text exactly.
- All requested body lines and checklist items are present and exact.
- If a checklist was requested, checklist state is verified as active for the items.

## Failure Conditions

Report failure (or partial/unverified) if any of the following occur:
- The agent enters an erase/rewrite or repeated-tap loop.
- The run is stopped manually or times out before verification.
- Any title or item contains malformed text (such as `L My Lusor Challengee`).
- The Checklist control remains `Off` or its active state cannot be verified.
- The note cannot be reopened and independently re-read to confirm saved content.

## Known Limitations (Observed Real-Device Test)

- **Overall test result**: Failed (unverified).
- **Task attempted**: Open Apple Notes and create a note with a title and three checklist items.
- **Observed failure**: After entering the Notes editing interface, automation repeatedly erased and rewrote content for approximately 3 minutes 33 seconds until manually stopped.
- **State after stop**: Malformed title text `L My Lusor Challengee` was present. The Checklist control was observed as `Off`. Multiple editor pages and keyboard controls were visible.
- **Verification gap**: Neither the requested title nor any of the three checklist items were independently verified.
- **Root cause status**: Exact root cause (whether text-field focus, stale references, keyboard interaction, or multi-page editor handling) is not yet isolated.

## Future Verification Checklist

To promote this skill out of `skills-unverified/`, run fresh real-device tests and confirm:
- Blank new note creation reliably opens without touching existing notes.
- Single-pass title and body typing completes without erase/rewrite loops.
- Native Checklist toggle transitions cleanly from `Off` to active and creates three verified items.
- Saving, exiting to the list, reopening, and re-reading match all requested text verbatim.
