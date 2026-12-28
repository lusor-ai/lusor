# Lusor Claude Plugin (Mobile App QA)

Claude Plugin Directory bundle for Lusor. Connects Claude via OAuth to Lusor's 9-tool Claude MCP endpoint ([https://mcp.lusor.ai/claude](https://mcp.lusor.ai/claude)) so developers can inspect and test their own iOS and Android apps on dedicated cloud test phones provisioned in their Lusor workspace.

## Tools exposed by the Claude MCP endpoint

- **Read-only test phone inspection:** `lusor_list_phones`, `lusor_get_phone`, `lusor_check_connection`, `lusor_screenshot`, `lusor_screen_state`, `lusor_map`.
- **Explicit step-by-step UI test action:** `lusor_phone_action` (single atomic UI action such as tap, fill, swipe, type, key, back, home, or launch app on the selected cloud test phone).
- **Documentation and public metadata helpers:** `lusor_docs` (official docs at [https://docs.lusor.ai](https://docs.lusor.ai), read-only, zero credits) and `lusor_web_search` (read-only public store and catalog metadata lookup).

## Scope, permissions, and data handling

- Claude only accesses cloud test phones inside the Lusor workspace you authorize via OAuth, and every device call targets the specific `phone_id` you select.
- Read-only inspection tools are annotated as read-only; `lusor_phone_action` is annotated as a write action and never runs without a targeted `phone_id`.
- When a mobile app view does not expose a native accessibility tree, `lusor_screen_state` may use Lusor, Inc.'s hosted AI vision service to identify visible UI elements and text from the screenshot on your cloud test phone.
- This endpoint never modifies Lusor workspace billing or pairs personal phones. UI actions sent via `lusor_phone_action` can trigger real in-app effects, so test checkout or payment flows only with sandbox accounts.

## Setup

1. Create or sign in to your Lusor account at [https://app.lusor.ai](https://app.lusor.ai) and provision a cloud test phone under [https://app.lusor.ai/phones](https://app.lusor.ai/phones).
2. Install this plugin in Claude and authorize [https://mcp.lusor.ai/claude](https://mcp.lusor.ai/claude) via OAuth.
3. Ask Claude to inspect a screen or run `/lusor:inspect-app`.

## Links

- Documentation: [https://docs.lusor.ai/connect/claude-directory](https://docs.lusor.ai/connect/claude-directory)
- Privacy policy: [https://lusor.ai/privacy](https://lusor.ai/privacy)
- Terms of service: [https://lusor.ai/terms](https://lusor.ai/terms)
- Support: [support@lusor.ai](mailto:support@lusor.ai)
