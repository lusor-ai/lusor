# Android Settings: app info, notifications and app data

Tested on an Android 14 emulator (AOSP Settings for API 34).

## Finding the app
- Apps opens a page whose first row reads "All apps" on a phone where no app was opened recently, or "See all N apps" once apps have been used. Read the row instead of expecting one fixed label.
- All apps and each app's App info page are built with Jetpack Compose. On these pages the toolbar icons (back, Search, More options) show up as unnamed buttons at the end of an interactive snapshot, and the snapshot may not name the foreground app. A description selector for "Navigate up" or "Search" still finds them.
- App info shows Open, Disable and Force stop at the top. Disable and Force stop change the phone. Tap them only when the task asks for that exact action, and ask the person first.

## Notifications for one app
- App info > Notifications has one main switch, "All <app> notifications".
- On Android 13 and later, an app that never asked for notification permission shows that switch off with the note "You haven't allowed notifications from this app". Read the switch before acting, because the task may already be done.
- Turning the main switch on adds category rows under it, for example "Other" with its own "Notifications" switch and "Allow notification dot". The page grows, so take a new snapshot before tapping anything below the main switch.
- To turn notifications off again, tap the main switch row by its label and check that the note is back.

## Labels with a special hyphen
- Some rows use a non-breaking hyphen (U+2011) instead of a normal one, for example "Mobile data & Wi‑Fi" on App info and "Auto‑connect" on Network details. A text selector typed with a normal hyphen does not match them. Tap these rows by snapshot ref, or copy the label from the snapshot character for character.
