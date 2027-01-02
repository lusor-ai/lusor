//! Decode `axAuditDaemon.remoteAXService` tree dumps
//! (`processDataFromRemoteDevice:` payloads, NSKeyedArchive of
//! `AXPTranslatorResponse`) and render them in the Lusor `/state` wire shape:
//! `{a11y_tree, phone_state, device_context}`, one element per line as
//! `Type, {{x, y}, {w, h}}, identifier: '…', label: '…', placeholderValue: '…', value: …`.

use std::collections::{BTreeMap, HashMap, HashSet};

use lusor_format::quote_tree_value;
use plist::Value;

const ATTR_LABEL: &str = "3";
const ATTR_CHILDREN: &str = "9";
const ATTR_FRAME: &str = "21";
const ATTR_IDENT: &str = "25";
const ATTR_ENABLED: &str = "31";
const ATTR_DESC: &str = "33";
const ATTR_VISIBLE: &str = "32";
const ATTR_PLACEHOLDER: &str = "42";
const ATTR_FRAME_SCREEN: &str = "48";
const ATTR_VALUE: &str = "64";
const ATTR_TRAITS: &str = "77";
const ATTR_ROLE_DESC: &str = "78";

/// UIAccessibilityTraits' private kAXIsEditingTrait: the text input holding
/// keyboard focus.
const TRAIT_IS_EDITING: i128 = 0x20_0000;

pub const DUMP_INITIAL: &str = "AXPTreeDumpTypeInitialDump";
pub const DUMP_ADDITIONAL: &str = "AXPTreeDumpTypeAdditionalData";

#[derive(Clone, Debug, PartialEq)]
pub enum AxV {
    Null,
    S(String),
    I(i128),
    B(bool),
    R(f64),
    D(Vec<u8>),
    L(Vec<AxV>),
    M(BTreeMap<String, AxV>),
    /// AXPTranslationObject: (objectID, pid)
    E(u64, i64),
}

impl AxV {
    fn text(&self) -> String {
        match self {
            AxV::S(s) => s.clone(),
            AxV::I(i) => i.to_string(),
            AxV::R(r) => r.to_string(),
            AxV::B(b) => (if *b { "1" } else { "0" }).into(),
            AxV::L(l) => l
                .iter()
                .map(|x| x.text())
                .find(|s| !s.is_empty())
                .unwrap_or_default(),
            _ => String::new(),
        }
    }
    fn is_null(&self) -> bool {
        matches!(self, AxV::Null)
    }
}

struct Archive {
    objs: Vec<Value>,
    /// Node budget: a pathological archive (shared sub-objects) cannot
    /// make decoding exponential.
    budget: std::cell::Cell<usize>,
}

impl Archive {
    fn class_name(&self, d: &plist::Dictionary) -> Option<&str> {
        let idx = match d.get("$class")? {
            Value::Uid(u) => u.get() as usize,
            _ => return None,
        };
        self.objs
            .get(idx)?
            .as_dictionary()?
            .get("$classname")?
            .as_string()
    }

    fn val(&self, v: &Value, depth: usize) -> AxV {
        if depth > 12 || self.budget.get() == 0 {
            return AxV::Null;
        }
        self.budget.set(self.budget.get() - 1);
        match v {
            Value::Uid(u) => match self.objs.get(u.get() as usize) {
                Some(o) => self.val(o, depth + 1),
                None => AxV::Null,
            },
            Value::String(s) if s == "$null" => AxV::Null,
            Value::String(s) => AxV::S(s.clone()),
            Value::Integer(i) => AxV::I(
                i.as_signed()
                    .map(i128::from)
                    .or(i.as_unsigned().map(i128::from))
                    .unwrap_or(0),
            ),
            Value::Boolean(b) => AxV::B(*b),
            Value::Real(r) => AxV::R(*r),
            Value::Data(d) => AxV::D(d.clone()),
            Value::Array(a) => AxV::L(a.iter().map(|x| self.val(x, depth + 1)).collect()),
            Value::Dictionary(d) => {
                let name = self.class_name(d).unwrap_or("");
                let get = |k: &str| {
                    d.get(k)
                        .map(|x| self.val(x, depth + 1))
                        .unwrap_or(AxV::Null)
                };
                if name == "AXPTranslationObject" {
                    let oid = match get("objectID") {
                        AxV::I(i) => i as u64,
                        _ => return AxV::Null,
                    };
                    let pid = match get("pid") {
                        AxV::I(i) => i as i64,
                        _ => 0,
                    };
                    AxV::E(oid, pid)
                } else if name == "NSValue" {
                    get("NS.rectval")
                } else if name.contains("String") {
                    let s = get("NS.string");
                    if s.is_null() { get("NSString") } else { s }
                } else if name.contains("Array") {
                    match d.get("NS.objects") {
                        Some(Value::Array(a)) => {
                            AxV::L(a.iter().map(|x| self.val(x, depth + 1)).collect())
                        }
                        _ => AxV::L(vec![]),
                    }
                } else if name.contains("Data") {
                    get("NS.data")
                } else if name == "NSDictionary" || name == "NSMutableDictionary" {
                    let (Some(Value::Array(ks)), Some(Value::Array(vs))) =
                        (d.get("NS.keys"), d.get("NS.objects"))
                    else {
                        return AxV::M(BTreeMap::new());
                    };
                    AxV::M(
                        ks.iter()
                            .zip(vs)
                            .map(|(k, x)| (self.val(k, depth + 1).text(), self.val(x, depth + 1)))
                            .collect(),
                    )
                } else {
                    AxV::Null
                }
            }
            _ => AxV::Null,
        }
    }

    fn responses(&self) -> impl Iterator<Item = &plist::Dictionary> {
        self.objs
            .iter()
            .filter_map(|o| o.as_dictionary())
            .filter(|d| self.class_name(d) == Some("AXPTranslatorResponse"))
    }
}

/// Parse one payload; unwraps NSData/NSMutableData wrappers (up to 4 deep).
fn archive_of(payload: &[u8]) -> Option<Archive> {
    let mut bytes = payload.to_vec();
    for _ in 0..5 {
        let v = Value::from_reader(std::io::Cursor::new(&bytes)).ok()?;
        let objs = v.as_dictionary()?.get("$objects")?.as_array()?.clone();
        let a = Archive {
            objs,
            budget: std::cell::Cell::new(2_000_000),
        };
        if a.responses().next().is_some() {
            return Some(a);
        }
        let inner = a
            .objs
            .iter()
            .filter_map(|o| o.as_dictionary())
            .find_map(|d| {
                d.get("NS.data")
                    .and_then(|x| x.as_data())
                    .map(|x| x.to_vec())
            });
        bytes = inner?;
    }
    None
}

#[derive(Clone, Debug)]
pub struct AxElem {
    pub oid: u64,
    pub pid: i64,
    pub attrs: BTreeMap<String, AxV>,
}

impl AxElem {
    fn s(&self, k: &str) -> String {
        self.attrs.get(k).map(|v| v.text()).unwrap_or_default()
    }
    pub fn label(&self) -> String {
        self.s(ATTR_LABEL)
    }
    pub fn frame(&self) -> Option<(f64, f64, f64, f64)> {
        parse_rect(&self.s(ATTR_FRAME_SCREEN)).or_else(|| parse_rect(&self.s(ATTR_FRAME)))
    }
    fn roles(&self) -> Vec<String> {
        match self.attrs.get(ATTR_ROLE_DESC) {
            Some(AxV::L(l)) => l
                .iter()
                .map(|x| x.text())
                .filter(|s| !s.is_empty())
                .collect(),
            Some(v) => vec![v.text()]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect(),
            None => vec![],
        }
    }
    fn children(&self) -> Vec<u64> {
        match self.attrs.get(ATTR_CHILDREN) {
            Some(AxV::L(l)) => l
                .iter()
                .filter_map(|x| if let AxV::E(o, _) = x { Some(*o) } else { None })
                .collect(),
            _ => vec![],
        }
    }
    fn enabled(&self) -> bool {
        !matches!(
            self.attrs.get(ATTR_ENABLED),
            Some(AxV::B(false)) | Some(AxV::I(0))
        )
    }
    fn editing(&self) -> bool {
        matches!(self.attrs.get(ATTR_TRAITS), Some(AxV::I(t)) if t & TRAIT_IS_EDITING != 0)
    }
}

/// Parse `{{x, y}, {w, h}}`.
pub fn parse_rect(s: &str) -> Option<(f64, f64, f64, f64)> {
    let nums: Vec<f64> = s
        .split(|c: char| {
            !(c.is_ascii_digit() || c == '.' || c == '-' || c == 'e' || c == 'E' || c == '+')
        })
        .filter(|t| !t.is_empty())
        .filter_map(|t| t.parse().ok())
        .collect();
    if nums.len() == 4 && s.contains('{') {
        Some((nums[0], nums[1], nums[2], nums[3]))
    } else {
        None
    }
}

fn merge(base: &mut BTreeMap<String, AxV>, extra: BTreeMap<String, AxV>) {
    for (k, v) in extra {
        if !v.is_null() {
            base.insert(k, v);
        }
    }
}

/// Decode a sequence of payloads as one dump, keeping only the latest
/// complete round (a new InitialDump after AdditionalData starts over).
/// A degraded round (see [`is_degraded`]) never replaces the last healthy
/// complete round in the sequence.
pub fn decode(payloads: &[Vec<u8>]) -> Vec<AxElem> {
    let mut order: Vec<u64> = vec![];
    let mut els: HashMap<u64, AxElem> = HashMap::new();
    let mut filled = false;
    let mut last_healthy: Option<Vec<AxElem>> = None;
    for p in payloads {
        let Some(a) = archive_of(p) else { continue };
        let mut kind = String::new();
        let mut parsed: Vec<AxElem> = vec![];
        for r in a.responses() {
            let data = r
                .get("resultData")
                .map(|x| a.val(x, 0))
                .unwrap_or(AxV::Null);
            let AxV::M(data) = data else { continue };
            if let Some(t) = data.get("treeDumpType") {
                kind = t.text();
            }
            if r.get("attribute").map(|x| a.val(x, 0).text()).as_deref() != Some("0") {
                continue;
            }
            let Some(AxV::E(oid, pid)) = r.get("associatedTranslationObject").map(|x| a.val(x, 0))
            else {
                continue;
            };
            if data.len() > 20 && data.values().all(|v| matches!(v, AxV::B(_))) {
                continue;
            }
            parsed.push(AxElem {
                oid,
                pid,
                attrs: data,
            });
        }
        if kind == DUMP_INITIAL && filled {
            let round: Vec<AxElem> = order.drain(..).filter_map(|o| els.remove(&o)).collect();
            if !is_degraded(&round) {
                last_healthy = Some(round);
            }
            els.clear();
            filled = false;
        }
        if kind == DUMP_ADDITIONAL {
            filled = true;
        }
        for e in parsed {
            match els.get_mut(&e.oid) {
                Some(old) => {
                    if e.pid != 0 {
                        old.pid = e.pid;
                    }
                    merge(&mut old.attrs, e.attrs);
                }
                None => {
                    order.push(e.oid);
                    els.insert(e.oid, e);
                }
            }
        }
    }
    let current: Vec<AxElem> = order.into_iter().filter_map(|o| els.remove(&o)).collect();
    if is_degraded(&current)
        && let Some(healthy) = last_healthy
    {
        return healthy;
    }
    current
}

/// True when a decoded round has the degraded mid-transition AX shape from
/// issue #100: no element carries a role description or identifier, so every
/// node falls back to StaticText with res: null while labels are present.
pub fn is_degraded(els: &[AxElem]) -> bool {
    if els.len() < 2 {
        return false;
    }
    let mut labelled = false;
    for e in els {
        if !e.roles().is_empty() || !e.s(ATTR_IDENT).is_empty() {
            return false;
        }
        labelled |= !e.label().is_empty();
    }
    labelled
}

/// XCUIElementType short name, as FBElementTypeTransformer prints it.
fn element_type(e: &AxElem, is_root: bool) -> &'static str {
    if is_root {
        return "Application";
    }
    let roles = e.roles();
    let has = |r: &str| roles.iter().any(|x| x.eq_ignore_ascii_case(r));
    if has("Toggle") || has("Switch") {
        "Switch"
    } else if has("Secure Text Field") {
        "SecureTextField"
    } else if has("Search Field") {
        "SearchField"
    } else if has("Text Field") || has("Text Area") || has("Text View") {
        "TextField"
    } else if has("Link") {
        "Link"
    } else if has("Button") || has("Tab") || has("Back Button") {
        "Button"
    } else if has("Adjustable") {
        "Slider"
    } else if has("Image") {
        "Image"
    } else if has("Key") || has("Keyboard Key") {
        "Key"
    } else if !e.label().is_empty() || !e.s(ATTR_VALUE).is_empty() {
        "StaticText"
    } else {
        "Other"
    }
}

fn one_line(s: &str) -> String {
    s.replace(['\n', '\r'], " ").replace('\'', "\u{2019}")
}

pub struct Rendered {
    pub tree: String,
    pub app_label: String,
    #[allow(dead_code)]
    pub app_pid: i64,
    pub screen: (f64, f64),
    pub frames: Vec<(f64, f64, f64, f64)>,
    pub lines: usize,
    pub keyboard: bool,
    /// `phone_state.focusedElement`: the one editable element with keyboard
    /// focus, `None` when none or several claim it.
    pub focused: Option<serde_json::Value>,
}

#[derive(Default)]
struct Walk {
    seen: HashSet<u64>,
    out: Vec<String>,
    frames: Vec<(f64, f64, f64, f64)>,
    keyboard: bool,
    focused: Vec<serde_json::Value>,
}

/// Render elements as the Lusor `a11y_tree` text. The root (an element no
/// other element lists as a child, preferring the full-screen one) is the
/// Application line without a frame; the rest follow in child order.
pub fn render(els: &[AxElem]) -> Rendered {
    let by: HashMap<u64, &AxElem> = els.iter().map(|e| (e.oid, e)).collect();
    let child_ids: HashSet<u64> = els.iter().flat_map(|e| e.children()).collect();
    let mut roots: Vec<&AxElem> = els.iter().filter(|e| !child_ids.contains(&e.oid)).collect();
    roots.sort_by(|a, b| {
        let area = |e: &AxElem| e.frame().map(|f| f.2 * f.3).unwrap_or(0.0);
        area(b)
            .partial_cmp(&area(a))
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let app = roots.first().copied();
    let raw_screen = app
        .and_then(|a| a.frame())
        .map(|f| (f.2, f.3))
        .unwrap_or((0.0, 0.0));
    let mut w = Walk::default();
    fn walk(e: &AxElem, depth: usize, root: bool, by: &HashMap<u64, &AxElem>, w: &mut Walk) {
        if !w.seen.insert(e.oid) {
            return;
        }
        let visible = root || !matches!(e.attrs.get(ATTR_VISIBLE), Some(AxV::B(false)));
        if !visible {
            for c in e.children() {
                if let Some(ch) = by.get(&c) {
                    walk(ch, depth, false, by, w);
                }
            }
            return;
        }
        let ty = element_type(e, root);
        if ty == "Key" {
            w.keyboard = true;
        }
        let mut line = format!("{}{}", " ".repeat(2 * depth), ty);
        if !root && let Some((x, y, width, height)) = e.frame() {
            w.frames.push((x, y, width, height));
            line.push_str(&format!(
                ", {{{{{x:.1}, {y:.1}}}, {{{width:.1}, {height:.1}}}}}"
            ));
        }
        let ident = one_line(&e.s(ATTR_IDENT));
        let label = one_line(&e.label());
        let ph = one_line(&e.s(ATTR_PLACEHOLDER));
        let mut value = one_line(&e.s(ATTR_VALUE));
        if ty == "SecureTextField" && !value.is_empty() {
            value = "[secure]".into();
        }
        let desc = one_line(&e.s(ATTR_DESC));
        if !ident.is_empty() {
            line.push_str(&format!(", identifier: '{ident}'"));
        }
        if !label.is_empty() {
            line.push_str(&format!(", label: '{label}'"));
        } else if !desc.is_empty() {
            line.push_str(&format!(", label: '{desc}'"));
        }
        if !ph.is_empty() && ph != label {
            line.push_str(&format!(", placeholderValue: '{ph}'"));
        }
        if !value.is_empty() {
            line.push_str(&format!(", value: {}", quote_tree_value(&value)));
        }
        if e.roles().iter().any(|r| r == "Selected") {
            line.push_str(", Selected");
        }
        if !e.enabled() {
            line.push_str(", Disabled");
        }
        if e.editing() {
            line.push_str(", Keyboard Focused");
            {
                let raw = e.s(ATTR_VALUE);
                let text = if ty == "SecureTextField" && !raw.is_empty() {
                    "[secure]".to_string()
                } else {
                    raw
                };
                let frame = e.frame().map(|(x, y, width, height)| {
                    serde_json::json!({ "x": x, "y": y, "width": width, "height": height })
                });
                w.focused.push(serde_json::json!({
                    "text": text,
                    "className": ty,
                    "resourceId": e.s(ATTR_IDENT),
                    "frame": frame,
                }));
            }
        }
        w.out.push(line);
        for c in e.children() {
            if let Some(ch) = by.get(&c) {
                walk(ch, depth + 1, false, by, w);
            }
        }
    }
    if let Some(a) = app {
        walk(a, 0, true, &by, &mut w);
    }
    for e in els {
        if !w.seen.contains(&e.oid) {
            walk(e, 1, false, &by, &mut w);
        }
    }
    Rendered {
        lines: w.out.len(),
        tree: w.out.join("\n"),
        app_label: app.map(|a| a.label()).unwrap_or_default(),
        app_pid: app.map(|a| a.pid).unwrap_or(0),
        screen: raw_screen,
        frames: w.frames,
        keyboard: w.keyboard,
        focused: if w.focused.len() == 1 {
            w.focused.pop()
        } else {
            None
        },
    }
}

/// The Lusor `/state` payload. `package` is resolved by the caller (pid →
/// bundle id via appservice).
pub fn state_json(r: &Rendered, package: &str, metrics: serde_json::Value) -> serde_json::Value {
    let flag = |key: &str| {
        metrics
            .get(key)
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
    };
    let warning = if flag("degraded_recovered") {
        Some("AX degraded round: recovered after bounded retries")
    } else if flag("degraded_round") {
        Some(if flag("retained_previous_snapshot") {
            "AX degraded round: reused cached healthy snapshot from the same screen"
        } else {
            "AX degraded round: no healthy snapshot available"
        })
    } else {
        None
    };
    serde_json::json!({
        "a11y_tree": r.tree,
        "phone_state": {
            "currentApp": r.app_label,
            "packageName": package,
            "keyboardVisible": r.keyboard,
            "isEditable": r.focused.is_some(),
            "focusedElement": r.focused.clone().unwrap_or(serde_json::Value::Null),
        },
        "device_context": {
            "screen_bounds": { "width": r.screen.0.round() as i64, "height": r.screen.1.round() as i64 },
        },
        "warning": warning,
        "metrics": metrics,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use plist::{Dictionary, Uid, Value};

    fn class_obj(name: &str) -> Value {
        let mut d = Dictionary::new();
        d.insert("$classname".into(), Value::String(name.into()));
        d.insert(
            "$classes".into(),
            Value::Array(vec![
                Value::String(name.into()),
                Value::String("NSObject".into()),
            ]),
        );
        Value::Dictionary(d)
    }

    fn uid(v: u64) -> Value {
        Value::Uid(Uid::new(v))
    }

    /// One AXPTranslationObject as it appears in a remoteAXService dump.
    struct SpecElem {
        oid: u64,
        label: &'static str,
        ident: Option<&'static str>,
        role: Option<&'static str>,
        frame: &'static str,
        children: Vec<u64>,
    }

    /// Build one NSKeyedArchive payload carrying AXPTranslatorResponse objects
    /// for the given elements, with the given treeDumpType (InitialDump or
    /// AdditionalData).
    fn payload(kind: &str, elems: &[SpecElem]) -> Vec<u8> {
        let mut objs: Vec<Value> = vec![Value::String("$null".into())];
        fn add(objs: &mut Vec<Value>, v: Value) -> u64 {
            objs.push(v);
            (objs.len() - 1) as u64
        }
        let class_resp = add(&mut objs, class_obj("AXPTranslatorResponse"));
        let class_trans = add(&mut objs, class_obj("AXPTranslationObject"));
        let class_dict = add(&mut objs, class_obj("NSDictionary"));

        let mut trans_idx = Vec::new();
        for e in elems {
            let mut d = Dictionary::new();
            d.insert("$class".into(), uid(class_trans));
            d.insert("objectID".into(), Value::Integer((e.oid as i64).into()));
            d.insert("pid".into(), Value::Integer(100i64.into()));
            trans_idx.push(add(&mut objs, Value::Dictionary(d)));
        }
        let idx_by_oid: HashMap<u64, u64> = elems
            .iter()
            .zip(&trans_idx)
            .map(|(e, i)| (e.oid, *i))
            .collect();

        for (e, ti) in elems.iter().zip(&trans_idx) {
            let mut keys: Vec<Value> = Vec::new();
            let mut vals: Vec<Value> = Vec::new();
            keys.push(Value::String("treeDumpType".into()));
            vals.push(Value::String(kind.into()));
            keys.push(Value::String(ATTR_LABEL.into()));
            vals.push(Value::String(e.label.into()));
            keys.push(Value::String(ATTR_FRAME_SCREEN.into()));
            vals.push(Value::String(e.frame.into()));
            if let Some(id) = e.ident {
                keys.push(Value::String(ATTR_IDENT.into()));
                vals.push(Value::String(id.into()));
            }
            if let Some(role) = e.role {
                keys.push(Value::String(ATTR_ROLE_DESC.into()));
                vals.push(Value::Array(vec![Value::String(role.into())]));
            }
            if !e.children.is_empty() {
                keys.push(Value::String(ATTR_CHILDREN.into()));
                vals.push(Value::Array(
                    e.children
                        .iter()
                        .map(|c| uid(*idx_by_oid.get(c).expect("child oid")))
                        .collect(),
                ));
            }

            let mut data = Dictionary::new();
            data.insert("$class".into(), uid(class_dict));
            data.insert("NS.keys".into(), Value::Array(keys));
            data.insert("NS.objects".into(), Value::Array(vals));
            let data_idx = add(&mut objs, Value::Dictionary(data));

            let mut resp = Dictionary::new();
            resp.insert("$class".into(), uid(class_resp));
            resp.insert("attribute".into(), Value::String("0".into()));
            resp.insert("associatedTranslationObject".into(), uid(*ti));
            resp.insert("resultData".into(), uid(data_idx));
            add(&mut objs, Value::Dictionary(resp));
        }

        let mut root = Dictionary::new();
        root.insert("$objects".into(), Value::Array(objs));
        let mut buf = Vec::new();
        Value::Dictionary(root)
            .to_writer_binary(&mut buf)
            .expect("serialize payload");
        buf
    }

    /// YouTube Search screen from issue #100. With `degraded` the dump is in
    /// the mid-transition state observed right after typing: every node lacks
    /// role (78) and identifier (25) attributes, so `element_type` falls back
    /// to StaticText and the snapshot exposes res: null across all nodes.
    fn youtube_search_elems(degraded: bool) -> Vec<SpecElem> {
        let mut els = vec![
            SpecElem {
                oid: 1,
                label: "YouTube",
                ident: None,
                role: None,
                frame: "{{0, 0}, {393, 852}}",
                children: vec![2, 3, 4, 10, 11],
            },
            SpecElem {
                oid: 2,
                label: "Back",
                ident: Some("id.ui.browse.back.button"),
                role: Some("Button"),
                frame: "{{16, 62}, {44, 44}}",
                children: vec![],
            },
            SpecElem {
                oid: 3,
                label: "Search YouTube",
                ident: Some("id.navigation.search.text_field"),
                role: Some("Search Field"),
                frame: "{{64, 62}, {300, 44}}",
                children: vec![],
            },
            SpecElem {
                oid: 4,
                label: "Clear search",
                ident: None,
                role: Some("Button"),
                frame: "{{340, 62}, {32, 44}}",
                children: vec![],
            },
            SpecElem {
                oid: 10,
                label: "q",
                ident: None,
                role: Some("Key"),
                frame: "{{12, 620}, {35, 48}}",
                children: vec![],
            },
            SpecElem {
                oid: 11,
                label: "m",
                ident: None,
                role: Some("Key"),
                frame: "{{95, 620}, {35, 48}}",
                children: vec![],
            },
        ];
        if degraded {
            for e in &mut els {
                e.ident = None;
                e.role = None;
            }
        }
        els
    }

    fn round(elems: &[SpecElem]) -> Vec<Vec<u8>> {
        vec![
            payload(DUMP_INITIAL, elems),
            payload(DUMP_ADDITIONAL, elems),
        ]
    }

    #[test]
    fn healthy_round_renders_roles_and_identifiers() {
        let els = decode(&round(&youtube_search_elems(false)));
        let tree = render(&els).tree;
        assert!(
            tree.contains(
                "SearchField, {{64.0, 62.0}, {300.0, 44.0}}, identifier: 'id.navigation.search.text_field', label: 'Search YouTube'"
            ),
            "healthy tree:\n{tree}"
        );
        assert!(
            tree.contains(
                "Button, {{16.0, 62.0}, {44.0, 44.0}}, identifier: 'id.ui.browse.back.button', label: 'Back'"
            ),
            "healthy tree:\n{tree}"
        );
        assert!(
            tree.contains("Key, {{12.0, 620.0}, {35.0, 48.0}}, label: 'q'"),
            "healthy tree:\n{tree}"
        );
    }

    /// Regression test for issue #100: after a healthy snapshot, a
    /// mid-transition dump whose AX payload omits role/identifier attributes
    /// must not silently replace the tree with an all-StaticText snapshot.
    #[test]
    fn transition_dump_does_not_degrade_tree_to_all_static_text() {
        let mut payloads = round(&youtube_search_elems(false));
        payloads.extend(round(&youtube_search_elems(true)));

        let els = decode(&payloads);
        let r = render(&els);
        let tree = &r.tree;
        assert!(
            tree.contains("SearchField")
                && tree.contains("identifier: 'id.navigation.search.text_field'"),
            "SearchField degraded to StaticText after transition dump:\n{tree}"
        );
        assert!(
            tree.contains("Button") && tree.contains("identifier: 'id.ui.browse.back.button'"),
            "Back button degraded to StaticText after transition dump:\n{tree}"
        );
        assert!(
            tree.contains("Key"),
            "keyboard keys degraded to StaticText after transition dump:\n{tree}"
        );
        let j = state_json(&r, "com.google.ios.youtube", serde_json::json!({}));
        assert_eq!(j["phone_state"]["keyboardVisible"], true);
    }

    #[test]
    fn state_json_warns_on_degraded_round() {
        let els = decode(&round(&youtube_search_elems(false)));
        let r = render(&els);
        let healthy = state_json(&r, "com.google.ios.youtube", serde_json::json!({}));
        assert!(healthy["warning"].is_null());

        let degraded_no_cache = state_json(
            &r,
            "com.google.ios.youtube",
            serde_json::json!({ "degraded_round": true, "retained_previous_snapshot": false }),
        );
        assert!(
            degraded_no_cache["warning"]
                .as_str()
                .is_some_and(|w| w.contains("no healthy snapshot"))
        );

        let degraded_cached = state_json(
            &r,
            "com.google.ios.youtube",
            serde_json::json!({ "degraded_round": true, "retained_previous_snapshot": true }),
        );
        assert!(
            degraded_cached["warning"]
                .as_str()
                .is_some_and(|w| w.contains("reused cached healthy snapshot"))
        );

        let recovered = state_json(
            &r,
            "com.google.ios.youtube",
            serde_json::json!({
                "degraded_round": true,
                "degraded_recovered": true,
                "retained_previous_snapshot": false
            }),
        );
        assert!(
            recovered["warning"]
                .as_str()
                .is_some_and(|w| w.contains("recovered after bounded retries"))
        );
    }

    fn elem(oid: u64, attrs: &[(&str, AxV)]) -> AxElem {
        AxElem {
            oid,
            pid: 1,
            attrs: attrs
                .iter()
                .map(|(key, value)| ((*key).to_string(), value.clone()))
                .collect(),
        }
    }

    fn text(value: &str) -> AxV {
        AxV::S(value.to_string())
    }

    #[test]
    fn quotes_field_text_that_ends_like_a_state_marker() {
        let field = |oid: u64, value: &str, enabled: bool| {
            elem(
                oid,
                &[
                    (ATTR_ROLE_DESC, text("Text Field")),
                    (ATTR_FRAME, text("{{16, 100}, {300, 44}}")),
                    (ATTR_LABEL, text("Title")),
                    (ATTR_VALUE, text(value)),
                    (ATTR_ENABLED, AxV::B(enabled)),
                ],
            )
        };
        let app = elem(
            1,
            &[
                (ATTR_FRAME, text("{{0, 0}, {402, 874}}")),
                (
                    ATTR_CHILDREN,
                    AxV::L(vec![AxV::E(2, 1), AxV::E(3, 1), AxV::E(4, 1)]),
                ),
            ],
        );
        let rendered = render(&[
            app,
            field(2, "Wi-Fi, Disabled", true),
            field(3, "Wi-Fi, Disabled", false),
            field(4, "Wi-Fi", false),
        ]);
        let lines: Vec<&str> = rendered.tree.lines().map(str::trim).collect();
        let head = "TextField, {{16.0, 100.0}, {300.0, 44.0}}, label: 'Title'";
        assert_eq!(lines[1], format!("{head}, value: 'Wi-Fi, Disabled'"));
        assert_eq!(
            lines[2],
            format!("{head}, value: 'Wi-Fi, Disabled', Disabled")
        );
        assert_eq!(lines[3], format!("{head}, value: Wi-Fi, Disabled"));
    }
}
