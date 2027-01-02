//! Quoting for the `value:` field of the Lusor `a11y_tree` text.
//!
//! State markers (`Selected`, `Disabled`, `Focused`) follow the value on the same line, and the
//! value itself is written bare. Text that ends like a marker, such as a note reading
//! `Wi-Fi, Disabled`, would then be read back as `Wi-Fi` in a disabled field. Only those values
//! are wrapped in single quotes. Every other value keeps its bare form.

use std::borrow::Cow;

const STATE_MARKER_SUFFIXES: [&str; 4] = [
    ", Keyboard Focused",
    ", Focused",
    ", Disabled",
    ", Selected",
];

/// Returns `true` when `value`, or the text inside its surrounding quotes, ends like a state marker.
fn reads_as_state(value: &str) -> bool {
    let mut inner = value;
    loop {
        let end = inner.trim_end();
        if STATE_MARKER_SUFFIXES
            .iter()
            .any(|marker| end.ends_with(marker))
        {
            return true;
        }
        let Some(next) = unwrap_quotes(inner) else {
            return false;
        };
        inner = next;
    }
}

fn unwrap_quotes(value: &str) -> Option<&str> {
    value.strip_prefix('\'')?.strip_suffix('\'')
}

/// Wraps `value` in single quotes when its ending could be read as a state marker.
#[must_use]
pub fn quote_tree_value(value: &str) -> Cow<'_, str> {
    if reads_as_state(value) {
        Cow::Owned(format!("'{value}'"))
    } else {
        Cow::Borrowed(value)
    }
}

/// Reverses [`quote_tree_value`]. Quotes that belong to the text itself are left alone.
#[must_use]
pub fn unquote_tree_value(raw: &str) -> &str {
    unwrap_quotes(raw)
        .filter(|inner| reads_as_state(inner))
        .unwrap_or(raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_ordinary_values_bare() {
        for value in [
            "",
            "10",
            "It's 1,234",
            "'quoted'",
            "'",
            "Disabled",
            "Selected seats",
            "a, b",
        ] {
            assert_eq!(quote_tree_value(value), value);
            assert_eq!(unquote_tree_value(value), value);
        }
    }

    #[test]
    fn round_trips_values_that_end_like_state_markers() {
        for value in [
            "Wi-Fi, Disabled",
            "Seats, Selected",
            "Stay, Focused",
            "Stay, Keyboard Focused",
            ", Disabled",
            "Wi-Fi, Disabled ",
            "'Wi-Fi, Disabled'",
            "''Wi-Fi, Disabled''",
            "Kids' list, Selected",
            "ćao, Disabled",
        ] {
            let quoted = quote_tree_value(value);
            assert_eq!(quoted, format!("'{value}'"));
            assert_eq!(unquote_tree_value(&quoted), value);
        }
    }
}
