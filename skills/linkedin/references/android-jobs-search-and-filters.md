# Android job search, filters and pre-apply gates

Use this guide for multi-step public job searches on the LinkedIn Android app when the person is already signed in. Checked with phone-cli on a real Xiaomi Redmi Note 10 (Android 12, 1080x2400 at 440 dpi) running LinkedIn 4.1.1288.

Selector notes: this file avoids double hyphens, so flags are written in words. Where it says desc selector or text selector, pass the quoted label to the long option of `phone tap` named desc or text. The res selector uses the option named res, the ref selector uses ref with its seq value, the humanize option passes humanize to `phone type`, and the amount option passes amount to `phone scroll`.

## Open the Jobs tab from Home

- LinkedIn 4.1.1288 moves Post into the top bar and uses a five-tab slim bottom bar: `Home 1 of 5`, `Jobs 2 of 5`, `Network 3 of 5`, `Notifications 4 of 5` (with unread suffix), and `More 5 of 5`.
- On Home, `phone snapshot` and selector taps can completely omit `home_bottom_bar` (the slim bar can measure under 40 px tall with zero-bounds text labels). In testing, tapping by text `Jobs`, desc `Jobs`, desc `Jobs 2 of 5`, and res `com.linkedin.android:id/tab_jobs` all returned `not_found`.
- If `Jobs 2 of 5` is missing from the snapshot on Home, inspect the raw bottom bar bounds or take a screenshot and tap the second tab from the left (near `(326, 2158)` on a 1080x2400 screen with three-button navigation).
- After landing on Jobs, re-snapshot right away: all five bottom tabs appear in the tree, and the top search bar label switches from `Search for people, jobs, posts, and more` to `Describe the job you want`.

## Search jobs with the Compose AI bar

- The Jobs search screen renders inside `com.linkedin.android:id/sdui_compose_view` (`sdui:lazyColumn`). Every row marks its visible label as `[occluded by eNN]` behind an unlabeled sibling button, so the compact interactive snapshot drops labels such as `Back` and `Clear`. Use a full `phone snapshot` when you need those labels.
- Snapshot refs on this screen often go stale between turns (`stale_ref`). Read a fresh snapshot before tapping a ref, or type into the already focused input without a ref.
- Three submission traps occur on this multi-line Compose `TextField` (`IME_ACTION_SEARCH`):
  1. `phone press enter` inserts a literal newline instead of submitting.
  2. Sending Android `KEYCODE_SEARCH` or using the submit option on `phone type` does not submit the search.
  3. Default `phone type` fills visible text, yet tapping the soft keyboard Search icon fails with a red banner reading `Searches must include letters` (shown in a full snapshot, hidden in compact interactive mode).
- Reliable flow: tap desc `Describe the job you want`, clear any previous text, run `phone type "<query>"` with the humanize option so real keystrokes update Compose state, then tap the soft keyboard magnifying-glass Search key at the bottom right (near `(990, 2180)` on a 1080x2400 screen; verify with a screenshot if your keyboard layout or height differs).
- Wait 4 seconds and confirm a `sdui:lazyRow` filter bar and `sdui:lazyColumn` results list appear.

## Filter chips and bottom sheets

- The top filter row (`sdui:lazyRow`) exposes `All filters`, `Jobs`, `Filter by Date posted`, and quick chips such as `Filter by Easy Apply`. Only `Filter by Date posted` puts its label directly on a `button`; the other chips place the label on a parent `view` over an unlabeled sibling `radio` or `button`.
- After selecting a radio chip such as `Filter by Easy Apply`, the `checked` state appears on the parent `view`, not on the inner `radio` node.
- Opening `Date posted` displays `Past month`, `Past week`, `Past 24 hours`, a `Reset` button (disabled until a value is selected), and `Show results`. Tapping by text on the option and on `Show results` works.
- Applying `Past week` changes three things at once:
  1. The chip renames itself from `Filter by Date posted` to `Filter by Past week`.
  2. The top search bar rewrites the query text (for example appending `posted in the past week`).
  3. The chip row auto-scrolls slightly right, pushing `All filters` off the left edge so desc `All filters` returns `not_found`.
- To reach `All filters` again, swipe left to right inside the chip row (for example `phone swipe 120 291 900 291` at 400 ms on 1080x2400), take a full snapshot, and tap the unlabeled sibling `button` ref right under `view "All filters"`.

## Inside the Jobs filters sheet

- The `All filters` sheet is titled `Jobs filters` and notes that search is conversational. It lists suggested checkboxes, `Date posted` radios (`radio-checked` or `radio-unchecked`), and toggles such as `Easy Apply`, `Under 10 applicants`, `In my network`, and `Verified`.
- Every toggle row shares the identical description `Tap to toggle setting`. Always anchor to the row label above it and read the sibling `toggle-on` or `toggle-off` state before tapping.
- If no new unsaved edit was made inside the sheet, `Show results` sits inside a `disabled` container, yet `phone tap` with text `Show results` still reports `ok` and leaves the sheet open. Check whether the parent view is `disabled`; when exiting without changes, tap desc `Close sheet` or press Back.

## Read results and job details safely

- Results show a sticky `Location` chip, a count line (such as `99+ results` or `93 results`), and notices reading `How promoted jobs are ranked` and `How AI search works`. Check whether a listing is marked `Promoted` before reporting it.
- Each job card nests an occluded `Dismiss <title> job` button inside the outer card `button`. Always tap the outer card button, never the inner dismiss control.
- On an open job detail screen, `phone snapshot` can keep the underlying results list in the tree as false occluders (`[occluded by eNN]`) over foreground controls such as `Easy Apply to this job`, `Save the job`, and `About the job`. Match those controls by label rather than skipping lines tagged `occluded`.
- To scroll the job description, pass the amount option to `phone scroll down`, or use an explicit `phone swipe` inside the middle of the screen (for example `540 1600` to `540 800` at 350 ms on 1080x2400).
- Ignore Premium upsell cards that appear above `About the job`. Never start a trial or subscription.

## Reset filters and exit cleanly

1. Press `Back` from a job detail page to return to the filtered results list, then confirm `About the job` is gone.
2. Swipe the chip row left to right to bring `All filters` back and open `Jobs filters`.
3. Tap text `Reset`. Verify the radios switch to `radio-unchecked`, toggles switch to `toggle-off`, `Reset` becomes `disabled`, and `Show results` becomes enabled.
4. Tap text `Show results` to apply the reset. Confirm `Filter by Date posted` replaces `Filter by Past week` and the top search text drops the appended filter phrases.

## Permission gates

- Stop before tapping `Easy Apply`, `Easy Apply to this job`, `Apply`, `Save the job`, `Dismiss <job>`, or the `Get job alerts for this search` toggle (`Tap to toggle setting`).
- Do not open `Messaging`, `My Network`, `Notifications`, or personal profiles unless the task explicitly asks. Never submit an application, post, connect, follow, or message without explicit user confirmation.
