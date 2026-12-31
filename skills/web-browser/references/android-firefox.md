# Firefox for Android

Tested on an Android 16 emulator with Firefox 162.0.2.

## Opening an address
1. A plain `phone_open` with a URL goes to the default browser, so open Firefox with `phone_open({app: "org.mozilla.firefox"})`.
2. If "Set Firefox as your default browser app?" or an offer to turn on notifications comes up at launch, tap "Cancel" or "Not now" unless the user wants them.
3. For another site while a page is open, tap "New tab" in the toolbar first ("Add tab" in the tab list). Type into the address bar of an open page only to stay on the same site. Its label is the current address followed by "Search or enter address".
4. A new tab, normal or private, has no focus in the address bar. Tap "Search", then check for a focused text field before typing. Without one the address is lost, or a menu "This time search in:" opens (press Back).
5. Type the address with `phone_type` using `humanize: true`. Fast typing can lose a letter even when the tool reports success, and a lost letter opens a different site, for example example.co in place of example.com.
6. Read the address back with `phone_snapshot` before pressing Enter. If it is wrong, clear the field and type it again.
7. After loading, check the address bar and the page title.

## Private tabs
1. Tap the tab counter in the toolbar ("Non-private Tabs Open: 1. Tap to switch tabs."), then "Private Tabs Open: 0. Tap to switch tabs.", then "Add private tab". The numbers change with the open tabs.
2. "Search" can stay a plain label here, even after several taps. If no text field opens, tap the tab counter, then press Back: the field is open with the cursor in it.
3. Screenshots come out black in private tabs, so read the screen tree with `phone_snapshot`.
4. The first private page can bring up Android's notification question: choose "Don't allow" unless the user wants notifications.

## Closing and counting tabs
- Close one tab with its own "Close tab <page title>" button in the tab list, then read the open counts of normal and private tabs there.

## Reading a page
- A tip bubble such as "Shake your device to summarize this page" hides the page and the toolbar from the tree. Tap "Dismiss", then run `phone_snapshot` again.
- "Search", "Dismiss", "More options", "New tab" and "Reader view" are descriptions, so tap them with `desc`. Menu rows such as "Find in page" and "Desktop site" are text, so tap them with `text`. Refs from an earlier read go stale while a page still loads or moves.
- Sponsored shortcuts on the home screen are ads: do not open them unless asked.

## Find in page and the desktop site
- Find in page: tap "More options", then "Find in page". The counter reads like 1/52. Page text can be missing from the tree while the find bar is open, so check the match with `phone_screenshot`.
- Desktop site: the menu row shows On or Off on the screen, but the tree carries no state. Check it with `phone_screenshot`.

## Ask first
- Ask the user before accepting the Terms of Use on the welcome screen ("Continue" accepts them), making Firefox the default browser, signing in, starting the VPN offer, clearing data, or installing an app that a page offers.
