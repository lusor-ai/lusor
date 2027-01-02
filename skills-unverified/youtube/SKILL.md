---
name: youtube
description: Read-only and non-destructive navigation workflows for YouTube on Android (home feed check, search, video/channel open, You tab check). Requires explicit user confirmation before any like, comment, subscribe, playlist change, upload, or share.
---

# YouTube (Android) Draft Skill

## Scope and Safety Guardrails
- Allowed (read-only): Open app, verify home feed loads, search queries, open video or channel page, inspect You tab sections.
- Blocked without explicit user confirmation: Liking, commenting, subscribing, saving to playlists, creating playlists, uploading videos, deleting history, sharing links.
- Privacy and Redaction: Do not include account names, emails, phone numbers, channel handles, watch history items, or session tokens in commits, logs, or screenshots.

## Preconditions
- Android device with YouTube installed and signed in on a non-sensitive test context where possible.
- Confirmed manually on device as working for basic navigation (exact OS and app versions pending).
- Fill in before merging if available:
  - Android version: pending
  - YouTube app version: pending

## Workflows
1. Open and Verify Home Feed
   - Launch YouTube and confirm home feed loads.
   - Stop if a login wall, CAPTCHA, or blocking dialog prevents navigation.
2. Search and Open Video or Channel
   - Tap Search, enter query, open a result, and confirm player or channel view renders.
   - Do not like, comment, or subscribe unless explicitly confirmed.
3. Inspect You Tab
   - Open the You tab and confirm library sections (such as history or watch later) are reachable without modifying state.

## Known Quirks and Failure Modes
- Ads and promos: Pre-roll ads or overlays can delay UI transitions.
- Stale UI refs: Re-check screen elements after rotation, keyboard dismissal, or sheet transitions.
- Auth and rate limits: Do not attempt to bypass account locks, age gates, or verification prompts.

## Verification Log
| Task | Expected | Status | Notes |
| --- | --- | --- | --- |
| Home feed | Loads | Working | Confirmed manually on device |
| Search and open | Opens result | Working | No like, comment, or subscribe performed |
| You tab | Reachable | Working | Read-only check only |
