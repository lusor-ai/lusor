---
name: calculator-plus-plus
description: Use Calculator++ on Android to enter arithmetic expressions, verify results, or open calculation history.
keywords: [calculator++, calculator, arithmetic, calculation history]
platform: android
app_package: org.solovyev.android.calculator
---

# Calculator++

Open `app://org.solovyev.android.calculator`. If a first-run welcome wizard appears (`wizard_welcome_message`), tap `Skip` (`wizard_prev`) and confirm `Yes` (`android:id/button1`) to reach the main calculator screen.

The main screen has an expression editor (`calculator_editor`), a result display (`calculator_display`), and a keypad. Read the current screen to find the keypad and use fresh refs after it changes.

## Calculate

1. If `calculator_editor` is not empty, tap `C` (`cpp_button_clear`) to clear the expression, or `cpp_button_erase` to delete the last character.
2. Enter digits using `cpp_button_0` through `cpp_button_9` and `cpp_button_period` for the decimal point. The basic operators are `cpp_button_plus`, `cpp_button_subtraction`, `cpp_button_multiplication`, `cpp_button_division`, `cpp_button_percent`, and `cpp_button_round_brackets`.
3. Tap `=` (`cpp_button_equals`). Read `calculator_editor` to verify the expression and `calculator_display` to read the evaluated result.

## Additional Panels

- **History:** Tap `cpp_button_history` (bottom-right) to open saved calculations.
- **Memory / Variables / Functions:** Tap `cpp_button_memory`, `cpp_button_vars`, or `cpp_button_functions` along the right column for memory registers, constants, and scientific functions.
- **Menu:** Tap `main_menu` (`More options`, top-right) for settings and additional tools.
