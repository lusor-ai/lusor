# Android Stays and Flights stress guide

Use this guide for guest onboarding, Stays date and child occupancy inputs, nested Sort and Filter traps, room rate inspection, Map recovery, and Flights search and fare inspection on Expedia for Android. Checked on an Android 17 (API 37) emulator (`sdk_gphone64_x86_64`, 1080x2424) against Expedia 2026.50.0 with `phone-cli` 0.7.7 over `adb`, signed out.

Selector notes: this file avoids double hyphens, so CLI flags are written in words. Where it says text selector, desc selector, res selector, or index option, pass the quoted value to the matching option of `phone tap`. Prefer `phone read` (full snapshot) over interactive-only snapshots on Expedia Compose screens, because Compose places unlabeled buttons or checkboxes over visible labels and marks text nodes as occluded.

## Navigation flow overview

```text
Cold Launch ("Members always get our best prices")
  -> tap desc "Dismiss" -> Notification dialog ("Don’t allow" or ref)
  -> Home (Stays | Flights | Cars | Packages | Things to do)
       |
       +-> Stays Form (Where to? -> Calendar -> Travelers -> Search index 0)
       |     -> Stays Results (Any / Hotels / Homes + Filter bar)
       |          +-> Sort & Filter (Sort by -> Nightly price -> Rating -> Cancellation -> Done)
       |          +-> Map (desc "Show map" -> pins with name + total price -> desc "Show list")
       |          +-> Property Detail (tap "Get more information about <name>")
       |                -> "Select a room" (scrolls in-place, not a new screen)
       |                -> STOP before "Reserve" (res "propertyRoomReserveButton")
       |
       +-> Flights Form (res "CondensedProductSelectorTab_FLIGHTS")
             -> Origin (tap res "SearchLocationClearInputButton" first) -> Destination
             -> Search (res "SearchButton")
             -> Departing Flights (Sort by / Stops / Airlines)
             -> Fare Sheet ("Select fare to <city>") -> STOP before "Select"
```

## Cold launch and Home

- Signed-out cold launch opens on "Members always get our best prices". Close it with the desc selector `"Dismiss"` (not a text selector, because the text node is marked occluded by an unlabeled Compose button).
- On the Android notification permission prompt, `"Don’t allow"` uses a curly apostrophe (U+2019). Tap its snapshot ref or match the exact Unicode string instead of an ASCII apostrophe.
- A second bottom sheet titled `"Discover what's near"` (location access prompt) can appear immediately after notifications. Dismiss it with text selector `"Not now"` or desc selector `"Close sheet"`.
- Home shows five category tabs at the top with stable resource IDs: `CondensedProductSelectorTab_LODGING` (Stays), `CondensedProductSelectorTab_FLIGHTS` (Flights), `CondensedProductSelectorTab_CARS` (Cars), `CondensedProductSelectorTab_PACKAGES` (Packages), and `CondensedProductSelectorTab_ACTIVITIES` (Things to do).
- On the Stays form, the submit button `"Search"` shares its label with the bottom `"Search"` navigation tab. Always use the text selector `"Search"` with index option `0` (or the unlabeled button ref directly below the form `"Search"` text) so you do not switch tabs by mistake.

## Stays: destination, calendar, and child occupancy

1. Open the destination picker with the desc selector `"Where to?"` (note the question mark; a text selector on `"Where to"` fails).
2. Type the city name into the focused `SearchLocationInput` field, wait 2 s, and take a full read. Interactive-only snapshots hide suggestion details, and a bare text selector on the city name fails with `ambiguous_match` because the input box and multiple rows contain the city string.
3. Read each `EGDSActionListItem` carefully: the exact city row may sit below a neighborhood or airport row (for example "Downtown Austin" and "Austin (AUS)" appear above "Austin Texas, United States"). Tap the target row's button ref directly. Note that selecting a city returns to Home rather than auto-opening the Calendar.
4. Open Dates via its desc selector (for example `"Dates, Sun, Jan 3-Mon, Jan 4"`). In the Calendar sheet, every day exposes a predictable resource ID in `Day-M-D-YYYY` format (for example `Day-2-15-2027` and `Day-2-18-2027`). Scroll down until the target month is visible, tap check-in and check-out by res selector, and confirm with res selector `"DateSelector_FullCentralSheet_Button"`.
5. Open Travelers via its desc selector (for example `"Travelers, 2 travelers, 1 room"`). Both Adults and Children reuse `stepInputIncreaseButton` and `stepInputDecreaseButton`, so target buttons by desc selector: `"Increase the number of adults"`, `"Decrease the number of adults"`, `"Increase the number of children"`, and `"Decrease the number of children"`.
6. Adding any child inserts a required `"Child N age"` dropdown. Do not tap `TravelerSelectorRoomDoneButton` before setting every child's age: validation blocks submission with `"Please correct the error to continue"` and renames the dropdown container resource ID from `EGDSTextInputContainer` to `EGDSTextInput`. Tap the field by text selector `"Child 1 age"`, pick the age option button ref, then confirm with res selector `"TravelerSelectorRoomDoneButton"`.
7. Read the Home summary rows back before tapping `"Search"` with index option `0`.

## Stays results, Sort and Filter traps

- Verify the results header (destination, dates, traveler count) and property count line before reading cards.
- Watch for multiple sponsored `"Ad"` cards at the top of the list (up to three consecutive cards can carry the `"Ad"` label before the first organic listing). Skip `"Ad"` cards unless the task asks for any top result.
- When `Any` is selected and sorted by `Price: low to high`, Expedia can rank remote Vrbo vacation rentals or tent sites above hotels. Switch to the `Hotels` or `Homes` segmented tab if the task asks specifically for hotels or homes.
- Card photos expose `"Opens photo gallery for <name>"`, while the card body exposes `"Get more information about <name>"`. Tap `"Get more information about <name>"` to open the property page, not the photo button.
- Open Sort and Filter with the desc selector matching the icon button label, which includes a trailing period (for example `"All filters, 0 filters applied."`). A text selector on `"All filters"` fails.
- Inside Sort and Filter, interactive-only snapshots drop the `Min` and `Max` nightly price text fields and the `Clear` button label, leaving only the slider handles. Always use `phone read`.
- **Sort by:** tap res selector `"EGDSTextInputContainer"`, then tap the sort option (for example `"Price: low to high"`).
- **Nightly price commit trap:** typing a number into `Max` (or `Min`) and pressing Back or tapping non-focusable labels leaves the filter uncommitted (`content-desc` keeps `"$1,000 and above"` and the property count stays unchanged). To commit the price cleanly:
  1. Tap `Max` by desc selector (`"$1,000 and above, text field selected, Max, edit text"`).
  2. Type the integer value with clear enabled.
  3. Move focus to the other input by tapping `Min` (`"$0, text field selected, Min, edit text"`).
  4. Dismiss the soft keyboard with `phone press enter`. Never press hardware Back inside Sort and Filter, because Back closes the entire sheet and silently discards all unapplied sort and filter changes.
  5. Verify that a chip appears under `"Your selections"` (for example `"Less than $150"`), the `Max` desc updates to `"$150"`, and the footer property count recalculates.
- **Scrolling safely past the slider:** swipe starting below the slider track (for example `y=1800` to `y=600` on 1080x2424) so the gesture does not accidentally drag the `Range end` slider handle.
- Checkbox rows (`EGDSCheckbox`) and radio rows (`Guest rating: Good 7+`, `Property cancellation options: Fully refundable property`) can be targeted by desc selector or fresh ref. Confirm with res selector `"SnF footer apply action"`, then verify the updated `"All filters, N filters applied."` chip on results.

## Property details, rooms, and safety gates

- On a property page, tapping `"Select a room"` scrolls down in-place to the rooms section on the same screen instead of opening a new screen. Pressing Back once returns directly to results; pressing Back twice overshoots all the way to Home and drops active filters on the next search.
- Compare the top `"All rooms include"` summary banner against the individual room card: their refund deadlines can differ (for example the banner may say `"Fully refundable before Sat, Feb 13"` while the room card says `"Fully refundable Before Mon, Feb 15"`). Always report the exact deadline, nightly rate, total with taxes and fees, and occupancy (`Sleeps N`) from the specific room card.
- Note that the floating `"Ask"` button at bottom-right can visually overlap the nightly price text on screenshots; read prices from the accessibility tree (`phone read`).
- Never tap `"Reserve"` (`propertyRoomReserveButton`), `"Sign in to save..."`, `"Turn on price alerts."`, or any payment button unless explicitly instructed by the user.

## Map view and list recovery

- Tap desc selector `"Show map"` to open Map view. Unlike some travel apps, Expedia Android map pins expose each property name and total stay price in their content description (for example `"Motel 6 Austin, TX - Central Downtown UT $175., button."`), alongside neighborhood buttons.
- Tap desc selector `"Show list"` to return to List view (do not press Back from Map, which exits to Home).
- After returning from Map to List, Expedia can leave a duplicate ghost filter bar in the accessibility tree (`"All filters, N filters applied."` appears twice). Use a fresh snapshot ref or pass index option `1` if a desc selector reports `ambiguous_match`.

## Flights search and fare gate

1. On Home, select Flights with res selector `"CondensedProductSelectorTab_FLIGHTS"`.
2. Expedia auto-prefills the origin (`Leaving from`) button using device or network geolocation. Always tap that origin button, tap res selector `"SearchLocationClearInputButton"` first, and only then type the airport code or city. Typing without clearing appends to the prefilled airport string and returns zero suggestions.
3. Tap the matching airport suggestion (for example `"New York (JFK - John F. Kennedy Intl.)"`), then tap desc selector `"Going to"`, type the destination airport code, and tap its matching suggestion.
4. Set dates and travelers if different from the displayed defaults, then submit with res selector `"SearchButton"`. Note that `"Select flight type"` and `"Select cabin class"` buttons do not expose their current values in their content descriptions; open them or check a screenshot if the task requires a specific trip type or cabin.
5. Wait 6 to 8 s for Departing flights to load. Unlike Stays, Flights results include dedicated `"Sort by Recommended"`, `"Stops"`, and `"Airlines"` buttons next to `"Sort and filter"`.
6. To filter to nonstop flights, tap `"Stops"`, check the `"Nonstop (N)"` row checkbox ref, tap `"Done"`, and verify `"1 filters applied."` and `"Stops"` checked.
7. Tapping a flight card opens `"Select fare to <city>"`, which reveals the actual fare tier (`Main Basic` vs `Main Classic`), exact decimal roundtrip total (for example `$342.19` for a `$343` headline card), seat selection rules, checked bag fees, change fees, and an optional `"Price Drop Protection"` add-on toggle.
8. Leave `"Price Drop Protection"` off and stop before tapping `"Select"` unless the user explicitly asked to book.
