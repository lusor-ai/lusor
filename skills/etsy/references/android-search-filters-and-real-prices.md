# Android search, filters and real prices

Use this guide on Android when a task sorts or filters Etsy results, compares prices, or needs the price, rating or shipping of one listing. Checked signed out on an Android Emulator (Android 17, API 37, 1080x2400) with Etsy 8.10.0 and phone-cli 0.7.7. Not yet checked on a real phone.

This file avoids double hyphens, so options of `phone tap` and `phone type` are named in words: text selector, desc selector, res selector, clear option.

## First launch

- Etsy can open its sign in page in the browser on first launch. Press back until Etsy shows `Continue as guest`.
- That button accepts Etsy's Terms of Use and Privacy Policy, so ask the person before tapping it. Don't accept browser setup screens either.

## Reading the screen

- Use a full read, not an interactive snapshot. The interactive one drops prices, ratings and many titles, and can label a card only `Etsy's Pick`.
- A card's tree text can leave out the word `From`. The screen shows `From ₹ 528` while the tree shows `₹ 528 (40% off)`. Treat every card price as a starting price.
- `Ad by Etsy seller` marks a paid placement.

## Opening the filter panel

1. Use the desc selector on `Filter`. It is an icon, so a text selector fails, and so does the label `Filters`.
2. The toolbar hides when the results are scrolled but stays in the tree. A tap on it then reports ok but the panel does not open. Scroll back to the top first.
3. Check that the panel opened: the read shows `Sort by` and a button that starts with `Show`.

## Setting filters

- Sort choices are `Best match`, `Price: low to high`, `Price: high to low`, `Best reviews` and `Newest`.
- Price: type Min, read the screen again, then type Max with the clear option. Etsy can fill Max by itself, and typing without clearing joins the two numbers, in either order. Asking for 1,000 to 3,000 gave a Max of 10,003,000 in one run and 30,001,000 in another.
- For a real object, set `Item format` to `Physical items`. This leaves out listings sold only as downloads, but a physical listing can still offer a file as one of its options.
- A ticked box shows `checked` on the unlabeled row just above its label, not on the checkbox.
- Collapse a section to read its value under the heading, such as `₹500 to ₹1,500`.
- `Ships to` has its own value and can name a different country from the one the currency suggests. Report it when shipping matters.
- Apply with the button that starts with `Show`.

## Checking that filters applied

- Read the selected chips above the results, such as `₹ 1,000 to ₹ 3,000` and `Free shipping`. Compare the numbers with the request.
- Don't rely on the result count. It can read `10,000+ items` before and after.
- Sort has no chip. Reopen the panel and read the value under `Sort by`.
- `Price: low to high` is not strictly in order, and it can put services and bulk party favors first. Never report the first card as the cheapest match.

## Finding the real price

1. Open the listing and wait until the read shows `Add to cart`. Before that the page shows `Loading` or the price from the card.
2. Read the price again. It can differ from the card: one card said 530 with 40% off, and its listing charged 884 with no sale.
3. A price ending in `+` needs every option chosen. Open each option list (`input_variationfrominventoryui0_selector`, then `ui1`, by res selector). Each choice shows its own price or price range.
4. Scroll the option list to the end. The advertised price can belong to a choice that is not the item: one mug listing advertised 537, which bought only `Digital Print File`. Every real 11oz mug cost 2,369. Three wallet cards at 5, 25 and 37 cost 3,748 (smallest pack of 10), 1,115 and 2,637, and the 25 was `Design (PDF only)`.
5. Choose the options the task asks for, then read the new price. Choosing options does not add anything to the cart.
6. When comparing listings, compare these prices, not card prices. Name the option each price is for.

## Ratings and shipping

- The rating near the top can be labeled `Shop ratings`, and the tree leaves that label out. Under `Item reviews`, `Be the first to review` means this item has none, and the rating below it covers other items. Say which one you report.
- Delivery dates, `Returns & exchanges` and `Ships ... from` are under `Shipping & policies`, below the reviews.
- If that section says `Select destination`, no shipping cost is shown. Say so. Ask the person before setting a destination.

## Moving around a listing

- Scroll down in steps of about half a screen.
- Stop at `Compare similar items` or `Explore by subcategory`. What follows is other listings, and each has its own `Add to cart`.

## Before buying

Stop once the options and price are confirmed. Ask the person before tapping `Add to cart`, the heart, `Contact shop` or `Message seller`.
