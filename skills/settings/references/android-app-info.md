# Inspect one app in Android Settings

Use this flow for a read-only privacy, space or alert check. Confirm which app and profile the user means. If personal and work copies share a label, ask which one to inspect before continuing.

## Find the correct app

Open Settings and choose Apps. Prefer the complete app list when the recent list does not show the requested app. Match the app name on App info before following a detail row. If the title changes unexpectedly, read again and return to the last confirmed page. Never reuse a reference from a previous screen.

## Answer the user's question

- For camera access, inspect Permissions and open Camera. Read the selected option. An app listed as allowed may have access only while in use. Leave the radio buttons alone.
- For space, distinguish app size, user data and cache. Report the displayed total separately. Do not press either clear button. Ask for explicit confirmation before making any change outside this audit.
- For alerts, read the master control separately from individual categories. If the master control is off, explain why an enabled category alone cannot establish delivery. Leave the switches untouched.

Report only the requested values. Omit unrelated apps and account details. Stop at any authentication or administrator prompt.

## Pixel-style Android 14 route with phone-cli

On a known English layout, open com.android.settings and select Apps by its exact text. Read the list. When Chrome appears under Recently opened apps, select Chrome by its exact text and verify Chrome and App info together. Use exact row labels for Permissions, Storage & cache or Notifications. Screen time, unused-app counts and permission summaries can load late and invalidate a snapshot even when the target stays put. On stale_ref, read again and match the label in context.

Permissions can switch to com.google.android.permissioncontroller. Check App permissions and Chrome before tapping Camera. An empty tree during this transition or on Storage is inconclusive. Read again up to twice before reporting a blocker. For notifications confirm Off against the denial message. Do not enable alerts to expose categories.
