---
name: phonepe
description: Guide for navigating the PhonePe UPI payments, recharges, bills, and financial services app on Android
keywords: [payments, upi, money transfer, recharge, bills, wallet, india, fintech]
platform: android
app_package: com.phonepe.app
author: rajput10hemant-max
---

# PhonePe

India's leading UPI payments app. Supports money transfers, mobile recharges, bill payments, investments, insurance, and more. The app uses UPI (Unified Payments Interface) for bank-to-bank transfers and also has its own wallet.

## App Launch

```
phone_open com.phonepe.app
```

Cold start takes 3-5 seconds. The app almost always opens to the Home tab. On first launch or after updates, a promotional bottom sheet or full-screen banner may appear — dismiss it by tapping the X or close icon, usually at the top-right of the overlay.

If the app asks for permissions (location, notifications), tap "Allow" or "Deny" depending on the task. Location is not required for most payment flows.

## Login and Authentication

PhonePe requires a linked mobile number and bank account to function. If the app shows a login or registration screen, **do not enter credentials**. Report that the app requires sign-in and stop.

For certain sensitive actions (sending money, checking balance), the app prompts for a UPI PIN — a 4 or 6 digit numeric PIN entered on a secure keypad. **Never enter or guess a UPI PIN.** If a UPI PIN screen appears, report it and wait for the user.

## Home Screen Layout

The home screen is a vertically scrollable page with these sections from top to bottom:

### Top Bar
- **Profile icon** (top-left): yellow circle with QR code overlay. Tapping opens user profile and settings.
- **Help icon** (top-right): question mark icon. Opens help and support.
- Between them: a rotating promotional banner (Gold savings, cashback offers). This changes frequently — ignore its content.

### Money Transfers Section
Four circular icons in a row:
- **To Mobile Number** — send money to a phone number via UPI. May show an "Offers" tag.
- **To Bank & Self A/c** — send money to a bank account or transfer between own accounts.
- **PhonePe Wallet** — add money to or send from PhonePe wallet. May show an "Offer" tag.
- **Check Balance** — check linked bank account balance (triggers UPI PIN).

### Promotional Banner
A horizontally scrollable strip below Money Transfers. Shows promotions like "Buy 24K Gold daily at just ₹10" or "Start saving in pure Silver". These change frequently — ignore unless the task specifically asks about gold or silver.

### Recharge & Bills Section
Four icons in a row:
- **Mobile Recharge**
- **Rent via Credit Card**
- **Electricity Bill**
- **Loan Repayment**

Below the icons: a contextual banner (e.g., "Book an LPG cylinder") and a **"More"** button that opens the full list of bill payment categories (water, gas, broadband, DTH, etc.).

### Loans Section
- Personal Loan, Mutual Funds Loan, Gold Loan, Credit Score
- "More Loans" link at the bottom of the section.

### Gold, Silver & Platinum Section
- Daily Gold with ₹10, Buy Gold, Daily Silver with ₹10, Buy Silver

### Insurance Section
- Bike, Car, Health, Life
- "More Insurance" link.

### Mutual Funds & Deposits Section
- Best SIP Funds, High Growth Funds, FD & Daily Deposit, Daily SIP with ₹10
- "More Mutual Funds & Deposits" link.

### Travel & Transit Section
- Flights, buses, hotels, train bookings.
- "More Travel & Transit" link.

### New Credit Card Section
- PhonePe HDFC card, PhonePe SBI card, Credit Builder Card, Axis Credit Card.

### Offers & Rewards Section
- Cashback offers (shows count like "4 New"), Brand Vouchers, Subscriptions, Google Play.
- "More Offers & Rewards" link.

### PhonePe Invest Section
- Stocks and ETFs promotion. Shows sample stock prices.
- "Explore PhonePe Invest" link.

### Entertainment Hub
- Story TV, dramas, shows content.

## Bottom Navigation Bar

The bottom nav is always visible with 5 tabs:

| Tab | Icon | Description |
|-----|------|-------------|
| **Home** | House icon | Main dashboard (default landing) |
| **Search** | Magnifying glass | Search for contacts, billers, apps, services |
| **Scan QR** | QR code icon (center, purple, larger) | Opens camera to scan QR codes for payment |
| **Alerts** | Bell icon (shows badge count) | Notifications and payment requests |
| **History** | Clock icon | Transaction history list |

The **Scan QR** button is the large purple circular button in the center of the nav bar. It is not a tab — it opens the camera overlay.

## Key Task Flows

### Sending Money to a Mobile Number

1. From Home, tap **"To Mobile Number"** in the Money Transfers section.
2. The contacts list appears with a search bar at top. Type the recipient's name or number.
3. Select the contact from the list.
4. Enter the amount on the amount screen.
5. **Stop here.** The next step requires a UPI PIN. Do not proceed past the amount entry screen unless explicitly asked.

### Sending Money to a Bank Account

1. From Home, tap **"To Bank & Self A/c"**.
2. Choose between "To Bank Account" or "To Self Account".
3. For bank account: enter account number, IFSC code, and confirm details.
4. For self account: select from linked bank accounts.
5. Enter the amount.
6. **Stop here.** UPI PIN required next.

### Checking Bank Balance

1. From Home, tap **"Check Balance"**.
2. Select the bank account if multiple are linked.
3. **Stop and report.** This triggers a UPI PIN entry. Do not enter the PIN.

### Mobile Recharge

1. From Home, tap **"Mobile Recharge"** in the Recharge & Bills section.
2. Select or enter the mobile number.
3. The app auto-detects the operator and shows recharge plans.
4. Browse plans in tabs: Recommended, Data, Unlimited, Talktime, Others.
5. Tap a plan to select it.
6. The payment screen shows the amount — **do not confirm payment** unless explicitly asked.

### Paying Electricity Bill

1. Tap **"Electricity Bill"** in Recharge & Bills.
2. Select the electricity provider from the list or search.
3. Enter the consumer number / account ID.
4. The app fetches the bill amount.
5. **Do not confirm payment** unless explicitly asked.

### Viewing Transaction History

1. Tap **"History"** in the bottom navigation bar.
2. The history screen shows recent transactions in chronological order.
3. Each entry shows: recipient/sender name, amount, date, and status (Success/Failed/Pending).
4. Tap a transaction to see full details.
5. Use the filter icon (top-right) to filter by date range or transaction type.

### Using Search

1. Tap **"Search"** in the bottom navigation bar.
2. Type a contact name, phone number, biller name, or service.
3. Results show contacts, billers, and app sections matching the query.
4. Tap a result to navigate directly to that flow.

### Scanning QR Code

1. Tap the large purple **"Scan QR"** button in the center of the bottom nav bar.
2. The camera opens. Point at a QR code.
3. If a valid UPI QR is detected, it auto-fills the recipient and amount.
4. **Do not confirm payment** unless explicitly asked.

## Quirks and Pitfalls

- **Promotional overlays on launch**: The app frequently shows promotional bottom sheets, full-screen offers, or banner cards on launch. Look for an X, close, or "Not Now" button to dismiss. These block interaction with the main UI until dismissed.
- **Dynamic home screen sections**: The order and visibility of sections on the home screen can change between app versions and based on user behavior. Promotional banners between sections rotate and change text frequently. Do not rely on exact banner text for navigation.
- **UPI PIN keypad**: The UPI PIN entry screen uses a custom secure keypad that may not be readable by accessibility tools. The digits may be scrambled. Never attempt to interact with this screen.
- **Multiple linked accounts**: Users may have multiple bank accounts linked. When a flow asks to select an account, there may be a list or dropdown — do not assume which account to select.
- **"Offers" and "Offer" tags**: Many icons in Money Transfers show small green/orange "Offers" or "Offer" badges. These are visual decorations and do not affect the tap target or flow.
- **Scroll behavior**: The home screen is very long (10+ screen-heights of content). Scrolling down reveals Loans, Gold, Insurance, Mutual Funds, Travel, Credit Cards, Offers, Invest, and Entertainment sections. Scrolling back up may trigger the promotional banner area to re-expand.
- **Back navigation**: The Android back button or back gesture from most sub-screens returns to Home. From Home, back may show an "exit app?" dialog or minimize the app.
- **Slow transitions**: Some screens (especially Recharge, Bills) take 2-3 seconds to load data from the server. Wait for the content to appear before interacting.

## Safety Rules

- **Never confirm a payment.** Do not tap "Pay", "Send", "Confirm", or "Proceed to Pay" unless the user has explicitly asked to complete the payment.
- **Never enter a UPI PIN.** If a UPI PIN screen appears, stop and report it. The PIN is a secret credential.
- **Never enter login credentials.** If a login, registration, or OTP screen appears, stop and report it.
- **Never change account settings.** Do not modify linked bank accounts, UPI IDs, profile details, or security settings.
- **Do not tap "Buy Now" or "Invest" buttons** in Gold, Mutual Funds, or Insurance sections unless explicitly asked.

## Reporting Guidelines

When reporting what you see on a PhonePe screen, include:
- The current screen name or section visible.
- Any amounts, account names, or transaction details visible (but mask full account numbers — show only last 4 digits).
- The status of any transaction (Success, Failed, Pending).
- Whether any overlay, popup, or bottom sheet is blocking the main UI.

Do not include:
- Full bank account numbers or UPI IDs.
- UPI PIN or any security credentials.
- Personal identification details beyond what is needed for the task.

## Timing Guidelines

- **App cold start**: 3-5 seconds.
- **Screen transitions**: 1-2 seconds for most navigation.
- **Data-loading screens** (recharge plans, bill fetch, history): 2-4 seconds.
- **QR scanner startup**: 2-3 seconds for camera initialization.
- Wait at least 2 seconds after any tap before reading the screen to allow animations and data loading to complete.
