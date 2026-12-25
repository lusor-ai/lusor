---
name: imdb
description: "Look up a movie or TV title in the IMDb Android app and read its year, IMDb rating, vote count, director or creator, and top cast. Use for read-only title lookups, including when several titles share the same name. Works signed out: never signs in, rates, reviews or edits a watchlist."
keywords: [imdb, movie, film, tv show, rating, votes, cast, director, metascore]
platform: android
app_package: com.imdb.mobile
author: StarGaze870
---

# IMDb: look up a title and read its details

This skill only reads. It does not cover rating, reviewing, lists or accounts.

Read a fresh screen after every action. Trailers and ads keep changing the page, so on `stale_ref` read again and retry.

## Open the app
- Open `com.imdb.mobile`. A first launch shows three screens. Handle each one, then read again:
  1. "Welcome to IMDb": tap "Continue" (`welcome_dialog_continue`), the only button.
  2. "Sign In": tap "Not now" (`not_now_button`). Never create an account or sign in.
  3. "Never miss what's next": tap "Not now" (`not_now`). Never turn on notifications.
- Later launches reopen the page IMDb was left on, often an old title page. If the search box `editorial_search_button` is not on screen, tap the Home tab `navigation_home`.
- The Home and Search tabs have no text or description. Find them by id, or as the first and second of the three bottom tabs.

## Search
1. Tap "Search for shows, movies, people…" (`editorial_search_button`) on Home.
2. Fill the "Search IMDb" field (`search_src_text`) with the title. Results appear while typing, with no submit step.
3. Check that the results relate to the title. Right after a first launch the field can hold the title while the list shows promo rows such as "Best Of" and "Comic-Con". Waiting and scrolling do not fix it. Tap "Clear query" (`search_close_btn`) and type the title again.
4. Each result shows the title (`suggestion`), the year (`context_first`) and usually two lead actors (`context_second`). A TV show has a year range and "TV Series" in the year line, such as "2008-2013 TV Series". Match the exact title and the year. A row marked "Franchise" is not the show or movie. Result order changes between searches, so never pick by position.
5. If the match is not visible, press Back once to hide the keyboard, then scroll the list.
6. If the task gives no year and several results share the title, list them with their years and ask which one. Do not pick for the person.

## Read the title page
- Check `title` and `release_date` at the top first. If they do not match, go back and pick another result.
- Scroll down in small steps. The rating is `imdb_rating` followed by "/10", with the vote count in `num_imdb_ratings` below it.
- Keep scrolling to "TOP CAST". Names are `main_line` and roles are `sub_line`. "Director", or "Creator" for a TV show, is just below, with the name in `grouping_fact`.

## Numbers that are not the IMDb rating
- Ads near the top and next to the rating can show their own stars, such as 4.4. Ignore anything labeled "Sponsored".
- "Metascore" is a critic score out of 100. Report it only when asked.
- "More from" rows lower on the page show ratings for other titles.

## Do not act for the person
- Never tap "Rate this", "Add to Watchlist", "Mark as watched", the plus on a poster, the heart on a cast photo, or thumbs up and emoji reactions. If the person asks for one of these, say this skill does not cover it and hand it back to them.
- If a sign-in page appears at any point, tap "Not now" or go back. If neither works, stop and tell the person.
- Do not open ads or links to streaming services or Amazon.
- Do not report or clear "Recent Searches".

## Before finishing
Report the title, year, rating out of 10, vote count, director or creator, and top cast exactly as shown. Name any field that is missing instead of guessing.
