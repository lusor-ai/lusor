# Custom app eval notes — FreshBasket grocery substitution (`snowp26`)

## App and flow

- App: FreshBasket (`com.example.freshbasket`), a fictional grocery delivery app.
- Goal: the cart holds an out-of-stock "Oat Milk 1L". Dismiss the delivery-slot sheet, open substitutes, choose the first in-stock substitute, check out, and return `{"substitute", "order_code", "total_cents"}`.
- Base expected result: `{"substitute": "Barista Oat Drink 1L", "order_code": "FB-2291", "total_cents": 2418}`.

## Failure modes modeled

1. `overlay_modal` (seq 1): a "Delivery slots are filling fast" sheet covers the cart. "Find substitute" is visible but `blocked`, so tapping it is intercepted. "Reserve slot" is the upsell and goes nowhere. Only "Not now" (`sheet_dismiss`) advances.
2. `stale_ref` (seq 3 → 4): choosing a substitute adds a "Substitution applied" banner, which shifts the cart refs. A ref reused from an older `seq` raises `StaleRefError`, and `err.screen` carries the fresh screen.
3. `duplicate_label` (seq 3): three substitute rows each have an identical "Choose" button (`btn_choose_sub`).
4. `disabled_control` (seq 3): the first "Choose" (Valley Oat Drink, out of stock) is `enabled: false`. The third one is enabled but leads nowhere, so only the first *enabled* button is correct.
5. `price_parsing` (seq 5): "Was $6.49", "$0.32/100ml" and "You saved $1.00" sit above the real "Order total $24.18".

## Agent strategy (`solution.py`)

- Every tap takes a fresh `snapshot()` and resolves the target by resource id (`:id/<name>`) plus `enabled`. It never uses a cached `eN`.
- If a tap raises a stale-ref error (`err.code == "stale_ref"`), it re-resolves once against `err.screen`. A second failure, or a tap that returns `ok: False`, raises an error rather than being silently ignored.
- The sheet is dismissed only if `sheet_dismiss` is on screen.
- The substitute name comes from the `sub_title` in the same row (same top bound) as the chosen enabled button.
- The total is read only from `order_total` and parsed to integer cents (no float rounding). The code is read from `order_code`.
- A missing element raises `LookupError` naming the resource id.

## Tests (`test.py`)

`SimulatedDevice` is driven by the fixture: an element's `next` is the seq a tap moves to, and `blocked`, disabled, non-clickable or `next`-less taps fail with a reason. The test checks:

- base run: the expected result, the exact tap path (seq 1 `sheet_dismiss` → 2 `btn_find_sub` → 3 `btn_choose_sub` → 4 `btn_checkout`), ending on seq 5, and zero failed taps in `device.history`. The shifted run asserts the same path.
- shifted run (`build_shifted`): inserts a "Members save 5%" banner as `e1` on the substitutes and cart screens and renumbers every ref. On the substitutes screen, the base `e4` ("Choose") becomes a non-clickable title and `e3` becomes the disabled button, so hardcoded refs fail. It also changes the substitute to "Meadow Barista Oat 1L", the total to $31.07 and the code to FB-7730, and expects `{"substitute": "Meadow Barista Oat 1L", "order_code": "FB-7730", "total_cents": 3107}`.
- stale-ref self-check, recovery from one injected `StaleRefError`, and a `LookupError` when `order_total` is missing.

Exit status is 0 only if every check passes.

## Data anonymization

All app names, products, prices and order codes are fictional. There is no personal data.
