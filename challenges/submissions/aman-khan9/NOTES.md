# StayBook debugging notes (Track 1)

| Bug | Root cause | Fix |
| --- | --- | --- |
| 1. Wrong total | The starter took the first `$` on the checkout screen, which is the crossed-out $645, and set taxes to 0 | Read the subtotal and taxes from their own fields, require the expected wording ("total for 3 nights"), and add them |
| 2. Promo modal | Taps on `seq 1` went to controls covered by the sheet. The harness returns `ok: false` instead of throwing, so the starter did not notice | Tap "Not now" if the sheet is present, and treat every `ok: false` as an error |
| 3. Stale ref | The hotel ref was cached before the filter tap, which advances `seq` and moves the hotel from `e6` to `e5` | Look the hotel up after the filter is applied. If a ref is still stale, resolve it again on `err.screen`, up to 3 attempts, without restarting |
| 4. Two "Book" buttons | The first text match is the sold-out Standard Queen | Find the Deluxe King title, then the enabled Book button within that room's vertical bounds |

After confirming, the agent also checks that "Total charged" equals the total it computed at checkout, and reads the hotel and room from the confirmation screen instead of returning constants.

Verify with:

```bash
node challenges/mobile-agent-debug/check.mjs challenges/submissions/aman-khan9/solution.mjs
```

My Track 2 submission is in [`custom-app-eval/`](custom-app-eval/NOTES.md).
