# MIUI Settings: navigate to Accessibility

Use this Android flow when the phone has MIUI and the Accessibility row is nested under Additional settings. Tested on Redmi 13C 5G with MIUI 14 and Android 13.

## Navigate

1. Begin at the main Settings list. If a search field has focus, dismiss the search first. Stop if the phone is locked and ask the person to unlock it.
2. Find Additional settings by exact text. If it is below the fold, scroll the list in bounded downward steps, read again, and stop if the item cannot be located uniquely.
3. Open Additional settings and read the current screen. MIUI exposes both a section heading, `ACCESSIBILITY`, and a menu row, `Accessibility`. Both were reported as TextView nodes with the resource ID `android:id/title`, so normalized name matching can confuse them.
4. Select the mixed-case menu row, not the uppercase section heading. Use the fresh snapshot reference and sequence instead of a normalized text query or a saved reference. If the intended row is not unique, stop and inspect the current screen rather than guessing.
5. Verify the destination exposes the General, Vision, Hearing and Physical tabs. Do not toggle accessibility or lock screen shortcut settings merely to verify navigation.

## Snapshot-based selection

In local Lusor 0.2.11, the scripting snapshot exposes the shortened resource ID `title`, while the direct state output exposes `android:id/title`. When already on Additional settings, a model-free script can select the exact row:

```js
const s = await phone.snapshot();
if (s.app !== "com.android.settings") {
  throw new Error("Not on Settings. Stopping.");
}
const matches = s.elements.filter(
  e => e.text === "Accessibility" && e.res === "title"
);
if (matches.length !== 1) {
  throw new Error("Accessibility target not unique.");
}
await phone.tap({ ref: matches[0].ref, seq: s.seq });
const final = await phone.snapshot();
const tabs = ["General", "Vision", "Hearing", "Physical"];
if (final.app !== "com.android.settings" ||
    !tabs.every(t => final.elements.some(e => e.text === t))) {
  throw new Error("Accessibility destination not verified.");
}
```

If the screen changes or a reference becomes stale, capture a new snapshot and validate the target again. Never reuse a reference across unrelated screens.

## Related display routes

On the same phone, Reading mode and Text size were both reachable under Display. To inspect these pages, read their controls without changing the schedule, switch or slider. Stop once the requested page is reached rather than repeatedly traversing the entire list. The local evaluation observed repeated swipes and high UI capture latency; a performance improvement for these two routes has not yet been verified.
