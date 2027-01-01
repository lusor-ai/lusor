---
name: amazon-india
description: Search, filter and sort products in the Amazon India Android app, choose a color and size, and read prices, ratings and reviews. Use when the task involves Amazon.in or shopping on Amazon in India, such as applying brand, rating or price filters, finding the cheapest results, or summing up reviews, without buying.
keywords: [amazon, amazon india, amazon.in, shopping, india, search, filters, brand, sort, price, color, size, rating, reviews]
platform: [android]
app_package: in.amazon.mShop.android.shopping
author: aryankasaudhan07
---

# Amazon India: filters, sorting, options and reviews

Tested signed out on an Android 14 emulator (1080x2400, gesture navigation), not
a real phone, with phone-cli 0.7.8 and app version 32.21.0.300. Open the app with
its package, `in.amazon.mShop.android.shopping`. It is a separate app from the US
one, and some labels differ.

Option names are written in words: the text, desc and res selectors, the index
option, and the clear option of `phone type`.

## First run

1. Decline notifications with "Don't allow".
2. Tap the "English" tile, then "Continue in English", which appears only after
   a language is chosen.
3. Tap "Skip sign in".

Two sheets can cover the page later: a sign-in offer on Home, and one saying
Amazon needs your delivery location on results, which can return on a new search.
If an expected control is not found, check for a sheet first and press Back once.
Do not share the location unless the user asks.

## Search

- Tap the search bar, labelled "Search Amazon.in".
- Use the clear option when typing. Without it, a second search is added to the
  end of the first one.
- Press Enter, then confirm the page title reads "Amazon.in : <query>". After a
  filter or sort, the title is reworded, for example "Amazon.in: Wireless Mouse".

## Filters

1. Tap the desc "All Filters Icon". If it matches twice, use index 0.
2. Filter labels read "Apply the filter Logitech to narrow results" and
   "Apply the filter 4 Stars and Up to narrow results". The US wording differs.
   Once chosen, a label changes to "Remove the filter ...".
3. Choosing one filter moves the others, and a new one can take its place. Some
   can drop out of the snapshot while still visible. Look again before each tap,
   with a screenshot if needed, and never repeat a tap at the same position.
4. Close the sheet with the X at its top right. This applies the chosen brand,
   rating, price or sort. If the sheet is still open, tap the X once more.
5. Confirm on the results page: the rating and price appear in the title, and the
   Brands chip reads "Brands, 1 selected". The title does not name the brand. If a
   choice is missing, open All Filters and choose it again.

The X avoids a trap with the "Show N results" button, seen most often on a fresh
install. When the "Delivering to" bar shows above the Filters heading, it pushes
that button under the navigation bar. Tapping the button by its label with an
index then reports ok but does nothing. The button can also be missing from the
snapshot while it is visible.

Do not use Back to close the sheet. If the sheet is not open, Back leaves the
results page.

## Sort by price

- "Sort by" is the last entry in the left list of the filter sheet. Scroll that
  list to reach it, tap "Price: Low to High", then close with the X.
- Sideways sponsored strips sit between results, and the snapshot can list them
  before items that are higher on the screen. Order results by their vertical
  position, and skip anything under a "Sponsored" heading.
- The cheapest results may not match the query. Sorting "wireless mouse" gave
  mostly wired mice, and the lowest price was a placeholder listing with "TEST" in
  its title. Check each title before calling it the cheapest match.

## Color and size

- Options are radio items. Color labels start with "Colour is" and include that
  color's price. Sizes are plain labels such as "M" and "XL".
- After each choice, wait until "Selected colour is" or "Selected size is" names
  the new option. For a few seconds it can be missing or still show the old one.
  It can return as "Selected Colour is", so ignore case when matching.
- Choosing a size can reorder the colors. Take a new snapshot before every tap.
- Read the price only after the last choice. It can change with color or size.

## Reviews

- Tap the star rating near the product title at the top of the page. It jumps to
  "Customer reviews" in one step. Scrolling there takes about ten swipes.
- The average, the number of ratings, the "Customers say" summary when there is
  one, and several full reviews can be read from one snapshot, including reviews
  that are still below the screen.
- The arrow beside the average leads to the star breakdown and asks for sign-in,
  so do not tap it when signed out. Report the breakdown as not available.
- Reviewer names appear beside each review. Leave them out of any answer.

## Permission gates

Ask the user before signing in, sharing a location, adding to the cart, buying,
or paying. If a passkey or password prompt opens, do not continue and do not copy
anything shown on it. Close it with Back and tell the user.
