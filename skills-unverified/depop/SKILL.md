---
name: depop
description: Search, filter, sort and read listings in the Depop app on Android and iPhone. Use when the task involves finding second-hand clothes on Depop, comparing prices, sizes or conditions, or checking what a listing says about shipping and buying.
keywords: [depop, second hand, resale, vintage, clothes, listing, size, condition, price, bag, search depop]
platform: [android, ios]
app_package: com.depop
bundle_id: com.garageitaly.garage
author: deepanshu1422
---

# Depop

Use the section for the phone in use. Labels and steps differ between the two apps.

## Android

### Ask first
- Ask the person before you like, save a search, follow, message, tap `Ask seller`, `Offer` or `Send offer`, tap `Add to bag` or buy. These controls sit close to the ones you need for reading.
- Stay out of `Sell`, `Inbox` and `My Depop` unless the task needs them. If a sign in page appears, stop and ask the person. Never enter payment or address details.

### Searching
1. On Home, tap `com.depop:id/searchBarComposeView`. The field `Search brands, items or people` opens focused.
2. Type the query into that field and submit. The results open directly.
- The star beside the query saves the search. Leave it alone.
- Use a full snapshot or `phone_read` on results. On each card the size comes first, then the current price. A second, higher price is the old one.
- A card that is partly off screen lists no size or price. Scroll it into view before you report it.

### Browsing by category
- Tap `Search` in the bottom bar, then `Men`, `Women` or `Kids`, then a group such as `Coats and jackets`. Tap these by text. Refs on this screen go stale because the search hint keeps changing.
- A group page can list only its parts, such as `Coats`, `Jackets`, `Vests` and `Other`, with no row for the whole group. Open the part that fits the task and say which one you used.
- The results title names only the last part, such as `Jackets`. `Men` shows only as the title of the page before, so check it there. The filter screen has no `Category` row here.

### Set the location first
- Results can be limited to one country without saying so on the results page. In testing `Where` started as `India`, which left 2 items for a common search.
- Open the filter screen and read `Where`. If the task says nothing about location and there are enough results, leave it. If there are too few, widen it and say so. Report the setting you used.
- `Where` sits behind the `View items` button when the filter screen opens. A tap on it reports ok but opens the results instead. Scroll down half a screen, then tap `com.depop:id/locationFilter` and pick an option such as `Worldwide`.
- Change `Where` before the other filters. Under a narrow location a size can read `unavailable`.
- To leave the filter screen without changing anything, tap `Close`.

### Filtering
1. Tap the image described as `Filter, Off, Button`. On category pages it can read `Filter, On, Button` before you set anything, so trust only the rows on the filter screen.
2. Tap a row: `Category`, `Size`, `Brand`, `Price`, `Colour`, `Condition` or `Where`. `Back` returns to the list of rows and keeps the choice.
3. Before you view the results, go back to the list of rows and check that every row names its choice, such as `Tops (L)`. Filters set one by one are only proven together here. The button on this screen carries a count, such as `View 37 items`, so tap it by ref.
- **Size:** pick the tab (`Men`, `Women`, `Kids`), then a group such as `Tops` or `Outerwear`. The same size is listed under both `UK` and `US`, so a text tap on `L` is ambiguous. Use the ref under the right heading. The `Size` row does not show which one you chose. A size chosen in one group does not cover the others.
- **Condition:** options are `Brand New`, `Like New`, `Used - Excellent`, `Used - Good` and `Used - Fair`. The chosen row reads `selected`. Cards do not show condition.
- **Price:** the slider handles are not in the snapshot, so take a screenshot to find them. They start at the two ends of the bar. Drag the right handle slowly, over about 1.5 seconds, then read the label, such as `up to £50`. In testing the middle of the bar gave £100 and a quarter of the way along gave £50.
- **Brand:** tap `com.depop:id/brandFilter`, then a brand. The chosen row reads `selected`. To clear only the brand, open `Brand` again and tap `Reset` there. The `Brand` row then reads `All`.
- The price filter uses one currency while listings can use another. Report each price in the currency shown.

### Sorting
1. Tap `com.depop:id/sort`, then an option such as `Price: Low to high`. It applies at once.
2. The button always reads `Sort by`. To confirm the sort, open the sheet again, check that `com.depop:id/tick` follows your option, and tap `Close`.
- If the task asks for the first few results, report them as displayed, mark the boosted ones, and give the first ones without the badge too. Boosted listings also appear near the top of the default order.
- **A ticked sort does not mean the first cards are the cheapest.** Boosted listings come first and ignore the order. The word `Boosted` is not in the snapshot, so take a screenshot before naming the cheapest item. On results, the image `com.depop:id/topRightIcon` is a hint, not proof, because Home uses it for other badges.
- The cards after them can still be out of order, cheaper items seen under `Relevance` can be missing, and £ and US$ are mixed in one list. Compare the prices yourself and say "lowest I saw in the sorted list", not "cheapest on Depop".
- Boosted items can appear again further down. Do not count them twice.

### Reading a listing
- Results can include other brands, and cards do not name the brand. Check it on the listing, and go back if it does not match the task.
- Near the top the page shows the brand, category, `Size M` and a condition such as `Good condition`.
- **The price order is reversed here.** The old price comes first and the current price second, followed by a label such as `13% off`.
- Scroll in short steps until `you might also like`, which lists other items. Many details are plain text without ids.
- The shipping cost may be missing. If you reach `you might also like` without seeing one, report it as not shown. Do not open the bag or an offer to find it.
- A description that ends in `more` is cut short and can hide size or shipping details. Tapping the text by ref does nothing. Take a JSON snapshot for the position of the text, then tap the word `more` itself, often at the start of the last line. Try this twice at most, and say so if it stays closed.
- The number in the offer box and on the `Offer` button is a suggested offer, not the price.

### When something looks stuck
- A scroll can report ok without moving, both at the end of a list and when scrolling back up. If two reads match, try one swipe inside the list. If nothing changes, treat it as the end.
- If rows you expect are missing, such as `Men` on the search page, another app's pop-up may be covering them. Take a screenshot and look. Never tap an empty position to find out, because the tap can open the other app. If the pop-up stays, ask the person to close it.
- After `stale_ref`, use the fresh snapshot printed with the error.

## iPhone

### Opening and moving around
- The app resumes its last screen, often an old listing or old results.
- To reach the start screen, tap `Discover` in the bottom bar. If `Discover` is missing, a scrolled listing has hidden the bar: tap `Back` first. If the search field still shows an old query, tap `Discover` once more. The start screen has an empty search field with `Men` and `Women` below it.
- Tap by visible label where you can. The labels below are exact, and refs often go stale even when the screen looks the same. Take a snapshot when you need to read something, not after every tap.
- A snapshot taken during a screen change can be empty. Wait 2 seconds and take another. After a timeout, take a snapshot before you repeat the tap.
- On a listing, the back button can carry the name of the previous screen, such as `Coats`. It is the first button at the top left.
- Searching and reading work signed out. Don't open `Home` or `Bag` while signed out: they open a full sign in screen, and taps on its `Skip` button usually report ok without closing it. If you land there, try `Skip` once, wait 5 seconds, then ask the person to close it.

### Searching and sorting
1. On the start screen, type into `Search for anything` and submit with Enter.
2. To sort, tap `Sort by`, then an option such as `Price: Low to high`, then `Show results`. Choosing the option alone changes nothing.
3. The `Sort by` button looks the same with or without a sort. To confirm it, reopen the sheet once, check which option is `selected` and tap `Close`.
- Result labels hold the brand, price and usually the size, so you can compare listings without opening them.
- One list can mix £ and $, so a sorted list can look out of order, such as $2, $6, £5. Report each price with its currency.
- A sorted list can leave out cheaper items that appeared under `Relevance`. Say "lowest in the sorted list", not "cheapest on Depop".
- `Boosted` in a label means a paid placement.

### Filtering
Set every filter in one visit to the sheet:
1. Tap the button whose label starts with `Filters`.
2. Open a row (`Category`, `Size`, `Brand`, `Price`, `Colour`, `Condition`, `Location`) and tap the choice. `Back` returns to the list of rows and keeps the choice.
3. On the list of rows, check that each row names its choice, such as `Condition, Brand new`. This is the proof that the filter is right. The results page only shows a `selected` button named `Condition`, without the value.
4. Tap the bottom button, `Show <count> results`. The count changes, so take its ref from the snapshot.
- Condition labels include their explanation: `Brand new, Unused with original packaging or tags`. Take one snapshot on that page to copy the full label.
- To browse a whole group, tap `Men` or `Women`, then the group. Some groups, such as `Dresses`, end with a row that repeats the page title and means everything in the group. It can sit behind the bottom bar, so scroll down once and tap it by ref.
- Others, such as `Coats and jackets` and `Footwear`, have no such row. Open the first small group and widen it in the sheet. For `Coats`, tap in order: `Filters. Active filters applied`, `Category, Coats`, `Men, Coats`, `Coats and jackets, Coats`, `All`, then `Back` three times. For another group, change the names to match. These taps need no snapshots in between.
- Group names can differ between browsing and the sheet, such as `Vests` and `Gilets`.
- The results title keeps the first group you opened. Trust the filter rows, not the title.

### Reading a listing
- The price is in `Current price`, with `Original price` when discounted. Size and condition are in the line that starts with `Men` or `Women`. If a value is missing there, say it is not shown.
- The description can disagree with that line. Report both if they differ.
- Scroll about a fifth of the screen at a time. Bigger steps jump past the seller section. Stop at `you might also like`, which lists other items.
- Many listings show no shipping cost. Check the banner under the top bar and the page, then say it is not shown. `Depop Protection` is not a fee.
- `Like` can read as `selected` while the heart is empty. Don't report an item as liked from that, and don't tap it.

### Buying
- Some listings show only a price in the bottom bar, with no `Add to bag` or buy button. If the first snapshot and one short scroll show no button, report that and stop.
- Ask the person before you add to the bag, buy, make an offer, message a seller, follow, save or like.
- If the app asks to sign in or sign up, stop and ask the person. Never enter payment or address details.

### Before reporting
Give the brand, price with currency, size and condition as the listing shows them. Leave out seller names and locations unless the task asks.
