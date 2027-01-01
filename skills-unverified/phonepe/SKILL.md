---
name: phonepe
description: Guide for navigating the PhonePe UPI payments, recharges, bills, and financial services app on Android
keywords: [payments, upi, money transfer, recharge, bills, wallet, india, fintech]
platform: android
app_package: com.phonepe.app
author: rajput10hemant-max
---

# PhonePe

India's leading UPI payments app with 500M+ users. Supports money transfers via UPI, mobile recharges, bill payments, investments, insurance, and more.

## App Launch

```
phone_open com.phonepe.app
```

Cold start takes 3 to 5 seconds. The app opens to the Home tab. On launch a promotional bottom sheet or full-screen banner may appear. Dismiss it by tapping the X or close icon at the top right of the overlay. If a permissions dialog appears (location, notifications), tap "Allow" or "Deny" depending on the task. Location is not required for most payment flows.

## Login and Authentication

PhonePe requires a linked mobile number and bank account. If the app shows a login or registration screen, **stop and report that the app requires sign-in. Do not enter credentials.**

For sensitive actions (sending money, checking balance), the app prompts for a UPI PIN on a custom secure keypad. **Never enter or guess a UPI PIN. If a UPI PIN screen appears, stop and report it to the user.**

## Home Screen Layout

The home screen is a vertically scrollable page. The accessibility tree title reads "Profile". Sections from top to bottom:

### Top Bar

- **Profile** (content-desc="Profile", top left): yellow circle with QR code overlay (content-desc="QR Code"). Tapping opens user profile and settings.
- **Help** (content-desc="Help", top right): question mark icon. Opens help and support.
- Between them: a rotating promotional banner. Content changes frequently (examples observed: "Buy 24K Gold daily at just ₹10", "Daily Mutual Fund SIP @ ₹10", "Get 4 free Lounge Access"). Ignore this banner unless the task specifically asks about it.

### Money Transfers Section

Section header text: "Money Transfers". Contains an "Earn flat ₹50" promotional label. Four circular tappable icons in a row:

- **To Mobile Number** (content-desc="To Mobile\nNumber, Offers"): send money to a phone number via UPI. Shows an "Offers" badge.
- **To Bank & Self A/c** (content-desc="To Bank &\nSelf A/c"): send money to a bank account or transfer between own accounts.
- **PhonePe Wallet** (content-desc="PhonePe\nWallet, Offer"): add money to or send from PhonePe wallet. Shows an "Offer" badge.
- **Check Balance** (content-desc="Check\nBalance"): check linked bank account balance. Triggers UPI PIN entry.

### Promotional Strip

A horizontally scrollable strip below Money Transfers. Observed texts include "Start saving in pure Silver", "Save in pure Platinum daily", "Daily Mutual Fund SIP @ ₹10". These rotate on each visit. Ignore unless the task specifically asks about gold, silver, or platinum.

### Recharge & Bills Section

Section header text: "Recharge & Bills". Four icons in a row:

- **Mobile Recharge** (text="Mobile\nRecharge")
- **Rent via Credit Card** (text="Rent via Credit Card")
- **Electricity Bill** (text="Electricity\nBill")
- **Loan Repayment** (text="Loan\nRepayment")

Below the icons: a contextual banner (observed: "Book an LPG cylinder") and a **"More"** button (content-desc="More Recharge & Bills") that opens the full list of bill payment categories.

### Loans Section

Section header text: "Loans". Icons: Personal Loan, Mutual Funds Loan, Gold Loan, Credit Score. A promotional banner appears below (observed: "Check credit score for FREE"). "More Loans" link (content-desc="More Loans") at the bottom.

### Gold, Silver & Platinum Section

Section header text: "Gold, Silver & Platinum". Icons: Daily Gold with ₹10, Buy Gold, Daily Silver with ₹10, Buy Silver. A promotional banner appears (observed: "Gold loans start @ 0.79% p.m", "Did you know?"). "More Gold, Silver & Platinum" link (content-desc="More Gold, Silver & Platinum").

### Insurance Section

Section header text: "Insurance". Icons: Bike, Car, Health, Life. Promotional banner (observed: "₹50K Dengue cover at ₹59/yr*"). "More Insurance" link.

### Mutual Funds & Deposits Section

Section header text: "Mutual Funds & Deposits". Icons: Best SIP Funds, High Growth Funds, FD & Daily Deposit, Daily SIP with ₹10. Promotional banner (observed: "Start a SIP in 5 seconds"). "More Mutual Funds & Deposits" link.

### Travel & Transit Section

Section header text: "Travel & Transit". Icons: Flight, Bus, Train, Hotel. Promotional banner (observed: "Save up to 30% on Hotels"). "More Travel & Transit" link.

### New Credit Card Section

Icons: PhonePe HDFC card, PhonePe SBI card, Credit Builder Card, Axis Credit Card.

### Offers & Rewards Section

Icons: Offer Zone, Brand Vouchers, Subscriptions, Google Play. Promotional banner (observed: "Explore most popular offers"). "More Offers & Rewards" link.

### PhonePe Invest Section

Shows stock tickers (observed: "State Bank of India" with price "1,071.70", "Tata Consultancy Services Ltd." with "2,432.40", labeled "Previous closing price"). "Explore PhonePe Invest" link. Disclaimer text about market risks.

### Entertainment Hub

Section header text: "Entertainment Hub". Icons: Story TV (content-desc="Story TV"), Best Dramas (content-desc="Best Dramas"), Top Shows (content-desc="Top Shows"), Hit Series (content-desc="Hit Series").

## Bottom Navigation Bar

The bottom nav bar is always visible with 5 tappable areas. Real resource IDs observed from the accessibility tree:

- **Home** (resource-id="bottom_nav_Home_tag", text="Home"): main dashboard, default landing tab.
- **Search** (resource-id="bottom_nav_Search_tag", text="Search"): search for contacts, billers, services.
- **Scan QR** (resource-id="bottom_nav_qr_tag", content-desc="Scan Qr"): center button, larger purple circular icon. Opens camera to scan QR codes for payment. This is not a tab; it opens a camera overlay.
- **Alerts** (resource-id="bottom_nav_Alerts_tag", text="Alerts"): notifications and payment requests. May show a badge count.
- **History** (resource-id="bottom_nav_History_tag", text="History"): transaction history list.

## Key Task Flows

### Sending Money to a Mobile Number

1. From Home, tap the icon with content-desc "To Mobile\nNumber, Offers" in the Money Transfers section.
2. The "To Mobile Number" screen opens. Top bar has three icons: a refresh button (left), a help button with question mark icon (center right), and a three-dot menu (right).
3. The three-dot menu contains options: "Reminders", "Blocked Contacts", and "Mark All as Read".
4. Below the top bar: a text label reads "Send money to any UPI app" with examples (PhonePe, BHIM, GPay, Paytm).
5. A search bar allows searching contacts by name or number.
6. Below the search bar: a "Split Expenses" option. Tapping it shows a dropdown of contacts to send split requests, and an option to "Create New Group".
7. Below that: the full contacts list is displayed.
8. Select a contact from the list. Enter the amount on the amount screen.
9. **Ask the user before proceeding.** The next step requires a UPI PIN. Do not proceed past the amount entry screen unless the user explicitly asks to complete the payment.
10. Going back from this screen shows "Payment and Chat" history: profile pictures, names, amount sent or received, and date on the right side. A "New Payment" button allows starting a fresh payment.

### Sending Money to a Bank Account

1. From Home, tap the icon with content-desc "To Bank &\nSelf A/c".
2. The screen opens with a header: "Send money, zero wait time, zero fees. Add receipt and pay up to one lakh per day instantly."
3. Two large buttons appear:
   - **To Self Account**: transfer money between own linked bank accounts.
   - **To Account Number and IFSC Code**: send money to any bank account.
4. Below the buttons: a **To UPI ID and Number** option for sending payment via UPI ID or phone number.

**To Self Account flow:**
1. Tap "To Self Account". A list of linked bank accounts appears (e.g., "Axis Bank" with last four digits of account number, branch name below).
2. A "Self Account" button at the bottom right allows adding another linked account.
3. An information button appears at top right.
4. Select source and destination accounts, enter amount.
5. **Ask the user before proceeding.** UPI PIN required next.

**To Account Number and IFSC flow:**
1. Tap "To Account Number and IFSC Code". The screen shows "Select receiver bank" with a search bar.
2. Below the search bar: six popular banks are listed (e.g., Bank of India, Central Bank of India, India Post Payment Bank).
3. Below the popular banks: a full alphabetical list of all supported banks.
4. An information button appears at top right.
5. Select a bank, enter account number and IFSC, enter amount.
6. **Ask the user before proceeding.** UPI PIN required next.

**To UPI ID or Number flow:**
1. Tap "To UPI ID or Number". Shows saved UPI accounts with profile photo, name, UPI ID, and last transaction amount.
2. Each saved account has a three-dot menu with options: "View History", "View Details", "Add Shortcut", "Share", "Block", "Remove".
3. A button at the bottom right allows adding a new UPI ID or number.
4. Select or add a recipient, enter amount.
5. **Ask the user before proceeding.** UPI PIN required next.

### PhonePe Wallet

1. From Home, tap the icon with content-desc "PhonePe\nWallet, Offer".
2. If the wallet is not activated, an activation screen appears with text: "Activate your wallet and get up to 2% cashback." Below that are marketing features: "Top up using credit card, highest up to limit two lakhs", "Withdraw money to your bank account", and "UPI payments".
3. Tapping the "Activate Wallet" button at the bottom starts a three-step process:
   - Step 1: Enter PAN card number, full name, and date of birth as per PAN. Terms and conditions shown below.
   - Step 2: Enter Aadhaar details.
   - Step 3: Other details.
4. An information button appears at top right.
5. **Do not enter PAN, Aadhaar, or any personal identification details. Stop and report that wallet activation requires identity documents.**

### Checking Bank Balance

1. From Home, tap the icon with content-desc "Check\nBalance".
2. The Check Balance screen opens. An information button appears at top right.
3. A promotional banner may appear (observed: "Build 1200 in one month, Save 40 rupees per day in gold"). Tapping it opens a gold savings setup screen with a text field to enter daily saving amount (examples: ₹10, ₹30, ₹50, ₹100). Going back from this screen triggers a confirmation popup: "Continue" or "Go Back".
4. Below the promotion: a list of linked bank accounts (e.g., Axis Bank with last four digits). Below that: PhonePe Wallet (may show "Activate" if not activated) and RuPay Credit Card (may show "Link Now" if not linked). At the bottom: "Add new payment methods, bank account, UPI Lite and more".
5. Tap a bank account to check balance. **This triggers a four-digit UPI PIN entry. Do not enter the PIN. Stop and report.**
6. After entering the PIN (if the user does it themselves), the screen shows "Bank check successful" with bank name, last four digits, and total balance. A promotional ad may appear below, and a "Done" button.
7. Tapping "Done" may trigger an advertisement (e.g., "Get wish credit card today, Apply now"). Dismiss by tapping the X.

### Mobile Recharge

1. From Home, tap "Mobile Recharge" (text="Mobile\nRecharge") in the Recharge & Bills section.
2. The "Mobile Recharge" screen opens (observed title text: "Mobile Recharge"). At the top: a promotional banner (observed: "Recharge with annual plans and get up to 700 cashback on an e-voucher purchase"). Tapping it opens the offer details.
3. Below the banner: a search bar to search contacts by name or number. On the same line, an icon to manually enter a new number for recharge.
4. Below the search bar: "Quick Data Top-up" section showing quick top-up options for recently recharged contacts (observed: "1 GB for ₹19", "1 GB for ₹22").
5. Below that: "Recent Recharges" section listing previously recharged contacts. Each entry shows the carrier logo, person's name, number below the name, and a button to repeat that recharge. Each entry also has a three-dot menu with options: "Update Nickname", "View History" (shows recharge history for that person), and "Delete".
6. Below Recent Recharges: "All Contacts" section listing all phone contacts available for recharge.
7. The app may show a permission prompt: "Allow the app to read text messages and detect when plan validity is about to expire" with an "Allow Access" button. Dismiss or allow depending on the task.

**After selecting a contact or number:**

8. The "Select a Recharge Plan" screen opens. At the top: a carrier-specific banner (observed: Jio branding). Below that: "Suggested Plans" with popular plans (observed: ₹19 for 1 GB one day, ₹349 with Jio Hotstar mobile, unlimited 5G plus 2 GB per day for 28 days). Each plan has a "More Details" button.
9. Below suggested plans: a "Best Selling" section showing yearly and long-term plans. A "See All" button to view the complete list.
10. A search bar allows searching plans by amount or description (e.g., "349 plan", "5GB plan", "one day plan").
11. Filter options available: validity filter (yearly, 84 days, 56 days, 28 days, one day) and data filter (unlimited 5G plus 2 GB per day, 1.5 GB per day, 1 GB, 0.5 GB per day). Filters can be combined.
12. Horizontal category tabs: Popular, Unlimited 5G plus 4G, Data Add-on, True 5G Unlimited, Jio Special, Yearly Plans, OTT Entertainment, Young and Gaming, 5G Unlimited Upgrades, Young Smartphones, 4G Feature Phone Plans, Jio Number, International Roaming, ISD Top Up, All Plans.
13. Plans are listed below the tabs with details: price, validity in days, data per day, and features.

**After selecting a plan:**

14. The plan details screen shows full plan breakdown. At the bottom: a "Proceed to Pay" button.
15. **Ask the user before tapping "Proceed to Pay".**
16. If the user confirms, the payment method selection screen appears. Options include linked UPI bank accounts and additional methods: "Add Bank Account", "Add Credit Card/Debit Card", "Add RuPay", and "UPI".
17. At the bottom: the main "Pay ₹[amount]" button. If fingerprint authentication is enabled, the button shows a fingerprint icon. Otherwise, a four-digit UPI PIN entry is required.
18. **Do not tap the Pay button or enter the UPI PIN. Stop and report the amount and selected plan to the user.**

### Paying Electricity Bill

1. From Home, tap "Electricity Bill" (text="Electricity\nBill") in Recharge & Bills.
2. Select the electricity provider from the list or search.
3. Enter the consumer number or account ID.
4. The app fetches the bill amount. Wait 2 to 3 seconds for data to load.
5. **Ask the user before confirming payment.**

### Viewing Transaction History

1. Tap "History" (resource-id="bottom_nav_History_tag") in the bottom nav bar.
2. The history screen opens. Top bar shows "My Statements" link (content-desc="My Statements") and a "Filter" button (content-desc="Filter").
3. Transactions are grouped by month (observed header: "January 2027").
4. Each entry shows: recipient or sender name, amount (e.g., "+ ₹1", "+ ₹10.5"), relative timestamp (e.g., "1 hour ago"), and "Cashback from PhonePe" for cashback entries.
5. Tap a transaction to see full details.

### Using Search

1. Tap "Search" (resource-id="bottom_nav_Search_tag") in the bottom nav bar.
2. The search screen opens with a search field (resource-id="com.phonepe.app:id/search_details_container"), a "Voice Search" button (content-desc="Voice Search"), and "Ask PhonePe AI" option.
3. Below the search field: "New for you" section with suggestions (observed: "Set up UPI Circle", "Pay for your loved ones anytime").
4. "Try searching for" section with popular queries (observed: "Show my unpaid bills", "Book my metro ticket", "Check my credit score").
5. "Popular" section with quick-access icons (observed: Mobile Recharge, FASTag Recharge, Loan Repayment, Credit Score).
6. Type a contact name, phone number, biller name, or service. Results show matching contacts, billers, and app sections.

### Scanning QR Code

1. Tap "Scan QR" (resource-id="bottom_nav_qr_tag", content-desc="Scan Qr") in the center of the bottom nav bar.
2. The camera opens. Point at a QR code.
3. If a valid UPI QR is detected, it auto-fills the recipient and amount.
4. **Ask the user before confirming payment.**

## Quirks and Pitfalls

- **Promotional overlays on launch**: The app frequently shows promotional bottom sheets, full-screen offers, or banner cards on launch. Look for an X, close, or "Not Now" button to dismiss. These block interaction with the main UI until dismissed.
- **Dynamic home screen content**: The promotional banners between sections rotate text on every visit. Observed examples across multiple scrapes: "Buy 24K Gold daily at just ₹10" changed to "Daily Mutual Fund SIP @ ₹10" on the next scrape, and "Get 4 free Lounge Access" on a third. Do not rely on exact banner text for navigation. Use section header text (e.g., "Money Transfers", "Recharge & Bills", "Loans") for stable anchors.
- **Crawl instability**: phone-cli crawl stops early on PhonePe because the rotating banners cause row mismatches between reads (observed error: "a row is not the row the map holds at its place"). Use scrape instead of crawl for reliable reads.
- **Very long scrollable home**: The home screen has 10+ screens worth of vertically scrollable content. Scrape captured 10 screens without reaching the end (metadata: "reachedEnd": false). Scrolling back up may trigger the promotional banner area to re-expand with different content.
- **UPI PIN keypad**: The UPI PIN entry screen uses a custom secure keypad that is not readable by the accessibility tree. The digits may be scrambled. Never attempt to interact with this screen.
- **Multiple linked accounts**: Users may have multiple bank accounts linked. When a flow asks to select an account, there may be a list or dropdown. Do not assume which account to select.
- **"Offers" and "Offer" badges**: Many icons in Money Transfers show small green or orange "Offers" or "Offer" badges in content-desc labels. These are visual decorations and do not affect the tap target or flow.
- **Recharge SMS permission prompt**: The Mobile Recharge screen may show a prompt asking to "Allow the app to read text messages" with an "Allow Access" button. This is not a system permission dialog; it is an in-app prompt. Dismiss or allow depending on the task.
- **Back navigation**: The Android back button or back gesture from most sub-screens returns to Home. From Home, back may show an "exit app?" dialog or minimize the app.
- **Screen transitions take time**: Some screens (especially Recharge, Bills, History) take 2 to 4 seconds to load data from the server. Wait for the content to appear before interacting.

## Safety Rules

- **Never confirm a payment.** Do not tap "Pay", "Send", "Confirm", or "Proceed to Pay" unless the user has explicitly asked to complete the payment. Always ask before proceeding.
- **Never enter a UPI PIN.** If a UPI PIN screen appears, stop and report it. The PIN is a secret credential.
- **Never enter login credentials.** If a login, registration, or OTP screen appears, stop and report it.
- **Never change account settings.** Do not modify linked bank accounts, UPI IDs, profile details, or security settings.
- **Do not tap "Buy Now" or "Invest" buttons** in Gold, Mutual Funds, or Insurance sections unless explicitly asked.
- **Do not tap "Allow Access"** on SMS or notification permission prompts unless the user explicitly asks for it.

## Reporting Guidelines

When reporting what you see on a PhonePe screen, include:
- The current screen name or section visible.
- Any amounts, account names, or transaction details visible (but mask full account numbers and show only last 4 digits).
- The status of any transaction (Success, Failed, Pending).
- Whether any overlay, popup, or bottom sheet is blocking the main UI.

Do not include:
- Full bank account numbers or UPI IDs.
- UPI PIN or any security credentials.
- Personal identification details beyond what is needed for the task.

## Timing Guidelines

- App cold start: 3 to 5 seconds.
- Screen transitions: 1 to 2 seconds for most navigation.
- Data loading screens (recharge plans, bill fetch, history): 2 to 4 seconds.
- QR scanner startup: 2 to 3 seconds for camera initialization.
- Wait at least 2 seconds after any tap before reading the screen to allow animations and data loading to complete.
