# Reddit Android: feed links, community rules and safe taps (read-only)

Seen on a real phone with Android 12 and Reddit 2026.50.0, signed in, app in English.

## Open a sorted feed by link
- `https://www.reddit.com/r/<name>/top/?t=all` opens a community sorted by Top. `week`, `month` and `year` also worked as the range.
- `day` changed the label to "TOP POSTS PAST 24 HOURS" in our test, but no posts were listed. If that happens, do not report an order.
- `https://www.reddit.com/r/<name>/hot/` opens Hot. This was checked once, apart from the agent test of this guide.
- The link also changes the sort Reddit remembers for that community, so a plain `/r/<name>/` link can open on an old sort. Name the sort in the link when order matters.
- If the task says to use the app's own search or menus, do not use a link.

## Prove the sort when the feed has no label
- Some communities show only a sliders icon (`feed_options`). Tap it to open the sort sheet, then take a screenshot. The element tree did not show which sort is active.
- In the version above, Hot and New had a tick and a filled icon. Top had a filled icon and no tick. We did not check Best, Controversial or Rising.
- The range under Top and Controversial changed on both rows together, so it does not tell you which one is active.
- If the sheet is unclear, check the order itself. For Top, vote counts should fall down the list and post ages should fit the range.

## Community names
- In the communities we checked, the name in the header and on Join has an invisible character after `r/`. The text selector `r/Android` found nothing on its own page. Use the element's ref.

## Search all of Reddit from a community
- Search opened on a community page is limited to it. To search all of Reddit, tap "Remove" on the community chip before you type. Once there was text in the field, the chip was gone.

## Read and count community rules
1. Tap the description in the community header (`subreddit_header_description`), then scroll to "Subreddit Rules". The rules are numbered.
2. Scroll in short steps until the section after the rules appears.
3. Check that no number is missing, then compare the count with a screenshot. The tree once left out one rule, and once listed no rules and did not change after a scroll, although the screen had moved. If that happens, read the rules from a screenshot after each scroll.

"Learn more about this community" in the menu can hold a separate rules text with other headings. If the task does not say which one it wants, use the numbered list and say so.

## If the screen is not what you expected
- If the tree lists no posts, take a screenshot. In three of our tests, posts were on the screen but missing from the tree. In two of them we read the tree again, and it did not help.
- In one earlier run the notification shade covered Reddit, and after Back the search was gone. If a read names another app, check which page you are on before you continue.

## Taps to avoid
- Vote arrows had no elements of their own in the trees we saw. Never tap by coordinates in a row of votes, comments and shares, or inside `post_footer`.
- Join sits in the community header and on opened posts. A Join button below the rules can belong to a different community, so read the name beside it. In a read-only task, never tap Join or "Message Mods".
- Ask the person before voting, joining, commenting, posting, sharing, saving or messaging.
