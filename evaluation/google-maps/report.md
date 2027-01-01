# Google Maps skill evaluation report

**Status:** Baseline completed on an Android emulator. With-skill evaluation
blocked and not run. No before-and-after improvement or regression has been
established.

## 1. Project overview

This evaluation examines public place search, place details, and route preview
in Google Maps using Lusor's local phone tooling. Google Maps is an existing
Tier 2 skill: a contribution should make a substantive update to the existing
skill or its references, not create a duplicate skill. Lusor's submission bar
is described in [TARGET-APPS.md](../../TARGET-APPS.md).

## 2. Skill architecture

The existing [Google Maps skill](../../skills/google-maps/SKILL.md) contains
YAML front matter for Android and iOS, common navigation and safety
instructions, and links to longer guides. The flat
[references directory](../../skills/google-maps/references/) contains
platform-specific directions, filters and layers, Android reviews, and
wheelchair-access guidance. A [Korean entry point](../../skills/google-maps/SKILL.ko.md)
and translations of some references are present.

The existing [verification record](../../skills/google-maps/verification.json)
contains historical real-phone runs. It is not evidence that a new update or
this evaluation has been verified on a real phone.

## 3. Test environment

| Item | Recorded value |
| --- | --- |
| Run date | 2027-01-01 |
| Device | Android Emulator, Pixel_9_Pro_XL_API_35 |
| Emulator model | sdk_gphone64_arm64 |
| Android | 15 |
| Google Maps | 26.45.00.1011720968 |
| Control | phone-cli 0.7.6, local ADB |
| Account state | Explore displayed a Sign in option |

This was an emulator, not a physical phone. At the attempted with-skill
check, phone-cli listed no ready Android device.

## 4. Evaluation methodology

The baseline used direct phone-cli commands without loading the Google Maps
skill during the run. The skill had been inspected earlier in the same
conversation, so the baseline was not blind to prior skill knowledge.

Five public workflows were executed in order: launch Maps; search India Gate,
New Delhi; inspect its details; return to the map and search Bengaluru Palace;
and request and inspect a driving route preview between those landmarks. The
route used explicit public endpoints. No navigation was started, location
shared, or settings changed. Search suggestions appeared automatically and
were omitted from saved evidence.

The documented app-skill loading interface is `lusor-ai run` with
`--skill ./skills/google-maps`, as described in the
[local CLI documentation](../../docs/core/local-cli.mdx). The with-skill run
was not performed. The [blocked-attempt report](./with-skill/public-landmarks-2027-01-01/report.md)
records the checks and constraints.

## 5. Baseline results

All five workflows passed their recorded criteria. The action and time
definitions are in Section 8; the exact commands and selected outputs are in
the [redacted command log](./baseline/public-landmarks-2027-01-01/commands.md).

| Workflow | Result | Successful actions | Rejected actions | CLI calls | Command time |
| --- | --- | ---: | ---: | ---: | ---: |
| Launch and identify Explore | Pass | 1 | 0 | 2 | 4.889 s |
| Search India Gate | Pass | 2 | 1 | 5 | 10.867 s |
| Inspect India Gate details | Pass | 1 | 0 | 2 | 5.091 s |
| Return and search Bengaluru Palace | Pass | 3 | 1 | 7 | 17.674 s |
| Request and inspect route preview | Pass | 3 | 2 | 8 | 18.928 s |
| **Total** | **5/5** | **10** | **4** | **24** | **57.449 s** |

### Observations, not independently verified facts

- The India Gate page displayed 4.6 stars, 287,616 reviews, Monument and
  Open now. The Bengaluru Palace page displayed 4.1 stars, 101,830 reviews,
  Historical place museum and a holiday-hours warning.
- The selected driving route displayed 1 day 12 hours, 2,118 km and tolls.
  The Route preview displayed the first instruction, "Head toward Ashoka Rd".
  These values are time-sensitive app output, not measurements of actual
  travel or independent verification of place details.
- Four actions were rejected with `stale_ref`; fresh returned screen
  references enabled recovery. During one rejection the foreground had
  unexpectedly changed to the Android launcher. The public route was reopened.
  The cause of that transition was not established.

## 6. Updated skill test results

**Not run.** The installed Node version was 20.12.2, while the repository
documents Node 22.19 or later or Bun for `lusor-ai`. A no-install lookup of
`lusor-ai` failed, and the checked model-related environment variables were
unset. `lusor-ai run` sends screen data to its configured model provider, so
the run also needs a privacy-appropriate configuration.

No staged or unstaged changes in the skill directory were observed at the
blocked check. The baseline did not record a skill revision or hash, so this
does not establish whether the current skill differs from the earlier version.

## 7. Before-and-after comparison

| Measure | Baseline: no skill loaded during run | With skill | Change |
| --- | --- | --- | --- |
| Workflow success | 5/5 | Not run | Not measurable |
| Successful actions | 10 | Not run | Not measurable |
| Rejected actions | 4 | Not run | Not measurable |
| Recorded command time | 57.449 s | Not run | Not measurable |
| UI understanding accuracy | No accuracy metric recorded | Not run | Not measurable |
| Real-phone verification of this evaluation | Not performed | Not performed | Not measurable |

There is no evidence for a performance improvement or regression. Direct
phone-cli control and a model-driven agent run may also differ in actions and
timing, so any future comparison must disclose the execution methods.

## 8. Execution metrics and interpretation

An action is a successful `open`, `tap`, `type`, or `swipe` command. Rejected
action attempts are counted separately; snapshots count as CLI calls. The
reported times are sums of shell `real` times, including npx startup, and
exclude pauses and emulator setup. They are **not** end-to-end wall-clock
durations. These totals describe one run, not a statistical performance
estimate.

The baseline demonstrates that the recorded task criteria were met. It does
not quantify UI-understanding accuracy or prove that the app's displayed
information was correct.

## 9. Screenshots and evidence

- [Baseline report](./baseline/public-landmarks-2027-01-01/report.md).
- [Redacted commands and selected UI output](./baseline/public-landmarks-2027-01-01/commands.md).
- [Blocked with-skill attempt](./with-skill/public-landmarks-2027-01-01/report.md).

No screenshots were captured for these runs. The baseline log is a manually
redacted selection, not a complete raw screen dump. No with-skill logs or
screenshots exist because the run did not start.

## 10. Limitations and future work

1. Configure a compatible runtime and privacy-appropriate model, then run the
   same tasks with the existing skill actually loaded. Confirm what screen
   data the model receives before starting.
2. Record matching starting conditions, skill revision, wall-clock time,
   actions, failed interactions, recoveries and redacted evidence for both
   runs. Avoid attributing differences to the skill when the execution method
   or environment changes.
3. Investigate the launcher transition and stale references only through
   reproducible testing. Do not label the launcher transition a CLI defect
   without evidence of its cause.
4. Validate any substantive skill update on a real phone under Lusor's review
   process. Emulator results do not replace that verification.
5. Before submission, follow the repository's App Evaluation + Skill + Proof
   requirements, including redacted before-and-after evidence and the
   applicable pull request checklist.
