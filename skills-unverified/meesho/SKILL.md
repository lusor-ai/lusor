---
name: meesho
description: Use when searching, filtering, sorting or comparing products on Meesho (Android, com.meesho.supply), reading price, variant, seller, rating, delivery and returns details, or preparing a shortlist for the user to confirm. Stop before add to cart, buy now, checkout, payment, cash on delivery confirmation, address changes and account changes unless the user explicitly confirms the exact product, variant, seller and total.
---

# Meesho

Meesho is a seller marketplace with very generic product names. Cards often repeat the same short name, price and rating for different listings, and a search term is not a guarantee of material, size or quantity. Always open the product and read its highlights before quoting it.

## Safety gates

* Browsing, searching, filtering, sorting and reading product details need no extra confirmation.
* Ask before signing in, enabling notifications, changing language, delivery location or address, adding to cart, buying now, applying a coupon, or contacting a seller.
* Before any cart or checkout step, state the full product title, selected size or colour, quantity, seller name, item price, delivery charge and total shown on screen.
* Never enter payment details or one time codes. Cash on delivery is still an order commitment, so treat it like payment and hand confirmation back to the user.
* Do not treat a free delivery label, a discount percentage or an onwards price as the final total.

## Ground rules

1. Read the current screen before every tap. Product grids repeat generic names such as Ravishing or Attractive across unrelated listings, so match the full card, image, price, rating count and delivery label together.
2. The headline price can say onwards. That is the cheapest variant price. Read every size and colour chip, because each variant can carry its own price.
3. Separate item price from delivery charge. Some cards show free delivery and others add a delivery fee beside the price.
4. Verify material and quantity on the product page, not in the search query. A cotton search can return glace cotton, microfibre or a combo pack. Read net quantity, type, colour, size and material highlights.
5. Rating count matters as much as the rating. A new arrival sort can surface listings with no rating yet, so say unrated instead of guessing quality.
6. Skeleton cards and blank grids are loading states, not empty results. Wait, then read the showing range and filter state again.

## Search and filter

1. Open search and type the product plus the key constraint, for example cotton bedsheet, then submit and wait for the results grid and showing range.
2. If a suggestion list covers the results, dismiss it without tapping a suggestion unless the suggestion matches the exact intent.
3. Apply filters in a deliberate order: category first, then size or colour, then price, rating, material and discount. After each filter, read the applied filter state before applying the next one.
4. Use sort only when the user asks. Relevance is the default. New arrivals favours unrated listings, so warn the user when a shortlist comes from that sort.
5. Report a shortlist with full title, price, delivery label, rating and rating count. Flag duplicate looking cards instead of merging them.

## Read a product

1. Open the exact card. Read the full title, onwards price and price details control.
2. Read all variant chips with their prices, then the product highlights: net quantity, type, colour, size, material or thread count where shown. Expand additional details when the user constraint is not answered yet.
3. Read the sold by block: seller name, seller rating and rating count. A product rating and a seller rating are different numbers.
4. Read delivery, cash on delivery and returns labels exactly as shown. Do not promise a delivery date unless the screen shows one for the user location.
5. Stop on the product page. Add to cart and buy now need explicit user confirmation of product, variant, seller and total.

## Compare products

1. Compare like with like: same net quantity, same size, same material claim and same delivery label.
2. Normalise combo packs before comparing price. A pack of three is not cheaper than a single item until the per item maths is shown.
3. Prefer listings where the highlights confirm the user constraint over listings where only the title or search term suggests it.
4. Name the trade off plainly, for example lower price with a delivery fee, or a higher rated seller at a higher variant price.

## Common traps

* Identical generic cards can be separate listings from different sellers. Opening one does not verify the other.
* The cheapest variant may be a size the user did not ask for. Quote the price for the requested size.
* Material words in titles can be marketing terms. Glace cotton is not proof of pure cotton.
* First order and app only offer banners are purchase incentives, not product facts. Ignore them while shortlisting.
* Similar products rows can change size, quantity and seller without changing the thumbnail much. Re read the title after every tap.

## Verification status

Draft for skills-unverified. Task flow and labels were checked on the public Meesho web surface on 2 January 2027, covering search, a category filter, a new arrivals sort and a product page with variant prices, highlights, seller rating, cash on delivery and returns labels. Nothing was added to cart and no checkout or payment was started. Android device verification with phone-cli is still pending, so selectors, exact tab order and permission prompts need a real phone pass before promotion to skills.
