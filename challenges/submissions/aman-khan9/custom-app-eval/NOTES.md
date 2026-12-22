# PillPoint: refill the right prescription

## App and flow

PillPoint (`com.example.pillpoint`) is a fictional pharmacy app. The task: refill **Lorvastin, 20 mg tablet**, for pickup at **Cedar Lane**, pay at most **$15.00**, do not join Auto-Refill, and return the total, ready time and confirmation code.

Six screens: prescription list under an Auto-Refill sheet, list page 1, list page 2, pharmacy picker, review, confirmed.

I chose this flow because the mistakes are quiet. The wrong strength, or the extended-release version of the same drug, goes all the way to a normal "Refill requested" screen.

## Failure modes

| Trap | Where | What a careless agent does |
| --- | --- | --- |
| `overlay_modal` | seq 1 | Taps the covered list, or clears the sheet with "Turn on for all" |
| `disabled_control` | seq 2, 3, 4 | Finds the right drug and strength, but on an expired prescription, then settles for the enabled 10 mg one |
| `scroll_pagination` | seq 2 to 3 | Never sees the active 20 mg prescription, which is only on page 2 |
| `duplicate_label` | seq 1 to 4 | Taps the first "Refill" or "Select". "Lorvastin XR" and "Cedar Lane Express" also beat substring matching |
| `price_parsing` | seq 5 | Reads the retail price, savings, fee or per-tablet price instead of $13.75 |
| `stale_ref` | every transition | Reuses a ref after the sheet closes, the list scrolls or the screen redraws |

## Agent strategy

- Buttons are matched to their card by bounds, then by exact medication and strength (or pharmacy name). Two enabled matches stop the run.
- Each tap uses a ref from the snapshot just before it. After a stale-ref error the tap never landed, so the agent retries, and it repeats the checks on the new screen as well as the lookup. A price that rises just before Submit is therefore caught.
- Before Submit, the review must match the goal, retail + savings + fee must equal the total, and the total must be within the cap. Money is integer cents.
- If anything does not match, the agent stops with a reason. It never picks a "close enough" medication.

## Tests

`node test.mjs` runs:

- **Base:** the fixture as is, with the exact result and tap path.
- **Shifted refs:** a banner is inserted on every screen, element order is reversed, refs are renumbered, and the drug, strengths, pharmacy, prices, ready time and code all change. The test asserts that every tapped ref differs from the base run.
- **Control:** a first-match agent submits the 10 mg refill to the wrong pharmacy with no device error, which shows the fixture catches real mistakes.
- **Recovery:** every screen redraws once under the agent's tap, and the refill is still submitted exactly once.
- **Refusals:** price rises before Submit, only an expired prescription left, pharmacy out of stock, and a total that does not add up. Nothing is submitted in any of them.

The simulated device lives in `test.mjs`. It carries wrong choices through to the review and confirmation screens instead of raising an error that gives the answer away.

## Limits

The agent relies on resource IDs and card bounds, so an app without stable IDs would need another way to find fields. A lost reply after Submit is not modeled: such an error would propagate, and the agent would not tap again.

## Data

The app, medications, pharmacies, prices and codes are invented. There is no personal data.
