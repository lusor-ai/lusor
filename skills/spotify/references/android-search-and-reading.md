# Search, albums, artists and podcasts on Android

Read this on Android before you search, play a particular version of a song, or
report from an album, artist or podcast page. Checked signed in on a real phone,
held upright, with Spotify 9.2.10 in English and the tree read over plain `adb`.

## What the screen tree leaves out

Rows can be on screen and still be blank in the tree. A blank row has bounds but
no text, so never report "no results" from the tree alone.

If the current tree has exactly one readable match for what you want, use it.
Otherwise take a fresh screenshot and tap the title by position. If the title or
control isn't clear there either, stop and say so.

- The Search tab, search results and the mini player were blank in the checks.
  Other setups may differ. When you tap a result by position, keep clear of the
  plus icon at the right edge, because it saves the item to the library.
- Album tracks can go blank after a long scroll. A scroll coasts further than you
  ask, so request 0.3 of the screen at most. If titles are missing, scroll back a
  little and read again.
- Podcast pages, the Releases page and the paused full player read well. Use the
  tree there.

While anything plays, even music the person started before the task, the screen
keeps moving. Reading the tree or tapping by text can then stall for about
25 seconds and fail. Don't retry. Use screenshots and tap by position, and pause
only if the task allows it.

## Search

1. Open the results directly: `https://open.spotify.com/search/<query>`, with
   spaces written as `%20`. Leave filters out of the link. Adding `/albums`
   searches for the word "albums".
2. Wait about 3 seconds, because the page is blank while it loads. Then read the
   tree, or take a screenshot if the rows have no text. Each row shows its type
   and artist, such as "Song • Eagles".
   Match the title, version, type and artist. Tribute bands and remasters sit
   next to the original.
3. To narrow the list, tap a filter such as Songs or Albums, by its text if the
   tree shows it. Their order changes with the query.

If you use the search field instead, check that it is focused before you type.
Enter with nothing focused opened the person's profile page.

A link can report success and leave the old page open. An artist link ending in
`/discography/single` did this. Check the page title after every link.

## Album: tracks and count

1. Check the title, artist and release date in the header. Search can list the
   same album twice, and reissues share the name, so the date settles it.
2. Scroll in small steps to the line after the last track, such as
   "13 songs • 1 hr 14 min". Use its count.
3. Stop there. "Related music videos" and "More by" follow, and their titles
   look like tracks.

## Artist: releases by type

1. On the artist page, scroll down once and read the tree. Tap "See discography"
   by its text. If it isn't there yet, scroll 0.3 and read again. From one of the
   artist's albums, "Show all" beside "More by" is quicker.
2. On Releases, tap Albums, "Singles and EPs" or Compilations by its text.
3. Read the titles and years from the tree. The list runs from newest to oldest,
   so its order answers "most recent". Open a release only if the task asks for
   the full date.

## Podcast: newest episodes

A show the person has played opens at the episode they stopped at, even with
"All episodes • Newest" above it. The first rows can be years old.

1. If the tree has "Back to the top", tap it by its text.
2. Read the tree again, then take each title, date and length. A Trailer card
   above the Episodes tab is not the newest episode.
3. Bonus episodes carry a BONUS label, and "Play Locked" means they need a
   subscription. Say so when you list one.

## Play one version and check it

Playing replaces what the person had paused, so play only when the task asks.

1. Tap the matching song row in the search results. It starts at once.
2. Take a screenshot. The mini player shows the title, the artist and a pause
   icon while it plays.
3. To pause, tap that icon by position.
4. Tap the title in the mini player to open the full player, then read the title
   and artist from the tree. Its main button reads Play when paused.
