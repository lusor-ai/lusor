//! Runtime tuning settings validation and state for the iOS runner.
//!
//! Mirrors the `POST /driver/settings` contract: all-or-nothing updates,
//! strict range checks, exclusion-candidate validation, and a generation
//! counter that increments whenever active values change.

#![forbid(unsafe_code)]

use std::collections::{BTreeMap, HashSet};
use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Number, Value};

/// Key name for the exclusion-candidates setting.
pub const EXCLUSION_CANDIDATES_KEY: &str = "exclusion_candidates";

/// Maximum number of exclusion candidate lists accepted in one push.
pub const EXCLUSION_CANDIDATES_MAX: usize = 4;

/// Largest settings version accepted (exact IEEE-754 integer bound `2^53`).
pub const SETTINGS_VERSION_MAX: u64 = 9_007_199_254_740_992;

/// Accessibility attribute names that a slow-screen exclusion may omit.
pub const EXCLUDABLE_ATTRIBUTES: &[&str] = &[
    "UserTestingElements",
    "IsUserInteractionEnabled",
    "SystemAutomationProperties",
    "WindowContextId",
    "HorizontalSizeClass",
    "VerticalSizeClass",
    "BannerIsStickyAttribute",
    "WindowDisplayId",
    "URL",
    "ViewControllerTitle",
    "ViewControllerClassName",
    "AutomationType",
    "ElementBaseType",
];

/// Specification for one numeric runtime setting.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SettingSpec {
    /// Wire key name.
    pub key: &'static str,
    /// Default value when not pushed.
    pub default: f64,
    /// Inclusive lower bound.
    pub min: f64,
    /// Inclusive upper bound.
    pub max: f64,
}

/// Complete table of numeric iOS runner settings with defaults and bounds.
pub const SETTING_SPECS: &[SettingSpec] = &[
    SettingSpec {
        key: "slow_read_ms",
        default: 1000.0,
        min: 50.0,
        max: 60_000.0,
    },
    SettingSpec {
        key: "exclusion_gain",
        default: 0.8,
        min: 0.1,
        max: 1.0,
    },
    SettingSpec {
        key: "read_budget_ms",
        default: 15_000.0,
        min: 1000.0,
        max: 17_000.0,
    },
    SettingSpec {
        key: "read_budget_margin_ms",
        default: 1000.0,
        min: 1000.0,
        max: 5000.0,
    },
    SettingSpec {
        key: "detection_read_max_ms",
        default: 4000.0,
        min: 0.0,
        max: 15_000.0,
    },
    SettingSpec {
        key: "slow_cells_budget_ms",
        default: 1000.0,
        min: 0.0,
        max: 5000.0,
    },
    SettingSpec {
        key: "list_drag_press_ms",
        default: 50.0,
        min: 0.0,
        max: 500.0,
    },
    SettingSpec {
        key: "scroll_to_drag_velocity",
        default: 600.0,
        min: 50.0,
        max: 4000.0,
    },
    SettingSpec {
        key: "scroll_to_drag_hold_ms",
        default: 300.0,
        min: 0.0,
        max: 2000.0,
    },
    SettingSpec {
        key: "scroll_to_drag_share",
        default: 0.6,
        min: 0.1,
        max: 1.0,
    },
    SettingSpec {
        key: "scroll_to_ax_timeout_ms",
        default: 3000.0,
        min: 100.0,
        max: 5000.0,
    },
    SettingSpec {
        key: "scroll_to_budget_ms",
        default: 15_000.0,
        min: 1000.0,
        max: 15_000.0,
    },
    SettingSpec {
        key: "idle_timeout_default_ms",
        default: 3000.0,
        min: 100.0,
        max: 15_000.0,
    },
    SettingSpec {
        key: "settle_max_ms",
        default: 1500.0,
        min: 0.0,
        max: 1500.0,
    },
    SettingSpec {
        key: "back_swipe_ms",
        default: 300.0,
        min: 50.0,
        max: 2000.0,
    },
    SettingSpec {
        key: "tree_read_ax_timeout_ms",
        default: 4000.0,
        min: 1000.0,
        max: 5000.0,
    },
];

/// Slack allowed below an idle wait's bound before the wait counts as having
/// used that bound, in seconds.
pub const IDLE_SLACK_SECONDS: f64 = 0.1;

/// Share of the bound the slack may never exceed.
pub const IDLE_SLACK_FRACTION: f64 = 0.1;

/// Whether an idle wait that took `took_seconds` ran into its `timeout_seconds`
/// bound rather than finding the app idle.
///
/// `XCTest`'s quiescence wait returns nothing at all, so elapsed time is the only
/// signal available: a wait that finds the app idle returns at once, and one
/// that does not burns the whole bound. The slack separating the two is
/// [`IDLE_SLACK_SECONDS`], but never more than [`IDLE_SLACK_FRACTION`] of the
/// bound itself. A flat 100 ms is the entire bound at the 100 ms floor of
/// `idle_timeout_default_ms`, which leaves no room to separate anything and
/// reports every wait at the floor as having run out.
///
/// A measurement that is not finite is not judged a timeout, because it carries
/// no information either way.
#[must_use]
pub fn idle_wait_used_bound(took_seconds: f64, timeout_seconds: f64) -> bool {
    if !took_seconds.is_finite() || !timeout_seconds.is_finite() {
        return false;
    }
    let slack = IDLE_SLACK_SECONDS.min(timeout_seconds * IDLE_SLACK_FRACTION);
    took_seconds >= timeout_seconds - slack
}

/// Wire shape returned by `POST /driver/settings` and reported under `GET /status`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ActiveSettings {
    /// Pushed version (`0` when all settings are at defaults).
    pub version: u64,
    /// Full map of active settings (numeric keys plus `exclusion_candidates`).
    pub values: BTreeMap<String, Value>,
}

/// Validation failure produced by [`SettingsStore::apply_json`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettingsError {
    /// Error message formatted for the HTTP 400 `{"error": ...}` payload.
    pub message: String,
}

impl fmt::Display for SettingsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for SettingsError {}

/// In-memory runtime settings store with all-or-nothing validation.
#[derive(Debug, Clone)]
pub struct SettingsStore {
    default_slow_read_ms: f64,
    pushed_numbers: BTreeMap<String, f64>,
    pushed_candidates: Option<Vec<Vec<String>>>,
    version: u64,
    generation: u64,
}

impl Default for SettingsStore {
    fn default() -> Self {
        Self::new()
    }
}

impl SettingsStore {
    /// Creates a store initialized from defaults, honoring a valid `LUSOR_SLOW_READ_MS`
    /// environment override (`50..=60000`).
    #[must_use]
    pub fn new() -> Self {
        let slow_read_ms = std::env::var("LUSOR_SLOW_READ_MS")
            .ok()
            .and_then(|raw| raw.trim().parse::<f64>().ok())
            .filter(|val| val.is_finite() && (50.0..=60_000.0).contains(val))
            .unwrap_or(1000.0);
        Self::with_default_slow_read_ms(slow_read_ms)
    }

    /// Creates a store with an explicit default `slow_read_ms` (clamped to `50..=60000`
    /// only when valid; falls back to `1000.0` otherwise).
    #[must_use]
    pub fn with_default_slow_read_ms(slow_read_ms: f64) -> Self {
        let default_slow_read_ms =
            if slow_read_ms.is_finite() && (50.0..=60_000.0).contains(&slow_read_ms) {
                slow_read_ms
            } else {
                1000.0
            };
        Self {
            default_slow_read_ms,
            pushed_numbers: BTreeMap::new(),
            pushed_candidates: None,
            version: 0,
            generation: 0,
        }
    }

    /// Returns the active numeric value for `key`, or `None` when `key` is unknown.
    #[must_use]
    pub fn value(&self, key: &str) -> Option<f64> {
        let spec = find_spec(key)?;
        if let Some(&pushed) = self.pushed_numbers.get(key) {
            return Some(pushed);
        }
        if key == "slow_read_ms" {
            Some(self.default_slow_read_ms)
        } else {
            Some(spec.default)
        }
    }

    /// Returns the active ordered exclusion candidate lists.
    #[must_use]
    pub fn exclusion_candidates(&self) -> Vec<Vec<String>> {
        if let Some(pushed) = &self.pushed_candidates {
            return pushed.clone();
        }
        default_exclusion_candidates()
    }

    /// Returns the active settings version (`0` for defaults).
    #[must_use]
    pub const fn version(&self) -> u64 {
        self.version
    }

    /// Returns the generation counter, incremented whenever a push changes the pushed values.
    #[must_use]
    pub const fn generation(&self) -> u64 {
        self.generation
    }

    /// Builds the full `{version, values}` response snapshot.
    #[must_use]
    pub fn active_settings(&self) -> ActiveSettings {
        let mut values = BTreeMap::new();
        for spec in SETTING_SPECS {
            let val = self.value(spec.key).unwrap_or(spec.default);
            values.insert(spec.key.to_owned(), number_to_json(val));
        }
        let candidates = self
            .exclusion_candidates()
            .into_iter()
            .map(|group| Value::Array(group.into_iter().map(Value::String).collect()))
            .collect();
        values.insert(
            EXCLUSION_CANDIDATES_KEY.to_owned(),
            Value::Array(candidates),
        );
        ActiveSettings {
            version: self.version,
            values,
        }
    }

    /// Validates and applies a `POST /driver/settings` JSON payload all-or-nothing.
    ///
    /// # Errors
    ///
    /// Returns [`SettingsError`] if the JSON is malformed, contains unknown fields or
    /// settings, or violates any type or range constraint. On error, state is untouched.
    pub fn apply_json(&mut self, request_json: &str) -> Result<ActiveSettings, SettingsError> {
        let parsed: Value = serde_json::from_str(request_json).map_err(|_| SettingsError {
            message: "invalid_param: body must be a JSON object".to_owned(),
        })?;
        let Some(body) = parsed.as_object() else {
            return Err(SettingsError {
                message: "invalid_param: body must be a JSON object".to_owned(),
            });
        };
        self.apply_object(body)
    }

    /// Validates and applies a parsed JSON object all-or-nothing.
    ///
    /// # Errors
    ///
    /// Returns [`SettingsError`] on any invalid field, version, type, or range.
    pub fn apply_object(
        &mut self,
        body: &Map<String, Value>,
    ) -> Result<ActiveSettings, SettingsError> {
        for field in body.keys() {
            if field != "version" && field != "values" {
                return Err(SettingsError {
                    message: format!("invalid_param: unknown field '{field}'"),
                });
            }
        }
        let version = parse_version(body.get("version"))?;
        let Some(values) = body.get("values").and_then(Value::as_object) else {
            return Err(SettingsError {
                message: "invalid_param: values must be an object".to_owned(),
            });
        };

        let mut keys: Vec<&String> = values.keys().collect();
        keys.sort();

        let mut accepted_numbers = BTreeMap::new();
        let mut accepted_candidates: Option<Vec<Vec<String>>> = None;

        for key in keys {
            let value = &values[key];
            if key == EXCLUSION_CANDIDATES_KEY {
                accepted_candidates = Some(parse_exclusion_candidates(value)?);
                continue;
            }
            let Some(spec) = find_spec(key) else {
                return Err(SettingsError {
                    message: format!("unknown_setting: {key}"),
                });
            };
            let Some(num) = value.as_f64().filter(|v| v.is_finite()) else {
                return Err(SettingsError {
                    message: format!("invalid_param: {key} must be a number"),
                });
            };
            if num < spec.min || num > spec.max {
                return Err(SettingsError {
                    message: format!(
                        "out_of_range: {key} must be {} to {}, got {}",
                        format_number(spec.min),
                        format_number(spec.max),
                        format_number(num)
                    ),
                });
            }
            accepted_numbers.insert(key.clone(), num);
        }

        if accepted_numbers != self.pushed_numbers || accepted_candidates != self.pushed_candidates
        {
            self.generation = self.generation.saturating_add(1);
        }
        self.pushed_numbers = accepted_numbers;
        self.pushed_candidates = accepted_candidates;
        self.version = version;

        Ok(self.active_settings())
    }
}

fn find_spec(key: &str) -> Option<&'static SettingSpec> {
    SETTING_SPECS.iter().find(|spec| spec.key == key)
}

fn default_exclusion_candidates() -> Vec<Vec<String>> {
    vec![
        EXCLUDABLE_ATTRIBUTES
            .iter()
            .map(|&name| name.to_owned())
            .collect(),
        vec!["UserTestingElements".to_owned()],
    ]
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn parse_version(raw: Option<&Value>) -> Result<u64, SettingsError> {
    let invalid = || SettingsError {
        message: "invalid_param: version must be an integer of at least 1".to_owned(),
    };
    let Some(value) = raw else {
        return Err(invalid());
    };
    if let Some(int_val) = value.as_u64() {
        if (1..=SETTINGS_VERSION_MAX).contains(&int_val) {
            return Ok(int_val);
        }
        return Err(invalid());
    }
    if let Some(float_val) = value.as_f64() {
        if float_val.is_finite()
            && (1.0..=9_007_199_254_740_992.0).contains(&float_val)
            && float_val.fract() == 0.0
        {
            return Ok(float_val as u64);
        }
    }
    Err(invalid())
}

fn parse_exclusion_candidates(value: &Value) -> Result<Vec<Vec<String>>, SettingsError> {
    let shape = || {
        SettingsError {
        message: format!(
            "invalid_param: {EXCLUSION_CANDIDATES_KEY} must be up to {EXCLUSION_CANDIDATES_MAX} lists, each of 1 to {} distinct names of {}",
            EXCLUDABLE_ATTRIBUTES.len(),
            EXCLUDABLE_ATTRIBUTES.join(", ")
        ),
    }
    };
    let Some(outer) = value.as_array() else {
        return Err(shape());
    };
    if outer.len() > EXCLUSION_CANDIDATES_MAX {
        return Err(shape());
    }
    let allowed: HashSet<&str> = EXCLUDABLE_ATTRIBUTES.iter().copied().collect();
    let mut parsed = Vec::with_capacity(outer.len());
    for candidate in outer {
        let Some(items) = candidate.as_array() else {
            return Err(shape());
        };
        if items.is_empty() {
            return Err(shape());
        }
        let mut seen = HashSet::with_capacity(items.len());
        let mut group = Vec::with_capacity(items.len());
        for item in items {
            let Some(name) = item.as_str() else {
                return Err(shape());
            };
            if !allowed.contains(name) || !seen.insert(name) {
                return Err(shape());
            }
            group.push(name.to_owned());
        }
        parsed.push(group);
    }
    Ok(parsed)
}

#[allow(clippy::cast_possible_truncation)]
fn number_to_json(value: f64) -> Value {
    let normalized = if value == 0.0 { 0.0 } else { value };
    if normalized.is_finite()
        && normalized.fract() == 0.0
        && (-9_007_199_254_740_992.0..=9_007_199_254_740_992.0).contains(&normalized)
    {
        Value::Number(Number::from(normalized as i64))
    } else {
        Number::from_f64(normalized).map_or(Value::Null, Value::Number)
    }
}

#[allow(clippy::cast_possible_truncation)]
fn format_number(value: f64) -> String {
    let normalized = if value == 0.0 { 0.0 } else { value };
    if normalized.is_finite()
        && normalized.fract() == 0.0
        && (-9_007_199_254_740_992.0..=9_007_199_254_740_992.0).contains(&normalized)
    {
        (normalized as i64).to_string()
    } else {
        normalized.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_and_push_replacement_work_all_or_nothing() {
        let mut store = SettingsStore::with_default_slow_read_ms(1000.0);
        assert_eq!(store.version(), 0);
        assert_eq!(store.generation(), 0);
        assert_eq!(store.value("slow_read_ms"), Some(1000.0));
        assert_eq!(store.value("exclusion_gain"), Some(0.8));
        assert_eq!(store.exclusion_candidates().len(), 2);

        let active = store
            .apply_json(r#"{"version": 1, "values": {"slow_read_ms": 2500, "exclusion_candidates": [["URL"]]}}"#)
            .expect("valid settings push should succeed");
        assert_eq!(active.version, 1);
        assert_eq!(store.generation(), 1);
        assert_eq!(store.value("slow_read_ms"), Some(2500.0));
        assert_eq!(store.exclusion_candidates(), vec![vec!["URL".to_owned()]]);

        // Re-applying identical values does not bump generation.
        let active2 = store
            .apply_json(r#"{"version": 2, "values": {"slow_read_ms": 2500, "exclusion_candidates": [["URL"]]}}"#)
            .expect("identical values push should succeed");
        assert_eq!(active2.version, 2);
        assert_eq!(store.generation(), 1);

        // Omitted keys return to default and bump generation.
        store
            .apply_json(r#"{"version": 3, "values": {}}"#)
            .expect("empty values resets to defaults");
        assert_eq!(store.generation(), 2);
        assert_eq!(store.value("slow_read_ms"), Some(1000.0));
        assert_eq!(store.exclusion_candidates().len(), 2);
    }

    #[test]
    fn rejects_invalid_inputs_without_mutating_state() {
        let mut store = SettingsStore::with_default_slow_read_ms(1000.0);
        store
            .apply_json(r#"{"version": 1, "values": {"back_swipe_ms": 500}}"#)
            .expect("initial apply");

        let err = store
            .apply_json(r#"{"version": 2, "values": {}, "extra": 1}"#)
            .unwrap_err();
        assert_eq!(err.message, "invalid_param: unknown field 'extra'");

        let err = store
            .apply_json(r#"{"version": 0, "values": {}}"#)
            .unwrap_err();
        assert_eq!(
            err.message,
            "invalid_param: version must be an integer of at least 1"
        );

        let err = store
            .apply_json(r#"{"version": 2, "values": {"nope": 1}}"#)
            .unwrap_err();
        assert_eq!(err.message, "unknown_setting: nope");

        let err = store
            .apply_json(r#"{"version": 2, "values": {"back_swipe_ms": true}}"#)
            .unwrap_err();
        assert_eq!(err.message, "invalid_param: back_swipe_ms must be a number");

        let err = store
            .apply_json(r#"{"version": 2, "values": {"back_swipe_ms": 9999}}"#)
            .unwrap_err();
        assert_eq!(
            err.message,
            "out_of_range: back_swipe_ms must be 50 to 2000, got 9999"
        );

        let err = store
            .apply_json(r#"{"version": 2, "values": {"exclusion_candidates": [["URL", "URL"]]}}"#)
            .unwrap_err();
        assert!(err
            .message
            .starts_with("invalid_param: exclusion_candidates"));

        // Prior state remains untouched after every error.
        assert_eq!(store.version(), 1);
        assert_eq!(store.value("back_swipe_ms"), Some(500.0));
    }

    /// The legal bounds of an idle wait, in seconds, read from the setting that
    /// defines them so these tests cannot drift from the shipped range.
    fn idle_bounds_seconds() -> (f64, f64) {
        let spec =
            find_spec("idle_timeout_default_ms").expect("idle_timeout_default_ms is a setting");
        (spec.min / 1000.0, spec.max / 1000.0)
    }

    #[test]
    fn an_idle_wait_at_the_floor_that_settles_at_once_has_not_used_its_bound() {
        let (floor, _) = idle_bounds_seconds();
        assert!((floor - 0.1).abs() < f64::EPSILON, "floor moved: {floor}");

        // XCTest returns within a few milliseconds when the app is already idle.
        assert!(!idle_wait_used_bound(0.0, floor));
        assert!(!idle_wait_used_bound(0.003, floor));
        assert!(!idle_wait_used_bound(0.05, floor));
    }

    #[test]
    fn an_idle_wait_that_burns_the_floor_has_used_it() {
        let (floor, _) = idle_bounds_seconds();
        assert!(idle_wait_used_bound(floor, floor));
        assert!(idle_wait_used_bound(0.091, floor));
        assert!(idle_wait_used_bound(0.4, floor));
    }

    #[test]
    fn a_bound_of_a_second_or_more_keeps_a_flat_hundred_ms_of_slack() {
        let (_, ceiling) = idle_bounds_seconds();

        // One second: the fraction and the flat slack meet exactly here.
        assert!(!idle_wait_used_bound(0.899, 1.0));
        assert!(idle_wait_used_bound(0.9, 1.0));

        // The 3 s default.
        assert!(!idle_wait_used_bound(2.89, 3.0));
        assert!(idle_wait_used_bound(2.9, 3.0));

        // The 15 s ceiling.
        assert!(
            (ceiling - 15.0).abs() < f64::EPSILON,
            "ceiling moved: {ceiling}"
        );
        assert!(!idle_wait_used_bound(14.89, ceiling));
        assert!(idle_wait_used_bound(14.9, ceiling));
    }

    #[test]
    fn a_bound_under_a_second_keeps_a_tenth_of_itself_as_slack() {
        assert!(!idle_wait_used_bound(0.44, 0.5));
        assert!(idle_wait_used_bound(0.45, 0.5));

        assert!(!idle_wait_used_bound(0.17, 0.2));
        assert!(idle_wait_used_bound(0.18, 0.2));
    }

    #[test]
    fn an_unreadable_measurement_is_not_judged_a_timeout() {
        assert!(!idle_wait_used_bound(f64::NAN, 3.0));
        assert!(!idle_wait_used_bound(3.0, f64::NAN));
        assert!(!idle_wait_used_bound(f64::INFINITY, 3.0));
        assert!(!idle_wait_used_bound(3.0, f64::INFINITY));
    }
}
