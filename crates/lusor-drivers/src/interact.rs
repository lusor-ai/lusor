//! Generational snapshot interaction engine for deterministic local control.
//!
//! Implements the Tier 1 generational snapshot ref model (`seq`, `e0..eN`,
//! `StaleRefError`) with cross-turn continuity verification and Tier 2 0-based
//! declarative selector targeting (`{ text | desc | res, index? }`), resolving
//! valid-frame non-slider targets directly at box center with zero external
//! vision calls.
//!
//! On iOS (`Platform::Ios`), `fill` on a `PickerWheel` dispatches
//! `/inputs/set_value` without tapping; on Android (`Platform::Android`),
//! `PickerWheel` never calls `set_value` and uses normal tap + text input.

use std::fmt;
use std::thread;
use std::time::Duration;

use lusor_format::{
    is_js_whitespace, js_round_midpoint, trim_js_whitespace, NodeRange, Platform, StructuredNode,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::adb::MAX_TEXT_CHARS;
use crate::uiautomator::ScreenSize;

/// Axis-aligned bounding rectangle formatted as `[x, y, width, height]`.
pub type Frame = [i32; 4];

/// Screen point in device pixels or points.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Point {
    /// Horizontal coordinate.
    pub x: i32,
    /// Vertical coordinate.
    pub y: i32,
}

/// One addressable UI element inside a [`SnapshotScreen`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InteractElement {
    /// Generational snapshot reference (`e0`, `e1`, ...).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
    /// Bounding rectangle `[x, y, width, height]`.
    pub frame: Frame,
    /// Visible text or label.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    /// Accessibility content description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desc: Option<String>,
    /// Resource ID or accessibility identifier.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// Native widget class name.
    pub class: String,
    /// Current control value if reported.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    /// Numeric range metadata for sliders and progress bars.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub range: Option<NodeRange>,
    /// Checked state for toggles/checkboxes when reported (used for continuity checks).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checked: Option<bool>,
    /// Selected state for tabs/chips when reported (used for continuity checks).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected: Option<bool>,
    /// Disabled state when reported (used for continuity checks).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disabled: Option<bool>,
    /// Focused state when reported (for example Android `focused="true"` or iOS focus trait).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub focused: Option<bool>,
}

impl InteractElement {
    /// Builds an [`InteractElement`] from a parsed [`StructuredNode`].
    #[must_use]
    pub fn from_structured_node(node: &StructuredNode) -> Self {
        let width = node.bounds.right.saturating_sub(node.bounds.left);
        let height = node.bounds.bottom.saturating_sub(node.bounds.top);
        Self {
            r#ref: None,
            frame: [node.bounds.left, node.bounds.top, width, height],
            text: node.text.clone(),
            desc: node.content_desc.clone(),
            id: node.resource_id.clone(),
            class: node.class_name.clone(),
            value: None,
            range: node.range,
            checked: node.flags.checked,
            selected: node.flags.selected,
            disabled: (!node.flags.enabled).then_some(true),
            focused: node.flags.focused.then_some(true),
        }
    }

    /// Returns `true` when this element's class name is `PickerWheel` or `XCUIElementTypePickerWheel`.
    #[must_use]
    pub fn is_picker_wheel(&self) -> bool {
        is_picker_wheel(&self.class)
    }

    /// Returns `true` when this element behaves as a slider or seekbar.
    #[must_use]
    pub fn is_slider(&self) -> bool {
        let lower = self.class.to_ascii_lowercase();
        lower.contains("slider")
            || lower.contains("seekbar")
            || self
                .range
                .is_some_and(|r| r.min.is_finite() && r.max.is_finite() && r.max > r.min)
    }

    /// Returns a semantic label (`text`, else `desc`, else `id`), never a raw `eN` ref.
    #[must_use]
    pub fn semantic_label(&self) -> Option<String> {
        for value in [&self.text, &self.desc, &self.id].into_iter().flatten() {
            let trimmed = trim_js_whitespace(value);
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        None
    }

    /// Returns the integer center point of the frame using JavaScript midpoint rounding
    /// when width and height are positive and the center lies within `screen` (if provided).
    #[must_use]
    pub fn frame_center(&self, screen: Option<ScreenSize>) -> Option<Point> {
        let [x, y, w, h] = self.frame;
        if w <= 0 || h <= 0 {
            return None;
        }
        let cx = js_round_midpoint(i64::from(x), i64::from(x) + i64::from(w));
        let cy = js_round_midpoint(i64::from(y), i64::from(y) + i64::from(h));
        if let Some(size) = screen {
            if size.width > 0
                && size.height > 0
                && (cx < 0 || cy < 0 || cx > i64::from(size.width) || cy > i64::from(size.height))
            {
                return None;
            }
        }
        Some(Point {
            x: i32::try_from(cx).ok()?,
            y: i32::try_from(cy).ok()?,
        })
    }
}

/// Returns `true` when `class_name` is `PickerWheel` or `XCUIElementTypePickerWheel`.
#[must_use]
pub fn is_picker_wheel(class_name: &str) -> bool {
    matches!(class_name, "PickerWheel" | "XCUIElementTypePickerWheel")
}

/// Unstamped screen capture returned by an [`InteractBackend`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RawScreen {
    /// Display dimensions if known.
    pub size: Option<ScreenSize>,
    /// Active foreground app identifier if known.
    pub app: Option<String>,
    /// Elements extracted from the current UI hierarchy.
    pub elements: Vec<InteractElement>,
    /// Optional formatted tree text from `lusor-format`.
    pub formatted: Option<String>,
}

/// Stamped snapshot carrying a monotonic `seq` and generational `e0..eN` refs.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SnapshotScreen {
    /// Monotonic generation sequence number for this snapshot.
    pub seq: u64,
    /// Display dimensions if known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<ScreenSize>,
    /// Active foreground app identifier if known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    /// Elements stamped with `e0..eN` refs.
    pub elements: Vec<InteractElement>,
    /// Optional formatted tree text from `lusor-format`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub formatted: Option<String>,
}

/// Declarative selector matching mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SelectorKind {
    /// Matches element `text`.
    Text,
    /// Matches element `desc`, falling back to `text`.
    Desc,
    /// Matches element `id` (exact match, `:id/<value>`, or `/<value>`).
    Res,
}

impl SelectorKind {
    /// Returns the wire key name for this selector kind.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Desc => "desc",
            Self::Res => "res",
        }
    }
}

/// Declarative 0-based selector targeting an element on the live screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Selector {
    /// Attribute matched by this selector.
    pub kind: SelectorKind,
    /// Target string to match.
    pub value: String,
    /// Optional 0-based match index when multiple elements match.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    /// When `true` (default), matches normalized strings exactly; when `false`, matches substrings.
    #[serde(default = "default_exact")]
    pub exact: bool,
}

const fn default_exact() -> bool {
    true
}

impl Selector {
    /// Creates an exact text selector.
    #[must_use]
    pub fn text(value: impl Into<String>) -> Self {
        Self {
            kind: SelectorKind::Text,
            value: value.into(),
            index: None,
            exact: true,
        }
    }

    /// Creates an exact description selector.
    #[must_use]
    pub fn desc(value: impl Into<String>) -> Self {
        Self {
            kind: SelectorKind::Desc,
            value: value.into(),
            index: None,
            exact: true,
        }
    }

    /// Creates a resource-id selector.
    #[must_use]
    pub fn res(value: impl Into<String>) -> Self {
        Self {
            kind: SelectorKind::Res,
            value: value.into(),
            index: None,
            exact: true,
        }
    }

    /// Sets the 0-based match index.
    #[must_use]
    pub const fn with_index(mut self, index: usize) -> Self {
        self.index = Some(index);
        self
    }

    /// Sets exact vs substring matching.
    #[must_use]
    pub const fn with_exact(mut self, exact: bool) -> Self {
        self.exact = exact;
        self
    }
}

/// Target passed to [`InteractEngine::tap`] or [`InteractEngine::fill`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// Generational snapshot reference (`e0`, `@e0`, `s1:e0`) with optional explicit `seq`.
    Ref {
        /// Reference token.
        r#ref: String,
        /// Optional explicit generation sequence number.
        seq: Option<u64>,
    },
    /// Declarative selector resolved against the live screen.
    Selector(Selector),
    /// Direct pixel or point coordinates.
    Coords(Point),
}

/// Parsed canonical snapshot reference (`eN`) plus optional expected generation `seq`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSnapshotRef {
    /// Canonical reference string (`e0`, `e1`, ...).
    pub canonical_ref: String,
    /// Expected snapshot sequence number if provided inline (`sN:eM`) or explicitly.
    pub expected_seq: Option<u64>,
}

/// Error returned when a snapshot reference does not belong to the active snapshot generation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StaleRefError {
    /// Canonical reference requested by the caller.
    pub r#ref: String,
    /// Snapshot generation expected by the caller, if supplied.
    pub expected_seq: Option<u64>,
    /// Current snapshot generation after any refresh.
    pub current_seq: u64,
    /// Fresh screen snapshot so the caller can reselect without another round trip.
    pub screen: Option<SnapshotScreen>,
    /// Human-readable explanation.
    pub reason: String,
}

impl fmt::Display for StaleRefError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "stale_ref: {}; read the fresh snapshot and retry",
            self.reason
        )
    }
}

impl std::error::Error for StaleRefError {}

/// Errors returned by [`InteractEngine`].
#[derive(Debug, Error)]
pub enum InteractError {
    /// The requested snapshot ref is stale or invalidated; carries a fresh screen when available.
    #[error("{0}")]
    StaleRef(#[from] Box<StaleRefError>),
    /// The ref token or explicit `seq` is syntactically invalid.
    #[error("invalid snapshot ref: {0}")]
    InvalidRef(String),
    /// Target coordinates or parameters are invalid.
    #[error("invalid target: {0}")]
    InvalidTarget(String),
    /// Selector matched zero elements or the requested 0-based index was out of range.
    #[error("target not found: {0}")]
    NotFound(String),
    /// Declarative selector matched multiple elements without a 0-based `index`.
    #[error(
        "selector {selector} matched {count} elements; pass a 0-based index or use a snapshot ref"
    )]
    AmbiguousMatch {
        /// Selector description.
        selector: String,
        /// Number of matching elements.
        count: usize,
    },
    /// Matched element has no usable on-screen bounding box.
    #[error("invalid element frame: {0}")]
    InvalidFrame(String),
    /// Requested action is unsupported in deterministic local mode.
    #[error("unsupported action: {0}")]
    Unsupported(String),
    /// Underlying device driver reported an error.
    #[error("driver error: {0}")]
    Driver(String),
}

/// Resolution output from [`InteractEngine::resolve_target`].
#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedTarget {
    /// Box-center (or explicit) target coordinates.
    pub point: Point,
    /// Matched element, when resolved from a ref or selector.
    pub element: Option<InteractElement>,
    /// Canonical snapshot reference, when available.
    pub r#ref: Option<String>,
    /// Semantic label of the matched element, never raw `eN`.
    pub semantic_label: Option<String>,
}

/// How [`InteractEngine::fill`] dispatched the fill action.
#[derive(Debug, Clone, PartialEq)]
pub enum FillDispatch {
    /// Dispatched iOS `PickerWheel` `/inputs/set_value` without tapping.
    SetValue {
        /// Resolved target details.
        resolved: ResolvedTarget,
        /// Element frame sent to `set_value`.
        frame: Frame,
    },
    /// Focused the target via tap and typed text.
    TapAndType {
        /// Resolved target details.
        resolved: ResolvedTarget,
    },
}

/// Device transport abstraction implemented by local drivers and test mocks.
pub trait InteractBackend {
    /// Target mobile platform (`Platform::Android` or `Platform::Ios`).
    fn platform(&self) -> Platform;

    /// Captures the current screen elements.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string when the device read fails.
    fn read_screen(&mut self) -> Result<RawScreen, String>;

    /// Reads the current display size in the orientation the screen has now.
    ///
    /// Used to place directional swipes and scrolls when no snapshot is active. Defaults to
    /// `None` for drivers that cannot answer without a full screen read.
    fn current_screen_size(&mut self) -> Option<ScreenSize> {
        None
    }

    /// Taps the given coordinates.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn tap(&mut self, point: Point) -> Result<(), String>;

    /// Checks whether bare untargeted typing is safe before sending text or invalidating
    /// the active snapshot.
    ///
    /// Called only by [`InteractEngine::type_text`], never by [`InteractEngine::fill`].
    /// Defaults to `Ok(())`.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string when bare untargeted typing must be refused.
    fn check_untargeted_type(&mut self) -> Result<(), String> {
        Ok(())
    }

    /// Types text into the focused field, optionally clearing it first.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn type_text(&mut self, text: &str, clear: bool) -> Result<(), String>;

    /// Sets a picker wheel value directly (used only on iOS `PickerWheel` targets).
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn set_value(&mut self, frame: Frame, value: &str) -> Result<(), String>;

    /// Swipes from `start` to `end` over `duration_ms`.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn swipe(&mut self, start: Point, end: Point, duration_ms: u32) -> Result<(), String>;

    /// Presses a named key or numeric keycode.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn key(&mut self, key: Option<&str>, key_code: Option<u32>) -> Result<(), String>;

    /// Navigates back.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn back(&mut self) -> Result<(), String>;

    /// Navigates to the home screen.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn home(&mut self) -> Result<(), String>;

    /// Opens the app switcher / recents screen.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn recent(&mut self) -> Result<(), String>;

    /// Launches an app by package name or bundle ID.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn open_app(&mut self, app: &str, activity: Option<&str>) -> Result<(), String>;
}

/// Parses a snapshot ref string (`"e0"`, `"@e0"`, `"s1:e0"`, `"@s1:e0"`) and validates
/// it against an optional explicit `seq`.
///
/// Uses ECMAScript whitespace trimming (`U+0085` is not trimmed).
///
/// # Errors
///
/// Returns [`InteractError::InvalidRef`] if the ref format is invalid or if an inline
/// `sN:` generation conflicts with `explicit_seq`.
pub fn parse_snapshot_ref(
    raw: &str,
    explicit_seq: Option<u64>,
) -> Result<ParsedSnapshotRef, InteractError> {
    let trimmed = trim_js_whitespace(raw);
    let without_at = trimmed.strip_prefix('@').unwrap_or(trimmed);

    let (inline_seq, ref_part) = if let Some((prefix, rest)) = without_at.split_once(':') {
        let Some(seq_digits) = prefix.strip_prefix('s') else {
            return Err(InteractError::InvalidRef(format!(
                "invalid snapshot ref \"{raw}\": expected \"e0\", \"@e0\", or \"s<seq>:e0\""
            )));
        };
        let parsed = parse_canonical_non_neg_u64(seq_digits).ok_or_else(|| {
            InteractError::InvalidRef(format!("invalid snapshot seq in ref \"{raw}\""))
        })?;
        (Some(parsed), rest)
    } else {
        (None, without_at)
    };

    let Some(ref_digits) = ref_part.strip_prefix('e') else {
        return Err(InteractError::InvalidRef(format!(
            "invalid snapshot ref \"{raw}\": expected \"e0\", \"@e0\", or \"s<seq>:e0\""
        )));
    };
    if parse_canonical_non_neg_u64(ref_digits).is_none() {
        return Err(InteractError::InvalidRef(format!(
            "invalid snapshot ref \"{raw}\": expected \"e0\", \"@e0\", or \"s<seq>:e0\""
        )));
    }

    let expected_seq = match (inline_seq, explicit_seq) {
        (Some(inline), Some(explicit)) if inline != explicit => {
            return Err(InteractError::InvalidRef(format!(
                "conflicting snapshot seq: ref \"{raw}\" specifies {inline} but seq is {explicit}"
            )));
        }
        (Some(inline), _) => Some(inline),
        (None, explicit) => explicit,
    };

    Ok(ParsedSnapshotRef {
        canonical_ref: ref_part.to_string(),
        expected_seq,
    })
}

fn parse_canonical_non_neg_u64(digits: &str) -> Option<u64> {
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if digits.len() > 1 && digits.starts_with('0') {
        return None;
    }
    digits.parse::<u64>().ok()
}

fn normalize_words(raw: &str) -> String {
    raw.split(is_js_whitespace)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn validate_engine_text(text: &str, verb: &str) -> Result<(), InteractError> {
    if text.is_empty() {
        return Err(InteractError::InvalidTarget(format!(
            "{verb} text must not be empty"
        )));
    }
    if text.contains('\0') {
        return Err(InteractError::InvalidTarget(format!(
            "{verb} text must not contain NUL bytes"
        )));
    }
    if text.encode_utf16().count() > MAX_TEXT_CHARS {
        return Err(InteractError::InvalidTarget(format!(
            "{verb} text must be at most {MAX_TEXT_CHARS} characters"
        )));
    }
    Ok(())
}

fn same_slider_range(a: Option<NodeRange>, b: Option<NodeRange>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(ra), Some(rb)) => {
            ra.current.to_bits() == rb.current.to_bits()
                && ra.min.to_bits() == rb.min.to_bits()
                && ra.max.to_bits() == rb.max.to_bits()
        }
        _ => false,
    }
}

fn opt_str_eq(a: Option<&str>, b: Option<&str>) -> bool {
    a.unwrap_or("") == b.unwrap_or("")
}

fn frames_intersect(a: Frame, b: Frame) -> bool {
    let [ax, ay, aw, ah] = a;
    let [bx, by, bw, bh] = b;
    if aw <= 0 || ah <= 0 || bw <= 0 || bh <= 0 {
        return false;
    }
    let ax1 = i64::from(ax);
    let ay1 = i64::from(ay);
    let ax2 = ax1 + i64::from(aw);
    let ay2 = ay1 + i64::from(ah);
    let bx1 = i64::from(bx);
    let by1 = i64::from(by);
    let bx2 = bx1 + i64::from(bw);
    let by2 = by1 + i64::from(bh);
    ax1 < bx2 && bx1 < ax2 && ay1 < by2 && by1 < ay2
}

/// Returns `true` when `el` is an Android status or navigation bar background that carries
/// no state of its own, so it can appear or disappear between turns without invalidating a
/// restored snapshot.
///
/// State is compared against `Some(true)` rather than tested for `None`, because Android
/// `uiautomator` emits `checked` and `selected` on every node it dumps and
/// [`InteractElement::from_structured_node`] keeps both verbatim. A bar background therefore
/// arrives carrying `Some(false)`, so a `None` test would never match one on a real device.
fn is_transient_system_bar_chrome(
    platform: Platform,
    el: &InteractElement,
    target_frame: Option<Frame>,
) -> bool {
    if platform != Platform::Android {
        return false;
    }
    matches!(
        el.id.as_deref(),
        Some("android:id/navigationBarBackground" | "android:id/statusBarBackground")
    ) && el.class == "android.view.View"
        && el
            .text
            .as_deref()
            .is_none_or(|t| trim_js_whitespace(t).is_empty())
        && el
            .desc
            .as_deref()
            .is_none_or(|d| trim_js_whitespace(d).is_empty())
        && el
            .value
            .as_deref()
            .is_none_or(|v| trim_js_whitespace(v).is_empty())
        && el.checked != Some(true)
        && el.selected != Some(true)
        && el.focused != Some(true)
        && el.range.is_none()
        && target_frame.is_none_or(|tf| !frames_intersect(el.frame, tf))
}

fn is_snapshot_continuous(
    platform: Platform,
    restored: &SnapshotScreen,
    live: &RawScreen,
    target_idx: usize,
) -> bool {
    let restored_app = restored.app.as_deref().map_or("", trim_js_whitespace);
    let live_app = live.app.as_deref().map_or("", trim_js_whitespace);
    if restored_app != live_app {
        return false;
    }
    let (Some(restored_size), Some(live_size)) = (restored.size, live.size) else {
        return false;
    };
    if restored_size.width == 0 || restored_size.height == 0 || restored_size != live_size {
        return false;
    }

    let target_frame = restored.elements.get(target_idx).map(|el| el.frame);
    let filter_chrome = platform == Platform::Android
        && !restored
            .elements
            .get(target_idx)
            .is_some_and(|el| is_transient_system_bar_chrome(platform, el, None));

    let mut restored_iter = restored
        .elements
        .iter()
        .enumerate()
        .filter(|(_, el)| {
            !filter_chrome || !is_transient_system_bar_chrome(platform, el, target_frame)
        })
        .peekable();

    if restored_app.is_empty() && restored_iter.peek().is_none() {
        return false;
    }

    let mut live_iter = live
        .elements
        .iter()
        .filter(|el| !filter_chrome || !is_transient_system_bar_chrome(platform, el, target_frame));

    loop {
        match (restored_iter.next(), live_iter.next()) {
            (None, None) => return true,
            (Some((orig_idx, a)), Some(b)) => {
                if !opt_str_eq(a.text.as_deref(), b.text.as_deref())
                    || !opt_str_eq(a.desc.as_deref(), b.desc.as_deref())
                    || !opt_str_eq(a.id.as_deref(), b.id.as_deref())
                    || a.class != b.class
                    || (orig_idx == target_idx
                        && !opt_str_eq(a.value.as_deref(), b.value.as_deref()))
                    || a.checked != b.checked
                    || a.selected.unwrap_or(false) != b.selected.unwrap_or(false)
                    || a.disabled.unwrap_or(false) != b.disabled.unwrap_or(false)
                    || !same_slider_range(a.range, b.range)
                {
                    return false;
                }
                for k in 0..4 {
                    if (i64::from(a.frame[k]) - i64::from(b.frame[k])).abs() > 1 {
                        return false;
                    }
                }
            }
            _ => return false,
        }
    }
}

/// Matches elements in `elements` against a 0-based declarative [`Selector`].
#[must_use]
pub fn match_elements<'a>(
    elements: &'a [InteractElement],
    selector: &Selector,
) -> Vec<&'a InteractElement> {
    let want = normalize_words(&selector.value);
    if want.is_empty() {
        return Vec::new();
    }
    let text_matches = |candidate: Option<&String>| -> bool {
        let Some(raw) = candidate else {
            return false;
        };
        let norm = normalize_words(raw);
        if norm.is_empty() {
            return false;
        }
        if selector.exact {
            norm == want
        } else {
            norm.contains(&want)
        }
    };

    match selector.kind {
        SelectorKind::Text => elements
            .iter()
            .filter(|el| text_matches(el.text.as_ref()))
            .collect(),
        SelectorKind::Desc => {
            let by_desc: Vec<&InteractElement> = elements
                .iter()
                .filter(|el| text_matches(el.desc.as_ref()))
                .collect();
            if !by_desc.is_empty() {
                return by_desc;
            }
            elements
                .iter()
                .filter(|el| text_matches(el.text.as_ref()))
                .collect()
        }
        SelectorKind::Res => {
            let id_suffix = format!(":id/{want}");
            let slash_suffix = format!("/{want}");
            elements
                .iter()
                .filter(|el| {
                    let Some(raw_id) = el.id.as_ref() else {
                        return false;
                    };
                    let id = normalize_words(raw_id);
                    !id.is_empty()
                        && (id == want || id.ends_with(&id_suffix) || id.ends_with(&slash_suffix))
                })
                .collect()
        }
    }
}

/// Deterministic local interaction engine owning generational snapshot refs (`seq`, `e0..eN`).
#[derive(Debug)]
pub struct InteractEngine<B: InteractBackend> {
    backend: B,
    seq: u64,
    active_snapshot: Option<SnapshotScreen>,
    restored_unverified: bool,
}

impl<B: InteractBackend> InteractEngine<B> {
    /// Creates a new engine wrapping `backend` starting at `seq = 0`.
    #[must_use]
    pub const fn new(backend: B) -> Self {
        Self {
            backend,
            seq: 0,
            active_snapshot: None,
            restored_unverified: false,
        }
    }

    /// Returns a shared reference to the underlying backend.
    #[must_use]
    pub const fn backend(&self) -> &B {
        &self.backend
    }

    /// Returns a mutable reference to the underlying backend.
    pub fn backend_mut(&mut self) -> &mut B {
        &mut self.backend
    }

    /// Returns the target mobile platform.
    #[must_use]
    pub fn platform(&self) -> Platform {
        self.backend.platform()
    }

    /// Returns the latest monotonic snapshot generation number.
    #[must_use]
    pub const fn seq(&self) -> u64 {
        self.seq
    }

    /// Returns the currently active stamped snapshot, if it has not been invalidated.
    #[must_use]
    pub const fn active_snapshot(&self) -> Option<&SnapshotScreen> {
        self.active_snapshot.as_ref()
    }

    /// Moves the currently active stamped snapshot out of the engine without cloning.
    pub fn take_active_snapshot(&mut self) -> Option<SnapshotScreen> {
        self.restored_unverified = false;
        self.active_snapshot.take()
    }

    /// Restores cross-turn persisted `seq` and optional active snapshot.
    ///
    /// A restored snapshot requires live continuity verification before dispatching a ref
    /// and is never used to resolve declarative selectors.
    pub fn restore_persisted(&mut self, seq: u64, snapshot: Option<SnapshotScreen>) {
        self.seq = self.seq.max(seq);
        if let Some(snap) = snapshot {
            self.seq = self.seq.max(snap.seq);
            self.active_snapshot = Some(snap);
            self.restored_unverified = true;
        } else {
            self.active_snapshot = None;
            self.restored_unverified = false;
        }
    }

    /// Marks a snapshot kept from an earlier turn as unverified, as [`Self::restore_persisted`] does.
    ///
    /// Call this at the start of each turn when one engine outlives a single command, so the
    /// screen is read again before a ref or selector from that snapshot is used.
    pub fn begin_turn(&mut self) {
        self.restored_unverified = self.active_snapshot.is_some();
    }

    /// Invalidates the active snapshot without losing the monotonic `seq` floor.
    pub fn invalidate(&mut self) {
        self.active_snapshot = None;
        self.restored_unverified = false;
    }

    fn adopt_raw_screen(&mut self, raw: RawScreen) -> &SnapshotScreen {
        self.seq = self.seq.saturating_add(1);
        let elements = raw
            .elements
            .into_iter()
            .enumerate()
            .map(|(idx, mut el)| {
                el.r#ref = Some(format!("e{idx}"));
                el
            })
            .collect();
        self.restored_unverified = false;
        self.active_snapshot.insert(SnapshotScreen {
            seq: self.seq,
            size: raw.size,
            app: raw.app,
            elements,
            formatted: raw.formatted,
        })
    }

    /// Reads the screen from the backend, advances `seq`, stamps `e0..eN`, and returns a borrow
    /// of the newly active snapshot without cloning.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] when the backend screen read fails.
    pub fn state_ref(&mut self) -> Result<&SnapshotScreen, InteractError> {
        let raw = self.backend.read_screen().map_err(InteractError::Driver)?;
        Ok(self.adopt_raw_screen(raw))
    }

    /// Reads the screen from the backend, advances `seq`, stamps `e0..eN`, and returns a copy
    /// of the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] when the backend screen read fails.
    pub fn state(&mut self) -> Result<SnapshotScreen, InteractError> {
        self.state_ref().cloned()
    }

    /// Resolves a [`Target`] into concrete screen coordinates without dispatching an action.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::StaleRef`] when a snapshot ref is stale, invalidated, or fails
    /// cross-turn continuity, [`InteractError::Unsupported`] for sliders, [`InteractError::NotFound`]
    /// or [`InteractError::AmbiguousMatch`] for selectors, or [`InteractError::InvalidFrame`] when
    /// the matched element lacks usable bounds.
    pub fn resolve_target(&mut self, target: &Target) -> Result<ResolvedTarget, InteractError> {
        match target {
            Target::Coords(point) => {
                if point.x < 0 || point.y < 0 {
                    return Err(InteractError::InvalidTarget(
                        "target coordinates must be 0 or greater".to_string(),
                    ));
                }
                Ok(ResolvedTarget {
                    point: *point,
                    element: None,
                    r#ref: None,
                    semantic_label: None,
                })
            }
            Target::Ref { r#ref, seq } => self.resolve_ref(r#ref, *seq),
            Target::Selector(selector) => self.resolve_selector(selector),
        }
    }

    fn resolve_ref(
        &mut self,
        raw_ref: &str,
        explicit_seq: Option<u64>,
    ) -> Result<ResolvedTarget, InteractError> {
        let parsed = parse_snapshot_ref(raw_ref, explicit_seq)?;

        let matched_idx = self.active_snapshot.as_ref().and_then(|snap| {
            if let Some(expected) = parsed.expected_seq {
                if expected != snap.seq {
                    return None;
                }
            }
            snap.elements
                .iter()
                .position(|el| el.r#ref.as_deref() == Some(parsed.canonical_ref.as_str()))
        });

        let Some(element_idx) = matched_idx else {
            let had_active = self
                .active_snapshot
                .as_ref()
                .map(|s| (s.seq, s.elements.len()));
            self.invalidate();
            let fresh = self.state().ok();
            let current_seq = fresh.as_ref().map_or(self.seq, |s| s.seq);
            let reason = match (had_active, parsed.expected_seq) {
                (None, _) => format!(
                    "snapshot ref \"{}\" is stale because the cached snapshot was invalidated (current snapshot seq is {current_seq})",
                    parsed.canonical_ref
                ),
                (Some((active_seq, _)), Some(expected)) if expected != active_seq => format!(
                    "snapshot ref \"{}\" belongs to snapshot seq {expected}, but current snapshot seq is {current_seq}",
                    parsed.canonical_ref
                ),
                (Some((_, count)), _) => format!(
                    "snapshot ref \"{}\" was not found on snapshot seq {current_seq} (snapshot lists {count} elements)",
                    parsed.canonical_ref
                ),
            };
            return Err(InteractError::StaleRef(Box::new(StaleRefError {
                r#ref: parsed.canonical_ref,
                expected_seq: parsed.expected_seq,
                current_seq,
                screen: fresh,
                reason,
            })));
        };

        if self.restored_unverified {
            let live = match self.backend.read_screen() {
                Ok(screen) => screen,
                Err(err) => {
                    self.invalidate();
                    return Err(InteractError::Driver(err));
                }
            };
            let platform = self.backend.platform();
            let continuous = self.active_snapshot.as_ref().is_some_and(|restored| {
                is_snapshot_continuous(platform, restored, &live, element_idx)
            });
            if !continuous {
                let fresh = self.adopt_raw_screen(live).clone();
                let current_seq = fresh.seq;
                return Err(InteractError::StaleRef(Box::new(StaleRefError {
                    r#ref: parsed.canonical_ref.clone(),
                    expected_seq: parsed.expected_seq,
                    current_seq,
                    screen: Some(fresh),
                    reason: format!(
                        "snapshot ref \"{}\" is stale because the phone screen changed between turns (current snapshot seq is {current_seq})",
                        parsed.canonical_ref
                    ),
                })));
            }
            self.restored_unverified = false;
        }

        let snap = self.active_snapshot.as_ref().ok_or_else(|| {
            InteractError::Driver("active snapshot disappeared during ref resolution".to_string())
        })?;
        let element = &snap.elements[element_idx];
        if element.is_slider() {
            return Err(InteractError::Unsupported(format!(
                "snapshot ref \"{}\" points to a slider and requires a screen checker; nothing was tapped",
                parsed.canonical_ref
            )));
        }

        let Some(point) = element.frame_center(snap.size) else {
            return Err(InteractError::InvalidFrame(format!(
                "snapshot ref \"{}\" has no valid on-screen frame",
                parsed.canonical_ref
            )));
        };

        let semantic_label = element.semantic_label();
        Ok(ResolvedTarget {
            point,
            r#ref: Some(parsed.canonical_ref),
            semantic_label,
            element: Some(element.clone()),
        })
    }

    fn resolve_selector(&mut self, selector: &Selector) -> Result<ResolvedTarget, InteractError> {
        // INVARIANT: declarative selectors never resolve against a cross-turn restored snapshot.
        if self.active_snapshot.is_none() || self.restored_unverified {
            let _ = self.state_ref()?;
        }
        let screen = self.active_snapshot.as_ref().ok_or_else(|| {
            InteractError::Driver("missing live snapshot during selector resolution".to_string())
        })?;
        let matches = match_elements(&screen.elements, selector);
        let picked = if let Some(index) = selector.index {
            matches.get(index).copied().ok_or_else(|| {
                InteractError::NotFound(format!(
                    "selector {}=\"{}\"[{}] matched {} element(s)",
                    selector.kind.as_str(),
                    selector.value,
                    index,
                    matches.len()
                ))
            })?
        } else {
            match matches.len() {
                0 => {
                    return Err(InteractError::NotFound(format!(
                        "selector {}=\"{}\" was not found on the screen",
                        selector.kind.as_str(),
                        selector.value
                    )));
                }
                1 => matches[0],
                count => {
                    return Err(InteractError::AmbiguousMatch {
                        selector: format!("{}=\"{}\"", selector.kind.as_str(), selector.value),
                        count,
                    });
                }
            }
        };

        if picked.is_slider() {
            return Err(InteractError::Unsupported(format!(
                "selector {}=\"{}\" matched a slider and requires a screen checker; nothing was tapped",
                selector.kind.as_str(),
                selector.value
            )));
        }

        let Some(point) = picked.frame_center(screen.size) else {
            return Err(InteractError::InvalidFrame(format!(
                "selector {}=\"{}\" matched an element with no usable bounds",
                selector.kind.as_str(),
                selector.value
            )));
        };

        Ok(ResolvedTarget {
            point,
            r#ref: picked.r#ref.clone(),
            semantic_label: picked.semantic_label(),
            element: Some(picked.clone()),
        })
    }

    /// Resolves `target`, invalidates the active snapshot, and dispatches a tap at box center.
    ///
    /// # Errors
    ///
    /// Returns target resolution errors (including [`InteractError::StaleRef`]) or driver errors.
    pub fn tap(&mut self, target: &Target) -> Result<ResolvedTarget, InteractError> {
        let resolved = self.resolve_target(target)?;
        self.invalidate();
        self.backend
            .tap(resolved.point)
            .map_err(InteractError::Driver)?;
        Ok(resolved)
    }

    /// Fills `target` with `text`.
    ///
    /// Validates `text` (non-empty, no NUL bytes, within [`MAX_TEXT_CHARS`]) before resolving
    /// or tapping any element. On iOS (`Platform::Ios`), `PickerWheel` elements dispatch
    /// `set_value` without tapping; on Android (`Platform::Android`), `PickerWheel` never
    /// calls `set_value` and always focuses via tap before typing.
    ///
    /// # Errors
    ///
    /// Returns validation, target resolution (including [`InteractError::StaleRef`]), or driver errors.
    pub fn fill(
        &mut self,
        target: &Target,
        text: &str,
        clear: bool,
    ) -> Result<FillDispatch, InteractError> {
        validate_engine_text(text, "fill")?;
        let resolved = self.resolve_target(target)?;
        self.invalidate();

        // INVARIANT: only iOS PickerWheel targets bypass tap and call set_value.
        if self.backend.platform() == Platform::Ios {
            if let Some(el) = &resolved.element {
                if el.is_picker_wheel() {
                    let frame = el.frame;
                    self.backend
                        .set_value(frame, text)
                        .map_err(InteractError::Driver)?;
                    return Ok(FillDispatch::SetValue { resolved, frame });
                }
            }
        }

        self.backend
            .tap(resolved.point)
            .map_err(InteractError::Driver)?;
        self.backend
            .type_text(text, clear)
            .map_err(InteractError::Driver)?;
        Ok(FillDispatch::TapAndType { resolved })
    }

    /// Dispatches a swipe and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::InvalidTarget`] on invalid coordinates or duration,
    /// or [`InteractError::Driver`] on driver failure.
    pub fn swipe(
        &mut self,
        start: Point,
        end: Point,
        duration_ms: u32,
    ) -> Result<(), InteractError> {
        if start.x < 0 || start.y < 0 || end.x < 0 || end.y < 0 || duration_ms == 0 {
            return Err(InteractError::InvalidTarget(
                "swipe requires non-negative coordinates and positive durationMs".to_string(),
            ));
        }
        self.invalidate();
        self.backend
            .swipe(start, end, duration_ms)
            .map_err(InteractError::Driver)
    }

    /// Types into the currently focused field and invalidates the active snapshot.
    ///
    /// Invokes [`InteractBackend::check_untargeted_type`] before invalidating the active snapshot
    /// or sending text so a refusal preserves the current snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::InvalidTarget`] on invalid text or [`InteractError::Driver`]
    /// if the backend refuses untargeted typing or fails to send text.
    pub fn type_text(&mut self, text: &str, clear: bool) -> Result<(), InteractError> {
        validate_engine_text(text, "type")?;
        self.backend
            .check_untargeted_type()
            .map_err(InteractError::Driver)?;
        self.invalidate();
        self.backend
            .type_text(text, clear)
            .map_err(InteractError::Driver)
    }

    /// Sends a key or keycode and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] on driver failure.
    pub fn key(&mut self, key: Option<&str>, key_code: Option<u32>) -> Result<(), InteractError> {
        self.invalidate();
        self.backend
            .key(key, key_code)
            .map_err(InteractError::Driver)
    }

    /// Sends Back and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] on driver failure.
    pub fn back(&mut self) -> Result<(), InteractError> {
        self.invalidate();
        self.backend.back().map_err(InteractError::Driver)
    }

    /// Sends Home and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] on driver failure.
    pub fn home(&mut self) -> Result<(), InteractError> {
        self.invalidate();
        self.backend.home().map_err(InteractError::Driver)
    }

    /// Opens Recents / App Switcher and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] on driver failure.
    pub fn recent(&mut self) -> Result<(), InteractError> {
        self.invalidate();
        self.backend.recent().map_err(InteractError::Driver)
    }

    /// Opens an app and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::Driver`] on driver failure.
    pub fn open_app(&mut self, app: &str, activity: Option<&str>) -> Result<(), InteractError> {
        self.invalidate();
        self.backend
            .open_app(app, activity)
            .map_err(InteractError::Driver)
    }

    /// Waits for `ms` milliseconds and invalidates the active snapshot.
    pub fn wait(&mut self, ms: u64) {
        self.invalidate();
        if ms > 0 {
            thread::sleep(Duration::from_millis(ms));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::uiautomator::parse_uiautomator_xml;

    #[derive(Debug, PartialEq)]
    enum Call {
        ReadScreen,
        Tap(Point),
        CheckUntargetedType,
        TypeText(String, bool),
        SetValue(Frame, String),
        Swipe(Point, Point, u32),
        Key(Option<String>, Option<u32>),
        Back,
        Home,
        Recent,
        OpenApp(String, Option<String>),
    }

    struct MockBackend {
        platform: Platform,
        screen: RawScreen,
        calls: Vec<Call>,
        untargeted_type_error: Option<String>,
    }

    impl MockBackend {
        fn new(platform: Platform, elements: Vec<InteractElement>) -> Self {
            Self {
                platform,
                screen: RawScreen {
                    size: Some(ScreenSize::new(1080, 2400)),
                    app: Some("com.example.app".to_string()),
                    elements,
                    formatted: None,
                },
                calls: Vec::new(),
                untargeted_type_error: None,
            }
        }
    }

    impl InteractBackend for MockBackend {
        fn platform(&self) -> Platform {
            self.platform
        }

        fn read_screen(&mut self) -> Result<RawScreen, String> {
            self.calls.push(Call::ReadScreen);
            Ok(self.screen.clone())
        }

        fn tap(&mut self, point: Point) -> Result<(), String> {
            self.calls.push(Call::Tap(point));
            Ok(())
        }

        fn check_untargeted_type(&mut self) -> Result<(), String> {
            self.calls.push(Call::CheckUntargetedType);
            match &self.untargeted_type_error {
                Some(err) => Err(err.clone()),
                None => Ok(()),
            }
        }

        fn type_text(&mut self, text: &str, clear: bool) -> Result<(), String> {
            self.calls.push(Call::TypeText(text.to_string(), clear));
            Ok(())
        }

        fn set_value(&mut self, frame: Frame, value: &str) -> Result<(), String> {
            self.calls.push(Call::SetValue(frame, value.to_string()));
            Ok(())
        }

        fn swipe(&mut self, start: Point, end: Point, duration_ms: u32) -> Result<(), String> {
            self.calls.push(Call::Swipe(start, end, duration_ms));
            Ok(())
        }

        fn key(&mut self, key: Option<&str>, key_code: Option<u32>) -> Result<(), String> {
            self.calls
                .push(Call::Key(key.map(ToString::to_string), key_code));
            Ok(())
        }

        fn back(&mut self) -> Result<(), String> {
            self.calls.push(Call::Back);
            Ok(())
        }

        fn home(&mut self) -> Result<(), String> {
            self.calls.push(Call::Home);
            Ok(())
        }

        fn recent(&mut self) -> Result<(), String> {
            self.calls.push(Call::Recent);
            Ok(())
        }

        fn open_app(&mut self, app: &str, activity: Option<&str>) -> Result<(), String> {
            self.calls.push(Call::OpenApp(
                app.to_string(),
                activity.map(ToString::to_string),
            ));
            Ok(())
        }
    }

    fn sample_el(
        text: &str,
        desc: Option<&str>,
        id: Option<&str>,
        cls: &str,
        frame: Frame,
    ) -> InteractElement {
        InteractElement {
            r#ref: None,
            frame,
            text: (!text.is_empty()).then(|| text.to_string()),
            desc: desc.map(ToString::to_string),
            id: id.map(ToString::to_string),
            class: cls.to_string(),
            value: None,
            range: None,
            checked: None,
            selected: None,
            disabled: None,
            focused: None,
        }
    }

    #[test]
    fn stamps_monotonic_seq_and_resolves_refs_at_box_center() {
        let backend = MockBackend::new(
            Platform::Android,
            vec![
                sample_el(
                    "Wi-Fi",
                    None,
                    Some("com.android.settings:id/wifi"),
                    "android.widget.TextView",
                    [100, 200, 400, 100],
                ),
                sample_el(
                    "Bluetooth",
                    Some("BT"),
                    Some("com.android.settings:id/bt"),
                    "android.widget.TextView",
                    [100, 320, 400, 100],
                ),
            ],
        );
        let mut engine = InteractEngine::new(backend);

        let snap = engine.state().expect("state");
        assert_eq!(snap.seq, 1);
        assert_eq!(snap.elements[0].r#ref.as_deref(), Some("e0"));
        assert_eq!(snap.elements[1].r#ref.as_deref(), Some("e1"));

        let resolved = engine
            .tap(&Target::Ref {
                r#ref: "s1:e0".to_string(),
                seq: Some(1),
            })
            .expect("tap ref");
        assert_eq!(resolved.point, Point { x: 300, y: 250 });
        assert_eq!(resolved.semantic_label.as_deref(), Some("Wi-Fi"));
        assert_eq!(
            engine.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 300, y: 250 })]
        );
    }

    #[test]
    fn frame_center_matches_lusor_format_js_rounding_for_odd_sizes() {
        let el = sample_el("Odd", None, None, "Button", [10, 20, 3, 5]);
        assert_eq!(
            el.frame_center(Some(ScreenSize::new(1080, 2400))),
            Some(Point { x: 12, y: 23 })
        );
    }

    #[test]
    fn uses_ecmascript_whitespace_trim_and_rejects_nel_on_refs_and_selectors() {
        assert!(parse_snapshot_ref("\u{FEFF}e0\u{00A0}", None).is_ok());
        assert!(parse_snapshot_ref("\u{0085}e0", None).is_err());

        let els = vec![sample_el(
            "Hello\u{00A0}World",
            None,
            None,
            "Button",
            [0, 0, 10, 10],
        )];
        assert_eq!(
            match_elements(&els, &Selector::text("Hello World")).len(),
            1
        );
        assert_eq!(
            match_elements(&els, &Selector::text("\u{0085}Hello World")).len(),
            0
        );
    }

    #[test]
    fn verifies_cross_turn_continuity_for_restored_refs_and_rejects_drifted_screens() {
        let el1 = sample_el(
            "Save",
            None,
            None,
            "android.widget.Button",
            [10, 20, 100, 40],
        );
        let mut turn1 = InteractEngine::new(MockBackend::new(Platform::Android, vec![el1.clone()]));
        let saved_snap = turn1.state().expect("turn1 state");

        let mut turn2_ok = InteractEngine::new(MockBackend::new(Platform::Android, vec![el1]));
        turn2_ok.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let tapped = turn2_ok
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect("continuous screen taps");
        assert_eq!(tapped.point, Point { x: 60, y: 40 });
        assert_eq!(
            turn2_ok.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 60, y: 40 })]
        );

        let changed = sample_el(
            "Delete",
            None,
            None,
            "android.widget.Button",
            [10, 20, 100, 40],
        );
        let mut turn2_drifted =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![changed]));
        turn2_drifted.restore_persisted(saved_snap.seq, Some(saved_snap));
        let err = turn2_drifted
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("drifted screen must return StaleRef");
        match err {
            InteractError::StaleRef(stale) => {
                assert_eq!(stale.expected_seq, Some(1));
                assert_eq!(stale.current_seq, 2);
                let fresh = stale.screen.expect("fresh screen");
                assert_eq!(fresh.elements[0].text.as_deref(), Some("Delete"));
            }
            other => panic!("expected StaleRef, got {other:?}"),
        }
        assert_eq!(turn2_drifted.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn declarative_selectors_never_use_restored_snapshots_but_reuse_current_turn_reads() {
        let old_el = sample_el(
            "Old",
            None,
            None,
            "android.widget.Button",
            [10, 20, 100, 40],
        );
        let mut turn1 = InteractEngine::new(MockBackend::new(Platform::Android, vec![old_el]));
        let saved_snap = turn1.state().expect("turn1 state");

        let live_el = sample_el(
            "Live",
            None,
            None,
            "android.widget.Button",
            [50, 80, 100, 40],
        );
        let mut turn2 = InteractEngine::new(MockBackend::new(Platform::Android, vec![live_el]));
        turn2.restore_persisted(saved_snap.seq, Some(saved_snap));

        let missing = turn2
            .resolve_target(&Target::Selector(Selector::text("Old")))
            .expect_err("must not match stale restored snapshot");
        assert!(matches!(missing, InteractError::NotFound(_)));
        assert_eq!(turn2.backend().calls, vec![Call::ReadScreen]);

        let found = turn2
            .resolve_target(&Target::Selector(Selector::text("Live")))
            .expect("reuses current-turn live read");
        assert_eq!(found.point, Point { x: 100, y: 100 });
        assert_eq!(turn2.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn rejects_slider_refs_and_selectors_with_unsupported_and_zero_taps() {
        let slider = sample_el(
            "Brightness",
            None,
            None,
            "android.widget.SeekBar",
            [40, 500, 800, 60],
        );
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, vec![slider]));
        engine.state().expect("state");

        let ref_err = engine
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("slider ref must be unsupported");
        assert!(matches!(ref_err, InteractError::Unsupported(_)));

        let sel_err = engine
            .tap(&Target::Selector(Selector::text("Brightness")))
            .expect_err("slider selector must be unsupported");
        assert!(matches!(sel_err, InteractError::Unsupported(_)));
        assert_eq!(engine.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn rejects_nul_bytes_in_fill_before_tap_or_clear() {
        let field = sample_el(
            "Email",
            None,
            None,
            "android.widget.EditText",
            [10, 20, 300, 60],
        );
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, vec![field]));
        engine.state().expect("state");

        let err = engine
            .fill(
                &Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                },
                "abc\0def",
                true,
            )
            .expect_err("NUL must be rejected");
        assert!(matches!(err, InteractError::InvalidTarget(_)));
        assert_eq!(engine.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn returns_stale_ref_error_with_fresh_screen_after_invalidation_or_seq_mismatch() {
        let backend = MockBackend::new(
            Platform::Android,
            vec![sample_el(
                "Save",
                None,
                None,
                "android.widget.Button",
                [10, 20, 100, 40],
            )],
        );
        let mut engine = InteractEngine::new(backend);

        let first = engine.state().expect("first state");
        assert_eq!(first.seq, 1);
        let second = engine.state().expect("second state");
        assert_eq!(second.seq, 2);

        let err = engine
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("must fail with stale ref");
        match err {
            InteractError::StaleRef(stale) => {
                assert_eq!(stale.r#ref, "e0");
                assert_eq!(stale.expected_seq, Some(1));
                assert_eq!(stale.current_seq, 3);
                assert!(stale.screen.is_some());
            }
            other => panic!("expected StaleRef, got {other:?}"),
        }
        assert!(engine
            .backend()
            .calls
            .iter()
            .all(|c| matches!(c, Call::ReadScreen)));

        engine.wait(0);
        let after_wait = engine
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(3),
            })
            .expect_err("wait must invalidate refs");
        assert!(matches!(after_wait, InteractError::StaleRef(_)));
    }

    #[test]
    fn resolves_zero_based_declarative_selectors_across_text_desc_and_res() {
        let backend = MockBackend::new(
            Platform::Android,
            vec![
                sample_el(
                    "Item",
                    None,
                    Some("com.app:id/row_item"),
                    "android.widget.TextView",
                    [0, 100, 400, 80],
                ),
                sample_el(
                    "Item",
                    None,
                    Some("com.app:id/row_item"),
                    "android.widget.TextView",
                    [0, 200, 400, 80],
                ),
                sample_el(
                    "",
                    Some("Search Icon"),
                    Some("com.app:id/search_btn"),
                    "android.widget.ImageButton",
                    [900, 40, 100, 100],
                ),
            ],
        );
        let mut engine = InteractEngine::new(backend);

        let ambiguous = engine
            .resolve_target(&Target::Selector(Selector::text("Item")))
            .expect_err("ambiguous");
        assert!(matches!(
            ambiguous,
            InteractError::AmbiguousMatch { count: 2, .. }
        ));

        let zero = engine
            .resolve_target(&Target::Selector(Selector::text("Item").with_index(0)))
            .expect("index 0");
        assert_eq!(zero.point, Point { x: 200, y: 140 });

        let one = engine
            .resolve_target(&Target::Selector(Selector::text("Item").with_index(1)))
            .expect("index 1");
        assert_eq!(one.point, Point { x: 200, y: 240 });

        let oob = engine
            .resolve_target(&Target::Selector(Selector::text("Item").with_index(2)))
            .expect_err("oob");
        assert!(matches!(oob, InteractError::NotFound(_)));

        let by_desc = engine
            .resolve_target(&Target::Selector(Selector::desc("Search Icon")))
            .expect("desc");
        assert_eq!(by_desc.point, Point { x: 950, y: 90 });

        let by_res = engine
            .resolve_target(&Target::Selector(Selector::res("search_btn")))
            .expect("res");
        assert_eq!(by_res.point, Point { x: 950, y: 90 });
    }

    #[test]
    fn ios_picker_wheel_uses_set_value_without_tapping() {
        let backend = MockBackend::new(
            Platform::Ios,
            vec![
                sample_el(
                    "Hour",
                    Some("Hour"),
                    None,
                    "XCUIElementTypePickerWheel",
                    [20, 300, 120, 180],
                ),
                sample_el(
                    "Minute",
                    Some("Minute"),
                    None,
                    "PickerWheel",
                    [160, 300, 120, 180],
                ),
            ],
        );
        let mut engine = InteractEngine::new(backend);
        engine.state().expect("state");

        let dispatch = engine
            .fill(
                &Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                },
                "9",
                true,
            )
            .expect("fill ios wheel");
        assert!(matches!(
            dispatch,
            FillDispatch::SetValue {
                frame: [20, 300, 120, 180],
                ..
            }
        ));
        assert_eq!(
            engine.backend().calls,
            vec![
                Call::ReadScreen,
                Call::SetValue([20, 300, 120, 180], "9".to_string())
            ]
        );

        let short_name = engine
            .fill(&Target::Selector(Selector::text("Minute")), "30", false)
            .expect("fill short PickerWheel");
        assert!(matches!(short_name, FillDispatch::SetValue { .. }));
        assert_eq!(
            engine.backend().calls.last(),
            Some(&Call::SetValue([160, 300, 120, 180], "30".to_string()))
        );
    }

    #[test]
    fn android_picker_wheel_never_calls_set_value() {
        let backend = MockBackend::new(
            Platform::Android,
            vec![
                sample_el("Hour", None, None, "PickerWheel", [20, 300, 120, 180]),
                sample_el(
                    "Minute",
                    None,
                    None,
                    "XCUIElementTypePickerWheel",
                    [160, 300, 120, 180],
                ),
            ],
        );
        let mut engine = InteractEngine::new(backend);
        engine.state().expect("state");

        let dispatch = engine
            .fill(
                &Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                },
                "9",
                true,
            )
            .expect("fill android wheel");
        assert!(matches!(dispatch, FillDispatch::TapAndType { .. }));
        assert_eq!(
            engine.backend().calls,
            vec![
                Call::ReadScreen,
                Call::Tap(Point { x: 80, y: 390 }),
                Call::TypeText("9".to_string(), true),
            ]
        );

        let second = engine
            .fill(&Target::Selector(Selector::text("Minute")), "30", false)
            .expect("fill android second wheel");
        assert!(matches!(second, FillDispatch::TapAndType { .. }));
        assert!(engine
            .backend()
            .calls
            .iter()
            .all(|call| !matches!(call, Call::SetValue(_, _))));
    }

    #[test]
    fn allows_cross_turn_ref_tap_on_home_screen_without_app_and_with_sibling_value_ticks() {
        let mut clock_t1 = sample_el(
            "Clock",
            None,
            None,
            "XCUIElementTypeIcon",
            [40, 100, 60, 60],
        );
        clock_t1.value = Some("7:14 PM".to_string());
        let health = sample_el(
            "Health",
            None,
            None,
            "XCUIElementTypeIcon",
            [140, 100, 60, 60],
        );

        let mut backend_t1 =
            MockBackend::new(Platform::Ios, vec![clock_t1.clone(), health.clone()]);
        backend_t1.screen.app = None;
        let mut turn1 = InteractEngine::new(backend_t1);
        let saved_snap = turn1.state().expect("turn1 state");
        assert_eq!(saved_snap.app, None);

        let mut backend_same =
            MockBackend::new(Platform::Ios, vec![clock_t1.clone(), health.clone()]);
        backend_same.screen.app = None;
        let mut turn2_same = InteractEngine::new(backend_same);
        turn2_same.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let tapped_same = turn2_same
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect("home screen ref tap succeeds when app is None on both turns");
        assert_eq!(tapped_same.point, Point { x: 170, y: 130 });
        assert_eq!(
            turn2_same.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 170, y: 130 })]
        );

        let mut clock_t2 = clock_t1;
        clock_t2.value = Some("7:15 PM".to_string());
        let mut backend_tick = MockBackend::new(Platform::Ios, vec![clock_t2, health]);
        backend_tick.screen.app = None;
        let mut turn2_tick = InteractEngine::new(backend_tick);
        turn2_tick.restore_persisted(saved_snap.seq, Some(saved_snap));
        let tapped_tick = turn2_tick
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect("sibling value tick must not invalidate target ref");
        assert_eq!(tapped_tick.point, Point { x: 170, y: 130 });
        assert_eq!(
            turn2_tick.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 170, y: 130 })]
        );
    }

    #[test]
    #[allow(clippy::too_many_lines)]
    fn rejects_cross_turn_ref_on_target_value_change_app_change_or_sibling_structural_drift() {
        let mut clock = sample_el(
            "Clock",
            None,
            None,
            "XCUIElementTypeIcon",
            [40, 100, 60, 60],
        );
        clock.value = Some("7:14 PM".to_string());
        let health = sample_el(
            "Health",
            None,
            None,
            "XCUIElementTypeIcon",
            [140, 100, 60, 60],
        );

        let mut backend_t1 = MockBackend::new(Platform::Ios, vec![clock.clone(), health.clone()]);
        backend_t1.screen.app = None;
        let mut turn1 = InteractEngine::new(backend_t1);
        let saved_snap = turn1.state().expect("turn1 state");

        let mut clock_ticked = clock.clone();
        clock_ticked.value = Some("7:15 PM".to_string());
        let mut backend_target_val =
            MockBackend::new(Platform::Ios, vec![clock_ticked, health.clone()]);
        backend_target_val.screen.app = None;
        let mut turn2_target_val = InteractEngine::new(backend_target_val);
        turn2_target_val.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let err_target_val = turn2_target_val
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("target own value change must return StaleRef");
        assert!(matches!(err_target_val, InteractError::StaleRef(_)));
        assert_eq!(turn2_target_val.backend().calls, vec![Call::ReadScreen]);

        let mut backend_app = MockBackend::new(Platform::Ios, vec![clock.clone(), health.clone()]);
        backend_app.screen.app = Some("com.apple.Health".to_string());
        let mut turn2_app = InteractEngine::new(backend_app);
        turn2_app.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let err_app = turn2_app
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect_err("app changing from None to Some must return StaleRef");
        assert!(matches!(err_app, InteractError::StaleRef(_)));
        assert_eq!(turn2_app.backend().calls, vec![Call::ReadScreen]);

        let mut clock_renamed = clock.clone();
        clock_renamed.text = Some("Calendar".to_string());
        let mut backend_text = MockBackend::new(Platform::Ios, vec![clock_renamed, health.clone()]);
        backend_text.screen.app = None;
        let mut turn2_text = InteractEngine::new(backend_text);
        turn2_text.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let err_text = turn2_text
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect_err("sibling text drift must return StaleRef");
        assert!(matches!(err_text, InteractError::StaleRef(_)));
        assert_eq!(turn2_text.backend().calls, vec![Call::ReadScreen]);

        let mut clock_moved = clock.clone();
        clock_moved.frame = [40, 120, 60, 60];
        let mut backend_frame = MockBackend::new(Platform::Ios, vec![clock_moved, health.clone()]);
        backend_frame.screen.app = None;
        let mut turn2_frame = InteractEngine::new(backend_frame);
        turn2_frame.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let err_frame = turn2_frame
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect_err("sibling frame drift must return StaleRef");
        assert!(matches!(err_frame, InteractError::StaleRef(_)));
        assert_eq!(turn2_frame.backend().calls, vec![Call::ReadScreen]);

        let mut backend_count = MockBackend::new(Platform::Ios, vec![clock]);
        backend_count.screen.app = None;
        let mut turn2_count = InteractEngine::new(backend_count);
        turn2_count.restore_persisted(saved_snap.seq, Some(saved_snap));
        let err_count = turn2_count
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect_err("element count drift must return StaleRef");
        assert!(matches!(err_count, InteractError::StaleRef(_)));
        assert_eq!(turn2_count.backend().calls, vec![Call::ReadScreen]);

        let empty_snap = SnapshotScreen {
            seq: 1,
            size: Some(ScreenSize::new(1080, 2400)),
            app: None,
            elements: Vec::new(),
            formatted: None,
        };
        let empty_live = RawScreen {
            size: Some(ScreenSize::new(1080, 2400)),
            app: None,
            elements: Vec::new(),
            formatted: None,
        };
        assert!(!is_snapshot_continuous(
            Platform::Android,
            &empty_snap,
            &empty_live,
            0
        ));
    }

    #[test]
    fn type_text_guard_refusal_preserves_snapshot_and_skips_input_while_fill_skips_guard() {
        let field = sample_el(
            "Allow",
            None,
            Some("com.android.permissioncontroller:id/permission_allow_button"),
            "android.widget.Button",
            [100, 1200, 400, 100],
        );
        let mut backend = MockBackend::new(Platform::Android, vec![field]);
        backend.untargeted_type_error = Some(crate::adb::android_permission_prompt_type_error(
            "com.google.android.permissioncontroller",
        ));
        let mut engine = InteractEngine::new(backend);
        engine.state().expect("state");

        let invalid_err = engine
            .type_text("", false)
            .expect_err("empty text fails before guard");
        assert!(matches!(invalid_err, InteractError::InvalidTarget(_)));
        assert_eq!(engine.backend().calls, vec![Call::ReadScreen]);
        assert!(engine.active_snapshot().is_some());

        let refused = engine
            .type_text("echo hello", true)
            .expect_err("guard must refuse bare untargeted type");
        match refused {
            InteractError::Driver(msg) => {
                assert!(msg.contains("com.google.android.permissioncontroller"));
            }
            other => panic!("expected Driver error, got {other:?}"),
        }
        assert_eq!(engine.seq(), 1);
        assert!(
            engine.active_snapshot().is_some(),
            "refusal must preserve the active snapshot"
        );
        assert_eq!(
            engine.backend().calls,
            vec![Call::ReadScreen, Call::CheckUntargetedType]
        );

        let filled = engine
            .fill(
                &Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                },
                "targeted",
                false,
            )
            .expect("targeted fill must bypass check_untargeted_type");
        assert!(matches!(filled, FillDispatch::TapAndType { .. }));
        assert_eq!(
            engine.backend().calls,
            vec![
                Call::ReadScreen,
                Call::CheckUntargetedType,
                Call::Tap(Point { x: 300, y: 1250 }),
                Call::TypeText("targeted".to_string(), false),
            ]
        );
    }

    #[test]
    fn ignores_transient_android_system_bar_chrome_flicker_while_preserving_target_value_checks() {
        let status_bar = sample_el(
            "   ",
            Some("\u{00A0}"),
            Some("android:id/statusBarBackground"),
            "android.view.View",
            [0, 0, 1080, 96],
        );
        let nav_bar = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        let mut save_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "android.widget.Button",
            [100, 500, 400, 120],
        );
        save_btn.value = Some("ready".to_string());

        let mut turn1_with_bars = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![status_bar.clone(), save_btn.clone(), nav_bar.clone()],
        ));
        let snap_with_bars = turn1_with_bars.state().expect("turn1 with bars");

        let mut turn2_bars_gone =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn.clone()]));
        turn2_bars_gone.restore_persisted(snap_with_bars.seq, Some(snap_with_bars.clone()));
        let tapped_gone = turn2_bars_gone
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect("system bars disappearing must not trigger stale_ref");
        assert_eq!(tapped_gone.point, Point { x: 300, y: 560 });
        assert_eq!(
            turn2_bars_gone.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 300, y: 560 })]
        );

        let mut save_btn_changed_val = save_btn.clone();
        save_btn_changed_val.value = Some("saving".to_string());
        let mut turn2_val_changed = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![save_btn_changed_val],
        ));
        turn2_val_changed.restore_persisted(snap_with_bars.seq, Some(snap_with_bars));
        let err_val = turn2_val_changed
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect_err("target value change must still return StaleRef when leading bar vanishes");
        assert!(matches!(err_val, InteractError::StaleRef(_)));
        assert_eq!(turn2_val_changed.backend().calls, vec![Call::ReadScreen]);

        let mut turn1_without_bars =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn.clone()]));
        let snap_without_bars = turn1_without_bars.state().expect("turn1 without bars");

        let mut turn2_bars_appear = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![status_bar, save_btn, nav_bar],
        ));
        turn2_bars_appear.restore_persisted(snap_without_bars.seq, Some(snap_without_bars));
        let tapped_appear = turn2_bars_appear
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect("system bars appearing must not trigger stale_ref");
        assert_eq!(tapped_appear.point, Point { x: 300, y: 560 });
        assert_eq!(
            turn2_bars_appear.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 300, y: 560 })]
        );
    }

    #[test]
    fn rejects_real_button_movement_or_intruder_even_when_system_bars_flicker() {
        let nav_bar = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        let save_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "android.widget.Button",
            [100, 500, 400, 120],
        );

        let mut turn1 =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn, nav_bar]));
        let saved_snap = turn1.state().expect("turn1 state");

        let moved_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "android.widget.Button",
            [100, 700, 400, 120],
        );
        let mut turn2_moved =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![moved_btn]));
        turn2_moved.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let err_moved = turn2_moved
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("moved real button must still trigger StaleRef");
        assert!(matches!(err_moved, InteractError::StaleRef(_)));
        assert_eq!(turn2_moved.backend().calls, vec![Call::ReadScreen]);

        let intruder_btn = sample_el(
            "Delete",
            None,
            Some("com.example.app:id/delete"),
            "android.widget.Button",
            [100, 500, 400, 120],
        );
        let mut turn2_intruder =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![intruder_btn]));
        turn2_intruder.restore_persisted(saved_snap.seq, Some(saved_snap));
        let err_intruder = turn2_intruder
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("intruder element must still trigger StaleRef");
        assert!(matches!(err_intruder, InteractError::StaleRef(_)));
        assert_eq!(turn2_intruder.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn rejects_stale_ref_when_targeting_navigation_bar_directly_or_when_labeled() {
        let nav_bar = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        let save_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "android.widget.Button",
            [100, 500, 400, 120],
        );

        let mut turn1_direct = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![save_btn.clone(), nav_bar],
        ));
        let snap_direct = turn1_direct.state().expect("turn1 direct");

        let mut turn2_direct_gone =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn.clone()]));
        turn2_direct_gone.restore_persisted(snap_direct.seq, Some(snap_direct));
        let err_direct = turn2_direct_gone
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect_err("targeting navigationBarBackground directly must return StaleRef when it disappears");
        assert!(matches!(err_direct, InteractError::StaleRef(_)));
        assert_eq!(turn2_direct_gone.backend().calls, vec![Call::ReadScreen]);

        let labeled_text_nav = sample_el(
            "Back",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        let mut turn1_text = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![save_btn.clone(), labeled_text_nav],
        ));
        let snap_text = turn1_text.state().expect("turn1 labeled text");

        let mut turn2_text_gone =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn.clone()]));
        turn2_text_gone.restore_persisted(snap_text.seq, Some(snap_text));
        let err_text = turn2_text_gone
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("navigationBarBackground with non-empty text must not be ignored");
        assert!(matches!(err_text, InteractError::StaleRef(_)));
        assert_eq!(turn2_text_gone.backend().calls, vec![Call::ReadScreen]);

        let labeled_desc_nav = sample_el(
            "",
            Some("Navigation Controls"),
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        let mut turn1_desc = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![save_btn.clone(), labeled_desc_nav],
        ));
        let snap_desc = turn1_desc.state().expect("turn1 labeled desc");

        let mut turn2_desc_gone =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn]));
        turn2_desc_gone.restore_persisted(snap_desc.seq, Some(snap_desc));
        let err_desc = turn2_desc_gone
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("navigationBarBackground with non-empty desc must not be ignored");
        assert!(matches!(err_desc, InteractError::StaleRef(_)));
        assert_eq!(turn2_desc_gone.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn rejects_system_bar_id_on_non_android_platform() {
        let nav_bar = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        let save_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "XCUIElementTypeButton",
            [100, 500, 400, 120],
        );

        let mut turn1 = InteractEngine::new(MockBackend::new(
            Platform::Ios,
            vec![save_btn.clone(), nav_bar],
        ));
        let saved_snap = turn1.state().expect("turn1 ios state");

        let mut turn2 = InteractEngine::new(MockBackend::new(Platform::Ios, vec![save_btn]));
        turn2.restore_persisted(saved_snap.seq, Some(saved_snap));
        let err = turn2
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("iOS node with Android system bar ID must not be ignored");
        assert!(matches!(err, InteractError::StaleRef(_)));
        assert_eq!(turn2.backend().calls, vec![Call::ReadScreen]);
    }

    #[test]
    fn rejects_non_view_or_stateful_system_bar_nodes() {
        let save_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "android.widget.Button",
            [100, 500, 400, 120],
        );

        let mut checked_node = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        checked_node.checked = Some(true);

        let mut selected_node = sample_el(
            "",
            None,
            Some("android:id/statusBarBackground"),
            "android.view.View",
            [0, 0, 1080, 84],
        );
        selected_node.selected = Some(true);

        let mut focused_node = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        focused_node.focused = Some(true);

        let mut valued_node = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        valued_node.value = Some("50%".to_string());

        let mut ranged_node = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );
        ranged_node.range = Some(NodeRange {
            current: 1.0,
            min: 0.0,
            max: 10.0,
        });

        let button_node = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.widget.Button",
            [0, 2274, 1080, 126],
        );

        for (label, candidate) in [
            ("non-View button class", button_node),
            ("checked node", checked_node),
            ("selected node", selected_node),
            ("focused node", focused_node),
            ("non-empty value", valued_node),
            ("ranged node", ranged_node),
        ] {
            let mut turn1 = InteractEngine::new(MockBackend::new(
                Platform::Android,
                vec![save_btn.clone(), candidate],
            ));
            let saved_snap = turn1.state().expect("turn1 state");

            let mut turn2 =
                InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn.clone()]));
            turn2.restore_persisted(saved_snap.seq, Some(saved_snap));
            let Err(err) = turn2.tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            }) else {
                panic!("expected StaleRef for {label}");
            };
            assert!(
                matches!(err, InteractError::StaleRef(_)),
                "expected StaleRef for {label}, got {err:?}"
            );
            assert_eq!(turn2.backend().calls, vec![Call::ReadScreen]);
        }
    }

    #[test]
    fn rejects_overlapping_system_bar_node_over_saved_target() {
        let save_btn = sample_el(
            "Save",
            None,
            Some("com.example.app:id/save"),
            "android.widget.Button",
            [100, 500, 400, 120],
        );
        let overlapping_nav = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 550, 1080, 126],
        );

        let mut turn1 =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![save_btn.clone()]));
        let saved_snap = turn1.state().expect("turn1 state");

        let mut turn2 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![save_btn, overlapping_nav],
        ));
        turn2.restore_persisted(saved_snap.seq, Some(saved_snap));
        let err = turn2
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("system bar node overlapping saved target must trigger StaleRef");
        assert!(matches!(err, InteractError::StaleRef(_)));
        assert_eq!(turn2.backend().calls, vec![Call::ReadScreen]);
    }

    /// Android `uiautomator` reports `checked="false"` on every node, so elements built by
    /// the real parser carry `checked: Some(false)` and never `None`. These fixtures go
    /// through [`parse_uiautomator_xml`] rather than `sample_el` so the system bar
    /// tolerance is exercised with the state the Android pipeline actually produces.
    fn android_elements_from_xml(xml: &str) -> Vec<InteractElement> {
        parse_uiautomator_xml(xml, ScreenSize::new(1080, 2400))
            .iter()
            .map(InteractElement::from_structured_node)
            .collect()
    }

    const ANDROID_XML_WITH_BARS: &str = r#"<hierarchy rotation="0">
  <node index="0" text="" resource-id="android:id/statusBarBackground" class="android.view.View" package="com.android.systemui" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,96]" />
  <node index="1" text="Save" resource-id="com.example.app:id/save" class="android.widget.Button" package="com.example.app" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,500][500,620]" />
  <node index="2" text="" resource-id="android:id/navigationBarBackground" class="android.view.View" package="com.android.systemui" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,2274][1080,2400]" />
</hierarchy>"#;

    const ANDROID_XML_WITHOUT_BARS: &str = r#"<hierarchy rotation="0">
  <node index="0" text="Save" resource-id="com.example.app:id/save" class="android.widget.Button" package="com.example.app" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,500][500,620]" />
</hierarchy>"#;

    #[test]
    fn treats_parser_reported_unchecked_system_bars_as_transient_chrome() {
        let els = android_elements_from_xml(ANDROID_XML_WITH_BARS);
        assert_eq!(els.len(), 3, "the parser keeps both bar backgrounds");

        for el in &els {
            assert_eq!(
                el.checked,
                Some(false),
                "the Android parser reports checked on every node, including {:?}",
                el.id
            );
        }

        assert!(
            is_transient_system_bar_chrome(Platform::Android, &els[0], None),
            "statusBarBackground reported as unchecked is inert chrome"
        );
        assert!(
            is_transient_system_bar_chrome(Platform::Android, &els[2], None),
            "navigationBarBackground reported as unchecked is inert chrome"
        );
        assert!(
            !is_transient_system_bar_chrome(Platform::Android, &els[1], None),
            "a real app button is never chrome"
        );
    }

    #[test]
    fn ignores_system_bar_flicker_for_elements_built_by_the_android_parser() {
        let mut turn1 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            android_elements_from_xml(ANDROID_XML_WITH_BARS),
        ));
        let snap_with_bars = turn1.state().expect("turn1 state");

        let mut turn2 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            android_elements_from_xml(ANDROID_XML_WITHOUT_BARS),
        ));
        turn2.restore_persisted(snap_with_bars.seq, Some(snap_with_bars));
        let tapped = turn2
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect("parsed system bars disappearing must not trigger stale_ref");

        assert_eq!(tapped.point, Point { x: 300, y: 560 });
        assert_eq!(
            turn2.backend().calls,
            vec![Call::ReadScreen, Call::Tap(Point { x: 300, y: 560 })]
        );
    }
}
