---
name: shopify
description: Manage a store in the Shopify merchant app on Android. Use for products, inventory by location, customers, draft orders, custom discounts and product archiving.
keywords: [shopify, merchant, products, inventory, customers, draft orders, discounts, archive]
platform: android
app_package: com.shopify.mobile
---

# Shopify on Android

## Draft orders

- Under `More`, use `Expand Orders` if `Draft orders` is hidden. After `Create draft order`, the form can shift while loading. If `Add customer` goes stale, use its ref from the latest snapshot.
- `Add discount` stays disabled on an empty draft. Select the item in `Add product`, save the selection and scroll down to the discount. If a product is missing from `Add product`, check its status. In testing, a Draft product did not appear even with the `Draft` filter, and the same product appeared once it was Active. Ask the user before changing a product's status.
- If the discount sheet opens blank, wait and take another snapshot. When `Discount value` is visible, tapping `Add custom order discount` hides the fields. For a percentage, change `Amount` to `Percentage` and enter the number in `Discount percentage`.
- Saving the discount returns to the draft. Check `Custom discount` and the total before saving the draft itself. If the screen is blank after saving, take another snapshot and look for a draft number or `You created this draft order.`

## Products and inventory

- For a draft product, set the status to `Draft` before typing the title. Typing can invalidate the status ref. If the price message disappears and `Save` goes stale, take a fresh snapshot.
- If a new product is missing from inventory search, check that it was saved. On the product page, scroll to `Available` and use `Edit available inventory at` for the requested location.

## Customers and text entry

- Check the first character of product titles and customer first names before saving. If it dropped, clear the field and retype the full value.
- Use description selectors for `First name` and `Last name` as refs shift. Open `Email details` on the saved customer to verify the address.

## Archiving products

- `Products` can retain a previous search across tabs. Replace the query. If the title matches both the input and the result, tap the result ref. Open `More actions` to find `Archive`.

## Ask before acting

Ask the user before deleting, archiving, placing an order, sending an invoice or taking any other customer-facing action.
