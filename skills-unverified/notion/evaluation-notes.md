# Notion (iOS) Evaluation Notes

Status: **NOT EXECUTED.** No physical iPhone or iOS Simulator was connected during authoring. No real-device logs, accessibility trees, timings, screenshots, or pass/fail results exist yet.

## Documented context vs. unverified assumptions

### Documented sources

- Repository app mapping (`packages/format/src/app-names.ts`): maps `notion` to `notion.id` on both Android and iOS.
- Apple App Store public listing: `Notion: Notes, Tasks, AI`, developer `Notion Labs, Incorporated`, bundle ID `notion.id`, App Store ID `1232780281`.
- Notion official mobile Help Center documentation (`https://www.notion.so/help/notion-for-mobile`, `https://www.notion.so/help/navigate-with-the-sidebar`, `https://www.notion.so/help/search`): describes the mobile bottom navigation bar (`Home`, `Search`, `Inbox`, new-page action), workspace switcher, sidebar sections (`Favorites`, `Private`, `Shared`, `Teamspaces`), slash commands (`/`), keyboard formatting toolbar, offline page toggle (`Available offline`), page actions menu (`•••`), and mobile Trash access via the sidebar top-left `•••` menu.
- Existing Android draft (`skills-unverified/notion/SKILL.md`, contributed by `SpandanM110`): documents Android-specific native chrome resource IDs, keyboard-toolbar overlap, WebView hydration delay, duplicate header buttons, outer wrapper `EditText` behavior, ephemeral React `:r..:` IDs, and immediate `Move to Bin` deletion. **None of these Android observations are claimed to be verified on iOS.**

### Unverified iOS behavior to inspect on a real iPhone

- Exact accessibility identifiers, traits, and labels for `Home`, `Search`, `Inbox`, workspace switcher, new-page control, and page actions (`•••`).
- Whether the installed Notion iOS build renders pages through native SwiftUI accessibility nodes, embedded `WKWebView`, or a hybrid of both.
- Whether iOS exposes duplicate header controls, an outer wrapper editable view, or ephemeral identifiers during page editing.
- Exact hydration/load latency when opening an existing page, database, or blank page.
- Whether the iOS keyboard or formatting toolbar obscures lower search results or body blocks.
- Exact label for deletion (`Move to Trash` vs. `Move to Bin`) and whether a confirmation dialog appears.
- Exact offline banner wording and sync behavior when editing without connectivity.

## Planned connection and CLI commands (template only)

The commands below are reference templates based on repository documentation and have **NOT** been executed against an iPhone. Replace `--wda-url` or device flags according to your local setup (`phone-cli`, `npx lusor-ai`, or iOS 27+ native connection).

```bash
# Check connected devices / WDA runner
npx lusor-ai devices --wda-url http://127.0.0.1:8100

# Optional: inspect initial Notion screen (bundle ID: notion.id)
npx lusor-ai interact app://notion.id --wda-url http://127.0.0.1:8100 --direct '[{"type":"state"}]'
```

## Evaluation scenarios

All 5 scenarios below are **NOT EXECUTED** because no iPhone is connected.

---

### Scenario 1: Navigate the Notion workspace

- **Status:** `NOT EXECUTED (no iPhone connected)`
- **Objective:** Launch Notion on iOS, confirm the signed-in active workspace, dismiss any non-essential promotional banner, navigate to `Home`, and inspect top-level workspace sections (`Favorites`, `Private`, `Shared`, `Teamspaces` as present) without altering any content.
- **Preconditions:**
  - Physical iPhone (or clearly labeled iOS Simulator) connected via a supported Lusor path.
  - Notion (`notion.id`) installed, updated, and signed into a dedicated test workspace containing zero sensitive personal or production data.
  - Active internet connection verified.
- **Expected steps:**
  1. Launch `app://notion.id` and capture an initial state snapshot.
  2. Handle any iOS permission prompt (deny non-essential prompts) or promotional card if present; stop immediately if a sign-in or SSO wall appears.
  3. Inspect the top bar / sidebar area to record the active workspace name.
  4. Verify navigation to `Home` and list visible top-level section headers.
  5. If a collapsible section or parent page with a toggle exists, expand it once to confirm child rows appear, then capture a final snapshot.
- **Expected outcome:** Active workspace name is verified, `Home` sections render in the accessibility tree, and navigation completes without modifying workspace data.
- **Possible failure conditions:**
  - Sign-in, SSO, onboarding, or Face ID gate blocks entry.
  - Promotional card covers top workspace rows or shifts elements.
  - Workspace switcher label is missing or ambiguous in the accessibility tree.
  - Stale refs occur while initial workspace state finishes syncing.
- **Recovery procedure:**
  - On authentication gates, stop and ask the user to sign in manually.
  - On promotional banners, look for an explicit dismiss/close control in a fresh snapshot.
  - On stale refs, re-snapshot, check whether the previous tap already navigated, and retry at most once with fresh `ref` and `seq`.
- **Evidence to collect:**
  - Exact command(s) run and exit code.
  - Step count and elapsed latency (baseline vs. skill-assisted).
  - Redacted initial and post-navigation accessibility snapshots (redact workspace name, emails, and private page titles).
  - Redacted screenshot or recording reference (optional, only after privacy check).
  - Observed iOS accessibility identifiers and any CLI/driver quirk or bug.

---

### Scenario 2: Search for an existing page

- **Status:** `NOT EXECUTED (no iPhone connected)`
- **Objective:** Open Notion Search from `Home`, search for a known seeded test page title, disambiguate the real result row from the search input and AI suggestions, and confirm the target page appears in results.
- **Preconditions:**
  - Scenario 1 passed, app is on `Home` in the test workspace.
  - A known non-sensitive test page (for example, `Lusor Eval Seed Page`) exists in the test workspace.
- **Expected steps:**
  1. Capture current snapshot and locate the visible `Search` tab or button by label/ref.
  2. Tap `Search`, wait briefly, and capture a fresh snapshot to identify the search input field.
  3. Type the exact seeded test page title into the search input.
  4. Wait for results to settle and capture a fresh snapshot.
  5. Identify the actual page result row (excluding the search input echoing the query, recent chips, and any `Ask AI` suggestion rows).
  6. Dismiss the keyboard if needed to check whether lower results are obscured, and record whether keyboard/toolbar overlap occurs on iOS.
- **Expected outcome:** The exact seeded test page row is uniquely identified with its current `ref` and `seq`, without tapping the search input, an AI prompt, or an unrelated page.
- **Possible failure conditions:**
  - Exact-title match collides with the search field text and triggers an ambiguity error.
  - On-screen keyboard covers lower result rows while leaving them in the accessibility tree.
  - Search results lag behind typing and snapshot captures stale/empty results.
  - Search tab opens on a prior query instead of a clean input field.
- **Recovery procedure:**
  - Always select result rows by fresh `ref` and `seq` after inspecting container context, never by raw text equal to the query.
  - If a prior query persists, clear the input field explicitly before typing.
  - If results are still loading, wait briefly and re-snapshot once before retrying.
- **Evidence to collect:**
  - Exact commands, step count, and elapsed time.
  - Whether search field collision or keyboard overlap occurred on iOS.
  - Redacted snapshot showing input field vs. result row structure.
  - Exact observed clear/close/cancel control labels.

---

### Scenario 3: Open and inspect a page

- **Status:** `NOT EXECUTED (no iPhone connected)`
- **Objective:** Open the seeded test page found in Scenario 2, verify page load/hydration completion, read the title and multiple body blocks (including a scroll check on a longer page or database sample), and inspect the page actions menu (`•••`) without modifying or deleting anything.
- **Preconditions:**
  - Scenario 2 located the seeded test page in Search results (or page is directly visible in `Home`).
  - Seeded page contains known safe text: a title, multiple paragraphs/blocks, and optionally a small test database or checklist.
- **Expected steps:**
  1. Tap the target result row using its fresh `ref` and `seq`.
  2. Immediately snapshot to test for load/hydration delay; if content is absent, wait briefly and snapshot again, recording elapsed time until title and body nodes appear.
  3. Read and record the visible title and body text structure (noting whether blocks appear as native accessibility nodes, `WKWebView` nodes, or both).
  4. Scroll down once in a controlled increment and capture a fresh snapshot to verify lower blocks load cleanly.
  5. Open the top-right page actions menu (`•••`) and record the exact visible menu labels without tapping destructive items.
  6. Close the actions menu, navigate back, and note whether back returns to Search or `Home`.
- **Expected outcome:** Page title and expected blocks are read accurately, hydration delay (if any) is measured, actions menu items are cataloged safely, and zero mutations occur.
- **Possible failure conditions:**
  - Editor renders inside a `WKWebView` or virtualized container whose nodes are initially missing or invisible to the accessibility tree.
  - Duplicate header buttons (`Back`, `Share`, `Actions`) cause ambiguous matches.
  - Scrolling fails to advance virtualized content or loops endlessly.
  - Closing the actions menu accidentally taps an underlying block or `Move to Trash` / `Move to Bin`.
- **Recovery procedure:**
  - Wait and re-snapshot if editor content is initially empty; if still empty, record as a real rendering/driver finding and consider hybrid read verification if supported.
  - Disambiguate duplicate header buttons via container context and fresh `ref`.
  - Close sheets only via explicit close/cancel controls or safe non-destructive dismissal; never tap delete items during recovery.
- **Evidence to collect:**
  - Load/hydration timing measurements (immediate vs. settled snapshot).
  - Redacted accessibility tree excerpt showing whether editor nodes are native or web-backed.
  - Complete list of observed page action labels (redacting any account-specific names).
  - Exact back-navigation destination (Search vs. `Home`).
  - Any reproducible `phone-cli` or driver bug notes.

---

### Scenario 4: Create a new test page

- **Status:** `NOT EXECUTED (no iPhone connected)`
- **Objective:** Check for duplicates first, create one blank test page inside the test workspace using the mobile new-page control, wait for the blank editor to become ready, and confirm exactly one new page was created.
- **Preconditions:**
  - App is on `Home` inside the dedicated test workspace (Search closed).
  - Target test title (for example, `Lusor Eval Test Page YYYYMMDD`) does not already exist in the workspace.
- **Expected steps:**
  1. Run a quick Search (or inspect `Private` list) to confirm the test page title does not already exist. Close Search if opened.
  2. Capture a fresh snapshot and locate the bottom toolbar new-page button.
  3. Tap the new-page button once.
  4. If a creation chooser sheet appears (for example, `Page`, `Chat`, `Notetaker`), capture a snapshot and select the plain `Page` option.
  5. Wait for the blank editor to finish loading and capture a snapshot confirming title input and body area are present.
  6. Note whether any default untitled draft exists in `Home` / `Private` before editing.
- **Expected outcome:** Exactly one blank page opens in the editor with no duplicate pages created.
- **Possible failure conditions:**
  - Create control launches a chooser sheet or AI chat by default instead of a blank page.
  - Blank editor appears empty in the snapshot due to slow hydration.
  - Timeout or stale ref tempts the agent to tap create twice, producing duplicate untitled pages.
- **Recovery procedure:**
  - If a chooser sheet opens, inspect it and pick the plain page option explicitly.
  - If creation outcome is uncertain, do NOT tap create again blindly; navigate back or check Search/`Home` to verify whether a new page was already created.
- **Evidence to collect:**
  - Exact label/ID of the new-page button and any chooser options.
  - Hydration time from tapping create until the blank title/body inputs appear.
  - Step count, latency, and confirmation that zero duplicate pages were created.

---

### Scenario 5: Edit and verify a test page

- **Status:** `NOT EXECUTED (no iPhone connected)`
- **Objective:** Set the title and add at least one body paragraph (and optionally one checklist/bullet block via `/` or keyboard toolbar) on the test page created in Scenario 4, confirm the text commits properly, navigate away, and reopen the page to verify persistence.
- **Preconditions:**
  - Scenario 4 created and opened a dedicated blank test page inside the test workspace.
  - Active page is verified to be the new test page (never an existing production page).
- **Expected steps:**
  1. Capture a fresh snapshot of the blank editor and distinguish the title input, body block input(s), any outer container wrapper, and any comment input.
  2. Focus the title input by its fresh `ref` and enter the unique test page title.
  3. Capture a snapshot to confirm the title text actually rendered inside the title block (do not trust a silent `type`/`fill` success response).
  4. Focus the first body block input and enter a known non-sensitive test sentence (for example, `Lusor iOS evaluation verification paragraph.`).
  5. Optionally test inserting one formatting/block element (such as a to-do item) using `/` or the keyboard toolbar, and record whether the toolbar overlaps content.
  6. Dismiss the keyboard, capture a snapshot, and navigate back to `Home` or `Private`.
  7. Confirm the updated page title appears in the list (or Search) exactly once.
  8. Reopen the page and take a final snapshot verifying both the title and body text persisted accurately.
  9. Leave cleanup decision to the user (or delete the test page only with explicit user confirmation).
- **Expected outcome:** Title and body edits appear immediately after typing, persist across navigation back and reopen, and only one copy of the test page exists.
- **Possible failure conditions:**
  - Writing to an outer wrapper container reports success while leaving the title/body blank (observed on Android; unverified on iOS).
  - Text is inserted into the comment field instead of the page body.
  - Offline/sync delay causes edits to disappear or revert after reopening.
  - Keyboard toolbar intercepts taps intended for lower blocks.
  - App crashes or loses focus during rapid input.
- **Recovery procedure:**
  - Verify target element role/context before typing; after typing, re-snapshot immediately to confirm placement.
  - If an edit fails to appear in the target block, focus the inner title/body region once more after checking the live snapshot instead of blindly retrying against the same container ref.
  - If offline banner appears, pause edits and report the connectivity issue.
- **Evidence to collect:**
  - Exact input elements found (title vs. body vs. wrapper vs. comment).
  - Redacted snapshot before typing, immediately after typing, and after reopening the page.
  - Pass/fail on persistence verification.
  - Step count, latency, failed actions, and recovery attempts (baseline vs. skill-assisted).

---

## Bug reporting checklist (for future live runs)

If any reproducible `phone-cli` or driver bug is encountered during iPhone testing, record:

- Minimal reproduction steps and exact command.
- Device model, iOS version, Notion app version, connection method, and `phone-cli` / `lusor-ai` version.
- Expected vs. actual behavior and redacted snapshot/log excerpt.
- Link to any filed issue or fix PR in `https://github.com/lusor-ai/phone-cli`.
