---
name: samsung-settings
description: Navigate and scrape Samsung One UI Settings (`com.android.settings`) on a real Android device via ADB.
platform: android
package: com.android.settings
author: <sumit-2304>
---

# Samsung Settings (One UI)

Verified on a physical Samsung Android device (`RZCW91MJL5A`) using `npx -y lusor-ai` on Windows over USB ADB.

## Prerequisites & Setup Notes
- Enable **Developer options** (*Settings → About phone → Software information → tap Build number 7 times*) and turn on **USB debugging**.
- On newer Samsung One UI versions, disable **Auto Blocker** (*Settings → Security and privacy*) if ADB commands are blocked.
- Confirm `adb devices` shows `device` (not `unauthorized`) before running CLI commands.
- **Host note (Windows):** `npx -y phone-cli` (v0.7.9) failed on Windows with `spawnSync ... phone.exe UNKNOWN`; `npx -y lusor-ai` worked reliably via pure Node/ADB.

## Quick Verification
`npx -y lusor-ai devices`
`npx -y lusor-ai scrape app://settings --formats markdown`

## Observed Structure & Navigation
- **URL:** `app://settings`
- **Package:** `com.android.settings`
- **Behavior:** `lusor-ai scrape` performs multiple vertical swipes (`screensRead: 4+`) to capture the full top-level One UI Settings list down to **About phone** and **Developer options**.
- **Top-level sections captured:** Search settings, Samsung account, Connections (Wi-Fi, Bluetooth, SIM manager), Connected devices (Quick Share, Android Auto), Modes and Routines, Sounds and vibration, Notifications, Display, Wallpaper and style, Themes, Home screen, Lock screen, Security and privacy (Auto Blocker, Permission usage), Location, Safety and emergency, Accounts and backup, Google, Advanced features, Digital Wellbeing, Device care, Apps, General management, Accessibility, Software update, About phone, Developer options.
<img width="1920" height="1080" alt="image" src="https://github.com/user-attachments/assets/75954035-53a8-4bbd-9273-f76e3d830b08" />

## Tips for Reliable Automation
- Keep the phone unlocked during scraping; swipe gestures fail silently or hit lock screens if the display times out.
- Re-snapshot/re-scrape after navigating into sub-menus, since One UI dynamically groups items differently from stock AOSP Settings.
- For finding **Developer options** or **Auto Blocker**, prefer reading the full scrolled Markdown output or using **Search settings** at the top of the screen.

