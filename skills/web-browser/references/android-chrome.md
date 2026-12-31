# Chrome on Android: Incognito, tabs, page state and Find in page

Use this on Android when the task mentions Incognito or private browsing, closing tabs, Desktop site or Find in page, or when a page looks empty in the snapshot. Tested signed out on Chrome 124 (Android 15 emulator, English).

## Incognito
`phone_open({url})` always opens a standard tab, even when an Incognito tab is in front. It reports success, and the address is saved in the browsing history. Never use it for a private page.

1. Open Chrome by its package name, with no address.
2. Open the menu at the top right and tap "New Incognito tab".
3. Take a snapshot and check for the image labeled "Incognito mode" beside the address bar. No label means a standard tab, so stop and go back to step 2.
4. Type the address into the address bar and submit it.
5. Check for "Incognito mode" again before you report.

- Chrome blocks screenshots in Incognito, so they come out black. That is not a crash or a blank page. Read the snapshot instead.
- If a private page did open in a standard tab, tell the person, because it is in their history now. Ask before you delete history.
- The list from `phone browser tabs` mixes standard and Incognito tabs without marking them. Use the tab switcher to tell them apart.

## Closing tabs
Closing a tab can lose a form or a page the person still needs. Close only what the task names.

- Tap "Switch or close tabs" (resource ID `com.android.chrome:id/tab_switcher_button`). With an Incognito tab open, the top row has "Standard tabs" and "Incognito tabs". Check which one is selected first.
- Each card has its own close button, labeled "Close", the page title and "tab". Two cards can share a title. The tab that was in front is marked selected, and newer tabs come later in the list.
- When titles match, tap the ref of the exact card from a fresh snapshot. Don't pick by label alone.
- After closing, read the cards again. If the wrong one went, tap Undo in the bar at the bottom before it disappears. Refs go stale when that bar leaves, so take a new snapshot first.
- To close only Incognito tabs, select "Incognito tabs", open the menu and tap "Close Incognito tabs". The confirm button reads "Close all tabs", but the dialog is titled "Close all Incognito tabs?". Check the title before you confirm. When the last one closes, the Standard and Incognito switch is gone.
- "Close all tabs" in the menu on the Standard side is a different action. Use it only when the task asks to close everything.
- When you finish, tap the selected card to put the person back on their page.

## Desktop site
- The menu row reads "Desktop site" whether it is on or off, and the checkbox beside it has no checked state in the tree.
- The state is in the row's description, which a compact snapshot leaves out. "Turn off Request desktop site" means it is on now. "Turn on Request desktop site" means it is off. Read the description from a JSON snapshot. A screenshot of the checkbox also works, except in Incognito.
- Tapping the row changes the setting and reloads the page. To only check it, read it and press Back.

## Find in page
1. Open the menu, tap "Find in page" and type the word.
2. Read the counter, such as "3/12". The second number is the total. The page scrolls to the first match.
3. The arrows and the X are labeled "Previous", "Next" and "Close" in their descriptions, not as visible text.
4. Tap Close when you finish. The first Back press only hides the keyboard.

## When the page looks empty
- The first snapshot after Chrome starts often shows only the toolbar and a node named "Web View", while the page is fully drawn. Take a second snapshot before you decide that a page is blank or still loading.
- If the text is still missing, take a screenshot. If the page is there, press Home, open Chrome again and read it once more. Don't reload, since that can clear a form.

## Menu button and notices
- The menu button's label changes. It reads "Customize and control Google Chrome", or "Update available. More options" when an update is waiting. Find it at the right end of the toolbar, or by the resource ID `com.android.chrome:id/menu_button`.
- A first run screen asks to accept the Terms of Service, and an "Enhanced ad privacy" notice can cover the page later. These are the person's choices, so ask before you accept anything.
