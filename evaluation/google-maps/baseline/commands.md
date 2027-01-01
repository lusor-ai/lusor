# Redacted command log

Outputs are selected excerpts rather than full device or UI dumps. Shell
`real` times include npx startup; the timing commands were run as shown.
Device identifier below is the emulator's local ADB identifier, not a
physical device serial.

## Setup

```text
$ time npx --no-install phone-cli devices --json
npm ERR! npx canceled due to missing packages and no YES option
real 0m1.423s
exit 1

$ time npx -y phone-cli@0.7.6 devices --json
devices: no Android device detected
real 0m29.928s
exit 0

$ time adb devices -l
List of devices attached
real 0m0.214s
exit 0

$ time npx -y phone-cli@0.7.6 doctor android --json
android.devices: adb is installed, but no Android devices are connected
android.direct_adb_key_permissions: warning
real 0m1.705s
exit 1

$ ~/Library/Android/sdk/emulator/emulator -list-avds
Pixel_9_Pro_XL_API_35

$ ~/Library/Android/sdk/emulator/emulator -avd Pixel_9_Pro_XL_API_35 -no-snapshot-save
started in background

$ adb wait-for-device; adb shell getprop sys.boot_completed; adb devices -l
emulator-5554 device

$ for i in {1..60}; do if [ "$(adb -s emulator-5554 shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; then echo 'Android boot complete'; exit 0; fi; sleep 2; done; echo 'Android boot did not complete within 120 seconds'; exit 1
Android boot complete

$ adb -s emulator-5554 shell pm list packages | grep -E 'com.google.android.apps.maps|com.google.android.youtube|com.android.chrome|com.android.settings'
package:com.google.android.apps.maps
other installed package names omitted

$ time npx -y phone-cli@0.7.6 devices --json
Android emulator-5554: ready, transport emulator
real 0m5.327s
exit 0

$ adb -s emulator-5554 shell getprop ro.build.version.release; adb -s emulator-5554 shell dumpsys package com.google.android.apps.maps | grep -m 1 versionName
15
versionName=26.45.00.1011720968
```

## Task 1: Launch and identify

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 open com.google.android.apps.maps
ok: opened com.google.android.apps.maps
real 0m5.507s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=1 app=com.google.android.apps.maps
[e85] input "Search here"
[e93] view "Sign in"
[e103] view "Explore" selected
real 0m6.754s
exit 0
```

## Task 2: Search for a public landmark

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e85 --seq 1
ok: tapped e85
real 0m1.974s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=2 app=com.google.android.apps.maps
[e30] view "Tired of typing?"
[e51] input "com.google.android.apps.maps:id/search_omnibox_edit_text" [focused]
real 0m1.747s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 type 'Eiffel Tower' --ref e51 --seq 2 --submit
ok: typed into e51
real 0m2.023s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=3 app=com.google.android.apps.maps
[e55] button "Directions to Eiffel Tower, Av. Gustave Eiffel"
[e129] input "Eiffel Tower"
real 0m1.902s
exit 0
```

## Unexpected transition and recovery

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=4 app=com.google.android.apps.nexuslauncher
real 0m1.861s
exit 0

$ adb -s emulator-5554 logcat -b crash -d -t 150 | grep -E 'FATAL EXCEPTION|Process:|Exception|com.google.android.apps.maps'
no matching lines
exit 1

$ time npx -y phone-cli@0.7.6 --device emulator-5554 open com.google.android.apps.maps
ok: opened com.google.android.apps.maps
real 0m4.464s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=5 app=com.google.android.apps.maps
[e16] view "Layers" [occluded by e17]
[e17] checkbox
[e112] input "Search here"
[e138] view "Explore" selected
real 0m2.770s
exit 0
```

## Task 3: Inspect layers without changing them

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e17 --seq 5
ok: tapped e17
real 0m2.431s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=6 app=com.google.android.apps.maps
[e13] view "Close menu"
[e18] checkbox "Default" checked
[e23] checkbox "Satellite"
[e28] checkbox "Terrain"
[e42] checkbox "Traffic"
real 0m2.385s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e13 --seq 6
ok: tapped e13
real 0m4.537s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=7 app=com.google.android.apps.maps
[e130] button "Coffee"
[e138] view "Explore" selected
real 0m2.567s
exit 0
```

## Task 4: Explore a public category and return

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e130 --seq 7
ok: tapped e130
real 0m2.637s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=8 app=com.google.android.apps.maps
[e26] view "Coffee"
[e31] button "Close"
[e36] button "More filters"
[e40] button "Open now"
[e64] view "Sponsored"
real 0m3.064s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e31 --seq 8
ok: tapped e31
real 0m2.560s
exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=9 app=com.google.android.apps.maps
[e112] input "Search here"
[e138] view "Explore" selected
real 0m3.979s
exit 0
```
