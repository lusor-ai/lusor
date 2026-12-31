# Android Settings: date, time and time zone

Tested on an Android 14 emulator (AOSP Settings for API 34).

## Reaching Date & time
- Date & time is under System.
- The page has three switches with the same resource ID and no label of their own. Their labels are the rows beside them: "Set time automatically", then "Set automatically" under the Time zone heading, then "Use locale default" under Time format. Tap the row by its label. Never tap a switch by its resource ID, because the first match is always "Set time automatically".
- An interactive snapshot leaves out disabled rows and section headings. While "Set automatically" is on, the "Time zone" row is disabled and missing from that view. Read the whole screen to see the current zone.

## Setting a time zone by hand
1. Tap the "Set automatically" row under Time zone and check that its switch is now off. The "Time zone" row becomes enabled.
2. Open the "Time zone" row. The words "Time zone" appear twice on the page, as the heading and as the row, so a text selector needs the second match. Then open the Region row. In an interactive snapshot the Region row can be named after the current region instead of "Region".
3. The Region list opens with its search box focused, and the keyboard slides up while the list relays itself out. Refs taken in the first two seconds go stale, even from a snapshot taken after a short wait. Type the country name into the focused box without a ref.
4. Take a new snapshot after typing and tap the country row by its ref. A text selector for the country also matches the query in the search box, and a tap sent right after typing can land before the results update and do nothing. A country with one zone, such as Japan, sets the zone at once and leaves the "Time zone" row disabled. A country with several zones, such as the United States, opens a list of cities to pick from. Leaving that list with Navigate up keeps the previous region and zone.
5. Go back to Date & time and read the "Time zone" value, for example "GMT+09:00 Japan Standard Time". The date and time on the page change with it.

## Undoing the change
- Tap the "Set automatically" row again, check that its switch is on, and read the zone again.
- An emulator copies the time zone of the computer it runs on. Treat the zone and region shown before your change as location data and leave them out of reports.
