# Android | Distinguish equal-duration routes and verify a reversal

Use this when the user asks to compare driving alternatives or preview the return trip. Observed on a Xiaomi M2003J15SC running Android 12 with Google Maps 26.50.01.1037654286 in English. Labels and roads vary.

## Resolve the place first

For an ambiguous name, include the city in the query. Check the place card title **and category**. For example, the London Bridge card said “London Bridge” and “Bridge”. The query text alone cannot exclude the station. If multiple candidates still fit, ask. Use explicit public endpoints for a reproducible preview.

## Compare like with like

1. Open directions using [the Android directions guide](android-directions.md). Check the Maps package, the “Start location” and “Destination” descriptions in order, and the selected mode. Stop if either endpoint defaults to the current location.
2. Read the full route descriptions. In the English driving preview look for labels beginning with “Selected route” or “Alternate route”. A substring match also picks up “Walk route, Alternate route …” even with Drive selected. Exclude those from a driving comparison.
3. Record the selected road, each alternative, the displayed durations and any toll warnings. If two routes take the same time, describe the tie. Avoid claiming one is faster. When asked to preview a particular road, match its unique full alternative description in the current tree. If absent or ambiguous, report that instead of choosing by row index.
4. Read a fresh tree after selection. Require the requested road to move from alternate to selected while both endpoint roles and mode remain unchanged. The previous route may become the alternate. In one run A300 and Long Ln/A2198 and Tower Bridge Rd/A100 both took 13 minutes. The selected road changed while the ETA stayed fixed. A selected label marked occluded could still be read. Do not tap through an overlay.

## Verify the return trip

Capture the ordered pair before tapping “Swap start and destination” once. Refresh until both roles reverse and a selected route for the same mode is available. Compare the new road and duration separately. Times can stay equal. If only one field updates, read again before considering another tap. A second swap can undo the first. Never infer reversal from a changed ETA alone.

## Recovery and stopping rules

On stale_ref, discard the ref and check the foreground package. Stop if another app took focus. On an input injection error, recheck the route before trying a different authorized input method. If the state already matches, stop. With a paired Lusor Launcher, match the current accessibility description using lusor_phone_action and verify with another snapshot. Never reuse coordinates or change device security settings to recover. Stop at preview. Do not start navigation, save, share or change route preferences.
