# Audit Android permissions without changing them

Tested on English AOSP 15. Use the device's labels on other builds. Report only the requested app or group. Leave switches, radio buttons and reset controls untouched. If a runtime permission prompt, work profile challenge or confirmation appears, stop and ask. Never choose Allow or Deny to dismiss it.

## Recognize the screen

- Use a full tree to keep headings, summaries and checked states. Expect a handoff from Settings to Permission Controller. Verify the page by its content. The package also hosts permission prompts.
- Opening Settings can leave a previous detail in front. If it already names the requested app and permission, read it directly. Otherwise back out of known permission pages one at a time. If the launcher appears, reopen Settings once. Look for Apps and Search settings. Stop on an unexpected app or a repeated page.
- Find a unique row within the right group. After a scroll or stale reference, read again and reacquire by label. Stop scrolling when the same rows repeat. A successful tap only confirms dispatch. Check the destination before continuing.
- A bottom row can extend behind Android's taskbar. Scroll until a following row is visible. If a selector fails or the page stays put, let it settle and read again. Retry a navigation row once only if the original page and target are still clear. Never retry a switch or use guessed coordinates.

## One app's grant

Open Apps > All apps (or See all apps) > the app. Verify its name on App info, then open Permissions. Find the requested permission under Allowed or Not allowed. Open its row and verify the app name and permission heading together. Report the checked option, including any while-in-use limit. If selection is unclear, report the scope as unknown.

## Device microphone and app groups

1. Open Security & privacy. An alert can push Privacy controls below the fold. Scroll past the alert until Privacy dashboard appears below Privacy controls. Open Privacy controls and require Permission manager on the next page.
2. Read the switch in the Microphone access row. Camera access can share its resource ID. If the pairing is unclear, inspect a screenshot or report the switch as unknown.
3. Open Permission manager > Microphone, noting the allowed count beside Microphone first. If only the groups are needed and already on the app's microphone detail, use See all apps with this permission when present.
4. Keep all-time, while-in-use and denied groups separate. An empty first group does not mean every app is denied. Scroll for remaining entries and reconcile unique allowed apps with the count. Flag any mismatch. A grant cannot establish actual recording.

## Location and recent activity

In Location, read Use location separately from Recent access. Open App location permissions, find the app under its group and verify the checked option on its location detail. Report device state, grant and requested activity separately. Empty recent history does not establish denial.
