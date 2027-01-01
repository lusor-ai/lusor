# Verify Samsung Display options without changing them

Observed on a Samsung SM-A175F with Android 16 and Settings 16 in English. Other devices, versions and locales may differ. Start in Settings > Display. For inspection only, leave radio buttons, sliders, switches and Apply untouched.

Read mode: Use a full snapshot to verify values; interactive-only output may retain navigation targets but omit the text beside a radio. Open details using a fresh reference. Scroll until Screen timeout is visible, refreshing the snapshot and reacquiring the row after each scroll.

After scrolling, the Display title may collapse or move offscreen. For Screen timeout, confirm Settings and look for Camera cutout and Easy mode around the timeout row. If available, verify DisplaySettingsActivity. On return, use the same evidence if the title remains offscreen.

Labels and radios: Do not assume ordering is the same across read modes or layouts. On the tested build, the full snapshot placed a radio before its option title. Match the checked radio to the title within the same option group, stopping at the next radio or group boundary. If the association is ambiguous, inspect a screenshot or report uncertainty. Reacquire references after changes or scrolling.

Motion smoothness: Associate the checked radio with its option and read the refresh-rate description. An example or disabled Apply button alone does not identify the selected option. Report the configured rate, not a measurement.

Screen mode: Ignore preview page indicators and associate the checked radio in the mode list with its option label.

Dark mode settings: Read the switch associated with Turn on as scheduled, confirming that the label and switch belong to the same setting. Record the current Light or Dark selection separately; schedule and current appearance answer different questions.

Screen timeout: Associate the checked radio with its duration in the same option group. Read Keep screen on while viewing separately; an enabled viewing override can extend the timeout.

On the observed Screen mode page, multiple radio controls shared the resource ID com.android.settings:id/checkbox. Do not select a value by ID alone. If the checked state or label relationship is unclear, inspect a screenshot or report uncertainty. After Back, verify Display and compare its summary where present. If the page is still changing, refresh before repeating an action.
