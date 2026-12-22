# StayBook mobile-agent-debug: notes

Verified locally with `python3 challenges/mobile-agent-debug/check.py challenges/submissions/Magamed-7/solution.py`: both the default and the shifted fixture pass.

## Bug 1: wrong stay total
**Root cause:** the starter returned the first `$` amount on the checkout screen, which is the crossed-out promo price ($645), and set taxes to 0.
**Fix:** read `room_subtotal` ("$540 total for 3 nights") and `taxes_and_fees` ("+ $66 taxes and fees") by their own resource ids and return `total = subtotal + taxes` ($606). Nights, hotel and room come from the screen text, so the shifted fixture ($630 + $78 = $708) works too.

## Bug 2: promo modal intercepts taps
**Root cause:** on seq 1 the StayBook Plus sheet is open and swallows taps on the search controls.
**Fix:** if `promo_dismiss` ("Not now") exists, tap it first. `promo_accept` ("Join Plus") is never touched.

## Bug 3: StaleRefError after the filter chip
**Root cause:** the starter cached the hotel ref from seq 2; tapping "Free cancellation" moves to seq 3 and shifts refs (Harborview Hotel e6 becomes e5).
**Fix:** no ref is reused across a state change. After every transition the agent takes a fresh `snapshot()`, resolves the target against that screen, and taps with the matching `seq`. `_tap_resolved` also catches `stale_ref`, takes `err.screen`, resolves again and retries (max 3 times), so the flow is never restarted and the active filter is never cleared.

## Bug 4: two "Book" buttons
**Root cause:** the starter took the first element with text "Book". On seq 4 that is the disabled sold-out "Standard Queen" button.
**Fix:** select `btn_book` with `enabled == True`. The room name is read from the nearest `room_title` above that button instead of being hardcoded.

## Why it survives the shifted fixture
Elements are found by resource id (and text where needed), never by hardcoded ref or index, and all values are parsed from the screens.
