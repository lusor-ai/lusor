---
name: opentable
description: Find an OpenTable restaurant on Android, verify its address and check visible availability for a party and date without starting a reservation.
keywords: [opentable, restaurant, dining, cuisine, availability, party size, reservations]
platform: android
app_package: com.opentable
author: rajesh2213
---

# Check restaurant availability

1. On "Dine out like a local", tap NEXT. This screen can return on launch. DISMISS on "Permission to Post Notifications" can still lead to an Android prompt. Leave location and notification choices to the user. Search worked with both denied. If a screen read fails during the transition, wait and read again before tapping.
2. In Search, check the area before using nearby results. For a requested cuisine, tap its visible chip and verify the cuisine in "Showing you restaurants for". The chip alone stays visible even after clearing. Use a unique list row with the restaurant name, neighborhood and cuisine. Map pins can repeat list names.
3. For a recently viewed venue, tap the search header (search_results_header_field), type its name in search and wait for the matching name and address. The search field and a Recently viewed row can both show the typed name. Match the street and city under the name and tap that address. On either path, check the name in the accessibility description of rest_profile_toolbar, then verify the street and city. Stop if ambiguous.
4. Tap View full availability. Under Party size, use the matching RadioButton in party_size_radio_group. A bare number can also match a calendar day. If a tap is ambiguous, read a fresh tree and use the radio button's current reference. Verify it is checked.
5. Under Date, match the full weekday, month, day and year in the accessibility label. Scroll down if the bottom week is clipped. Verify the day is selected and the heading above the times (selected_date) agrees. Several days can be checked at once. Recheck party size and compare two consecutive reads of the visible timeslot labels. If either read is empty or the reads disagree, report availability as unconfirmed.
6. Report only visible times for the verified venue, party and date. Do not tap a time to inspect it. Ask before starting or confirming a booking, changing or cancelling one, paying, sharing or saving.

To remove a cuisine filter when requested, go Back from availability to the profile, then Back to results. Check the applied filter before using Clear filters. Ask first if other filters would be lost. Verify the message and Clear filters disappear and the results list returns.
