# Agent Guidelines — DeskPulse (`AndresCL`)

## Engineering & Architecture Rules

- **SOLID principles**: Keep classes and functions single-purpose (`SimulatedDevice` for state/guards, `runDeskPulseBooking` for agent flow, pure helpers for parsing and semantic lookup).
- **Small files & functions**: Avoid monolithic files; split responsibilities cleanly.
- **Zero external dependencies**: Use Node.js 18+ ESM and standard library (`node:*`) only.
- **Centralized dates**: Any date or timestamp usage must be centralized in a single constant or helper.
- **No hardcoded UI refs**: Never select elements by `e0..eN` or fixed array indices; always resolve by semantic attributes (`res`, `text`, `desc`, `clickable`, `enabled`).

## Architecture Decision Records (ADRs)

- Whenever a design or architecture decision is finalized, record a concise ADR in `adr/` and add a row to `adr/README.md`.
- Each ADR must capture: **what we chose**, **what we rejected**, and **why** (with exact numbers/units, never vague claims).
- Accepted ADRs are immutable; if a decision changes, create a new ADR that supersedes the previous one.
