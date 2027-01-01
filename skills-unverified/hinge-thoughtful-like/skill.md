# Hinge: Read a profile and send a thoughtful like

## Purpose
Read a Hinge home-screen profile fully, select one prompt or image, and send a personalized comment with a standard like. Never touch the rose icon.

## App
Hinge, package `co.hinge.app`.

## Workflow
1. Observe the current screen. If a comment is already open, continue from that state rather than repeating completed actions. If a different profile is displayed, ask before switching the pending workflow to it unless the user has already authorized a new profile.
2. Read the profile from top to bottom, scrolling through its prompts, images and details. Base the comment only on the current profile, never on details from a previous one.
3. Choose one prompt or image and tap its associated heart. Avoid the rose icon.
4. Compose a short, specific comment explaining what stood out. A relevant, open-ended question is appropriate. Don’t invent shared interests or personal experiences.
5. Focus the actual editable comment field, not its surrounding container. Enter the comment using supported text-input controls.
6. Read back the complete comment and confirm that it belongs to the selected profile and prompt or image.
7. Tap the heart to send the comment with the like. Confirm the send from the resulting screen. Don’t repeat a send merely to verify it.

## Text-entry troubleshooting
- If typing is refused, inspect the editable field and confirm that the correct node is targeted.
- A brief 300–500 ms delay after focusing was suggested in this conversation, but wasn’t verified to solve the error.
- Clipboard paste was also suggested, but wasn’t demonstrated to work. Use it only when supported.
- Character-by-character insertion was unavailable in the attempted workflow. Don’t simulate it with an input action that replaces existing text.
- Direct field typing was proposed for a later attempt, but that attempt ended when credits ran out. Treat it as untested, not a confirmed fix.
- Don’t send an empty like when comment entry fails. Report the blocker and ask the user how to proceed.
- Don’t recommend enabling Developer mode based only on this error. The conversation did not establish that it was required.

## Scope and stopping rules
- Use another profile only when the user authorizes it.
- Don’t send a pending comment for an earlier profile after the user changes the target.
- Never touch the rose or purchase anything.
- If execution stops because credits run out, report that the attempt started but could not finish. Don’t claim unconfirmed phone actions or a successful send.

## Completion report
State which profile and prompt or image received the comment, quote the comment if available, and confirm whether the like was sent. If blocked, distinguish completed reading and selection from pending entry and sending.

## Lessons from this conversation
No successful comment entry or sent like was confirmed. The text-entry suggestions remain troubleshooting options, not proven solutions.
