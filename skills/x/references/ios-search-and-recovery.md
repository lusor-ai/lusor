# iPhone signed-in search and recovery

Use this flow for read-only public searches and profile research on the native X app. Tested on a physical iPhone with the native iOS driver.

## Reach the search field

- If the Explore screen shows news or trends but no Search field, scroll up toward the top, then read the whole tree. The field may reappear as a search element labeled Search. An interactive-only snapshot can omit the control and list only Compose post.
- If the bottom navigation is visible on the screenshot but missing from the tree, do not treat an acknowledged tap as navigation success. Confirm the new screen by reading it. If neither a visible labeled control nor a verified tap reaches Explore, ask the person to open Search once. Do not route through an HTTPS URL and assume it opened the native app: that may open Safari instead.
- With Search visible, tap its fresh reference. Read again and identify the focused Search text element and the keyboard search button. Type the query into the focused field and submit it. Confirm a result tab and the actual query before reading posts.

## Search results and filters

- A date operator such as `since:2026-12-20` can become a Since date chip in the search bar. The remaining text may display curly quotation marks. Verify the text and date chip separately; the operator not appearing in the text field is not a reason to type the query again.
- Select Top, Latest or People by the label of the current button and verify the selected state. The order of element refs changes when People shows accounts and separate Follow buttons. Never reuse a ref from a different results tab. Results can load after the first snapshot and invalidate even a correctly selected tab ref. On a stale ref error, read again, reselect by label and retry once; then verify the selected state.
- Search result rows may be exposed as text rather than a button. A successful tap response does not prove a post thread opened. Read again before proceeding. Link cards can open an in-app web page rather than a thread. If the intended destination is the thread and a web page opens, use the current Back control and verify the original results are restored. Do not click Apply, Follow, reply or engagement controls during a read-only task.

## Open a public profile and return

1. Select People and confirm it is selected.
2. Read the tree. Tap the result text containing the intended public account name and handle, not its adjacent Follow button.
3. Verify the profile using its handle, bio or Website link. The profile header may load after the initial snapshot, changing refs and marking Back as occluded by Header photo.
4. Read again once the header is stable. If a tap returns a stale ref error, use the new snapshot and select Back again, never reuse the old generation. An occlusion annotation alone does not establish that Back is unusable; verify the actual result after tapping the fresh Back ref.
5. Confirm the previous People tab, search text and date chip are restored. If they are not, report the mismatch rather than claiming the return succeeded.

## Verification

For every navigation step, read after the action and check the expected app, screen and selected tab. Stop on an unexpected compose, follow, sign-in, sensitive-content or payment prompt rather than taking action on the person's behalf. Never disclose private account details from a snapshot or include them in evidence.
