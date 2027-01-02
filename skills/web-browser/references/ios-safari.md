# Safari on iPhone: Private Browsing, tabs, Find on page, bookmarks and Reading List

Use this on iPhone when the task mentions Private Browsing, closing tabs, finding text on a page, or saving and finding a bookmark, a Reading List item or a history entry in Safari. Tested signed out of iCloud on Safari in iOS 26.5 (iPhone 17 Pro Simulator, English UK) and verified on iOS 27.3 (iPhone 16).

## Naming a control
A text selector matches an element's whole label, ignoring case. A prefix, a suffix or any interior fragment finds nothing, so shortening a name to avoid a longer one turns a hit into a miss: on this layout "Bookmarks" does not match "Add Bookmark", and "Bookmark" matches an icon named "bookmark" instead. Every ambiguous result below is several elements carrying one exact name at the same time, never one name matching inside another. Where that happens, take a snapshot and tap the ref.

## The bottom bar and the More menu (iOS 26.5)
On the iOS 26.5 layout below, Safari's bottom bar holds only Back, "Page Menu", the "Address" field, "refresh" and "More". There is no separate tab switcher button on the bar, so share, bookmarks, new tabs and the tab switcher live behind "More". If the bottom bar shows "Tabs" instead of "More" (iOS 27.3), read [iOS 27.3 differences](#ios-273-differences) first before tapping:

- "Share" opens the share sheet.
- "Add to Bookmarks" saves the page straight away.
- "Add Bookmark to..." opens a folder picker. Its label ends with a single ellipsis character, not three dots.
- "New Tab" and "New Private Tab".
- "Bookmarks" opens the bookmarks sheet.
- "All Tabs" opens the tab switcher.

Settings > Apps > Safari > Tabs offers Bottom, Top and Compact layouts. Those three options are bare text nodes with no selected state in the tree, so you cannot read the current layout from a snapshot. Read the bar itself and find each control by its label instead of assuming a layout.

## Private Browsing
1. On iOS 26.5, tap "More", then "New Private Tab". On iOS 27.3 without a "More" button, open "Tabs" on the bottom bar and tap "Private, Tab Group" directly; see [iOS 27.3 differences](#ios-273-differences).
2. The first private tab after Safari starts can open a "Locked Private Browsing" screen. If it is there, tap "Not Now" before anything else. It does not come back later in the same session, so take a snapshot and check rather than waiting for it.
3. While that screen is up its "Not Now" button covers the whole bottom bar, the "Address" field included, so a tap meant for the address bar goes to the wrong element. Read the bar only once the screen is gone.
4. Type the address and submit it.

- Never tap "Turn On Locked Private Browsing". It puts Private Browsing behind Face ID or the passcode, and you must never type the person's passcode, so it would lock you out of every later private tab. It also changes a setting the task did not ask for.
- The "Private Browsing" heading only shows on the empty start page. Once a page loads it is gone. To confirm you are private, open "More" then "All Tabs" and read the tab group button: it reads "Private, Tab Group" and carries selected.
- The tab switcher can show a "Quickly Access All Tabs" notice the first time. It has its own "Close" button alongside each open tab's "Close" button, so a text selector for "Close" is ambiguous. Take a snapshot and tap the ref of the notice's own "Close" button, not a tab's "Close" button.

## Closing tabs
Closing a tab can lose a form or a page the person still needs. Close only what the task names.

- Open "More" then "All Tabs". Each open tab is a button titled with the page title, and each has its own separate button named "Close".
- Two tabs on the same site carry the same title, so a text selector matches both and fails as ambiguous. The close buttons are all named "Close", so with N tabs open that name matches N times. Take a snapshot and tap the ref of the exact close button.
- The count reads back from the tab group button. It goes from "2 Tabs, Tab Group" to "1 Tab, Tab Group" after one closes. The label is singular at one tab, so match on "Tab Group" and read the number, rather than matching the word "Tabs".
- Tap "Done" to go back to the page.

## Find on page
On iOS 26.5, Safari does not expose a control named "Find on Page" (a selector for that name finds nothing); on iOS 27.3, "Page Menu" exposes "Find on Page" directly and closes the find bar with "Close".

1. Tap "Page Menu".
2. On a page that offers other languages this can open a "Which Language?" prompt instead of the menu. Dismiss it by tapping the view named "dismiss pop-up" and tap "Page Menu" again.
3. Tap "search document" on iOS 26.5, or "Find on Page" on iOS 27.3.
4. The field is a search field named "Find" and it already holds focus. Type the word into it.
5. Read the match count from the text node between "Search options" and "Previous Result". It reads like "1 of 2". The second number is the total.
6. Typing into the field adds a clear button and the counter, which shifts every later ref. Take a fresh snapshot before tapping "Next Result" or "Previous Result".
7. Tap "Done" on iOS 26.5, or "Close" on iOS 27.3, to close the find bar. The "Address" field comes back in its place.

## Bookmarks
- To save: "More" then "Add to Bookmarks". It saves at once, with no dialog to confirm.
- The confirmation is a short lived overlay split across two text nodes, "Added to" and "Bookmarks". Matching the whole phrase as one string fails. It also disappears on its own, so read the snapshot straight away or verify in the list instead.
- To verify or to find one: "More" then "Bookmarks", and read the saved page as a cell carrying the page title. Bookmarks carry the title only, never the address.
- A selector for "Bookmarks" does not reach the bookmarks row reliably, but not because it matches part of a longer label. The icon beside that row is itself named "bookmark" on some snapshots and "Bookmarks" on others, so the same selector lands on an icon rather than the row, and is unique on one run and ambiguous on the next. In the bookmarks sheet three separate elements are named exactly "Bookmarks": the heading, the selected tab button and a folder row. Open the bookmarks sheet by ref.

## Reading List and History
The bookmarks sheet has three buttons across the top: "Bookmarks", "Reading List" and "History". The sheet's heading reads "Bookmarks" whichever of the three is open, so the heading tells you nothing. Read which button carries selected.

- The sheet reopens on whichever of the three was last used, not on Bookmarks. Check before you read a list.
- There is no "Add to Reading List" in the More menu. It is in the share sheet: "More", then "Share", then "Add to Reading List". The empty Reading List says the same thing.
- Signed out of iCloud on the Simulator, that share sheet row closed the sheet and reported success while the Reading List stayed on "No Reading List Items", through three attempts. Treat a Reading List save as unconfirmed until you have opened the Reading List and seen the page in it, and say so if it is not there.
- History entries carry the title and the full address in one label, like "Example Domain, https://example.com/?from=lusor". Bookmarks carry the title alone. So to find a page by its address, read History, not Bookmarks.

## Reading the address
The "Address" field's value begins with an invisible left to right mark before the first character, so its value is not the plain address. Read the value from a snapshot and compare it yourself, ignoring that first character. A selector cannot stand in for that comparison: matching is on whole labels, so "example.com" and "example" both report not found on a page whose address is example.com.

## iOS 27.3 differences
Verified on iPhone 16 running iOS 27.3.0 (signed out of iCloud). Most traps above still apply (leading left to right mark on "Address", single ellipsis on "Add Bookmark to...", immediate "Add to Bookmarks" with the split "Added to" / "Bookmarks" toast, signed-out Reading List staying empty after "Add to Reading List", title-only bookmark rows vs title+URL history rows, "Quickly Access All Tabs" first-run notice, singular "1 Tab, Tab Group" vs plural "2 Tabs, Tab Group", and find-bar ref shifts when typing). Key control differences on iOS 27.3:

- Bottom bar: holds Back, "Page Menu", "Address", "refresh" and "Tabs" with no separate "More" button. "Share", "Add to Bookmarks", "Add Bookmark to..." and "Find on Page" live inside "Page Menu".
- Find on page: tap "Page Menu", then "Find on Page" (not "search document"). Close the find bar with "Close" (not "Done").
- Bookmarks, Reading List and History: on the Start Page / New Tab screen, a 4-tab bar switches between "Start Page", "Bookmarks", "Reading List" and "History" (first render may show icon labels such as "bookmark", "reading list" and "clock" before text labels appear), and each tab updates its own heading.
- Tab Overview and Private Browsing: open "Tabs" on the bottom bar and tap "Private, Tab Group" directly (no "Locked Private Browsing" prompt appears when no passcode or Face ID is configured). Open tab cards in Tab Overview may not expose separate top-level "Close" button nodes in the tree.
