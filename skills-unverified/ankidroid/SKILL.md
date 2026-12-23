---
name: ankidroid
description: Find and preview AnkiDroid flashcards on Android, create decks, and add Basic notes without saving a second copy after an interrupted task.
keywords: [ankidroid, anki, flashcard, deck, card browser, basic note, preview]
platform: android
app_package: com.ichi2.anki
author: Sid1249
---

# AnkiDroid

For local tasks, tap **Cancel** if **Log in to AnkiWeb** appears on launch. Leave sync alone.

## Look up a card before writing

1. From the deck list, open the drawer and choose **Card browser**. Check the deck name in the toolbar. To switch, tap that name and choose the target in **Select a deck**. Check the Deck column too, since results can include subdecks.
2. Tap **Search**. Clear any old query. Enter one distinctive word from the front in `search_src_text`. Check the field, then press Enter. Typing alone can leave the previous rows visible. If a long query makes the field disappear, clear the query and try a shorter word.
3. Wait for the results to refresh. A match can come from the back. Tap a candidate row to open **Edit note** and compare the full Front, Back and deck. Use **Navigate up** without saving. If the text is ambiguous, ask which card the user means. Never merge or delete matches automatically.

## Add a Basic note

- Only create a deck if asked. On the deck list tap **Add**, then **Create deck**, enter the name and tap **Create**. Verify the new row. **Create filtered deck** is a different action.
- For a new card, search the target deck first. If the same front and back exist, report the existing card. If the answer differs, ask before changing anything. For an empty list, check for “No cards found” in the intended deck. If uncertain, try another word before adding.
- In Card browser, collapse search and tap **Add**. Confirm the title is **Add**, the type is **Basic**, and the deck is correct. On the deck list the first **Add** opens a menu instead.
- Check both fields. They share `edit_text`. On a blank Basic note the first is **Front** and the second is **Back**. Match the labels before filling, check for sticky values, then read both back.
- Tap **Save** once. The editor stays open for another note. The brief “1 card added” message can disappear. **Navigate up** from the cleared form and search again. After an interruption, check the stored note first. If a draft remains and you cannot verify the save without discarding it, stop and ask. Repeating Save with the same input can create two identical cards.

## Verify without studying

From **Edit note**, tap **Preview**. Wait for the question to render, then tap **Show answer**. The control changes to **Hide answer**. Check the answer itself. Use **Navigate up** twice to return to the results. Avoid the review queue and grading buttons when the user only wants to inspect a card.
