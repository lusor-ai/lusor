# Custom app eval notes: ZedBite food delivery (`DanielC34`)

## App and flow

- **App:** ZedBite (`com.example.zedbite`) â€” a fictional food-delivery app.
- **Goal:** Dismiss a ZedBite Plus promo sheet, apply the **"Under 40 min"**
  filter, paginate to menu page 2, add the **Smoked Chicken Platter** from
  Harbour Smokehouse, verify the checkout total, place the order once, and
  return the confirmed summary (restaurant, item, fee breakdown, ETA, order code).

Screens (seq 1â€“6): `restaurant_menu_promo_modal` â†’ `restaurant_menu` â†’
`menu_filtered_page1` â†’ `menu_filtered_page2` â†’ `checkout` â†’ `order_confirmed`.
All names, prices, and the order code are fictional; there is no personal data.

## Failure modes modeled

All six allowed traps are modeled and exercised by self-checks in `test.mjs`:

| Trap | Where | What happens |
| --- | --- | --- |
| `overlay_modal` | seq 1 | The ZedBite Plus sheet intercepts taps on the menu underneath until **"Not now"** is tapped. Tapping **"Join ZedBite Plus"** is a penalized upsell, not a dismissal. |
| `stale_ref` | seq 2 â†’ 3 | Tapping **"Under 40 min"** inserts a "Showing fastest delivery first" banner on seq 3, advancing `seq` and shifting `e0â€¦eN` refs. Reusing a seq-2 ref throws `StaleRefError` (`code: "stale_ref"`, with a fresh `err.screen`). |
| `scroll_pagination` | seq 3 â†’ 4 | The Smoked Chicken Platter does not exist on filtered page 1; it only appears after **"Next page"** (seq 4). |
| `duplicate_label` | seq 4 | Three cards share an identical **"Add"** button (same text, same `res`): BBQ Rib Platter, Smoked Chicken Platter, and Grilled Vegetable Bowl. A bare `{ text: "Add" }` selector is ambiguous, and picking a sibling card's button adds the wrong item. |
| `disabled_control` | seq 4 | The first card, BBQ Rib Platter, is sold out: its **"Add"** (`index 0`) is visible but `enabled: false` and is rejected. The target item's **"Add"** is the enabled one. |
| `price_parsing` | seq 5 | Checkout shows distractors before the real rows: `Was $18.50` (crossed-out promo), `You save $4.00â€¦`, and `$14.50 each` (unit price). The true total must be read from the semantic total row and cross-checked as subtotal + delivery + service + tip = total (`$14.50 + $2.50 + $1.00 + $2.00 = $20.00`). |

## Agent approach (`solution.mjs`, zero dependencies)

- **Never cache refs across a state-changing tap.** Every tap resolves its
  target against a fresh `device.snapshot()`; on `StaleRefError` it re-resolves
  against `err.screen` and retries (max 2), instead of restarting the flow.
  `tapResolved()` also refuses to tap a disabled or non-clickable element and
  fails loudly if a tap is rejected or does not change state.
- **Dismiss overlays first**, by resource id (`promo_dismiss`), before touching
  the menu underneath.
- **Associate duplicate buttons geometrically.** The target card is found by an
  exact title match (no substring: "â€¦" titles must match exactly), and its
  "Add" button is the one whose bounds lie inside that card's bounds â€” never by
  list index. This survives the sold-out sibling and card reordering.
- **Paginate until the item appears** (max 4 pages), failing instead of guessing
  if the item is never offered.
- **Parse money by semantic resource id, in integer cents**, verify
  subtotal + delivery fee + service fee + tip = total, cross-check the quoted
  menu price against the checkout subtotal, and after ordering verify the
  charged total matches the checkout total before returning the summary.

## Shifted-ref test (`test.mjs`)

`test.mjs` contains its own simulated device (generational refs, modal
interception, disabled/ambiguous tap rejection) and:

1. Runs trap self-checks proving each declared trap fires on the base fixture
   (interception, upsell penalty, stale-ref throw, page-1 absence, ambiguous
   "Add", disabled index-0 rejection, wrong-item penalty, first-$ distractor).
2. Runs the agent on the base fixture, asserting the exact transitions
   `1->2->3->4->5->6`, no rejected/stale taps, no penalties, and the expected
   result (`$20.00` total, `ZB-28471`, 35 min).
3. Builds a shifted fixture: inserts extra banners on seq 3 and seq 4 (refs
   renumbered, target "Add" ref changes), swaps the target and sold-out cards
   so the target now renders first, and changes every dynamic value (item
   $16.25, fees $3.00/$1.25, tip $2.50, total $23.00, ETA 45 min, code
   `ZB-73190`). The agent must still pass with the new values â€” an
   index-based or first-price-based agent would fail one of the two runs.

The fixture-only fields in `screens.json` (`next`, `penalty`, `onModal`,
`group`, `modalOpen`) are routing metadata for the simulated device in
`test.mjs`; they are stripped from snapshots and never visible to the agent.

## Run it

```bash
node test.mjs
# from the repo root:
node challenges/custom-app-eval/validate.mjs challenges/submissions/DanielC34/custom-app-eval
```

GitHub handle: `DanielC34`
