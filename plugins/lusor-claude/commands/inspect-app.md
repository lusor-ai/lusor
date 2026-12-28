---
name: inspect-app
description: Inspect UI hierarchy and screenshot of your mobile app on a Lusor cloud test phone
argument-hint: <phone_id or app screen to inspect>
disable-model-invocation: true
---

# Inspect mobile app screen on Lusor

Request: $ARGUMENTS

Follow the `mobile-app-qa` skill (`skills/mobile-app-qa/SKILL.md`):

1. Call `lusor_list_phones` to confirm the target cloud test phone's `phone_id` and online status (or verify the supplied `phone_id` with `lusor_get_phone` / `lusor_check_connection`).
2. Call `lusor_screen_state` and `lusor_screenshot` on that `phone_id` to inspect the visible UI hierarchy, labels, resource IDs, and layout.
3. Summarize the visible elements and any UI or accessibility issues found. Do not invoke `lusor_phone_action` unless the user explicitly asks to perform a test step.
