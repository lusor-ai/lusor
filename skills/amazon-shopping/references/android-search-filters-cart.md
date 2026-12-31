# Android search, filters, delivery location and cart

Use this guide for multi-step shopping on the Amazon Shopping Android app.
Checked with phone-cli 0.7.5 on an Android 14 emulator against Amazon
Shopping 32.21.0.100 in the US marketplace, signed out. Labels and resource
ids below come from the accessibility tree unless a line says screenshot.

Selector notes: this file avoids double hyphens, so flags are described in
words. Where it says text selector, pass the quoted label to the long option
of `phone tap` named text. The desc selector uses the option named desc, the
res selector uses res, and the ms option of `phone swipe` takes the duration
in milliseconds.

## Launch and first run

- Open the package with `phone open com.amazon.mShop.android.shopping`.
- Cold start took 12 seconds on a software rendered emulator. On the first
  install the app showed "Amazon Shopping isn't responding". Tap "Wait" and
  allow 15 to 30 seconds; a second dialog can follow.
- If "Already a customer? Sign in" appears, tap "Skip sign in" to stay signed
  out. Do not sign in unless the task gives account details and asks for it.
- Decline any notification prompt with "Don't allow".
- Home has a bottom bar with four tabs: Home, Your Amazon.com, Cart N item,
  and Browse menu. The Cart tab is the third tab and carries the item count.
- On Windows, `phone doctor` without arguments can crash with a stack
  overflow (phone-cli issue 51). `phone doctor android` works.

## Home feed can block accessibility dumps

Home contains auto-rotating cards and muted videos. Two failures follow:

- The screen sequence advances on its own, so `phone tap` with a snapshot ref
  and its sequence number often returns `stale_ref`. Prefer live selectors on
  Home, such as the text selector on "Search Amazon" or the desc selector on
  "Home Tab 1 of 4".
- While a video is moving, `phone snapshot` and selector based `phone tap`
  fail with "could not get idle state" or a 20 second dump timeout. Retrying
  can fail for minutes. Take `phone screenshot` and tap the search bar by
  coordinates instead. On a 720x1600 screen at 320 dpi the search bar is near
  (300, 195). Re-check the screenshot first if the screen size differs.

## Delivery location and availability

The app can open with a non-US delivery location even on Amazon.com. A banner
reads "We're showing you items that ship to India" and the home button reads
"Deliver to India". In that state result cards can show "See options" instead
of a price, and product pages can hide Add to cart and say the item cannot
ship to the selected location. Do not report a price or availability from
that state as if the item were purchasable.

To change the location when the task allows it:

1. On Home, tap "Dismiss" on the shipping banner if present.
2. Tap the location button. After the banner is dismissed its label includes
   a chevron glyph, for example "Deliver to India" followed by the glyph. The
   text selector matches the full label, so a plain "Deliver to India" fails
   with `not_found`. Use the full label from the snapshot or tap by ref.
3. Tap "Enter a US zip code", tap the input (ref or coordinates), type the
   ZIP from the task, and tap "Apply". If the task gives no location, ask the
   user or use a neutral public ZIP such as 10001 and say which one you used.
4. Wait about 5 seconds. The button can briefly read "Deliver to1 0 0 0 1"
   before it settles to "Deliver to New York 10001".

Never read the person's saved addresses or sign in to see them.

## Search

1. Tap the search bar ("Search Amazon" on Home, or by coordinates when Home
   dumps fail).
2. Type the query without submitting, for example `phone type "wireless
   mouse"`.
3. Wait about one second for suggestions, then run `phone press enter`.
   In testing, submitting from the type command on the home overlay sometimes
   returned to Home instead of opening results. Splitting type and Enter was
   reliable.
4. Wait 6 to 10 seconds. The results page title is "Amazon.com : <query>" and
   the bottom tabs return.

## Reading results

- The first screen is often a sponsored brand block: "Explore <brand>",
  several cards from one seller, then "Check each product page for other
  buying options." The organic list starts below the "Results" divider. Skip
  the brand block when the task asks for the first organic result and say it
  is organic.
- On a 720x1600 screen the title, rating and price of the first card sit
  below the fold. `phone scroll down` by 0.3 then snapshot again.
- After a scroll the tree can go sparse for a few seconds, showing only the
  header and tabs while the screenshot still shows products. Wait 2 to 3
  seconds and snapshot again. If it stays sparse, take a screenshot.
- `phone snapshot` returns long `ref=...` and `dib=...` tracking strings in
  view labels. Never copy those strings into notes, skills or proof.
- Do not run `phone scroll up` at the top of a list. Overscroll pulls down the
  notification shade. To return toward the top, swipe down inside the list,
  for example `phone swipe 360 800 360 1300` with the ms option at 400.

## Filters

1. Tap the sliders button with desc "All Filters Icon". If the button is not
   in the tree, scroll back toward the top first.
2. The sheet has a left rail of tabs: Suggested Filters, Prime & Delivery,
   Brands, Customer Reviews, Colors, Price & Deals, and more. A number beside
   a tab shows how many filters in it are selected.
3. Brands: tap the tab, then the desc selector on "Apply <Brand> filter to
   narrow results", for example Logitech.
4. Customer Reviews: tap the tab, then the desc selector on "Apply 4 Stars &
   Up filter to narrow results".
5. Price & Deals: tap the tab, wait 2 seconds, and read the preset chips.
   Then tap one, for example the desc selector on "Apply $15 to $25 filter to
   narrow results".

Price presets depend on the delivery location. With Deliver to India the
chips were Up to $15, $15 to $20, $20 to $30, $30 to $40, and $40 & above.
With New York 10001 the chips were Up to $15, $15 to $25, $25 to $35, and
$35 & above. Do not assume an exact chip exists. The first snapshot right
after tapping the Price & Deals tab can still show the previous tab, so wait
and snapshot again. If the exact range is not offered, use the nearest chip,
say which range was applied, and do not claim the exact range.

Applying and checking:

- The footer button reads "Show N results", where N changes as filters are
  selected. On a 720x1600 screen with three-button navigation it was fully
  visible and worked.
- Tapping by the text "Show N results" can return `ambiguous_match` because
  the label exists twice. Pass the index option with 0 or use the ref.
- With gesture navigation on a 1080x2400 screen the footer was clipped by the
  navigation bar and the sheet would not scroll. Tapping the text or the
  visible sliver did nothing. Switch to three-button navigation, or use a
  quick filter chip, and tell the user which path was taken.
- Pressing Back or the close button closes the sheet. In testing this kept
  Brands and Customer Reviews but discarded a pending price chip, because the
  title listed only "4 Stars & Up". After applying, confirm the results title
  lists every filter, for example "Amazon.com: Wireless Mouse - 213704 / $15
  To $25 / 4 Stars & Up", and that the filter chip row shows the brand.
- Cards can still show "See options" when an item has no default offer.

## Product page

- Open a card by tapping its title with the text selector. Snapshot right
  away: the top shows the brand, "Visit the <Brand> Store", the title, and a
  line such as "4.5 out of 5 stars 4,954 Reviews".
- On 720x1600 the main image fills the first screen. Scroll in small steps
  (0.25 to 0.35) until the size or color selectors, price and delivery block
  appear, for example "Large $19.99 with 33 percent savings ... In Stock"
  and "FREE delivery Tuesday, January 5 on orders shipped by Amazon over
  $35". On 1080x2400 a 0.5 scroll jumped past the buy area to "You might also
  like", so keep steps small.
- If scroll commands return ok but the screenshot does not move, the page is
  still loading or the gesture landed on a carousel. Wait 2 seconds and use
  an explicit swipe such as `phone swipe 360 1400 360 400` with the ms option
  at 500.
- Do not start a swipe near the bottom edge. On 720x1600 at 320 dpi the fixed
  "Add to Cart" bar occupies about y=1430 to 1500. A swipe that started at
  y=1450 registered as a tap on that bar, added one more unit to the cart,
  and opened the accessory sheet. Start swipes at y=1400 or higher up the
  screen.
- The buy box button in the tree is "Add to cart" (lowercase c). The fixed
  bar at the bottom of the page is "Add to Cart" (capital C).
- After tapping "Add to cart", an add-on sheet can open with an
  `attach-accessory-card-deck` container, related products, and a "DONE"
  button. Tap "DONE" to dismiss it. Then check the cart badge or the Cart tab
  count before claiming the item was added.
- Lower on the page, carousels such as "Logitech products customers bought
  together", "You might also like", and A+ content images keep the screen
  moving. `phone snapshot` then fails with "could not get idle state" for
  about 25 seconds per call. Reading "About this item" or the reviews section
  from the tree was not reliable in testing. Use screenshots and say the
  value came from a screenshot. Do not claim review details that were not
  actually read.

## Cart

- From the results or cart page, the bottom tab description reads "Cart N
  item Tab 3 of 4" and can be tapped directly. On a scrolled product page the
  four-tab bar is sometimes replaced by the fixed "Add to Cart" bar, and the
  bottom tabs have no descriptions in the tree. Check a screenshot first. If
  the four-tab bar is visible on 720x1600, the cart icon is near (460, 1465).
- The cart tree is usually complete. Read "Subtotal (N items): $X", the item
  title, the unit price, and the quantity row.
- Increase quantity with the desc selector on "Increase quantity by one,
  Quantity is N, <full title>". The desc includes the whole title, so take
  it from a fresh snapshot. After one tap the page showed "Subtotal (2
  items): $39.98" for a $19.99 item.
- Delete removes the whole product line immediately, with no confirmation
  dialog. A message "<title>... was removed." appears and the tab count drops
  to "Cart 0 item". Only delete when the task asks for it or when the user
  agrees.
- Promotional rows such as a store card offer ("Pay $X $Y for this order")
  appear under the subtotal. Ignore them for the subtotal; use the
  "Subtotal" line.
- The large yellow "Proceed to checkout (N items)" button is the stop line.
  Do not tap it, "Buy Now", or any payment control unless the task explicitly
  asks to place the order and the person confirms. Adding to cart is
  reversible and is fine when the task asks for it.

## Permission gates

Ask the user before checkout, order placement, payment changes, account
sign-in, or deleting cart items the user did not ask to remove. Stop at the
cart or order review screen for any purchase task that does not explicitly
authorize placing the order. Never put account names, addresses, order ids,
tracking tokens, or session ids into skills or proof.
