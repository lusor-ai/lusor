# Android India: price filters, variants and offer readback

Use this guide for the Amazon.in Android app, package `in.amazon.mShop.android.shopping`. Observed on a real Boltt Ace (Android 16, 720x1640, Amazon Shopping 32.21.0.300), connected over USB adb with phone-cli 0.7.9 on Windows. Do not assume US marketplace labels or the same layout on a different device.

## Open and search

- Open the installed India package with `phone open in.amazon.mShop.android.shopping`. The US package may not be installed. Verify the foreground package after each navigation; stop if the launcher, lock screen or another app appears.
- On Home wait for the tree to settle, then tap the visible "Search or ask a question" text. Verify the focused field in the Search Amazon.in screen before entering the requested query and pressing Enter. Inspect the result list after loading.
- The tested build has six bottom tabs: Home, You, Wallet, Cart, Browse and Alexa. In particular, slot 3 is Wallet, not Cart. Keep navigation and public product reads separate from any account, payment, or purchase action. Do not expose past searches or the delivery address.
- Results can be a two-column grid. Skip sponsored cards when the user wants organic results. Thumbnails can have adjacent save and compare controls; use a visible product title instead of blindly tapping the image. If a node is listed with an offscreen, overlapping or very tall frame, scroll and inspect a fresh snapshot or screenshot. Only tap a title fully within the content viewport, with a current reference and sequence.

## Apply a rupee price preset and verify the outcome

1. Tap the visible "All Filters Icon". Choose the left-rail "Price and Deals" tab, not the identically named header of its right pane. A label selector can become ambiguous when that pane is already selected. If the tab is already selected, read its contents instead of tapping it again.
2. Read the live presets. On one search for wireless mouse we saw ₹500 to ₹1,000; after returning to the filter sheet we saw ₹600 to ₹800 instead. Do not hardcode ranges or claim an exact requested range when the app offers a different one.
3. Scroll inside the right pane until the desired chip is fully visible above the fixed results footer and the bottom navigation. On the tested 720x1640 layout a swipe from (550,1220) to (550,740) brought the price chip from near y1424 to y952. Adapt to the current screenshot; never reuse those coordinates on another screen. A chip whose frame extended into the bottom bar was reported as tapped but no price filter was applied.
4. Use the fresh ref and sequence for the matching chip (its description begins "Apply the filter"). Confirm the slider bounds and the filter count after selection. If the bounds are not visible in the tree, read the current screenshot.
5. The yellow "Show N results" footer can be visible on screen even when absent from the snapshot. Use a fresh screenshot, confirm its actual bounds, and tap inside the visible yellow result button only. On this device the button was fully visible above the app navigation bar. Do not press Android Back instead: in one run it returned to an unfiltered sheet. After applying, confirm the selected rupee chip on the results screen. An `ok` tap response alone is not proof. See related [phone-cli issue 153](https://github.com/lusor-ai/phone-cli/issues/153).
6. Filtered results can still show sponsored cards, discounts, conditional card offers or products outside the displayed range. Check each visible item's ordinary price rather than assuming every result meets the requested filter.

## Verify a product variant and its offer

- Open a visible organic title and confirm the full product name. A product page can contain numerous offscreen reviews with colour labels, or a sponsored alternative at the top. Do not use those as evidence of the current variant.
- Scroll down in short vertical swipes within content, away from any fixed purchase bar or button. The selected colour can appear as "Selected Colour is Grey. Tap to expand." in the tree even when individual variant tiles are not present there.
- Use a fresh screenshot to reveal complete visible variant cards with the colour, ordinary price and stock status. Select a requested variant by its visible tile, not by a review label or image position. Verify the selected-colour label, highlighted card, and main offer price after the page settles.
- The tested Portronics Toad 8 example showed Grey at ₹609 and Green at ₹680. After choosing the Green tile, the tree and highlighted card confirmed Green and the product page showed ₹680. These are observations from the test date, not current price promises.
- Read the ordinary total and delivery terms, then separately read "Ships from", "Sold by" and the actual return or replacement label. A service-centre replacement period is not a free return or refund. Cashback, conditional card prices, memberships and insurance offers are not the ordinary total.
- Stop before Add to cart, Buy Now, Join Prime, Wallet, Amazon Pay, account changes or any external action unless the user's explicit authorization covers that exact action. Never report a delivery address, account name, cart contents, tracking strings or payment information.
