//! Android `uiautomator` XML hierarchy parser.
//!
//! Converts raw XML from `uiautomator dump` into [`lusor_format::StructuredNode`]
//! values matching `@lusor/local`'s parser behavior, including single-quoted
//! attributes, XML entity decoding, visibility clipping, password redaction,
//! and Android 16 `drawing-order`.

use std::collections::HashMap;

use crate::interact::{InteractElement, RawScreen};
use lusor_format::{format_elements, Bounds, FormatOptions, NodeFlags, StructuredNode};
use serde::{Deserialize, Serialize};

/// Screen dimensions in device pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ScreenSize {
    /// Display width in pixels.
    pub width: u32,
    /// Display height in pixels.
    pub height: u32,
}

impl ScreenSize {
    /// Creates a new screen size in pixels.
    #[must_use]
    pub const fn new(width: u32, height: u32) -> Self {
        Self { width, height }
    }
}

/// Output of a single-pass `uiautomator` XML hierarchy parse.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedHierarchy {
    /// Parsed visible accessibility nodes.
    pub nodes: Vec<StructuredNode>,
    /// Dominant visible foreground package name, if inferred.
    pub package_name: Option<String>,
    /// Display rotation (`0..=3`) reported on `<hierarchy rotation="...">`.
    pub rotation: u32,
    /// Effective display dimensions after accounting for rotation.
    pub screen: Option<ScreenSize>,
}

/// Decodes standard XML named entities and numeric character references.
#[must_use]
pub fn unescape_xml(value: &str) -> String {
    if !value.contains('&') {
        return value.to_string();
    }
    let bytes = value.as_bytes();
    let mut out = String::with_capacity(value.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(semi_rel) = bytes[i + 1..].iter().position(|&b| b == b';') {
                let entity = &value[i + 1..i + 1 + semi_rel];
                if let Some(decoded) = decode_entity(entity) {
                    out.push(decoded);
                    i += semi_rel + 2;
                    continue;
                }
            }
        }
        let Some(ch) = value[i..].chars().next() else {
            break;
        };
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn decode_entity(entity: &str) -> Option<char> {
    match entity {
        "amp" => Some('&'),
        "lt" => Some('<'),
        "gt" => Some('>'),
        "quot" => Some('"'),
        "apos" => Some('\''),
        _ => {
            let rest = entity.strip_prefix('#')?;
            let code = if let Some(hex) = rest.strip_prefix('x').or_else(|| rest.strip_prefix('X'))
            {
                if hex.is_empty() || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return None;
                }
                u32::from_str_radix(hex, 16).ok()?
            } else {
                if rest.is_empty() || !rest.bytes().all(|b| b.is_ascii_digit()) {
                    return None;
                }
                rest.parse::<u32>().ok()?
            };
            char::from_u32(code)
        }
    }
}

/// Parses an Android bounds string formatted as `[left,top][right,bottom]`.
#[must_use]
pub fn parse_bounds(raw: &str) -> Option<Bounds> {
    let rest = raw.strip_prefix('[')?;
    let (first, second) = rest.split_once("][")?;
    let second = second.strip_suffix(']')?;
    let (left_str, top_str) = first.split_once(',')?;
    let (right_str, bottom_str) = second.split_once(',')?;
    Some(Bounds {
        left: left_str.parse().ok()?,
        top: top_str.parse().ok()?,
        right: right_str.parse().ok()?,
        bottom: bottom_str.parse().ok()?,
    })
}

fn visibility_pct(b: Bounds, screen: ScreenSize) -> u32 {
    let bw = i64::from(b.right) - i64::from(b.left);
    let bh = i64::from(b.bottom) - i64::from(b.top);
    let area = bw.saturating_mul(bh);
    let w = i64::from(b.right).min(i64::from(screen.width)) - i64::from(b.left).max(0);
    let h = i64::from(b.bottom).min(i64::from(screen.height)) - i64::from(b.top).max(0);
    if area <= 0 || w <= 0 || h <= 0 {
        return 0;
    }
    let pct = w.saturating_mul(h).saturating_mul(100) / area;
    u32::try_from(pct.clamp(0, 100)).unwrap_or(0)
}

#[derive(Debug)]
struct TagToken<'a> {
    name: &'a str,
    closing: bool,
    self_closing: bool,
    attrs_raw: &'a str,
}

fn is_attr_name_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b':' | b'.' | b'-')
}

struct TagScanner<'a> {
    xml: &'a str,
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> TagScanner<'a> {
    const fn new(xml: &'a str) -> Self {
        Self {
            xml,
            bytes: xml.as_bytes(),
            pos: 0,
        }
    }
}

impl<'a> Iterator for TagScanner<'a> {
    type Item = TagToken<'a>;

    fn next(&mut self) -> Option<Self::Item> {
        while self.pos < self.bytes.len() {
            let lt_rel = self.bytes[self.pos..].iter().position(|&b| b == b'<')?;
            let start = self.pos + lt_rel;
            let mut cursor = start + 1;
            if cursor >= self.bytes.len() {
                self.pos = self.bytes.len();
                return None;
            }

            if self.bytes[cursor] == b'?' || self.bytes[cursor] == b'!' {
                if let Some(gt_rel) = self.bytes[cursor..].iter().position(|&b| b == b'>') {
                    self.pos = cursor + gt_rel + 1;
                    continue;
                }
                self.pos = self.bytes.len();
                return None;
            }

            let closing = if self.bytes[cursor] == b'/' {
                cursor += 1;
                true
            } else {
                false
            };

            let name_start = cursor;
            while cursor < self.bytes.len() && is_attr_name_byte(self.bytes[cursor]) {
                cursor += 1;
            }
            let name = &self.xml[name_start..cursor];
            if !matches!(name, "display" | "window" | "hierarchy" | "node") {
                self.pos = cursor.max(start + 1);
                continue;
            }

            let attrs_start = cursor;
            let mut quote: Option<u8> = None;
            let mut end = None;
            while cursor < self.bytes.len() {
                let b = self.bytes[cursor];
                if let Some(q) = quote {
                    if b == q {
                        quote = None;
                    }
                } else if b == b'"' || b == b'\'' {
                    quote = Some(b);
                } else if b == b'>' {
                    end = Some(cursor);
                    break;
                }
                cursor += 1;
            }

            let Some(gt_pos) = end else {
                self.pos = self.bytes.len();
                return None;
            };

            let mut attrs_end = gt_pos;
            let mut self_closing = false;
            if !closing {
                let trimmed_end = self.xml[attrs_start..attrs_end].trim_end();
                if let Some(stripped) = trimmed_end.strip_suffix('/') {
                    self_closing = true;
                    attrs_end = attrs_start + stripped.len();
                }
            }

            self.pos = gt_pos + 1;
            return Some(TagToken {
                name,
                closing,
                self_closing,
                attrs_raw: &self.xml[attrs_start..attrs_end],
            });
        }

        None
    }
}

fn visit_attributes<'a>(raw: &'a str, mut on_attr: impl FnMut(&'a str, &'a str)) {
    let bytes = raw.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let key_start = i;
        while i < bytes.len() && is_attr_name_byte(bytes[i]) {
            i += 1;
        }
        if i == key_start {
            i += 1;
            continue;
        }
        let key = &raw[key_start..i];
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            continue;
        }
        i += 1;
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let quote = bytes[i];
        if quote != b'"' && quote != b'\'' {
            continue;
        }
        i += 1;
        let val_start = i;
        while i < bytes.len() && bytes[i] != quote {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        on_attr(key, &raw[val_start..i]);
        i += 1;
    }
}

#[allow(clippy::struct_excessive_bools)]
#[derive(Default)]
struct RawNodeAttrs<'a> {
    bounds: Option<&'a str>,
    package: Option<&'a str>,
    class: Option<&'a str>,
    resource_id: Option<&'a str>,
    text: Option<&'a str>,
    content_desc: Option<&'a str>,
    drawing_order: Option<&'a str>,
    clickable: bool,
    focusable: bool,
    checkable: bool,
    scrollable: bool,
    long_clickable: bool,
    focused: bool,
    enabled: bool,
    checked: bool,
    selected: bool,
    password: bool,
}

impl<'a> RawNodeAttrs<'a> {
    fn parse(raw: &'a str) -> Self {
        let mut attrs = Self::default();
        visit_attributes(raw, |key, val| match key {
            "bounds" => attrs.bounds = Some(val),
            "package" => attrs.package = Some(val),
            "class" => attrs.class = Some(val),
            "resource-id" => attrs.resource_id = Some(val),
            "text" => attrs.text = Some(val),
            "content-desc" => attrs.content_desc = Some(val),
            "drawing-order" => attrs.drawing_order = Some(val),
            "clickable" => attrs.clickable = val == "true",
            "focusable" => attrs.focusable = val == "true",
            "checkable" => attrs.checkable = val == "true",
            "scrollable" => attrs.scrollable = val == "true",
            "long-clickable" => attrs.long_clickable = val == "true",
            "focused" => attrs.focused = val == "true",
            "enabled" => attrs.enabled = val == "true",
            "checked" => attrs.checked = val == "true",
            "selected" => attrs.selected = val == "true",
            "password" => attrs.password = val == "true",
            _ => {}
        });
        attrs
    }
}

fn decode_non_empty(raw: Option<&str>) -> Option<String> {
    let val = raw?;
    if val.is_empty() {
        return None;
    }
    let decoded = unescape_xml(val);
    (!decoded.is_empty()).then_some(decoded)
}

fn parse_rotation_attr(attrs_raw: &str) -> Option<u32> {
    let mut found = None;
    visit_attributes(attrs_raw, |key, val| {
        if key == "rotation" {
            found = unescape_xml(val).parse::<u32>().ok();
        }
    });
    found
}

/// Extracts the display rotation (`0..=3`) reported on `<hierarchy rotation="...">`.
#[must_use]
pub fn uiautomator_rotation(xml: &str) -> u32 {
    for token in TagScanner::new(xml) {
        if token.name == "hierarchy" && !token.closing {
            return parse_rotation_attr(token.attrs_raw).unwrap_or(0);
        }
    }
    0
}

#[derive(Default)]
struct WindowInfo<'a> {
    parent: Option<usize>,
    default_display: bool,
    active: bool,
    application: bool,
    layer: i64,
    package: Option<&'a str>,
}

impl<'a> WindowInfo<'a> {
    fn parse(raw: &'a str, parent: Option<usize>, default_display: bool) -> Self {
        let mut window = Self {
            parent,
            default_display,
            ..Self::default()
        };
        visit_attributes(raw, |key, val| match key {
            "active" => window.active = val == "true",
            "type" => window.application = val == "TYPE_APPLICATION",
            "layer" => window.layer = val.parse().unwrap_or(0),
            _ => {}
        });
        window
    }
}

fn display_is_default(attrs_raw: &str) -> bool {
    let mut is_default = false;
    visit_attributes(attrs_raw, |key, val| {
        if key == "id" {
            is_default = val == "0";
        }
    });
    is_default
}

/// Only a divider on display 0 establishes split screen. Use the window frame,
/// since child nodes can extend across the divider and popups can be nested.
pub(crate) fn active_split_pane(xml: &str) -> Result<Option<Bounds>, &'static str> {
    if !xml.contains("TYPE_SPLIT_SCREEN_DIVIDER") {
        return Ok(None);
    }
    let mut primary = false;
    let mut depth = 0_usize;
    let mut split = false;
    let mut active = Vec::new();
    for tag in TagScanner::new(xml) {
        match tag.name {
            "display" => {
                primary = !tag.closing && !tag.self_closing && display_is_default(tag.attrs_raw);
                depth = 0;
            }
            "window" if primary && tag.closing => depth = depth.saturating_sub(1),
            "window" if primary => {
                if depth == 0 {
                    let mut kind = "";
                    let mut focused = false;
                    let mut bounds = None;
                    visit_attributes(tag.attrs_raw, |key, value| match key {
                        "type" => kind = value,
                        "active" => focused = value == "true",
                        "bounds" => bounds = parse_bounds(value),
                        _ => {}
                    });
                    split |= kind == "TYPE_SPLIT_SCREEN_DIVIDER";
                    if focused && kind == "TYPE_APPLICATION" {
                        active.push(bounds);
                    }
                }
                if !tag.self_closing {
                    depth += 1;
                }
            }
            _ => {}
        }
    }
    match active.as_slice() {
        _ if !split => Ok(None),
        [Some(frame)] => Ok(Some(*frame)),
        _ => Err("split screen requires one active application window with bounds"),
    }
}

/// Selects the windows of a `uiautomator dump --windows` document to read, in document order:
/// the active window on the default display and, when it is an application window, its own
/// popups such as an open menu.
///
/// Android lists a popup by itself and again nested in its parent window, before the parent's own
/// hierarchy. Only the nested copy proves which window owns it, so the other copy is left out, as
/// are non-default displays, the status bar, the keyboard, and other windows of the same app.
///
/// Returns `None` for a plain dump, which has no `<window>` elements.
fn select_windows(xml: &str) -> Option<Vec<bool>> {
    let mut windows: Vec<WindowInfo<'_>> = Vec::new();
    let mut open: Vec<usize> = Vec::new();
    let mut display_stack: Vec<bool> = Vec::new();
    for token in TagScanner::new(xml) {
        match token.name {
            "display" if token.closing => {
                display_stack.pop();
            }
            "display" if !token.self_closing => {
                display_stack.push(display_is_default(token.attrs_raw));
            }
            "window" if token.closing => {
                open.pop();
            }
            "window" => {
                let default_display = display_stack.iter().all(|&is_default| is_default);
                windows.push(WindowInfo::parse(
                    token.attrs_raw,
                    open.last().copied(),
                    default_display,
                ));
                if !token.self_closing {
                    open.push(windows.len() - 1);
                }
            }
            "node" if !token.closing => {
                let current = open.last().map(|&index| &mut windows[index]);
                if let Some(window) = current.filter(|w| w.package.is_none()) {
                    window.package = RawNodeAttrs::parse(token.attrs_raw)
                        .package
                        .filter(|package| !package.is_empty());
                }
            }
            _ => {}
        }
    }
    if windows.is_empty() {
        return None;
    }
    let mut selected = vec![false; windows.len()];
    if let Some(active) = windows
        .iter()
        .position(|w| w.default_display && w.active && w.package.is_some())
    {
        selected[active] = true;
        if windows[active].application {
            for (index, window) in windows.iter().enumerate() {
                if window.default_display
                    && window.parent == Some(active)
                    && window.application
                    && window.layer > windows[active].layer
                    && window.package == windows[active].package
                {
                    selected[index] = true;
                }
            }
        }
    }
    Some(selected)
}

/// Whether a `uiautomator dump --windows` document includes an active window with content.
pub(crate) fn has_active_window(xml: &str) -> bool {
    select_windows(xml).is_some_and(|selected| selected.contains(&true))
}

fn resolve_dominant_package(
    counts: &HashMap<String, usize>,
    order: Vec<String>,
    system_ui_count: usize,
) -> Option<String> {
    let mut best: Option<String> = None;
    let mut best_count = 0usize;
    for pkg in order {
        if let Some(&count) = counts.get(&pkg) {
            if count > best_count {
                best = Some(pkg);
                best_count = count;
            }
        }
    }
    best.or_else(|| (system_ui_count > 0).then(|| "com.android.systemui".to_string()))
}

fn record_package(
    raw_pkg: Option<&str>,
    counts: &mut HashMap<String, usize>,
    order: &mut Vec<String>,
    system_ui_count: &mut usize,
) {
    let Some(raw) = raw_pkg else {
        return;
    };
    let decoded = unescape_xml(raw);
    let pkg = decoded.trim();
    if pkg.is_empty() || pkg == "android" {
        return;
    }
    if pkg == "com.android.systemui" {
        *system_ui_count += 1;
        return;
    }
    if let Some(count) = counts.get_mut(pkg) {
        *count += 1;
    } else {
        let owned = pkg.to_string();
        order.push(owned.clone());
        counts.insert(owned, 1);
    }
}

fn build_structured_node(
    index: usize,
    attrs: &RawNodeAttrs<'_>,
    bounds: Bounds,
    depth: usize,
    visible: u32,
    parent_kept: bool,
) -> StructuredNode {
    let password = attrs.password;
    let drawing_order = if parent_kept {
        attrs
            .drawing_order
            .and_then(|raw| unescape_xml(raw).parse::<u32>().ok())
            .filter(|&order_val| order_val > 0)
    } else {
        None
    };
    let class_name = decode_non_empty(attrs.class).unwrap_or_else(|| "unknown".to_string());

    StructuredNode {
        stable_id: format!("node_{index:03}"),
        class_name,
        resource_id: decode_non_empty(attrs.resource_id),
        text: if password {
            None
        } else {
            decode_non_empty(attrs.text)
        },
        content_desc: if password {
            None
        } else {
            decode_non_empty(attrs.content_desc)
        },
        bounds,
        depth,
        visibility_pct: f64::from(visible),
        flags: NodeFlags {
            clickable: attrs.clickable,
            focusable: attrs.focusable,
            checkable: attrs.checkable,
            scrollable: attrs.scrollable,
            long_clickable: attrs.long_clickable,
            focused: attrs.focused,
            enabled: attrs.enabled,
            checked: Some(attrs.checked),
            selected: Some(attrs.selected),
            password: password.then_some(true),
        },
        drawing_order,
        ..StructuredNode::default()
    }
}

/// Names every unnamed control in a flat, pre-order node list, such as the capture of the
/// on-device helper. A subtree is the run of deeper nodes after its root. The list has no closing
/// tags, so text of a left-out neighbor can look like a child. The bounds check rejects it unless it
/// lies inside the control.
pub fn recover_control_names(nodes: &mut [StructuredNode], screen: Option<ScreenSize>) {
    let mut spans = Vec::with_capacity(nodes.len());
    for start in 0..nodes.len() {
        let depth = nodes[start].depth;
        let len = nodes[start + 1..]
            .iter()
            .take_while(|node| node.depth > depth)
            .count();
        let parent_scope = if depth == 0 {
            Some(0)
        } else {
            nodes[..start]
                .iter()
                .rposition(|node| node.depth < depth)
                .filter(|&parent| nodes[parent].depth + 1 == depth)
                .map(|parent| parent + 1)
        };
        spans.push(NodeSpan {
            parent_scope,
            own_scope: start + 1,
            subtree_end: start + 1 + len,
        });
        recover_control_name(&mut nodes[start..=start + len], screen);
    }
    recover_sibling_names(nodes, &spans, screen);
}

#[derive(Clone, Copy)]
struct NodeSpan {
    parent_scope: Option<usize>,
    own_scope: usize,
    subtree_end: usize,
}

fn is_readable(text: &str) -> bool {
    text.chars().any(|c| c != '\u{fffc}' && !c.is_whitespace())
}

fn is_control_eligible(control: &StructuredNode, screen: Option<ScreenSize>) -> bool {
    control.flags.clickable
        && control.flags.enabled
        && !control.flags.scrollable
        && control.text.is_none()
        && control.content_desc.is_none()
        && control.class_name.starts_with("android.")
        && control.flags.password != Some(true)
        && !lusor_format::is_editable(control)
        && !is_page_container(control, screen)
}

fn has_state_conflict(control: &StructuredNode, candidate: &StructuredNode) -> bool {
    candidate.flags.focused
        || (candidate.flags.checked == Some(true) && control.flags.checked != Some(true))
        || (candidate.flags.selected == Some(true) && control.flags.selected != Some(true))
}

fn has_disqualifying_descendant(nodes: &[StructuredNode]) -> bool {
    nodes.iter().any(|node| {
        node.flags.scrollable
            || lusor_format::is_actionable(node)
            || lusor_format::is_editable(node)
            || node.flags.password == Some(true)
    })
}

/// Names an unnamed clickable control from the text inside it.
///
/// `subtree` is the control followed by all its descendants. Text that belongs to another
/// control in it, to an editable or password field, or to an omitted wrapper is never used.
/// As in `phone map`, a child with a title ID wins, then the first text.
fn recover_control_name(subtree: &mut [StructuredNode], screen: Option<ScreenSize>) {
    let Some((control, inside)) = subtree.split_first_mut() else {
        return;
    };
    if !is_control_eligible(control, screen) || inside.iter().any(|node| node.flags.scrollable) {
        return;
    }

    let mut title: Option<&str> = None;
    let mut first: Option<&str> = None;
    let mut image: Option<&str> = None;
    let mut other_desc: Option<&str> = None;
    let mut path = vec![control.depth];
    let mut skipped: Option<usize> = None;
    for node in &*inside {
        if skipped.is_some_and(|depth| node.depth > depth) {
            continue;
        }
        skipped = None;
        path.retain(|&depth| depth < node.depth);
        // A gap in depth means that the real parent was left out of the capture.
        let orphan = path.last().is_none_or(|&depth| depth + 1 != node.depth);
        if orphan
            || lusor_format::is_actionable(node)
            || lusor_format::is_editable(node)
            || node.flags.password == Some(true)
        {
            skipped = Some(node.depth);
            continue;
        }
        path.push(node.depth);
        // A focused, checked or selected child keeps its own line and state.
        if has_state_conflict(control, node) || !bounds_contain(control.bounds, node.bounds) {
            continue;
        }
        let desc = node.content_desc.as_deref().filter(|s| is_readable(s));
        match node.class_name.as_str() {
            "android.widget.TextView" => {
                let Some(text) = node.text.as_deref().filter(|s| is_readable(s)).or(desc) else {
                    continue;
                };
                if title.is_none() && has_title_id(node) {
                    title = Some(text);
                }
                first = first.or(Some(text));
            }
            "android.widget.ImageView" => {
                image = image.or_else(|| node.text.as_deref().filter(|s| is_readable(s)).or(desc));
            }
            _ => {
                other_desc = other_desc.or(desc);
            }
        }
    }

    let name = title
        .or(first)
        .or(image)
        .or(other_desc)
        .map(ToString::to_string);
    control.text = name;
}

/// Names unnamed clickable overlay controls that have no descendant label by checking
/// identical-bounds non-actionable sibling label nodes under the same parent.
fn recover_sibling_names(
    nodes: &mut [StructuredNode],
    spans: &[NodeSpan],
    screen: Option<ScreenSize>,
) {
    let eligible: Vec<usize> = (0..nodes.len())
        .filter(|&i| {
            spans[i].parent_scope.is_some()
                && is_control_eligible(&nodes[i], screen)
                && !has_disqualifying_descendant(&nodes[i + 1..spans[i].subtree_end])
        })
        .collect();
    if eligible.is_empty() {
        return;
    }

    let mut siblings_by_parent: HashMap<usize, Vec<usize>> = HashMap::new();
    for (idx, span) in spans.iter().enumerate() {
        if let Some(parent_scope) = span.parent_scope {
            siblings_by_parent
                .entry(parent_scope)
                .or_default()
                .push(idx);
        }
    }

    let recovered: Vec<(usize, String)> = eligible
        .into_iter()
        .filter_map(|control_idx| {
            let parent_scope = spans[control_idx].parent_scope?;
            let siblings = siblings_by_parent.get(&parent_scope)?;
            find_sibling_overlay_name(nodes, spans, control_idx, siblings)
                .map(|name| (control_idx, name.to_string()))
        })
        .collect();

    for (control_idx, name) in recovered {
        nodes[control_idx].text = Some(name);
    }
}

fn find_sibling_overlay_name<'a>(
    nodes: &'a [StructuredNode],
    spans: &[NodeSpan],
    control_idx: usize,
    siblings: &[usize],
) -> Option<&'a str> {
    let control = &nodes[control_idx];
    let mut title: Option<&str> = None;
    let mut first: Option<&str> = None;
    let mut image: Option<&str> = None;

    for &sib_idx in siblings {
        if sib_idx == control_idx {
            continue;
        }
        let sib = &nodes[sib_idx];
        if sib.bounds != control.bounds
            || lusor_format::is_actionable(sib)
            || lusor_format::is_editable(sib)
            || sib.flags.password == Some(true)
            || has_state_conflict(control, sib)
        {
            continue;
        }
        let sib_end = spans[sib_idx].subtree_end;
        if has_disqualifying_descendant(&nodes[sib_idx + 1..sib_end]) {
            continue;
        }
        match sib.class_name.as_str() {
            "android.widget.TextView" => {
                if let Some(text) = readable_text_or_desc(sib) {
                    if title.is_none() && has_title_id(sib) {
                        title = Some(text);
                    }
                    first = first.or(Some(text));
                }
            }
            "android.view.View" => {
                if let Some(desc) = sib.content_desc.as_deref().filter(|s| is_readable(s)) {
                    first = first.or(Some(desc));
                } else {
                    collect_sibling_view_child_label(
                        nodes, spans, control, sib_idx, &mut title, &mut first,
                    );
                }
            }
            "android.widget.ImageView" => {
                image = image.or_else(|| sib.content_desc.as_deref().filter(|s| is_readable(s)));
            }
            _ => {}
        }
    }

    title.or(first).or(image)
}

fn readable_text_or_desc(node: &StructuredNode) -> Option<&str> {
    let desc = node.content_desc.as_deref().filter(|s| is_readable(s));
    node.text.as_deref().filter(|s| is_readable(s)).or(desc)
}

fn collect_sibling_view_child_label<'a>(
    nodes: &'a [StructuredNode],
    spans: &[NodeSpan],
    control: &StructuredNode,
    sib_idx: usize,
    title: &mut Option<&'a str>,
    first: &mut Option<&'a str>,
) {
    let sib = &nodes[sib_idx];
    let sib_scope = spans[sib_idx].own_scope;
    for child_idx in (sib_idx + 1)..spans[sib_idx].subtree_end {
        if spans[child_idx].parent_scope != Some(sib_scope) {
            continue;
        }
        let child = &nodes[child_idx];
        if child.class_name != "android.widget.TextView"
            || has_state_conflict(control, child)
            || !bounds_contain(sib.bounds, child.bounds)
        {
            continue;
        }
        let Some(text) = readable_text_or_desc(child) else {
            continue;
        };
        if title.is_none() && has_title_id(child) {
            *title = Some(text);
        }
        *first = first.or(Some(text));
    }
}

fn has_title_id(node: &StructuredNode) -> bool {
    node.resource_id.as_deref().is_some_and(|id| {
        let lower = id.to_ascii_lowercase();
        lower.ends_with("/title") || lower.ends_with("_title")
    })
}

/// Lists and pages are not rows. Same classes and 55% height limit as in `phone map`.
fn is_page_container(node: &StructuredNode, screen: Option<ScreenSize>) -> bool {
    let class = node.class_name.to_ascii_lowercase();
    let height = i64::from(node.bounds.bottom) - i64::from(node.bounds.top);
    [
        "scrollview",
        "recyclerview",
        "listview",
        "gridview",
        "viewpager",
        "webview",
    ]
    .iter()
    .any(|name| class.contains(name))
        || screen.is_some_and(|size| height * 100 >= i64::from(size.height.max(1)) * 55)
}

const fn bounds_contain(outer: Bounds, inner: Bounds) -> bool {
    inner.left >= outer.left
        && inner.top >= outer.top
        && inner.right <= outer.right
        && inner.bottom <= outer.bottom
}

struct ScopeTracker {
    spans: Vec<NodeSpan>,
    scopes: Vec<usize>,
    next_scope: usize,
}

impl ScopeTracker {
    const fn new() -> Self {
        Self {
            spans: Vec::new(),
            scopes: Vec::new(),
            next_scope: 1,
        }
    }

    fn alloc_scope(&mut self) -> usize {
        let scope = self.next_scope;
        self.next_scope += 1;
        scope
    }

    fn on_hierarchy(&mut self, token: &TagToken<'_>) {
        if token.closing {
            self.scopes.pop();
        } else if !token.self_closing {
            let scope = self.alloc_scope();
            self.scopes.push(scope);
        }
    }

    fn record_node(&mut self, own_scope: usize, subtree_end: usize) {
        self.spans.push(NodeSpan {
            parent_scope: Some(self.scopes.last().copied().unwrap_or(0)),
            own_scope,
            subtree_end,
        });
    }
    fn on_node_close(
        &mut self,
        index: Option<usize>,
        nodes: &mut [StructuredNode],
        screen: ScreenSize,
        recover_names: bool,
    ) {
        self.scopes.pop();
        if let Some(idx) = index {
            self.spans[idx].subtree_end = nodes.len();
            if recover_names {
                recover_control_name(&mut nodes[idx..], Some(screen));
            }
        }
    }
}

fn build_flat_spans(nodes: &[StructuredNode]) -> Vec<NodeSpan> {
    let mut spans: Vec<NodeSpan> = Vec::with_capacity(nodes.len());
    let mut stack: Vec<usize> = Vec::new();
    for (idx, node) in nodes.iter().enumerate() {
        while let Some(&top) = stack.last() {
            if nodes[top].depth >= node.depth {
                spans[top].subtree_end = idx;
                stack.pop();
            } else {
                break;
            }
        }
        let parent_scope = if node.depth == 0 {
            Some(0)
        } else {
            stack
                .last()
                .copied()
                .filter(|&parent| nodes[parent].depth + 1 == node.depth)
                .map(|parent| parent + 1)
        };
        spans.push(NodeSpan {
            parent_scope,
            own_scope: idx + 1,
            subtree_end: nodes.len(),
        });
        stack.push(idx);
    }
    spans
}

fn reorder_intervals_by_key<K: Ord + Copy>(
    intervals: &mut [(usize, usize)],
    mut key_of: impl FnMut(usize) -> Option<K>,
) -> bool {
    if intervals.len() < 2 {
        return false;
    }
    let mut keyed_slots: Vec<(usize, K)> = Vec::new();
    let mut prev_key: Option<K> = None;
    let mut needs_sort = false;

    for (slot, &(node_idx, _)) in intervals.iter().enumerate() {
        let Some(key) = key_of(node_idx) else {
            continue;
        };
        if let Some(prev) = prev_key {
            if key < prev {
                needs_sort = true;
            }
        }
        prev_key = Some(key);
        keyed_slots.push((slot, key));
    }

    if !needs_sort {
        return false;
    }

    let mut sorted: Vec<(K, usize, (usize, usize))> = keyed_slots
        .iter()
        .enumerate()
        .map(|(rank, &(slot, key))| (key, rank, intervals[slot]))
        .collect();
    sorted.sort_by_key(|&(key, rank, _)| (key, rank));

    for ((slot, _), (_, _, interval)) in keyed_slots.into_iter().zip(sorted) {
        intervals[slot] = interval;
    }
    true
}

fn paint_order_permutation_with_spans(
    nodes: &[StructuredNode],
    spans: &[NodeSpan],
    window_layers: Option<&[Option<i64>]>,
) -> Option<Vec<usize>> {
    let has_positive_drawing_order = nodes
        .iter()
        .any(|node| node.drawing_order.is_some_and(|order| order > 0));
    let layers = window_layers.filter(|l| l.len() == nodes.len() && l.iter().any(Option::is_some));
    if nodes.len() < 2
        || nodes.len() != spans.len()
        || (!has_positive_drawing_order && layers.is_none())
    {
        return None;
    }

    let mut reordered = false;
    let mut roots: Vec<(usize, usize)> = Vec::new();
    let mut cursor = 0usize;
    while cursor < nodes.len() {
        let root_end = spans[cursor].subtree_end.clamp(cursor + 1, nodes.len());
        roots.push((cursor, root_end));
        cursor = root_end;
    }
    if let Some(layers) = layers {
        if reorder_intervals_by_key(&mut roots, |idx| layers.get(idx).copied().flatten()) {
            reordered = true;
        }
    }

    let mut perm: Vec<usize> = Vec::with_capacity(nodes.len());
    let mut stack: Vec<(usize, usize)> = Vec::with_capacity(roots.len());
    stack.extend(roots.into_iter().rev());
    let mut children: Vec<(usize, usize)> = Vec::new();

    while let Some((node_idx, end)) = stack.pop() {
        perm.push(node_idx);
        let mut child_cursor = node_idx + 1;
        if child_cursor >= end {
            continue;
        }
        children.clear();
        while child_cursor < end {
            let child_end = spans[child_cursor].subtree_end.clamp(child_cursor + 1, end);
            children.push((child_cursor, child_end));
            child_cursor = child_end;
        }
        let parent_scope = spans[node_idx].own_scope;
        if reorder_intervals_by_key(&mut children, |idx| {
            (spans[idx].parent_scope == Some(parent_scope))
                .then(|| nodes[idx].drawing_order.filter(|&order| order > 0))
                .flatten()
        }) {
            reordered = true;
        }
        stack.extend(children.iter().rev().copied());
    }

    reordered.then_some(perm)
}

/// Computes a paint-order permutation for flat preorder Android [`StructuredNode`] lists.
///
/// Direct sibling subtrees that carry positive `drawing_order` values are stably ordered in
/// ascending draw order (preserving original order for equal or unset/zero values). When
/// `window_layers` is provided, depth-0 root subtrees with layer metadata are also stably ordered
/// in ascending layer order. Returns `None` when the input is already in paint order.
#[must_use]
pub fn paint_order_permutation_for_flat_nodes(
    nodes: &[StructuredNode],
    window_layers: Option<&[Option<i64>]>,
) -> Option<Vec<usize>> {
    let has_positive_drawing_order = nodes
        .iter()
        .any(|node| node.drawing_order.is_some_and(|order| order > 0));
    let has_window_layers = window_layers
        .is_some_and(|layers| layers.len() == nodes.len() && layers.iter().any(Option::is_some));
    if nodes.len() < 2 || (!has_positive_drawing_order && !has_window_layers) {
        return None;
    }
    let spans = build_flat_spans(nodes);
    paint_order_permutation_with_spans(nodes, &spans, window_layers)
}

/// Reorders `items` in place according to a source-index permutation returned by
/// [`paint_order_permutation_for_flat_nodes`]. No-op if `perm` is not a valid bijection.
pub fn apply_paint_order_permutation<T>(items: &mut Vec<T>, perm: &[usize]) {
    if items.len() != perm.len() {
        return;
    }
    let mut seen = vec![false; perm.len()];
    for &src in perm {
        let Some(slot) = seen.get_mut(src) else {
            return;
        };
        if *slot {
            return;
        }
        *slot = true;
    }
    let mut slots: Vec<Option<T>> = items.drain(..).map(Some).collect();
    items.reserve(perm.len());
    for &src in perm {
        if let Some(item) = slots.get_mut(src).and_then(Option::take) {
            items.push(item);
        }
    }
}

const fn rotated_screen(screen_input: Option<ScreenSize>, rotation: u32) -> Option<ScreenSize> {
    match screen_input {
        Some(size) if rotation % 2 == 1 => Some(ScreenSize::new(size.height, size.width)),
        other => other,
    }
}

fn handle_window_token(
    token: &TagToken<'_>,
    selected_windows: Option<&[bool]>,
    window_index: &mut usize,
    open_windows: &mut Vec<bool>,
) {
    if token.closing {
        open_windows.pop();
        return;
    }
    if !token.self_closing {
        let keep = selected_windows
            .and_then(|selected| selected.get(*window_index))
            .copied()
            .unwrap_or(false);
        open_windows.push(keep);
    }
    *window_index += 1;
}

struct NodeCollector<'a> {
    nodes: Vec<StructuredNode>,
    tracker: ScopeTracker,
    // Keep omitted ancestors on the stack so a visible grandchild cannot become a child.
    parents: Vec<Option<usize>>,
    raw_elements: Option<&'a mut Vec<InteractElement>>,
}

impl<'a> NodeCollector<'a> {
    const fn new(raw_elements: Option<&'a mut Vec<InteractElement>>) -> Self {
        Self {
            nodes: Vec::new(),
            tracker: ScopeTracker::new(),
            parents: Vec::new(),
            raw_elements,
        }
    }

    fn close_node(&mut self, effective: ScreenSize) {
        if let Some(popped) = self.parents.pop() {
            self.tracker.on_node_close(
                popped,
                &mut self.nodes,
                effective,
                self.raw_elements.is_some(),
            );
        }
    }

    fn push_node(
        &mut self,
        attrs: &RawNodeAttrs<'_>,
        bounds: Option<Bounds>,
        visible: u32,
        self_closing: bool,
    ) {
        let own_scope = self.tracker.alloc_scope();
        let index = bounds.map(|bounds| {
            let idx = self.nodes.len();
            let node = build_structured_node(
                idx + 1,
                attrs,
                bounds,
                self.parents.len(),
                visible,
                self.parents.last().is_some_and(Option::is_some),
            );
            if let Some(elements) = &mut self.raw_elements {
                elements.push(InteractElement::from_structured_node(&node));
            }
            self.tracker.record_node(own_scope, idx + 1);
            self.nodes.push(node);
            idx
        });
        if !self_closing {
            self.parents.push(index);
            self.tracker.scopes.push(own_scope);
        }
    }

    fn finish(mut self, effective: ScreenSize) -> Vec<StructuredNode> {
        let recover_names = self.raw_elements.is_some();
        while let Some(popped) = self.parents.pop() {
            self.tracker
                .on_node_close(popped, &mut self.nodes, effective, recover_names);
        }
        if recover_names {
            recover_sibling_names(&mut self.nodes, &self.tracker.spans, Some(effective));
        }
        if let Some(perm) =
            paint_order_permutation_with_spans(&self.nodes, &self.tracker.spans, None)
        {
            apply_paint_order_permutation(&mut self.nodes, &perm);
            for (idx, node) in self.nodes.iter_mut().enumerate() {
                node.stable_id = format!("node_{:03}", idx + 1);
            }
            if let Some(elements) = self.raw_elements {
                apply_paint_order_permutation(elements, &perm);
            }
        }
        self.nodes
    }
}

fn parse_uiautomator_internal(
    xml: &str,
    screen_input: Option<ScreenSize>,
    apply_rotation: bool,
    collect_nodes: bool,
    collect_packages: bool,
    raw_elements: Option<&mut Vec<InteractElement>>,
) -> ParsedHierarchy {
    let screen_input = screen_input.filter(|s| s.width > 0 && s.height > 0);
    let mut rotation = 0u32;
    let mut saw_hierarchy = false;
    let mut screen = screen_input;
    let mut effective = screen.unwrap_or(ScreenSize::new(u32::MAX, u32::MAX));

    let mut collector = NodeCollector::new(raw_elements);
    let mut counts: HashMap<String, usize> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut system_ui_count = 0usize;
    let selected_windows = select_windows(xml);
    let mut window_index = 0usize;
    let mut open_windows: Vec<bool> = Vec::new();

    for token in TagScanner::new(xml) {
        if token.name == "display" {
            continue;
        }
        if token.name == "window" {
            handle_window_token(
                &token,
                selected_windows.as_deref(),
                &mut window_index,
                &mut open_windows,
            );
            continue;
        }
        if open_windows.last() == Some(&false) {
            continue;
        }

        if token.name == "hierarchy" {
            if collect_nodes {
                collector.tracker.on_hierarchy(&token);
            }
            if apply_rotation && !token.closing && !saw_hierarchy {
                saw_hierarchy = true;
                rotation = parse_rotation_attr(token.attrs_raw).unwrap_or(0);
                screen = rotated_screen(screen_input, rotation);
                effective = screen.unwrap_or(ScreenSize::new(u32::MAX, u32::MAX));
            }
            continue;
        }

        if token.closing {
            if collect_nodes {
                collector.close_node(effective);
            }
            continue;
        }

        let attrs = RawNodeAttrs::parse(token.attrs_raw);
        let bounds = attrs
            .bounds
            .and_then(|raw| parse_bounds(&unescape_xml(raw)));
        let visible = bounds.map_or(0, |b| visibility_pct(b, effective));
        let visible_bounds = bounds.filter(|_| visible > 0);
        if collect_packages && visible_bounds.is_some() {
            record_package(attrs.package, &mut counts, &mut order, &mut system_ui_count);
        }
        if collect_nodes {
            collector.push_node(&attrs, visible_bounds, visible, token.self_closing);
        }
    }

    let nodes = if collect_nodes {
        collector.finish(effective)
    } else {
        Vec::new()
    };

    ParsedHierarchy {
        nodes,
        package_name: if collect_packages {
            resolve_dominant_package(&counts, order, system_ui_count)
        } else {
            None
        },
        rotation,
        screen,
    }
}

/// Parses an Android `uiautomator` XML hierarchy in a single pass, extracting rotation,
/// rotated screen size, visible [`StructuredNode`] items, and the dominant foreground package.
#[must_use]
pub fn parse_uiautomator_hierarchy(
    xml: &str,
    physical_screen: Option<ScreenSize>,
) -> ParsedHierarchy {
    parse_uiautomator_internal(xml, physical_screen, true, true, true, None)
}

/// Build one Android snapshot. Capture raw elements before naming wrappers
/// in the display tree so selectors still match exactly the original nodes.
#[must_use]
pub fn parse_uiautomator_snapshot(xml: &str, physical_screen: Option<ScreenSize>) -> RawScreen {
    let mut elements = Vec::new();
    let parsed =
        parse_uiautomator_internal(xml, physical_screen, true, true, true, Some(&mut elements));
    let formatted = format_elements(&parsed.nodes, &FormatOptions::default());
    RawScreen {
        size: parsed.screen,
        app: parsed.package_name,
        elements,
        formatted: Some(formatted.elements),
    }
}

/// Infers the dominant visible Android package name from a `uiautomator` XML dump.
#[must_use]
pub fn uiautomator_package(xml: &str, screen: ScreenSize) -> Option<String> {
    parse_uiautomator_internal(xml, Some(screen), false, false, true, None).package_name
}

/// Parses an Android `uiautomator` XML hierarchy into visible [`StructuredNode`] items.
#[must_use]
pub fn parse_uiautomator_xml(xml: &str, screen: ScreenSize) -> Vec<StructuredNode> {
    parse_uiautomator_internal(xml, Some(screen), false, true, false, None).nodes
}

#[cfg(test)]
mod tests {
    use super::*;
    use lusor_format::{format_elements, FormatOptions, Verbosity};

    #[test]
    fn parses_nested_layouts_and_formats_via_lusor_format() {
        let xml = r#"<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.android.settings" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]">
    <node index="0" text="Wi-Fi" resource-id="com.android.settings:id/title" class="android.widget.TextView" package="com.android.settings" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[48,200][1032,320]" />
    <node index="1" text="Offscreen" resource-id="com.android.settings:id/hidden" class="android.widget.TextView" package="com.android.settings" content-desc="" clickable="true" enabled="true" bounds="[0,2500][1080,2600]" />
  </node>
</hierarchy>"#;

        let screen = ScreenSize::new(1080, 2400);
        let parsed = parse_uiautomator_hierarchy(xml, Some(screen));
        assert_eq!(parsed.rotation, 0);
        assert_eq!(parsed.screen, Some(screen));
        assert_eq!(parsed.package_name.as_deref(), Some("com.android.settings"));
        assert_eq!(parsed.nodes.len(), 2);
        assert_eq!(parsed.nodes, parse_uiautomator_xml(xml, screen));

        assert_eq!(parsed.nodes[0].stable_id, "node_001");
        assert_eq!(parsed.nodes[0].depth, 0);
        assert_eq!(parsed.nodes[1].stable_id, "node_002");
        assert_eq!(parsed.nodes[1].depth, 1);
        assert_eq!(parsed.nodes[1].text.as_deref(), Some("Wi-Fi"));
        assert_eq!(
            parsed.nodes[1].resource_id.as_deref(),
            Some("com.android.settings:id/title")
        );
        assert_eq!(
            parsed.nodes[1].visibility_pct.to_bits(),
            100.0_f64.to_bits()
        );
        assert_eq!(uiautomator_rotation(xml), 0);
        assert_eq!(
            uiautomator_package(xml, screen).as_deref(),
            Some("com.android.settings")
        );

        let formatted = format_elements(
            &parsed.nodes,
            &FormatOptions::new().with_verbosity(Verbosity::Compact),
        );
        assert_eq!(formatted.element_count, 1);
        assert_eq!(formatted.elements, "[1] TextView \"Wi-Fi\" @540,260");
    }

    #[test]
    fn single_pass_hierarchy_swaps_screen_on_odd_rotation() {
        let xml = r#"<hierarchy rotation="1">
  <node class="android.widget.Button" package="com.example.landscape" text="Landscape" clickable="true" enabled="true" bounds="[1800,100][2200,200]" />
</hierarchy>"#;
        let parsed = parse_uiautomator_hierarchy(xml, Some(ScreenSize::new(1080, 2400)));
        assert_eq!(parsed.rotation, 1);
        assert_eq!(parsed.screen, Some(ScreenSize::new(2400, 1080)));
        assert_eq!(parsed.nodes.len(), 1);
        assert_eq!(
            parsed.package_name.as_deref(),
            Some("com.example.landscape")
        );
    }

    #[test]
    fn parses_single_quoted_attributes_and_entities() {
        let xml = r"<hierarchy rotation='1'>
  <node class='android.widget.Button' text='Search &quot;Coffee&quot; &amp; Tea &apos;Hot&apos;' content-desc='Open &lt;Menu&gt; &#65;' clickable='true' enabled='true' bounds='[10,20][210,120]' />
</hierarchy>";

        let screen = ScreenSize::new(1080, 2400);
        assert_eq!(uiautomator_rotation(xml), 1);

        let nodes = parse_uiautomator_xml(xml, screen);
        assert_eq!(nodes.len(), 1);
        assert_eq!(
            nodes[0].text.as_deref(),
            Some("Search \"Coffee\" & Tea 'Hot'")
        );
        assert_eq!(nodes[0].content_desc.as_deref(), Some("Open <Menu> A"));
        assert_eq!(
            nodes[0].bounds,
            Bounds {
                left: 10,
                top: 20,
                right: 210,
                bottom: 120
            }
        );
    }

    #[test]
    fn parses_android_16_drawing_order_with_parent_guard() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" drawing-order="1" bounds="[0,0][1080,2400]">
    <node class="android.widget.Button" text="Bottom" drawing-order="2" clickable="true" enabled="true" bounds="[0,0][500,100]" />
    <node class="android.widget.Button" text="Top" drawing-order="5" clickable="true" enabled="true" bounds="[0,0][500,100]" />
    <node class="android.widget.Button" text="Zero" drawing-order="0" clickable="true" enabled="true" bounds="[0,100][500,200]" />
  </node>
  <node class="android.widget.FrameLayout" bounds="[0,0][0,0]">
    <node class="android.widget.Button" text="Orphan" drawing-order="3" clickable="true" enabled="true" bounds="[0,200][500,300]" />
  </node>
</hierarchy>"#;

        let nodes = parse_uiautomator_xml(xml, ScreenSize::new(1080, 2400));
        assert_eq!(nodes.len(), 5);
        assert_eq!(nodes[0].drawing_order, None);
        assert_eq!(nodes[1].drawing_order, Some(2));
        assert_eq!(nodes[2].drawing_order, Some(5));
        assert_eq!(nodes[3].drawing_order, None);
        assert_eq!(nodes[4].text.as_deref(), Some("Orphan"));
        assert_eq!(nodes[4].drawing_order, None);
    }

    #[test]
    fn parses_korean_hangul_text_and_numeric_entities() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.LinearLayout" package="com.example.kr" bounds="[0,0][1080,2400]">
    <node class="android.widget.TextView" package="com.example.kr" text="설정" content-desc="와이파이 연결" clickable="true" enabled="true" bounds="[40,100][540,220]" />
    <node class="android.widget.Button" package="com.example.kr" text="&#xD55C;&#xAE00; &#44160;&#49353;" clickable="true" enabled="true" bounds="[40,240][540,360]" />
  </node>
</hierarchy>"#;

        let nodes = parse_uiautomator_xml(xml, ScreenSize::new(1080, 2400));
        assert_eq!(nodes.len(), 3);
        assert_eq!(nodes[1].text.as_deref(), Some("설정"));
        assert_eq!(nodes[1].content_desc.as_deref(), Some("와이파이 연결"));
        assert_eq!(nodes[2].text.as_deref(), Some("한글 검색"));
    }

    #[test]
    fn redacts_password_nodes() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.EditText" text="s3cret" content-desc="PIN" password="true" clickable="true" focusable="true" enabled="true" bounds="[0,0][400,100]" />
</hierarchy>"#;

        let nodes = parse_uiautomator_xml(xml, ScreenSize::new(1080, 2400));
        assert_eq!(nodes.len(), 1);
        assert_eq!(nodes[0].text, None);
        assert_eq!(nodes[0].content_desc, None);
        assert_eq!(nodes[0].flags.password, Some(true));

        let el = crate::interact::InteractElement::from_structured_node(&nodes[0]);
        assert_eq!(el.text, None);
        assert_eq!(el.desc, None);
        assert_eq!(el.password, Some(true));
        assert_eq!(el.hint, None);
    }

    fn window_xml(attrs: &str, package: &str, text: &str) -> String {
        format!(
            r#"<window {attrs}><hierarchy rotation="0"><node class="android.widget.FrameLayout" package="{package}" enabled="true" bounds="[0,0][1080,2340]"><node class="android.widget.TextView" package="{package}" text="{text}" clickable="true" enabled="true" bounds="[48,200][528,320]" /></node></hierarchy></window>"#
        )
    }

    fn visible_texts(xml: &str) -> Vec<String> {
        parse_uiautomator_hierarchy(xml, Some(ScreenSize::new(1080, 2340)))
            .nodes
            .into_iter()
            .filter_map(|node| node.text)
            .collect()
    }

    const ACTIVE_APP: &str = r#"title="Maps" active="true" layer="1" type="TYPE_APPLICATION""#;

    /// Nests `child` in the active window before the window's own hierarchy, as Android 16 does.
    fn active_window_with(child: &str) -> String {
        window_xml(ACTIVE_APP, "com.example.maps", "Hours").replacen(
            "<hierarchy",
            &format!("{child}<hierarchy"),
            1,
        )
    }

    #[test]
    fn reads_open_menu_nested_in_active_window_once() {
        let menu = window_xml(
            r#"active="false" layer="2" type="TYPE_APPLICATION""#,
            "com.example.maps",
            "Friday",
        );
        let xml = format!(
            r#"<displays><display id="0">{menu}{}</display></displays>"#,
            active_window_with(&menu)
        );
        assert!(has_active_window(&xml));
        assert_eq!(visible_texts(&xml), ["Friday", "Hours"]);
        let parsed = parse_uiautomator_hierarchy(&xml, Some(ScreenSize::new(1080, 2340)));
        assert_eq!(parsed.package_name.as_deref(), Some("com.example.maps"));
        assert_eq!(parsed.nodes[2].depth, 0);
    }

    #[test]
    fn drops_nested_windows_that_are_not_menus_of_the_active_app() {
        let cases = [
            (
                r#"active="false" layer="4" type="TYPE_SYSTEM""#,
                "com.example.maps",
            ),
            (
                r#"active="false" layer="4" type="TYPE_APPLICATION""#,
                "com.example.other",
            ),
            (
                r#"active="false" layer="0" type="TYPE_APPLICATION""#,
                "com.example.maps",
            ),
        ];
        for (attrs, package) in cases {
            let child = window_xml(attrs, package, "Unwanted");
            let xml = format!(
                r#"<displays><display id="0">{}</display></displays>"#,
                active_window_with(&child)
            );
            assert_eq!(visible_texts(&xml), ["Hours"], "{attrs} {package}");
        }
    }

    #[test]
    fn drops_windows_beside_the_active_window() {
        for window_type in ["TYPE_APPLICATION", "TYPE_INPUT_METHOD"] {
            let xml = format!(
                r#"<displays><display id="0">{}{}</display></displays>"#,
                window_xml(
                    &format!(r#"active="false" layer="4" type="{window_type}""#),
                    "com.example.maps",
                    "Unwanted"
                ),
                window_xml(ACTIVE_APP, "com.example.maps", "Hours"),
            );
            assert_eq!(visible_texts(&xml), ["Hours"], "{window_type}");
        }
    }

    #[test]
    fn ignores_non_zero_displays_in_multi_window_dump() {
        let secondary_only = format!(
            r#"<displays><display id="1">{}</display></displays>"#,
            window_xml(ACTIVE_APP, "com.example.external", "External"),
        );
        assert!(!has_active_window(&secondary_only));
        assert!(visible_texts(&secondary_only).is_empty());

        let both_displays = format!(
            r#"<displays><display id="1">{}</display><display id="0">{}</display></displays>"#,
            window_xml(ACTIVE_APP, "com.example.external", "External"),
            window_xml(ACTIVE_APP, "com.example.maps", "Hours"),
        );
        assert!(has_active_window(&both_displays));
        assert_eq!(visible_texts(&both_displays), ["Hours"]);
    }

    #[test]
    fn selects_active_system_dialog_without_merging_nested_app_popups() {
        let nested_app = window_xml(
            r#"active="false" layer="5" type="TYPE_APPLICATION""#,
            "com.google.android.permissioncontroller",
            "NestedPopup",
        );
        let active_system = window_xml(
            r#"title="Permissions" active="true" layer="2" type="TYPE_SYSTEM""#,
            "com.google.android.permissioncontroller",
            "Allow",
        )
        .replacen("<hierarchy", &format!("{nested_app}<hierarchy"), 1);
        let xml = format!(r#"<displays><display id="0">{active_system}</display></displays>"#);

        assert!(has_active_window(&xml));
        assert_eq!(visible_texts(&xml), ["Allow"]);
    }

    #[test]
    fn recovers_sibling_overlay_labels_without_crossing_windows_or_overriding_descendants() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" bounds="[0,0][1080,2400]">
    <node class="android.view.View" content-desc="Filter" enabled="true" bounds="[45,256][169,380]" />
    <node class="android.widget.Button" clickable="true" enabled="true" bounds="[45,256][169,380]" />
    <node class="android.view.View" enabled="true" bounds="[180,256][394,380]">
      <node class="android.widget.TextView" text="Price" enabled="true" bounds="[225,298][309,339]" />
    </node>
    <node class="android.widget.Button" clickable="true" enabled="true" bounds="[180,256][394,380]" />
    <node class="android.widget.TextView" text="Sibling" enabled="true" bounds="[45,400][300,480]" />
    <node class="android.widget.Button" clickable="true" enabled="true" bounds="[45,400][300,480]">
      <node class="android.widget.TextView" text="OwnChild" enabled="true" bounds="[45,400][300,480]" />
    </node>
  </node>
</hierarchy>"#;
        let screen = Some(ScreenSize::new(1080, 2400));
        let snap = parse_uiautomator_snapshot(xml, screen);
        let formatted = snap.formatted.as_deref().unwrap_or("");
        assert!(formatted.contains("<Button /> \"Filter\""), "{formatted}");
        assert!(formatted.contains("<Button /> \"Price\""), "{formatted}");
        assert!(formatted.contains("<Button /> \"OwnChild\""), "{formatted}");
        assert!(!formatted.contains("<Button /> \"Sibling\""), "{formatted}");
        assert!(snap.elements[2].text.is_none());
        assert!(snap.elements[5].text.is_none());

        let mut flat = parse_uiautomator_xml(xml, ScreenSize::new(1080, 2400));
        recover_control_names(&mut flat, screen);
        assert_eq!(flat[2].text.as_deref(), Some("Filter"));
        assert_eq!(flat[5].text.as_deref(), Some("Price"));
        assert_eq!(flat[7].text.as_deref(), Some("OwnChild"));

        // Identical-bounds nodes in different windows must not share sibling labels.
        let popup = r#"<window active="false" layer="2" type="TYPE_APPLICATION"><hierarchy rotation="0"><node class="android.widget.TextView" package="com.example.shop" text="PopupLabel" enabled="true" bounds="[45,256][169,380]" /></hierarchy></window>"#;
        let multi = format!(
            r#"<displays><display id="0"><window title="Shop" active="true" layer="1" type="TYPE_APPLICATION">{popup}<hierarchy rotation="0"><node class="android.widget.Button" package="com.example.shop" clickable="true" enabled="true" bounds="[45,256][169,380]" /></hierarchy></window></display></displays>"#
        );
        let multi_snap = parse_uiautomator_snapshot(&multi, screen);
        let multi_fmt = multi_snap.formatted.as_deref().unwrap_or("");
        assert!(
            !multi_fmt.contains("<Button /> \"PopupLabel\""),
            "{multi_fmt}"
        );
    }

    struct StaticScreenBackend {
        screen: RawScreen,
        taps: Vec<crate::interact::Point>,
    }

    impl crate::interact::InteractBackend for StaticScreenBackend {
        fn platform(&self) -> lusor_format::Platform {
            lusor_format::Platform::Android
        }

        fn read_screen(&mut self) -> Result<RawScreen, String> {
            Ok(self.screen.clone())
        }

        fn tap(&mut self, point: crate::interact::Point) -> Result<(), String> {
            self.taps.push(point);
            Ok(())
        }

        fn type_text(&mut self, _text: &str, _clear: bool) -> Result<(), String> {
            Ok(())
        }

        fn set_value(
            &mut self,
            _frame: crate::interact::Frame,
            _value: &str,
        ) -> Result<(), String> {
            Ok(())
        }

        fn swipe(
            &mut self,
            _start: crate::interact::Point,
            _end: crate::interact::Point,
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

    #[test]
    fn spinner_dropdown_snapshot_preserves_physical_display_size_and_allows_tap_text() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" package="com.example.video" enabled="true" bounds="[420,978][888,1266]">
    <node class="android.widget.ListView" package="com.example.video" scrollable="false" enabled="true" bounds="[420,978][888,1266]">
      <node class="android.widget.CheckedTextView" package="com.example.video" text="Auto" clickable="true" enabled="true" bounds="[420,978][888,1122]" />
      <node class="android.widget.CheckedTextView" package="com.example.video" text="Higher picture quality" clickable="true" enabled="true" bounds="[420,1122][888,1266]" />
      <node class="android.widget.CheckedTextView" package="com.example.video" text="Data saver" clickable="true" enabled="true" bounds="[420,1266][960,1410]" />
    </node>
  </node>
</hierarchy>"#;
        let screen = ScreenSize::new(1080, 2400);
        let snap = parse_uiautomator_snapshot(xml, Some(screen));
        assert_eq!(snap.size, Some(screen));

        let mut engine = crate::interact::InteractEngine::new(StaticScreenBackend {
            screen: snap,
            taps: Vec::new(),
        });
        let target_a = crate::interact::Target::Selector(crate::interact::Selector::text(
            "Higher picture quality",
        ));
        let tapped_a = engine.tap(&target_a).expect("tap spinner item inside root");
        assert_eq!(tapped_a.point, crate::interact::Point { x: 654, y: 1194 });

        let target_b =
            crate::interact::Target::Selector(crate::interact::Selector::text("Data saver"));
        let tapped_b = engine
            .tap(&target_b)
            .expect("tap spinner item extending past popup root bounds");
        assert_eq!(tapped_b.point, crate::interact::Point { x: 690, y: 1338 });
        assert_eq!(
            engine.backend().taps,
            vec![
                crate::interact::Point { x: 654, y: 1194 },
                crate::interact::Point { x: 690, y: 1338 },
            ]
        );
    }

    #[test]
    fn tall_scroll_container_clips_visibility_to_physical_display_size() {
        let xml = r#"<hierarchy rotation="0">
  <node class="androidx.recyclerview.widget.RecyclerView" package="com.example.video" scrollable="true" enabled="true" bounds="[0,0][1080,4642]">
    <node class="android.widget.TextView" package="com.example.video" text="Top Video" clickable="true" enabled="true" bounds="[48,300][1032,420]" />
    <node class="android.widget.TextView" package="com.example.video" text="Edge Video" clickable="true" enabled="true" bounds="[48,2300][1032,2500]" />
    <node class="android.widget.TextView" package="com.example.video" text="Offscreen Video" clickable="true" enabled="true" bounds="[48,2600][1032,2720]" />
  </node>
</hierarchy>"#;
        let screen = ScreenSize::new(1080, 2400);
        let parsed = parse_uiautomator_hierarchy(xml, Some(screen));
        assert_eq!(parsed.screen, Some(screen));
        assert_eq!(parsed.nodes.len(), 3);
        assert_eq!(parsed.nodes[0].visibility_pct.to_bits(), 51.0_f64.to_bits());
        assert_eq!(parsed.nodes[1].text.as_deref(), Some("Top Video"));
        assert_eq!(
            parsed.nodes[1].visibility_pct.to_bits(),
            100.0_f64.to_bits()
        );
        assert_eq!(parsed.nodes[2].text.as_deref(), Some("Edge Video"));
        assert_eq!(parsed.nodes[2].visibility_pct.to_bits(), 50.0_f64.to_bits());
    }

    #[test]
    fn zero_physical_screen_does_not_drop_visible_nodes() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.Button" package="com.example.app" text="Continue" clickable="true" enabled="true" bounds="[100,200][500,320]" />
</hierarchy>"#;
        let parsed = parse_uiautomator_hierarchy(xml, Some(ScreenSize::new(0, 0)));
        assert_eq!(parsed.screen, None);
        assert_eq!(parsed.nodes.len(), 1);
        assert_eq!(parsed.nodes[0].text.as_deref(), Some("Continue"));
    }

    #[test]
    fn recovers_compose_view_toolbar_icon_labels_and_preserves_priority_and_guards() {
        let xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" package="com.android.settings" enabled="true" bounds="[0,0][1080,2400]">
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[12,120][144,252]">
      <node class="android.view.View" package="com.android.settings" content-desc="Navigate up" enabled="true" bounds="[42,150][114,222]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[792,120][924,252]">
      <node class="android.view.View" package="com.android.settings" content-desc="Search" enabled="true" bounds="[822,150][894,222]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[924,120][1056,252]">
      <node class="android.view.View" package="com.android.settings" content-desc="More options" enabled="true" bounds="[954,150][1026,222]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[48,300][400,420]">
      <node class="android.view.View" package="com.android.settings" content-desc="Fallback View" enabled="true" bounds="[60,320][120,400]" />
      <node class="android.widget.ImageView" package="com.android.settings" content-desc="Image Priority" enabled="true" bounds="[140,320][220,400]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[48,440][400,560]">
      <node class="android.view.View" package="com.android.settings" content-desc="Fallback View" enabled="true" bounds="[60,460][120,540]" />
      <node class="android.widget.TextView" package="com.android.settings" text="Text Priority" enabled="true" bounds="[140,460][360,540]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[48,580][400,700]">
      <node class="android.view.View" package="com.android.settings" content-desc="Nested Actionable" clickable="true" enabled="true" bounds="[60,600][200,680]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[48,720][400,840]">
      <node class="android.view.View" package="com.android.settings" content-desc="Selected Child" selected="true" enabled="true" bounds="[60,740][200,820]" />
    </node>
    <node class="android.view.View" package="com.android.settings" clickable="true" enabled="true" bounds="[48,860][400,980]">
      <node class="android.view.View" package="com.android.settings" content-desc="Outside Bounds" enabled="true" bounds="[500,860][700,980]" />
    </node>
  </node>
</hierarchy>"#;

        let screen = Some(ScreenSize::new(1080, 2400));
        let mut flat = parse_uiautomator_xml(xml, ScreenSize::new(1080, 2400));
        recover_control_names(&mut flat, screen);

        let recovered: Vec<Option<&str>> = flat
            .iter()
            .filter(|n| n.depth == 1 && n.flags.clickable)
            .map(|n| n.text.as_deref())
            .collect();
        assert_eq!(
            recovered,
            vec![
                Some("Navigate up"),
                Some("Search"),
                Some("More options"),
                Some("Image Priority"),
                Some("Text Priority"),
                None,
                None,
                None,
            ]
        );
    }

    #[test]
    fn reorders_sibling_branches_by_drawing_order_for_filter_bottom_sheet() {
        let xml = r#"<hierarchy rotation="0">
  <node class="androidx.coordinatorlayout.widget.CoordinatorLayout" package="com.example.shop" enabled="true" bounds="[0,0][1080,2400]">
    <node class="android.widget.FrameLayout" resource-id="com.example.shop:id/design_bottom_sheet" package="com.example.shop" drawing-order="2" clickable="true" enabled="true" bounds="[0,520][1080,2400]">
      <node class="android.widget.TextView" text="Filter" package="com.example.shop" drawing-order="1" enabled="true" bounds="[48,560][300,640]" />
      <node class="android.widget.Button" text="Category" package="com.example.shop" drawing-order="2" clickable="true" enabled="true" bounds="[48,700][1032,840]" />
      <node class="android.widget.Button" text="Price" package="com.example.shop" drawing-order="3" clickable="true" enabled="true" bounds="[48,880][1032,1020]" />
    </node>
    <node class="android.widget.FrameLayout" resource-id="com.example.shop:id/listings_container" package="com.example.shop" drawing-order="1" enabled="true" bounds="[0,0][1080,2400]">
      <node class="android.widget.Button" text="Top Search" package="com.example.shop" drawing-order="1" clickable="true" enabled="true" bounds="[48,140][1032,260]" />
      <node class="android.widget.Button" text="Listing Behind Sheet" package="com.example.shop" drawing-order="2" clickable="true" enabled="true" bounds="[48,680][520,1040]" />
    </node>
  </node>
</hierarchy>"#;
        let screen = ScreenSize::new(1080, 2400);
        let parsed = parse_uiautomator_hierarchy(xml, Some(screen));
        assert_eq!(parsed.nodes, parse_uiautomator_xml(xml, screen));
        let labels: Vec<&str> = parsed
            .nodes
            .iter()
            .filter_map(|n| n.text.as_deref())
            .collect();
        assert_eq!(
            labels,
            vec![
                "Top Search",
                "Listing Behind Sheet",
                "Filter",
                "Category",
                "Price",
            ]
        );
        for (idx, node) in parsed.nodes.iter().enumerate() {
            assert_eq!(node.stable_id, format!("node_{:03}", idx + 1));
        }

        let snap = parse_uiautomator_snapshot(xml, Some(screen));
        let occluders = crate::interact::compute_occluders(&snap.elements, Some((1080.0, 2400.0)));
        let idx_of = |text: &str| {
            snap.elements
                .iter()
                .position(|el| el.text.as_deref() == Some(text))
                .expect("element text present")
        };
        let sheet_idx = snap
            .elements
            .iter()
            .position(|el| el.id.as_deref() == Some("com.example.shop:id/design_bottom_sheet"))
            .expect("sheet present");

        assert_eq!(occluders[idx_of("Top Search")], None);
        assert_eq!(occluders[idx_of("Listing Behind Sheet")], Some(sheet_idx));
        assert_eq!(occluders[idx_of("Filter")], None);
        assert_eq!(occluders[idx_of("Category")], None);
        assert_eq!(occluders[idx_of("Price")], None);
    }

    #[test]
    fn reorders_coordinator_layout_expanded_place_sheet_over_background_map_controls() {
        let xml = r#"<hierarchy rotation="0">
  <node class="androidx.coordinatorlayout.widget.CoordinatorLayout" package="com.example.maps" enabled="true" bounds="[0,0][1080,2400]">
    <node class="android.widget.FrameLayout" resource-id="com.example.maps:id/place_sheet" package="com.example.maps" drawing-order="2" clickable="true" enabled="true" bounds="[0,400][1080,2300]">
      <node class="android.widget.TextView" text="Ferry Building" package="com.example.maps" drawing-order="1" enabled="true" bounds="[48,460][520,560]" />
      <node class="android.widget.Button" text="REVIEWS" package="com.example.maps" drawing-order="2" clickable="true" enabled="true" bounds="[300,620][560,740]" />
      <node class="android.widget.Button" text="ABOUT" package="com.example.maps" drawing-order="3" clickable="true" enabled="true" bounds="[580,620][840,740]" />
    </node>
    <node class="android.widget.FrameLayout" resource-id="com.example.maps:id/map_controls" package="com.example.maps" drawing-order="1" enabled="true" bounds="[0,0][1080,2400]">
      <node class="android.widget.Button" text="Street view" package="com.example.maps" drawing-order="1" clickable="true" enabled="true" bounds="[30,440][560,600]" />
      <node class="android.widget.Button" text="Location services disabled" package="com.example.maps" drawing-order="2" clickable="true" enabled="true" bounds="[260,600][880,780]" />
    </node>
  </node>
</hierarchy>"#;
        let screen = ScreenSize::new(1080, 2400);
        let snap = parse_uiautomator_snapshot(xml, Some(screen));
        let occluders = crate::interact::compute_occluders(&snap.elements, Some((1080.0, 2400.0)));
        let idx_of = |text: &str| {
            snap.elements
                .iter()
                .position(|el| el.text.as_deref() == Some(text))
                .expect("element text present")
        };

        assert_eq!(occluders[idx_of("Ferry Building")], None);
        assert_eq!(occluders[idx_of("REVIEWS")], None);
        assert_eq!(occluders[idx_of("ABOUT")], None);
        assert!(occluders[idx_of("Street view")].is_some());
        assert!(occluders[idx_of("Location services disabled")].is_some());
    }

    #[test]
    fn preserves_xml_order_for_equal_absent_zero_and_mixed_drawing_orders() {
        let screen = ScreenSize::new(1080, 2400);

        let equal_xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" bounds="[0,0][1080,2400]">
    <node class="android.widget.Button" text="First" drawing-order="1" clickable="true" enabled="true" bounds="[0,200][500,320]" />
    <node class="android.widget.Button" text="Second" drawing-order="1" clickable="true" enabled="true" bounds="[0,200][500,320]" />
  </node>
</hierarchy>"#;
        let equal_nodes = parse_uiautomator_xml(equal_xml, screen);
        let equal_texts: Vec<&str> = equal_nodes
            .iter()
            .filter_map(|n| n.text.as_deref())
            .collect();
        assert_eq!(equal_texts, vec!["First", "Second"]);

        let mixed_xml = r#"<hierarchy rotation="0">
  <node class="android.widget.FrameLayout" bounds="[0,0][1080,2400]">
    <node class="android.widget.TextView" text="Header" drawing-order="0" enabled="true" bounds="[0,0][1080,100]" />
    <node class="android.widget.FrameLayout" drawing-order="2" enabled="true" bounds="[0,400][1080,2400]">
      <node class="android.widget.Button" text="SheetA" drawing-order="2" clickable="true" enabled="true" bounds="[40,500][400,600]" />
      <node class="android.widget.Button" text="SheetB" drawing-order="2" clickable="true" enabled="true" bounds="[40,620][400,720]" />
    </node>
    <node class="android.widget.FrameLayout" bounds="[0,0][0,0]">
      <node class="android.widget.TextView" text="Orphan" drawing-order="9" enabled="true" bounds="[10,120][200,180]" />
    </node>
    <node class="android.widget.TextView" text="Mid" enabled="true" bounds="[0,200][1080,280]" />
    <node class="android.widget.FrameLayout" drawing-order="1" enabled="true" bounds="[0,0][1080,2400]">
      <node class="android.widget.Button" text="InnerTop" drawing-order="2" clickable="true" enabled="true" bounds="[40,500][400,600]" />
      <node class="android.widget.Button" text="InnerBottom" drawing-order="1" clickable="true" enabled="true" bounds="[40,500][400,600]" />
    </node>
    <node class="android.widget.TextView" text="Footer" drawing-order="0" enabled="true" bounds="[0,2300][1080,2400]" />
  </node>
</hierarchy>"#;
        let mixed_nodes = parse_uiautomator_xml(mixed_xml, screen);
        let mixed_texts: Vec<&str> = mixed_nodes
            .iter()
            .filter_map(|n| n.text.as_deref())
            .collect();
        assert_eq!(
            mixed_texts,
            vec![
                "Header",
                "InnerBottom",
                "InnerTop",
                "Orphan",
                "Mid",
                "SheetA",
                "SheetB",
                "Footer",
            ]
        );
    }
}
