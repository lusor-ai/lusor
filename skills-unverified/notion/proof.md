# Notion (iOS) Proof Template

Status: **NOT TESTED.** No physical iPhone or iOS Simulator was connected when this template was created. All execution fields remain blank or marked `NOT TESTED` until real runs are completed. Do not commit fabricated logs, metrics, screenshots, or personal data.

## Evaluation environment

| Field | Value |
| --- | --- |
| Target app | Notion (`notion.id`, App Store ID `1232780281`) |
| Platform | iOS |
| Host machine | MacBook Air (macOS version: `NOT RECORDED`) |
| Node.js version (observed locally) | `v26.15.1` |
| npm version (observed locally) | `11.21.3` |
| `phone-cli` / `lusor-ai` version | `NOT RECORDED` (not verified inside this sandbox session) |
| Repository branch | `feat/notion-app-skill` |
| Connection path | `NOT TESTED` (specify: native iOS 27+ in `phone-cli`, isolated tunnel WDA `--wda-url`, USB `iproxy`, or iOS Simulator) |
| Evaluation date | `NOT TESTED` |

## Device information

| Field | Value |
| --- | --- |
| Physical phone or simulator | `NOT TESTED` (must state explicitly: Real iPhone or iOS Simulator) |
| Device model | `NOT TESTED` |
| iOS version | `NOT TESTED` |
| Language / locale | `NOT TESTED` |
| Dynamic Type / Display Zoom | `NOT TESTED` |
| Network state | `NOT TESTED` (Wi-Fi / cellular / offline) |

## App version

| Field | Value |
| --- | --- |
| App name | Notion: Notes, Tasks, AI |
| Bundle ID | `notion.id` |
| Installed Notion app version | `NOT TESTED` |
| Build number | `NOT TESTED` |
| Signed-in workspace type | `NOT TESTED` (use a dedicated empty/seeded test workspace with no private data) |

## Success criteria

| Scenario | Pass criterion |
| --- | --- |
| 1. Navigate the Notion workspace | App launches cleanly, active workspace is confirmed, `Home` sections are listed, and zero unintended mutations occur. |
| 2. Search for an existing page | Exact seeded test page result row is found and disambiguated from the search input and AI prompt rows. |
| 3. Open and inspect a page | Page loads/hydrates, title and body blocks are read accurately, actions menu labels are inspected safely, and zero mutations occur. |
| 4. Create a new test page | Duplicate check runs first, exactly one blank test page is created, and blank editor inputs are confirmed via fresh snapshot. |
| 5. Edit and verify a test page | Title and body edits commit to the intended blocks, persist across back navigation and reopen, and no duplicate page exists. |

## Baseline evaluation (without skill)

| Scenario | Status | Steps | Execution time | Failed actions | Recovery attempts | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1. Navigate the Notion workspace | `NOT TESTED` | | | | | |
| 2. Search for an existing page | `NOT TESTED` | | | | | |
| 3. Open and inspect a page | `NOT TESTED` | | | | | |
| 4. Create a new test page | `NOT TESTED` | | | | | |
| 5. Edit and verify a test page | `NOT TESTED` | | | | | |

## Skill-assisted evaluation (with skill)

| Scenario | Status | Steps | Execution time | Failed actions | Recovery attempts | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 1. Navigate the Notion workspace | `NOT TESTED` | | | | | |
| 2. Search for an existing page | `NOT TESTED` | | | | | |
| 3. Open and inspect a page | `NOT TESTED` | | | | | |
| 4. Create a new test page | `NOT TESTED` | | | | | |
| 5. Edit and verify a test page | `NOT TESTED` | | | | | |

## Before-and-after comparison

| Metric | Baseline (without skill) | Skill-assisted (with skill) | Delta |
| --- | --- | --- | --- |
| Tasks passed (out of 5) | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| Total steps | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| Total execution time | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| Failed actions | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| Recovery attempts | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| Duplicate pages created | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| Destructive or unintended actions | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |

## Failed actions and recovery log

Record every failure observed during live runs. Leave empty until tested.

| Run (Baseline / Skill) | Scenario | Failed action / error | Cause observed | Recovery attempt | Final result |
| --- | --- | --- | --- | --- | --- |
| `NOT TESTED` | | | | | |

## Execution time details

Record per-run timestamps and hydration/load latencies observed on iOS.

| Scenario | Baseline wall time | Skill-assisted wall time | Editor hydration time |
| --- | --- | --- | --- |
| 1. Navigate the Notion workspace | `NOT TESTED` | `NOT TESTED` | N/A |
| 2. Search for an existing page | `NOT TESTED` | `NOT TESTED` | N/A |
| 3. Open and inspect a page | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| 4. Create a new test page | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |
| 5. Edit and verify a test page | `NOT TESTED` | `NOT TESTED` | `NOT TESTED` |

## Screenshots and evidence references

No screenshots, recordings, or logs have been collected yet (`NOT TESTED`).

| Evidence item | Baseline reference | Skill-assisted reference | Redaction verified? |
| --- | --- | --- | --- |
| Scenario 1: Workspace Home | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |
| Scenario 2: Search results | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |
| Scenario 3: Page view and actions menu | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |
| Scenario 4: New blank page editor | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |
| Scenario 5: Edited and reopened page | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |
| Redacted CLI output / `steps.json` | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |
| Video recording (`recording.mp4`, optional) | `NOT COLLECTED` | `NOT COLLECTED` | `N/A` |

### Redaction checklist before attaching proof

- [ ] Remove all credentials, passwords, magic links, 2FA codes, and API tokens.
- [ ] Remove email addresses, phone numbers, and real workspace/user names.
- [ ] Remove internal session IDs, task IDs, and device serial numbers/UDIDs.
- [ ] Verify screenshots and videos do not show notifications, Spotlight suggestions, or unrelated workspace pages.
- [ ] Clearly label whether evidence came from a **real iPhone** or an **iOS Simulator**.

## Promotion notes (for `skills/notion/verification.json`)

Per `skills/README.md`, `skills-unverified/` is not loaded by Lusor's agent and earns 0 credits. Promotion to `skills/notion/` requires maintainer review, a passing real-phone run recorded in `verification.json`, and a signed Lusor CLA v1.0 (`https://lusor.ai/cla`) if merging. Do not create `verification.json` until a real phone run passes.
