---
name: google-play-store
description: Search for Android apps and read public app listings, ratings, reviews, About this app details and Top charts in Google Play Store on Android. Read only by default. Ask before installing, updating, uninstalling, purchasing or subscribing.
keywords: [android, play store, google play, apps, search, ratings, reviews, about this app, top charts, app information]
platform: android
app_package: com.android.vending
author: omkarjainak
---

# Google Play Store

## Opening and interruptions
- Open with `phone_open({app: "com.android.vending"})`.
- On launch, a **"Introducing Google Play Points"** promo dialog may appear with **Learn more** and **Not now**. Tap **Not now** to dismiss it without starting enrollment.
- If a sign-in, payment or Play Protect dialog appears, stop and ask the person. Never repeat account emails or personal names shown on the top-right account button.

## Compose layout and occlusion quirks
- Across Home, Search, search results, app listings and **About this app**, Jetpack Compose emits each button's visible label/icon **before** a sibling unlabeled `button` touch-target wrapper (`Open`, `Install`, `Install on more devices`, `Show notifications and offers.`, `Search Google Play`, `Voice search`, `Navigate up`, `Add to wishlist`, `More options`). Snapshots therefore flag those visible controls as `occluded_by` the unlabeled button. Treat those occlusion warnings on Play Store buttons as noise, and target the control by text, description or a fresh snapshot ref.
- The active top tab (for example **For you** on Apps) renders as an unlabeled `view` marked `selected` under interactive-only snapshots, because the tab text sits in a non-clickable child `TextView`. Read a full snapshot if you need to confirm which tab is selected.

## Searching for an app
1. Tap the bottom navigation item labeled **Search** by text.
2. Tap **Search apps & games** by text.
3. Type the app name with submit enabled (or press Enter).
4. Wait for results and take a fresh snapshot.
5. **Sponsored results** often sit above organic listings, labeled `"Sponsored"`. Check both the app title and developer name, and skip sponsored cards unless explicitly requested.
6. If multiple apps match, ask the user before opening one.

## Reading an app listing
On an app listing page (for example Wikipedia by Wikimedia Foundation):
- Extract visible metadata: title, developer, average rating and review count (regional counts may include narrow no-break spaces such as `U+202F` and local units like `lakh`), content rating, app size and rank tags (for example `#7 top free in books & reference tag`).
- Tap **Learn more About this app** (by description) or **About this app** (by text) to open the full description. It also includes a **Details** tab. Tap **Navigate up** (by description) to return.
- Scroll down on the listing to reach **Ask Play about this app** and **Ratings and reviews**, which exposes exact star percentages (for example `5 stars: 72%`), review counts and a **View all ratings and reviews** button.
- When scrolled down inside an app listing, **Navigate up** disappears from the top bar. Use hardware Back or scroll back to the top before tapping **Navigate up**.

## Top charts
- Tap **Apps** (or **Games**) in the bottom bar, then tap **Top charts** by text.
- Ranking filter chips (for example **Top free**) match by content description.

## Ask before acting
- Never tap **Install**, **Install on more devices**, **Update**, **Uninstall**, **Open**, **Buy**, **Subscribe**, **Add to wishlist**, or promo **Learn more** buttons without explicit authorization.
- Never interact with sponsored listings or ad links unless requested.
- Never modify account settings or expose personal account information in public output.
