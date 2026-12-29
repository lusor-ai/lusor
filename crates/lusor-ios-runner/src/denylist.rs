//! Endpoint allowlist and denylist helpers for the iOS runner.
//!
//! Wraps `shared-adb-lib` for verb, command-field, and typed-text screening,
//! and mirrors the positively-defined HTTP route allowlist from the iOS runner
//! gate.

#![forbid(unsafe_code)]

use std::fmt;

/// Positively-defined `(VERB /path)` routes allowed on the iOS runner HTTP server.
pub const ALLOWED_ROUTES: &[&str] = &[
    "POST /gestures/tap",
    "POST /gestures/swipe",
    "POST /gestures/longPress",
    "POST /gestures/drag",
    "POST /inputs/type",
    "POST /inputs/secret",
    "POST /inputs/launch",
    "POST /inputs/kill",
    "POST /inputs/key",
    "POST /inputs/set_value",
    "POST /inputs/open_url",
    "GET /vision/screenshot",
    "POST /vision/screenshot",
    "GET /vision/a11y",
    "POST /vision/a11y",
    "GET /state",
    "POST /state",
    "POST /list/rows",
    "POST /list/open",
    "POST /list/scroll_to",
    "POST /nav/back",
    "GET /device/clock",
    "POST /device/clock",
    "POST /wda/getPasteboard",
    "POST /wda/setPasteboard",
    "POST /driver/settings",
    "GET /status",
    "POST /stream/start",
    "POST /stream/stop",
    "GET /stream",
    "GET /stream/clock",
    "POST /stream/screenshot/start",
    "POST /stream/screenshot/stop",
    "GET /stream/screenshot",
];

/// Allowlisted routes that cannot move keyboard focus.
pub const FOCUS_PRESERVING_ROUTES: &[&str] = &[
    "POST /inputs/type",
    "POST /inputs/key",
    "GET /vision/screenshot",
    "POST /vision/screenshot",
    "GET /vision/a11y",
    "POST /vision/a11y",
    "GET /state",
    "POST /state",
    "GET /device/clock",
    "POST /device/clock",
    "POST /driver/settings",
    "GET /status",
    "GET /stream",
    "GET /stream/clock",
    "GET /stream/screenshot",
];

/// Allowlisted routes that send no input of their own (or record their own input).
pub const INPUT_FREE_ROUTES: &[&str] = &[
    "GET /vision/screenshot",
    "POST /vision/screenshot",
    "GET /vision/a11y",
    "POST /vision/a11y",
    "GET /state",
    "POST /state",
    "GET /device/clock",
    "POST /device/clock",
    "GET /status",
    "GET /stream",
    "GET /stream/clock",
    "GET /stream/screenshot",
    "POST /list/rows",
    "POST /list/open",
    "POST /nav/back",
];

/// Allowlisted routes that perform UI actions and require a restored AX timeout.
pub const ACTING_ROUTES: &[&str] = &[
    "POST /gestures/tap",
    "POST /gestures/swipe",
    "POST /gestures/longPress",
    "POST /gestures/drag",
    "POST /inputs/type",
    "POST /inputs/secret",
    "POST /inputs/launch",
    "POST /inputs/kill",
    "POST /inputs/key",
    "POST /inputs/set_value",
    "POST /inputs/open_url",
    "POST /list/rows",
    "POST /list/open",
    "POST /list/scroll_to",
    "POST /nav/back",
];

const IOS_ALLOWED_VERBS: &[&str] = &[
    "tap",
    "swipe",
    "type",
    "launch",
    "state",
    "screenshot",
    "key",
    "back",
];

/// Policy classification for an HTTP `(verb, path)` route.
#[allow(clippy::struct_excessive_bools)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RoutePolicy {
    /// Whether the route is in the endpoint allowlist.
    pub allowed: bool,
    /// Whether the route may change UI focus (false for focus-preserving routes).
    pub changes_ui: bool,
    /// Whether the route counts as sending input (false for input-free routes).
    pub sends_input: bool,
    /// Whether the route performs an action that requires a restored AX timeout.
    pub is_acting: bool,
}

/// Denylist validation failure returned by [`validate_verb`], [`validate_field`],
/// and [`validate_text`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DenylistError {
    /// Human-readable reason for the denial.
    pub reason: String,
}

impl fmt::Display for DenylistError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.reason)
    }
}

impl std::error::Error for DenylistError {}

fn matches_route_list(list: &[&str], verb: &str, path: &str) -> bool {
    if verb.is_empty() || path.is_empty() {
        return false;
    }
    list.iter().any(|entry| {
        entry
            .strip_prefix(verb)
            .and_then(|rest| rest.strip_prefix(' '))
            == Some(path)
    })
}

/// Returns `true` when `(verb, path)` is in the positively-defined endpoint allowlist.
/// Fails closed on empty inputs.
#[must_use]
pub fn is_route_allowed(verb: &str, path: &str) -> bool {
    matches_route_list(ALLOWED_ROUTES, verb, path)
}

/// Returns `true` when `(verb, path)` preserves keyboard focus.
#[must_use]
pub fn is_focus_preserving_route(verb: &str, path: &str) -> bool {
    matches_route_list(FOCUS_PRESERVING_ROUTES, verb, path)
}

/// Returns `true` when `(verb, path)` sends no input of its own.
#[must_use]
pub fn is_input_free_route(verb: &str, path: &str) -> bool {
    matches_route_list(INPUT_FREE_ROUTES, verb, path)
}

/// Returns `true` when `(verb, path)` is an acting route requiring a restored AX timeout.
#[must_use]
pub fn is_acting_route(verb: &str, path: &str) -> bool {
    matches_route_list(ACTING_ROUTES, verb, path)
}

/// Classifies an HTTP route across allowlist, focus, input, and acting sets.
#[must_use]
pub fn route_policy(verb: &str, path: &str) -> RoutePolicy {
    let allowed = is_route_allowed(verb, path);
    if !allowed {
        return RoutePolicy {
            allowed: false,
            changes_ui: false,
            sends_input: false,
            is_acting: false,
        };
    }
    RoutePolicy {
        allowed: true,
        changes_ui: !is_focus_preserving_route(verb, path),
        sends_input: !is_input_free_route(verb, path),
        is_acting: is_acting_route(verb, path),
    }
}

/// Formats the standard HTTP 403 policy-denial message for an unallowed route.
#[must_use]
pub fn denied_route_message(verb: Option<&str>, path: Option<&str>) -> String {
    let verb = verb.filter(|s| !s.is_empty()).unwrap_or("?");
    let path = path.filter(|s| !s.is_empty()).unwrap_or("?");
    format!("denied_by_policy: {verb} {path} is outside the Lusor endpoint allowlist")
}

/// Returns `true` when `verb` is in the positively-defined iOS verb set.
#[must_use]
pub fn is_verb_allowed(verb: &str) -> bool {
    let normalized = verb.trim().to_ascii_lowercase();
    IOS_ALLOWED_VERBS.contains(&normalized.as_str())
}

/// Validates `verb` against the positively-defined iOS verb set.
///
/// # Errors
///
/// Returns [`DenylistError`] when `verb` is empty or outside the allowed iOS verbs.
pub fn validate_verb(verb: &str) -> Result<(), DenylistError> {
    if is_verb_allowed(verb) {
        Ok(())
    } else {
        Err(DenylistError {
            reason: "not in the iOS verb set (tap/swipe/type/launch/state/screenshot/key/back)"
                .to_owned(),
        })
    }
}

/// Validates a command-shaped field (bundle identifier, rect string) through `shared-adb-lib`.
///
/// # Errors
///
/// Returns [`DenylistError`] when `shared-adb-lib` blocks the field.
pub fn validate_field(field: &str) -> Result<(), DenylistError> {
    shared_adb_lib::validate_command(field).map_err(|err| DenylistError { reason: err.reason })
}

/// Validates free text typed into the UI for transport safety (size limit and C0 controls)
/// through `shared-adb-lib`.
///
/// # Errors
///
/// Returns [`DenylistError`] when the payload exceeds 64 KiB or contains disallowed C0
/// control characters (including NUL).
pub fn validate_text(text: &str) -> Result<(), DenylistError> {
    shared_adb_lib::ios_ffi::validate_ios_text(text).map_err(|reason| DenylistError { reason })
}

/// Longest `POST /inputs/open_url` address accepted, in characters.
///
/// Matches the published `openUrl` contract in `packages/sdk/src/api/types/DirectOpenUrl.ts`
/// and `docs/interact/direct.mdx`, so the runner is never looser than the documented limit.
pub const MAX_URL_CHARS: usize = 2048;

/// Schemes `POST /inputs/open_url` opens on an iPhone.
///
/// Positively defined, like every other policy set in this module. The published contract
/// already says "An iPhone opens a custom scheme only where its driver can; elsewhere the
/// action fails with `not_supported`", so a web-only runner leg is documentation-conformant.
/// Widening this set is a product decision, not a runner one: a custom scheme hands the
/// address to whichever app claims it, and the runner cannot tell navigation from action.
pub const ALLOWED_URL_SCHEMES: &[&str] = &["http", "https"];

/// RFC 3986 characters accepted in an address, mirroring `URL_CHARS` in
/// `packages/local/src/shortcuts.ts`. Note that `&` is legitimate here: an address is not a
/// shell word, so [`validate_field`] (a shell-command screen) must never be used on one.
fn is_rfc3986_char(c: char) -> bool {
    c.is_ascii_alphanumeric()
        || matches!(
            c,
            '-' | '.'
                | '_'
                | '~'
                | ':'
                | '/'
                | '?'
                | '#'
                | '['
                | ']'
                | '@'
                | '!'
                | '('
                | ')'
                | '*'
                | '+'
                | ','
                | '='
                | '%'
                | '&'
        )
}

/// Splits `url` into its lowercased scheme and the rest, mirroring the `SCHEME` pattern in
/// `packages/local/src/shortcuts.ts` (`^([A-Za-z][A-Za-z0-9+.-]*):(.+)$`).
fn split_scheme(url: &str) -> Option<(String, &str)> {
    let colon = url.find(':')?;
    let (scheme, rest) = url.split_at(colon);
    let rest = &rest[1..];
    if scheme.is_empty() || rest.is_empty() {
        return None;
    }
    let mut chars = scheme.chars();
    if !chars.next()?.is_ascii_alphabetic() {
        return None;
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-')) {
        return None;
    }
    Some((scheme.to_ascii_lowercase(), rest))
}

/// Validates an address for `POST /inputs/open_url`.
///
/// Ports `checkUrl` in `packages/local/src/shortcuts.ts` rule for rule, then narrows the
/// scheme to [`ALLOWED_URL_SCHEMES`]. The port lives here rather than only beside the
/// host-side screen because this is the trust boundary: the runner answers on an
/// unauthenticated loopback socket and must not rely on a caller having screened anything.
///
/// # Errors
///
/// Returns [`DenylistError`] when the address is empty, longer than [`MAX_URL_CHARS`],
/// carries whitespace or a control character, holds a character outside RFC 3986, has a
/// malformed percent escape, has no scheme, uses a scheme outside [`ALLOWED_URL_SCHEMES`],
/// or is a web address with no host or with embedded credentials.
pub fn validate_url(url: &str) -> Result<(), DenylistError> {
    fn deny(reason: String) -> Result<(), DenylistError> {
        Err(DenylistError { reason })
    }

    if url.is_empty() {
        return deny("url must be a non-empty string".to_owned());
    }
    if url.chars().count() > MAX_URL_CHARS {
        return deny(format!("url is longer than {MAX_URL_CHARS} characters"));
    }
    if url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return deny(
            "url may not contain whitespace, control characters, quotes, backticks, \
             backslashes, <, >, $, ; or |"
                .to_owned(),
        );
    }
    if !url.chars().all(is_rfc3986_char) {
        return deny(
            "url may hold only RFC 3986 characters; percent-encode anything else".to_owned(),
        );
    }
    let bytes = url.as_bytes();
    for (i, b) in bytes.iter().enumerate() {
        if *b == b'%'
            && !bytes
                .get(i + 1..i + 3)
                .is_some_and(|pair| pair.iter().all(u8::is_ascii_hexdigit))
        {
            return deny("url has a malformed percent escape".to_owned());
        }
    }

    let Some((scheme, rest)) = split_scheme(url) else {
        return deny(
            "url needs an RFC 3986 scheme followed by a target, such as https://example.com"
                .to_owned(),
        );
    };
    if !ALLOWED_URL_SCHEMES.contains(&scheme.as_str()) {
        return deny(format!(
            "the {scheme}: scheme is not opened on an iPhone; this runner opens {}",
            ALLOWED_URL_SCHEMES.join(" and ")
        ));
    }

    // Both allowed schemes are hierarchical, so the authority runs from after "//" to the
    // first "/", "?" or "#". Mirrors the host and userinfo rules in `checkUrl`.
    let Some(after_slashes) = rest.strip_prefix("//") else {
        return deny("a web address needs a host".to_owned());
    };
    let authority = after_slashes
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default();
    if authority.contains('@') {
        return deny("a web address may not carry a user name or password".to_owned());
    }
    let host = authority.split(':').next().unwrap_or_default();
    if host.is_empty() {
        return deny("a web address needs a host".to_owned());
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlist_permits_lusor_routes_and_denies_session_routes() {
        assert!(is_route_allowed("POST", "/gestures/tap"));
        assert!(is_route_allowed("GET", "/status"));
        assert!(is_route_allowed("POST", "/driver/settings"));
        assert!(is_route_allowed("GET", "/stream/screenshot"));

        assert!(!is_route_allowed("POST", "/session"));
        assert!(!is_route_allowed("POST", "/session/abc/wda/tap"));
        assert!(!is_route_allowed("DELETE", "/gestures/tap"));
        assert!(!is_route_allowed("", "/state"));
        assert!(!is_route_allowed("GET", ""));
    }

    #[test]
    fn open_url_is_an_allowed_acting_route_that_moves_focus_and_counts_as_input() {
        let open_url = route_policy("POST", "/inputs/open_url");
        assert!(open_url.allowed);
        // Opening an address hands the screen to another app, so a cached
        // keyboard-focus proof is stale.
        assert!(open_url.changes_ui);
        assert!(open_url.sends_input);
        assert!(open_url.is_acting);

        // Same classification as the neighbouring app-foregrounding route.
        assert_eq!(open_url, route_policy("POST", "/inputs/launch"));

        assert!(!is_route_allowed("GET", "/inputs/open_url"));
    }

    #[test]
    fn open_url_is_not_in_the_frozen_ios_verb_set() {
        // The FFI verb list is shared with the ios-portal runner and frozen, so the
        // handler carries no validate_verb call and this must stay false.
        assert!(!is_verb_allowed("open_url"));
    }

    #[test]
    fn url_screen_accepts_the_web_addresses_the_published_contract_allows() {
        assert!(validate_url("https://example.com").is_ok());
        assert!(validate_url("http://example.com/path").is_ok());
        assert!(validate_url("https://example.com/search?q=coffee").is_ok());
        assert!(validate_url("https://example.com:8443/a").is_ok());
        assert!(validate_url("https://example.com/a#frag").is_ok());
        assert!(validate_url("HTTPS://example.com").is_ok());
        assert!(validate_url("https://example.com/caf%C3%A9").is_ok());
        assert!(validate_url(&format!("https://example.com/{}", "a".repeat(2048 - 20))).is_ok());
    }

    #[test]
    fn url_screen_accepts_the_ampersand_the_shell_field_screen_refuses() {
        // An address is not a shell word. validate_field is a command screen: it refuses
        // "&", which would reject any address carrying two query parameters. This is why
        // open_url screens with validate_url and never with validate_field.
        let two_params = "https://www.example.com/watch?v=abc&t=30s";
        assert!(validate_url(two_params).is_ok());
        assert!(validate_field(two_params).is_err());
    }

    #[test]
    fn url_screen_refuses_schemes_this_runner_does_not_open() {
        for url in [
            "tel:+15551234567",
            "sms:+15551234567",
            "mailto:someone@example.com",
            "shortcuts://run-shortcut?name=Test",
            "itms-services://?action=download-manifest",
            "spotify:track:abc",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/plain,hi",
            "app://clipboard",
        ] {
            let err = validate_url(url).expect_err(url);
            assert!(
                err.reason.contains("is not opened on an iPhone"),
                "{url}: {err}"
            );
        }
    }

    #[test]
    fn url_screen_refuses_malformed_and_unsafe_addresses() {
        assert!(validate_url("").is_err());
        assert!(validate_url("example.com").is_err());
        assert!(validate_url("https://").is_err());
        assert!(validate_url("https:///path").is_err());
        assert!(validate_url("https://user:pw@example.com").is_err());
        assert!(validate_url("https://user@example.com").is_err());
        assert!(validate_url("https://example.com/a b").is_err());
        assert!(validate_url("https://example.com/a\tb").is_err());
        assert!(validate_url("https://example.com/a\nb").is_err());
        assert!(validate_url("https://example.com/%zz").is_err());
        assert!(validate_url("https://example.com/%4").is_err());
        assert!(validate_url("https://example.com/<script>").is_err());
        assert!(validate_url("https://example.com/a'b").is_err());
        assert!(validate_url("https://example.com/a`b").is_err());
        assert!(validate_url("https://example.com/a|b").is_err());
        assert!(validate_url("https://example.com/a;b").is_err());
        assert!(validate_url("https://example.com/a$b").is_err());
        assert!(validate_url("https://example.com/a\\b").is_err());
        // Non-ASCII must be percent-encoded, as the published contract requires.
        assert!(validate_url("https://exämple.com").is_err());
        assert!(validate_url(&format!("https://example.com/{}", "a".repeat(2048))).is_err());
        // A NUL would be truncated by UTF8String on the caller's side; refuse it here too.
        assert!(validate_url("https://example.com/a\0b").is_err());
    }

    #[test]
    fn route_policy_classifies_reads_inputs_and_actions() {
        let state = route_policy("POST", "/state");
        assert!(state.allowed);
        assert!(!state.changes_ui);
        assert!(!state.sends_input);
        assert!(!state.is_acting);

        let tap = route_policy("POST", "/gestures/tap");
        assert!(tap.allowed);
        assert!(tap.changes_ui);
        assert!(tap.sends_input);
        assert!(tap.is_acting);

        let type_route = route_policy("POST", "/inputs/type");
        assert!(type_route.allowed);
        assert!(!type_route.changes_ui);
        assert!(type_route.sends_input);
        assert!(type_route.is_acting);

        let rows = route_policy("POST", "/list/rows");
        assert!(rows.allowed);
        assert!(rows.changes_ui);
        assert!(!rows.sends_input);
        assert!(rows.is_acting);

        let denied = route_policy("POST", "/session");
        assert!(!denied.allowed);
        assert!(!denied.changes_ui);
        assert!(!denied.sends_input);
        assert!(!denied.is_acting);
    }

    #[test]
    fn denied_route_message_formats_missing_components() {
        assert_eq!(
            denied_route_message(Some("POST"), Some("/session")),
            "denied_by_policy: POST /session is outside the Lusor endpoint allowlist"
        );
        assert_eq!(
            denied_route_message(None, Some("")),
            "denied_by_policy: ? ? is outside the Lusor endpoint allowlist"
        );
    }

    #[test]
    fn wraps_shared_adb_lib_validators() {
        assert!(validate_verb("tap").is_ok());
        assert!(validate_verb("  SWIPE ").is_ok());
        assert!(validate_verb("shell").is_err());

        assert!(validate_field("com.apple.Preferences").is_ok());
        assert!(validate_field("rm -rf /").is_err());
        assert!(validate_field("com.apple.Preferences$(id)").is_err());

        assert!(validate_text("hello $(world)\nline 2\t!").is_ok());
        assert!(validate_text("bad\0nul").is_err());
        assert!(validate_text("bad\x07bell").is_err());
    }
}
