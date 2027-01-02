---
name: youtube-studio
description: Read channel analytics, video/Short performance, audience retention, and recent comments in the YouTube Studio Android app. Use when the task involves checking views, engaged views, stayed-to-watch vs swiped-away rates, 48-hour real-time stats, or managing comments and video metadata.
author: automind786
app_package: com.google.android.apps.youtube.creator
platform:
  - android
keywords:
  - youtube studio
  - creator analytics
  - shorts retention
  - stayed to watch
  - real-time views
  - comments
---

# YouTube Studio (Android)

## Scope
Read-only analytics inspection, performance checks on Videos/Shorts, and comment review in the YouTube Studio app (`com.google.android.apps.youtube.creator`). Avoid irreversible actions (deleting videos, publishing drafts, or changing monetization settings) unless explicitly confirmed by the user.

## Tested Environment
- **Device:** Realme Narzo N53
- **OS:** Android (Realme UI)
- **CLI Environment:** Termux (`android-arm64`), `npx lusor-ai`

## Common Multi-Step Workflows

### 1. Check 28-Day & 48-Hour Real-Time Views
1. Open **YouTube Studio** and wait for the **Dashboard** tab to settle.
2. Tap the **Analytics** tab in the bottom navigation bar.
3. On the **Overview** sub-tab, read the top metric cards (`Views`, `Watch time`, `Subscribers`).
4. Locate the **Realtime** card to read `48-hour views` and top-performing videos/Shorts.

### 2. Inspect Short Retention (Stayed to Watch vs. Swiped Away)
1. Tap the **Content** tab in the bottom navigation bar.
2. Tap the **Shorts** filter chip at the top of the list.
3. Select the target Short and tap **Go to video analytics**.
4. Scroll to the **How viewers chose to view** section to read `Stayed to watch` vs `Swiped away` percentages.

### 3. Read Recent Comments
1. Tap the **Comments** tab in the bottom navigation bar.
2. Read the top visible comment cards (author, timestamp, text, and linked video thumbnail).
3. Use filter chips (`Published`, `I haven't responded`) only when explicitly requested.

## Navigation & Reliability Notes
- Bottom navigation bar tabs (`Dashboard`, `Content`, `Analytics`, `Comments`, `Earn`) are persistent across top-level screens.
- Metric cards load asynchronously; wait for skeleton placeholders to clear before capturing UI snapshots.
- On low-to-mid-range Android devices (e.g., Realme Narzo N53), allow a brief extra delay after switching between **Content** and **Analytics** tabs so charts render fully.
- Never leak or include private email addresses, channel IDs, or revenue figures in logs or PR proofs.
