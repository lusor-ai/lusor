\---  
name: flipkart  
description: Navigate and automate the Flipkart Android app when accessibility dumps fail on search or results screens.  
keywords: \[flipkart, shopping, ecommerce, search, android, uiautomator\]  
platform: android  
app\_package: com.flipkart.android  
author: Naman-the-Ace  
\---

\# Flipkart (Android)

\#\# Launch and Search Flow  
1\. Open \`com.flipkart.android\` or tap Flipkart on the launcher.  
2\. Capture \`snapshot \-i\` on the Home screen to locate the Search control (for example \`image "Search"\`).  
3\. Tap Search, enter the query with \`type\`, and submit with \`press enter\`.

\#\# Fallback When uiautomator Is Killed  
\- On search and results views, \`snapshot \-i\`, \`read\`, and \`read \--read hybrid\` can fail with \`uiautomator dump did not emit XML hierarchy: Killed\`.  
\- Fall back to \`screenshot\` and \`live\` inspection rather than retrying \`snapshot \-i\` in a loop.  
\- Re-check screen changes after taps or scrolls because dense views can leave UI state ambiguous without visual confirmation.

