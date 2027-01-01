# Google Maps public landmarks baseline

## Context

- Date: 2027-01-01.
- Android Emulator: Pixel_9_Pro_XL_API_35, model sdk_gphone64_arm64.
- Android 15; Google Maps 26.45.00.1011720968.
- Local phone-cli 0.7.6 over ADB.
- This evaluation used direct phone-cli commands and did not load an app
  skill. The skill was inspected earlier in the same conversation, so this
  is not a blind evaluation by an agent without prior skill knowledge.
- No login, live location, saved places, sharing, navigation start, or
  settings change was requested. Search suggestions appeared automatically;
  their contents are omitted from the log.
- Evidence is a manually redacted transcript of actual commands and selected
  UI output, not raw screenshots or a complete screen dump.

An action is a successful `open`, `tap`, `type`, or `swipe` command. Rejected
attempts are shown separately. Snapshots are CLI calls, not actions. Times
are sums of shell `real` times for the workflow's commands, including npx
startup; they are not wall-clock elapsed time and exclude pauses and setup.

## Results

| Workflow | Result | Successful actions | Rejected actions | CLI calls | Sum of command times |
| --- | --- | ---: | ---: | ---: | ---: |
| 1. Launch and identify the initial screen | Pass: Explore, signed-out option visible | 1 | 0 | 2 | 4.889 s |
| 2. Search India Gate, New Delhi | Pass: place page opened directly | 2 | 1 | 5 | 10.867 s |
| 3. Inspect India Gate details | Pass: details and Overview inspected | 1 | 0 | 2 | 5.091 s |
| 4. Return to map and search Bengaluru Palace | Pass: Explore returned and second place page opened | 3 | 1 | 7 | 17.674 s |
| 5. Request and inspect a route preview | Pass: explicit public endpoints, driving summary and Route preview inspected; navigation not started | 3 | 2 | 8 | 18.928 s |

India Gate displayed 4.6 stars with 287,616 reviews, category Monument, and
Open now. Bengaluru Palace displayed 4.1 stars with 101,830 reviews, category
Historical place museum, and Closed with a holiday-hours warning. These are
observations at the time of the run, not independently verified facts.

The route from India Gate to Bengaluru Palace displayed driving selected,
1 day 12 hours, 2,118 km and tolls. The Route preview displayed the first
instruction, "Head toward Ashoka Rd". The route was requested with explicit
public endpoints rather than the device's location.

## Errors and recovery

- No Android device was initially detected. The existing emulator was
  started and verified ready before the tasks.
- Two search actions were rejected with `stale_ref`; each succeeded after
  selecting the corresponding control from the fresh returned screen.
- The first Preview tap was rejected with `stale_ref` after the foreground
  changed unexpectedly to the Android launcher. The same public route was
  reopened. A subsequent Preview tap was also rejected when the route screen
  updated; retrying with the newly returned ref succeeded.
- The cause of the launcher transition was not established. No CLI defect
  is asserted solely from this observation.

See [commands.md](./commands.md) for the redacted command-by-command log.
No with-skill comparison or real-phone verification was performed.
