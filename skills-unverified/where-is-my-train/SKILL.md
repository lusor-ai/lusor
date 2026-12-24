---
name: where-is-my-train
description: Find Indian trains and read their timetable or running status in the Where is My Train Android app. Use when the task involves trains between two Indian stations, departure and arrival times, running days, platforms, delays or whether a train has started.
keywords: [where is my train, indian railways, train, station, timetable, running status, delay, platform]
platform: android
app_package: com.whereismytrain.android
author: anujshrivastav594
---

# Where is My Train (Android)

Searching trains and reading status needs no login. Stay on the **Express** tab for long distance trains. **Metro** is a separate search.

## Find trains between two stations

1. Fill **From Station** with the station code when you know it, such as `NDLS`, or with the name.
2. Take a screenshot. The suggestion list is drawn over the page but is missing from the UI tree, so a tree read looks as if nothing matched.
3. Tap the suggestion whose code and name both match the request, by its position in the screenshot. Typing alone does not select a station, even with an exact code.
4. Read the tree. A selected station shows its code as a separate label beside the full name. If the field holds only the text you typed, nothing is selected.
5. Do the same for **To Station**, then tap **Find trains**.

If the app says "Please select a proper Source Station.", return to step 1 for that field.

One city can have several stations. "Delhi" offers New Delhi (NDLS), Delhi Junction (DLI), Delhi Sarai Rohilla (DEE) and more. If the user did not say which one, ask. A code can also bring up similar codes below it, so match the whole code.

## Read the results

- Results are grouped by station pair, and the groups can include nearby stations the user did not ask for. New Delhi to Mumbai Central also lists trains to CSMT and trains from Hazrat Nizamuddin.
- The group headings are missing from the UI tree. Take a screenshot to see which heading each train is under before you report or open it. Scroll and take another one for later groups.
- Tap **All Dates** to pick Today, Tomorrow or a calendar date. The date is the day the train leaves the searched station.
- Running days are in the description of the day letters, such as "Runs Tuesday Saturday". "Runs Daily" is plain text.

## Read one train

1. Tap the train number in the results.
2. If a dialog asks to turn on Location Accuracy, tap **No, thanks**. The timetable and status still load.
3. Check the date button at the top left. The train page does not keep the date chosen in the results. It can open on **Yesterday**, showing a run that has already finished.
4. Tap that button and choose the date the train starts from its first station. For a passenger boarding later on the route, this can be the day before they board.
5. Read each station's scheduled times, then the actual or predicted times under them. Use the text on screen. Where the screen shows only dashes, the element description can still hold a wrong time.
6. For status, read the line at the bottom, such as "Not started from New Delhi", together with its "Updated" time. Report both.

The page can open in the middle of the route. Scroll up to reach the first station.

## Avoid

- Do not tap the pencil beside a platform number. It is an edit control. Platforms can change, so tell the user to confirm at the station.
- Do not open **PNR** or **Tickets**, or tap **Check seat availability**, unless the user asks. Ask before any booking or payment.
- Do not report **Search history** entries. They show the phone owner's past trips.
- Do not turn on location or set an **Alarm** without asking.

## Before you finish

Confirm the train number, both station codes, the date on the train page and the status update time.
