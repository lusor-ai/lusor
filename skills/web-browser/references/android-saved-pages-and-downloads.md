# Chrome on Android: bookmarks, Reading list, history, downloads and going back

Use this on Android when the task mentions a bookmark, the Reading list, browsing history or a downloaded file in Chrome, or asks you to return to the page that was open before. Tested signed out on Chrome 134 (Android 16 emulator, English).

## Going back without losing a tab
- `phone_open({url})` opens a new tab every time, even when the same page is already open. Back on that tab's first page closes the tab and leaves Chrome, and nothing warns you.
- To return to the earlier page, tap the tab switcher (`com.android.chrome:id/tab_switcher_button`) and choose its card. Use Back only for a page you reached by tapping a link in the same tab.
- If a tab closed by mistake, open the menu, tap "Recent tabs" and pick it under "Recently closed".

## Two pairs of menu buttons that look alike
| Label | What it does |
|---|---|
| "Bookmark", an icon in the top row | Saves this page at once. It reads "Edit bookmark" if the page is already saved |
| "Bookmarks", a row lower down | Opens the list |
| "Download", an icon in the top row | Saves a copy of this page as a file at once |
| "Downloads", a row lower down | Opens the list |

To only look at a list, match the whole label. Open the menu by its resource ID, `com.android.chrome:id/menu_button`: a toolbar ref often goes stale while a page settles.

## Bookmarks
- The list reopens in the folder used last. Tap "Go back" to see all folders.
- A row shows the page title and the site, not the full address, so two pages can look identical. To tell them apart, tap the row's "Options" button, then "Edit", and read the address. "Navigate up" returns to the list.
- "Delete" has no confirmation. Ask before you delete, unless the task names that bookmark. "Undo" shows at the bottom for a few seconds.
- The "Bookmark saved" bar closes on its own. Don't press Back to dismiss it: once it is gone, Back acts on the page and can close the tab.

## Reading list
1. Save the page with "Bookmark", then tap "Edit folder" on the "Bookmark saved" bar. If the bar is gone, open the menu and tap "Edit bookmark".
2. Tap the row under "Folder", tap "Reading list", then "Move here". Tapping the folder only opens it. After "Move here", Chrome returns to the page.
3. To check, open "Bookmarks", tap "Go back" if a folder is open, then "Reading list". The page is listed under "Unread" and is no longer in "Mobile bookmarks".

## History
- Rows show the title and the site only. Search matches the address too: open "History", tap "Search" and type a part of the address that only that page has.
- "Remove" works at once, with no confirmation and no Undo. Check that one row is left in the search before you tap it. Opening a row to check it adds a new visit.
- "Delete browsing data" is a different action that clears much more. Never use it to remove one page, and ask before you use it.

## Downloads
- Downloading a file again can show a dialog titled "Download file again?" with "File name already exists" and a new name such as "report (1).csv". Its "Don't show again" box is already ticked, and accepting it leaves the setting "Ask where to save files" off. Untick the box before you tap "Download", unless the person wants that.
- With that setting off, a bar with the same title shows instead. Nothing is saved until you tap "Download again".
- "File downloaded" confirms the save. Report the name from the "Downloads" list, because a copy gets a new one.
- In the list, a file's "Options" button has "Share", "Rename" and "Delete". Delete has no confirmation, only a short "Undo", so ask first.

## When the page text is missing
The snapshot can lose the page and show only the toolbar and "Web View", even after earlier snapshots were fine. If a second snapshot is the same, press Home and open Chrome by its package name, with no address. The tab stays as it was. Opening the address again adds another tab.
