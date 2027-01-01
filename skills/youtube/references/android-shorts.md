# YouTube Android Shorts (read-only)

Tested on a real Samsung SM-A536E with Android 16 and YouTube 21.51.370.

## Starting a Short
- Signed in, tap the "Shorts" tab. Coming back to the tab later can resume the Short you left instead of starting a new one.
- In Incognito the Shorts tab has no videos. It reads "Recommendations are off" and offers "Turn off Incognito". Don't tap that. Open a Short from Search instead.
- From Search, submit the query and pick a card in the results grid. Titles, channels and view counts on these cards are unnamed view nodes, so read them with a hybrid reading or a screenshot, then tap the card's picture. Skip cards marked Sponsored.
- On the results page, the element labeled "Shorts" is the bottom tab, not a filter. Tapping it leaves the results.
- A Short is open when a fresh snapshot shows "Pause video" or "Play video" and a slider such as "0 minutes 5 seconds of 0 minutes 24 seconds".

## Reading the current Short
- The accessibility tree names only the player controls: "Pause video" or "Play video", "Next Video", "Previous Video", "Search", "More actions" and the time slider. The like, comment and save counts, the @handle, Subscribe and the caption are unnamed view nodes.
- Take a hybrid reading (snapshot with `read` set to `hybrid`) to get the counts, the @handle and Subscribe as text. If hybrid reading isn't available, use a screenshot.
- The right rail runs from top to bottom: Like, Comments, Save, Share, Remix. A hidden count shows a word instead of a number, for example "Like" above a comment count of 830, so match each value by its place in the rail and never by counting numbers.
- The caption can be missing or split in a hybrid reading, and text inside the video is picked up too. Confirm the caption in the description sheet or a screenshot.

## Moving between Shorts
- Signed in, swipe up for the next Short and swipe down for the previous one.
- In Incognito there is no next Short. Swiping up reports ok but lands on the "Recommendations are off" page. Press Back from the Short to return to the results grid and open another card. If you already swiped, tap "Home" and search again.
- Don't rely on the "Next Video" label. The player overlay covers it and the snapshot marks it `[occluded by eN]`. In Incognito, tapping it reported ok but only paused the same Short. [phone-cli issue 50](https://github.com/lusor-ai/phone-cli/issues/50) covers this kind of tap.
- After each move, check that the total time on the slider or the @handle changed before you report the new Short.

## Comments
1. Take a hybrid reading and find the value under the speech bubble, the second item in the right rail, directly below Like and above Save. If the Like count is hidden, the first number is already the comment count. Check a screenshot when the rail is unclear, then tap that value.
2. The sheet is open when the tree shows a header such as "Comments. 5.5k". The rail shows the longer count, for example 5,544.
3. Comment bodies are unnamed view nodes, so read them with a hybrid reading or a screenshot. The "Like this comment along with 32k other people" labels hold the like counts.
4. Tap "Close" or press Back once. The same Short stays open.

## Exact views, likes and date
1. Tap "More actions", then "Description". The same menu holds Clear screen, Captions, Quality, Report and Send feedback.
2. The description sheet does have labels, for example "44,466,698 views", "453 thousand likes" and "6 Jun 2026", plus the full title and description. Prefer these over the short numbers in the rail.
3. Tap "Close" or press Back once to return to the Short.

## Leaving and permission gates
- With no sheet open, Back leaves the Short. From the Shorts tab it goes to Home, and from a Search result it returns to the results.
- Ask the user before tapping Like, Dislike, Save, Share, Remix, Subscribe, Report or the "Comment..." box.
- Don't copy commenter handles into logs or reports.
