---
name: web-browser
description: Open websites in a phone web browser such as Chrome, Brave, Samsung Internet, Firefox, Edge, Opera or DuckDuckGo. Use when the task names a website, web address or URL (such as example.com), or asks to open, visit, go to or browse a site or the web in any browser.
keywords: [browser, website, url, address, web page, new tab, chrome, brave, samsung internet, firefox, edge, opera]
platform: android
app_package: [com.android.chrome, com.brave.browser, com.sec.android.app.sbrowser, org.mozilla.firefox, com.microsoft.emmx, com.opera.browser, com.duckduckgo.mobile.android]
---

# Web browsers

## Opening a site on another domain
On Android, unless the task names another browser, call `device_openApp({url})` with the address. It opens the site in a new Chrome tab without touching the tab in front, and returns the address once it has loaded.

If that call fails or isn't available:
1. Open a new tab first. Tap the tab switcher (the button that shows the tab count) and then its new tab button ("+" or "New tab"), or choose "New tab" in the browser menu. If neither is visible, press Home, long-press the browser's icon and choose "New tab".
2. Type the address in the new tab's address bar.
3. Press Enter to load it.

Never type a different domain into a tab that is already open, including the one in front.

## Staying on the same domain
Following a link or a search on the site the current tab already shows may stay in that tab, unless that tab shows Lusor.

## A tab showing Lusor
A tab showing the Lusor app or site (lusor.ai or any of its subdomains) is the user's. Never type into it, tap in its page, press Back on it, reload it or close it. Leave it as it is and work in a new tab.

## Before reporting
Wait for the page to load, check the address bar shows the requested site, then read the page and report what it shows.
