# Northline: buy a step-free fare that arrives on time

## App and flow

- App: Northline (`com.example.northline`), a fictional transit trip planner.
- Goal: buy one fare from Maple Mall to Harbour Terminal that is step-free and arrives by 6:30 PM, then return the trip, total and ticket code.

## Failure modes modeled

1. `overlay_modal`: a service alert covers the departures on `seq 1` until it is dismissed.
2. `disabled_control`: the first departure is cancelled, so its `Select` is disabled.
3. `scroll_pagination`: nothing on page 1 qualifies. The agent has to open `Later departures`.
4. `duplicate_label`: every departure has an identical `Select` button.
5. `stale_ref`: live times refresh between reading page 2 and tapping it. The refs shift, and the departure that was the best choice is now late.
6. `price_parsing`: the review shows a day pass offer, an old price, a base fare, a credit and a fee beside the real total.

The live refresh is the main idea. Finding the same button again after the stale-ref error would buy a trip that misses the deadline. The agent has to choose again from the new times.

## Agent strategy

- Observe, decide, act: take a snapshot, choose one action, tap, and start over. A stale-ref error goes back to the top of the loop, so the choice is remade as well as the ref.
- Match each `Select` to its departure by checking which card's bounds contain it, not by its index.
- Before paying, check that the review shows the chosen trip and that fare, credit and fee add up to the total. If not, stop without paying.

Limit: the agent takes the best departure on the first page that has a valid one. It does not compare later pages.

## Shifted-ref run

`test.py` adds a banner to every screen, reverses the element order, renumbers all refs, and changes the arrival times, prices and ticket code. A different departure wins in that run. Two more tests check that the agent does not pay when no departure qualifies or when the total is wrong.

## AI assistance

I used AI tools to assist with the coding, then reviewed the code and tested it before submitting.

## Data

All names, times, prices and codes are fictional.
