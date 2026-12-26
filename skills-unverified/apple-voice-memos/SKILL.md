---
name: apple-voice-memos
description: Record, name, find, play, delete and recover one recording in Apple Voice Memos on iPhone. Use for a single voice memo, and for safe retries that must not start a second recording or delete the wrong one.
keywords: [voice memos, ios, apple voice memos, record audio, recording, rename, recently deleted, recover]
platform: ios
bundle_id: com.apple.VoiceMemos
author: pavel-zolotov
---

# Use one recording in Apple Voice Memos

Record only when the user explicitly asks, because the microphone picks up everyone nearby. Treat recording titles and transcripts as private, and do not repeat unrelated ones in replies. Ask the user before deleting, sharing, or trimming a recording, and before allowing a permission prompt.

## Open

1. An intro sheet can cover the list on first use or after an update. The list and its `Record` button stay in the accessibility tree behind it. If a `Continue` button is present, tap it first. Opening the app by its address can fail with `backing out to the app's first screen did not change the screen` while the sheet is up. Then open the app with an `openApp` action and close the sheet.
2. The first screen is titled `Voice Memos` and lists folders with counts, such as `All Recordings, One recording`. Tap `All Recordings`. `Back` (id `BackButton`) returns to the folders.
3. Each recording is a cell labeled `Title, time`. Its value is the length, such as `0:0:19.000000`. Tapping a cell expands it and shows its controls. Only one cell is expanded at a time.

## Record

1. In `All Recordings`, note the number of cells. Tap `Record` (id `RecordButton`) once. Recording starts at once.
2. The first recording can raise a location prompt. It only names recordings by place, and recording continues behind it. Ask the user, or choose `Don't Allow`, which does not stop the recording.
3. Confirm that `Duration` is counting up. While recording, `RecordButton` is still in the tree behind the panel, so its presence does not mean that recording is off. Never tap it again to retry.
4. To finish, tap the button with id `StopButton`. Do not select by the text `Stop`: the Dynamic Island has a second `Stop` button.
5. To pause, tap `Sheet Grabber` to expand the panel, then use `Pause` (id `PauseButton`) and `Resume` (id `ResumeButton`). The expanded panel has no `StopButton`. Finish with `Done` (id `RecordingView/DoneButton`). A paused recording already has a cell in the list, so do not count that cell as finished.
6. The new cell is first in the list, expanded, and named `New Recording`, or `New Recording 2` and so on when that name is taken. With location access it is named by place. One more cell than before means success. Do not record again.

`REPLACE` and `RESUME` texts are always in the tree near the record button. Ignore them.

## Rename

1. Expand the recording. Its title is a text field inside the cell. Fill it with the new name.
2. Press Enter. The cell label changes only after Enter, so check the label, not the field.

`More` (id `More Actions button`) in the expanded cell also has `Rename`, `Share`, `Duplicate`, `Move`, and `Options`. For favorites use the id `RecordingCell/FavoriteMenuItem`, because the spelling of its label follows the phone's language.

## Find and play

1. Tap `Search` and fill the search field, whose label is `Titles, Transcripts`. A result can match by transcript, so check its title. `No Results for` means no match. Tap `close` to leave search. The cell is then collapsed.
2. In the expanded cell, tap `Play` (id `ShuttleBar/PlayButton`). It becomes `Pause` (id `ShuttleBar/PauseButton`), and `Track Position` shows the current second. Pause when done.

## Delete and recover

1. Ask the user first. `Delete` (id `ShuttleBar/DeleteButton`) acts at once, with no confirmation. Before tapping it, check that the expanded cell is the exact target. If two recordings share a title, compare the time and the length.
2. An alert `Recording moved to "Recently Deleted"` can appear after the deletion. It is a notice, not a question. Tap `OK`, or it blocks the next tap.
3. To undo, go back to the folders and open `Recently Deleted`. This folder is listed only while it holds something. Expand the recording, tap `Recover` (id `ShuttleBar/RecoverButton`), then `Recover Recording`. It returns to `All Recordings`.
4. In `Recently Deleted`, `Delete` has the id `ShuttleBar/EraseButton` and erases for good. Use it only if the user separately confirms permanent deletion. Otherwise the recording stays there for 30 days.

## State and refs

Read fresh state after every transition, because refs go stale. Prefer the ids above over text and coordinates. After a failed or uncertain step, read the list and its count before repeating anything.
