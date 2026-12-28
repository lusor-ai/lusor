---
name: mobile-app-qa
description: Inspect and test your own iOS and Android mobile apps step by step on dedicated cloud test phones in your Lusor workspace using Lusor's 9-tool Claude MCP server.
---

# Lusor mobile app QA

Use the Lusor Claude MCP server (`https://mcp.lusor.ai/claude`) to inspect UI hierarchies, capture screenshots, verify app routes, and run explicit step-by-step QA checks on dedicated cloud test phones in the user's authorized Lusor workspace.

## Available tools (9)

### Read-only test device and route inspection

- `lusor_list_phones`: list cloud test phones in the signed-in Lusor workspace with their `phone_id` and online, busy, or idle state.
- `lusor_get_phone`: inspect one test phone's OS version, model, pause state, and control routes by `phone_id`.
- `lusor_check_connection`: verify whether a test phone is ready, busy, offline, paused, or booting (read-only; makes no changes).
- `lusor_screenshot`: capture a fresh screenshot of a test phone by `phone_id` (read-only; metered on cloud phones).
- `lusor_screen_state`: read visible UI elements with refs, text, labels, and resource IDs on a test phone by `phone_id` (read-only; metered). When a view does not expose a native accessibility tree, Lusor, Inc.'s hosted AI vision service may parse the screenshot into labeled UI elements.
- `lusor_map`: list indexed `app://` screen routes for mobile apps under test without launching the app on a phone (read-only; metered).

### Explicit step-by-step UI test action

- `lusor_phone_action`: perform one atomic UI test step on a selected `phone_id` (`tap`, `fill`, `swipe`, `type`, `key`, `back`, `home`, or `launch_app`).

### Documentation and public metadata helpers

- `lusor_docs`: search, list, or read official Lusor documentation on `https://docs.lusor.ai` (read-only; zero credits, touches no phones).
- `lusor_web_search`: secondary read-only public metadata helper across fixed structured sources (`app_store`, `play_store`, `youtube`, `tiktok`, `instagram`, `x`, `amazon`, `google_shopping`, `google_maps`; metered).

## Operating rules

1. Operate only on cloud test phones inside the user's signed-in Lusor workspace and only on explicit user requests to inspect or test their mobile apps.
2. Call `lusor_list_phones` first to confirm a valid `phone_id`. If no cloud test phone is provisioned, direct the user to `https://app.lusor.ai/phones`.
3. Inspect the current screen with `lusor_screen_state` or `lusor_screenshot` before calling `lusor_phone_action`.
4. Never blindly repeat `lusor_phone_action` after an uncertain outcome; re-read the screen first.
5. Pass only `app://` addresses to `lusor_map`.
6. On credit or plan limits, report the limit and dashboard link clearly without retrying automatically.
