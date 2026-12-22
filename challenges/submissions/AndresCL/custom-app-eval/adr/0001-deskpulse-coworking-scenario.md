# ADR-0001: Use DeskPulse coworking booking as Track 2 scenario

Status: Accepted (2026-12-22)
Supersedes: none
Owner: AndresCL

## Context

Track 2 (`custom-app-eval`) requires an original offline mobile-agent scenario with 4 to 6 screens and at least 2 distinct failure modes, avoiding duplication with 11 existing submissions in `challenges/submissions/`.

## Decision

We chose **DeskPulse** (`com.example.deskpulse`), a 5-screen coworking space booking flow modeling 4 traps (`overlay_modal`, `disabled_control`, `duplicate_label`, `price_parsing`).

## Options considered

- **AutoCare (vehicle maintenance):** Rejected because service selection lacked natural list/price complexity compared to coworking.
- **HomeNode (IoT device setup):** Rejected because it lacked a natural `price_parsing` trap with distractor rates and totals.

## Consequences

- Zero overlap with existing submissions.
- All 4 traps fit the domain naturally without artificial complexity.
- Easy to mutate in `test.mjs` by inserting a promotional banner and changing room names, totals, and confirmation codes.

## Sources

- `challenges/custom-app-eval/README.md`
- `challenges/submissions/` (11 existing Track 2 folders inspected on 2026-12-22)
