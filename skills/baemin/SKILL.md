---
name: baemin
description: Walk through signed-out guest onboarding up to the blocking Search Address gate in the Baemin (배달의민족) app on Android and iPhone. Real-phone verified coverage stops at that address gate; post-address restaurant and menu browsing steps are unverified until exercised on a real phone. Stay read-only and stop before entering an address, adding to cart, ordering, paying, or signing in.
keywords: [baemin, baedal, 배달의민족, 배민, food delivery, 배달, restaurant, menu, 메뉴, delivery fee, 배달팁, takeout, 포장]
platform: [android, ios]
app_package: com.sampleapp
bundle_id: com.jawebs.baedal
---

# Baemin (배달의민족)

## Opening and moving around
- Open the app with `phone_open({app: "com.sampleapp"})` on Android or `phone_open({app: "com.jawebs.baedal"})` on iPhone.
- **Verified signed-out flow.** First-run onboarding prompts for notification permission, required Location-Based Service terms, sign-up dismissal, and nationality plus Korean mobile number (guests without one select "I don't have one" then Confirm).
- **Verified stopping point.** Onboarding reaches a blocking "Search Address" gate ("Search by road or building name" or "Find by current location") with no skip control. Stop and ask the user before entering an address.
- **Unverified after an address is set.** Not yet exercised on a real phone. Once an address is set, the top bar is expected to show 배달 주소 (delivery address) and 검색 (search), and tabs include 배달 (Delivery), 배민1/알뜰배달 (Baemin1/Saver), 포장 (Pickup), 장보기/쇼핑 (Grocery), 찜 (Favorites), and 주문내역 (Orders). Pick controls by label.

## Core tasks
### Verified signed-out onboarding
1. Complete first-run prompts without signing in: decline optional permissions, accept required Location-Based Service terms, dismiss sign-up, and select "I don't have one" then Confirm if prompted for a Korean mobile number.
2. Stop at the blocking "Search Address" gate ("Search by road or building name" or "Find by current location") and ask the user before entering a delivery address or enabling location.

### Post-address restaurant and menu browsing (unverified)
The steps below have not been verified on a real phone after setting a delivery address.
1. Tap 검색 (Search) or a category chip (치킨, 한식, 카페/디저트, 분식), enter the dish or restaurant, and submit.
2. Skip cards marked 광고 (Ad) unless asked for sponsored listings.
3. Open the matching store to read rating (별점), reviews (리뷰), minimum order (최소주문금액), delivery fee (배달팁), and ETA (배달 예상 시간).
4. Scroll 메뉴 (Menu) and check option prices without tapping 장바구니 담기 (Add to cart).

## Guardrails and interruptions
- Stay read-only. Stop and ask before entering a delivery address, tapping 장바구니 담기 (Add to cart), 주문하기 (Checkout), 결제하기 (Pay), applying coupons, or signing in (로그인).
- Dismiss popups with 닫기 (Close), 오늘 그만 보기 (Do not show today), or 나중에 (Later).
- Tap Don't allow (허용 안 함) on notification, tracking, or location prompts unless needed; ask before enabling location. Never enter phone numbers, passwords, passkeys, or payment details.

## Before reporting
Report stopping at the blocking "Search Address" gate and ask the user how to proceed. If the user provides an address and you run the unverified post-address browsing flow, report the restaurant name, menu prices in KRW, minimum order, delivery fee, and ETA.
