# Custom App Eval Notes — CloudGPU Console

## App and Flow
- **App:** `CloudGPU Console` (Android GPU cluster provisioning workflow)
- **Goal:** Dismiss the first-run promotional credit bottom sheet, filter the instance catalog to `H100-80GB`, select the filtered compute node, and confirm the provisioned cluster ID (`Cluster GPU-9041`) and hourly rate (`$2.45/hr`).

## Failure Modes Modeled
1. `overlay_modal`: Screen 1 (`quota_promo_modal`) renders a blocking sheet (`modalOpen: true`) above the catalog; naive agents tap the partially visible `H100-80GB` chip (`e3`) instead of dismissing `promo_dismiss` (`e2`).
2. `duplicate_label`: Screen 2 (`cluster_catalog`) intentionally exposes two clickable elements with identical text `"H100-80GB"`—the filter chip (`e1`, `id/chip_h100`) and the catalog card (`e3`, `id/node_title`).
3. `price_parsing`: Hourly rates appear in compound string formats (`"$2.45/hr"` on catalog cards vs. `"Rate: $2.45/hr"` on confirmation) requiring structured regex currency extraction and cross-screen rate reconciliation.

## Agent Guardrails
- Always inspect `modalOpen` and resolve `promo_dismiss` before interacting with underlying catalog controls.
- Disambiguate duplicate text labels using Android resource ID suffixes (`/chip_h100` vs. `/node_title`) and active chip state (`"(active)"`).
- Parse currency values via `parse_hourly_rate()` and assert exact rate parity between selection and terminal confirmation.

