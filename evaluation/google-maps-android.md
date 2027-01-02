# Google Maps Android - App Evaluation

## 1. Evaluation overview

- **Target app:** Google Maps
- **Package:** `com.google.android.apps.maps`
- **Tier:** Tier 2 - Existing verified app
- **Evaluation type:** Real-device Android evaluation
- **Device:** Realme Narzo 60 5G (RMX3750)
- **Operating system:** Android 15 (API 35)
- **Google Maps version:** 26.50.01.1037654286
- **Evaluation date:** 2 January 2027
- **Automation tool:** Lusor AI CLI
- **Evaluation scope:** Search, place details, reviews, nearby search filters and route-step preview.

The evaluation was performed on a physical Android device. Device location services remained disabled during the directions test, so the origin was entered manually.

## 2. Test environment and commands

### Environment

- Windows 11 laptop
- Node.js 22.20.0
- npm 10.9.3
- Git 2.53.0
- Android Debug Bridge 1.0.41
- Physical Android device connected through ADB.

### Capture current device state

```cmd
npx lusor-ai interact --direct "[{\"type\":\"state\"}]"
```

### Tap a visible control

```cmd
npx lusor-ai interact --direct "[{\"type\":\"tap\",\"x\":978,\"y\":1995}]"
```

Coordinates are specific to the tested device and screen layout. A fresh state or screenshot must be captured before reusing coordinates.

## 3. Test cases and observations

### Task 1 - Search for Cubbon Park

**Objective:** Search for a public place and inspect its place information.

**Actions performed:**
1. Opened Google Maps.
2. Searched for `Cubbon Park Bengaluru`.
3. Opened the matching place card.
4. Inspected the available place information.

**Observed results:**
- Matching place: Sri Chamarajendra Park.
- Rating: 4.4.
- Reviews: 143,710.
- Category: Park.
- Displayed closing time: 6 PM.
- Wheelchair accessibility information was available.

**Result: PASS**

The search returned the expected place and relevant information.

### Task 2 - Inspect Lalbagh Botanical Garden reviews

**Objective:** Open a place's reviews and inspect its rating distribution.

**Actions performed:**
1. Searched for `Lalbagh Botanical Garden`.
2. Opened the place details.
3. Selected the Reviews tab.
4. Inspected the overall rating and rating distribution.

**Observed results:**
- Rating: 4.4.
- Reviews: 180,634.
- 5-star reviews: 60%.
- 4-star reviews: 27%.
- 3-star reviews: 8%.
- 2-star reviews: 2%.
- 1-star reviews: 3%.

A Gemini-generated review summary was also exposed in the accessibility tree.

**Result: PASS**

The review section and rating distribution were accessible.

### Task 3 - Search for cafes near Lalbagh

**Objective:** Search for nearby cafes and apply search filters.

**Actions performed:**
1. Searched for `cafes near Lalbagh Botanical Garden Bengaluru`.
2. Opened the search filters.
3. Inspected the available filter options.
4. Applied filters including:
   - Open now
   - Price
   - Top-rated
   - 1,000+ reviews

**Observed results:**
- Sponsored results included Life Is Better with Latte and Shokudo.
- Available actions included Directions, Call, Website and Menu.
- Organic result names and details were not consistently exposed in the captured accessibility tree.

**Result: PARTIAL**

The search and filter interface were accessible, but the captured accessibility information was insufficient to verify all organic results. This does not establish that organic results were absent from the visual interface.

### Task 4 - Walking directions and route-step preview

**Objective:** Calculate walking directions and inspect individual route instructions without starting navigation.

**Actions performed:**
1. Searched for ISKCON Temple Bengaluru.
2. Opened the matching ISKCON Bangalore place.
3. Selected Directions.
4. Manually entered Lalbagh Botanical Garden as the starting point because device location services were disabled.
5. Selected walking mode.
6. Opened the Steps route preview.
7. Inspected route instructions and advanced through the preview.

**Observed destination details:**
- ISKCON Bangalore.
- Rating: 4.7.
- Reviews: 145,446.
- Displayed closing time: 8:30 PM.

**Observed route details:**
- Origin: Lalbagh Botanical Garden.
- Destination: ISKCON Bangalore.
- Travel mode: Walking.
- Estimated duration: 2 hours 4 minutes.
- Distance: 8.7 km.
- Ascent: 68 m.
- Descent: 51 m.
- Total route steps: 34.

**Verified route-step transitions:**

First verified transition:
- Previous step: Step 1 - `Walk towards Lal Bagh Main Rd`.
- Next step: Step 2 - `Continue onto Lalbagh Fort Rd`.
- Distance shown for the next instruction: 30 m.
- Observed interaction duration: approximately 206 ms.

Second verified transition:
- Previous step: Step 3 - `Turn right onto 7th Cross Rd/Kuber Singh Ln`.
- Distance: 180 m.
- Next step: Step 4 - `Turn left onto H Siddaiah Rd/Siddaiah Rd`.
- Distance: 190 m.
- Observed interaction duration: 366 ms.

The subsequent state capture confirmed step 4 of 34.

**Result: PASS**

Route calculation and route-step preview were successfully inspected without starting navigation.

## 4. Lusor CLI observations and limitations

The route preview exposed an interaction issue:

- The accessibility tree exposed `Show next` and `Show previous` through the `desc` field rather than the `text` field.
- A direct tap using `text: "Show next"` failed because the text selector did not match the description.
- A nested `selector` property on a direct tap action was rejected by the CLI schema.
- A coordinate-based tap on the visible control succeeded.
- Subsequent state captures confirmed that the route instruction and step number changed.

A separate coordinate-tap attempt recorded approximately 411 ms, but the following state capture showed WhatsApp rather than Google Maps. This attempt was not counted as a successful route-preview transition.

ADB connectivity also needed to be restored during testing. Restarting the ADB server and checking `adb devices` restored the physical device connection.

## 5. Latency and measurement limitations

Two successful route-preview interactions were observed:

| Transition | Observed duration |
|---|---:|
| Step 1 to Step 2 | Approximately 206 ms |
| Step 3 to Step 4 | 366 ms |

These are individual observations, not an average or controlled benchmark.

The evaluation did not consistently record:
- Total interaction step counts for every task.
- Start-to-finish execution time for every task.
- Repeated latency measurements under controlled conditions.
- Comparable measurements across baseline and skill-assisted runs.

No general performance improvement claim is made.

## 6. Existing skill update

The existing verified Google Maps skill was updated rather than creating a duplicate skill.

**Updated file:**

`skills/google-maps/references/android-directions.md`

The added documentation covers:
- Opening the route-step preview.
- Inspecting individual route instructions.
- Using Show next and Show previous.
- Verifying that the instruction and step number change after each interaction.
- Avoiding unnecessary navigation startup or location permissions.
- Handling the Lusor accessibility description versus text selector limitation.
- Taking a fresh state or screenshot before using coordinates.

The update documents the observed behaviour on the tested Android device and app version.

## 7. Baseline versus skill-assisted comparison

A controlled baseline-versus-skill-assisted AI-agent comparison was not completed.

The local Lusor environment did not have a configured model API key. The environment readiness check reported that local, cloud and MCP readiness were unavailable.

Therefore:
- No baseline AI-agent execution result is claimed.
- No skill-assisted AI-agent execution result is claimed.
- No comparative success rate or performance improvement is claimed.

The real-device manual evaluation and skill documentation update were completed independently of this comparison.

## 8. Evidence and privacy

Evidence was collected through Lusor CLI state captures and interaction results from the physical Android device.

The report intentionally excludes:
- Personal account email addresses.
- Phone numbers.
- Authentication credentials.
- API keys and private tokens.
- Session identifiers.
- Other unnecessary personal information.

Raw local Lusor artifacts were not intended to be included in the Git submission.

## 9. Final evaluation summary

| Test | Result |
|---|---|
| Cubbon Park search and place details | PASS |
| Lalbagh reviews and rating distribution | PASS |
| Nearby cafe search and filters | PARTIAL |
| Walking directions and route-step preview | PASS |

**Overall outcome:**

Three tasks passed and one task was partially verified. The evaluation demonstrated practical Google Maps functionality on a physical Android device and identified a reproducible Lusor accessibility interaction limitation.

The existing Google Maps directions reference was updated with the findings.

**Remaining work:**
1. Verify the final report and skill diff.
2. Review the evidence files and ensure no sensitive information is included.
3. Commit the changes after review.
4. Push or submit the work for verification.

No claim is made that the skill has already been merged or that challenge credits have been awarded.