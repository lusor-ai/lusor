# Google Clock App Skill: Test Notes

## Test environment

- Device: Pixel 6 Android Studio Emulator
- Platform: Android
- Android version: 17
- API level: 37
- App: Google Clock
- Package: com.google.android.deskclock
- App version: 7.5 (563137996)
- App version code: 76002074
- Automation: Lusor CLI 0.2.6 with ADB

## Tested workflows

### Alarm

- Opened the Alarm tab and inspected the existing alarms.
- Opened Add alarm and inspected the time picker.
- Confirmed that selecting an hour advances the clock-face picker to minute selection.
- Cancelled the picker without saving an alarm.
- Existing alarms were not modified.

### Timer

- Opened the Timer tab.
- Entered a duration using the numeric keypad.
- Confirmed that entering 1 displayed one second and that Start appeared for a nonzero duration.
- Used Backspace to clear the duration.
- Entered and started a five-second timer.
- Observed the countdown, alert at zero, and overtime display.
- Stopped the timer using the app control.

### Stopwatch

- Opened the Stopwatch tab and started the stopwatch.
- Confirmed that it was running using an ADB screenshot.
- Paused it manually.

## Issues and workarounds

- Text input in the alarm time picker was unreliable during testing. A minute-field fill attempt affected the hour field. The clock-face picker was more reliable, and the test was cancelled without saving an alarm.
- Lusor UI capture sometimes failed with an ADB operation aborted error during stopwatch updates.
- Android UIAutomator occasionally failed with a could not get idle state error. Restarting the Clock app or rebooting the emulator restored capture temporarily.
- PowerShell output redirection produced a corrupted PNG during screenshot capture. Using CMD redirection with `adb exec-out screencap -p` produced a valid screenshot.

## Verification limits

- Tests were performed on an Android Studio emulator, not a physical phone.
- Stopwatch start was confirmed by screenshot, but the running screen could not be consistently captured by Lusor.
- Clock and Bedtime workflows were not tested.
- No real-phone verification is claimed.
- No existing alarms were changed, and no timer was left running.
