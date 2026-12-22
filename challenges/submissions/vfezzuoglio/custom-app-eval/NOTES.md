# Custom app eval notes

## App and flow

- App: SlabMarket (`com.example.slabmarket`), a fictional trading card marketplace
- Goal: Buy Ember Drake #12 in Grade 9, but only if the total with shipping is under $150. Return the total and the order code.

## Failure modes modeled

1. `overlay_modal`: On `seq 1`, a Pro trial sheet blocks taps until "Maybe later" is tapped.
2. `stale_ref`: Tapping "Graded" on `seq 2` changes the results, so Ember Drake #12 moves from `e4` to `e3` on `seq 3`. Reusing the old ref throws a stale-ref error.
3. `duplicate_label`: On `seq 4`, three listings have a button labeled "Buy". The cheapest one is Grade 8, which is the wrong card.
4. `disabled_control`: One of the two Grade 9 listings is sold, so its "Buy" button is disabled.
5. `price_parsing`: On `seq 5`, the crossed-out price, item price, and shipping cost appear beside the real total.

## Agent approach

- Take a new snapshot before every tap, so a ref is never reused after the screen changes.
- Pick the "Buy" button by its text, the grade in its description, and whether it is enabled.
- Read the total by its `res` ID instead of taking the first dollar amount on screen.
- Check the total before tapping "Place order". At $150 or more, stop at checkout and return `purchased: false`.

## Tests

`test.mjs` runs the agent three times:

1. **Base fixture:** buys the card for $132.50.
2. **Shifted refs:** adds a banner to the top of `seq 2` to `seq 5`, which moves every ref on those screens, and changes the prices and order code. Buys the card for $138.00.
3. **Over budget:** the item costs $144.00, but shipping brings the total to $153.50. The agent must stop without placing the order.

Each run also fails if the agent taps a blocked, disabled, or wrong control.

## Data

All names, prices, and order codes are fictional.
