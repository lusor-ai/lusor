---
name: flipkart
description: Open Flipkart on Android, inspect product pages (highlights, ratings, sponsored listings), and locate Add to cart or Buy now actions with phone-cli. Use when the user asks to browse Flipkart, check product details/prices, or navigate to checkout confirmation on Android.
keywords: [flipkart, shopping, ecommerce, product, cart, price, india]
platform: android
app_package: com.flipkart.android
author: Piyush123-cmd
---

# Flipkart (Android)

Navigate and inspect Flipkart (`com.flipkart.android`) on Android using `phone-cli` without relying on home screen icons or LLM API keys.

## Prerequisites

- An Android device connected via USB `adb`, Wireless Debugging, or `--direct-adb`.
- Flipkart installed (`com.flipkart.android`).
- Optional: use `phone daemon start` and `--daemon` for faster repeat snapshots.

## Action Loop

1. **Open Flipkart directly** (bypasses launcher widget redraws / `stale_ref`):

```bash
phone open com.flipkart.android
```

2. **Read interactive UI elements**:

```bash
phone snapshot -i
```

3. **Inspect product page details**:

Observed product page controls include:
- `Key Highlights`
- Rating summary (e.g. `3.7, | 427`)
- Sponsored / `AD` product cards inline with price & discount text (e.g. `26%, 2,999, ₹2,219, AD`)
- Purchase actions: `Add to cart`, `Buy now`

4. **Check out / Cart navigation (stop before payment)**:

```bash
phone tap --text "Add to cart"
# Take a fresh snapshot before continuing
phone snapshot -i
```

## Handling Unlabeled Views and Ads

- Flipkart exposes several unlabeled `view` nodes (`[e15] view`, `[e21] view`, `[e31] view`, etc.) alongside labeled controls. Prefer readable text selectors (`--text "Key Highlights"`, `--text "Add to cart"`, `--text "Buy now"`) or fresh snapshot refs (`eN --seq <seq>`).
- Sponsored cards include `AD` inside their accessibility label. Skip them unless explicitly requested by the user.
- Product pages may resume to the last viewed product on relaunch; always take a fresh `phone snapshot -i` after `phone open com.flipkart.android` to confirm the active screen.

## Safety Boundaries

- Stop and ask the user before tapping `Add to cart`, `Buy now`, changing delivery address, applying coupons, or proceeding to payment/order confirmation.
- Never enter payment details, OTPs, or credentials.
- Tested on a real **Vivo Y200e 5G** (`V2336`, Android, `1080x2400`) using a source-built Windows MSVC release binary (`phone-cli.exe`).
