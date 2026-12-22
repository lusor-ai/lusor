# Custom app eval notes: RoadNest car rental

## App and flow

- App: RoadNest (`com.example.roadnest`), a fictional car-rental app.
- Goal: Book a 3-day **Compact Hybrid** rental in **Harbor City** with the
  **Free cancellation** filter active, accept the standard checkout with no
  add-ons, and return the car, pickup location, days, base rate, taxes, total,
  and confirmation code.
- Return shape:

```json
{
  "car": "Compact Hybrid",
  "pickupLocation": "Harbor City",
  "days": 3,
  "baseRateUsd": 174,
  "taxesUsd": 31,
  "totalUsd": 205,
  "confirmationCode": "RN-48213"
}
```

## Failure modes modeled (6 screens)

1. `overlay_modal`: On `seq 1`, a RoadNest Plus sheet intercepts taps to the
   underlying location/filter controls until `"Not now"` is tapped. Accepting
   the upsell is also treated as a failed tap.
2. `stale_ref`: Tapping `"Free cancellation"` on `seq 2` advances to `seq 3`
   and inserts a result-count banner at `e2`, shifting `"Cobalt Hatch"` from
   `e3` to `e4` and its `"Select"` button from `e5` to `e6`. Reusing the
   `seq 2` ref emits a `StaleRefError` with `err.code === "stale_ref"` and a
   fresh `err.screen`.
3. `scroll_pagination`: The requested Compact Hybrid is not on filtered page 1
   (`seq 3`); the agent must tap `"Next"` to reach `seq 4`.
4. `duplicate_label`: On `seq 4`, both `"Trailhead SUV"` and `"Compact Hybrid"`
   have a button with text `"Select"`. A bare `"Select"` selector is rejected
   as ambiguous.
5. `disabled_control`: The first `"Select"` on `seq 4` belongs to the sold-out
   Trailhead SUV and is `enabled: false`; only the Compact Hybrid button is
   enabled.
6. `price_parsing`: `seq 5` shows distractors (`3 days × $58/day`, crossed-out
   `"Was $229"`, and an optional `$19/day` damage protection add-on) beside the
   true breakdown: base rate `$174`, taxes and fees `$31`, total due `$205`.
   The agent reads the semantic `price_base`, `price_taxes`, and `price_total`
   elements and verifies `174 + 31 = 205`.

## Agent strategy

- **Never cache refs across state changes.** Every tap resolves its target on
  a fresh snapshot and taps `{ ref, seq }`. On a `StaleRefError`, the agent
  re-resolves the same target against `err.screen` and retries (up to two
  times) without restarting the flow.
- **Dismiss overlays first** by resource id (`plus_dismiss`) rather than
  touching controls behind the sheet.
- **Filter, then paginate semantically.** It applies the requested filter
  chip, searches `btn_select` controls by their row accessibility description
  (`Select <car>`), skips disabled options, and pages forward only when the
  target car is absent.
- **Parse money from semantic elements and cross-check arithmetic.** It ignores
  crossed-out prices, unit rates, and optional add-ons, and verifies that the
  confirmation screen's charged total matches the checkout total.
- **Fail loudly instead of returning bogus data** when a price, car, trip, or
  confirmation field is missing or inconsistent.

## Shifted-ref test

`test.mjs` runs:

1. **Trap self-checks** for all 6 declared traps on the base fixture.
2. **Base run** against `screens.json`, asserting exact transitions
   `1->2->3->4->5->6`, zero failed/stale/intercepted/disabled/ambiguous taps,
   and the expected summary.
3. **Shifted run** against a mutated copy that inserts extra banners on active
   screens `2`, `3`, and `4` (renumbering every `e0..eN` ref), renames
   `"Compact Hybrid"` to `"City Hybrid"` and `"Harbor City"` to `"Lakeside"`,
   and changes the checkout prices and confirmation code (`base $201`,
   `taxes $36`, `total $237`, code `RN-90574`). The agent is given the updated
   task and must still complete the flow with zero failed taps.
4. **Injected stale recovery run**: one transient stale-ref error is injected
   on the first ref tap to prove the `err.screen` retry path works.
5. **Corrupted total guard**: a mutated checkout total must raise `AgentError`
   before confirmation is tapped.

## Run and validate

```bash
node challenges/submissions/adityay04/custom-app-eval/test.mjs
node challenges/custom-app-eval/validate.mjs challenges/submissions/adityay04/custom-app-eval
python3 challenges/custom-app-eval/validate.py challenges/submissions/adityay04/custom-app-eval
```

## Data anonymization

All app names, car models, locations, prices, rates, and confirmation codes
are fictional. No real personal data, accounts, credentials, or payment
details are included. Zero external dependencies; Node 18+ standard library
only.
