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

use std::fmt::{self, Write as _};
use std::thread;
use std::time::{Duration, Instant};

use lusor_format::{
    is_js_whitespace, js_round_midpoint, trim_js_whitespace, NodeRange, Platform, StructuredNode,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::adb::MAX_TEXT_CHARS;
use crate::humanize::{
    plan_host_swipe_catch, plan_humanized_swipe, plan_humanized_tap, plan_humanized_type,
    HostSwipeCatchPlan, HumanizeRng, HumanizedSwipeOutcome, HumanizedTapOutcome, SwipeCatchOpts,
    SwipeCatchOutcome, SwipeWaypoint,
};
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
    /// Password field state when reported (for example Android `password="true"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<bool>,
    /// Scrollable state when reported (for example Android `scrollable="true"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scrollable: Option<bool>,
    /// Placeholder or hint text when reported separately on an input field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
    /// Clickable state when reported (for example Android `clickable="true"`).
    /// Skipped during serialization so the public element JSON schema stays unchanged.
    #[serde(skip)]
    pub clickable: bool,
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
            password: node.flags.password,
            scrollable: node.flags.scrollable.then_some(true),
            hint: node.hint.clone(),
            clickable: node.flags.clickable,
        }
    }

    /// Returns `true` when this element's class name is `PickerWheel` or `XCUIElementTypePickerWheel`.
    #[must_use]
    pub fn is_picker_wheel(&self) -> bool {
        is_picker_wheel(&self.class)
    }

    /// Returns `true` when this is a text field with text in it that a new entry should follow.
    ///
    /// Skips Android `EditText` nodes whose `text` matches a reported `hint` (an empty field whose
    /// placeholder was surfaced in `text`). iPhone password fields never match, because their text
    /// cannot be read.
    #[must_use]
    pub fn is_filled_text_field(&self) -> bool {
        match self.class.as_str() {
            "TextField" | "TextView" | "SearchField" => {
                self.value.as_deref().is_some_and(|text| !text.is_empty())
            }
            class if class.ends_with("EditText") => {
                let Some(text) = self.text.as_deref().filter(|text| !text.is_empty()) else {
                    return false;
                };
                self.hint.as_deref() != Some(text)
            }
            _ => false,
        }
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
            // INVARIANT: zero-sized screen means size unavailable; known positive screen bounds are exclusive on right/bottom edges.
            if size.width > 0
                && size.height > 0
                && (cx < 0 || cy < 0 || cx >= i64::from(size.width) || cy >= i64::from(size.height))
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

const OCCLUSION_CONTAINMENT_TOLERANCE_PX: i64 = 1;

/// Longest wait for a tapped search bar to open and connect its real text field.
const TEXT_INPUT_CONNECT_TIMEOUT: Duration = Duration::from_millis(1500);
/// Pause between checks while waiting for a text field to connect.
const TEXT_INPUT_POLL_INTERVAL: Duration = Duration::from_millis(50);

#[derive(Clone, Copy)]
struct ElementRect {
    x1: i64,
    y1: i64,
    x2: i64,
    y2: i64,
    area: i64,
}

impl ElementRect {
    fn from_frame(frame: Frame) -> Option<Self> {
        let [x, y, w, h] = frame;
        if w <= 0 || h <= 0 {
            return None;
        }
        let x1 = i64::from(x);
        let y1 = i64::from(y);
        let lw = i64::from(w);
        let lh = i64::from(h);
        Some(Self {
            x1,
            y1,
            x2: x1 + lw,
            y2: y1 + lh,
            area: lw * lh,
        })
    }

    fn center(self) -> (i64, i64) {
        (
            js_round_midpoint(self.x1, self.x2),
            js_round_midpoint(self.y1, self.y2),
        )
    }

    const fn contains_point(self, px: i64, py: i64) -> bool {
        px > self.x1 && px < self.x2 && py > self.y1 && py < self.y2
    }

    const fn is_contained_within(self, outer: Self, tolerance: i64) -> bool {
        self.x1 >= outer.x1 - tolerance
            && self.y1 >= outer.y1 - tolerance
            && self.x2 <= outer.x2 + tolerance
            && self.y2 <= outer.y2 + tolerance
    }
}

/// Returns `true` when `class` names a native text field (matching the simple class name after
/// the last `.` or `$` so wrapper containers like `TextInputLayout` are not mistaken for inputs,
/// while subclasses such as `SearchView$SearchAutoComplete` and `TextInputEditText` match).
fn is_editable_class(platform: Platform, class: &str) -> bool {
    let simple = class.rsplit(['.', '$']).next().unwrap_or(class);
    simple.ends_with("EditText")
        || simple.ends_with("AutoCompleteTextView")
        || simple.ends_with("SearchAutoComplete")
        || simple.ends_with("TextField")
        || simple.ends_with("SearchField")
        || simple.ends_with("TextInput")
        || simple == "XCUIElementTypeTextView"
        || simple == "UITextView"
        || (platform == Platform::Ios && simple == "TextView")
}

/// What the caller will do with a selector match, used to break a tie between matches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SelectorIntent {
    Any,
    Tap,
    Fill,
}

fn pick_match_for_intent<'a>(
    platform: Platform,
    matches: &[&'a InteractElement],
    intent: SelectorIntent,
) -> Option<&'a InteractElement> {
    let wants_field = match intent {
        SelectorIntent::Any => return None,
        SelectorIntent::Tap => false,
        SelectorIntent::Fill => true,
    };
    let mut fitting = matches
        .iter()
        .filter(|el| is_editable_class(platform, &el.class) == wants_field);
    let first = fitting.next()?;
    fitting.next().is_none().then_some(*first)
}

/// Returns `true` when `inner` has an area and lies fully within `outer`.
fn frame_contains(outer: Frame, inner: Frame) -> bool {
    let [ox, oy, ow, oh] = outer.map(i64::from);
    let [ix, iy, iw, ih] = inner.map(i64::from);
    iw > 0 && ih > 0 && ix >= ox && iy >= oy && ix + iw <= ox + ow && iy + ih <= oy + oh
}

fn contains_ascii_ignore_case(haystack: &str, needle: &str) -> bool {
    let h = haystack.as_bytes();
    let n = needle.as_bytes();
    if n.is_empty() {
        return true;
    }
    if n.len() > h.len() {
        return false;
    }
    h.windows(n.len())
        .any(|window| window.eq_ignore_ascii_case(n))
}

fn valid_screen_dimensions(screen_size: Option<(f64, f64)>) -> Option<(f64, f64)> {
    screen_size.filter(|(w, h)| w.is_finite() && h.is_finite() && *w > 0.0 && *h > 0.0)
}

fn is_fullscreen_backdrop(frame: Frame, screen_size: Option<(f64, f64)>) -> bool {
    let Some((sw, sh)) = screen_size else {
        return false;
    };
    let later_w = f64::from(frame[2]);
    let later_h = f64::from(frame[3]);
    let later_area = later_w * later_h;
    let screen_area = sw * sh;
    later_area >= 0.85 * screen_area || (later_w >= 0.90 * sw && later_h >= 0.85 * sh)
}

fn is_interactive_occluder(el: &InteractElement) -> bool {
    if el.clickable
        || el.checked == Some(true)
        || el.selected == Some(true)
        || el.focused == Some(true)
        || el.range.is_some()
    {
        return true;
    }
    let class = el.class.as_str();
    contains_ascii_ignore_case(class, "button")
        || contains_ascii_ignore_case(class, "edittext")
        || contains_ascii_ignore_case(class, "textfield")
        || contains_ascii_ignore_case(class, "textarea")
        || contains_ascii_ignore_case(class, "combobox")
        || contains_ascii_ignore_case(class, "textinput")
        || contains_ascii_ignore_case(class, "autocompletetextview")
        || contains_ascii_ignore_case(class, "checkedtextview")
        || contains_ascii_ignore_case(class, "switch")
        || contains_ascii_ignore_case(class, "checkbox")
        || contains_ascii_ignore_case(class, "toggle")
        || contains_ascii_ignore_case(class, "slider")
        || contains_ascii_ignore_case(class, "seekbar")
        || contains_ascii_ignore_case(class, "picker")
        || contains_ascii_ignore_case(class, "link")
        || contains_ascii_ignore_case(class, "tab")
        || contains_ascii_ignore_case(class, "chip")
        || contains_ascii_ignore_case(class, "menuitem")
}

fn ends_with_ascii_ignore_case(haystack: &str, suffix: &str) -> bool {
    let h = haystack.as_bytes();
    let s = suffix.as_bytes();
    h.len() >= s.len() && h[h.len() - s.len()..].eq_ignore_ascii_case(s)
}

// A navigation drawer intercepts touches even in the gaps between its rows.
// Android can clip the panel above system bars (2187 of 2400 px on Galaxy M32).
fn is_android_drawer_panel(el: &InteractElement, screen: Option<(f64, f64)>) -> bool {
    let Some((width, height)) = screen else {
        return false;
    };
    let [x, y, w, h] = el.frame.map(f64::from);
    el.class == "android.widget.FrameLayout"
        && matches!(
            el.id.as_deref().and_then(|id| id.rsplit_once(":id/")),
            Some((_, "drawer_content" | "hub_drawer_content"))
        )
        && y == 0.0
        && h >= 0.90 * height
        && h <= height
        && w < width
        && (x == 0.0 || (x + w - width).abs() < 1.0)
}

fn is_non_interactive_layout_container(el: &InteractElement) -> bool {
    const PASS_THROUGH_SUFFIXES: &[&str] = &[
        "layout",
        "viewgroup",
        "scrollview",
        "recyclerview",
        "viewpager",
        "viewpager2",
        "composeview",
    ];
    if is_interactive_occluder(el) {
        return false;
    }
    let class = el.class.trim();
    let simple = class.rsplit(['.', '$']).next().unwrap_or(class);
    PASS_THROUGH_SUFFIXES
        .iter()
        .any(|suffix| ends_with_ascii_ignore_case(simple, suffix))
}

/// Whether `class` is a standard plain Android `TextView` label class.
///
/// Non-interactive `TextView` siblings frequently span wide row bounds and overlap
/// adjacent row titles or counters without blocking taps or covering them visually.
fn is_plain_android_text_view_class(class: &str) -> bool {
    const PLAIN_TEXT_VIEW_CLASSES: &[&str] = &[
        "android.widget.TextView",
        "androidx.appcompat.widget.AppCompatTextView",
        "android.support.v7.widget.AppCompatTextView",
        "com.google.android.material.textview.MaterialTextView",
    ];
    let trimmed = class.trim();
    PLAIN_TEXT_VIEW_CLASSES
        .iter()
        .any(|candidate| trimmed.eq_ignore_ascii_case(candidate))
}

/// Whether a non-interactive Android element carries enough identity to count as an occluder.
///
/// A resource id alone does not count on a plain `android.view.View`. Apps use those for scrims,
/// gradients and dividers, which can come later in the tree than the controls drawn above them,
/// and a view that is not clickable does not take the tap.
fn has_non_empty_occluder_label(el: &InteractElement) -> bool {
    let non_empty = |s: &Option<String>| {
        s.as_deref()
            .is_some_and(|s| !trim_js_whitespace(s).is_empty())
    };
    [&el.text, &el.desc, &el.value].into_iter().any(non_empty)
        || (el.class.trim() != "android.view.View" && non_empty(&el.id))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum OcclusionPlatform {
    Android,
    Ios,
}

fn is_android_element_class(class: &str) -> bool {
    class.starts_with("android.")
        || class.starts_with("androidx.")
        || class.starts_with("com.android.")
        || class.starts_with("com.google.android.")
}

fn has_android_resource_id(el: &InteractElement) -> bool {
    el.id.as_deref().is_some_and(|id| id.contains(":id/"))
}

fn strip_xcui_prefix(trimmed: &str) -> Option<&str> {
    const XCUI_PREFIX: &str = "XCUIElementType";
    let prefix = trimmed.get(..XCUI_PREFIX.len())?;
    if prefix.eq_ignore_ascii_case(XCUI_PREFIX) {
        let rest = trimmed.get(XCUI_PREFIX.len()..)?;
        (!rest.is_empty()).then_some(rest)
    } else {
        None
    }
}

fn normalize_ios_class_name(class: &str) -> &str {
    let trimmed = class.trim();
    strip_xcui_prefix(trimmed).unwrap_or(trimmed)
}

/// Returns `true` when `class` is a recognized iOS accessibility element class
/// (`XCUIElementType*`, WDA/AX short names such as `Toolbar` or `Button`, or `UIKit` bar/text classes).
#[must_use]
pub fn is_ios_element_class(class: &str) -> bool {
    let trimmed = class.trim();
    if strip_xcui_prefix(trimmed).is_some() {
        return true;
    }
    matches!(
        trimmed,
        "Application"
            | "Window"
            | "Other"
            | "Group"
            | "Toolbar"
            | "NavigationBar"
            | "TabBar"
            | "Alert"
            | "Sheet"
            | "StatusBar"
            | "ScrollView"
            | "CollectionView"
            | "Table"
            | "TableRow"
            | "TableColumn"
            | "PageIndicator"
            | "Button"
            | "Link"
            | "Switch"
            | "Toggle"
            | "CheckBox"
            | "RadioButton"
            | "TextField"
            | "SecureTextField"
            | "SearchField"
            | "TextView"
            | "TextArea"
            | "ComboBox"
            | "Cell"
            | "SegmentedControl"
            | "Slider"
            | "Picker"
            | "PickerWheel"
            | "DatePicker"
            | "Stepper"
            | "Tab"
            | "Menu"
            | "MenuItem"
            | "MenuBarItem"
            | "PopUpButton"
            | "DisclosureTriangle"
            | "Incrementor"
            | "ColorWell"
            | "Key"
            | "Keyboard"
            | "StaticText"
            | "Image"
            | "Icon"
            | "WebView"
            | "Map"
            | "Popover"
            | "Dialog"
            | "Drawer"
            | "ActivityIndicator"
            | "ProgressIndicator"
            | "LayoutArea"
            | "LayoutItem"
            | "SplitGroup"
            | "Splitter"
            | "Outline"
            | "OutlineRow"
            | "UIToolbar"
            | "UINavigationBar"
            | "UITabBar"
            | "UITextView"
    )
}

fn is_ios_opaque_overlay_class(class: &str) -> bool {
    let short = normalize_ios_class_name(class);
    short.eq_ignore_ascii_case("Toolbar")
        || short.eq_ignore_ascii_case("NavigationBar")
        || short.eq_ignore_ascii_case("TabBar")
        || short.eq_ignore_ascii_case("Alert")
        || short.eq_ignore_ascii_case("Sheet")
        || short.eq_ignore_ascii_case("Keyboard")
        || short.eq_ignore_ascii_case("UIToolbar")
        || short.eq_ignore_ascii_case("UINavigationBar")
        || short.eq_ignore_ascii_case("UITabBar")
}

fn is_ios_excluded_container_class(class: &str) -> bool {
    let short = normalize_ios_class_name(class);
    short.eq_ignore_ascii_case("Other")
        || short.eq_ignore_ascii_case("Group")
        || short.eq_ignore_ascii_case("Window")
        || short.eq_ignore_ascii_case("ScrollView")
        || short.eq_ignore_ascii_case("CollectionView")
        || short.eq_ignore_ascii_case("Table")
        || short.eq_ignore_ascii_case("TableRow")
        || short.eq_ignore_ascii_case("TableColumn")
        || short.eq_ignore_ascii_case("Application")
        || short.eq_ignore_ascii_case("PageIndicator")
        || short.eq_ignore_ascii_case("StatusBar")
        || short.eq_ignore_ascii_case("LayoutArea")
        || short.eq_ignore_ascii_case("LayoutItem")
        || short.eq_ignore_ascii_case("SplitGroup")
        || short.eq_ignore_ascii_case("Splitter")
        || short.eq_ignore_ascii_case("Outline")
        || short.eq_ignore_ascii_case("OutlineRow")
}

fn is_ios_interactive_control_class(class: &str) -> bool {
    let short = normalize_ios_class_name(class);
    short.eq_ignore_ascii_case("Button")
        || short.eq_ignore_ascii_case("Link")
        || short.eq_ignore_ascii_case("Switch")
        || short.eq_ignore_ascii_case("Toggle")
        || short.eq_ignore_ascii_case("CheckBox")
        || short.eq_ignore_ascii_case("RadioButton")
        || short.eq_ignore_ascii_case("TextField")
        || short.eq_ignore_ascii_case("SecureTextField")
        || short.eq_ignore_ascii_case("SearchField")
        || short.eq_ignore_ascii_case("TextView")
        || short.eq_ignore_ascii_case("UITextView")
        || short.eq_ignore_ascii_case("TextArea")
        || short.eq_ignore_ascii_case("ComboBox")
        || short.eq_ignore_ascii_case("Cell")
        || short.eq_ignore_ascii_case("SegmentedControl")
        || short.eq_ignore_ascii_case("Slider")
        || short.eq_ignore_ascii_case("Picker")
        || short.eq_ignore_ascii_case("PickerWheel")
        || short.eq_ignore_ascii_case("DatePicker")
        || short.eq_ignore_ascii_case("Stepper")
        || short.eq_ignore_ascii_case("Tab")
        || short.eq_ignore_ascii_case("MenuItem")
        || short.eq_ignore_ascii_case("MenuBarItem")
        || short.eq_ignore_ascii_case("PopUpButton")
        || short.eq_ignore_ascii_case("DisclosureTriangle")
        || short.eq_ignore_ascii_case("Incrementor")
        || short.eq_ignore_ascii_case("ColorWell")
        || short.eq_ignore_ascii_case("Key")
}

fn is_ios_interactive_occluder(el: &InteractElement) -> bool {
    el.clickable
        || el.checked == Some(true)
        || el.selected == Some(true)
        || el.focused == Some(true)
        || el.range.is_some()
        || is_ios_interactive_control_class(&el.class)
}

fn detect_occlusion_platform(elements: &[InteractElement]) -> OcclusionPlatform {
    if elements
        .iter()
        .any(|el| is_android_element_class(&el.class))
    {
        return OcclusionPlatform::Android;
    }
    if elements.iter().any(|el| is_ios_element_class(&el.class)) {
        return OcclusionPlatform::Ios;
    }
    if elements.iter().any(has_android_resource_id) {
        return OcclusionPlatform::Android;
    }
    OcclusionPlatform::Android
}

#[derive(Clone, Copy)]
struct OccluderMeta {
    rect: ElementRect,
    can_occlude: bool,
    interactive: bool,
}

fn build_occluder_meta(
    el: &InteractElement,
    screen_size: Option<(f64, f64)>,
    platform: OcclusionPlatform,
) -> Option<OccluderMeta> {
    let rect = ElementRect::from_frame(el.frame)?;
    if is_fullscreen_backdrop(el.frame, screen_size) {
        return Some(OccluderMeta {
            rect,
            can_occlude: false,
            interactive: false,
        });
    }
    match platform {
        OcclusionPlatform::Android => {
            let system_bar = is_transient_system_bar_chrome(Platform::Android, el, None);
            let empty_unclickable_wrapper = !el.clickable
                && el.checked != Some(true)
                && el.selected != Some(true)
                && el.focused != Some(true)
                && el.range.is_none()
                && (contains_ascii_ignore_case(&el.class, "button")
                    || contains_ascii_ignore_case(&el.class, "checkbox"))
                && !has_non_empty_occluder_label(el);
            let interactive =
                !system_bar && !empty_unclickable_wrapper && is_interactive_occluder(el);
            let can_occlude = !system_bar
                && !empty_unclickable_wrapper
                && (interactive
                    || is_android_drawer_panel(el, screen_size)
                    || (!is_non_interactive_layout_container(el)
                        && !is_plain_android_text_view_class(&el.class)
                        && has_non_empty_occluder_label(el)));
            Some(OccluderMeta {
                rect,
                can_occlude,
                interactive,
            })
        }
        OcclusionPlatform::Ios => {
            if is_ios_excluded_container_class(&el.class) {
                return Some(OccluderMeta {
                    rect,
                    can_occlude: false,
                    interactive: false,
                });
            }
            let interactive = is_ios_interactive_occluder(el);
            let opaque_overlay = is_ios_opaque_overlay_class(&el.class);
            Some(OccluderMeta {
                rect,
                can_occlude: interactive || opaque_overlay,
                interactive,
            })
        }
    }
}

fn occluder_rank(
    interactive: bool,
    area: i64,
    idx: usize,
) -> (bool, std::cmp::Reverse<i64>, usize) {
    (interactive, std::cmp::Reverse(area), idx)
}

/// Returns the index of the best later element in paint order (preorder DFS with Android
/// sibling `drawing-order` applied by the hierarchy parsers) that occludes `elements[idx]`'s
/// tap center, or `None` when the element is unobstructed.
///
/// Only considers elements `j > idx` with positive-area frames that strictly contain
/// `elements[idx]`'s center while excluding contained descendants, co-located identical-bounds
/// layers (1 px tolerance), full-screen backdrop scrims, transparent system bar chrome, unlabeled
/// non-interactive wrappers, plain Android views with only a resource id, non-interactive Android
/// layout containers other than side drawer panels, non-interactive plain Android `TextView`
/// labels, and transparent pass-through iOS containers. On iOS, clear opaque bars and overlays
/// (`Toolbar`, `NavigationBar`, `TabBar`, `Alert`, `Sheet`) and interactive controls count as
/// occluders.
/// When multiple overlays cover the center, prefers the smallest-area interactive match
/// (breaking ties toward the later paint-order index).
#[must_use]
pub fn occluded_by_later_element(
    elements: &[InteractElement],
    screen_size: Option<(f64, f64)>,
    idx: usize,
) -> Option<usize> {
    let el = elements.get(idx)?;
    let el_rect = ElementRect::from_frame(el.frame)?;
    let (cx, cy) = el_rect.center();
    let valid_screen = valid_screen_dimensions(screen_size);
    let platform = detect_occlusion_platform(elements);

    let mut best: Option<(bool, i64, usize)> = None;
    for (offset, later) in elements.get(idx + 1..)?.iter().enumerate() {
        let Some(later_meta) = build_occluder_meta(later, valid_screen, platform) else {
            continue;
        };
        if !later_meta.can_occlude || !later_meta.rect.contains_point(cx, cy) {
            continue;
        }
        if later_meta
            .rect
            .is_contained_within(el_rect, OCCLUSION_CONTAINMENT_TOLERANCE_PX)
        {
            continue;
        }
        let j = idx + 1 + offset;
        let is_better = best.is_none_or(|(b_int, b_area, b_j)| {
            occluder_rank(later_meta.interactive, later_meta.rect.area, j)
                > occluder_rank(b_int, b_area, b_j)
        });
        if is_better {
            best = Some((later_meta.interactive, later_meta.rect.area, j));
        }
    }
    best.map(|(_, _, j)| j)
}

/// Computes the occluding later-element index (if any) for every element in `elements` in a
/// single in-memory pass with zero I/O.
#[must_use]
pub fn compute_occluders(
    elements: &[InteractElement],
    screen_size: Option<(f64, f64)>,
) -> Vec<Option<usize>> {
    let valid_screen = valid_screen_dimensions(screen_size);
    let platform = detect_occlusion_platform(elements);
    let metas: Vec<Option<OccluderMeta>> = elements
        .iter()
        .map(|el| build_occluder_meta(el, valid_screen, platform))
        .collect();

    let mut out = Vec::with_capacity(elements.len());
    for (idx, meta) in metas.iter().enumerate() {
        let Some(el_meta) = meta else {
            out.push(None);
            continue;
        };
        let (cx, cy) = el_meta.rect.center();
        let mut best: Option<(bool, i64, usize)> = None;
        for (offset, later_meta) in metas[idx + 1..].iter().enumerate() {
            let Some(later) = later_meta else {
                continue;
            };
            if !later.can_occlude || !later.rect.contains_point(cx, cy) {
                continue;
            }
            if later
                .rect
                .is_contained_within(el_meta.rect, OCCLUSION_CONTAINMENT_TOLERANCE_PX)
            {
                continue;
            }
            let j = idx + 1 + offset;
            let is_better = best.is_none_or(|(b_int, b_area, b_j)| {
                occluder_rank(later.interactive, later.rect.area, j)
                    > occluder_rank(b_int, b_area, b_j)
            });
            if is_better {
                best = Some((later.interactive, later.rect.area, j));
            }
        }
        out.push(best.map(|(_, _, j)| j));
    }
    out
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
        /// Text that sits with each match but with no other match, in `index` order.
        contexts: Vec<Option<String>>,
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

/// Outcome of [`InteractEngine::tap_humanized`] with resolved target metadata and hold status.
#[derive(Debug, Clone, PartialEq)]
pub struct HumanizedTapDispatch {
    /// Resolved target updated to the effective jittered tap point.
    pub resolved: ResolvedTarget,
    /// Effective contact hold duration in milliseconds when known, or `None` when chosen on-device.
    pub hold_ms: Option<u32>,
    /// Whether the underlying driver applied a contact hold duration.
    pub hold_applied: bool,
}

/// Checks whether a host-fallback catch touch at `catch_point` would land on an actionable
/// control or keyboard overlay in `elements`, returning the guard skip reason when unsafe.
#[must_use]
pub fn host_swipe_catch_hazard(
    catch_point: Point,
    elements: &[InteractElement],
) -> Option<&'static str> {
    let mut saw_control = false;
    let mut saw_overlay = false;
    for el in elements {
        if el.disabled == Some(true) {
            continue;
        }
        let [x, y, w, h] = el.frame;
        if w <= 0 || h <= 0 {
            continue;
        }
        let right = x.saturating_add(w);
        let bottom = y.saturating_add(h);
        if catch_point.x < x
            || catch_point.x >= right
            || catch_point.y < y
            || catch_point.y >= bottom
        {
            continue;
        }
        let lower = el.class.to_ascii_lowercase();
        let short = lower
            .rsplit('.')
            .next()
            .unwrap_or(&lower)
            .strip_prefix("xcuielementtype")
            .unwrap_or_else(|| lower.rsplit('.').next().unwrap_or(&lower));
        if el.checked == Some(true)
            || matches!(
                short,
                "switch"
                    | "toggle"
                    | "checkbox"
                    | "radiobutton"
                    | "togglebutton"
                    | "compoundbutton"
            )
        {
            return Some("end_on_toggle");
        }
        if short == "key" || short.contains("keyboard") {
            saw_overlay = true;
            continue;
        }
        let is_android_static_text = lower == "android.widget.textview" && !el.clickable;
        if el.clickable
            || el.is_slider()
            || el.is_picker_wheel()
            || el.selected == Some(true)
            || el.focused == Some(true)
            || (!is_android_static_text
                && (short.contains("button")
                    || matches!(
                        short,
                        "edittext"
                            | "textfield"
                            | "securetextfield"
                            | "searchfield"
                            | "textinput"
                            | "autocompletetextview"
                            | "textview"
                            | "link"
                            | "stepper"
                            | "segmentedcontrol"
                            | "picker"
                            | "datepicker"
                            | "spinner"
                            | "combobox"
                            | "dropdown"
                            | "menu"
                            | "menuitem"
                            | "tab"
                            | "chip"
                            | "pageindicator"
                            | "colorwell"
                            | "ratingbar"
                    )))
        {
            saw_control = true;
        }
    }
    if saw_overlay {
        Some("end_on_overlay")
    } else if saw_control {
        Some("end_on_control")
    } else {
        None
    }
}

/// Completes the guarded post-flick catch phase for host-fallback `swipe_catch`: evaluates the
/// post-flick `read_result` against actionable controls, deducts read latency from
/// `catch_after_ms` relative to `flick_done`, and holds at `plan.catch_point` only when safe.
///
/// # Errors
///
/// Returns a descriptive error string when the catch hold dispatch fails.
pub fn run_guarded_host_swipe_catch<H>(
    plan: HostSwipeCatchPlan,
    catch_back_px: u32,
    flick_done: Instant,
    read_result: Result<RawScreen, String>,
    hold_catch: H,
) -> Result<SwipeCatchOutcome, String>
where
    H: FnOnce(Point, u32) -> Result<(), String>,
{
    let skip_reason = match read_result {
        Ok(screen_now) => {
            let has_usable_elements = screen_now
                .elements
                .iter()
                .any(|el| el.frame[2] > 0 && el.frame[3] > 0);
            if has_usable_elements {
                host_swipe_catch_hazard(plan.catch_point, &screen_now.elements)
            } else {
                Some("end_not_readable")
            }
        }
        Err(_) => Some("end_not_readable"),
    };
    if let Some(reason) = skip_reason {
        return Ok(SwipeCatchOutcome {
            start: plan.start,
            end: plan.end,
            duration_ms: plan.duration_ms,
            catch_after_ms: plan.catch_after_ms,
            catch_hold_ms: plan.catch_hold_ms,
            catch_back_px,
            lift_ms: None,
            catch_gap_ms: Some(-1),
            late_ms: None,
            catch_moved_px: Some(0.0),
            skip_reason: Some(reason.to_string()),
            mode: "host-fallback".to_string(),
        });
    }
    let elapsed_ms = u32::try_from(flick_done.elapsed().as_millis()).unwrap_or(u32::MAX);
    if let Some(remaining_ms) = plan.catch_after_ms.checked_sub(elapsed_ms) {
        if remaining_ms > 0 {
            thread::sleep(Duration::from_millis(u64::from(remaining_ms)));
        }
    }
    let measured_gap_ms = i64::try_from(flick_done.elapsed().as_millis()).unwrap_or(i64::MAX);
    hold_catch(plan.catch_point, plan.catch_hold_ms)?;
    Ok(SwipeCatchOutcome {
        start: plan.start,
        end: plan.end,
        duration_ms: plan.duration_ms,
        catch_after_ms: plan.catch_after_ms,
        catch_hold_ms: plan.catch_hold_ms,
        catch_back_px,
        lift_ms: None,
        catch_gap_ms: Some(measured_gap_ms),
        late_ms: None,
        catch_moved_px: Some(0.0),
        skip_reason: None,
        mode: "host-fallback".to_string(),
    })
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

    /// Reads where the on-screen keyboard is right now, in screen pixels.
    ///
    /// Used to keep scrolls off the keys. Returns `None` when the keyboard is closed or the driver
    /// cannot tell.
    fn soft_keyboard_frame(&mut self) -> Option<Frame> {
        None
    }

    /// Reports whether a text field is connected to the keyboard and can receive typed text.
    ///
    /// Returns `None` when the driver cannot tell, in which case typing starts right away.
    fn text_input_connected(&mut self) -> Option<bool> {
        None
    }

    /// Taps the given coordinates.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn tap(&mut self, point: Point) -> Result<(), String>;

    /// Taps an element resolved from an active snapshot reference (`ref_id`, `seq`).
    ///
    /// Local drivers inherit the default coordinate [`Self::tap`] implementation. Remote
    /// backends that enforce server-side snapshot continuity override this hook to dispatch
    /// the snapshot ref directly and return [`InteractError::StaleRef`] without falling back
    /// to raw coordinates.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::StaleRef`] when the remote snapshot is stale, or
    /// [`InteractError::Driver`] on driver failure.
    fn tap_snapshot_ref(
        &mut self,
        _ref_id: &str,
        _seq: u64,
        point: Point,
    ) -> Result<(), InteractError> {
        self.tap(point).map_err(InteractError::Driver)
    }

    /// Taps `point` and holds contact for `hold_ms` milliseconds before lifting.
    ///
    /// Returns `Ok(true)` when `hold_ms` was applied, or `Ok(false)` when the driver fell back
    /// to a plain tap without applying the hold duration. Defaults to a stationary press-and-hold
    /// via [`Self::swipe`] so planned natural holds (`45..=110 ms`) are not discarded.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn tap_with_hold(&mut self, point: Point, hold_ms: u32) -> Result<bool, String> {
        self.swipe(point, point, hold_ms.max(1))?;
        Ok(true)
    }

    /// Taps `point` using natural touch motion (bounded jitter clamped inside `frame` and
    /// `screen`, plus a natural contact hold duration).
    ///
    /// Defaults to host-side jitter and hold planning dispatched through [`Self::tap_with_hold`].
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn tap_humanized(
        &mut self,
        point: Point,
        frame: Option<Frame>,
        screen: Option<ScreenSize>,
    ) -> Result<HumanizedTapOutcome, String> {
        let mut rng = HumanizeRng::from_entropy();
        let plan = plan_humanized_tap(point, frame, screen, &mut rng);
        let hold_applied = self.tap_with_hold(plan.point, plan.hold_ms)?;
        Ok(HumanizedTapOutcome {
            point: plan.point,
            hold_ms: Some(plan.hold_ms),
            hold_applied,
        })
    }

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

    /// Types text into the focused field with randomized per-chunk typing cadence.
    ///
    /// Defaults to host-side chunked [`Self::type_text`] calls with randomized pauses.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn type_text_humanized(&mut self, text: &str, clear: bool) -> Result<(), String> {
        let mut rng = HumanizeRng::from_entropy();
        let steps = plan_humanized_type(text, &mut rng);
        if steps.is_empty() {
            if clear {
                return self.type_text(text, true);
            }
            return Ok(());
        }
        for (idx, step) in steps.iter().enumerate() {
            if step.delay_before_ms > 0 {
                thread::sleep(Duration::from_millis(u64::from(step.delay_before_ms)));
            }
            self.type_text(&step.chunk, clear && idx == 0)?;
        }
        Ok(())
    }

    /// Focuses the text field at `frame` and types `text` after the text it already holds, in
    /// one step. Returns `Ok(false)`, without touching the phone, when the driver has no such
    /// step; the engine then taps, calls [`Self::move_caret_to_end`] and types.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn append_to_field(
        &mut self,
        _point: Point,
        _frame: Frame,
        _text: &str,
    ) -> Result<bool, String> {
        Ok(false)
    }

    /// Moves the caret to the end of the focused field at `frame`. A tap leaves it where it lands,
    /// often in the middle of a word. Does nothing when the driver has no such step, or knows that
    /// the field is empty.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn move_caret_to_end(&mut self, _frame: Frame) -> Result<(), String> {
        Ok(())
    }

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

    /// Dispatches a continuous touch trajectory along `waypoints` (with `fallback_duration_ms`
    /// used when the driver only supports 2-point straight swipes).
    ///
    /// Returns `Ok(true)` when intermediate waypoints were dispatched continuously, or
    /// `Ok(false)` when the driver collapsed the trajectory to a 2-point straight swipe.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn swipe_waypoints(
        &mut self,
        waypoints: &[SwipeWaypoint],
        fallback_duration_ms: u32,
    ) -> Result<bool, String> {
        let (Some(first), Some(last)) = (waypoints.first(), waypoints.last()) else {
            return Ok(true);
        };
        self.swipe(first.point, last.point, fallback_duration_ms.max(1))?;
        Ok(false)
    }

    /// Swipes from `start` to `end` over `duration_ms` with natural touch motion.
    ///
    /// Defaults to host-side quadratic Bezier planning dispatched through
    /// [`Self::swipe_waypoints`], explicitly reporting a limitation when the driver collapses
    /// intermediate waypoints to a straight 2-point swipe.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on driver failure.
    fn swipe_humanized(
        &mut self,
        start: Point,
        end: Point,
        duration_ms: u32,
        screen: Option<ScreenSize>,
    ) -> Result<HumanizedSwipeOutcome, String> {
        let mut rng = HumanizeRng::from_entropy();
        let plan = plan_humanized_swipe(start, end, duration_ms, screen, &mut rng);
        let curved = self.swipe_waypoints(&plan.waypoints, plan.duration_ms)?;
        let limitation = (!curved && plan.waypoints.len() > 2).then(|| {
            "driver supports 2-point swipes only; dispatched jittered endpoints and duration without intermediate curved waypoints"
                .to_string()
        });
        Ok(HumanizedSwipeOutcome {
            start: plan.start,
            end: plan.end,
            duration_ms: plan.duration_ms,
            waypoints: plan.waypoints.len(),
            curved,
            limitation,
        })
    }

    /// Performs a guarded flick-catch gesture (flick from `start` to `end`, then catch-stop
    /// momentum inside `screen` bounds).
    ///
    /// Defaults to host-side flick + actionable-control screen guard + stationary catch hold.
    ///
    /// # Errors
    ///
    /// Returns a descriptive error string on invalid bounds or driver failure.
    fn swipe_catch(
        &mut self,
        start: Point,
        end: Point,
        opts: SwipeCatchOpts,
        screen: Option<ScreenSize>,
        humanize: bool,
    ) -> Result<SwipeCatchOutcome, String> {
        let norm = opts.clamped();
        let (eff_start, eff_end, eff_dur, waypoints) = if humanize {
            let mut rng = HumanizeRng::from_entropy();
            let h = plan_humanized_swipe(start, end, norm.duration_ms, screen, &mut rng);
            (h.start, h.end, h.duration_ms, Some(h.waypoints))
        } else {
            (start, end, norm.duration_ms, None)
        };
        let plan = plan_host_swipe_catch(
            eff_start,
            eff_end,
            SwipeCatchOpts {
                duration_ms: eff_dur,
                ..norm
            },
            screen,
        )?;
        if let Some(wps) = waypoints.as_deref() {
            let _ = self.swipe_waypoints(wps, plan.duration_ms)?;
        } else {
            self.swipe(plan.start, plan.end, plan.duration_ms)?;
        }
        let flick_done = Instant::now();
        let read_res = self.read_screen();
        run_guarded_host_swipe_catch(
            plan,
            norm.catch_back_px,
            flick_done,
            read_res,
            |catch_pt, hold_ms| self.swipe(catch_pt, catch_pt, hold_ms),
        )
    }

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

fn is_invisible_format_char(ch: char) -> bool {
    matches!(
        ch,
        '\u{00AD}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'
            | '\u{2066}'..='\u{2069}'
            | '\u{FEFF}'
    )
}

fn normalize_words(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut need_space = false;
    for ch in raw.chars() {
        if is_invisible_format_char(ch) {
            continue;
        }
        if is_js_whitespace(ch) {
            if !out.is_empty() {
                need_space = true;
            }
            continue;
        }
        if need_space {
            out.push(' ');
            need_space = false;
        }
        match ch {
            '\u{2010}' | '\u{2011}' | '\u{2012}' | '\u{2212}' => out.push('-'),
            other => out.push(other),
        }
    }
    out.to_lowercase()
}

/// Folds the two Turkish forms of i onto ASCII `i`.
///
/// Unicode lowercasing turns `İ` (U+0130) into `i` plus a combining dot above (U+0307), so
/// `İptal` becomes `i\u{307}ptal` and does not equal `iptal`. It also turns ASCII `I` into `i`,
/// so `KALDIR` becomes `kaldir` and does not equal `kaldır`. Dropping the combining dot and
/// mapping dotless `ı` to `i` makes these spellings compare equal.
///
/// Text and description selectors call this only after ordinary matching finds nothing, so
/// labels that already match keep their exact result. The `phone walk` denylist applies it to
/// every label.
#[must_use]
pub fn fold_turkish_i(normalized: &str) -> String {
    normalized.replace("i\u{307}", "i").replace('ı', "i")
}

fn validate_engine_type_text(text: &str, verb: &str, clear: bool) -> Result<(), InteractError> {
    if text.is_empty() {
        if clear {
            return Ok(());
        }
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

fn same_slider_range(a: Option<NodeRange>, b: Option<NodeRange>, check_current: bool) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(ra), Some(rb)) => {
            (!check_current || ra.current.to_bits() == rb.current.to_bits())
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

fn is_android_system_bar_id(id: Option<&str>) -> bool {
    matches!(
        id,
        Some(
            "android:id/navigationBarBackground"
                | "android:id/statusBarBackground"
                | "android:id/captionBarBackground"
                | "com.android.systemui:id/navigation_bar_frame"
                | "com.android.systemui:id/status_bar_container"
        )
    )
}

fn is_android_ime_package(app: Option<&str>) -> bool {
    let Some(pkg) = app.map(trim_js_whitespace).filter(|s| !s.is_empty()) else {
        return false;
    };
    contains_ascii_ignore_case(pkg, "inputmethod")
        || contains_ascii_ignore_case(pkg, "honeyboard")
        || contains_ascii_ignore_case(pkg, "swiftkey")
        || contains_ascii_ignore_case(pkg, "gboard")
        || pkg
            .rsplit_once('.')
            .is_some_and(|(_, suffix)| suffix.eq_ignore_ascii_case("ime"))
}

/// Returns `true` when `el` is an Android input-method (soft keyboard) window node.
#[must_use]
pub fn is_android_ime_element(platform: Platform, el: &InteractElement) -> bool {
    if platform != Platform::Android {
        return false;
    }
    contains_ascii_ignore_case(&el.class, "softinputwindow")
        || contains_ascii_ignore_case(&el.class, "inputmethod")
}

fn is_unlabeled_stateless_inert(el: &InteractElement, target_frame: Option<Frame>) -> bool {
    !el.clickable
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

fn has_meaningful_app_element(platform: Platform, el: &InteractElement) -> bool {
    if el.focused == Some(true)
        || el.clickable
        || el.checked == Some(true)
        || el.selected == Some(true)
        || el.range.is_some()
    {
        return true;
    }
    if [&el.text, &el.desc, &el.value]
        .into_iter()
        .flatten()
        .any(|s| !trim_js_whitespace(s).is_empty())
    {
        return true;
    }
    if let Some(id) = el.id.as_deref() {
        let trimmed = trim_js_whitespace(id);
        if !trimmed.is_empty() {
            return platform != Platform::Android || !is_android_system_bar_id(Some(trimmed));
        }
    }
    false
}

/// Returns `true` when `elements` carries no meaningful app content (empty, system-bar
/// chrome only, unlabeled non-interactive layout/IME nodes only, or an Android IME-only window).
#[must_use]
pub fn is_chrome_or_ime_only_screen(
    platform: Platform,
    app: Option<&str>,
    elements: &[InteractElement],
) -> bool {
    if elements.is_empty() {
        return true;
    }
    if platform == Platform::Android && is_android_ime_package(app) {
        return true;
    }
    !elements
        .iter()
        .any(|el| has_meaningful_app_element(platform, el))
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
    if platform != Platform::Android || !is_unlabeled_stateless_inert(el, target_frame) {
        return false;
    }
    match el.id.as_deref() {
        Some(
            "android:id/navigationBarBackground"
            | "android:id/statusBarBackground"
            | "android:id/captionBarBackground",
        ) => el.class == "android.view.View",
        Some(
            "com.android.systemui:id/navigation_bar_frame"
            | "com.android.systemui:id/status_bar_container",
        ) => matches!(
            el.class.as_str(),
            "android.view.View" | "android.widget.FrameLayout" | "android.view.ViewGroup"
        ),
        _ => false,
    }
}

fn is_transient_android_chrome_for_continuity(
    platform: Platform,
    el: &InteractElement,
    target_frame: Option<Frame>,
    screen_size: ScreenSize,
) -> bool {
    if is_transient_system_bar_chrome(platform, el, target_frame) {
        return true;
    }
    if platform != Platform::Android || !is_unlabeled_stateless_inert(el, target_frame) {
        return false;
    }
    let has_empty_id = el
        .id
        .as_deref()
        .is_none_or(|id| trim_js_whitespace(id).is_empty());
    if !has_empty_id {
        return false;
    }
    let [_, y, w, h] = el.frame;
    let sw = i64::from(screen_size.width);
    let sh = i64::from(screen_size.height);
    if sw <= 0 || sh <= 0 || w <= 0 || h <= 0 {
        return false;
    }
    let y64 = i64::from(y);
    let w64 = i64::from(w);
    let h64 = i64::from(h);
    let anchored_top = y64 <= 2;
    let anchored_bottom = y64 + h64 >= sh - 2;

    if el.class == "android.view.View"
        && w64 * 10 >= sw * 9
        && h64 * 8 <= sh
        && (anchored_top || anchored_bottom)
    {
        return true;
    }
    if el.disabled == Some(true)
        && (is_android_ime_element(platform, el)
            || (matches!(
                el.class.as_str(),
                "android.widget.FrameLayout" | "android.view.View" | "unknown"
            ) && anchored_bottom
                && w64 * 2 >= sw
                && h64 < sh))
    {
        return true;
    }
    false
}

fn is_vision_element(el: &InteractElement) -> bool {
    el.id.as_deref().is_some_and(|id| id.starts_with("vision:")) || el.class.starts_with("Vision")
}

/// Returns `true` when `el` is status-bar, navigation-bar, or other chrome that snapshot
/// continuity ignores, including hybrid vision detections in the status-bar band.
#[must_use]
pub fn is_continuity_noise_element(
    platform: Platform,
    el: &InteractElement,
    screen_size: ScreenSize,
) -> bool {
    is_transient_android_chrome_for_continuity(platform, el, None, screen_size)
        || (is_vision_element(el) && is_vision_status_bar_element(platform, el, screen_size))
}

fn is_vision_status_bar_element(
    platform: Platform,
    el: &InteractElement,
    screen_size: ScreenSize,
) -> bool {
    let [_, y, _, h] = el.frame;
    let sh = i64::from(screen_size.height);
    if sh <= 0 || y < 0 || h <= 0 {
        return false;
    }
    let band_pct = match platform {
        Platform::Ios => 7,
        Platform::Android => 5,
    };
    let band_bottom = sh.saturating_mul(band_pct) / 100;
    i64::from(y).saturating_add(i64::from(h)) <= band_bottom
}

fn frame_l1_distance(a: Frame, b: Frame) -> i64 {
    (0..4)
        .map(|k| (i64::from(a[k]) - i64::from(b[k])).abs())
        .sum()
}

/// Length of the running clock at the start of `chars`, such as `4:59`, `01:02:03` or `0:07.4`.
///
/// Returns `None` for other numbers and for a time of day such as `7:30 PM`.
fn clock_len(chars: &[char]) -> Option<usize> {
    let digits = |from: usize| chars[from..].iter().take_while(|c| c.is_numeric()).count();
    let mut end = digits(0);
    if !(1..=3).contains(&end) {
        return None;
    }
    let mut pairs = 0;
    while chars.get(end) == Some(&':') && digits(end + 1) == 2 {
        end += 3;
        pairs += 1;
    }
    if !(1..=2).contains(&pairs) || chars.get(end) == Some(&':') {
        return None;
    }
    if matches!(chars.get(end), Some('.' | ',')) && (1..=3).contains(&digits(end + 1)) {
        end += 1 + digits(end + 1);
    }
    let after: String = chars[end..]
        .iter()
        .filter(|c| !c.is_whitespace() && **c != '.')
        .take(2)
        .collect();
    let time_of_day = after.eq_ignore_ascii_case("am") || after.eq_ignore_ascii_case("pm");
    (!time_of_day).then_some(end)
}

/// Length of the spoken duration at the start of `chars`, such as `29s` or `4 minutes`, and
/// whether its unit is seconds.
fn spoken_duration_len(chars: &[char]) -> Option<(usize, bool)> {
    let digits = chars.iter().take_while(|c| c.is_numeric()).count();
    let gap = chars[digits..]
        .iter()
        .take_while(|c| c.is_whitespace())
        .count();
    let unit: String = chars[digits + gap..]
        .iter()
        .take_while(|c| c.is_alphabetic())
        .flat_map(|c| c.to_lowercase())
        .collect();
    let seconds = match unit.as_str() {
        "s" | "sec" | "secs" | "second" | "seconds" => true,
        "m" | "min" | "mins" | "minute" | "minutes" | "h" | "hr" | "hrs" | "hour" | "hours" => {
            false
        }
        _ => return None,
    };
    Some((digits, seconds))
}

/// Returns `text` with the digits of its running clocks taken out, or `None` when it shows none.
///
/// A spoken duration counts only when it is given to the second, because `arrives in 15 minutes`
/// is a fact about the screen and not a clock.
fn text_without_clocks(text: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut clocks = String::with_capacity(text.len());
    let mut spoken = String::with_capacity(text.len());
    let (mut has_clock, mut has_seconds) = (false, false);
    let mut i = 0;
    while i < chars.len() {
        let inside_word = i > 0 && (chars[i - 1].is_alphanumeric() || ".,:".contains(chars[i - 1]));
        if !chars[i].is_numeric() || inside_word {
            clocks.push(chars[i]);
            spoken.push(chars[i]);
            i += 1;
        } else if let Some(len) = clock_len(&chars[i..]) {
            has_clock = true;
            i += len;
        } else if let Some((len, seconds)) = spoken_duration_len(&chars[i..]) {
            has_seconds |= seconds;
            clocks.extend(&chars[i..i + len]);
            i += len;
        } else {
            clocks.push(chars[i]);
            spoken.push(chars[i]);
            i += 1;
        }
    }
    if has_seconds {
        Some(spoken)
    } else {
        has_clock.then_some(clocks)
    }
}

/// Whether two readings of one label differ at most in a running clock.
///
/// Used by snapshot continuity and by `phone snapshot --diff` so a ticking clock is not
/// reported as a content change.
#[must_use]
pub fn same_label_ignoring_clocks(a: Option<&str>, b: Option<&str>) -> bool {
    same_text_ignoring_clocks(a, b)
}

/// Whether two readings of one label differ at most in a running clock.
fn same_text_ignoring_clocks(a: Option<&str>, b: Option<&str>) -> bool {
    if opt_str_eq(a, b) {
        return true;
    }
    a.and_then(text_without_clocks)
        .zip(b.and_then(text_without_clocks))
        .is_some_and(|(a, b)| a == b)
}

/// Compares one element of the saved snapshot with its live counterpart.
///
/// The target itself must be unchanged. Any other element may also show what moves by itself
/// while media plays or a timer runs: a clock in plain text, and the position of a progress bar.
/// Without that, no ref could be used on such a screen, since every fresh snapshot is stale a
/// second later. A control labeled with a time, such as a booking slot, is still compared exactly.
fn elements_match_for_continuity(
    a: &InteractElement,
    b: &InteractElement,
    is_target: bool,
    frame_tolerance_px: i64,
) -> bool {
    let plain_text = |el: &InteractElement| {
        !is_interactive_occluder(el) && !is_ios_interactive_control_class(&el.class)
    };
    let same_text = if !is_target && plain_text(a) && plain_text(b) {
        same_text_ignoring_clocks
    } else {
        opt_str_eq
    };
    if !same_text(a.text.as_deref(), b.text.as_deref())
        || !same_text(a.desc.as_deref(), b.desc.as_deref())
        || !opt_str_eq(a.id.as_deref(), b.id.as_deref())
        || a.class != b.class
        || (is_target && !opt_str_eq(a.value.as_deref(), b.value.as_deref()))
        || a.checked.unwrap_or(false) != b.checked.unwrap_or(false)
        || a.selected.unwrap_or(false) != b.selected.unwrap_or(false)
        || a.disabled.unwrap_or(false) != b.disabled.unwrap_or(false)
        || !same_slider_range(a.range, b.range, is_target)
    {
        return false;
    }
    (0..4).all(|k| (i64::from(a.frame[k]) - i64::from(b.frame[k])).abs() <= frame_tolerance_px)
}

fn count_matched_vision_elements(
    restored: &[&InteractElement],
    live: &[&InteractElement],
) -> usize {
    let mut used_live = vec![false; live.len()];
    let mut matched = 0usize;
    for r_el in restored {
        let best = live
            .iter()
            .enumerate()
            .filter(|(j, _)| !used_live[*j])
            .filter(|(_, l_el)| elements_match_for_continuity(r_el, l_el, true, 2))
            .min_by_key(|(_, l_el)| frame_l1_distance(r_el.frame, l_el.frame))
            .map(|(j, _)| j);
        if let Some(j) = best {
            used_live[j] = true;
            matched += 1;
        }
    }
    matched
}

fn is_hybrid_vision_snapshot_continuous(
    platform: Platform,
    restored: &SnapshotScreen,
    live: &RawScreen,
    target_idx: usize,
    restored_size: ScreenSize,
) -> bool {
    let Some(target_el) = restored.elements.get(target_idx) else {
        return false;
    };
    let target_frame = Some(target_el.frame);
    let filter_chrome = platform == Platform::Android
        && !is_transient_android_chrome_for_continuity(platform, target_el, None, restored_size);

    let mut restored_native = restored.elements.iter().enumerate().filter(|(_, el)| {
        !is_vision_element(el)
            && (!filter_chrome
                || !is_transient_android_chrome_for_continuity(
                    platform,
                    el,
                    target_frame,
                    restored_size,
                ))
    });
    let mut live_native = live.elements.iter().filter(|el| {
        !is_vision_element(el)
            && (!filter_chrome
                || !is_transient_android_chrome_for_continuity(
                    platform,
                    el,
                    target_frame,
                    restored_size,
                ))
    });

    let mut native_ax_count = 0usize;
    loop {
        match (restored_native.next(), live_native.next()) {
            (None, None) => break,
            (Some((orig_idx, a)), Some(b)) => {
                if !elements_match_for_continuity(a, b, orig_idx == target_idx, 1) {
                    return false;
                }
                native_ax_count += 1;
            }
            _ => return false,
        }
    }

    let target_is_vision = is_vision_element(target_el);
    let matched_target_live_idx = if target_is_vision {
        let matched = live
            .elements
            .iter()
            .enumerate()
            .filter(|(_, el)| is_vision_element(el))
            .filter(|(_, el)| elements_match_for_continuity(target_el, el, true, 2))
            .min_by_key(|(_, el)| frame_l1_distance(target_el.frame, el.frame))
            .map(|(idx, _)| idx);
        let Some(live_idx) = matched else {
            return false;
        };
        Some(live_idx)
    } else {
        None
    };

    let restored_other_vision: Vec<&InteractElement> = restored
        .elements
        .iter()
        .enumerate()
        .filter(|(idx, el)| {
            *idx != target_idx
                && is_vision_element(el)
                && !is_vision_status_bar_element(platform, el, restored_size)
        })
        .map(|(_, el)| el)
        .collect();
    let live_other_vision: Vec<&InteractElement> = live
        .elements
        .iter()
        .enumerate()
        .filter(|(idx, el)| {
            Some(*idx) != matched_target_live_idx
                && is_vision_element(el)
                && !is_vision_status_bar_element(platform, el, restored_size)
        })
        .map(|(_, el)| el)
        .collect();

    let other_matched = count_matched_vision_elements(&restored_other_vision, &live_other_vision);
    let target_vision_count = usize::from(target_is_vision);
    let matched = other_matched.saturating_add(target_vision_count);
    let total_max = restored_other_vision
        .len()
        .max(live_other_vision.len())
        .saturating_add(target_vision_count);

    if native_ax_count > 0 {
        total_max == 0
            || matched.saturating_mul(4) >= total_max.saturating_mul(3)
            || total_max.saturating_sub(matched) <= 1
    } else {
        matched > 0 && matched.saturating_mul(4) >= total_max.saturating_mul(3)
    }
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

    let has_vision = restored.elements.iter().any(is_vision_element)
        || live.elements.iter().any(is_vision_element);
    if has_vision {
        return is_hybrid_vision_snapshot_continuous(
            platform,
            restored,
            live,
            target_idx,
            restored_size,
        );
    }

    let target_frame = restored.elements.get(target_idx).map(|el| el.frame);
    let filter_chrome = platform == Platform::Android
        && !restored.elements.get(target_idx).is_some_and(|el| {
            is_transient_android_chrome_for_continuity(platform, el, None, restored_size)
        });

    let mut restored_iter = restored
        .elements
        .iter()
        .enumerate()
        .filter(|(_, el)| {
            !filter_chrome
                || !is_transient_android_chrome_for_continuity(
                    platform,
                    el,
                    target_frame,
                    restored_size,
                )
        })
        .peekable();

    if restored_app.is_empty() && restored_iter.peek().is_none() {
        return false;
    }

    let mut live_iter = live.elements.iter().filter(|el| {
        !filter_chrome
            || !is_transient_android_chrome_for_continuity(
                platform,
                el,
                target_frame,
                restored_size,
            )
    });

    loop {
        match (restored_iter.next(), live_iter.next()) {
            (None, None) => return true,
            (Some((orig_idx, a)), Some(b)) => {
                if !elements_match_for_continuity(a, b, orig_idx == target_idx, 1) {
                    return false;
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
    let text_matches = |candidate: Option<&String>, turkish_i: bool| -> bool {
        let Some(raw) = candidate else {
            return false;
        };
        let norm = normalize_words(raw);
        if norm.is_empty() {
            return false;
        }
        let (norm, want) = if turkish_i {
            (fold_turkish_i(&norm), fold_turkish_i(&want))
        } else {
            (norm, want.clone())
        };
        if selector.exact {
            norm == want
        } else {
            norm.contains(&want)
        }
    };
    let find_text_or_desc = |turkish_i: bool| -> Vec<&'a InteractElement> {
        if selector.kind == SelectorKind::Desc {
            let by_desc: Vec<&InteractElement> = elements
                .iter()
                .filter(|el| text_matches(el.desc.as_ref(), turkish_i))
                .collect();
            if !by_desc.is_empty() {
                return by_desc;
            }
        }
        elements
            .iter()
            .filter(|el| text_matches(el.text.as_ref(), turkish_i))
            .collect()
    };

    match selector.kind {
        SelectorKind::Text | SelectorKind::Desc => {
            let primary = find_text_or_desc(false);
            // Retry with Turkish i folding only after the ordinary lookup, including the
            // desc-to-text fallback, finds nothing.
            if primary.is_empty() {
                find_text_or_desc(true)
            } else {
                primary
            }
        }
        SelectorKind::Res => {
            let id_suffix = format!(":id/{want}");
            let slash_suffix = format!("/{want}");
            let colon_suffix = want.starts_with("id/").then(|| format!(":{want}"));
            elements
                .iter()
                .filter(|el| {
                    let Some(raw_id) = el.id.as_ref() else {
                        return false;
                    };
                    let id = normalize_words(raw_id);
                    !id.is_empty()
                        && (id == want
                            || id.ends_with(&id_suffix)
                            || id.ends_with(&slash_suffix)
                            || colon_suffix
                                .as_deref()
                                .is_some_and(|suffix| id.ends_with(suffix)))
                })
                .collect()
        }
    }
}

const CONTEXT_LABEL_MAX_CHARS: usize = 48;
const CONTEXT_MAX_CHARS: usize = 120;

/// Like [`frame_contains`], but an empty `inner` counts too, so a zero-size spacer does not end a row.
fn frame_encloses(outer: Frame, inner: Frame) -> bool {
    let edge = |start: i32, len: i32| i64::from(start) + i64::from(len);
    outer[0] <= inner[0]
        && outer[1] <= inner[1]
        && edge(outer[0], outer[2]) >= edge(inner[0], inner[2])
        && edge(outer[1], outer[3]) >= edge(inner[1], inner[3])
}

fn shorten(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let cut: String = text.chars().take(max_chars).collect();
    format!("{}...", cut.trim_end())
}

/// Returns the text that tells `target` apart from the other `matches`, such as the product name in
/// its list row, or `None` when no enclosing element separates them.
///
/// Elements are in depth-first order, so everything between an enclosing element and `target` is
/// inside that element. Frames alone are not enough: a long title can spill out of its card, and a
/// sticky header can float over one.
fn match_context(
    elements: &[InteractElement],
    matches: &[&InteractElement],
    target: &InteractElement,
) -> Option<String> {
    let area = |frame: Frame| i64::from(frame[2]) * i64::from(frame[3]);
    let is_other = |el: &InteractElement| {
        !std::ptr::eq(el, target) && matches.iter().any(|other| std::ptr::eq(*other, el))
    };
    let at = elements.iter().position(|el| std::ptr::eq(el, target))?;

    for (start, group) in elements[..at].iter().enumerate().rev() {
        if is_other(group) {
            return None;
        }
        if area(group.frame) <= area(target.frame)
            || !frame_encloses(group.frame, target.frame)
            || matches
                .iter()
                .any(|el| is_other(el) && frame_encloses(group.frame, el.frame))
        {
            continue;
        }
        let after = elements[at + 1..]
            .iter()
            .take_while(|el| !is_other(el) && frame_encloses(group.frame, el.frame))
            .filter(|el| !frame_encloses(target.frame, el.frame));
        let mut labels: Vec<String> = Vec::new();
        for raw in elements[start..at]
            .iter()
            .chain(after)
            .flat_map(|el| [&el.text, &el.desc])
            .flatten()
        {
            let words = raw.split_whitespace().collect::<Vec<_>>().join(" ");
            let label = shorten(&words, CONTEXT_LABEL_MAX_CHARS);
            if !label.is_empty() && !labels.contains(&label) {
                labels.push(label);
            }
        }
        if !labels.is_empty() {
            return Some(shorten(&labels.join(", "), CONTEXT_MAX_CHARS));
        }
    }
    None
}

fn selector_not_found_error(
    selector: &Selector,
    count: usize,
    elements: &[InteractElement],
) -> InteractError {
    let mut message = if let Some(index) = selector.index {
        format!(
            "selector {}=\"{}\"[{}] matched {} element(s)",
            selector.kind.as_str(),
            selector.value,
            index,
            count
        )
    } else {
        format!(
            "selector {}=\"{}\" was not found on the screen",
            selector.kind.as_str(),
            selector.value
        )
    };

    if selector.kind == SelectorKind::Text && count == 0 {
        let desc_selector = Selector {
            kind: SelectorKind::Desc,
            value: selector.value.clone(),
            index: None,
            exact: selector.exact,
        };
        let desc_matches = match_elements(elements, &desc_selector);
        if let Some(first) = desc_matches.first() {
            if desc_matches.len() == 1 {
                let desc = first.desc.as_deref().unwrap_or(selector.value.as_str());
                let _ = write!(message, " (1 element has desc=\"{desc}\"; use --desc)");
            } else if selector.exact {
                let _ = write!(
                    message,
                    " ({} elements have desc=\"{}\"; use --desc)",
                    desc_matches.len(),
                    selector.value
                );
            } else {
                let _ = write!(
                    message,
                    " ({} elements match desc=\"{}\"; use --desc)",
                    desc_matches.len(),
                    selector.value
                );
            }
        }
    }

    InteractError::NotFound(message)
}

/// Deterministic local interaction engine owning generational snapshot refs (`seq`, `e0..eN`).
#[derive(Debug)]
pub struct InteractEngine<B: InteractBackend> {
    backend: B,
    seq: u64,
    active_snapshot: Option<SnapshotScreen>,
    restored_unverified: bool,
}

/// Snapshot state saved before a turn whose result has not been returned to a caller.
#[derive(Debug)]
pub struct InteractCheckpoint {
    seq: u64,
    snapshot: Option<SnapshotScreen>,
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

    /// Saves the current snapshot state before a turn begins.
    #[must_use]
    pub fn checkpoint(&self) -> InteractCheckpoint {
        InteractCheckpoint {
            seq: self.seq,
            snapshot: self.active_snapshot.clone(),
        }
    }

    /// Discards an unobserved turn's snapshot state after a failed lookup.
    ///
    /// Restore on the engine that created the checkpoint, while handling the failed turn
    /// it was taken for and before the next turn begins. Restore only if the failed turn
    /// returned no snapshot and dispatched no action; the restored snapshot is rechecked
    /// for continuity on reuse.
    pub fn restore_checkpoint(&mut self, checkpoint: InteractCheckpoint) {
        self.seq = checkpoint.seq;
        self.active_snapshot = checkpoint.snapshot;
        self.restored_unverified = self.active_snapshot.is_some();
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
        self.resolve_target_for(target, SelectorIntent::Any)
    }

    fn resolve_target_for(
        &mut self,
        target: &Target,
        intent: SelectorIntent,
    ) -> Result<ResolvedTarget, InteractError> {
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
            Target::Selector(selector) => self.resolve_selector(selector, intent),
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
                (Some((searched_seq, count)), _) => format!(
                    "snapshot ref \"{}\" was not found on snapshot seq {searched_seq} (element count: {count}, current seq: {current_seq})",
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

    fn resolve_selector(
        &mut self,
        selector: &Selector,
        intent: SelectorIntent,
    ) -> Result<ResolvedTarget, InteractError> {
        // INVARIANT: declarative selectors never resolve against a cross-turn restored snapshot.
        if self.active_snapshot.is_none() || self.restored_unverified {
            let platform = self.backend.platform();
            let mut live = self.backend.read_screen().map_err(InteractError::Driver)?;
            let selector_missing = |els: &[InteractElement]| -> Option<usize> {
                let count = match_elements(els, selector).len();
                let missing = selector.index.map_or(count == 0, |idx| idx >= count);
                missing.then_some(count)
            };
            if selector_missing(&live.elements).is_some()
                && is_chrome_or_ime_only_screen(platform, live.app.as_deref(), &live.elements)
            {
                if let Ok(retried) = self.backend.read_screen() {
                    live = retried;
                }
            }
            if let Some(count) = selector_missing(&live.elements) {
                if is_chrome_or_ime_only_screen(platform, live.app.as_deref(), &live.elements) {
                    return Err(selector_not_found_error(selector, count, &live.elements));
                }
            }
            let _ = self.adopt_raw_screen(live);
        }
        let screen = self.active_snapshot.as_ref().ok_or_else(|| {
            InteractError::Driver("missing live snapshot during selector resolution".to_string())
        })?;
        let matches = match_elements(&screen.elements, selector);
        let picked = if let Some(index) = selector.index {
            matches.get(index).copied().ok_or_else(|| {
                selector_not_found_error(selector, matches.len(), &screen.elements)
            })?
        } else {
            match matches.len() {
                0 => return Err(selector_not_found_error(selector, 0, &screen.elements)),
                1 => matches[0],
                count => {
                    if let Some(picked) =
                        pick_match_for_intent(self.backend.platform(), &matches, intent)
                    {
                        picked
                    } else {
                        return Err(InteractError::AmbiguousMatch {
                            selector: format!("{}=\"{}\"", selector.kind.as_str(), selector.value),
                            count,
                            contexts: matches
                                .iter()
                                .map(|el| match_context(&screen.elements, &matches, el))
                                .collect(),
                        });
                    }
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
        let resolved = self.resolve_target_for(target, SelectorIntent::Tap)?;
        let snapshot_seq = self.active_snapshot.as_ref().map(|s| s.seq);
        self.invalidate();
        if let (Some(ref_id), Some(seq)) = (resolved.r#ref.as_deref(), snapshot_seq) {
            self.backend.tap_snapshot_ref(ref_id, seq, resolved.point)?;
        } else {
            self.backend
                .tap(resolved.point)
                .map_err(InteractError::Driver)?;
        }
        Ok(resolved)
    }

    /// Resolves `target`, invalidates the active snapshot, and dispatches a natural jittered tap
    /// clamped inside the resolved element frame and screen bounds.
    ///
    /// # Errors
    ///
    /// Returns target resolution errors (including [`InteractError::StaleRef`]) or driver errors.
    pub fn tap_humanized(
        &mut self,
        target: &Target,
    ) -> Result<HumanizedTapDispatch, InteractError> {
        let mut resolved = self.resolve_target_for(target, SelectorIntent::Tap)?;
        let screen = self.active_snapshot.as_ref().and_then(|s| s.size);
        let frame = resolved.element.as_ref().map(|e| e.frame);
        self.invalidate();
        let outcome = self
            .backend
            .tap_humanized(resolved.point, frame, screen)
            .map_err(InteractError::Driver)?;
        resolved.point = outcome.point;
        Ok(HumanizedTapDispatch {
            resolved,
            hold_ms: outcome.hold_ms,
            hold_applied: outcome.hold_applied,
        })
    }

    /// Returns `true` when tapping `resolved` may open a separate text field instead of focusing
    /// the element itself, as the search bar on a map or store home screen does.
    ///
    /// The class alone is not enough: Google Maps reports its search bar as an `EditText`. A real
    /// `EditText` is a leaf view, so one that contains other elements is a container.
    fn may_open_another_field(&self, resolved: &ResolvedTarget) -> bool {
        let (Some(el), Some(snapshot)) = (&resolved.element, &self.active_snapshot) else {
            return false;
        };
        if el.focused == Some(true) {
            return false;
        }
        !is_editable_class(self.backend.platform(), &el.class)
            || snapshot
                .elements
                .iter()
                .any(|other| other.frame != el.frame && frame_contains(el.frame, other.frame))
    }

    /// Waits until a text field is connected to the keyboard, for at most
    /// [`TEXT_INPUT_CONNECT_TIMEOUT`]. Returns at once when the driver cannot tell.
    fn wait_for_text_input(&mut self) {
        let deadline = Instant::now() + TEXT_INPUT_CONNECT_TIMEOUT;
        while self.backend.text_input_connected() == Some(false) && Instant::now() < deadline {
            thread::sleep(TEXT_INPUT_POLL_INTERVAL);
        }
    }

    /// Fills `target` with `text`.
    ///
    /// Validates `text` (non-empty unless `clear` is set, no NUL bytes, within
    /// [`MAX_TEXT_CHARS`]) before resolving or tapping any element. On iOS
    /// (`Platform::Ios`), `PickerWheel` elements dispatch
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
        validate_engine_type_text(text, "fill", clear)?;
        let resolved = self.resolve_target_for(target, SelectorIntent::Fill)?;
        let snapshot_seq = self.active_snapshot.as_ref().map(|s| s.seq);
        let opens_field = self.may_open_another_field(&resolved);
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

        let append_to = resolved
            .element
            .as_ref()
            .filter(|el| !clear && el.is_filled_text_field())
            .map(|el| el.frame);
        if let Some(field) = append_to {
            if self
                .backend
                .append_to_field(resolved.point, field, text)
                .map_err(InteractError::Driver)?
            {
                return Ok(FillDispatch::TapAndType { resolved });
            }
        }

        if let (Some(ref_id), Some(seq)) = (resolved.r#ref.as_deref(), snapshot_seq) {
            self.backend.tap_snapshot_ref(ref_id, seq, resolved.point)?;
        } else {
            self.backend
                .tap(resolved.point)
                .map_err(InteractError::Driver)?;
        }
        if opens_field {
            self.wait_for_text_input();
        }
        if let Some(field) = append_to {
            self.backend
                .move_caret_to_end(field)
                .map_err(InteractError::Driver)?;
        }
        self.backend
            .type_text(text, clear)
            .map_err(InteractError::Driver)?;
        Ok(FillDispatch::TapAndType { resolved })
    }

    /// Fills `target` with `text` using natural tap jitter/hold and natural typing cadence.
    ///
    /// # Errors
    ///
    /// Returns validation, target resolution (including [`InteractError::StaleRef`]), or driver errors.
    pub fn fill_humanized(
        &mut self,
        target: &Target,
        text: &str,
        clear: bool,
    ) -> Result<FillDispatch, InteractError> {
        validate_engine_type_text(text, "fill", clear)?;
        let mut resolved = self.resolve_target_for(target, SelectorIntent::Fill)?;
        let screen = self.active_snapshot.as_ref().and_then(|s| s.size);
        let frame = resolved.element.as_ref().map(|e| e.frame);
        let opens_field = self.may_open_another_field(&resolved);
        self.invalidate();

        // INVARIANT: only iOS PickerWheel targets bypass tap and call set_value.
        if self.backend.platform() == Platform::Ios {
            if let Some(el) = &resolved.element {
                if el.is_picker_wheel() {
                    let el_frame = el.frame;
                    self.backend
                        .set_value(el_frame, text)
                        .map_err(InteractError::Driver)?;
                    return Ok(FillDispatch::SetValue {
                        resolved,
                        frame: el_frame,
                    });
                }
            }
        }

        let append_to = resolved
            .element
            .as_ref()
            .filter(|el| !clear && el.is_filled_text_field())
            .map(|el| el.frame);

        let tap_outcome = self
            .backend
            .tap_humanized(resolved.point, frame, screen)
            .map_err(InteractError::Driver)?;
        resolved.point = tap_outcome.point;
        if opens_field {
            self.wait_for_text_input();
        }
        if let Some(field) = append_to {
            self.backend
                .move_caret_to_end(field)
                .map_err(InteractError::Driver)?;
        }
        self.backend
            .type_text_humanized(text, clear)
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

    /// Dispatches a natural curved swipe and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::InvalidTarget`] on invalid coordinates or duration,
    /// or [`InteractError::Driver`] on driver failure.
    pub fn swipe_humanized(
        &mut self,
        start: Point,
        end: Point,
        duration_ms: u32,
        screen: Option<ScreenSize>,
    ) -> Result<HumanizedSwipeOutcome, InteractError> {
        if start.x < 0 || start.y < 0 || end.x < 0 || end.y < 0 || duration_ms == 0 {
            return Err(InteractError::InvalidTarget(
                "swipe requires non-negative coordinates and positive durationMs".to_string(),
            ));
        }
        let resolved_screen = screen.or_else(|| self.active_snapshot.as_ref().and_then(|s| s.size));
        self.invalidate();
        self.backend
            .swipe_humanized(start, end, duration_ms, resolved_screen)
            .map_err(InteractError::Driver)
    }

    /// Dispatches a guarded flick-catch gesture and invalidates the active snapshot.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::InvalidTarget`] on invalid coordinates or duration,
    /// or [`InteractError::Driver`] on driver failure.
    pub fn swipe_catch(
        &mut self,
        start: Point,
        end: Point,
        opts: SwipeCatchOpts,
        screen: Option<ScreenSize>,
        humanize: bool,
    ) -> Result<SwipeCatchOutcome, InteractError> {
        if start.x < 0 || start.y < 0 || end.x < 0 || end.y < 0 || opts.duration_ms == 0 {
            return Err(InteractError::InvalidTarget(
                "swipe-catch requires non-negative coordinates and positive durationMs".to_string(),
            ));
        }
        let resolved_screen = screen.or_else(|| self.active_snapshot.as_ref().and_then(|s| s.size));
        self.invalidate();
        self.backend
            .swipe_catch(start, end, opts, resolved_screen, humanize)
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
        validate_engine_type_text(text, "type", clear)?;
        self.backend
            .check_untargeted_type()
            .map_err(InteractError::Driver)?;
        self.invalidate();
        self.backend
            .type_text(text, clear)
            .map_err(InteractError::Driver)
    }

    /// Types into the currently focused field using natural per-chunk cadence and invalidates
    /// the active snapshot.
    ///
    /// Invokes [`InteractBackend::check_untargeted_type`] before invalidating or sending text.
    ///
    /// # Errors
    ///
    /// Returns [`InteractError::InvalidTarget`] on invalid text or [`InteractError::Driver`]
    /// if the backend refuses untargeted typing or fails to send text.
    pub fn type_text_humanized(&mut self, text: &str, clear: bool) -> Result<(), InteractError> {
        validate_engine_type_text(text, "type", clear)?;
        self.backend
            .check_untargeted_type()
            .map_err(InteractError::Driver)?;
        self.invalidate();
        self.backend
            .type_text_humanized(text, clear)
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
    use std::collections::VecDeque;

    use super::*;
    use crate::uiautomator::{parse_uiautomator_snapshot, parse_uiautomator_xml};

    #[derive(Debug, PartialEq)]
    enum Call {
        ReadScreen,
        Tap(Point),
        TapHumanized(Point),
        CheckUntargetedType,
        TypeText(String, bool),
        TypeTextHumanized(String, bool),
        AppendToField(Frame, String),
        MoveCaretToEnd(Frame),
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
        /// Answers for `text_input_connected`, in order; `None` once used up.
        input_connected: VecDeque<bool>,
        input_checks: usize,
        appends_in_one_step: bool,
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
                input_connected: VecDeque::new(),
                input_checks: 0,
                appends_in_one_step: false,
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

        fn tap_humanized(
            &mut self,
            point: Point,
            _frame: Option<Frame>,
            _screen: Option<ScreenSize>,
        ) -> Result<HumanizedTapOutcome, String> {
            self.calls.push(Call::TapHumanized(point));
            Ok(HumanizedTapOutcome {
                point,
                hold_ms: None,
                hold_applied: false,
            })
        }

        fn text_input_connected(&mut self) -> Option<bool> {
            self.input_checks += 1;
            self.input_connected.pop_front()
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

        fn type_text_humanized(&mut self, text: &str, clear: bool) -> Result<(), String> {
            self.calls
                .push(Call::TypeTextHumanized(text.to_string(), clear));
            Ok(())
        }

        fn append_to_field(
            &mut self,
            _point: Point,
            frame: Frame,
            text: &str,
        ) -> Result<bool, String> {
            if self.appends_in_one_step {
                self.calls
                    .push(Call::AppendToField(frame, text.to_string()));
            }
            Ok(self.appends_in_one_step)
        }

        fn move_caret_to_end(&mut self, frame: Frame) -> Result<(), String> {
            self.calls.push(Call::MoveCaretToEnd(frame));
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
            password: None,
            scrollable: None,
            hint: None,
            clickable: false,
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
    fn frame_center_rejects_out_of_bounds_screen_edge_pixels() {
        let screen = Some(ScreenSize::new(100, 200));

        let right_edge = sample_el(
            "Right edge",
            None,
            None,
            "android.widget.Button",
            [99, 50, 1, 30],
        );
        assert_eq!(right_edge.frame_center(screen), None);

        let bottom_edge = sample_el(
            "Bottom edge",
            None,
            None,
            "android.widget.Button",
            [10, 199, 30, 1],
        );
        assert_eq!(bottom_edge.frame_center(screen), None);

        let nearby = sample_el(
            "Visible",
            None,
            None,
            "android.widget.Button",
            [98, 40, 2, 20],
        );
        assert_eq!(nearby.frame_center(screen), Some(Point { x: 99, y: 50 }));
        assert_eq!(nearby.frame_center(None), Some(Point { x: 99, y: 50 }));
    }

    #[test]
    fn frame_center_preserves_unknown_size_fallback() {
        let button = sample_el(
            "Submit",
            None,
            None,
            "android.widget.Button",
            [10, 20, 30, 40],
        );
        assert_eq!(
            button.frame_center(Some(ScreenSize::new(0, 100))),
            Some(Point { x: 25, y: 40 })
        );
        assert_eq!(
            button.frame_center(Some(ScreenSize::new(100, 0))),
            Some(Point { x: 25, y: 40 })
        );
        assert_eq!(button.frame_center(None), Some(Point { x: 25, y: 40 }));
    }

    #[test]
    fn turkish_i_fallback_matches_dotted_and_dotless_i() {
        let el = |label| sample_el(label, Some(label), Some(label), "Button", [0, 0, 10, 10]);
        for (label, query) in [
            ("İptal", "iptal"),
            ("İzin ver", "izin ver"),
            ("iptal", "İPTAL"),
            ("I\u{307}zin ver", "izin ver"),
            ("KALDIR", "kaldır"),
            ("SATIN AL", "satın al"),
            ("Kayıt ol", "KAYIT OL"),
            ("Işık", "ışık"),
        ] {
            let els = [el(label)];
            assert_eq!(
                match_elements(&els, &Selector::text(query)).len(),
                1,
                "{label:?} should match {query:?}"
            );
            assert_eq!(match_elements(&els, &Selector::desc(query)).len(), 1);
            assert!(match_elements(&els, &Selector::res(query)).is_empty());
        }

        let mut substring = Selector::text("iptal");
        substring.exact = false;
        assert_eq!(match_elements(&[el("Şimdi İptal et")], &substring).len(), 1);
    }

    #[test]
    fn turkish_i_fallback_keeps_ordinary_matches() {
        let el = |label| sample_el(label, Some(label), Some(label), "Button", [0, 0, 10, 10]);
        // Both spellings on screen: each query still resolves to its own label.
        let els = [el("sık"), el("sik")];
        for label in ["sik", "sık"] {
            let hits = match_elements(&els, &Selector::text(label));
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].text.as_deref(), Some(label));
        }
        // A desc selector whose ordinary lookup falls back to text keeps that text match.
        let mixed = [
            sample_el("iptal", None, None, "Button", [0, 0, 10, 10]),
            sample_el("", Some("İptal"), None, "Button", [0, 50, 10, 10]),
        ];
        let hits = match_elements(&mixed, &Selector::desc("iptal"));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].text.as_deref(), Some("iptal"));

        // Unrelated labels stay unmatched, and a combining dot after another letter is kept.
        assert!(match_elements(&[el("Cancel")], &Selector::text("can")).is_empty());
        assert!(match_elements(&[el("a\u{307}")], &Selector::text("a")).is_empty());
        assert!(match_elements(&[el("İptal")], &Selector::text("ipt")).is_empty());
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
    fn strips_ufeff_without_splitting_words_in_selectors() {
        assert_eq!(normalize_words("r/\u{FEFF}Android"), "r/android");
        assert_eq!(normalize_words("Join r/\u{FEFF}Android"), "join r/android");
        assert_eq!(
            normalize_words("Join \u{FEFF} r/\u{FEFF}Android"),
            "join r/android"
        );
        assert_eq!(normalize_words("\u{FEFF}"), "");
        assert_eq!(normalize_words("  \u{FEFF}  "), "");

        let els = vec![
            sample_el("r/\u{FEFF}Android", None, None, "TextView", [0, 0, 100, 40]),
            sample_el(
                "Join r/\u{FEFF}Android",
                None,
                None,
                "Button",
                [0, 50, 120, 40],
            ),
            sample_el(
                "",
                Some("r/\u{FEFF}Android"),
                None,
                "Button",
                [0, 100, 100, 40],
            ),
        ];

        assert_eq!(match_elements(&els, &Selector::text("r/Android")).len(), 1);
        assert_eq!(
            match_elements(&els, &Selector::text("Join r/Android")).len(),
            1
        );
        assert_eq!(
            match_elements(&els, &Selector::text("r/Android").with_exact(false)).len(),
            2
        );
        assert_eq!(match_elements(&els, &Selector::desc("r/Android")).len(), 1);
    }

    #[test]
    fn strips_zero_width_and_invisible_format_chars_in_selectors() {
        assert_eq!(normalize_words("\u{200B}\u{200B}Harlem\u{200B}"), "harlem");
        assert_eq!(normalize_words("Dan\u{200B}bury"), "danbury");
        assert_eq!(normalize_words("\u{200B}  Harlem  \u{200B}"), "harlem");
        assert_eq!(normalize_words("\u{200B}\u{2060}\u{00AD}"), "");

        for ch in [
            '\u{00AD}', '\u{200B}', '\u{200C}', '\u{200D}', '\u{200E}', '\u{200F}', '\u{202A}',
            '\u{202B}', '\u{202C}', '\u{202D}', '\u{202E}', '\u{2060}', '\u{2066}', '\u{2067}',
            '\u{2068}', '\u{2069}', '\u{FEFF}',
        ] {
            let wrapped = format!("{ch}Har{ch}lem{ch}");
            assert_eq!(normalize_words(&wrapped), "harlem");
            let spaced = format!("New {ch} Haven");
            assert_eq!(normalize_words(&spaced), "new haven");
        }

        let els = vec![
            sample_el(
                "\u{200B}\u{200B}Harlem\u{200B}",
                None,
                None,
                "TextView",
                [0, 0, 100, 40],
            ),
            sample_el(
                "",
                Some("\u{200B}\u{200B}Harlem\u{200B}"),
                None,
                "Button",
                [0, 50, 100, 40],
            ),
            sample_el(
                "\u{2066}Harlem Line\u{2069}",
                None,
                None,
                "TextView",
                [0, 100, 140, 40],
            ),
        ];

        assert_eq!(match_elements(&els, &Selector::text("Harlem")).len(), 1);
        assert_eq!(match_elements(&els, &Selector::desc("Harlem")).len(), 1);
        assert_eq!(
            match_elements(&els, &Selector::text("Harlem").with_exact(false)).len(),
            2
        );
        assert_eq!(
            match_elements(&els, &Selector::text("Harlem Line")).len(),
            1
        );
    }

    #[test]
    fn folds_unicode_hyphens_in_text_and_desc_selectors() {
        for hyphen in ['\u{2010}', '\u{2011}', '\u{2012}', '\u{2212}'] {
            let text_label = format!("Mobile data & Wi{hyphen}Fi");
            let desc_label = format!("Auto{hyphen}connect");
            let els = vec![
                sample_el(&text_label, None, None, "TextView", [0, 0, 100, 40]),
                sample_el("", Some(&desc_label), None, "Switch", [0, 50, 100, 40]),
            ];

            assert_eq!(
                match_elements(&els, &Selector::text("Mobile data & Wi-Fi")).len(),
                1,
                "ASCII hyphen --text should match U+{:04X}",
                u32::from(hyphen)
            );
            assert_eq!(
                match_elements(&els, &Selector::text("Wi-Fi").with_exact(false)).len(),
                1,
                "substring --text should match U+{:04X}",
                u32::from(hyphen)
            );
            assert_eq!(
                match_elements(&els, &Selector::desc("Auto-connect")).len(),
                1,
                "ASCII hyphen --desc should match U+{:04X}",
                u32::from(hyphen)
            );
            assert_eq!(
                match_elements(&els, &Selector::text("Mobile data & WiFi")).len(),
                0
            );
            assert_eq!(
                match_elements(&els, &Selector::desc("Auto connect")).len(),
                0
            );

            let ascii_els = vec![
                sample_el(
                    "Mobile data & Wi-Fi",
                    None,
                    None,
                    "TextView",
                    [0, 0, 100, 40],
                ),
                sample_el("", Some("Auto-connect"), None, "Switch", [0, 50, 100, 40]),
            ];
            assert_eq!(
                match_elements(&ascii_els, &Selector::text(&text_label)).len(),
                1,
                "Unicode hyphen U+{:04X} in --text selector should match ASCII hyphen label",
                u32::from(hyphen)
            );
            assert_eq!(
                match_elements(&ascii_els, &Selector::desc(&desc_label)).len(),
                1,
                "Unicode hyphen U+{:04X} in --desc selector should match ASCII hyphen label",
                u32::from(hyphen)
            );
        }

        let normal_els = vec![
            sample_el(
                "Mobile data & Wi-Fi",
                None,
                None,
                "TextView",
                [0, 0, 100, 40],
            ),
            sample_el("", Some("Auto-connect"), None, "Switch", [0, 50, 100, 40]),
        ];
        assert_eq!(
            match_elements(&normal_els, &Selector::text("mobile   data & wi-fi")).len(),
            1
        );
        assert_eq!(
            match_elements(&normal_els, &Selector::desc("auto-connect")).len(),
            1
        );
        assert_eq!(
            match_elements(&normal_els, &Selector::text("Bluetooth")).len(),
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

    /// Fills `e0` and returns how often the engine asked whether a field was connected.
    fn input_checks_during_fill(
        elements: Vec<InteractElement>,
        connected: &[bool],
        humanize: bool,
    ) -> usize {
        let mut backend = MockBackend::new(Platform::Android, elements);
        backend.input_connected = connected.iter().copied().collect();
        let mut engine = InteractEngine::new(backend);
        engine.state().expect("state");
        let target = Target::Ref {
            r#ref: "e0".to_string(),
            seq: Some(1),
        };
        if humanize {
            engine.fill_humanized(&target, "Ferry Building", false)
        } else {
            engine.fill(&target, "Ferry Building", false)
        }
        .expect("fill");
        engine.backend().input_checks
    }

    #[test]
    fn fill_waits_for_the_field_behind_a_search_bar_that_reports_edit_text() {
        let bar = sample_el(
            "",
            Some("Search here"),
            None,
            "android.widget.EditText",
            [36, 183, 975, 144],
        );
        let label = sample_el(
            "Search here",
            None,
            None,
            "android.widget.TextView",
            [186, 211, 822, 87],
        );
        for humanize in [false, true] {
            assert_eq!(
                input_checks_during_fill(
                    vec![bar.clone(), label.clone()],
                    &[false, false, true],
                    humanize
                ),
                3
            );
        }
    }

    #[test]
    fn fill_waits_when_the_target_is_not_a_text_field() {
        let stub = sample_el(
            "Search apps",
            None,
            None,
            "android.view.View",
            [40, 100, 900, 120],
        );
        assert_eq!(
            input_checks_during_fill(vec![stub], &[false, true], false),
            2
        );
    }

    #[test]
    fn fill_adds_no_checks_for_a_plain_or_focused_text_field() {
        let plain = sample_el(
            "Email",
            None,
            None,
            "android.widget.EditText",
            [10, 20, 300, 60],
        );
        let below = sample_el(
            "Next",
            None,
            None,
            "android.widget.Button",
            [10, 90, 300, 60],
        );
        assert_eq!(
            input_checks_during_fill(vec![plain.clone(), below], &[false], false),
            0
        );

        let mut focused = plain;
        focused.focused = Some(true);
        let icon = sample_el(
            "Clear",
            None,
            None,
            "android.widget.ImageView",
            [260, 30, 40, 40],
        );
        assert_eq!(
            input_checks_during_fill(vec![focused, icon], &[false], false),
            0
        );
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
    fn missing_ref_reports_the_snapshot_that_was_searched() {
        let row = sample_el(
            "Display",
            None,
            None,
            "android.widget.Button",
            [10, 20, 100, 40],
        );
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, vec![row]));
        let first = engine.state().expect("initial snapshot");
        engine.backend_mut().screen.elements.push(sample_el(
            "Screen mode",
            None,
            None,
            "android.widget.Button",
            [10, 80, 100, 40],
        ));
        let err = engine
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(first.seq),
            })
            .expect_err("e1 is missing from the initial snapshot");
        let InteractError::StaleRef(stale) = err else {
            panic!("expected stale ref");
        };
        assert_eq!(stale.current_seq, 2);
        let fresh = stale.screen.expect("replacement snapshot");
        assert_eq!(fresh.elements.len(), 2);
        assert_eq!(fresh.elements[1].r#ref.as_deref(), Some("e1"));
        assert!(stale.reason.contains("snapshot seq 1"), "{}", stale.reason);
        assert!(
            stale.reason.contains("element count: 1"),
            "{}",
            stale.reason
        );
        assert!(stale.reason.contains("current seq: 2"), "{}", stale.reason);
        assert!(engine
            .backend()
            .calls
            .iter()
            .all(|call| matches!(call, Call::ReadScreen)));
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

    fn ambiguous_contexts(elements: Vec<InteractElement>, label: &str) -> Vec<Option<String>> {
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, elements));
        let err = engine
            .tap(&Target::Selector(Selector::text(label)))
            .expect_err("ambiguous");
        assert!(engine
            .backend()
            .calls
            .iter()
            .all(|call| *call == Call::ReadScreen));
        match err {
            InteractError::AmbiguousMatch { contexts, .. } => contexts,
            other => panic!("expected ambiguous match, got {other:?}"),
        }
    }

    #[test]
    fn ambiguous_match_names_the_row_of_each_same_name_button() {
        let (view, text, button) = (
            "android.view.ViewGroup",
            "android.widget.TextView",
            "android.widget.Button",
        );
        let mut elements = vec![sample_el("", None, None, view, [0, 0, 1080, 2400])];
        for (row, name, price) in [(0, "Rice 1 kg", "Rs 199"), (1, "Rice 2 kg", "Rs 398")] {
            let top = 200 + 300 * row;
            elements.push(sample_el("", None, None, view, [0, top, 1080, 300]));
            elements.push(sample_el(name, None, None, text, [40, top + 40, 660, 70]));
            elements.push(sample_el(price, None, None, text, [40, top + 130, 660, 70]));
            elements.push(sample_el(
                "Add",
                None,
                None,
                button,
                [800, top + 90, 240, 120],
            ));
        }
        assert_eq!(
            ambiguous_contexts(elements, "Add"),
            vec![
                Some("Rice 1 kg, Rs 199".to_string()),
                Some("Rice 2 kg, Rs 398".to_string()),
            ]
        );
    }

    #[test]
    fn ambiguous_match_keeps_spilled_titles_and_skips_a_header_over_the_row() {
        // Shape of an Amazon search grid: titles are taller than their cards, and the sticky
        // header overlaps the first card.
        let (view, text, button) = (
            "android.view.View",
            "android.widget.TextView",
            "android.widget.Button",
        );
        let elements = vec![
            sample_el("", Some("All Filters"), None, button, [88, 308, 71, 68]),
            sample_el("", None, None, view, [22, 275, 1036, 1042]),
            sample_el("", None, None, view, [49, 275, 311, 349]),
            sample_el("Rice 1 kg", None, None, text, [71, 275, 259, 519]),
            sample_el("Submit", None, None, button, [71, 511, 267, 85]),
            sample_el("Rs 129", None, None, text, [71, 600, 94, 20]),
            sample_el("", None, None, view, [379, 275, 311, 349]),
            sample_el("Rice 2 kg", None, None, text, [401, 275, 256, 574]),
            sample_el("Submit", None, None, button, [401, 511, 267, 85]),
        ];
        assert_eq!(
            ambiguous_contexts(elements, "Submit"),
            vec![
                Some("Rice 1 kg, Rs 129".to_string()),
                Some("Rice 2 kg".to_string()),
            ]
        );
    }

    #[test]
    fn ambiguous_match_gives_no_context_when_only_a_shared_parent_holds_text() {
        let text = "android.widget.TextView";
        let elements = vec![
            sample_el("", None, None, "android.view.ViewGroup", [0, 0, 1080, 2400]),
            sample_el("Rice 1 kg", None, None, text, [40, 240, 660, 70]),
            sample_el(
                "Add",
                None,
                None,
                "android.widget.Button",
                [800, 290, 240, 120],
            ),
            sample_el("Rice 2 kg", None, None, text, [40, 540, 660, 70]),
            sample_el(
                "Add",
                None,
                None,
                "android.widget.Button",
                [800, 590, 240, 120],
            ),
        ];
        assert_eq!(ambiguous_contexts(elements, "Add"), vec![None, None]);
    }

    /// Telegram Settings search after `phone type "language"` (issue #87): the search box holds
    /// the query, so `--text "Language"` matches the result row and the field.
    fn search_box_holding_query() -> Vec<InteractElement> {
        let mut field = sample_el(
            "language",
            None,
            None,
            "android.widget.EditText",
            [215, 110, 600, 80],
        );
        field.focused = Some(true);
        vec![
            field,
            sample_el(
                "Languages",
                None,
                None,
                "android.widget.TextView",
                [234, 317, 219, 61],
            ),
            sample_el(
                "Language",
                None,
                None,
                "android.widget.TextView",
                [234, 529, 196, 61],
            ),
        ]
    }

    #[test]
    fn tap_selector_prefers_the_result_over_a_search_box_holding_the_query() {
        let mut engine = InteractEngine::new(MockBackend::new(
            Platform::Android,
            search_box_holding_query(),
        ));
        let resolved = engine
            .tap(&Target::Selector(Selector::text("Language")))
            .expect("tap picks the result row");
        let el = resolved.element.as_ref().expect("element");
        assert_eq!(el.class, "android.widget.TextView");
        assert_eq!(el.text.as_deref(), Some("Language"));
        assert!(engine.backend().calls.contains(&Call::Tap(resolved.point)));

        let mut engine = InteractEngine::new(MockBackend::new(
            Platform::Android,
            search_box_holding_query(),
        ));
        let humanized = engine
            .tap_humanized(&Target::Selector(Selector::text("Language")))
            .expect("humanized tap picks the result row");
        assert_eq!(
            humanized.resolved.element.expect("element").class,
            "android.widget.TextView"
        );
    }

    #[test]
    fn fill_selector_prefers_the_text_field_over_a_matching_result() {
        let mut engine = InteractEngine::new(MockBackend::new(
            Platform::Android,
            search_box_holding_query(),
        ));
        let dispatch = engine
            .fill(&Target::Selector(Selector::text("Language")), "theme", true)
            .expect("fill picks the field");
        let FillDispatch::TapAndType { resolved } = dispatch else {
            panic!("expected TapAndType, got {dispatch:?}");
        };
        assert_eq!(
            resolved.element.expect("element").class,
            "android.widget.EditText"
        );
        assert!(engine
            .backend()
            .calls
            .contains(&Call::TypeText("theme".to_string(), true)));

        let mut engine = InteractEngine::new(MockBackend::new(
            Platform::Android,
            search_box_holding_query(),
        ));
        let dispatch = engine
            .fill_humanized(&Target::Selector(Selector::text("Language")), "theme", true)
            .expect("humanized fill picks the field");
        let FillDispatch::TapAndType { resolved } = dispatch else {
            panic!("expected TapAndType, got {dispatch:?}");
        };
        assert_eq!(
            resolved.element.expect("element").class,
            "android.widget.EditText"
        );
    }

    #[test]
    fn ios_search_field_holding_the_query_does_not_tie_with_the_result() {
        let els = vec![
            sample_el("language", None, None, "SearchField", [16, 100, 360, 36]),
            sample_el("Language", None, None, "StaticText", [16, 300, 200, 44]),
        ];
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Ios, els.clone()));
        let tapped = engine
            .tap(&Target::Selector(Selector::text("Language")))
            .expect("tap picks the result");
        assert_eq!(tapped.element.expect("element").class, "StaticText");

        let mut engine = InteractEngine::new(MockBackend::new(Platform::Ios, els));
        let dispatch = engine
            .fill(&Target::Selector(Selector::text("Language")), "theme", true)
            .expect("fill picks the search field");
        let FillDispatch::TapAndType { resolved } = dispatch else {
            panic!("expected TapAndType, got {dispatch:?}");
        };
        assert_eq!(resolved.element.expect("element").class, "SearchField");
    }

    #[test]
    fn is_editable_class_matches_real_inputs_and_excludes_wrappers() {
        // Android inputs and subclasses
        for cls in [
            "android.widget.EditText",
            "androidx.appcompat.widget.AppCompatEditText",
            "com.google.android.material.textfield.TextInputEditText",
            "android.widget.AutoCompleteTextView",
            "androidx.appcompat.widget.AppCompatAutoCompleteTextView",
            "android.widget.MultiAutoCompleteTextView",
            "androidx.appcompat.widget.SearchView$SearchAutoComplete",
            "com.facebook.react.views.textinput.ReactTextInput",
            "TextInput",
        ] {
            assert!(
                is_editable_class(Platform::Android, cls),
                "expected {cls} to be editable on Android"
            );
        }

        // Android wrappers and static labels
        for cls in [
            "com.google.android.material.textfield.TextInputLayout",
            "com.google.android.material.textfield.TextInputLayout$AccessibilityDelegate",
            "com.example.TextInputContainer",
            "com.example.EditTextWrapper",
            "androidx.appcompat.widget.SearchView",
            "android.widget.TextView",
            "TextView",
            "",
        ] {
            assert!(
                !is_editable_class(Platform::Android, cls),
                "expected {cls} not to be editable on Android"
            );
        }

        // iOS text inputs (including multi-line TextView)
        for cls in [
            "XCUIElementTypeTextField",
            "XCUIElementTypeSecureTextField",
            "XCUIElementTypeSearchField",
            "XCUIElementTypeTextView",
            "UITextView",
            "TextView",
        ] {
            assert!(
                is_editable_class(Platform::Ios, cls),
                "expected {cls} to be editable on iOS"
            );
        }
        assert!(!is_editable_class(Platform::Ios, "StaticText"));
    }

    #[test]
    fn fill_disambiguates_text_input_layout_search_autocomplete_and_ios_text_view() {
        // Material TextInputLayout wrapper sharing a label with its inner TextInputEditText.
        let form = vec![
            sample_el(
                "Email",
                None,
                None,
                "com.google.android.material.textfield.TextInputLayout",
                [32, 200, 1016, 160],
            ),
            sample_el(
                "Email",
                None,
                None,
                "com.google.android.material.textfield.TextInputEditText",
                [32, 220, 1016, 120],
            ),
        ];
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, form));
        let dispatch = engine
            .fill(
                &Target::Selector(Selector::text("Email")),
                "a@example.com",
                true,
            )
            .expect("fill picks TextInputEditText over TextInputLayout");
        let FillDispatch::TapAndType { resolved } = dispatch else {
            panic!("expected TapAndType, got {dispatch:?}");
        };
        assert_eq!(
            resolved.element.expect("element").class,
            "com.google.android.material.textfield.TextInputEditText"
        );

        // AppCompat SearchView$SearchAutoComplete holding the query alongside a TextView result.
        let search = vec![
            sample_el(
                "query",
                None,
                None,
                "androidx.appcompat.widget.SearchView$SearchAutoComplete",
                [120, 100, 800, 96],
            ),
            sample_el(
                "Query",
                None,
                None,
                "android.widget.TextView",
                [48, 320, 400, 80],
            ),
        ];
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, search.clone()));
        let tapped = engine
            .tap(&Target::Selector(Selector::text("Query")))
            .expect("tap picks TextView result");
        assert_eq!(
            tapped.element.expect("element").class,
            "android.widget.TextView"
        );
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, search));
        let dispatch = engine
            .fill(&Target::Selector(Selector::text("Query")), "next", true)
            .expect("fill picks SearchAutoComplete");
        let FillDispatch::TapAndType { resolved } = dispatch else {
            panic!("expected TapAndType, got {dispatch:?}");
        };
        assert_eq!(
            resolved.element.expect("element").class,
            "androidx.appcompat.widget.SearchView$SearchAutoComplete"
        );

        // iOS multi-line XCUIElementTypeTextView alongside a StaticText label.
        let ios_notes = vec![
            sample_el("Notes", None, None, "StaticText", [16, 120, 120, 28]),
            sample_el(
                "Notes",
                None,
                None,
                "XCUIElementTypeTextView",
                [16, 156, 360, 120],
            ),
        ];
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Ios, ios_notes.clone()));
        let tapped = engine
            .tap(&Target::Selector(Selector::text("Notes")))
            .expect("tap picks StaticText label");
        assert_eq!(tapped.element.expect("element").class, "StaticText");
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Ios, ios_notes));
        let dispatch = engine
            .fill(&Target::Selector(Selector::text("Notes")), "hello", true)
            .expect("fill picks XCUIElementTypeTextView");
        let FillDispatch::TapAndType { resolved } = dispatch else {
            panic!("expected TapAndType, got {dispatch:?}");
        };
        assert_eq!(
            resolved.element.expect("element").class,
            "XCUIElementTypeTextView"
        );
    }

    #[test]
    fn filling_a_field_that_holds_text_types_after_it() {
        let frame = [79, 516, 262, 40];
        let field = |class: &str, text: &str, value: Option<&str>| {
            let mut el = sample_el(text, None, Some("body"), class, frame);
            el.value = value.map(ToString::to_string);
            el
        };
        let ios = field("TextField", "Message", Some("Dinner at 7"));
        let empty_ios = field("TextField", "Message", None);
        let android = field("android.widget.EditText", "Dinner at 7", None);
        let fill = |platform, el: &InteractElement, clear, one_step| {
            let mut backend = MockBackend::new(platform, vec![el.clone()]);
            backend.appends_in_one_step = one_step;
            let mut engine = InteractEngine::new(backend);
            engine
                .fill(&Target::Selector(Selector::res("body")), " ok?", clear)
                .expect("fill");
            let mut calls = std::mem::take(&mut engine.backend.calls);
            calls.retain(|call| *call != Call::ReadScreen);
            calls
        };
        let tap = || Call::Tap(Point { x: 210, y: 536 });
        let typed = |clear| Call::TypeText(" ok?".to_string(), clear);

        assert_eq!(
            fill(Platform::Ios, &ios, false, true),
            [Call::AppendToField(frame, " ok?".to_string())]
        );
        assert_eq!(
            fill(Platform::Android, &android, false, false),
            [tap(), Call::MoveCaretToEnd(frame), typed(false)]
        );
        assert_eq!(fill(Platform::Ios, &ios, true, true), [tap(), typed(true)]);
        assert_eq!(
            fill(Platform::Ios, &empty_ios, false, true),
            [tap(), typed(false)]
        );
        let mut android_hint_only = field("android.widget.EditText", "Search", None);
        android_hint_only.hint = Some("Search".to_string());
        assert_eq!(
            fill(Platform::Android, &android_hint_only, false, false),
            [tap(), typed(false)]
        );
        let mut android_filled_with_hint = field("android.widget.EditText", "Dinner at 7", None);
        android_filled_with_hint.hint = Some("Message".to_string());
        assert_eq!(
            fill(Platform::Android, &android_filled_with_hint, false, false),
            [tap(), Call::MoveCaretToEnd(frame), typed(false)]
        );

        let fill_humanized = |platform, el: &InteractElement, clear, one_step| {
            let mut backend = MockBackend::new(platform, vec![el.clone()]);
            backend.appends_in_one_step = one_step;
            let mut engine = InteractEngine::new(backend);
            engine
                .fill_humanized(&Target::Selector(Selector::res("body")), " ok?", clear)
                .expect("fill_humanized");
            let mut calls = std::mem::take(&mut engine.backend.calls);
            calls.retain(|call| *call != Call::ReadScreen);
            calls
        };
        let tap_h = || Call::TapHumanized(Point { x: 210, y: 536 });
        let typed_h = |clear| Call::TypeTextHumanized(" ok?".to_string(), clear);

        assert_eq!(
            fill_humanized(Platform::Ios, &ios, false, true),
            [tap_h(), Call::MoveCaretToEnd(frame), typed_h(false)]
        );
        assert_eq!(
            fill_humanized(Platform::Android, &android, false, false),
            [tap_h(), Call::MoveCaretToEnd(frame), typed_h(false)]
        );
        assert_eq!(
            fill_humanized(Platform::Ios, &ios, true, true),
            [tap_h(), typed_h(true)]
        );
        assert_eq!(
            fill_humanized(Platform::Ios, &empty_ios, false, true),
            [tap_h(), typed_h(false)]
        );
    }

    #[test]
    fn selector_ties_the_intent_cannot_break_stay_ambiguous() {
        // Two rows and a field: a tap still has two candidates.
        let mut els = search_box_holding_query();
        els.push(sample_el(
            "Language",
            None,
            None,
            "android.widget.TextView",
            [234, 700, 196, 61],
        ));
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, els));
        let err = engine
            .tap(&Target::Selector(Selector::text("Language")))
            .expect_err("two rows stay ambiguous");
        assert!(matches!(
            err,
            InteractError::AmbiguousMatch { count: 3, .. }
        ));
        assert!(!engine
            .backend()
            .calls
            .iter()
            .any(|c| matches!(c, Call::Tap(_))));

        // Two fields: typing still has two candidates.
        let two_fields = vec![
            sample_el(
                "From",
                None,
                None,
                "android.widget.EditText",
                [0, 100, 500, 80],
            ),
            sample_el(
                "From",
                None,
                None,
                "android.widget.EditText",
                [0, 300, 500, 80],
            ),
            sample_el(
                "From",
                None,
                None,
                "android.widget.TextView",
                [0, 500, 500, 80],
            ),
        ];
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, two_fields));
        let err = engine
            .fill(&Target::Selector(Selector::text("From")), "x", false)
            .expect_err("two fields stay ambiguous");
        assert!(matches!(
            err,
            InteractError::AmbiguousMatch { count: 3, .. }
        ));
        assert!(!engine
            .backend()
            .calls
            .iter()
            .any(|c| matches!(c, Call::TypeText(..))));

        let mut engine = InteractEngine::new(MockBackend::new(
            Platform::Android,
            search_box_holding_query(),
        ));
        let err = engine
            .resolve_target(&Target::Selector(Selector::text("Language")))
            .expect_err("no intent stays ambiguous");
        assert!(matches!(
            err,
            InteractError::AmbiguousMatch { count: 2, .. }
        ));
    }

    #[test]
    fn selector_index_still_counts_every_match_in_screen_order() {
        let mut engine = InteractEngine::new(MockBackend::new(
            Platform::Android,
            search_box_holding_query(),
        ));
        let first = engine
            .tap(&Target::Selector(Selector::text("Language").with_index(0)))
            .expect("index 0");
        assert_eq!(
            first.element.expect("element").class,
            "android.widget.EditText"
        );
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

    /// Saves a snapshot of `other` above a `Mute` button, then taps `target` after `other`
    /// has turned into `later`.
    fn tap_after_change(
        platform: Platform,
        other: &InteractElement,
        later: &InteractElement,
        target: &str,
    ) -> Result<ResolvedTarget, InteractError> {
        let mute = sample_el(
            "Mute",
            None,
            None,
            "android.widget.Button",
            [100, 900, 200, 100],
        );
        let mut turn1 = InteractEngine::new(MockBackend::new(
            platform,
            vec![other.clone(), mute.clone()],
        ));
        let saved = turn1.state().expect("turn1 state");
        let mut turn2 = InteractEngine::new(MockBackend::new(platform, vec![later.clone(), mute]));
        turn2.restore_persisted(saved.seq, Some(saved));
        let result = turn2.tap(&Target::Ref {
            r#ref: target.to_string(),
            seq: Some(1),
        });
        let tapped = turn2
            .backend()
            .calls
            .iter()
            .any(|call| matches!(call, Call::Tap(_)));
        assert_eq!(tapped, result.is_ok(), "a stale ref must never be tapped");
        result
    }

    fn clock_el(text: &str) -> InteractElement {
        sample_el(
            text,
            None,
            None,
            "android.widget.TextView",
            [100, 100, 200, 60],
        )
    }

    #[test]
    fn keeps_refs_usable_while_a_clock_runs_elsewhere_on_the_screen() {
        for (before, after) in [
            ("0:12", "0:13"),
            ("00:59", "01:00"),
            ("59:59", "1:00:00"),
            ("0:07.4", "0:11.9"),
            ("0:12 / 3:45", "0:15 / 3:45"),
            ("Resend code in 00:29", "Resend code in 00:24"),
            ("Resend code in 29s", "Resend code in 9s"),
            ("4 minutes 59 seconds", "4 minutes 51 seconds"),
            ("1h 2m 3s", "1h 1m 58s"),
            ("\u{661}:\u{662}\u{663}", "\u{661}:\u{662}\u{664}"),
        ] {
            let (was, now) = (clock_el(before), clock_el(after));
            for platform in [Platform::Android, Platform::Ios] {
                let tapped = tap_after_change(platform, &was, &now, "e1")
                    .unwrap_or_else(|err| panic!("{before} -> {after}: {err}"));
                assert_eq!(tapped.point, Point { x: 200, y: 950 });
            }

            let as_desc = |el: &InteractElement| InteractElement {
                text: None,
                desc: el.text.clone(),
                ..el.clone()
            };
            tap_after_change(Platform::Android, &as_desc(&was), &as_desc(&now), "e1")
                .unwrap_or_else(|err| panic!("desc {before} -> {after}: {err}"));

            let err = tap_after_change(Platform::Android, &was, &now, "e0")
                .expect_err("the target itself must be unchanged");
            assert!(matches!(err, InteractError::StaleRef(_)));
        }
    }

    #[test]
    fn rejects_refs_when_more_than_a_clock_changed() {
        for (before, after) in [
            ("Total \u{20b9}499", "Total \u{20b9}899"),
            ("Total 4.99", "Total 8.99"),
            ("1", "2"),
            ("3 items", "4 items"),
            ("7:00 PM", "9:00 PM"),
            ("7:00 p.m.", "9:00 p.m."),
            ("Arrives in 15 minutes", "Arrives in 45 minutes"),
            ("2 seats left, 0:29", "1 seats left, 0:24"),
            ("Ana 0:12", "Ben 0:13"),
            ("16:9", "4:3"),
            ("0:12", ""),
        ] {
            let err =
                tap_after_change(Platform::Android, &clock_el(before), &clock_el(after), "e1")
                    .expect_err(&format!("{before} -> {after} must be stale"));
            assert!(matches!(err, InteractError::StaleRef(_)));
        }

        // A control labeled with a time is a choice, not a clock.
        let slot = |text: &str, class: &str, clickable: bool| InteractElement {
            class: class.to_string(),
            clickable,
            ..clock_el(text)
        };
        for (platform, class, clickable) in [
            (Platform::Android, "android.widget.TextView", true),
            (Platform::Android, "android.widget.EditText", false),
            (Platform::Ios, "XCUIElementTypeButton", false),
            (Platform::Ios, "XCUIElementTypeCell", false),
        ] {
            let err = tap_after_change(
                platform,
                &slot("19:00", class, clickable),
                &slot("20:00", class, clickable),
                "e1",
            )
            .expect_err("a changed time slot must be stale");
            assert!(matches!(err, InteractError::StaleRef(_)));
        }

        let mut moved = clock_el("0:13");
        moved.frame[1] += 40;
        let err = tap_after_change(Platform::Android, &clock_el("0:12"), &moved, "e1")
            .expect_err("a clock that moved means the layout changed");
        assert!(matches!(err, InteractError::StaleRef(_)));
    }

    #[test]
    fn keeps_refs_usable_while_a_progress_bar_moves_elsewhere_on_the_screen() {
        let bar = |current: f64, max: f64| InteractElement {
            class: "android.widget.SeekBar".to_string(),
            range: Some(NodeRange {
                current,
                min: 0.0,
                max,
            }),
            ..clock_el("")
        };
        tap_after_change(
            Platform::Android,
            &bar(12.0, 225.0),
            &bar(15.0, 225.0),
            "e1",
        )
        .expect("playback position must not invalidate another control");

        let err = tap_after_change(Platform::Android, &bar(12.0, 225.0), &bar(0.0, 90.0), "e1")
            .expect_err("a different track is a different screen");
        assert!(matches!(err, InteractError::StaleRef(_)));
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

    #[test]
    fn tap_routes_snapshot_refs_through_tap_snapshot_ref_hook_and_keeps_coords_on_tap() {
        struct RefHookBackend {
            screen: RawScreen,
            ref_taps: Vec<(String, u64, Point)>,
            coord_taps: Vec<Point>,
        }

        impl InteractBackend for RefHookBackend {
            fn platform(&self) -> Platform {
                Platform::Android
            }
            fn read_screen(&mut self) -> Result<RawScreen, String> {
                Ok(self.screen.clone())
            }
            fn tap(&mut self, point: Point) -> Result<(), String> {
                self.coord_taps.push(point);
                Ok(())
            }
            fn tap_snapshot_ref(
                &mut self,
                ref_id: &str,
                seq: u64,
                point: Point,
            ) -> Result<(), InteractError> {
                self.ref_taps.push((ref_id.to_string(), seq, point));
                Ok(())
            }
            fn type_text(&mut self, _text: &str, _clear: bool) -> Result<(), String> {
                Ok(())
            }
            fn set_value(&mut self, _frame: Frame, _value: &str) -> Result<(), String> {
                Ok(())
            }
            fn swipe(
                &mut self,
                _start: Point,
                _end: Point,
                _duration_ms: u32,
            ) -> Result<(), String> {
                Ok(())
            }
            fn key(&mut self, _key: Option<&str>, _key_code: Option<u32>) -> Result<(), String> {
                Ok(())
            }
            fn back(&mut self) -> Result<(), String> {
                Ok(())
            }
            fn home(&mut self) -> Result<(), String> {
                Ok(())
            }
            fn recent(&mut self) -> Result<(), String> {
                Ok(())
            }
            fn open_app(&mut self, _app: &str, _activity: Option<&str>) -> Result<(), String> {
                Ok(())
            }
        }

        let backend = RefHookBackend {
            screen: RawScreen {
                size: Some(ScreenSize::new(1080, 2400)),
                app: Some("com.example.app".to_string()),
                elements: vec![InteractElement {
                    r#ref: None,
                    frame: [100, 200, 400, 100],
                    text: Some("Continue".to_string()),
                    desc: None,
                    id: None,
                    class: "android.widget.Button".to_string(),
                    value: None,
                    range: None,
                    checked: None,
                    selected: None,
                    disabled: None,
                    focused: None,
                    password: None,
                    scrollable: None,
                    hint: None,
                    clickable: true,
                }],
                formatted: None,
            },
            ref_taps: Vec::new(),
            coord_taps: Vec::new(),
        };

        let mut engine = InteractEngine::new(backend);
        let snap = engine.state().expect("state");
        engine
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(snap.seq),
            })
            .expect("ref tap");
        engine
            .tap(&Target::Coords(Point { x: 12, y: 34 }))
            .expect("coord tap");

        assert_eq!(
            engine.backend().ref_taps,
            vec![("e0".to_string(), 1, Point { x: 300, y: 250 })]
        );
        assert_eq!(engine.backend().coord_taps, vec![Point { x: 12, y: 34 }]);
    }

    #[test]
    fn gmail_drawer_covers_compose_between_rows() {
        let screen = Some((1080.0, 2400.0));
        let compose = sample_el(
            "Compose",
            None,
            Some("com.google.android.gm:id/compose_button"),
            "android.widget.Button",
            [629, 1263, 383, 158],
        );
        let drawer = sample_el(
            "",
            None,
            Some("com.google.android.gm:id/drawer_content"),
            "android.widget.FrameLayout",
            [0, 0, 855, 2400],
        );
        let mut elements = vec![compose, drawer];
        assert_eq!(compute_occluders(&elements, screen)[0], Some(1));
        assert_eq!(occluded_by_later_element(&elements, screen, 0), Some(1));
        let mut row = sample_el(
            "",
            Some("Important"),
            None,
            "android.widget.LinearLayout",
            [0, 1244, 855, 136],
        );
        row.clickable = true;
        elements.push(row);
        assert_eq!(compute_occluders(&elements, screen)[0], Some(2));
        elements.pop();
        elements[1].frame = [0, 0, 855, 2187];
        assert_eq!(compute_occluders(&elements, screen)[0], Some(1));
        elements[1].frame = [0, 0, 700, 2400];
        assert_eq!(compute_occluders(&elements, screen)[0], None);
        elements[1].frame = [225, 0, 855, 2400];
        elements[1].id = Some("com.google.android.gm:id/hub_drawer_content".into());
        assert_eq!(compute_occluders(&elements, screen)[0], Some(1));
        elements[1].frame = [225, 100, 855, 2000];
        assert_eq!(compute_occluders(&elements, screen)[0], None);
        elements[1].frame = [0, 0, 855, 2400];
        elements[1].id = Some("com.example:id/content".into());
        assert_eq!(compute_occluders(&elements, screen)[0], None);
    }

    #[test]
    fn occluded_by_later_element_detects_sticky_footer_button_over_lower_row() {
        let mut chapters = sample_el(
            "",
            Some("Chapters"),
            None,
            "android.view.View",
            [0, 2227, 1080, 125],
        );
        chapters.clickable = true;

        let footer = sample_el(
            "",
            None,
            Some("com.google.android.youtube:id/footer"),
            "android.view.View",
            [0, 2114, 1080, 238],
        );

        let mut summarize = sample_el(
            "",
            Some("Summarize the video"),
            None,
            "android.view.View",
            [56, 2149, 968, 144],
        );
        summarize.clickable = true;

        let elements = vec![chapters.clone(), footer.clone(), summarize.clone()];
        let screen = Some((1080.0, 2400.0));
        let occluders = compute_occluders(&elements, screen);
        assert_eq!(occluders, vec![Some(2), None, None]);
        for (idx, expected) in occluders.iter().enumerate() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), *expected);
        }

        let mut summarize_plain = summarize;
        summarize_plain.clickable = false;
        let restored = vec![chapters, footer, summarize_plain];
        assert_eq!(
            compute_occluders(&restored, screen),
            vec![Some(2), None, None]
        );
        assert_eq!(occluded_by_later_element(&restored, screen, 0), Some(2));
    }

    #[test]
    fn occluded_by_later_element_skips_children_inside_parent_card() {
        let mut card = sample_el(
            "",
            Some("Video card"),
            None,
            "android.view.ViewGroup",
            [0, 200, 1080, 400],
        );
        card.clickable = true;

        let title = sample_el(
            "Episode title",
            None,
            None,
            "android.widget.TextView",
            [40, 350, 1000, 100],
        );

        let mut play_btn = sample_el(
            "Play",
            None,
            None,
            "android.widget.Button",
            [340, 360, 400, 80],
        );
        play_btn.clickable = true;

        let elements = vec![card, title, play_btn];
        let screen = Some((1080.0, 2400.0));
        assert_eq!(compute_occluders(&elements, screen), vec![None, None, None]);
        for idx in 0..elements.len() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), None);
        }
    }

    #[test]
    fn occluded_by_later_element_skips_identical_bounds_co_located_layers() {
        let mut button = sample_el("", None, None, "android.widget.Button", [10, 10, 100, 40]);
        button.clickable = true;

        let label = sample_el(
            "Filter",
            None,
            None,
            "android.widget.TextView",
            [10, 10, 100, 40],
        );

        let mut tol_layer = sample_el(
            "Filter",
            None,
            None,
            "android.widget.ImageView",
            [9, 9, 102, 42],
        );
        tol_layer.clickable = true;

        let elements = vec![button, label, tol_layer];
        let screen = Some((1080.0, 2400.0));
        assert_eq!(compute_occluders(&elements, screen), vec![None, None, None]);
        for idx in 0..elements.len() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), None);
        }
    }

    #[test]
    fn occluded_by_later_element_skips_fullscreen_backdrop_empty_wrappers_and_system_bars() {
        let mut row = sample_el(
            "Settings item",
            None,
            None,
            "android.widget.Button",
            [40, 500, 1000, 120],
        );
        row.clickable = true;

        let empty_wrapper = sample_el(
            "",
            None,
            None,
            "android.widget.FrameLayout",
            [0, 450, 1080, 300],
        );

        let mut scrim = sample_el(
            "",
            None,
            Some("com.example.app:id/scrim"),
            "android.view.View",
            [0, 0, 1080, 2274],
        );
        scrim.clickable = true;

        let mut bottom_tab = sample_el(
            "Home",
            None,
            None,
            "android.widget.Button",
            [0, 2240, 1080, 140],
        );
        bottom_tab.clickable = true;

        let nav_bar = sample_el(
            "",
            None,
            Some("android:id/navigationBarBackground"),
            "android.view.View",
            [0, 2274, 1080, 126],
        );

        let elements = vec![row, empty_wrapper, scrim, bottom_tab, nav_bar];
        let screen = Some((1080.0, 2400.0));
        assert_eq!(
            compute_occluders(&elements, screen),
            vec![None, None, None, None, None]
        );
        for idx in 0..elements.len() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), None);
        }
    }

    #[test]
    fn occluded_by_later_element_skips_non_interactive_layout_containers_even_when_labeled() {
        let mut chats_tab = sample_el(
            "Chats",
            Some("Chats"),
            None,
            "android.widget.Button",
            [0, 2220, 270, 140],
        );
        chats_tab.clickable = true;

        let mut contacts_tab = sample_el(
            "Contacts",
            Some("Contacts"),
            None,
            "android.widget.Button",
            [270, 2220, 270, 140],
        );
        contacts_tab.clickable = true;

        let web_tabs_overlay = sample_el(
            "",
            Some("Web tabs"),
            Some("org.telegram.messenger:id/web_tabs"),
            "android.widget.FrameLayout",
            [0, 2200, 1080, 160],
        );

        let view_group = sample_el(
            "Overlay group",
            None,
            None,
            "android.view.ViewGroup",
            [0, 2180, 1080, 180],
        );
        let scroll_view = sample_el(
            "",
            Some("Scroll container"),
            None,
            "androidx.core.widget.NestedScrollView",
            [0, 2180, 1080, 180],
        );
        let recycler_view = sample_el(
            "",
            None,
            Some("com.example:id/list"),
            "androidx.recyclerview.widget.RecyclerView",
            [0, 2180, 1080, 180],
        );
        let view_pager = sample_el(
            "",
            Some("Pages"),
            None,
            "androidx.viewpager.widget.ViewPager",
            [0, 2180, 1080, 180],
        );
        let view_pager2 = sample_el(
            "",
            Some("Pages 2"),
            None,
            "androidx.viewpager2.widget.ViewPager2",
            [0, 2180, 1080, 180],
        );

        let elements = vec![
            chats_tab,
            contacts_tab,
            web_tabs_overlay,
            view_group,
            scroll_view,
            recycler_view,
            view_pager,
            view_pager2,
        ];
        let screen = Some((1080.0, 2400.0));
        assert_eq!(compute_occluders(&elements, screen), vec![None; 8]);
        for idx in 0..elements.len() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), None);
        }
    }

    #[test]
    fn occluded_by_later_element_keeps_clickable_frame_layout_overlay_as_occluder() {
        let mut chats_tab = sample_el(
            "Chats",
            Some("Chats"),
            None,
            "android.widget.Button",
            [0, 2220, 270, 140],
        );
        chats_tab.clickable = true;

        let mut clickable_overlay = sample_el(
            "",
            Some("Mini app sheet"),
            None,
            "android.widget.FrameLayout",
            [0, 2200, 1080, 160],
        );
        clickable_overlay.clickable = true;

        let elements = vec![chats_tab, clickable_overlay];
        let screen = Some((1080.0, 2400.0));
        assert_eq!(compute_occluders(&elements, screen), vec![Some(1), None]);
        assert_eq!(occluded_by_later_element(&elements, screen, 0), Some(1));
        assert_eq!(occluded_by_later_element(&elements, screen, 1), None);
    }

    /// Trimmed from a real VLC for Android 3.7.2 player on Android 15, where `uiautomator dump`
    /// has no `drawing-order`. VLC draws the `hud_*background` gradients under the controls, but
    /// they come later in the tree.
    const VLC_PLAYER_XML: &str = r#"<hierarchy rotation="1">
  <node resource-id="org.videolan.vlc:id/player_root" class="android.widget.FrameLayout" package="org.videolan.vlc" content-desc="Video player. Tap to show controls. Tap the back button to hide them" clickable="false" enabled="true" bounds="[0,0][2400,1080]">
    <node resource-id="org.videolan.vlc:id/player_ui_container" class="android.widget.FrameLayout" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[0,0][2400,1080]">
      <node resource-id="org.videolan.vlc:id/progress_overlay" class="android.view.ViewGroup" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[108,61][2400,1019]">
        <node text="1:50" resource-id="org.videolan.vlc:id/player_overlay_time" class="android.widget.TextView" package="org.videolan.vlc" clickable="true" enabled="true" bounds="[169,790][1254,826]" />
        <node text="5:00" resource-id="org.videolan.vlc:id/player_overlay_length" class="android.widget.TextView" package="org.videolan.vlc" clickable="true" enabled="true" bounds="[1254,790][2339,826]" />
        <node resource-id="org.videolan.vlc:id/player_overlay_seekbar" class="android.widget.SeekBar" package="org.videolan.vlc" content-desc="1 minutes 22 seconds out of 5 minutes " clickable="true" enabled="true" bounds="[159,826][2349,897]" />
        <node resource-id="org.videolan.vlc:id/player_overlay_tracks" class="android.widget.ImageView" package="org.videolan.vlc" content-desc="Tracks" clickable="true" enabled="true" bounds="[169,917][251,999]" />
        <node resource-id="org.videolan.vlc:id/orientation_toggle" class="android.widget.ImageView" package="org.videolan.vlc" content-desc="Tap to lock/unlock orientation" clickable="true" enabled="true" bounds="[312,917][394,999]" />
        <node resource-id="org.videolan.vlc:id/player_overlay_play" class="android.widget.ImageView" package="org.videolan.vlc" content-desc="Play" clickable="true" enabled="true" bounds="[1193,897][1315,1019]" />
        <node resource-id="org.videolan.vlc:id/player_resize" class="android.widget.ImageView" package="org.videolan.vlc" content-desc="Aspect ratio" clickable="true" enabled="true" bounds="[2114,917][2196,999]" />
        <node resource-id="org.videolan.vlc:id/player_overlay_adv_function" class="android.widget.ImageView" package="org.videolan.vlc" content-desc="advanced options" clickable="true" enabled="true" bounds="[2257,917][2339,999]" />
      </node>
      <node resource-id="org.videolan.vlc:id/hud_right_overlay" class="android.view.ViewGroup" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[108,61][2400,196]">
        <node text="lusor demo video" resource-id="org.videolan.vlc:id/player_overlay_title" class="android.widget.TextView" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[455,81][2053,156]" />
      </node>
    </node>
    <node resource-id="org.videolan.vlc:id/video_layout" class="android.widget.FrameLayout" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[0,0][2400,1080]">
      <node resource-id="org.videolan.vlc:id/player_surface_frame" class="android.widget.FrameLayout" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[0,0][2400,1080]">
        <node resource-id="org.videolan.vlc:id/surface_video" class="android.view.View" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[240,0][2160,1080]" />
        <node resource-id="org.videolan.vlc:id/surface_subtitles" class="android.view.View" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[240,0][2160,1080]" />
      </node>
    </node>
    <node resource-id="org.videolan.vlc:id/hud_right_background" class="android.view.View" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[0,0][2400,383]" />
    <node resource-id="org.videolan.vlc:id/hud_background" class="android.view.View" package="org.videolan.vlc" clickable="false" enabled="true" bounds="[0,748][2400,1080]" />
  </node>
</hierarchy>"#;

    #[test]
    fn occluded_by_later_element_skips_vlc_id_only_background_views() {
        let raw = parse_uiautomator_snapshot(VLC_PLAYER_XML, Some(ScreenSize::new(1080, 2400)));
        assert_eq!(raw.size, Some(ScreenSize::new(2400, 1080)));
        for desc in ["Tracks", "Play", "Aspect ratio", "advanced options"] {
            assert!(
                raw.elements
                    .iter()
                    .any(|el| el.desc.as_deref() == Some(desc)),
                "fixture is missing {desc}"
            );
        }
        assert!(raw.elements.iter().any(|el| {
            el.id.as_deref() == Some("org.videolan.vlc:id/hud_background")
                && el.class == "android.view.View"
        }));

        let screen = Some((2400.0, 1080.0));
        let occluders = compute_occluders(&raw.elements, screen);
        for (idx, el) in raw.elements.iter().enumerate() {
            assert_eq!(occluders[idx], None, "{:?} {:?}", el.id, el.desc);
            assert_eq!(occluded_by_later_element(&raw.elements, screen, idx), None);
        }
    }

    #[test]
    fn occluded_by_later_element_skips_unlabeled_nonclickable_compose_button_siblings() {
        let screen = Some((1080.0, 2400.0));
        // Google Play Store 55.1.15-31: Compose emits the visible label before an unlabeled,
        // non-clickable android.widget.Button touch-target sibling.
        let open_desc = sample_el(
            "",
            Some("Open"),
            None,
            "android.view.View",
            [867, 1018, 100, 57],
        );
        let open_text = sample_el(
            "Open",
            None,
            None,
            "android.widget.TextView",
            [867, 1018, 100, 57],
        );
        let open_button_wrapper = sample_el(
            "",
            None,
            None,
            "android.widget.Button",
            [822, 1007, 190, 79],
        );
        let home_open = vec![open_desc, open_text.clone(), open_button_wrapper.clone()];
        assert_eq!(
            compute_occluders(&home_open, screen),
            vec![None, None, None]
        );

        let notif_view = sample_el(
            "",
            Some("Show notifications and offers."),
            None,
            "android.view.View",
            [799, 124, 68, 68],
        );
        let notif_button_wrapper =
            sample_el("", None, None, "android.widget.Button", [765, 90, 135, 135]);
        assert_eq!(
            compute_occluders(&[notif_view, notif_button_wrapper], screen),
            vec![None, None]
        );

        // Negative control: a clickable unlabeled Button still counts as an occluder.
        let mut clickable_button = open_button_wrapper;
        clickable_button.clickable = true;
        assert_eq!(
            compute_occluders(&[open_text, clickable_button], screen),
            vec![Some(1), None]
        );

        // Unlabeled non-clickable unchecked CheckBox wrapper does not occlude sibling views.
        let cb_sibling = sample_el("", None, None, "android.view.View", [40, 800, 60, 60]);
        let cb_wrapper = sample_el(
            "",
            None,
            None,
            "android.widget.CheckBox",
            [20, 780, 100, 100],
        );
        assert_eq!(
            compute_occluders(&[cb_sibling.clone(), cb_wrapper.clone()], screen),
            vec![None, None]
        );
        // Negative control: checked CheckBox still counts as an occluder.
        let mut checked_cb = cb_wrapper;
        checked_cb.checked = Some(true);
        assert_eq!(
            compute_occluders(&[cb_sibling, checked_cb], screen),
            vec![Some(1), None]
        );
    }

    #[test]
    fn occluded_by_later_element_keeps_labeled_clickable_and_non_plain_id_only_occluders() {
        let mut button = sample_el(
            "Play",
            None,
            None,
            "android.widget.Button",
            [400, 2100, 200, 100],
        );
        button.clickable = true;
        let screen = Some((1080.0, 2400.0));
        let id = Some("com.example:id/cover");
        let frame = [0, 2000, 1080, 300];

        let id_only = sample_el("", None, id, "android.view.View", frame);
        let blank_label = sample_el("", Some("  "), id, "android.view.View", frame);
        for cover in [id_only.clone(), blank_label] {
            let elements = vec![button.clone(), cover];
            assert_eq!(compute_occluders(&elements, screen), vec![None, None]);
            assert_eq!(occluded_by_later_element(&elements, screen, 0), None);
        }

        let mut clickable = id_only;
        clickable.clickable = true;
        let described = sample_el("", Some("Banner"), id, "android.view.View", frame);
        let image = sample_el("", None, id, "android.widget.ImageView", frame);
        let custom = sample_el("", None, id, "com.example.CoverView", frame);
        for cover in [clickable, described, image, custom] {
            let elements = vec![button.clone(), cover];
            assert_eq!(compute_occluders(&elements, screen), vec![Some(1), None]);
            assert_eq!(occluded_by_later_element(&elements, screen, 0), Some(1));
        }
    }

    #[test]
    fn occluded_by_later_element_skips_non_interactive_android_textview_row_values() {
        let screen = Some((1080.0, 2400.0));

        let mut storage_row = sample_el(
            "",
            None,
            None,
            "android.widget.FrameLayout",
            [0, 320, 1080, 144],
        );
        storage_row.clickable = true;
        let storage_title = sample_el(
            "Storage Usage",
            None,
            None,
            "android.widget.TextView",
            [60, 340, 900, 104],
        );
        let storage_value = sample_el(
            "10.4 MB",
            None,
            None,
            "android.widget.TextView",
            [40, 336, 980, 112],
        );

        let mut data_row = sample_el(
            "",
            None,
            None,
            "android.widget.FrameLayout",
            [0, 464, 1080, 144],
        );
        data_row.clickable = true;
        let data_title = sample_el(
            "Data Usage",
            None,
            None,
            "android.widget.TextView",
            [60, 484, 900, 104],
        );
        let data_value = sample_el(
            "14.6 MB",
            None,
            None,
            "android.widget.TextView",
            [40, 480, 980, 112],
        );

        let elements = vec![
            storage_row,
            storage_title.clone(),
            storage_value,
            data_row,
            data_title,
            data_value,
        ];
        assert_eq!(compute_occluders(&elements, screen), vec![None; 6]);
        for idx in 0..elements.len() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), None);
        }

        for cls in [
            "android.widget.TextView",
            "androidx.appcompat.widget.AppCompatTextView",
            "android.support.v7.widget.AppCompatTextView",
            "com.google.android.material.textview.MaterialTextView",
        ] {
            let label = sample_el(
                "10.4 MB",
                Some("Size"),
                Some("com.example:id/val"),
                cls,
                [40, 336, 980, 112],
            );
            let pair = vec![storage_title.clone(), label];
            assert_eq!(
                compute_occluders(&pair, screen),
                vec![None, None],
                "non-interactive {cls} must not occlude"
            );
            assert_eq!(occluded_by_later_element(&pair, screen, 0), None);
        }
    }

    #[test]
    fn occluded_by_later_element_skips_non_interactive_search_bar_textviews_but_keeps_clickable() {
        let screen = Some((1080.0, 2400.0));

        let counter = sample_el(
            "1 of 42",
            None,
            None,
            "android.widget.TextView",
            [48, 2120, 420, 120],
        );
        let results = sample_el(
            "42 results",
            None,
            None,
            "android.widget.TextView",
            [48, 2110, 420, 120],
        );
        let show_as_list = sample_el(
            "Show as List",
            None,
            None,
            "android.widget.TextView",
            [0, 2090, 720, 160],
        );
        let show_as_chat = sample_el(
            "Show as Chat",
            None,
            None,
            "android.widget.TextView",
            [0, 2088, 740, 164],
        );

        let search_bar = vec![counter.clone(), results, show_as_list, show_as_chat];
        assert_eq!(compute_occluders(&search_bar, screen), vec![None; 4]);
        for idx in 0..search_bar.len() {
            assert_eq!(occluded_by_later_element(&search_bar, screen, idx), None);
        }

        for cls in [
            "android.widget.TextView",
            "androidx.appcompat.widget.AppCompatTextView",
            "android.support.v7.widget.AppCompatTextView",
            "com.google.android.material.textview.MaterialTextView",
        ] {
            let mut clickable_tv = sample_el("Show as List", None, None, cls, [0, 2090, 720, 160]);
            clickable_tv.clickable = true;
            let elements = vec![counter.clone(), clickable_tv];
            assert_eq!(
                compute_occluders(&elements, screen),
                vec![Some(1), None],
                "clickable {cls} must still occlude"
            );
            assert_eq!(occluded_by_later_element(&elements, screen, 0), Some(1));
        }
    }

    #[test]
    fn occluded_by_later_element_keeps_interactive_image_custom_and_sheet_occluders_over_textview()
    {
        let screen = Some((1080.0, 2400.0));
        let counter = sample_el(
            "1 of 42",
            None,
            None,
            "android.widget.TextView",
            [48, 2120, 420, 120],
        );

        let mut selected_tv = sample_el(
            "Show as List",
            None,
            None,
            "android.widget.TextView",
            [0, 2090, 720, 160],
        );
        selected_tv.selected = Some(true);

        let mut focused_tv = sample_el(
            "Show as List",
            None,
            None,
            "android.widget.TextView",
            [0, 2090, 720, 160],
        );
        focused_tv.focused = Some(true);

        let checked_tv = sample_el(
            "Checked option",
            None,
            None,
            "android.widget.CheckedTextView",
            [0, 2090, 720, 160],
        );
        let mut button = sample_el(
            "Apply",
            None,
            None,
            "android.widget.Button",
            [0, 2090, 720, 160],
        );
        button.clickable = true;
        let image = sample_el(
            "",
            Some("Preview cover"),
            Some("com.example:id/cover"),
            "android.widget.ImageView",
            [0, 2090, 720, 160],
        );
        let custom = sample_el(
            "Banner",
            None,
            Some("com.example:id/banner"),
            "com.example.OverlayBannerView",
            [0, 2090, 720, 160],
        );
        let mut sheet = sample_el(
            "",
            Some("Bottom sheet"),
            Some("com.example:id/sheet"),
            "android.widget.FrameLayout",
            [0, 1600, 1080, 800],
        );
        sheet.clickable = true;

        for cover in [
            selected_tv,
            focused_tv,
            checked_tv,
            button,
            image,
            custom,
            sheet,
        ] {
            let elements = vec![counter.clone(), cover];
            assert_eq!(compute_occluders(&elements, screen), vec![Some(1), None]);
            assert_eq!(occluded_by_later_element(&elements, screen, 0), Some(1));
        }
    }

    #[test]
    fn empty_compose_host_over_visible_rows_is_not_an_occluder() {
        let screen = Some((1272.0, 2772.0));
        let row = sample_el(
            "Between 25 and 35",
            None,
            Some("com.bumble.app:id/rangePicker_filterText"),
            "android.widget.TextView",
            [129, 1188, 1014, 81],
        );
        let host = sample_el(
            "",
            None,
            Some("com.bumble.app:id/basicFilters_composeModalHost"),
            "androidx.compose.ui.platform.ComposeView",
            [0, 565, 1272, 2121],
        );
        let elements = vec![row.clone(), host.clone()];
        assert_eq!(compute_occluders(&elements, screen), vec![None, None]);
        assert_eq!(occluded_by_later_element(&elements, screen, 0), None);

        let button = sample_el(
            "Get offer",
            None,
            None,
            "android.widget.Button",
            [65, 1100, 1142, 300],
        );
        let elements = vec![row.clone(), host.clone(), button];
        assert_eq!(
            compute_occluders(&elements, screen),
            vec![Some(2), None, None]
        );

        let mut clickable = host;
        clickable.clickable = true;
        let elements = vec![row, clickable];
        assert_eq!(compute_occluders(&elements, screen), vec![Some(1), None]);
    }

    #[test]
    fn occluded_by_later_element_skips_boundary_grazing_siblings_and_flags_strict_interior() {
        let mut filter_button = sample_el(
            "Filters",
            Some("Filters"),
            None,
            "android.widget.RelativeLayout",
            [42, 457, 116, 84],
        );
        filter_button.clickable = true;

        let chip_list = sample_el(
            "",
            None,
            Some("com.example:id/chip_list"),
            "androidx.recyclerview.widget.RecyclerView",
            [100, 457, 980, 84],
        );

        let mut grazing_chip = sample_el(
            "Sort",
            Some("Sort"),
            None,
            "android.widget.RelativeLayout",
            [100, 457, 48, 84],
        );
        grazing_chip.clickable = true;

        let screen = Some((1080.0, 2400.0));

        let layout_elements = vec![filter_button.clone(), chip_list, grazing_chip];
        assert_eq!(
            compute_occluders(&layout_elements, screen),
            vec![None, None, None]
        );
        assert_eq!(occluded_by_later_element(&layout_elements, screen, 0), None);

        let mut left_grazing_sibling = sample_el(
            "Adjacent chip",
            Some("Adjacent chip"),
            None,
            "android.widget.RelativeLayout",
            [100, 457, 120, 84],
        );
        left_grazing_sibling.clickable = true;

        let left_graze = vec![filter_button.clone(), left_grazing_sibling];
        assert_eq!(compute_occluders(&left_graze, screen), vec![None, None]);
        assert_eq!(occluded_by_later_element(&left_graze, screen, 0), None);

        let mut left_overlapping_sibling = sample_el(
            "Adjacent chip",
            Some("Adjacent chip"),
            None,
            "android.widget.RelativeLayout",
            [99, 457, 120, 84],
        );
        left_overlapping_sibling.clickable = true;

        let left_overlap = vec![filter_button.clone(), left_overlapping_sibling];
        assert_eq!(
            compute_occluders(&left_overlap, screen),
            vec![Some(1), None]
        );
        assert_eq!(occluded_by_later_element(&left_overlap, screen, 0), Some(1));

        let mut top_grazing_overlay = sample_el(
            "Lower sheet",
            Some("Lower sheet"),
            None,
            "android.widget.RelativeLayout",
            [42, 499, 200, 84],
        );
        top_grazing_overlay.clickable = true;

        let top_graze = vec![filter_button.clone(), top_grazing_overlay];
        assert_eq!(compute_occluders(&top_graze, screen), vec![None, None]);
        assert_eq!(occluded_by_later_element(&top_graze, screen, 0), None);

        let mut top_overlapping_overlay = sample_el(
            "Lower sheet",
            Some("Lower sheet"),
            None,
            "android.widget.RelativeLayout",
            [42, 498, 200, 84],
        );
        top_overlapping_overlay.clickable = true;

        let top_overlap = vec![filter_button, top_overlapping_overlay];
        assert_eq!(compute_occluders(&top_overlap, screen), vec![Some(1), None]);
        assert_eq!(occluded_by_later_element(&top_overlap, screen, 0), Some(1));
    }

    #[test]
    fn occluded_by_later_element_detects_ios_calendar_toolbar_and_skips_partial_overlap() {
        let app = sample_el("", None, None, "Application", [0, 0, 393, 852]);
        let window = sample_el("", None, None, "Window", [0, 0, 393, 852]);
        let scroll = sample_el("", None, None, "ScrollView", [0, 96, 393, 756]);
        let covered_event = sample_el(
            "Team Sync, 5:00 PM to 6:00 PM",
            None,
            None,
            "Button",
            [56, 740, 320, 90],
        );
        let partial_event = sample_el(
            "Lunch, 12:00 PM to 1:00 PM",
            None,
            None,
            "Button",
            [56, 680, 320, 100],
        );
        let toolbar = sample_el("", None, None, "Toolbar", [0, 761, 393, 83]);
        let today_btn = sample_el("Today", None, None, "Button", [16, 769, 60, 44]);
        let calendars_btn = sample_el("Calendars", None, None, "Button", [150, 769, 90, 44]);
        let inbox_btn = sample_el("Inbox", None, None, "Button", [317, 769, 60, 44]);

        let elements = vec![
            app,
            window,
            scroll,
            covered_event,
            partial_event,
            toolbar,
            today_btn,
            calendars_btn,
            inbox_btn,
        ];
        let screen = Some((393.0, 852.0));
        let expected = vec![None, None, None, Some(5), None, None, None, None, None];
        assert_eq!(compute_occluders(&elements, screen), expected);
        for (idx, exp) in expected.iter().enumerate() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), *exp);
        }
    }

    #[test]
    fn occluded_by_later_element_detects_ios_nav_bar_tab_bar_alert_and_sheet_overlays() {
        let screen = Some((393.0, 852.0));

        let nav_elements = vec![
            sample_el("Morning Standup", None, None, "Button", [56, 30, 320, 80]),
            sample_el("Midday Sync", None, None, "Button", [56, 80, 320, 80]),
            sample_el(
                "December",
                None,
                None,
                "XCUIElementTypeNavigationBar",
                [0, 44, 393, 52],
            ),
            sample_el(
                "Add",
                None,
                None,
                "XCUIElementTypeButton",
                [340, 50, 44, 40],
            ),
        ];
        assert_eq!(
            compute_occluders(&nav_elements, screen),
            vec![Some(2), None, None, None]
        );
        assert_eq!(occluded_by_later_element(&nav_elements, screen, 0), Some(2));
        assert_eq!(occluded_by_later_element(&nav_elements, screen, 1), None);

        let tab_elements = vec![
            sample_el("Item 12", None, None, "Cell", [0, 750, 393, 80]),
            sample_el("", None, None, "TabBar", [0, 769, 393, 83]),
            sample_el("Home", None, None, "Tab", [0, 769, 131, 49]),
        ];
        assert_eq!(
            compute_occluders(&tab_elements, screen),
            vec![Some(1), None, None]
        );

        let alert_elements = vec![
            sample_el("Underlying Row", None, None, "Cell", [0, 380, 393, 50]),
            sample_el("Delete event?", None, None, "Alert", [60, 340, 273, 180]),
            sample_el("Cancel", None, None, "Button", [60, 476, 136, 44]),
        ];
        assert_eq!(
            compute_occluders(&alert_elements, screen),
            vec![Some(1), None, None]
        );

        let sheet_elements = vec![
            sample_el("Top Action", None, None, "Button", [16, 200, 360, 44]),
            sample_el(
                "Background Action",
                None,
                None,
                "Button",
                [16, 500, 360, 44],
            ),
            sample_el("", None, None, "XCUIElementTypeSheet", [0, 450, 393, 402]),
            sample_el("", None, None, "XCUIElementTypeSheet", [0, 0, 393, 852]),
        ];
        assert_eq!(
            compute_occluders(&sheet_elements, screen),
            vec![None, Some(2), None, None]
        );
        assert_eq!(
            occluded_by_later_element(&sheet_elements, screen, 1),
            Some(2)
        );
    }

    #[test]
    fn occluded_by_later_element_detects_ios_interactive_controls_and_prefers_control_over_bar() {
        let screen = Some((393.0, 852.0));

        let bar_and_button = vec![
            sample_el("Event", None, None, "Button", [140, 770, 110, 44]),
            sample_el("", None, None, "Toolbar", [0, 761, 393, 83]),
            sample_el("Calendars", None, None, "Button", [130, 765, 130, 52]),
        ];
        assert_eq!(
            compute_occluders(&bar_and_button, screen),
            vec![Some(2), None, None]
        );

        let interactive_classes = [
            "Button",
            "XCUIElementTypeLink",
            "Switch",
            "TextField",
            "XCUIElementTypeSecureTextField",
            "SearchField",
            "XCUIElementTypeCell",
            "SegmentedControl",
        ];
        for cls in interactive_classes {
            let elements = vec![
                sample_el("Target", None, None, "Button", [50, 300, 200, 44]),
                sample_el("Overlay", None, None, cls, [20, 290, 260, 64]),
            ];
            assert_eq!(
                compute_occluders(&elements, screen),
                vec![Some(1), None],
                "expected iOS interactive class {cls} to occlude"
            );
            assert_eq!(
                occluded_by_later_element(&elements, screen, 0),
                Some(1),
                "expected single-element check for {cls} to match"
            );
        }
    }

    #[test]
    fn occluded_by_later_element_skips_ios_transparent_containers_and_non_interactive_wrappers() {
        let screen = Some((393.0, 852.0));
        let target = sample_el("Open Event", None, None, "Button", [56, 300, 280, 48]);

        let excluded_classes = [
            "Other",
            "XCUIElementTypeOther",
            "Group",
            "XCUIElementTypeGroup",
            "Window",
            "XCUIElementTypeWindow",
            "ScrollView",
            "XCUIElementTypeScrollView",
            "CollectionView",
            "XCUIElementTypeCollectionView",
            "Table",
            "XCUIElementTypeTable",
            "Application",
            "XCUIElementTypeApplication",
            "PageIndicator",
            "XCUIElementTypePageIndicator",
            "StatusBar",
            "XCUIElementTypeStatusBar",
            "StaticText",
            "XCUIElementTypeStaticText",
            "Image",
            "XCUIElementTypeImage",
        ];

        let mut elements = vec![target];
        for (i, cls) in excluded_classes.iter().enumerate() {
            let mut wrapper = sample_el(
                "Wrapper Label",
                Some("Wrapper Desc"),
                Some(&format!("wrapper_{i}")),
                cls,
                [16, 260, 360, 140],
            );
            if !cls.ends_with("StaticText") && !cls.ends_with("Image") {
                wrapper.selected = Some(true);
                wrapper.focused = Some(true);
            }
            elements.push(wrapper);
        }
        elements.push(sample_el(
            "Same Bounds",
            None,
            None,
            "Button",
            [55, 299, 282, 50],
        ));
        elements.push(sample_el(
            "Inner Child",
            None,
            None,
            "Button",
            [100, 308, 120, 32],
        ));

        let expected = vec![None; elements.len()];
        assert_eq!(compute_occluders(&elements, screen), expected);
        for idx in 0..elements.len() {
            assert_eq!(occluded_by_later_element(&elements, screen, idx), None);
        }
    }

    #[test]
    fn ios_class_helpers_handle_multibyte_utf8_across_prefix_boundaries_without_panic() {
        let screen = Some((393.0, 852.0));
        let mut classes = vec![
            "éXCUIElementTypeToolbar".to_string(),
            "中UIButton".to_string(),
            "🚀Bar".to_string(),
            "XCUIElementTypéToolbar".to_string(),
            "🚀🚀🚀🚀Bar".to_string(),
        ];
        for ch in ['é', '中', '🚀'] {
            for pad in 0..=16 {
                classes.push(format!("{}{ch}Toolbar", "a".repeat(pad)));
            }
        }

        let elements: Vec<InteractElement> = classes
            .iter()
            .map(|class| {
                assert!(!is_ios_element_class(class));
                assert_eq!(normalize_ios_class_name(class), class.as_str());
                sample_el("Item", None, None, class, [40, 200, 200, 44])
            })
            .collect();

        let occluders = compute_occluders(&elements, screen);
        assert_eq!(occluders.len(), elements.len());
    }

    #[test]
    fn ios_snapshot_with_android_style_id_keeps_ios_occlusion_rules() {
        let screen = Some((393.0, 852.0));
        let elements = vec![
            sample_el(
                "Event Card",
                None,
                Some("com.example.calendar:id/event_card"),
                "XCUIElementTypeButton",
                [40, 740, 313, 60],
            ),
            sample_el(
                "Floating Card",
                None,
                Some("com.example.calendar:id/floating_card"),
                "XCUIElementTypeButton",
                [40, 300, 313, 60],
            ),
            sample_el("", None, None, "XCUIElementTypeToolbar", [0, 750, 393, 102]),
            sample_el(
                "Wrapper",
                Some("Container"),
                Some("com.example.calendar:id/overlay_wrapper"),
                "Other",
                [0, 250, 393, 180],
            ),
        ];

        assert_eq!(
            compute_occluders(&elements, screen),
            vec![Some(2), None, None, None]
        );
        assert_eq!(occluded_by_later_element(&elements, screen, 0), Some(2));
        assert_eq!(occluded_by_later_element(&elements, screen, 1), None);
    }

    #[test]
    fn ios_keyboard_overlay_flags_earlier_element_as_occluded() {
        let screen = Some((393.0, 852.0));
        for keyboard_class in ["XCUIElementTypeKeyboard", "Keyboard"] {
            let elements = vec![
                sample_el(
                    "Continue",
                    None,
                    None,
                    "XCUIElementTypeButton",
                    [20, 620, 353, 50],
                ),
                sample_el(
                    "Header",
                    None,
                    None,
                    "XCUIElementTypeButton",
                    [20, 120, 353, 44],
                ),
                sample_el("", None, None, keyboard_class, [0, 560, 393, 292]),
            ];

            assert_eq!(
                compute_occluders(&elements, screen),
                vec![Some(2), None, None],
                "class={keyboard_class}"
            );
            assert_eq!(
                occluded_by_later_element(&elements, screen, 0),
                Some(2),
                "class={keyboard_class}"
            );
            assert_eq!(
                occluded_by_later_element(&elements, screen, 1),
                None,
                "class={keyboard_class}"
            );
        }
    }

    #[test]
    fn occluded_by_later_element_handles_invalid_indices_and_zero_area_frames() {
        let zero_el = sample_el("Empty", None, None, "android.view.View", [0, 2227, 0, 125]);
        let mut target = sample_el(
            "Chapters",
            None,
            None,
            "android.view.View",
            [0, 2227, 1080, 125],
        );
        target.clickable = true;
        let zero_overlay = sample_el(
            "Collapsed overlay",
            None,
            None,
            "android.widget.Button",
            [56, 2149, 968, 0],
        );

        let elements = vec![zero_el, target, zero_overlay];
        assert_eq!(compute_occluders(&elements, None), vec![None, None, None]);
        assert_eq!(occluded_by_later_element(&elements, None, 99), None);
    }

    struct ScriptedReadBackend {
        platform: Platform,
        screens: std::collections::VecDeque<RawScreen>,
        reads: usize,
        taps: Vec<Point>,
        typed: Vec<(String, bool)>,
    }

    impl ScriptedReadBackend {
        fn new(platform: Platform, screens: Vec<RawScreen>) -> Self {
            Self {
                platform,
                screens: screens.into(),
                reads: 0,
                taps: Vec::new(),
                typed: Vec::new(),
            }
        }
    }

    impl InteractBackend for ScriptedReadBackend {
        fn platform(&self) -> Platform {
            self.platform
        }

        fn read_screen(&mut self) -> Result<RawScreen, String> {
            self.reads += 1;
            if self.screens.len() > 1 {
                Ok(self.screens.pop_front().expect("non-empty queue"))
            } else {
                Ok(self.screens.front().expect("at least one screen").clone())
            }
        }

        fn tap(&mut self, point: Point) -> Result<(), String> {
            self.taps.push(point);
            Ok(())
        }

        fn type_text(&mut self, text: &str, clear: bool) -> Result<(), String> {
            self.typed.push((text.to_string(), clear));
            Ok(())
        }

        fn set_value(&mut self, _frame: Frame, _value: &str) -> Result<(), String> {
            Ok(())
        }

        fn swipe(&mut self, _start: Point, _end: Point, _duration_ms: u32) -> Result<(), String> {
            Ok(())
        }

        fn key(&mut self, _key: Option<&str>, _key_code: Option<u32>) -> Result<(), String> {
            Ok(())
        }

        fn back(&mut self) -> Result<(), String> {
            Ok(())
        }

        fn home(&mut self) -> Result<(), String> {
            Ok(())
        }

        fn recent(&mut self) -> Result<(), String> {
            Ok(())
        }

        fn open_app(&mut self, _app: &str, _activity: Option<&str>) -> Result<(), String> {
            Ok(())
        }
    }

    #[test]
    fn cold_selector_res_retries_once_on_transient_chrome_or_ime_only_screen() {
        let chrome_only = RawScreen {
            size: Some(ScreenSize::new(1080, 2400)),
            app: Some("com.android.systemui".to_string()),
            elements: vec![sample_el(
                "",
                None,
                Some("android:id/navigationBarBackground"),
                "android.view.View",
                [0, 2274, 1080, 126],
            )],
            formatted: None,
        };
        let mut search_input = sample_el(
            "",
            None,
            Some("com.google.android.youtube:id/search_edit_text"),
            "android.widget.EditText",
            [140, 110, 760, 120],
        );
        search_input.focused = Some(true);
        let settled = RawScreen {
            size: Some(ScreenSize::new(1080, 2400)),
            app: Some("com.google.android.youtube".to_string()),
            elements: vec![search_input.clone()],
            formatted: None,
        };

        let mut engine = InteractEngine::new(ScriptedReadBackend::new(
            Platform::Android,
            vec![chrome_only, settled.clone()],
        ));
        let dispatch = engine
            .fill(
                &Target::Selector(Selector::res(
                    "com.google.android.youtube:id/search_edit_text",
                )),
                "rust async tutorial",
                false,
            )
            .expect("retry on chrome-only cold read must recover");
        assert!(matches!(dispatch, FillDispatch::TapAndType { .. }));
        assert_eq!(engine.backend().reads, 2);
        assert_eq!(engine.backend().taps, vec![Point { x: 520, y: 170 }]);
        assert_eq!(
            engine.backend().typed,
            vec![("rust async tutorial".to_string(), false)]
        );

        let mut happy_engine =
            InteractEngine::new(ScriptedReadBackend::new(Platform::Android, vec![settled]));
        happy_engine
            .fill(
                &Target::Selector(Selector::res("id/search_edit_text")),
                "fast path",
                false,
            )
            .expect("happy path succeeds on first read");
        assert_eq!(
            happy_engine.backend().reads,
            1,
            "happy path must do zero retries"
        );
    }

    #[test]
    fn cold_selector_res_not_found_on_chrome_only_preserves_restored_focused_snapshot() {
        let mut search_input = sample_el(
            "",
            None,
            Some("com.google.android.youtube:id/search_edit_text"),
            "android.widget.EditText",
            [140, 110, 760, 120],
        );
        search_input.focused = Some(true);
        let mut turn1 =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![search_input]));
        let saved_snap = turn1.state().expect("turn1 state");

        let ime_only = RawScreen {
            size: Some(ScreenSize::new(1080, 2400)),
            app: Some("com.google.android.inputmethod.latin".to_string()),
            elements: vec![sample_el(
                "a",
                None,
                None,
                "android.widget.Button",
                [40, 1800, 90, 120],
            )],
            formatted: None,
        };
        let mut turn2 = InteractEngine::new(ScriptedReadBackend::new(
            Platform::Android,
            vec![ime_only.clone(), ime_only],
        ));
        turn2.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));

        let err = turn2
            .fill(
                &Target::Selector(Selector::res(
                    "com.google.android.youtube:id/search_edit_text",
                )),
                "rust async tutorial",
                false,
            )
            .expect_err("persistent IME-only screen must return NotFound");
        assert!(matches!(err, InteractError::NotFound(_)));
        assert_eq!(turn2.backend().reads, 2);
        assert_eq!(turn2.seq(), saved_snap.seq);
        assert_eq!(turn2.active_snapshot(), Some(&saved_snap));
    }

    #[test]
    fn continuity_ignores_transient_edge_nav_view_ime_overlay_and_checked_none_vs_false() {
        let mut search_input = sample_el(
            "",
            None,
            Some("com.google.android.youtube:id/search_edit_text"),
            "android.widget.EditText",
            [140, 110, 760, 120],
        );
        search_input.focused = Some(true);
        search_input.checked = None;

        let unlabeled_nav_strip =
            sample_el("", None, None, "android.view.View", [0, 2274, 1080, 126]);
        let systemui_nav_frame = sample_el(
            "",
            None,
            Some("com.android.systemui:id/navigation_bar_frame"),
            "android.widget.FrameLayout",
            [0, 2274, 1080, 126],
        );

        let mut turn1 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![
                search_input.clone(),
                unlabeled_nav_strip,
                systemui_nav_frame,
            ],
        ));
        let saved_snap = turn1.state().expect("turn1 state");

        let mut search_input_adb = search_input.clone();
        search_input_adb.checked = Some(false);
        let mut ime_window = sample_el(
            "",
            None,
            None,
            "android.widget.FrameLayout",
            [0, 1480, 1080, 920],
        );
        ime_window.disabled = Some(true);

        let mut turn2 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![search_input_adb, ime_window.clone()],
        ));
        turn2.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        let tapped = turn2
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(saved_snap.seq),
            })
            .expect("transient nav strip, IME overlay, and checked None vs Some(false) must not stale_ref");
        assert_eq!(tapped.point, Point { x: 520, y: 170 });

        let mut overlapping_ime = ime_window;
        overlapping_ime.frame = [0, 100, 1080, 2300];
        let mut turn2_overlap = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![search_input.clone(), overlapping_ime],
        ));
        turn2_overlap.restore_persisted(saved_snap.seq, Some(saved_snap.clone()));
        assert!(
            matches!(
                turn2_overlap.tap(&Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(saved_snap.seq),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "IME overlay intersecting target frame must still trigger StaleRef"
        );

        let mut toggled_checkbox = search_input;
        toggled_checkbox.checked = Some(true);
        let mut turn2_toggled =
            InteractEngine::new(MockBackend::new(Platform::Android, vec![toggled_checkbox]));
        turn2_toggled.restore_persisted(saved_snap.seq, Some(saved_snap));
        assert!(
            matches!(
                turn2_toggled.tap(&Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "real checked None -> Some(true) transition must still trigger StaleRef"
        );
    }

    fn ios_hybrid_backend(elements: Vec<InteractElement>) -> MockBackend {
        let mut backend = MockBackend::new(Platform::Ios, elements);
        backend.screen.size = Some(ScreenSize::new(430, 932));
        backend.screen.app = Some("com.opentable.OpenTable".to_string());
        backend
    }

    fn vision_text_el(text: &str, frame: Frame) -> InteractElement {
        sample_el(text, None, Some("vision:apple-ocr"), "VisionText", frame)
    }

    fn vision_icon_el(frame: Frame, hash: &str) -> InteractElement {
        let mut el = sample_el(
            "",
            Some("unlabeled icon (vision)"),
            Some("vision:contrast-ui-box"),
            "VisionIconButton",
            frame,
        );
        el.value = Some(hash.to_string());
        el
    }

    #[test]
    fn hybrid_continuity_tolerates_ios_status_bar_clock_tick_and_enforces_targeted_status_bar() {
        let ax_party = sample_el(
            "2 people",
            None,
            Some("party_btn"),
            "Button",
            [20, 180, 180, 44],
        );
        let ax_done = sample_el("Done", None, Some("done_btn"), "Button", [340, 110, 70, 36]);
        let clock_422 = vision_text_el("4:22", [32, 16, 48, 20]);
        let clock_423 = vision_text_el("4:23", [32, 16, 48, 20]);
        let slot_7pm = vision_text_el("7:00 PM", [160, 420, 110, 38]);
        let slot_7pm_jitter = vision_text_el("7:00 PM", [162, 419, 108, 39]);

        let mut turn1 = InteractEngine::new(ios_hybrid_backend(vec![
            ax_party.clone(),
            ax_done.clone(),
            clock_422,
            slot_7pm,
        ]));
        let snap1 = turn1.state().expect("turn1 snapshot");

        let mut turn2_vision = InteractEngine::new(ios_hybrid_backend(vec![
            ax_party.clone(),
            ax_done.clone(),
            clock_423.clone(),
            slot_7pm_jitter.clone(),
        ]));
        turn2_vision.restore_persisted(snap1.seq, Some(snap1.clone()));
        let tapped_vision = turn2_vision
            .tap(&Target::Ref {
                r#ref: "e3".to_string(),
                seq: Some(snap1.seq),
            })
            .expect("iOS status-bar clock tick must not stale_ref untargeted vision ref");
        assert_eq!(tapped_vision.point, Point { x: 215, y: 439 });

        let mut turn2_ax = InteractEngine::new(ios_hybrid_backend(vec![
            ax_party.clone(),
            ax_done.clone(),
            clock_423.clone(),
            slot_7pm_jitter.clone(),
        ]));
        turn2_ax.restore_persisted(snap1.seq, Some(snap1.clone()));
        let tapped_ax = turn2_ax
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(snap1.seq),
            })
            .expect("iOS status-bar clock tick must not stale_ref native AX ref");
        assert_eq!(tapped_ax.point, Point { x: 375, y: 128 });

        let mut turn2_clock_target = InteractEngine::new(ios_hybrid_backend(vec![
            ax_party,
            ax_done,
            clock_423,
            slot_7pm_jitter,
        ]));
        turn2_clock_target.restore_persisted(snap1.seq, Some(snap1));
        let err = turn2_clock_target
            .tap(&Target::Ref {
                r#ref: "e2".to_string(),
                seq: Some(1),
            })
            .expect_err("explicitly targeting ticked status-bar clock must fire StaleRef");
        assert!(matches!(err, InteractError::StaleRef(_)));

        let android_ax = sample_el(
            "Continue",
            None,
            Some("com.example.app:id/continue"),
            "android.widget.Button",
            [100, 1200, 880, 140],
        );
        let android_clock_1 = vision_text_el("9:41", [40, 24, 90, 44]);
        let android_clock_2 = vision_text_el("9:42", [40, 24, 90, 44]);
        let android_target = vision_text_el("Confirm", [300, 900, 240, 80]);

        let mut android_t1 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![android_ax.clone(), android_clock_1, android_target.clone()],
        ));
        let android_snap = android_t1.state().expect("android turn1");
        let mut android_t2 = InteractEngine::new(MockBackend::new(
            Platform::Android,
            vec![android_ax, android_clock_2, android_target],
        ));
        android_t2.restore_persisted(android_snap.seq, Some(android_snap));
        android_t2
            .tap(&Target::Ref {
                r#ref: "e2".to_string(),
                seq: Some(1),
            })
            .expect("Android top 5% status-bar vision clock tick must not stale_ref");
    }

    #[test]
    fn hybrid_continuity_tolerates_transient_ocr_fragment_disappearing_with_ax_anchors() {
        let ax_party = sample_el(
            "2 people",
            None,
            Some("party_btn"),
            "Button",
            [20, 180, 180, 44],
        );
        let ax_done = sample_el("Done", None, Some("done_btn"), "Button", [340, 110, 70, 36]);
        let slot_7pm = vision_text_el("7:00 PM", [160, 420, 110, 38]);
        let transient_di = vision_text_el("DI", [390, 310, 24, 18]);

        let mut turn1 = InteractEngine::new(ios_hybrid_backend(vec![
            ax_party.clone(),
            ax_done.clone(),
            slot_7pm.clone(),
            transient_di,
        ]));
        let snap1 = turn1.state().expect("turn1 snapshot");

        let mut turn2_vision = InteractEngine::new(ios_hybrid_backend(vec![
            ax_party.clone(),
            ax_done.clone(),
            slot_7pm.clone(),
        ]));
        turn2_vision.restore_persisted(snap1.seq, Some(snap1.clone()));
        let tapped_vision = turn2_vision
            .tap(&Target::Ref {
                r#ref: "e2".to_string(),
                seq: Some(snap1.seq),
            })
            .expect("single transient OCR fragment disappearing must not stale_ref vision ref");
        assert_eq!(tapped_vision.point, Point { x: 215, y: 439 });

        let mut turn2_ax =
            InteractEngine::new(ios_hybrid_backend(vec![ax_party, ax_done, slot_7pm]));
        turn2_ax.restore_persisted(snap1.seq, Some(snap1));
        let tapped_ax = turn2_ax
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect("single transient OCR fragment disappearing must not stale_ref AX ref");
        assert_eq!(tapped_ax.point, Point { x: 375, y: 128 });
    }

    #[test]
    fn hybrid_continuity_rejects_replaced_visual_hash_target_changes_and_ax_drift() {
        let ax_home = sample_el("Home", None, Some("ax.home"), "Button", [16, 100, 100, 36]);
        let icon_a = vision_icon_el([140, 260, 48, 48], "vh:1111222233334444");
        let icon_b = vision_icon_el([140, 260, 48, 48], "vh:9999aaaabbbbcccc");
        let slot_7pm = vision_text_el("7:00 PM", [160, 420, 110, 38]);

        let mut turn1 = InteractEngine::new(ios_hybrid_backend(vec![
            ax_home.clone(),
            icon_a.clone(),
            slot_7pm.clone(),
        ]));
        let snap1 = turn1.state().expect("turn1 snapshot");

        let mut turn2_hash = InteractEngine::new(ios_hybrid_backend(vec![
            ax_home.clone(),
            icon_b,
            slot_7pm.clone(),
        ]));
        turn2_hash.restore_persisted(snap1.seq, Some(snap1.clone()));
        assert!(
            matches!(
                turn2_hash.tap(&Target::Ref {
                    r#ref: "e1".to_string(),
                    seq: Some(snap1.seq),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "replaced unlabeled icon vh hash must fire StaleRef"
        );

        let slot_730 = vision_text_el("7:30 PM", [160, 420, 110, 38]);
        let mut turn2_text = InteractEngine::new(ios_hybrid_backend(vec![
            ax_home.clone(),
            icon_a.clone(),
            slot_730,
        ]));
        turn2_text.restore_persisted(snap1.seq, Some(snap1.clone()));
        assert!(
            matches!(
                turn2_text.tap(&Target::Ref {
                    r#ref: "e2".to_string(),
                    seq: Some(snap1.seq),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "target vision text change must fire StaleRef"
        );

        let slot_moved = vision_text_el("7:00 PM", [163, 420, 110, 38]);
        let mut turn2_frame = InteractEngine::new(ios_hybrid_backend(vec![
            ax_home.clone(),
            icon_a.clone(),
            slot_moved,
        ]));
        turn2_frame.restore_persisted(snap1.seq, Some(snap1.clone()));
        assert!(
            matches!(
                turn2_frame.tap(&Target::Ref {
                    r#ref: "e2".to_string(),
                    seq: Some(snap1.seq),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "target vision frame shift > 2px must fire StaleRef"
        );

        let ax_changed = sample_el("Back", None, Some("ax.home"), "Button", [16, 100, 100, 36]);
        let mut turn2_ax =
            InteractEngine::new(ios_hybrid_backend(vec![ax_changed, icon_a, slot_7pm]));
        turn2_ax.restore_persisted(snap1.seq, Some(snap1));
        assert!(
            matches!(
                turn2_ax.tap(&Target::Ref {
                    r#ref: "e2".to_string(),
                    seq: Some(1),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "native AX element change must fire StaleRef even when target vision control is unchanged"
        );
    }

    #[test]
    fn hybrid_continuity_rejects_material_vision_drift_and_enforces_empty_ax_threshold() {
        let ax_anchor = sample_el("Done", None, Some("done_btn"), "Button", [340, 110, 70, 36]);
        let v0 = vision_text_el("7:00 PM", [40, 300, 100, 36]);
        let v1 = vision_text_el("7:15 PM", [160, 300, 100, 36]);
        let v2 = vision_text_el("7:30 PM", [280, 300, 100, 36]);
        let v3 = vision_text_el("7:45 PM", [40, 360, 100, 36]);

        let mut turn1_ax = InteractEngine::new(ios_hybrid_backend(vec![
            ax_anchor.clone(),
            v0.clone(),
            v1.clone(),
            v2.clone(),
            v3.clone(),
        ]));
        let snap_ax = turn1_ax.state().expect("turn1 with AX");

        let mut turn2_ax_drift = InteractEngine::new(ios_hybrid_backend(vec![
            ax_anchor.clone(),
            v0.clone(),
            v1.clone(),
        ]));
        turn2_ax_drift.restore_persisted(snap_ax.seq, Some(snap_ax.clone()));
        assert!(
            matches!(
                turn2_ax_drift.tap(&Target::Ref {
                    r#ref: "e1".to_string(),
                    seq: Some(snap_ax.seq),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "50% non-target vision churn (>25% and >1 diff) must fire StaleRef"
        );

        let mut turn2_ax_minor = InteractEngine::new(ios_hybrid_backend(vec![
            ax_anchor,
            v0.clone(),
            v1.clone(),
            v2.clone(),
        ]));
        turn2_ax_minor.restore_persisted(snap_ax.seq, Some(snap_ax));
        turn2_ax_minor
            .tap(&Target::Ref {
                r#ref: "e1".to_string(),
                seq: Some(1),
            })
            .expect("25% non-target vision churn (3/4 matched) must remain continuous");

        let mut turn1_no_ax_pair =
            InteractEngine::new(ios_hybrid_backend(vec![v0.clone(), v1.clone()]));
        let snap_no_ax_pair = turn1_no_ax_pair.state().expect("turn1 no AX pair");
        let mut turn2_no_ax_pair = InteractEngine::new(ios_hybrid_backend(vec![v0.clone()]));
        turn2_no_ax_pair.restore_persisted(snap_no_ax_pair.seq, Some(snap_no_ax_pair));
        assert!(
            matches!(
                turn2_no_ax_pair.tap(&Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "without native AX anchors, 1 of 2 vision elements disappearing (50% churn) must fire StaleRef"
        );

        let mut turn1_no_ax_quad = InteractEngine::new(ios_hybrid_backend(vec![
            v0.clone(),
            v1.clone(),
            v2.clone(),
            v3,
        ]));
        let snap_no_ax_quad = turn1_no_ax_quad.state().expect("turn1 no AX quad");

        let mut turn2_no_ax_quad_ok =
            InteractEngine::new(ios_hybrid_backend(vec![v0.clone(), v1.clone(), v2]));
        turn2_no_ax_quad_ok.restore_persisted(snap_no_ax_quad.seq, Some(snap_no_ax_quad.clone()));
        turn2_no_ax_quad_ok
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect("without AX anchors, 3 of 4 matched vision elements must remain continuous");

        let mut turn2_no_ax_quad_drift = InteractEngine::new(ios_hybrid_backend(vec![v0, v1]));
        turn2_no_ax_quad_drift.restore_persisted(snap_no_ax_quad.seq, Some(snap_no_ax_quad));
        assert!(
            matches!(
                turn2_no_ax_quad_drift.tap(&Target::Ref {
                    r#ref: "e0".to_string(),
                    seq: Some(1),
                }),
                Err(InteractError::StaleRef(_))
            ),
            "without AX anchors, 2 of 4 vision elements disappearing must fire StaleRef"
        );
    }

    #[test]
    fn restore_checkpoint_rechecks_screen_continuity_before_ref_tap() {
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
        let snap = engine.state().expect("initial snapshot");
        assert_eq!(snap.seq, 1);

        let cp = engine.checkpoint();
        let transient = engine.state().expect("transient snapshot");
        assert_eq!(transient.seq, 2);

        engine.restore_checkpoint(cp);
        assert_eq!(engine.seq(), 1);

        engine.backend_mut().screen.elements = vec![sample_el(
            "Delete",
            None,
            None,
            "android.widget.Button",
            [10, 20, 100, 40],
        )];
        let err = engine
            .tap(&Target::Ref {
                r#ref: "e0".to_string(),
                seq: Some(1),
            })
            .expect_err("changed screen must trigger stale_ref after restore_checkpoint");
        assert!(matches!(err, InteractError::StaleRef(_)));
        assert!(
            engine
                .backend()
                .calls
                .iter()
                .all(|c| !matches!(c, Call::Tap(_))),
            "tap must not be dispatched when restored snapshot is stale"
        );
    }

    #[test]
    fn compute_occluders_respects_android_sibling_drawing_order_and_persisted_reload() {
        let mercari_style_xml = r#"<hierarchy rotation="0">
  <node class="androidx.coordinatorlayout.widget.CoordinatorLayout" package="com.example.market" enabled="true" bounds="[0,0][1080,2400]">
    <node class="android.widget.FrameLayout" resource-id="com.example.market:id/filter_sheet" package="com.example.market" drawing-order="2" clickable="true" enabled="true" bounds="[0,600][1080,2400]">
      <node class="android.widget.Button" text="Sort by" package="com.example.market" drawing-order="1" clickable="true" enabled="true" bounds="[48,700][1032,900]" />
      <node class="android.widget.Button" text="Apply filters" package="com.example.market" drawing-order="2" clickable="true" enabled="true" bounds="[48,2100][1032,2240]" />
    </node>
    <node class="android.widget.FrameLayout" resource-id="com.example.market:id/results" package="com.example.market" drawing-order="1" enabled="true" bounds="[0,0][1080,2400]">
      <node class="android.widget.Button" text="Visible Header" package="com.example.market" drawing-order="1" clickable="true" enabled="true" bounds="[48,180][1032,300]" />
      <node class="android.widget.Button" text="Covered Listing" package="com.example.market" drawing-order="2" clickable="true" enabled="true" bounds="[48,680][520,1040]" />
    </node>
  </node>
</hierarchy>"#;
        let size = ScreenSize::new(1080, 2400);
        let raw = crate::uiautomator::parse_uiautomator_snapshot(mercari_style_xml, Some(size));
        let screen_dims = Some((1080.0, 2400.0));
        let fresh_occ = compute_occluders(&raw.elements, screen_dims);

        let persisted = SnapshotScreen {
            seq: 1,
            size: raw.size,
            app: raw.app.clone(),
            elements: raw
                .elements
                .iter()
                .enumerate()
                .map(|(i, el)| {
                    let mut stamped = el.clone();
                    stamped.r#ref = Some(format!("e{i}"));
                    stamped
                })
                .collect(),
            formatted: raw.formatted.clone(),
        };
        let encoded = serde_json::to_string(&persisted).expect("serialize snapshot");
        let reloaded: SnapshotScreen =
            serde_json::from_str(&encoded).expect("deserialize snapshot");
        let reloaded_occ = compute_occluders(&reloaded.elements, screen_dims);

        let idx_of = |els: &[InteractElement], text: &str| {
            els.iter()
                .position(|el| el.text.as_deref() == Some(text))
                .expect("element present")
        };
        assert_eq!(fresh_occ[idx_of(&raw.elements, "Sort by")], None);
        assert_eq!(fresh_occ[idx_of(&raw.elements, "Apply filters")], None);
        assert_eq!(fresh_occ[idx_of(&raw.elements, "Visible Header")], None);
        assert!(fresh_occ[idx_of(&raw.elements, "Covered Listing")].is_some());
        assert_eq!(
            occluded_by_later_element(&raw.elements, screen_dims, idx_of(&raw.elements, "Sort by")),
            None
        );
        assert_eq!(
            occluded_by_later_element(
                &raw.elements,
                screen_dims,
                idx_of(&raw.elements, "Covered Listing")
            ),
            fresh_occ[idx_of(&raw.elements, "Covered Listing")]
        );
        assert_eq!(reloaded_occ[idx_of(&reloaded.elements, "Sort by")], None);
        assert_eq!(
            reloaded_occ[idx_of(&reloaded.elements, "Apply filters")],
            None
        );
        assert_eq!(
            reloaded_occ[idx_of(&reloaded.elements, "Visible Header")],
            None
        );
        assert!(reloaded_occ[idx_of(&reloaded.elements, "Covered Listing")].is_some());

        let maps_style_xml = r#"<hierarchy rotation="0">
  <node class="androidx.coordinatorlayout.widget.CoordinatorLayout" package="com.example.maps" enabled="true" bounds="[0,0][1080,2400]">
    <node class="android.widget.FrameLayout" resource-id="com.example.maps:id/place_sheet" package="com.example.maps" drawing-order="2" clickable="true" enabled="true" bounds="[0,400][1080,2300]">
      <node class="android.widget.TextView" text="Ferry Building" package="com.example.maps" drawing-order="1" enabled="true" bounds="[48,460][520,560]" />
      <node class="android.widget.Button" text="REVIEWS" package="com.example.maps" drawing-order="2" clickable="true" enabled="true" bounds="[300,620][560,740]" />
      <node class="android.widget.Button" text="ABOUT" package="com.example.maps" drawing-order="3" clickable="true" enabled="true" bounds="[580,620][840,740]" />
    </node>
    <node class="android.widget.FrameLayout" resource-id="com.example.maps:id/map_overlay" package="com.example.maps" drawing-order="1" enabled="true" bounds="[0,0][1080,2400]">
      <node class="android.widget.Button" text="Street view" package="com.example.maps" drawing-order="1" clickable="true" enabled="true" bounds="[30,440][560,600]" />
      <node class="android.widget.Button" text="Location services disabled" package="com.example.maps" drawing-order="2" clickable="true" enabled="true" bounds="[260,600][880,780]" />
    </node>
  </node>
</hierarchy>"#;
        let maps_raw = crate::uiautomator::parse_uiautomator_snapshot(maps_style_xml, Some(size));
        let maps_occ = compute_occluders(&maps_raw.elements, screen_dims);
        assert_eq!(maps_occ[idx_of(&maps_raw.elements, "Ferry Building")], None);
        assert_eq!(maps_occ[idx_of(&maps_raw.elements, "REVIEWS")], None);
        assert_eq!(maps_occ[idx_of(&maps_raw.elements, "ABOUT")], None);
        assert!(maps_occ[idx_of(&maps_raw.elements, "Street view")].is_some());
        assert!(maps_occ[idx_of(&maps_raw.elements, "Location services disabled")].is_some());

        let equal_order_xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" package="com.example.app" enabled="true" bounds="[0,0][1080,2400]">
    <node class="android.widget.Button" text="Lower Row" package="com.example.app" drawing-order="1" clickable="true" enabled="true" bounds="[48,2100][984,2240]" />
    <node class="android.widget.Button" text="Sticky CTA" package="com.example.app" drawing-order="1" clickable="true" enabled="true" bounds="[0,2060][1080,2280]" />
  </node>
</hierarchy>"#;
        let eq_raw = crate::uiautomator::parse_uiautomator_snapshot(equal_order_xml, Some(size));
        let eq_occ = compute_occluders(&eq_raw.elements, screen_dims);
        let lower_idx = idx_of(&eq_raw.elements, "Lower Row");
        let sticky_idx = idx_of(&eq_raw.elements, "Sticky CTA");
        assert!(lower_idx < sticky_idx);
        assert_eq!(eq_occ[lower_idx], Some(sticky_idx));
        assert_eq!(eq_occ[sticky_idx], None);
    }

    #[test]
    fn text_selector_not_found_hints_desc_when_content_description_matches() {
        let not_found_msg = |err: InteractError| match err {
            InteractError::NotFound(msg) => msg,
            other => panic!("expected InteractError::NotFound, got {other:?}"),
        };
        let elements = vec![
            sample_el(
                "",
                Some("Close"),
                None,
                "android.view.View",
                [975, 209, 42, 42],
            ),
            sample_el(
                "",
                Some("Share"),
                None,
                "android.view.View",
                [100, 200, 48, 48],
            ),
            sample_el(
                "",
                Some("Share"),
                None,
                "android.view.View",
                [200, 200, 48, 48],
            ),
            sample_el(
                "Item",
                None,
                None,
                "android.widget.Button",
                [100, 300, 200, 80],
            ),
        ];
        let mut engine = InteractEngine::new(MockBackend::new(Platform::Android, elements));

        let err = engine
            .resolve_target(&Target::Selector(Selector::text("Close")))
            .expect_err("text selector stays strict to visible text");
        assert_eq!(
            not_found_msg(err),
            "selector text=\"Close\" was not found on the screen (1 element has desc=\"Close\"; use --desc)"
        );

        let case_err = engine
            .resolve_target(&Target::Selector(Selector::text("close")))
            .expect_err("case-insensitive desc match still hints actual desc");
        assert_eq!(
            not_found_msg(case_err),
            "selector text=\"close\" was not found on the screen (1 element has desc=\"Close\"; use --desc)"
        );

        let multi_err = engine
            .resolve_target(&Target::Selector(Selector::text("Share")))
            .expect_err("multiple desc matches report count");
        assert_eq!(
            not_found_msg(multi_err),
            "selector text=\"Share\" was not found on the screen (2 elements have desc=\"Share\"; use --desc)"
        );

        let substr_err = engine
            .resolve_target(&Target::Selector(Selector::text("har").with_exact(false)))
            .expect_err("non-exact multi desc match reports match wording");
        assert_eq!(
            not_found_msg(substr_err),
            "selector text=\"har\" was not found on the screen (2 elements match desc=\"har\"; use --desc)"
        );

        let indexed_zero_err = engine
            .resolve_target(&Target::Selector(Selector::text("Close").with_index(0)))
            .expect_err("indexed text selector with zero text matches still hints desc");
        assert_eq!(
            not_found_msg(indexed_zero_err),
            "selector text=\"Close\"[0] matched 0 element(s) (1 element has desc=\"Close\"; use --desc)"
        );

        let indexed_oob_err = engine
            .resolve_target(&Target::Selector(Selector::text("Item").with_index(2)))
            .expect_err("out-of-bounds text match must not falsely hint desc");
        assert_eq!(
            not_found_msg(indexed_oob_err),
            "selector text=\"Item\"[2] matched 1 element(s)"
        );

        let missing_err = engine
            .resolve_target(&Target::Selector(Selector::text("Missing")))
            .expect_err("no desc match leaves error unchanged");
        assert_eq!(
            not_found_msg(missing_err),
            "selector text=\"Missing\" was not found on the screen"
        );

        let desc_missing_err = engine
            .resolve_target(&Target::Selector(Selector::desc("Missing")))
            .expect_err("desc selector does not hint itself");
        assert_eq!(
            not_found_msg(desc_missing_err),
            "selector desc=\"Missing\" was not found on the screen"
        );
    }
}
