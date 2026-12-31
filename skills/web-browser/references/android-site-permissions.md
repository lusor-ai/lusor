# Chrome on Android: site permissions

Use this on Android when a site asks for location, camera or notifications, when a button that needs one of them does nothing, or when the task asks to check, allow, block or reset what a site can use. Tested signed out on Chrome 124 (Android 15 emulator, English).

## Two switches must both be on
A site needs Chrome's permission for that site, and Chrome needs Android's permission for itself. Either one can be off while the other looks fine, so check both before you answer.

## Answering a prompt
- Chrome's prompt names the site and reads "wants to use your camera", "wants to use your device's location" or "wants to send you notifications", with Block and Allow. Ask the person before you tap Allow. Block is saved for the site, so ask about that too. To decide later, press Back once and check that the prompt is gone.
- After Allow, Android may show its own prompt, such as "Allow Chrome to take pictures and record video?". This one covers Chrome as a whole, so ask again unless the person already agreed to it. Choose the option they gave: "While using the app", "Only this time" or "Don’t allow".
- "Don’t allow" has a curly apostrophe. A straight one returns `not_found`. Tap it by ref.
- If Android's camera prompt is refused, Chrome can show "Chrome needs permission to access your camera for this site." with only a Continue button. To keep the refusal, press Back.
- If that message appears right after Allow with no Android prompt, or stays after you tap Continue, Android has stopped asking. Press Back and use the Android settings steps under "When a site's button does nothing".

## Checking a site
1. Open the site, open the menu at the top right and tap "Page info" (it has a description, not visible text).
2. Read the line under Permissions, such as "Location blocked" or "Location and camera allowed". No Permissions row means nothing is saved for this site. It does not mean that Android allows Chrome.
3. "Camera - Turned off in Android settings" means the site cannot use the camera, even though the next page still shows Camera as "Allowed" with its switch on. Report it as off.

To only check, stop there and press Back once. On the Permissions page a tap on a row's name flips its switch at once, with no confirmation.

## Changing one permission
- Open Page info > Permissions and tap the name of the one row the task asks for, such as "Camera". The switches have no names and share one resource ID, so don't target them by ID.
- Read the word under every row afterwards. Only the one you were asked to change should differ.
- "Reset permissions" clears every permission for the site. Use it only when the task asks for that.
- One Back closes the whole sheet, even from the Permissions page. A second Back can leave Chrome.

## When a site's button does nothing
A blocked permission shows no prompt and no message from Chrome. Don't keep tapping the button.

1. Check Page info. If the permission reads blocked, that is the cause. Tell the person, and turn it on only if they agree.
2. If the permission is not listed there, check Android: Settings > Apps > Chrome > Permissions. Settings may reopen on the page it last showed. After two refusals Android stops asking, and Chrome's own pages say nothing about it. Resetting the site does not help.
3. If the person agrees, open the permission there and choose the option they gave. Then return to the site and try again. Chrome still asks for the site itself.
