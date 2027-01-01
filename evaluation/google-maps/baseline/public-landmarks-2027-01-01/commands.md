# Redacted command and action log

The output excerpts below omit unrelated UI nodes, search suggestions,
account-related identifiers, and machine-identifying information. Times are
the shell `real` values; every timed command includes npx startup.

## Setup

```text
$ npx -y phone-cli@0.7.6 devices --json
No ready Android device listed.

$ ~/Library/Android/sdk/emulator/emulator -avd Pixel_9_Pro_XL_API_35 -no-snapshot-save
Started in background.

$ adb wait-for-device; for i in {1..60}; do if [ "$(adb -s emulator-5554 shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; then echo 'Android boot complete'; exit 0; fi; sleep 2; done; echo 'Android boot did not complete'; exit 1
Android boot complete

$ npx -y phone-cli@0.7.6 devices --json
Android emulator-5554: ready, transport emulator, model sdk_gphone64_arm64.

$ adb -s emulator-5554 shell getprop ro.build.version.release; adb -s emulator-5554 shell dumpsys package com.google.android.apps.maps | grep -m 1 versionName
15
versionName=26.45.00.1011720968
```

## 1. Launch and identify

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 open com.google.android.apps.maps
ok: opened com.google.android.apps.maps
real 0m2.451s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=10 app=com.google.android.apps.maps
[e93] input "Search here"
[e101] view "Sign in"
[e119] view "Explore" selected
real 0m2.438s; exit 0
```

## 2. Search India Gate

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e93 --seq 10
error [stale_ref]: screen changed; current snapshot seq is 11
Fresh screen: [e90] input "Search here"
real 0m2.029s; exit 1

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e90 --seq 11
ok: tapped e90
real 0m1.905s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=12 app=com.google.android.apps.maps
[e98] input "com.google.android.apps.maps:id/search_omnibox_edit_text" [focused]
Search suggestions omitted.
real 0m1.906s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 type 'India Gate, New Delhi' --ref e98 --seq 12 --submit
ok: typed into e98
real 0m2.474s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=13 app=com.google.android.apps.maps
[e36] text "India Gate" [occluded by e92]
[e43] text "4.6 stars (287,616)"
[e47] text "Monument"
[e51] text "Open now"
[e55] button "Directions to India Gate, Kartavya Path"
real 0m2.553s; exit 0
```

## 3. Inspect destination details

The search directly opened the place page; no separate result-card tap was
needed. The preceding snapshot contains the observed rating, category and
status.

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 swipe up
ok: swiped up
real 0m2.811s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=14 app=com.google.android.apps.maps
[e65] text "Overview" selected
[e71] text "Reviews"
[e131] text "India Gate" [occluded by e176]
[e151] button "Directions to India Gate, Kartavya Path"
[e178] button "com.google.android.apps.maps:id/search_omnibox_text_clear"
real 0m2.280s; exit 0
```

## 4. Return and search Bengaluru Palace

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e178 --seq 14
ok: tapped e178
real 0m2.327s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=15 app=com.google.android.apps.maps
[e119] input "Search here"
[e145] view "Explore" selected
real 0m2.430s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e119 --seq 15
ok: tapped e119
real 0m2.642s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=16 app=com.google.android.apps.maps
[e110] input "com.google.android.apps.maps:id/search_omnibox_edit_text" [focused]
Search suggestions omitted.
real 0m2.006s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 type 'Bengaluru Palace, Bengaluru' --ref e110 --seq 16 --submit
error [stale_ref]: screen changed; current snapshot seq is 17
Fresh screen: [e89] input "com.google.android.apps.maps:id/search_omnibox_edit_text" [focused]
Search suggestions omitted.
real 0m1.993s; exit 1

$ time npx -y phone-cli@0.7.6 --device emulator-5554 type 'Bengaluru Palace, Bengaluru' --ref e89 --seq 17 --submit
ok: typed into e89
real 0m4.107s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=18 app=com.google.android.apps.maps
[e36] text "Bengaluru Palace" [occluded by e92]
[e43] text "4.1 stars (101,830)" [occluded by e92]
[e47] text "Historical place museum"
[e51] text "Closed · Holiday hours may vary"
[e55] button "Directions to Bengaluru Palace"
real 0m2.169s; exit 0
```

## 5. Request and inspect route preview

```text
$ time npx -y phone-cli@0.7.6 --device emulator-5554 open 'https://www.google.com/maps/dir/?api=1&origin=India+Gate%2C+New+Delhi&destination=Bengaluru+Palace%2C+Bengaluru&travelmode=driving'
ok: opened route URL
real 0m2.681s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=19 app=com.google.android.apps.maps
[e65] view "Driving mode: 1 day 12 hours" selected
[e96] text "1 d 12 hr"
[e97] text "(2,118 km)"
[e101] view "Tolls"
[e131] text "India Gate"
[e138] text "Bengaluru Palace"
[e157] button "Preview"
real 0m2.961s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e157 --seq 19
error [stale_ref]: screen changed; current snapshot seq is 20
Fresh screen: app=com.google.android.apps.nexuslauncher
real 0m2.176s; exit 1

$ time npx -y phone-cli@0.7.6 --device emulator-5554 open 'https://www.google.com/maps/dir/?api=1&origin=India+Gate%2C+New+Delhi&destination=Bengaluru+Palace%2C+Bengaluru&travelmode=driving'
ok: opened route URL
real 0m2.424s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot -i
seq=21 app=com.google.android.apps.maps
[e64] view "Driving mode: 1 day 12 hours" selected
[e126] view "India Gate"
[e133] view "Bengaluru Palace"
[e155] button "Preview"
real 0m2.498s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e155 --seq 21
error [stale_ref]: screen changed; current snapshot seq is 22
Fresh screen: [e158] button "Preview"
real 0m2.233s; exit 1

$ time npx -y phone-cli@0.7.6 --device emulator-5554 tap e158 --seq 22
ok: tapped e158
real 0m2.083s; exit 0

$ time npx -y phone-cli@0.7.6 --device emulator-5554 snapshot
seq=23 app=com.google.android.apps.maps
[e20] text "Route preview"
[e31] text "Head toward Ashoka Rd"
[e41] image "Preview route using Street view imagery for step 1 of 186"
real 0m1.872s; exit 0
```

No navigation Start action, sharing action, or live-location control was used.
