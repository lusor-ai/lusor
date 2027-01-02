# Spotify library, queue, player, playlists and credits on Android

Checked on a real Android 16 phone with Spotify 9.2.10, signed in, on what looks like the Free plan (Premium tab and adverts). Match controls by label, not position. Other versions and plans may differ.

## Reading the screen

- `phone snapshot -i` is good for finding controls but leaves out text. It missed artist names in search results and the queue, episode dates, the selected speed, the time left on the sleep timer and most of the song credits.
- Use plain `phone snapshot` when you need that text. In search results it adds lines such as "Song • Artist", which separate versions with the same title.
- Use `phone screenshot` when a library row shows an ID instead of a title. That ID was the owner line of a playlist with a blank title.
- Many labels can only be matched as a description. If a tap by text returns `not_found` and mentions `desc`, tap by description with the same label.
- If a label matches several elements (`ambiguous_match`), use the ref from a fresh snapshot.
- After `stale_ref`, take a new snapshot and use the new ref, or tap by label. This was common just after a menu opened, playback started or a page loaded.
- `phone scroll up` can report ok while the list stays still. Compare the first row before and after. Leaving the page and opening it again returned it to the top.
- The keyboard hides the mini player and the tabs. Leave the search with "Cancel" to get them back.
- Send one action, check it, then send the next. A queued tap goes wrong when the one before it failed.

## Search

1. Tap the Search tab, then "What do you want to listen to?", then type the query. Song results appeared without pressing Enter.
2. Before a second search, tap "Clear search query" and check that the field is empty. Otherwise the new text is added to the old text.
3. Check the typed text in the next snapshot. One query gained an extra letter.

"Add ... to My Library", "Add to Liked Songs", "Follow" and "Add item" in the player all save something. Leave them alone unless the task asks.

## Library filter and sort

1. Open Your Library and note the sort label above the list, for example "Recents". This is the value to restore.
2. Tap "Playlists, show only playlists." It is on when the snapshot marks it `checked`.
3. Tap the sort label, then choose "Alphabetical", "Recently added", "Creator" or "Custom order".
4. Confirm that the label above the list has changed, then read the rows. Liked Songs stayed first in both Recents and Alphabetical, so say so when you report the order.
5. To restore, tap the sort label and choose the original value. In the open menu the current option is listed only as `checked`, with no name.
6. Tap "Clear filter selection" to remove the filter, and confirm the sort label again.

## Queue

1. Check the mini player first. If it shows "Advertisement", the queue may not show songs you add until the adverts finish. Playing through two adverts took about a minute. This plays sound, so if the task did not ask for playback, ask first.
2. In search results, tap "More options for song ..." on the right version, then "Add to Queue". A short "Added to Queue" notice follows.
3. Open the queue with "Go to Queue" in any song's menu or in the full player.
4. Read it with plain `phone snapshot`. Songs you added are marked "Queued" and come first. Songs without that mark come from the current playlist or radio, even if the title matches.
5. If scrolling up does not reach the top, close the queue and open it again. It reopens at the top.

Removing one queued song: no way to do this was found in this version. Rows have no menu, and there is no edit or select control. Do not experiment, because every gesture tried did something else:
- A left swipe or a long press plays the song at once. Queued songs above it are dropped.
- A right swipe adds the same song again.
- Dragging "Reorder track" sideways does nothing.

If the task asks for a removal, look once for a remove control. If there is none, leave the queue alone and tell the person which songs are still queued and that the removal was not done.

## Podcast speed and sleep timer

1. Search for the show and tap its row, not a search suggestion. Check that the list says "All episodes • Newest".
2. The newest episode is the first row. Wait for the list to load and take a second snapshot before scrolling. Its Play button then showed without scrolling, and one scroll hides it. If you pass it, tap "Back to the top" if shown, or leave the page and open the show again.
3. Tap "Play ..." for that episode, then "Currently playing track" to open the player.
4. Tap "Playback speed", then the ref of the speed you want. The sheet stays open and plain `phone snapshot` shows the chosen speed, for example "1.5×". Press back. The player label then reads, for example, "Playback speed, 1.5x".
5. Tap "Sleep timer", then the length, for example "15 minutes". The menu closes. Open "Sleep timer" again and use plain `phone snapshot`: the heading shows the time left, for example "Sleep timer - 15 min left", and "Turn off timer" is listed.
6. To undo, tap "Turn off timer". Then tap "Playback speed, 1.5x" and "1", and press back. The label returns to "Playback speed".
7. Tap "Pause". The button becomes "Play". Open "Sleep timer" once more and check that "Turn off timer" is gone.

## Playlists

Only create or change a playlist when the task asks.

1. Tap the Create tab, then "Playlist". The name field is focused and typing replaced the suggested name. Check the name, then tap "Create".
2. On the playlist page tap "Add to this playlist", then "What would you like to add?", and type the song and artist.
3. If old or recent items show, look again, because results load slowly. Use a screenshot to choose the right artist, then tap "Add ... to playlist" on that row.
4. The app returns to a suggestions page without a clear confirmation. Add the next song from there, or tap "Back" and check the playlist page.
5. To remove a song, tap "Open context menu for ..." on its row, then "Remove from this playlist".
6. Read the songs again. Rows under "Recommended Songs" are not in the playlist.
7. Never delete a playlist without asking the person first and getting a clear yes. A new playlist was public by default: its menu said "Public playlist". Mention it, and do not change it unless asked.

## Song credits

1. Search for the song, pick the right version, and tap "More options for song ...".
2. Scroll down once in the menu and tap "View song credits".
3. Read the page with plain `phone snapshot`. Writers are under "Composition and lyrics", separate from "Production & Engineering" and "Performers".
4. Tap "Close". Do not tap "Follow".

## Before reporting

- Check each requested change on screen. A tap that reports ok is not proof.
- Confirm that the sort, filter, speed, timer and playback are back as the task asked.
- Say what you could not confirm, and list anything left behind, such as queued songs or a new playlist.
