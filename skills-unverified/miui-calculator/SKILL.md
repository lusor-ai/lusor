---
name: miui-calculator
description: Navigate and perform calculations in Xiaomi/POCO MIUI/HyperOS Calculator (com.miui.calculator) on Android.
platform: android
package: com.miui.calculator
tested_device: POCO M7 Plus 5G (25057PC09I, 1080x2340)
---

# MIUI / HyperOS Calculator (`com.miui.calculator`)

Guide for reading and interacting with the built-in Xiaomi/POCO Calculator app on Android.

## Launch
phone open com.miui.calculator

## Screen Layout & Verified UI Refs (seq: 1–2, 1080x2340)

### Top Navigation & Tabs
- **Minimise** button: `image` (`Minimise`, e.g. `[e55]`)
- **Calculator** tab: `text` (`Calculator [selected]`, e.g. `[e60]`)
- **Converter** tab: `text` (`Converter`, e.g. `[e62]`)
- **More** menu: `button` (`More`, e.g. `[e64]`)

### Display & History
- **Expression / Result Display**: `input` (`[focused]`, e.g. `[e17]`)
- **History Area**: `view` (`com.miui.calculator:id/listView`, `com.miui.calculator:id/history_item`)

### Keypad Controls
- **Digits**:
  - `0`–`9`: `text` nodes (`[e47]` for `0`, `[e41]`–`[e43]` for `1`–`3`, `[e36]`–`[e38]` for `4`–`6`, `[e31]`–`[e33]` for `7`–`9`)
  - Decimal point: `text` (`. (point)`, e.g. `[e48]`)
- **Operators & Actions**:
  - Clear (`AC`/`C`): `image` (`clear`, e.g. `[e26]`)
  - Backspace: `image` (`delete`, e.g. `[e27]`)
  - Percent: `image` (`percent`, e.g. `[e28]`)
  - Divide: `image` (`divide`, e.g. `[e29]`)
  - Multiply: `image` (`multiply`, e.g. `[e34]`)
  - Minus: `image` (`minus`, e.g. `[e39]`)
  - Plus: `image` (`plus`, e.g. `[e44]`)
  - Equals: `image` (`equals`, e.g. `[e49]`)
  - Switch (Scientific mode): `image` (`Switch`, e.g. `[e46]`)

## Verification Notes
- Verified with `npx phone-cli doctor android`, `npx phone-cli devices`, `npx phone-cli read`, `npx phone-cli snapshot`, and `npx phone-cli screenshot` over Wireless ADB on Android (`25057PC09I`).
- On Xiaomi/POCO HyperOS devices, `read`, `snapshot`, and `screenshot` work over Wireless Debugging alone, while simulated taps may require enabling **USB debugging (Security settings)**.
