---
name: vlc
description: Control the VLC for Android video player, including playback speed, jump to an exact time, equalizer presets, the sleep timer, repeat, aspect ratio and media information. Use when a video is open in VLC and the task is to change how it plays, confirm a setting took effect, or read its codec and resolution.
keywords: [vlc, video player, playback speed, jump to time, equalizer, preset, sleep timer, repeat, aspect ratio, codec, resolution]
platform: android
app_package: org.videolan.vlc
author: BennyPerumalla
---

# VLC

## Work in short paths
- The labels below are stable. Tap them one after another without a snapshot between them, and take one snapshot at the end of the path to check the result.
- Icons have no visible text. Match "advanced options", "Repeat none", "Repeat single", the keypad's "Clear" and the player view by description. Match everything else by text.
- PLAYER means: if the controls are hidden, tap the view described as "Video player. Tap to show controls. Tap the back button to hide them". They hide after a few seconds and whenever a sheet closes. That tap hides controls that are showing, so do not repeat it blindly.
- MENU means: PLAYER, then tap "advanced options". It lists Lock, Sleep timer, Playback speed, Jump to Time, Equalizer, Play as audio, Pop-Up player, Repeat mode and Video information.
- A sheet that ends in OK closes itself. Playback speed and Equalizer stay open after a choice: press the system Back key once (`press back` in phone-cli).
- In landscape the end of a sheet is below the visible area and missing from the snapshot. Swipe up inside the sheet to reach it.
- `[occluded by eN]` on the player controls is a false alarm in phone-cli 0.7.6. Tap them anyway.

## Paths
- Speed: MENU, "Playback speed", then 0.8, 1.0, 1.25, 1.5 or 2.0. Keep THIS VIDEO selected unless the user asked for every video. VLC keeps the speed when that video is opened again.
- Exact time: MENU, "Jump to Time", type on the keypad, "OK". Digits fill from the right as minutes and seconds: 3 then ":00" is `3m 00s`.
- Sleep timer: MENU, "Sleep timer", type hours and minutes, swipe up, "OK". Digits fill from the right: 4 then 5 is `45m`, 1 then ":30" is `1h 30m`. Clear removes one digit per tap.
- Cancel the timer: MENU, "Sleep timer", swipe up, "REMOVE CURRENT". The button is there even when no timer is set, and the sheet never shows the running value.
- Equalizer: MENU, "Equalizer", turn on the "Enable" switch, then tap the preset's radio button. While Enable is off, a tap on a preset reports success and changes nothing.
- Presets run Flat, Classical, Club, Dance, Full bass, Full bass and treble, Full treble, Headphones, Large Hall, Live, Party, Pop, Reggae, Rock, Ska, Soft, Soft rock, Techno. Only the ones on screen can be tapped. Swipe left along the preset row, using its bounds from a snapshot; two long swipes reach Rock. A general scroll right closes the sheet.
- Repeat: MENU, then tap the item described as "Repeat none" (its visible text is "Repeat mode"). The menu stays open and the same item now reads "Repeat single".
- Codec, resolution and frame rate: MENU, "Video information". One snapshot has all of it.
- Aspect ratio changes on every tap and VLC remembers it. Do not tap it to test the controls.

## What proves it worked
A tap that reports success is not proof. One snapshot of the player with controls showing proves several settings at once:
- Speed: a chip such as `1.50x`. No chip means 1.00x.
- Sleep timer: a chip with the end time. No chip means no timer.
- Position: the elapsed time text. After a jump on a paused video the seek bar description can still give the old position.
- Paused: the button reads "Play".

For the equalizer, check in its sheet that Enable and the preset are checked. The sliders can read as disabled even when it is on.

## Ask first
- The equalizer button labeled "Save" is a trash can that deletes the preset. The first of the two "Settings" buttons adds one. Ask the user before deleting, adding or editing a preset.
- Ask before using ALL VIDEOS, deleting or sharing media, or changing VLC settings. If VLC asks for media or storage access, stop and ask.
- The library tabs (Video, Audio, Browse, Playlists, More) list personal media. Open only what the user named and do not repeat other titles.

Report the exact value VLC shows.
