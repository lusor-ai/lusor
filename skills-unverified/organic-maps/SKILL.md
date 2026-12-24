---
name: organic-maps
description: Find places, addresses, opening hours and offline routes in the Organic Maps Android app without an account. Use when the task involves looking up a shop, address or opening times on an offline map, measuring a driving, walking or cycling route, downloading a map region, or saving a place in Organic Maps.
keywords: [organic maps, offline maps, openstreetmap, place search, opening hours, address, route, navigation, bookmark]
platform: android
app_package: app.organicmaps.web
author: mikebillnova-create
---

# Organic Maps

Open it by package: `app://app.organicmaps.web` (APK from GitHub). Other stores ship other package names, so check with `adb shell pm list packages | grep organicmaps`. No sign-in is needed.

Searching, reading and planning a route change nothing. Save, delete, download, start navigation or edit a place only when the task asks for it. `EDIT PLACE` and `ADD PLACE TO OPENSTREETMAP` change a public map for everyone: never tap them unasked.

## First run
1. Tap `btn_download_resources` (62 MB) once. The same button then reads `PAUSE`, so a second tap stops the download. If a read fails with `adb: The operation was aborted`, wait and read again.
2. Without location, answer the permission dialog, then close the second dialog, `Please enable Location Services`, with `CLOSE`. Both come back the first time you plan a route.

## Check the region before you trust a search
The app only knows shops and addresses in regions you downloaded, and it does not say so. With Paris on screen and no Paris map, `pharmacy` returned pharmacies in Liechtenstein.
1. Open the spot with `openUrl`: `geo:<lat>,<lon>?z=14`, or search the city and open it.
2. If `tv__downloader_details` shows a size such as `67 MB`, the region is missing. Ask before downloading, then tap `downloader_status` once.
3. The tree looks the same while it downloads, but the icon has become a cancel button. Do not tap it again. It is done when `downloader_status` is gone.
4. Read `region` on every result and drop those in the wrong city or country.

## Search
- `openUrl` with `geo:<lat>,<lon>?q=pharmacy` searches near that point in one step. By hand: `btn_search`, fill `query`, wait three seconds.
- Rows with ids `title`, `description`, `open` and `region` are results. Rows above them without an id are suggestions, and tapping one only changes the query. Names repeat, so tap a result by its full address in `region`. If that repeats too, tap the row's fresh `ref`.
- `Oops, no results found.` can also mean the region is missing.

## Read a place
- `tv__title`, `tv__address`, `tv__place_latlon` and `tv__place_website` hold the basics. Swipe the sheet up for more.
- `Closed now` and `Opens at` are a preview. Tap it for the full week in `tv__opening_hours_weekdays` and `tv__opening_hours_time`.

## Route
1. Open the destination and tap the text `ROUTE TO`. Then open the start through `routing_btn_search` and tap `ROUTE FROM`. Tapping the `Route from` row in the planner did nothing.
2. The icons above `ROUTE FROM`, `SAVE` and `ROUTE TO` are all described as `Back`. To go back, use the `back` action, not `desc: "Back"`.
3. The mode buttons have no text. Use `vehicle`, `pedestrian`, `transit`, `bicycle`; `ruler` only measures a straight line. Read the result from `time_vehicle` for a car and from `time` for walking.
4. `START` begins navigation. Leave it alone if the task only asks for time or distance.

## Save
`SAVE` turns into `DELETE` right after the tap, and `DELETE` removes the place without asking. Never repeat the tap. Success is a `tv__category` row such as `My Places`. After a mistaken delete, the same button reads `RESTORE`.
