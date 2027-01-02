# Safari on iPhone: opening a URL, keeping a tab, and reopening a closed one

Use this on iPhone when a task opens an address, needs to return to a page it had open earlier, or mentions a closed tab or a download in Safari. Tested signed out of iCloud on Safari in iOS 26.5 (iPhone 17 Pro Simulator, English UK). The Chrome rules in [android-saved-pages-and-downloads.md](android-saved-pages-and-downloads.md) do not carry over: most of them are the other way round here.

## Opening an address does not always make a tab
Opening a URL that is not already open adds a tab, as it does on Android. Opening one that is already open in another tab does not: Safari switches to that tab instead, and the count does not change. With example.com in one tab and example.org in another, opening example.org from the example.com tab left two tabs, each still on its own address, and moved the selection.

So an agent can lose its place without losing anything. The count is not the thing to watch. Read the "Address" field after opening a URL, and if the task needs the earlier page, open its tab from the tab overview rather than assuming you are still on it.

## Back will not close a tab
On the first page of a tab, the bottom bar's "Back" button carries `disabled`. Tapping it anyway returns ok and does nothing: the tab stays, and Safari is not left. This is the opposite of Chrome on Android, where Back on that page closes the tab and leaves the app. Read the `disabled` marker rather than avoiding the button.

## Tabs and closed tabs are named by title alone
In the tab overview each card is named with the page title and nothing else, so two tabs on different sites can be identical: example.com and example.org are both "Example Domain". The same is true of the closed list. To tell two apart, open one and read the "Address" field. The group button reads "N Tabs, Tab Group", singular at one.

## Reopening a closed tab
"Recently Closed Tabs" is a section near the bottom of the Start Page on a new tab, not an entry in a menu. Open a new tab, scroll to the bottom, and the closed tabs are cells named with their page titles.

Two things to be careful of. Only the rows on screen are in the tree, and the section sits below the fold, so a snapshot taken before scrolling shows the heading with no rows under it and reads like an empty list. Scroll first. And the one control beside the heading is "Clear All", which empties the list; it is the first thing you reach there, so do not tap it while looking for an entry.

A new tab also needs a moment before its Start Page will scroll. Scroll calls sent while it is still settling return ok and move nothing, which looks exactly like a page that cannot scroll. Take a snapshot, check the vertical scroll bar's value, and scroll again rather than concluding the page is stuck.

## There is no downloads list behind the menu
The "More" menu holds "Share", "Add to Bookmarks", "Add Bookmark to...", "New Tab", "New Private Tab", "Bookmarks" and "All Tabs". There is no "Downloads" entry, so the Chrome pairing of a "Download" action and a "Downloads" list does not exist here, and a task that asks to open past downloads cannot be served from this menu. Saved files live in the Files app instead. This guide has not exercised an actual download, so treat anything beyond the absence of that menu entry as unchecked.
