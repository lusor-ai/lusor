---
name: vlc
description: Operate VLC for Android (org.videolan.vlc) with phone-cli. Use to browse storage, find and play local video, pause, seek, or reach VLC settings.
---

# VLC for Android

Explored on a Realme Android phone, 720x1600 portrait screenshots. Coordinates are specific to this screen; verify with a screenshot.

## Launch
`npx -y phone-cli -d <DEVICE_ID> open org.videolan.vlc`

## Bottom navigation (y=1458)
| Tab | x | Observed |
|---|---|---|
| Video | 70 | Videos / Playlists sub-tabs |
| Audio | 214 | Artists, Albums, Tracks, Genres |
| Browse | 359 | Favorites, Storages, Local Network |
| Playlists | 503 | Empty-state message |
| More | 647 | Settings, About, Streams (New stream) |

Video and Audio showed "No media files found" although Browse had video files. Use Browse to reach files.

## Browse files
- Internal memory card: (151,650).
- Folder toolbar: close (56,120), search (496,120), favorite heart (592,120), overflow (676,120).
- Overflow: Display settings, Incognito mode, Scan this folder, Add to playlist, Refresh.
- Display settings: grid view, only multimedia files, hidden files, playback action, sort by name / file name.
- Camera videos: Internal memory > DCIM > Camera. Sort File name Z→A to put `VID_` files above `IMG_` files.
- A file's options sheet shows Play, Insert next, Rename, Delete.

## Play a video
1. Tap the file row. The player was landscape (1600x720) for a portrait clip.
2. A finished video returns to the list, and its thumbnail shows a check mark.

## Player controls (landscape)
Tap the video, e.g. (300,360), to show controls. They hide quickly.

| Control | Point |
|---|---|
| Play/Pause | 784,672 |
| Seek bar | x 120–1448, y 596 (tap to jump) |
| Subtitles icon | 144,672 |
| Rotate icon | 256,672 |
| Aspect ratio icon | 1312,672 |
| More (⋯) | 1424,672 |

More menu: Lock, Sleep timer, Playback speed, Jump to Time, Equalizer, Play as audio, Pop-Up player.

## Search
In a folder, tap (496,120) and type part of the file name. The list filtered to the matching file.

## Settings (More > Settings at 188,272)
- Media library folders, Auto rescan
- Background/PiP mode, Hardware acceleration, Video screen orientation
- Network stream action, Permissions, Playback history
- Extra: Interface, Video, Subtitles, Audio, Equalizer, Casting, Parental control, Remote access, Android Auto, Advanced

## Automation problems
- `read`/`snapshot` can fail with `could not get idle state`. Use `screenshot` and coordinate taps.
- `screenshot` can fail once with a handshake protocol error. Retry.
- Separate commands can be too slow for player controls. Chain them in one call:
  `adb shell "input tap 300 360; sleep 1; input tap 784 672; sleep 1; screencap -p /sdcard/s.png" && adb pull /sdcard/s.png && adb kill-server`
- `adb kill-server` releases USB for phone-cli.

## Safety
- Do not tap Delete or Rename without the user's explicit request.
- File lists may contain private names; do not copy them into reports.

## Not tested
Playlist creation, audio playback, network streams, subtitles, casting, and the individual More-menu and Settings options.
