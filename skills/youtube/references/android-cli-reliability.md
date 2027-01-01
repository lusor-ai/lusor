# Android CLI reliability and recovery

Observed on an Android 17 emulator, YouTube 21.18.164 and phone-cli 0.7.6 with cold npm invocations. The initial findings are emulator-specific. Physical phone findings are documented separately below. Use the existing search and player references for the normal flows.

## Search and filtered results
- A focused search field can change refs even between a fresh interactive snapshot and the next type action. If a guarded ref fails with stale_ref, re-read the screen and use the live resource selector for com.google.android.youtube:id/search_edit_text. This worked with the cold CLI, without a warm daemon.
- If the search overflow opens but an interactive-only snapshot contains just an unnamed root, obtain a full snapshot. The full tree can expose the Search filters text even when the interactive tree omits it. Select it by its current text.
- In Search filters, read the Duration selector for spinner_1, select the requested option, confirm the chosen value in the dialog, and tap Apply. Verify that the visible organic results satisfy the filter before opening one.
- For a changing result list, use the complete description from the latest snapshot when a guarded ref is stale. The description includes the title, duration, channel, view count, upload age and play video label. Re-read it rather than hardcoding the title, counts or ref. Verify the destination player.

## Distinguish ads from content
- A Sponsored label and a disabled short-duration slider identify ad playback in the observed version. Do not use an ad timer as the requested video's timer.
- If the current snapshot exposes com.google.android.youtube:id/skip_ad_button, the live resource selector can use that native Skip control. Re-read immediately afterwards to verify the tutorial's player and duration. If Skip disappears, read the current screen instead of repeatedly tapping the old control; the ad may have finished.
- If no native Skip is available, wait for the ad to end. Never tap Visit advertiser, Book now, Sign up, ad links, or ad engagement controls.

## Verify pause, seek and resume
- If the playback overlay vanishes before the next cold CLI call, the media_pause key is an alternative on this version. Confirm a Play video label and unchanged content slider timestamps across two observations. Do not assume key dispatch means playback changed.
- Use media_play to resume and compare content slider timestamps again. If a Sponsored ad appears, defer verification until the original content duration returns.
- The fast_forward key returned success but did not move the slider on the tested paused video. Prefer a verified user-requested chapter jump when available. Open the chapter button by its current label.
- The native Chapters panel can be visible on screen while all its rows are unnamed or marked occluded by com.google.android.youtube:id/scrim. Check a current screenshot; choose the requested chapter from its visible thumbnail, label and timestamp. Tap only that visible row using freshly derived bounds if no usable selector exists. Verify the content slider moved to the selected chapter. Do not reuse fixed coordinates from prior screens.
- A scrim occlusion flag alone does not establish that a control is actually inaccessible. Check the screenshot for the visible, unobstructed control before using a live selector or visual fallback. If dismissal or selection does not change the expected screen, stop and re-read rather than tapping through an actual overlay.

## Close panels and navigate channels
- Use the sheet's visible Close control rather than Android Back to dismiss Chapters or Description. On this version, Back minimized the watch player and reopening the result restored Chapters. The explicitly labeled Close control worked despite the scrim occlusion flag. Verify that the player and channel header return.
- Open a channel from the watch page by selecting its current channel-name-and-subscriber-count header, not the separate Subscribe or Join buttons. Verify the channel identity on the next page.
- When a Videos tab and a same-named content section coexist, select the matching channel tab using its current order in the tree. Verify the tab's selected state and a loaded video list. Then use the visible Playlists tab, verify its selected state and read the loaded public playlists.

## Description and transcript discovery
- If the watch tree omits the title or the more label, inspect a screenshot and tap the visible more on the metadata line. Verify the Description header and stat/description blocks in the resulting sheet.
- In the tested version, the sheet also reports many nodes as occluded by its scrim. Inspect visible content and use bounded scrolling rather than repeatedly tapping unidentified nodes. Two downward scrolls in the tested video exposed Chapters, Key Concepts and channel sections, but did not locate Show transcript.
- If Show transcript is visible, follow the existing description reference and verify the transcript panel before reporting success. If the control cannot be located after inspecting the relevant visible sections, report that it was not located in this run, not that the video has no transcript. Do not substitute autogenerated summaries or inferred transcript text.
- Close the sheet using its actual Close control and confirm the original player is present.

Keep the parent skill's permission gates. This guide does not authorize login, engagement, posting, purchases, subscriptions, account changes or changing playback defaults.

## Additional findings from guided retesting

### Selector ambiguity and stale references

- Search overflow may expose multiple "More options" controls.
  Inspect their current order before using an indexed selector.
- A channel Videos tab may share its label with a content section.
  A generic description selector returned ambiguous_match.
- A previously observed element reference also returned stale_ref.
- A live description selector for Videos with index 0 succeeded
  after confirming that the first match was the channel tab.
- Verify the selected tab and loaded content after each navigation.

### Playback control timing

- Cold CLI invocations took several seconds, allowing transient
  playback controls to disappear between commands.
- Prefer verified media keys when supported.
- If media keys or accessibility selectors fail, inspect the
  current screenshot before selecting visible controls.
- Direct ADB actions were used as user-assisted recovery
  during retesting. They are not CLI-only successes.
- Avoid unrelated playback speed changes during pause, seek
  and resume tasks.
- Verify pause with unchanged content timestamps and resume
  with advancing timestamps. Exclude advertisement timers.

### Mini player navigation

- After browsing a channel, the original tutorial remained
  available in the minimized player.
- The live "Expand Mini Player" description selector restored
  the original watch screen.
- Prefer this verified route over reopening a search result
  when the requested video is already in the mini player.

### Expanded description and transcript limitations

- After opening Description, inspect the full snapshot for
  the "See more" control.
- Expanding it exposed the full description and chapter
  timestamps.
- Use bounded scrolling and current screenshots to inspect
  the remaining sections.
- The transcript control was not located in either emulator evaluation.
  This does not prove that the video has no transcript.
- Close the Description sheet explicitly and verify that
  the original player returns.

## Real-phone validation

Tested on a physical vivo 1935 running Android 10, YouTube
21.51.370 and phone-cli 0.7.6 over wireless ADB.

- Search filters and duration selection worked using live
  resource selectors. Use the CLI resource selector rather than an unsupported ID flag.
- Filtered results were visible in screenshots even when
  accessibility snapshots omitted individual video entries.
  Fresh screenshot-derived coordinates recovered navigation.
- Media keys and screenshot-guided chapter selection supported
  verified pause, chapter seeking and resume.
- Channel Videos and Playlists tabs were successfully opened
  and their loaded content verified.
- A successful tap exit code did not always indicate that
  the intended video opened. Verify the destination player
  before continuing.
- The transcript control was not located on the original
  Python tutorial after bounded inspection.
- On an alternate video, expanding the description and
  scrolling through its visible sections exposed Show transcript.
- A screenshot-guided tap opened the Transcript panel.
  A full snapshot confirmed timestamped transcript entries.
- The transcript panel was dismissed using its Close control.

The wireless evaluation recorded 105 CLI commands, 104 successful
exit codes and one invalid-selector-flag error. No direct ADB UI
actions were used during this wireless evaluation.

These results are specific to the tested device and app version.
They do not establish universal compatibility or independently
confirm a phone-cli driver defect.

## Additional physical-device validation: iQOO Z6

Tested on a physical iQOO Z6 (I2203), Android 14,
YouTube 21.51.370 and phone-cli 0.7.7.

### Search suggestions and changing references

- Opening the focused search field exposed the current query
  and a list of suggested searches in the accessibility tree.
- Element references became stale between CLI invocations
  when the snapshot sequence advanced.
- Retrying with an older sequence did not work.
- Selecting a suggestion with a text selector, without
  combining it with --seq, succeeded:
  `phone-cli tap --text "zoro vs mihawk full episode" --platform android`
- The following snapshot confirmed that the search query
  had changed to the selected suggestion.
- The results area was still loading in that observation.
  A sponsored result was visible, but organic result loading
  was not independently verified.

### Shorts navigation

- The Shorts tab was selected successfully using a fresh
  accessibility reference.
- A vertical swipe succeeded and the displayed Short
  duration changed from 0:34 to 2:10.
- The playback position was 0:24 in both observations,
  supporting that a different Short had loaded.
- Android Back returned to the previous search screen.

These observations are specific to this device and app version.
A successful command exit alone does not establish that the
intended destination loaded. Verify the next screen.
