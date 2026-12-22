# Decision Log

| # | Date | Decision | Why (with numbers) | Rejected | Owner | Status | Link |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-22 | Use DeskPulse (coworking booking) as the Track 2 scenario | Unclaimed across all 11 existing submissions; naturally models 4 traps across 5 screens (within the 4–6 screen target) | AutoCare (no natural pagination), HomeNode IoT (no natural `price_parsing`) | AndresCL | Accepted | [0001-deskpulse-coworking-scenario.md](0001-deskpulse-coworking-scenario.md) |
| 2 | 2026-12-22 | Enforce strict `SimulatedDevice` transitions and semantic-only selectors | Prevents false-positive passes; passes both base and shifted-ref (banner insertion + renumbered `e0..eN`) runs | Fixed `eN` refs, coordinate-based taps, auto-advancing mock | AndresCL | Accepted | [0002-semantic-selectors-and-strict-device.md](0002-semantic-selectors-and-strict-device.md) |
