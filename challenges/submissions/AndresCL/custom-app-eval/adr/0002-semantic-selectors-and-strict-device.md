# ADR-0002: Enforce strict SimulatedDevice transitions and semantic-only selectors

Status: Accepted (2026-12-22)
Supersedes: none
Owner: AndresCL

## Context

A mobile-agent eval must prove that the agent does not rely on hardcoded `eN` refs, screen coordinates, or a permissive mock that advances regardless of the tapped element.

## Decision

We separated `SimulatedDevice` (strict state machine validating `modalOpen`, `clickable`, `enabled`, and expected transition) from `runDeskPulseBooking` (semantic resolution via `res`, `text`, and `desc`).

## Options considered

- **Hardcoded `eN` refs or array indices:** Rejected because shifted-ref mutations (inserting 1 banner shifts `e0..eN` by +1) would break the agent.
- **Permissive mock device:** Rejected because incorrect taps would silently advance screens, hiding agent bugs.

## Consequences

- Both base (`$44.00`, `DP-8492`) and shifted-ref (`$48.50`, `DP-9917`) runs pass deterministically with the exact same agent code.
- Negative guards (`overlay_modal`, `disabled_control`, `budget_exceeded`) fail explicitly with descriptive errors.

## Sources

- `challenges/submissions/AndresCL/custom-app-eval/solution.mjs`
- `challenges/submissions/AndresCL/custom-app-eval/test.mjs`
