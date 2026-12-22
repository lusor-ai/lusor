# StayBook mobile-agent debug — notes (`techifydev1`)

## Strategy

Every tap is resolved against a **fresh `device.snapshot()`** using stable `res` IDs and visible text (plus `enabled`/`clickable` state) rather than cached generational refs. `tapResolved` taps with `{ ref, seq }` from that snapshot and, if `StaleRefError` (`code === "stale_ref"`) is ever thrown, re-resolves from `err.screen` and retries the same step — it never restarts the flow or clears the active filter. Non-throwing tap rejections (`{ ok: false, reason }`) are surfaced immediately so failures are diagnosable from a single trace.

## Root causes and fixes

1. **Promo modal intercepted taps (seq 1).** `modalOpen: true` causes any tap other than `com.staybook.app:id/promo_dismiss` to be rejected with `intercepted: true`; the tempting `"Join Plus"` button (`promo_accept`) is an upsell trap. Fix: detect `promo_dismiss` on the initial screen and tap `"Not now"` first, advancing `1->2` before touching any search controls.
2. **Stale generational ref after filter chip (seq 2 -> 3).** Tapping `chip_free_cancel` advances `seq` and shifts refs (`Harborview Hotel` moves `e6 -> e5`). Reusing the cached `{ ref: "e6", seq: 2 }` throws `StaleRefError`. Fix: re-snapshot after each state-changing tap and re-resolve `hotel_card_title` with `text: "Harborview Hotel"`. Do not tap `chip_free_cancel` or `chip_clear_filters` on seq 3.
3. **Duplicate `"Book"` labels with a disabled option (seq 4).** Two `btn_book` elements exist: index 0 (`Standard Queen`, `enabled: false`, sold out) and index 1 (`Deluxe King`, `enabled: true`). The starter picked the first match. Fix: filter candidates by `enabled: true` and `clickable: true` before tapping.
4. **Wrong dollar figure on checkout (seq 5).** `parseFirstDollarAmount` returned `$9.99` / the crossed-out promo price (`$645`) instead of the stay cost. Fix: read `room_subtotal` (`$540 total for 3 nights`) and `taxes_and_fees` (`+ $66 taxes and fees`) by resource ID, derive `totalUsd = roomSubtotalUsd + taxesUsd`, and extract hotel, room, nights, and confirmation code from the confirmed screen by resource ID.

## Verification and generalization

`node challenges/mobile-agent-debug/check.mjs challenges/submissions/techifydev1/solution.mjs` passes both fixtures (`ALL CHECKS PASSED`): the default `$540 + $66 = $606` / `SB-84920` run and the shifted run that inserts an element into seq 3 (renumbering all `e0..eN` refs) and changes prices to `$630 + $78 = $708` / `SB-91042`. Because no ref, array index, or numeric value is hardcoded, the same resolver works on both.
