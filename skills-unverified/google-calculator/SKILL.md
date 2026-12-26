---
name: google-calculator
description: Use Google Calculator on Android to preview arithmetic, resume after an uncertain tap without repeating a digit, or correct the last digit of an editable expression.
keywords: [google calculator, arithmetic, preview, repeated digits, backspace, retry]
platform: android
app_package: com.google.android.calculator
---

# Google Calculator

## Find the active expression

Open Google Calculator in the foreground. Return from history to the keypad if needed. Read the editable expression (`formula`) separately from its live answer (`result_preview`). A preview can change while you type. A history row or a result after equals cannot establish what is editable.

Start a new calculation only on a blank display. Continue an existing expression only when the user asks. If unrelated work is present, preserve it and ask before replacing it. If the task expects an existing expression and the field is blank or unreadable, stop before tapping.

## Enter digits and recover from an uncertain tap

1. Read the full formula and check the insertion point. Work out the exact expression the next key should produce. Preserve parentheses, signs, decimal separators and repeated digits.
2. Find the key by its label on the latest screen. Use that screen's reference and sequence number. Tap once.
3. Read the formula again. If the tap response is missing, request a fresh state before taking another action. If the formula is unchanged, allow a brief refresh and read once more. Stop if it is still unchanged, unexpected or ambiguous.
4. Continue only when the whole expression matches. For example, `12+2` and `12+22` both end in `2`. If a fresh read shows `12+22`, the second tap landed. Repeating it would enter `12+222`.

## Correct a digit and verify the preview

For a requested final digit correction, confirm the cursor is at the end. Tap Delete (`del`) once and verify the remaining prefix before entering the replacement. Avoid AC, which clears the expression.

For example, `12+22×3` previews `78`. Deleting the final digit should leave `12+22×`. Entering `4` should give `12+22×4` with preview `100`. If the preview lags, read again without typing. Stop if the answer still disagrees. Leave previews editable and press equals only when the user asks to commit the calculation.
