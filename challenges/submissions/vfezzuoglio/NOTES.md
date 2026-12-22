# Mobile agent debug notes

Solution: `solution.mjs` (Node 18+, no dependencies)

## Bug 1: Wrong stay total

- **Cause:** The starter took the first dollar amount on the checkout screen, which is the crossed-out promo price.
- **Fix:** `parseDollars` finds the subtotal and the taxes by their `res` IDs (`room_subtotal` and `taxes_and_fees`). The total is the two added together. It throws an error if a price is missing instead of returning 0.

## Bug 2: Promo modal intercepts taps

- **Cause:** The StayBook Plus sheet was open on the first screen, so taps on the controls behind it were blocked.
- **Fix:** Tap "Not now" first, then take a new snapshot before looking for the filter.

## Bug 3: StaleRefError after the filter tap

- **Cause:** The hotel ref was saved before tapping "Free cancellation". That tap moves to a new screen and shifts the refs, so the saved ref was no longer valid.
- **Fix:** Take a new snapshot after the filter tap, find "Harborview Hotel" again, and tap it with the new `ref` and `seq`. The filter stays on and the flow does not restart.

## Bug 4: Two "Book" buttons

- **Cause:** The starter picked the first "Book" button, which belongs to the sold-out Standard Queen.
- **Fix:** Only match a "Book" button that is enabled, which selects the Deluxe King.

## Verification

`check.mjs` passes on both the default fixture ($606 total) and the shifted fixture ($708 total). Refs, prices, and the confirmation code are read from the screen, not hardcoded.
