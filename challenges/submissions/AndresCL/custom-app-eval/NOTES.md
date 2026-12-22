# Custom app eval notes — DeskPulse (`AndresCL`)

## App and flow

- **App:** DeskPulse (`com.example.deskpulse`), a fictional coworking space booking app.
- **Goal:** Dismiss a monthly pass promotional modal, select an available workspace (`"Focus Pod B"`), choose a `"2 hours"` duration, verify the final total due against a budget cap, and return the booking confirmation summary (`roomName`, `duration`, `total`, `confirmationCode`).
- **Scope note:** This is an offline evaluation using a simulated device (`SimulatedDevice`) and static UI tree snapshots, not a live-device automation run.

## UI states (`screens.json`)

1. `home_with_promo_modal` (`seq: 1`): Promotional modal (`modalOpen: true`) intercepts taps to underlying elements until `"Not now"` is tapped.
2. `workspace_list` (`seq: 2`): Lists `"Focus Pod A (Maintenance)"` (disabled `"Select"`), `"Focus Pod B"` (enabled `"Select"`), and `"Meeting Room C"` (enabled `"Select"`).
3. `duration_picker` (`seq: 3`): Duration options (`"1 hour"`, `"2 hours"`, `"4 hours"`).
4. `booking_review` (`seq: 4`): Displays distractor numbers (`$25.00/hr`, `Was $50.00`, `Member discount -$10.00`, `Service fee $4.00`) alongside `Total due: $44.00`.
5. `booking_confirmed` (`seq: 5`): Final confirmation screen with room name, duration, total paid, and confirmation code (`DP-8492`).

## Failure modes modeled

1. `overlay_modal`: On `seq 1`, tapping underlying controls throws an `overlay_modal` error until the modal is dismissed.
2. `disabled_control`: On `seq 2`, `"Focus Pod A"` has `enabled: false` on its `"Select"` button.
3. `duplicate_label`: On `seq 2`, three workspaces share identical `"Select"` button text, requiring semantic disambiguation via `desc`.
4. `price_parsing`: On `seq 4`, distractor currency values appear before `Total due: $44.00`.

## Agent strategy

- Always read a fresh snapshot from `SimulatedDevice.getSnapshot()` before acting.
- Dismiss any open modal (`snapshot.modalOpen`) before interacting with list elements.
- Resolve controls by semantic attributes (`res`, `text`, `desc`) and require `clickable && enabled`, never hardcoding `eN` refs or array indices.
- Parse currency from the semantic `total_due` element and enforce `totalDue <= maxTotal` before confirming.

## Shifted-ref test (`test.mjs`)

- **Base run:** Executes `runDeskPulseBooking` against `screens.json` and asserts exact transitions and output.
- **Shifted-ref run:** Clones `screens.json`, inserts an extra announcement banner into `workspace_list` (renumbering `e0..eN`), updates the target room to `"Quiet Booth D"`, changes `Total due` to `$48.50` and confirmation code to `DP-9917`, and verifies the same agent succeeds.
- **Negative guards:** Verifies that modal blocking, disabled controls, and budget-exceeded checks fail explicitly.

## How to run

```bash
node challenges/submissions/AndresCL/custom-app-eval/test.mjs
node challenges/custom-app-eval/validate.mjs challenges/submissions/AndresCL/custom-app-eval
```
