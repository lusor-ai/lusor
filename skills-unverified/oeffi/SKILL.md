---
name: oeffi
description: Plan public transport trips and read live station departures in the Öffi (Offi) Android app, without an account. Use when the task involves finding a train, tram, bus or metro connection, arriving by a given time, checking stops, platforms or fares, or reading the next departures at a stop in Germany or another region Öffi covers.
keywords: [oeffi, öffi, offi, public transport, transit, directions, departures, station, train, metro, bus, tram, berlin, bvg, vbb]
platform: android
app_package: de.schildbach.oeffi
author: jvictormaynard
---

# Öffi

Open `app://de.schildbach.oeffi`. No sign-in is needed. Searching changes nothing except the saved query list, so do it freely. Add favorites, ignore stations, create shortcuts, share or add to the calendar only when the task asks for it.

Three things are on screen but missing from the UI tree: place suggestions, the trips in the result chart, and which product icons are on. Take a screenshot for those. Do not conclude from the tree that they are empty.

## Start
- Unless the task needs the current location, decline the location prompt. It can appear again when you change network. Everything below works without it.
- The first launch asks for a transportation network. Later, tap the title bar (`action_bar_titles`) to change it. The subtitle shows the current one. Changing it empties the form, and each network keeps its own saved queries.
- `Navigator` at the top left switches between `Directions` and `Nearby Stations`.

## Plan a trip
1. Fill `directions_from`, wait two seconds, then press Back once. Do the same with `directions_to`. The ids work even when the fields already hold text.
   - Never skip the wait or Back. Typing opens a suggestion list a moment later, and it covers the field and buttons below. A tap on `End` or `Go` then lands on a suggestion and silently changes the place, while the tap still reports success. If you press Back too early, the list opens after it.
2. Set the time (next section), even for a trip now, because the form can keep an earlier time.
3. Read both fields again. They must still hold exactly what you typed. If one changed, fill it again. Then tap `directions_go`.
4. On the result page, compare `directions_trip_overview_custom_title_from` and `directions_trip_overview_custom_title_to` with the request. Öffi replaces typed text with its best guess and gives no warning. Nonsense text produced trips from an airport. If a place is wrong, go back and type a fuller name with the city, or use `Connection From Here` or `Connection To Here` from the station's menu (see Departures).

## Set the time
- Tap `directions_time_dep_arr` and pick a row: depart now, depart in minutes, depart at, or arrive by.
- For a fixed time, tap `directions_time_1` for the date and `directions_time_2` for the clock. In the clock, tap `am_label` or `pm_label` if shown, then `toggle_mode`, and fill `input_hour` and `input_minute`. Confirm with `OK`.
- Check that the form shows the right direction (`Dep` or `Arr`), date and time.

## Read the results
- Each trip is an unlabeled `android.view.View` inside `trips_bar_view`, in the same left to right order as the columns in the screenshot. The top time is the departure and the bottom time is the arrival. Gray times and blocks are walking.
- The first columns can be trips that already left. The line across the chart marks the current time.
- An arrive by search also shows trips that arrive too late. Pick the last one whose arrival is not after the limit.
- Tap the chosen column by its fresh `ref`. The `Connection Details` page is fully readable: lines, times, platforms (`stop_position`), stops and fares. Confirm the times there before answering, because a neighboring column is easy to open by mistake. Back goes to the chart, and Back again to the form.
- `directions_trip_details_public_entry_expand` shows the intermediate stops of that leg. Times in italics are real time, which only the screenshot shows.

## Departures
1. In `Nearby Stations`, tap `Search station`, fill `search_src_text` and press Enter. Wait about five seconds for the departures to load.
2. Match both `station_entry_name` (city) and `station_entry_name2` (stop). The best match is often not first: `Kottbusser Tor` listed five stops outside Berlin above the right one.
3. Tapping a row only selects it. Then tap its `station_entry_context_button` and `Show All Departures` for lines, destinations, platforms and exact times. Rows marked `ago` have left.
4. Do not trust `No departures` on its own. With the Verkehrsverbund Berlin-Brandenburg network, a busy metro station showed it while trains were running. Change to another network that covers the city, such as Berliner Verkehrsbetriebe, and search again. Tell the user which network the answer came from.

## Via and products
`Expand` adds a `directions_via` field and a row of product icons. Wait and press Back after filling it too. The result header does not mention the via place, so expand the stops in `Connection Details` and check that it is there. The tree does not say which icons are on: gray is off, colored is on. Take a screenshot before and after changing one.
