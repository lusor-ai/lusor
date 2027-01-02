# Read and change iPhone Settings reliably

Use this on iPhone when a task opens the Settings app, reads a value from it, or toggles one switch. Observed on an iPhone 17 Pro Simulator running iOS 26.5 in English UK, signed out of iCloud, and verified on iPhone 16 running iOS 27.3. Other devices, versions and locales may differ, and a Simulator is missing whole sections of the list (see below).

## Text selectors match the whole label, never part of it
A text selector matches an element's complete label, ignoring case. A prefix, a suffix or any interior fragment finds nothing. On the Accessibility Motion page, "Reduce Motion" matches, "reduce motion" matches, and "Reduce" and "Motion" both report that the selector was not found. Never shorten a label to avoid a longer one; shortening turns a hit into a miss.

## Every row on a sub-page is ambiguous by name
The main list and its sub-pages are built differently. On the main list the row's cell carries no name and only the button is named, so a text selector for "General" or "Accessibility" opens the row. On every sub-page the cell and the button both carry the same name, so the same selector matches two elements and fails as ambiguous. Below the main list, take a snapshot and tap the element reference instead of naming the row.

## Many rows are named with an internal key
Plenty of cells report a build identifier rather than the words on screen: "REDUCE_MOTION", "TRACKER_PROTECTION", "WARN_ABOUT_FRAUDULENT_WEBSITES", "PrivateBrowsingRequiresAuthentication", "ACCESSIBILITY_PLACARD", "SHOW_TAB_BAR". Casing is not consistent between them. The human label is on the row's button and, for a switch row, on the switch, so a cell named like this is not a missing row and not a reason to scroll further.

## Switch rows carry four elements
One switch row produces a cell named with the internal key, a switch carrying the human label and a value of 0 or 1, a button repeating that label, and a second switch with the same value and no label at all. The labelled switch's value is the state, and it is the only element that answers "is this on". A text selector for the row's name matches the labelled switch and the button together and fails as ambiguous, so read and tap the switch by its reference. Confirm the new value from a fresh snapshot after toggling, because both switch elements update.

## A row that has a value puts it in its own name
Where a row shows its current setting, the name is the label, a comma, then the value: "Hover Text, Off", "Close Tabs, Manually", "Hide IP Address, Off". There is no separate element holding the value. The General > About page is built entirely this way, with "iOS Version, 26.5", "Model Name, iPhone 17 Pro", "Serial Number", "Capacity, 2 TB" and "Available, 1.29 TB". To report a value, take a snapshot and read it out of the row's name. A selector for "iOS Version" alone is not found, and one for the full "iOS Version, 26.5" is ambiguous, so neither reaches the row.

## The search field is pinned to the bottom on iOS 26
On iOS 26 the main list's search field is a floating bar at the bottom of the screen with a Dictate button beside it, not a field at the top of the list. It is in the tree at every scroll position, including the very top, so there is nothing to scroll into view. It also sits over the end of the list, so the last row can be behind it. On older builds the field is at the top instead, so read the screen rather than assuming either layout.

## Reaching that search field, and why naming it fails
Two elements on the main list are named "Search": the floating field and a real settings row that opens Search and Look Up. On iOS 26.5 both are in the tree at every scroll position, the row at the middle of the list when scrolled to the top and just under the navigation bar when scrolled to the bottom, so this is not only a scrolled-down condition.

The trap is that naming it does not fail. A selector for "Search" reports success and opens the Search settings page, landing an agent on Show Recent Searches and Show Related Content while it believes it is typing a query. Reach the field by the ref of the element whose role is `search`, never by its name. Tapping that ref focuses it, and the field then carries the query as its own value.

While the search overlay is open the whole main list stays in the tree behind it and every row is still addressable, so check that you are reading the overlay and not the list underneath. An empty result reads as a single text node, and the term inside it is wrapped in curly quotation marks rather than straight ones, so build any comparison from the value of the search field instead.

On a Simulator, do not use this field at all. Search returned "No Results" for "General", which is the second row of the main list, and for "Accessibility", "Motion" and "Reduce Motion", all of which exist and were opened by hand in the same session. The index is empty there, so a search result can never show that a setting is missing. Navigate the list instead and scroll before concluding anything.

## Getting back, and what the occlusion hint means here
The Settings app reopens on the page and scroll position it was last left on, so opening the app is not the same as being on the main list. Walk back with the first element on the page, which is a button named after the parent page ("Settings", "General", "Accessibility") rather than "Back". Once a list has scrolled under the navigation bar that button is reported as occluded by whichever cell is behind it. The hint is not accurate for this button: tapping it by reference works normally.

## Only the rows on screen are in the tree
A row further down the list is absent from the tree, and a selector for it reports that it was not found, which reads exactly like a row that does not exist on this build. Scroll the list and take a fresh snapshot before concluding that a setting is missing.

## What a Simulator cannot tell you
A Simulator has no radio, no battery and no signed-in account, and its Settings app omits the matching sections. On the tested build the main list had no Wi-Fi, Bluetooth, Cellular, Battery, Notifications, Sounds & Haptics, Focus or Display row, General had no Software Update, iPhone Storage or Transfer or Reset iPhone row, and the Passcode row opened a page that is blank both on screen and in the tree. Everything above is about how the Settings app is read and navigated and holds wherever a page exists, but the list of rows and the passcode prompt behaviour have to be checked on a real iPhone.

## iOS 27.3 differences
Verified read-only on iPhone 16 running iOS 27.3.0 (signed out of iCloud). The main traps above still hold: the floating bottom "Search" bar with "Dictate" beside it is present at every scroll position and overlaps the lowest visible row, only on-screen rows appear in the tree, back buttons are named after the parent page ("Settings", "General", "Accessibility"), value rows carry `"Label, Value"` names (such as "iOS Version, 27.3", "Model Name, iPhone 16", "Capacity, 64 GB", "Available, 42.99 GB", "VoiceOver, Off" and "Hover Text, Off"), and rows expose mixed-case internal identifiers (such as `SW_VERSION_SPECIFIER`, `ProductModelName`, `REDUCE_MOTION` and `com.apple.settings.*`). Key differences on iOS 27.3:

- Duplicate "Search" label when scrolled: scrolling down the main list exposes a "Search" settings row (`com.apple.settings.search`) alongside the floating bottom "Search" bar, so two elements named "Search" appear in the tree at once. Open either by ref.
- Flattened vs multi-element rows: depending on the iOS build and accessibility driver, sub-page rows and switch rows may flatten to a single element (for example, `Reduce Motion` as one button with label "Reduce Motion", identifier `REDUCE_MOTION` and value `0` or `1`) instead of separate cell, button and switch nodes. Reading a fresh snapshot and tapping by ref works reliably in both cases.
- Real-device rows present: Wi-Fi, Bluetooth, Cellular, Battery, Notifications, Focus, Screen Time, Passcode, General > Software Update and General > iPhone Storage appear on iOS 27.3. On devices without haptic hardware, "Sounds & Haptics" can appear as "Sounds".
