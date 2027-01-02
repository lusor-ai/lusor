//! Android Debug Bridge (`adb`) parsers and fixed-argument command wrappers.
//!
//! Supports Android phones connected over Wi-Fi (`adb connect` and Wireless
//! Debugging), USB `adb`, and Android Emulators. All command invocations pass
//! fixed argument arrays to `std::process::Command` with bounded timeouts and
//! guaranteed child reaping.

use std::collections::HashSet;
#[cfg(any(windows, test))]
use std::ffi::OsStr;
use std::fmt;
use std::io::Read;
#[cfg(any(windows, test))]
use std::net::SocketAddr;
#[cfg(any(windows, test))]
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

use lusor_format::{format_elements, FormatOptions, FormatResult, PressKey, StructuredNode};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::interact::Frame;
use crate::uiautomator::{
    active_split_pane, has_active_window, parse_uiautomator_hierarchy, ScreenSize,
};

const START_ADB_HINT: &str = "Start the adb server (adb start-server) and reconnect your Android phone over Wi-Fi (adb connect or Wireless Debugging), USB, or an Android Emulator.";
const DEFAULT_ADB_TIMEOUT: Duration = Duration::from_secs(20);
const FORM_FACTOR_PROBE_TIMEOUT: Duration = Duration::from_secs(2);
const HARDWARE_SERIAL_PROBE_TIMEOUT: Duration = Duration::from_secs(2);
const ADB_MDNS_TLS_CONNECT_MARKER: &str = "._adb-tls-connect._tcp";
const FOREGROUND_APP_TIMEOUT: Duration = Duration::from_secs(3);
const DISPLAY_SIZE_TIMEOUT: Duration = Duration::from_secs(3);
const FORM_FACTOR_PROBE_CMD: &str = r#"echo "ch=$(getprop ro.build.characteristics)"; echo "mf=$(getprop ro.product.manufacturer)"; echo "md=$(getprop ro.product.model)"; echo "qemu=$(getprop ro.boot.qemu),$(getprop ro.kernel.qemu)"; cmd device_state print-states 2>/dev/null; pm list features 2>/dev/null"#;
/// Fixed `adb shell` command that reads the current resumed Android activity.
pub const ANDROID_FOREGROUND_COMMAND: &str =
    "dumpsys activity activities | grep -m1 -E 'topResumedActivity=|mResumedActivity:'";
/// Fixed `adb shell` command that reads display sizes and split/multi-window task modes.
pub const ANDROID_DISPLAY_SIZE_COMMAND: &str =
    "dumpsys window displays | grep -E 'mDisplayId=|cur=|mode=(multi-window|split-screen-)'";
/// Fixed `adb shell` command that reads where the on-screen keyboard is on each Android display.
pub const ANDROID_SOFT_KEYBOARD_COMMAND: &str =
    "dumpsys window displays | grep -E 'mDisplayId=|InsetsSource .*type=(ime|ITYPE_IME) '";
/// Fixed `adb shell` command that reads the text field currently connected to the keyboard.
pub const ANDROID_TEXT_INPUT_COMMAND: &str =
    "dumpsys input_method | grep -E 'mServedInputConnection(Wrapper)?=|mInputShown='";
/// Fixed `adb shell` command that prints `true` or `false` for whether the Android screen is on.
pub const ANDROID_SCREEN_STATE_COMMAND: &str = "cmd deviceidle get screen";
/// App names resolved on the device through a standard intent, with an optional fallback package.
pub const ANDROID_SYSTEM_APP_INTENTS: &[(&str, &str, Option<&str>)] = &[
    (
        "clock",
        "-a android.intent.action.SHOW_ALARMS",
        Some("com.google.android.deskclock"),
    ),
    (
        "camera",
        "-a android.media.action.STILL_IMAGE_CAMERA",
        Some("com.android.camera2"),
    ),
    (
        "phone",
        "-a android.intent.action.DIAL",
        Some("com.google.android.dialer"),
    ),
    (
        "dialer",
        "-a android.intent.action.DIAL",
        Some("com.google.android.dialer"),
    ),
    (
        "contacts",
        "-a android.intent.action.MAIN -c android.intent.category.APP_CONTACTS",
        Some("com.google.android.contacts"),
    ),
    (
        "maps",
        "-a android.intent.action.MAIN -c android.intent.category.APP_MAPS",
        Some("com.google.android.apps.maps"),
    ),
    (
        "mail",
        "-a android.intent.action.MAIN -c android.intent.category.APP_EMAIL",
        None,
    ),
    (
        "email",
        "-a android.intent.action.MAIN -c android.intent.category.APP_EMAIL",
        None,
    ),
    (
        "calculator",
        "-a android.intent.action.MAIN -c android.intent.category.APP_CALCULATOR",
        None,
    ),
    (
        "files",
        "-a android.intent.action.MAIN -c android.intent.category.APP_FILES",
        Some("com.google.android.documentsui"),
    ),
];
/// Android system packages that host runtime permission prompts.
pub const ANDROID_PERMISSION_PROMPT_PACKAGES: &[&str] = &[
    "com.google.android.permissioncontroller",
    "com.android.permissioncontroller",
    "com.google.android.packageinstaller",
    "com.android.packageinstaller",
];
const MAX_ADB_OUTPUT_BYTES: u64 = 16 * 1024 * 1024;
/// Maximum `KEYCODE_DEL` count sent when clearing a focused field without `keycombination`.
pub const CLEAR_FALLBACK_DEL_COUNT: usize = 200;
const MAX_URL_CHARS: usize = 4_096;
const DEFAULT_SWIPE_AMOUNT: f32 = 0.55;
const DEFAULT_SWIPE_DURATION_MS: u32 = 300;
// INVARIANT: Keep centered swipe endpoints inside [0.15, 0.85] so large amounts cannot trigger Android status-bar, nav-bar, or edge back gestures.
const SWIPE_SAFE_VERTICAL_INSET: f64 = 0.15;
const SWIPE_SAFE_HORIZONTAL_INSET: f64 = 0.15;
const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
/// Maximum allowed text length in UTF-16 code units for `type` and `fill`.
pub const MAX_TEXT_CHARS: usize = 8_192;

const KEYCODE_HOME: u32 = 3;
const KEYCODE_BACK: u32 = 4;
const KEYCODE_ENTER: u32 = 66;
const KEYCODE_DEL: u32 = 67;
const KEYCODE_TAB: u32 = 61;
const KEYCODE_SPACE: u32 = 62;
const KEYCODE_ESCAPE: u32 = 111;
const KEYCODE_APP_SWITCH: u32 = 187;
const KEYCODE_MENU: u32 = 82;
const KEYCODE_SEARCH: u32 = 84;
const KEYCODE_POWER: u32 = 26;
const KEYCODE_VOLUME_UP: u32 = 24;
const KEYCODE_VOLUME_DOWN: u32 = 25;
const KEYCODE_DPAD_UP: u32 = 19;
const KEYCODE_DPAD_DOWN: u32 = 20;
const KEYCODE_DPAD_LEFT: u32 = 21;
const KEYCODE_DPAD_RIGHT: u32 = 22;
const KEYCODE_DPAD_CENTER: u32 = 23;
const KEYCODE_MEDIA_PLAY_PAUSE: u32 = 85;
const KEYCODE_MEDIA_NEXT: u32 = 87;
const KEYCODE_MEDIA_PREVIOUS: u32 = 88;
const KEYCODE_MEDIA_REWIND: u32 = 89;
const KEYCODE_MEDIA_FAST_FORWARD: u32 = 90;
const KEYCODE_MEDIA_PLAY: u32 = 126;
const KEYCODE_MEDIA_PAUSE: u32 = 127;
const KEYCODE_VOLUME_MUTE: u32 = 164;
const KEYCODE_INFO: u32 = 165;
const KEYCODE_CHANNEL_UP: u32 = 166;
const KEYCODE_CHANNEL_DOWN: u32 = 167;
const KEYCODE_GUIDE: u32 = 172;
const KEYCODE_CAPTIONS: u32 = 175;
const KEYCODE_SLEEP: u32 = 223;
const KEYCODE_WAKEUP: u32 = 224;
const KEYCODE_STEM_PRIMARY: u32 = 264;
const KEYCODE_STEM_1: u32 = 265;
const KEYCODE_STEM_2: u32 = 266;
const KEYCODE_STEM_3: u32 = 267;
const KEYCODE_0: u32 = 7;
const KEYCODE_A: u32 = 29;
const KEYCODE_ALT_LEFT: u32 = 57;
const KEYCODE_SHIFT_LEFT: u32 = 59;
const KEYCODE_V: u32 = 50;
const KEYCODE_CTRL_LEFT: u32 = 113;
const KEYCODE_MOVE_END: u32 = 123;
const KEYCODE_MOVE_HOME: u32 = 122;
const KEYCODE_FORWARD_DEL: u32 = 112;
const KEYCODE_PAGE_UP: u32 = 92;
const KEYCODE_PAGE_DOWN: u32 = 93;
const KEYCODE_F1: u32 = 131;
const KEYCODE_COMMA: u32 = 55;
const KEYCODE_PERIOD: u32 = 56;
const KEYCODE_GRAVE: u32 = 68;
const KEYCODE_MINUS: u32 = 69;
const KEYCODE_EQUALS: u32 = 70;
const KEYCODE_LEFT_BRACKET: u32 = 71;
const KEYCODE_RIGHT_BRACKET: u32 = 72;
const KEYCODE_BACKSLASH: u32 = 73;
const KEYCODE_SEMICOLON: u32 = 74;
const KEYCODE_APOSTROPHE: u32 = 75;
const KEYCODE_SLASH: u32 = 76;
const KEYCODE_PASTE: u32 = 279;
const ANDROID_KEYCOMBINATION_MIN_SDK: u32 = 33;

/// Errors returned by [`AdbClient`] and `adb` input validation helpers.
#[derive(Debug, Error)]
pub enum AdbError {
    /// The `adb` executable could not be found on `PATH`.
    #[error("adb binary not found on PATH")]
    NotFound,
    /// An OS I/O error occurred while invoking `adb`.
    #[error("adb process error: {0}")]
    Io(#[from] std::io::Error),
    /// An `adb` command exceeded its configured timeout and was terminated.
    #[error("adb {command} timed out after {timeout_ms} ms")]
    TimedOut {
        /// Short name of the subcommand that timed out.
        command: String,
        /// Timeout duration in milliseconds.
        timeout_ms: u64,
    },
    /// An `adb` command exited non-zero or reported an on-device error.
    #[error("adb {command} failed: {detail}")]
    CommandFailed {
        /// Short name of the subcommand that failed.
        command: String,
        /// Process exit code, if available.
        code: Option<i32>,
        /// First diagnostic line returned by `adb`.
        detail: String,
    },
    /// A caller-supplied argument failed validation before invoking `adb`.
    #[error("invalid adb argument: {0}")]
    InvalidInput(String),
    /// Output from `adb` could not be parsed.
    #[error("failed to parse adb output: {0}")]
    Parse(String),
    /// Bare untargeted typing was refused because an Android permission prompt is in front.
    #[error("{}", android_permission_prompt_type_error(package))]
    PermissionPrompt {
        /// Foreground Android package name of the active permission prompt.
        package: String,
    },
}

impl AdbError {
    /// Returns a recovery step when the error names a cause that has its own.
    #[must_use]
    pub fn recovery_hint(&self) -> Option<&'static str> {
        match self {
            Self::CommandFailed { detail, .. } if detail.contains("Address already in use") => Some(
                "Another program is using the adb server's port (5037 by default). Stop that program, then re-run lusor doctor.",
            ),
            _ => None,
        }
    }
}

/// Physical or virtual device form factor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FormFactor {
    /// Smartphone.
    Phone,
    /// Tablet (iPad or Android tablet).
    Tablet,
    /// Television or set-top box (Android TV, Fire TV, Apple TV).
    Tv,
    /// Smartwatch (Wear OS or Apple Watch).
    Watch,
    /// Spatial computing headset (Apple Vision Pro).
    Vision,
    /// Foldable phone or dual-screen mobile device.
    Foldable,
    /// Desktop or laptop device.
    Desktop,
}

impl FormFactor {
    /// Returns the lowercase wire label for this form factor.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Phone => "phone",
            Self::Tablet => "tablet",
            Self::Tv => "tv",
            Self::Watch => "watch",
            Self::Vision => "vision",
            Self::Foldable => "foldable",
            Self::Desktop => "desktop",
        }
    }
}

impl fmt::Display for FormFactor {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Operating system variant reported on a device.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum DeviceOs {
    /// Standard Android (phone, tablet, foldable, or desktop).
    #[serde(rename = "android")]
    Android,
    /// Android TV / Google TV (`android.software.leanback`).
    #[serde(rename = "android-tv")]
    AndroidTv,
    /// Amazon Fire TV / Fire OS TV (`amazon.hardware.fire_tv`).
    #[serde(rename = "fire-tv")]
    FireTv,
    /// Wear OS smartwatch (`android.hardware.type.watch`).
    #[serde(rename = "wear-os")]
    WearOs,
    /// Apple iOS (iPhone).
    #[serde(rename = "ios")]
    Ios,
    /// Apple iPadOS (iPad).
    #[serde(rename = "ipados")]
    IpadOs,
    /// Apple tvOS (Apple TV).
    #[serde(rename = "tvos")]
    TvOs,
    /// Apple watchOS (Apple Watch).
    #[serde(rename = "watchos")]
    WatchOs,
    /// Apple visionOS (Apple Vision Pro).
    #[serde(rename = "visionos")]
    VisionOs,
}

impl DeviceOs {
    /// Returns the canonical wire identifier for this OS variant.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Android => "android",
            Self::AndroidTv => "android-tv",
            Self::FireTv => "fire-tv",
            Self::WearOs => "wear-os",
            Self::Ios => "ios",
            Self::IpadOs => "ipados",
            Self::TvOs => "tvos",
            Self::WatchOs => "watchos",
            Self::VisionOs => "visionos",
        }
    }

    /// Returns a human-readable OS display label (for example `Android TV`, `Fire TV`, `tvOS`).
    #[must_use]
    pub const fn display_label(self) -> &'static str {
        match self {
            Self::Android => "Android",
            Self::AndroidTv => "Android TV",
            Self::FireTv => "Fire TV",
            Self::WearOs => "Wear OS",
            Self::Ios => "iOS",
            Self::IpadOs => "iPadOS",
            Self::TvOs => "tvOS",
            Self::WatchOs => "watchOS",
            Self::VisionOs => "visionOS",
        }
    }
}

impl fmt::Display for DeviceOs {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Transport classification for an attached `adb` device.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AdbConnection {
    /// Local Android Emulator (`emulator-*`).
    Emulator,
    /// Android phone connected over Wi-Fi (`host:port` or mDNS TLS service).
    Wifi,
    /// Android phone connected over USB.
    Usb,
}

/// Authorization and connectivity state reported by `adb devices -l`.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum AdbDeviceState {
    /// Authorized and ready (`device`).
    Device,
    /// Device is offline (`offline`).
    Offline,
    /// USB or Wireless Debugging prompt has not been accepted (`unauthorized`).
    Unauthorized,
    /// Missing host device permissions (`no permissions`).
    NoPermissions,
    /// Any other state reported by `adb` (for example `recovery` or `sideload`).
    Other(String),
}

impl AdbDeviceState {
    /// Returns the wire string reported by `adb devices`.
    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Device => "device",
            Self::Offline => "offline",
            Self::Unauthorized => "unauthorized",
            Self::NoPermissions => "no permissions",
            Self::Other(other) => other.as_str(),
        }
    }

    /// Returns `true` when the device is authorized and ready (`device`).
    #[must_use]
    pub const fn is_authorized(&self) -> bool {
        matches!(self, Self::Device)
    }

    /// Returns the recovery hint matching `lusor doctor` for this state.
    #[must_use]
    pub fn recovery_hint(&self) -> Option<&'static str> {
        if self.is_authorized() {
            None
        } else {
            Some(adb_recovery_hint(self))
        }
    }
}

impl Serialize for AdbDeviceState {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for AdbDeviceState {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.as_str() {
            "device" => Self::Device,
            "offline" => Self::Offline,
            "unauthorized" => Self::Unauthorized,
            "no permissions" => Self::NoPermissions,
            _ => Self::Other(raw),
        })
    }
}

/// One device entry parsed from `adb devices -l`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdbDevice {
    /// Serial identifier passed to `adb -s`.
    pub serial: String,
    /// Current `adb` connection state.
    pub state: AdbDeviceState,
    /// Classified transport (`wifi`, `usb`, or `emulator`).
    pub connection: AdbConnection,
    /// Device model token if reported by `adb devices -l`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Product token if reported by `adb devices -l`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub product: Option<String>,
    /// Device code name if reported by `adb devices -l`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device: Option<String>,
    /// Transport ID if reported by `adb devices -l`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transport_id: Option<String>,
    /// Detected hardware form factor when probed (`phone`, `tablet`, `tv`, `watch`, `foldable`, `desktop`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub form_factor: Option<FormFactor>,
    /// Detected OS variant when probed (`android`, `android-tv`, `fire-tv`, `wear-os`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_os: Option<DeviceOs>,
}

/// Captured Android UI hierarchy with parsed nodes and formatted element tree.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AndroidUiCapture {
    /// Parsed visible accessibility nodes.
    pub nodes: Vec<StructuredNode>,
    /// Formatted element tree and interactive index map from `lusor-format`.
    pub formatted: FormatResult,
    /// Effective display dimensions after accounting for rotation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screen: Option<ScreenSize>,
    /// Dominant foreground package name inferred from visible nodes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package_name: Option<String>,
    /// Display rotation (`0..=3`).
    pub rotation: u32,
}

/// Cardinal gesture direction for [`AdbClient::swipe_direction`].
///
/// Directions describe the finger motion across the screen:
/// - [`Self::Up`] moves the finger from a lower `y` position toward an upper `y` position
///   (scrolling content downward).
/// - [`Self::Down`] moves the finger from an upper `y` position toward a lower `y` position
///   (scrolling content upward).
/// - [`Self::Left`] moves the finger from a right `x` position toward a left `x` position.
/// - [`Self::Right`] moves the finger from a left `x` position toward a right `x` position.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SwipeDirection {
    /// Finger moves upward (lower `y` to upper `y`), scrolling content down.
    Up,
    /// Finger moves downward (upper `y` to lower `y`), scrolling content up.
    Down,
    /// Finger moves leftward (right `x` to left `x`).
    Left,
    /// Finger moves rightward (left `x` to right `x`).
    Right,
}

impl SwipeDirection {
    /// Parses a case-insensitive cardinal direction (`up`, `down`, `left`, `right`).
    #[must_use]
    pub fn parse_str(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "up" => Some(Self::Up),
            "down" => Some(Self::Down),
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            _ => None,
        }
    }
}

/// Read-only diagnostic probe for one authorized Android device.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AndroidDeviceProbe {
    /// Serial identifier passed to `adb -s`.
    pub serial: String,
    /// Classified transport (`wifi`, `usb`, or `emulator`).
    pub connection: AdbConnection,
    /// Device model token if reported by `adb devices -l`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Detected hardware form factor when probed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub form_factor: Option<FormFactor>,
    /// Detected OS variant when probed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_os: Option<DeviceOs>,
    /// Android version release string (`ro.build.version.release`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub android_release: Option<String>,
    /// Android API level (`ro.build.version.sdk`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sdk_level: Option<u32>,
    /// Active display dimensions from `wm size`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screen: Option<ScreenSize>,
    /// Whether `cmd clipboard` shell support is available (read-only check).
    pub clipboard_supported: bool,
    /// Whether `input keycombination` supports Ctrl+V (`API >= 33`).
    pub ctrl_v_supported: bool,
    /// Whether `capture_ui` succeeded on this device.
    pub ui_tree_ok: bool,
    /// Wall-clock duration of `capture_ui` in milliseconds.
    pub ui_tree_ms: u64,
    /// Interactive element count parsed by `capture_ui`.
    pub ui_tree_elements: usize,
    /// Error message when `capture_ui` failed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ui_tree_error: Option<String>,
}

/// Zero-LLM-key, zero-account Android readiness report for `doctor android`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AndroidDoctorReport {
    /// `true` when `adb` is available, a target device is authorized, and `capture_ui` succeeded.
    pub ok: bool,
    /// Whether the `adb` binary was found on `PATH`.
    pub adb_available: bool,
    /// First non-empty line reported by `adb version`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adb_version: Option<String>,
    /// OS-specific installation hint when `adb` is missing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adb_install_hint: Option<String>,
    /// Number of authorized (`device`) Android targets.
    pub authorized_count: usize,
    /// Total number of Android targets reported by `adb devices -l`.
    pub total_count: usize,
    /// All Android targets reported by `adb devices -l`.
    pub devices: Vec<AdbDevice>,
    /// Deduplicated recovery steps for unauthorized or offline devices.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recovery_steps: Vec<String>,
    /// Probe results for the selected authorized Android target.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_probe: Option<AndroidDeviceProbe>,
    /// Single-line human-readable readiness summary.
    pub summary: String,
    /// Actionable remediation hint when `ok` is `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
}

/// Validates user-supplied text before sending a text action to a device.
///
/// # Errors
///
/// Returns [`AdbError::InvalidInput`] if `text` is empty, contains a NUL byte, or exceeds
/// [`MAX_TEXT_CHARS`] UTF-16 code units.
pub fn validate_text(text: &str) -> Result<(), AdbError> {
    if text.is_empty() {
        return Err(AdbError::InvalidInput("text must not be empty".to_string()));
    }
    if text.contains('\0') {
        return Err(AdbError::InvalidInput(
            "text must not contain NUL bytes".to_string(),
        ));
    }
    if text.encode_utf16().count() > MAX_TEXT_CHARS {
        return Err(AdbError::InvalidInput(format!(
            "text must be at most {MAX_TEXT_CHARS} characters"
        )));
    }
    Ok(())
}

/// Validates user-supplied text before sending any tap, clear, or text action to Android.
///
/// # Errors
///
/// Returns [`AdbError::InvalidInput`] if `text` fails [`validate_text`] or contains a horizontal
/// tab (`\t`), which shifts Android input focus to the next control.
pub fn validate_android_text(text: &str) -> Result<(), AdbError> {
    validate_text(text)?;
    if text.contains('\t') {
        return Err(AdbError::InvalidInput(
            "text must not contain tab characters (\\t); use `phone press tab` to move focus"
                .to_string(),
        ));
    }
    Ok(())
}

/// Detects Android `cmd clipboard` refusal output (including exit-0 `No shell command implementation.`).
#[must_use]
pub fn clipboard_unsupported_reason(stdout: &str, stderr: &str) -> Option<String> {
    let err = stderr.trim();
    if !err.is_empty() {
        let lower = err.to_ascii_lowercase();
        if lower.contains("no shell command implementation")
            || lower.contains("unknown command")
            || lower.contains("can't find service")
            || lower.contains("not supported")
            || lower.contains("unsupported")
        {
            return err
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .map(ToString::to_string);
        }
    }
    let out = stdout.trim();
    if !out.is_empty() {
        let lower = out.to_ascii_lowercase();
        let first_line = out.lines().next().map_or("", str::trim);
        let first_lower = first_line.to_ascii_lowercase();
        if first_lower == "no shell command implementation"
            || first_lower == "no shell command implementation."
            || first_lower.starts_with("unknown command")
            || first_lower == "cmd: can't find service: clipboard"
            || lower.contains("can't find service: clipboard")
            || first_lower == "not supported"
            || first_lower == "unsupported"
        {
            return Some(first_line.to_string());
        }
    }
    None
}

/// Returns `true` when `serial` is an ADB Wireless Debugging mDNS TLS transport
/// (for example `adb-<serial>._adb-tls-connect._tcp` or
/// `adb-<serial>-<rand>._adb-tls-connect._tcp.`).
#[must_use]
pub fn is_adb_mdns_tls_serial(serial: &str) -> bool {
    serial.contains("_adb-tls-connect._tcp")
}

/// Returns `true` when `serial` is a TCP `<host>:<port>` wireless ADB transport
/// rather than an mDNS TLS service, USB serial, or emulator serial.
#[must_use]
pub fn is_adb_tcp_wireless_serial(serial: &str) -> bool {
    !is_adb_mdns_tls_serial(serial) && classify_adb_connection(serial) == AdbConnection::Wifi
}

/// Extracts the `<serial>` or `<serial>-<rand>` instance body from an ADB Wireless
/// Debugging mDNS TLS serial (`adb-<instance>._adb-tls-connect._tcp`).
#[must_use]
pub fn extract_adb_mdns_tls_instance(serial: &str) -> Option<&str> {
    let prefix = serial.split_once(ADB_MDNS_TLS_CONNECT_MARKER)?.0;
    let instance = prefix.strip_prefix("adb-")?;
    (!instance.is_empty()).then_some(instance)
}

/// Returns `true` when an ADB mDNS TLS serial refers to the given Android hardware
/// serial (`ro.serialno`).
///
/// Matches both `adb-<serial>._adb-tls-connect._tcp` and ADB 35+/37+
/// `adb-<serial>-<rand>._adb-tls-connect._tcp` (with or without a trailing dot).
#[must_use]
pub fn mdns_tls_serial_matches_hardware_serial(mdns_serial: &str, hardware_serial: &str) -> bool {
    let hw = hardware_serial.trim();
    if hw.is_empty() || hw.eq_ignore_ascii_case("unknown") {
        return false;
    }
    let Some(instance) = extract_adb_mdns_tls_instance(mdns_serial) else {
        return false;
    };
    if instance.eq_ignore_ascii_case(hw) {
        return true;
    }
    if instance.len() > hw.len() + 1
        && instance.is_char_boundary(hw.len())
        && instance[..hw.len()].eq_ignore_ascii_case(hw)
        && instance.as_bytes()[hw.len()] == b'-'
    {
        let suffix = &instance[hw.len() + 1..];
        return !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_alphanumeric());
    }
    false
}

fn adb_device_metadata_compatible(a: &AdbDevice, b: &AdbDevice) -> bool {
    let matches_if_both_present = |x: Option<&str>, y: Option<&str>| match (x, y) {
        (Some(lhs), Some(rhs)) => lhs == rhs,
        _ => true,
    };
    matches_if_both_present(a.model.as_deref(), b.model.as_deref())
        && matches_if_both_present(a.product.as_deref(), b.product.as_deref())
        && matches_if_both_present(a.device.as_deref(), b.device.as_deref())
}

/// Collapses authorized wireless ADB duplicate entries when the same physical Android
/// device appears as both a TCP `<ip>:<port>` transport and an mDNS TLS
/// (`adb-<serial>[-<rand>]._adb-tls-connect._tcp`) transport.
///
/// `probe_hardware_serial` is called only for authorized `<ip>:<port>` entries that have
/// at least one metadata-compatible authorized mDNS TLS candidate in `devices`, ensuring
/// zero extra `adb` calls on single-device, USB-only, emulator-only, or non-overlapping
/// wireless setups.
///
/// When both transports confirm the same hardware serial (`ro.serialno`), the `<ip>:<port>`
/// entry is kept deterministically because the user explicitly ran `adb connect <ip>:<port>`
/// and `<ip>:<port>` works across both `adb` and `direct-adb`.
#[must_use]
pub fn deduplicate_wireless_adb_devices<F>(
    mut devices: Vec<AdbDevice>,
    mut probe_hardware_serial: F,
) -> Vec<AdbDevice>
where
    F: FnMut(&str) -> Option<String>,
{
    let mdns_indices: Vec<usize> = devices
        .iter()
        .enumerate()
        .filter_map(|(idx, dev)| {
            (dev.state.is_authorized() && is_adb_mdns_tls_serial(&dev.serial)).then_some(idx)
        })
        .collect();
    if mdns_indices.is_empty() {
        return devices;
    }

    let tcp_indices: Vec<usize> = devices
        .iter()
        .enumerate()
        .filter_map(|(idx, dev)| {
            (dev.state.is_authorized() && is_adb_tcp_wireless_serial(&dev.serial)).then_some(idx)
        })
        .collect();
    if tcp_indices.is_empty() {
        return devices;
    }

    let mut drop_indices: HashSet<usize> = HashSet::new();
    let mut seen_matched_hw_serials: HashSet<String> = HashSet::new();

    for tcp_idx in tcp_indices {
        let has_compatible_mdns = mdns_indices.iter().any(|&mdns_idx| {
            !drop_indices.contains(&mdns_idx)
                && adb_device_metadata_compatible(&devices[tcp_idx], &devices[mdns_idx])
        });
        if !has_compatible_mdns {
            continue;
        }

        let Some(raw_hw_serial) = probe_hardware_serial(&devices[tcp_idx].serial) else {
            continue;
        };
        let hw_serial = raw_hw_serial.trim();
        if hw_serial.is_empty() || hw_serial.eq_ignore_ascii_case("unknown") {
            continue;
        }

        let hw_key = hw_serial.to_ascii_lowercase();
        let mut matched_mdns: Vec<usize> = Vec::new();
        for &mdns_idx in &mdns_indices {
            if drop_indices.contains(&mdns_idx) {
                continue;
            }
            if adb_device_metadata_compatible(&devices[tcp_idx], &devices[mdns_idx])
                && mdns_tls_serial_matches_hardware_serial(&devices[mdns_idx].serial, hw_serial)
            {
                matched_mdns.push(mdns_idx);
            }
        }

        for &mdns_idx in &matched_mdns {
            let mdns_model = devices[mdns_idx].model.clone();
            let mdns_product = devices[mdns_idx].product.clone();
            let mdns_device = devices[mdns_idx].device.clone();
            let tcp_dev = &mut devices[tcp_idx];
            if tcp_dev.model.is_none() {
                tcp_dev.model = mdns_model;
            }
            if tcp_dev.product.is_none() {
                tcp_dev.product = mdns_product;
            }
            if tcp_dev.device.is_none() {
                tcp_dev.device = mdns_device;
            }
            drop_indices.insert(mdns_idx);
        }

        if !matched_mdns.is_empty() {
            if !seen_matched_hw_serials.insert(hw_key) {
                drop_indices.insert(tcp_idx);
            }
        } else if seen_matched_hw_serials.contains(&hw_key) {
            drop_indices.insert(tcp_idx);
        }
    }

    if drop_indices.is_empty() {
        return devices;
    }

    devices
        .into_iter()
        .enumerate()
        .filter_map(|(idx, dev)| (!drop_indices.contains(&idx)).then_some(dev))
        .collect()
}

/// Classifies an `adb` serial into emulator, Wi-Fi, or USB transport.
#[must_use]
pub fn classify_adb_connection(serial: &str) -> AdbConnection {
    if serial.starts_with("emulator-") {
        return AdbConnection::Emulator;
    }
    if is_adb_mdns_tls_serial(serial) {
        return AdbConnection::Wifi;
    }
    if let Some((_, port)) = serial.rsplit_once(':') {
        if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) {
            return AdbConnection::Wifi;
        }
    }
    AdbConnection::Usb
}

/// Returns an OS-appropriate installation hint for Android Platform Tools (`adb`).
#[must_use]
pub const fn adb_install_hint() -> &'static str {
    if cfg!(target_os = "macos") {
        "Install Android Platform Tools: brew install android-platform-tools"
    } else if cfg!(target_os = "windows") {
        "Install Android Platform Tools: winget install Google.PlatformTools"
    } else {
        "Install Android Platform Tools: sudo apt install adb"
    }
}

/// Returns a plain-English recovery step matching `lusor doctor` for a non-ready device state.
#[must_use]
pub const fn adb_recovery_hint(state: &AdbDeviceState) -> &'static str {
    match state {
        AdbDeviceState::Unauthorized => {
            "Accept the debugging authorization prompt on your Android phone (Wireless Debugging over Wi-Fi or USB debugging)"
        }
        AdbDeviceState::Offline => {
            "Reconnect the offline Android phone over USB, re-establish Wireless Debugging or adb connect, or restart the emulator"
        }
        AdbDeviceState::NoPermissions => {
            "Give your user permission to access the phone over USB (on Linux, install the Android udev rules and add your user to the plugdev group)"
        }
        AdbDeviceState::Device | AdbDeviceState::Other(_) => {
            "Check the state adb reports for the phone, then reconnect it over USB or Wi-Fi, or restart the emulator"
        }
    }
}

/// Collects deduplicated recovery steps for a slice of unauthorized or offline `adb` devices.
#[must_use]
pub fn adb_recovery_steps(devices: &[AdbDevice]) -> Vec<&'static str> {
    let mut seen_states = HashSet::new();
    let mut seen_steps = HashSet::new();
    let mut steps = Vec::new();
    for device in devices {
        if device.state.is_authorized() {
            continue;
        }
        if seen_states.insert(device.state.as_str()) {
            let step = adb_recovery_hint(&device.state);
            if seen_steps.insert(step) {
                steps.push(step);
            }
        }
    }
    steps
}

/// Parses stdout from `adb devices -l` into structured [`AdbDevice`] records.
#[must_use]
pub fn parse_adb_devices(stdout: &str) -> Vec<AdbDevice> {
    let mut devices = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
        if trimmed.is_empty() || trimmed.starts_with("List of devices") || trimmed.starts_with('*')
        {
            continue;
        }
        let words: Vec<&str> = trimmed.split_whitespace().collect();
        if words.len() < 2 {
            continue;
        }
        let serial = words[0];
        let two_word_no_perm = words.len() >= 3 && words[1] == "no" && words[2] == "permissions";
        let (state, rest) = if two_word_no_perm {
            (AdbDeviceState::NoPermissions, &words[3..])
        } else {
            let parsed_state = match words[1] {
                "device" => AdbDeviceState::Device,
                "offline" => AdbDeviceState::Offline,
                "unauthorized" => AdbDeviceState::Unauthorized,
                other => AdbDeviceState::Other(other.to_string()),
            };
            (parsed_state, &words[2..])
        };

        let mut model = None;
        let mut product = None;
        let mut device = None;
        let mut transport_id = None;
        for token in rest {
            if let Some((key, value)) = token.split_once(':') {
                if value.is_empty() {
                    continue;
                }
                match key {
                    "model" => model = Some(value.to_string()),
                    "product" => product = Some(value.to_string()),
                    "device" => device = Some(value.to_string()),
                    "transport_id" => transport_id = Some(value.to_string()),
                    _ => {}
                }
            }
        }

        devices.push(AdbDevice {
            serial: serial.to_string(),
            state,
            connection: classify_adb_connection(serial),
            model,
            product,
            device,
            transport_id,
            form_factor: None,
            device_os: None,
        });
    }
    devices
}

/// Classifies an Android device into a [`FormFactor`] and [`DeviceOs`] from build
/// characteristics, manufacturer/model properties, and `pm list features` entries.
#[must_use]
pub fn classify_android_form_factor(
    characteristics: &str,
    manufacturer: &str,
    model: &str,
    features: &[&str],
) -> (FormFactor, DeviceOs) {
    classify_android_form_factor_with_context(
        characteristics,
        manufacturer,
        model,
        features,
        false,
        0,
    )
}

fn classify_android_form_factor_with_context(
    characteristics: &str,
    manufacturer: &str,
    model: &str,
    features: &[&str],
    is_qemu_emulator: bool,
    device_state_count: usize,
) -> (FormFactor, DeviceOs) {
    let has_char = |needle: &str| {
        characteristics
            .split(',')
            .any(|tok| tok.trim().eq_ignore_ascii_case(needle))
    };
    let has_feature = |needle: &str| {
        features.iter().any(|raw| {
            let trimmed = raw.trim();
            let feat = trimmed.strip_prefix("feature:").unwrap_or(trimmed);
            feat.eq_ignore_ascii_case(needle)
        })
    };

    if has_feature("android.hardware.type.watch") || has_char("watch") {
        return (FormFactor::Watch, DeviceOs::WearOs);
    }

    let mf_lower = manufacturer.trim().to_ascii_lowercase();
    let model_lower = model.trim().to_ascii_lowercase();
    let is_amazon = mf_lower.contains("amazon");
    let has_tv_feature = has_feature("android.software.leanback")
        || has_feature("android.hardware.type.television")
        || has_char("tv");
    let is_fire_tv_model = model_lower.starts_with("aft")
        || model_lower.contains("fire tv")
        || model_lower.contains("firetv");

    if has_feature("amazon.hardware.fire_tv") || (is_amazon && (has_tv_feature || is_fire_tv_model))
    {
        return (FormFactor::Tv, DeviceOs::FireTv);
    }
    if has_tv_feature {
        return (FormFactor::Tv, DeviceOs::AndroidTv);
    }
    if has_feature("android.hardware.type.pc") || has_char("desktop") || has_char("pc") {
        return (FormFactor::Desktop, DeviceOs::Android);
    }
    let is_emulator = is_qemu_emulator || has_char("emulator");
    let has_multiple_device_states = device_state_count > 1;
    let is_foldable = has_char("foldable")
        || (has_feature("android.hardware.sensor.hinge_angle") && !is_emulator)
        || (is_emulator && has_multiple_device_states);
    if is_foldable {
        return (FormFactor::Foldable, DeviceOs::Android);
    }
    if has_char("tablet") {
        return (FormFactor::Tablet, DeviceOs::Android);
    }
    (FormFactor::Phone, DeviceOs::Android)
}

/// Parses stdout from the single bounded Android form-factor discovery shell probe.
///
/// Returns `None` when the output contains none of the expected `ch=`/`mf=`/`md=`/`qemu=`/
/// `feature:` markers (for example when the shell command failed or returned unrelated text).
#[must_use]
pub fn parse_android_form_factor_probe(stdout: &str) -> Option<(FormFactor, DeviceOs)> {
    let mut saw_marker = false;
    let mut characteristics = "";
    let mut manufacturer = "";
    let mut model = "";
    let mut is_qemu_emulator = false;
    let mut device_state_count = 0usize;
    let mut features: Vec<&str> = Vec::new();

    for line in stdout.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("ch=") {
            saw_marker = true;
            characteristics = val.trim();
        } else if let Some(val) = trimmed.strip_prefix("mf=") {
            saw_marker = true;
            manufacturer = val.trim();
        } else if let Some(val) = trimmed.strip_prefix("md=") {
            saw_marker = true;
            model = val.trim();
        } else if let Some(val) = trimmed.strip_prefix("qemu=") {
            saw_marker = true;
            is_qemu_emulator |= val.split(',').any(|tok| tok.trim() == "1");
        } else if let Some(feat) = trimmed.strip_prefix("feature:") {
            saw_marker = true;
            let feat = feat.trim();
            if !feat.is_empty() {
                features.push(feat);
            }
        } else {
            device_state_count += trimmed.matches("DeviceState{").count();
        }
    }

    if !saw_marker {
        return None;
    }
    Some(classify_android_form_factor_with_context(
        characteristics,
        manufacturer,
        model,
        &features,
        is_qemu_emulator,
        device_state_count,
    ))
}

fn classify_apple_token(raw: &str, allow_loose_name: bool) -> Option<(FormFactor, DeviceOs)> {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower.starts_with("appletv")
        || lower.contains("apple tv")
        || lower.contains("appletv")
        || lower.starts_with("tvos")
        || (!allow_loose_name && lower == "tv")
    {
        return Some((FormFactor::Tv, DeviceOs::TvOs));
    }
    if lower.starts_with("realitydevice")
        || lower.contains("realitydevice")
        || lower.starts_with("visionos")
        || lower.starts_with("xros")
        || lower.contains("vision pro")
        || lower.contains("apple vision")
        || (!allow_loose_name && lower == "vision")
    {
        return Some((FormFactor::Vision, DeviceOs::VisionOs));
    }
    if lower.starts_with("watch") || lower.contains("apple watch") || lower.starts_with("watchos") {
        return Some((FormFactor::Watch, DeviceOs::WatchOs));
    }
    if lower.starts_with("ipad")
        || lower.contains("ipad")
        || lower.starts_with("ipados")
        || (!allow_loose_name && lower == "tablet")
    {
        return Some((FormFactor::Tablet, DeviceOs::IpadOs));
    }
    if lower.starts_with("iphone19,4")
        || lower.contains("iphone19,4")
        || lower.contains("iphone duo")
        || (!allow_loose_name && lower == "foldable")
    {
        return Some((FormFactor::Foldable, DeviceOs::Ios));
    }
    if lower.starts_with("iphone")
        || lower.contains("iphone")
        || lower.starts_with("ipod")
        || lower.starts_with("vphone")
        || lower.starts_with("vresearch")
        || (!allow_loose_name && (lower == "ios" || lower == "phone"))
    {
        return Some((FormFactor::Phone, DeviceOs::Ios));
    }
    None
}

/// Classifies an Apple physical, simulator, or `vphone` device into [`FormFactor`] and [`DeviceOs`].
///
/// Prefers explicit Simulator `runtime` and hardware `model` / `device_type` identifiers
/// (such as `AppleTV18,1`, `Watch7,18`, `iPad16,3`, `RealityDevice14,1`, `iPhone19,4`) over
/// user-assigned display `name`.
#[must_use]
pub fn classify_apple_device(
    model: Option<&str>,
    device_type: Option<&str>,
    runtime: Option<&str>,
    name: Option<&str>,
) -> Option<(FormFactor, DeviceOs)> {
    if let Some(rt) = runtime.map(str::trim).filter(|s| !s.is_empty()) {
        let rt_lower = rt.to_ascii_lowercase();
        if rt_lower.starts_with("tvos") {
            return Some((FormFactor::Tv, DeviceOs::TvOs));
        }
        if rt_lower.starts_with("watchos") {
            return Some((FormFactor::Watch, DeviceOs::WatchOs));
        }
        if rt_lower.starts_with("xros") || rt_lower.starts_with("visionos") {
            return Some((FormFactor::Vision, DeviceOs::VisionOs));
        }
        if rt_lower.starts_with("ipados") {
            return Some((FormFactor::Tablet, DeviceOs::IpadOs));
        }
        if rt_lower.starts_with("ios") {
            if let Some(classified) = model
                .and_then(|m| classify_apple_token(m, false))
                .or_else(|| device_type.and_then(|dt| classify_apple_token(dt, false)))
                .or_else(|| name.and_then(|n| classify_apple_token(n, true)))
            {
                return Some(classified);
            }
            return Some((FormFactor::Phone, DeviceOs::Ios));
        }
    }

    if let Some(classified) = model.and_then(|m| classify_apple_token(m, false)) {
        return Some(classified);
    }
    if let Some(classified) = device_type.and_then(|dt| classify_apple_token(dt, false)) {
        return Some(classified);
    }
    if let Some(classified) = name.and_then(|n| classify_apple_token(n, true)) {
        return Some(classified);
    }
    None
}

fn is_pkg_segment_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn is_activity_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'$')
}

fn parse_foreground_component(stdout: &str, include_activity: bool) -> Option<&str> {
    let bytes = stdout.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;
    while i + 3 < len {
        if bytes[i] != b' ' || bytes[i + 1] != b'u' {
            i += 1;
            continue;
        }
        let mut j = i + 2;
        let digits_start = j;
        while j < len && bytes[j].is_ascii_digit() {
            j += 1;
        }
        if j == digits_start || j >= len || bytes[j] != b' ' {
            i += 1;
            continue;
        }
        j += 1;
        let pkg_start = j;
        while j < len && is_pkg_segment_byte(bytes[j]) {
            j += 1;
        }
        if j == pkg_start {
            i += 1;
            continue;
        }
        let mut dots = 0usize;
        let mut pkg_ok = true;
        while j < len && bytes[j] == b'.' {
            j += 1;
            let next_seg_start = j;
            while j < len && is_pkg_segment_byte(bytes[j]) {
                j += 1;
            }
            if j == next_seg_start {
                pkg_ok = false;
                break;
            }
            dots += 1;
        }
        if !pkg_ok || dots == 0 || j >= len || bytes[j] != b'/' {
            i += 1;
            continue;
        }
        let slash_pos = j;
        if !include_activity {
            return Some(&stdout[pkg_start..slash_pos]);
        }
        j += 1;
        let act_start = j;
        while j < len && is_activity_byte(bytes[j]) {
            j += 1;
        }
        if j > act_start {
            return Some(&stdout[pkg_start..j]);
        }
        i += 1;
    }
    None
}

/// Parses the foreground Android package name from `dumpsys activity activities` output.
///
/// Matches ` u<digits> <package>/` where `<package>` contains dot-separated `[A-Za-z0-9_]+`
/// segments with at least one dot.
#[must_use]
pub fn parse_foreground_package(stdout: &str) -> Option<String> {
    parse_foreground_component(stdout, false).map(ToString::to_string)
}

/// Parses the foreground Android `<package>/<activity>` component from `dumpsys activity activities` output.
///
/// Matches ` u<digits> <package>/<activity>` where `<package>` contains dot-separated
/// `[A-Za-z0-9_]+` segments with at least one dot and `<activity>` matches `[A-Za-z0-9_.$]+`.
#[must_use]
pub fn parse_foreground_activity(stdout: &str) -> Option<String> {
    parse_foreground_component(stdout, true).map(ToString::to_string)
}

/// Returns `true` when the foreground Android `package` or `activity` indicates an active
/// runtime permission prompt.
#[must_use]
pub fn is_android_permission_prompt(package: &str, activity: Option<&str>) -> bool {
    let pkg = package.trim();
    if ANDROID_PERMISSION_PROMPT_PACKAGES
        .iter()
        .any(|candidate| pkg.eq_ignore_ascii_case(candidate))
    {
        return true;
    }
    activity.is_some_and(|act| act.to_ascii_lowercase().contains("grantpermissions"))
}

/// Formats the refusal message returned when bare untargeted typing hits an Android permission prompt.
#[must_use]
pub fn android_permission_prompt_type_error(package: &str) -> String {
    format!(
        "type refused: an Android permission prompt ({package}) is in front; run state/snapshot and tap a choice explicitly, or use targeted fill"
    )
}

/// Parses stdout from `adb shell wm size`, preferring `Override size` over `Physical size`.
#[must_use]
pub fn parse_wm_size(stdout: &str) -> Option<ScreenSize> {
    parse_wm_size_prefix(stdout, "Override size:")
        .or_else(|| parse_wm_size_prefix(stdout, "Physical size:"))
}

/// Parses the default display's `cur=<width>x<height>` from [`ANDROID_DISPLAY_SIZE_COMMAND`] output.
///
/// Unlike `wm size`, which always answers in the phone's natural orientation, `cur=` follows
/// rotation and any `wm size` override. Lines printed before the first `mDisplayId=` count as the
/// default display.
#[must_use]
pub fn parse_current_display_size(stdout: &str) -> Option<ScreenSize> {
    let mut on_default_display = true;
    for line in stdout.lines() {
        if let Some((_, rest)) = line.split_once("mDisplayId=") {
            let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
            on_default_display = &rest[..digits] == "0";
        }
        if !on_default_display {
            continue;
        }
        let size = line
            .split_whitespace()
            .find_map(|token| token.strip_prefix("cur="))
            .and_then(|dims| dims.split_once('x'))
            .and_then(|(w, h)| Some(ScreenSize::new(w.parse().ok()?, h.parse().ok()?)))
            .filter(|size| size.width > 0 && size.height > 0);
        if size.is_some() {
            return size;
        }
    }
    None
}

// Use positive task-mode detection on display 0 so single-app, legacy, PiP,
// freeform, and wm-size fallback swipes stay free of extra uiautomator dumps.
fn may_have_split_panes(stdout: &str) -> bool {
    let mut primary = true;
    for line in stdout.lines() {
        if let Some((_, id)) = line.split_once("mDisplayId=") {
            let digits = id.bytes().take_while(u8::is_ascii_digit).count();
            primary = &id[..digits] == "0";
        }
        if !primary {
            continue;
        }
        let mut visible = false;
        let mut split_mode = false;
        for token in line.split_whitespace() {
            let token = token.trim_matches(['{', '}']);
            if token == "visible=true" {
                visible = true;
            } else if token == "mode=multi-window" || token.starts_with("mode=split-screen-") {
                split_mode = true;
            }
        }
        if visible && split_mode {
            return true;
        }
    }
    false
}

/// Parses whether a text field is connected to the keyboard from [`ANDROID_TEXT_INPUT_COMMAND`]
/// output.
///
/// Android releases that do not print the connection still print whether the keyboard is shown.
/// Returns `None` when the output has neither.
#[must_use]
pub fn parse_text_input_connected(stdout: &str) -> Option<bool> {
    let mut reported = false;
    for line in stdout.lines().map(str::trim) {
        let connected = if let Some((_, shown)) = line.split_once("mInputShown=") {
            shown.starts_with("true")
        } else if let Some(rest) = line.strip_prefix("mServedInputConnection") {
            !rest.ends_with("=null")
        } else {
            continue;
        };
        if connected {
            return Some(true);
        }
        reported = true;
    }
    reported.then_some(false)
}

/// Parses [`ANDROID_SCREEN_STATE_COMMAND`] output. Returns `None` for anything but `true` or `false`.
#[must_use]
pub fn parse_screen_on(stdout: &str) -> Option<bool> {
    match stdout.trim() {
        "true" => Some(true),
        "false" => Some(false),
        _ => None,
    }
}

/// Parses the default display's visible on-screen keyboard from [`ANDROID_SOFT_KEYBOARD_COMMAND`]
/// output.
///
/// Returns `None` when the keyboard is hidden or covers nothing.
#[must_use]
pub fn parse_soft_keyboard_frame(stdout: &str) -> Option<Frame> {
    let mut on_default_display = true;
    for line in stdout.lines() {
        if let Some((_, rest)) = line.split_once("mDisplayId=") {
            let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
            on_default_display = &rest[..digits] == "0";
        }
        let is_visible_keyboard = line
            .split_whitespace()
            .any(|token| matches!(token, "type=ime" | "type=ITYPE_IME"))
            && line.split_whitespace().any(|token| token == "visible=true");
        if !on_default_display || !is_visible_keyboard {
            continue;
        }
        let frame = line
            .split_whitespace()
            .find_map(|token| token.strip_prefix("frame="))
            .and_then(parse_corner_bounds);
        if frame.is_some() {
            return frame;
        }
    }
    None
}

/// Parses `[left,top][right,bottom]` into a non-empty `[x, y, width, height]` frame.
fn parse_corner_bounds(bounds: &str) -> Option<Frame> {
    let (top_left, bottom_right) = bounds
        .strip_prefix('[')?
        .strip_suffix(']')?
        .split_once("][")?;
    let corner = |text: &str| -> Option<(i32, i32)> {
        let (x, y) = text.split_once(',')?;
        Some((x.parse().ok()?, y.parse().ok()?))
    };
    let (left, top) = corner(top_left)?;
    let (right, bottom) = corner(bottom_right)?;
    let width = right.checked_sub(left)?;
    let height = bottom.checked_sub(top)?;
    (width > 0 && height > 0).then_some([left, top, width, height])
}

fn parse_wm_size_prefix(stdout: &str, prefix: &str) -> Option<ScreenSize> {
    for line in stdout.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix(prefix) else {
            continue;
        };
        let dims = rest.trim();
        let Some((w_str, h_str)) = dims.split_once('x') else {
            continue;
        };
        let w = w_str.trim().parse::<u32>().ok()?;
        let h = h_str.trim().parse::<u32>().ok()?;
        if w > 0 && h > 0 {
            return Some(ScreenSize::new(w, h));
        }
    }
    None
}

fn encode_adb_chunk(chunk: &str) -> String {
    let mut out = String::with_capacity(chunk.len());
    for ch in chunk.chars() {
        if ch == ' ' {
            out.push_str("%s");
        } else if ch.is_ascii_alphanumeric() || !ch.is_ascii() {
            out.push(ch);
        } else {
            out.push('\\');
            out.push(ch);
        }
    }
    out
}

/// Maximum characters typed by one `input text` call.
///
/// Android's `input text` injects every key in a burst without inter-key delay, which can drop
/// keystrokes or spaces on live-filtering fields and drops keys older than ~10 seconds. Keeping
/// each burst to 12 characters leaves margin on slow or re-rendering fields.
pub const MAX_INPUT_TEXT_CHARS: usize = 12;

/// Minimum ASCII line length that prefers clipboard paste before falling back to chunked
/// `input text`.
pub const ASCII_CLIPBOARD_PASTE_MIN_CHARS: usize = 16;

/// Delay between consecutive `input text` chunks so Android's input queue and live-filtering
/// text fields can drain each burst before the next starts.
const INPUT_TEXT_CHUNK_PACING: Duration = Duration::from_millis(50);

/// Encodes one ASCII line into `adb shell input text` argument chunks.
///
/// Splits literal `%s` sequences across separate calls because Android's
/// `input text` interprets `%s` as a space, and keeps every call within
/// [`MAX_INPUT_TEXT_CHARS`] so that long text is not dropped.
#[must_use]
pub fn encode_adb_text_args(text: &str) -> Vec<String> {
    let mut pieces = Vec::new();
    let mut piece = String::new();
    for ch in text.chars() {
        if piece.chars().count() == MAX_INPUT_TEXT_CHARS || (ch == 's' && piece.ends_with('%')) {
            pieces.push(encode_adb_chunk(&piece));
            piece.clear();
        }
        piece.push(ch);
    }
    pieces.push(encode_adb_chunk(&piece));
    pieces
}

/// Parses a chord such as `ctrl+shift+z` into `input keycombination` keycodes, or `None` when
/// `raw` is not a chord.
#[must_use]
pub fn parse_android_key_chord(raw: &str) -> Option<Result<Vec<u32>, String>> {
    let chord = raw.trim().to_ascii_lowercase();
    let (modifiers, key) = chord.rsplit_once('+')?;
    let mut codes = Vec::new();
    for modifier in modifiers.split('+') {
        codes.push(match modifier {
            "ctrl" | "control" => KEYCODE_CTRL_LEFT,
            "shift" => KEYCODE_SHIFT_LEFT,
            "alt" | "opt" | "option" => KEYCODE_ALT_LEFT,
            "cmd" | "command" | "meta" => {
                return Some(Err(format!(
                    "Android has no cmd key in \"{chord}\"; use ctrl (for example ctrl+a)"
                )))
            }
            other => {
                return Some(Err(format!(
                    "unknown modifier \"{other}\" in key chord \"{chord}\": expected ctrl, shift, or alt"
                )))
            }
        });
    }
    let Some(code) = android_chord_keycode(key) else {
        return Some(Err(format!(
            "unknown key \"{key}\" in key chord \"{chord}\""
        )));
    };
    codes.push(code);
    Some(Ok(codes))
}

/// Maps a chord's key to a text-editing keycode; `home` moves the cursor, not the Home button.
fn android_chord_keycode(key: &str) -> Option<u32> {
    let code = match key {
        "return" | "enter" => KEYCODE_ENTER,
        "tab" => KEYCODE_TAB,
        "escape" | "esc" => KEYCODE_ESCAPE,
        "backspace" | "delete" | "del" => KEYCODE_DEL,
        "forward_delete" => KEYCODE_FORWARD_DEL,
        "space" => KEYCODE_SPACE,
        "up" => KEYCODE_DPAD_UP,
        "down" => KEYCODE_DPAD_DOWN,
        "left" => KEYCODE_DPAD_LEFT,
        "right" => KEYCODE_DPAD_RIGHT,
        "home" => KEYCODE_MOVE_HOME,
        "end" => KEYCODE_MOVE_END,
        "pageup" => KEYCODE_PAGE_UP,
        "pagedown" => KEYCODE_PAGE_DOWN,
        "-" => KEYCODE_MINUS,
        "=" => KEYCODE_EQUALS,
        "[" => KEYCODE_LEFT_BRACKET,
        "]" => KEYCODE_RIGHT_BRACKET,
        "\\" => KEYCODE_BACKSLASH,
        ";" => KEYCODE_SEMICOLON,
        "'" => KEYCODE_APOSTROPHE,
        "," => KEYCODE_COMMA,
        "." => KEYCODE_PERIOD,
        "/" => KEYCODE_SLASH,
        "`" => KEYCODE_GRAVE,
        _ => {
            return match key.as_bytes() {
                [letter @ b'a'..=b'z'] => Some(KEYCODE_A + u32::from(letter - b'a')),
                [digit @ b'0'..=b'9'] => Some(KEYCODE_0 + u32::from(digit - b'0')),
                _ => key
                    .strip_prefix('f')
                    .and_then(|n| n.parse::<u32>().ok())
                    .filter(|n| (1..=12).contains(n))
                    .map(|n| KEYCODE_F1 + n - 1),
            }
        }
    };
    Some(code)
}

fn is_android_editable_class(class_name: &str) -> bool {
    let simple = class_name.rsplit(['.', '$']).next().unwrap_or(class_name);
    simple.ends_with("EditText")
        || simple.ends_with("AutoCompleteTextView")
        || simple.ends_with("SearchAutoComplete")
}

/// Character count of the focused single-line editable field in a `UIAutomator` XML dump, or
/// `None` when it cannot be trusted (no focused editable field, password field, or multi-line text).
#[must_use]
pub fn focused_edit_text_len(xml: &str) -> Option<usize> {
    let node = parse_uiautomator_hierarchy(xml, None)
        .nodes
        .into_iter()
        .rfind(|n| n.flags.focused && is_android_editable_class(&n.class_name))?;
    if node.flags.password == Some(true) {
        return None;
    }
    let text = node.text.unwrap_or_default();
    (!text.contains('\n')).then(|| text.chars().count())
}

/// Error detail when a device cannot send key chords.
#[must_use]
pub fn key_chord_unsupported_message(sdk: Option<u32>) -> String {
    match sdk {
        Some(level) => format!(
            "key chords need Android 13 (API 33) or newer, and this device runs API {level}"
        ),
        None => {
            "could not read the Android version, and key chords need Android 13 (API 33) or newer"
                .to_string()
        }
    }
}

/// Error detail when an Android 13+ device rejects `input keycombination`.
#[must_use]
pub fn key_chord_rejected_message(sdk: Option<u32>) -> String {
    match sdk {
        Some(level) => {
            format!("device (API {level}) rejected `input keycombination` for this key chord")
        }
        None => "device rejected `input keycombination` for this key chord".to_string(),
    }
}

/// Maps a named key string to its Android `KeyEvent` keycode.
#[must_use]
pub fn android_keycode_for_name(name: &str) -> Option<u32> {
    match name.trim().to_ascii_lowercase().as_str() {
        "home" => Some(KEYCODE_HOME),
        "back" => Some(KEYCODE_BACK),
        "enter" | "return" | "search" => Some(KEYCODE_ENTER),
        "delete" | "backspace" | "del" => Some(KEYCODE_DEL),
        "tab" => Some(KEYCODE_TAB),
        "space" => Some(KEYCODE_SPACE),
        "escape" | "esc" => Some(KEYCODE_ESCAPE),
        "recent" | "recents" | "app_switch" | "app_switcher" | "app-switch" | "app-switcher" => {
            Some(KEYCODE_APP_SWITCH)
        }
        "menu" => Some(KEYCODE_MENU),
        "search_key" | "search-key" => Some(KEYCODE_SEARCH),
        "power" => Some(KEYCODE_POWER),
        "volume_up" | "vol_up" | "volume-up" | "vol-up" => Some(KEYCODE_VOLUME_UP),
        "volume_down" | "vol_down" | "volume-down" | "vol-down" => Some(KEYCODE_VOLUME_DOWN),
        "up" | "arrowup" | "arrow-up" | "arrow_up" | "dpad_up" | "dpad-up" => Some(KEYCODE_DPAD_UP),
        "down" | "arrowdown" | "arrow-down" | "arrow_down" | "dpad_down" | "dpad-down" => {
            Some(KEYCODE_DPAD_DOWN)
        }
        "left" | "arrowleft" | "arrow-left" | "arrow_left" | "dpad_left" | "dpad-left" => {
            Some(KEYCODE_DPAD_LEFT)
        }
        "right" | "arrowright" | "arrow-right" | "arrow_right" | "dpad_right" | "dpad-right" => {
            Some(KEYCODE_DPAD_RIGHT)
        }
        "dpad_center" | "dpad-center" | "dpadcenter" | "select" | "ok" => Some(KEYCODE_DPAD_CENTER),
        "play_pause" | "play-pause" | "playpause" | "media_play_pause" | "media-play-pause" => {
            Some(KEYCODE_MEDIA_PLAY_PAUSE)
        }
        "media_play" | "media-play" | "play" => Some(KEYCODE_MEDIA_PLAY),
        "media_pause" | "media-pause" | "pause" => Some(KEYCODE_MEDIA_PAUSE),
        "media_next" | "media-next" | "next" => Some(KEYCODE_MEDIA_NEXT),
        "media_prev" | "media-prev" | "media_previous" | "media-previous" | "prev" | "previous" => {
            Some(KEYCODE_MEDIA_PREVIOUS)
        }
        "rewind" | "media_rewind" | "media-rewind" => Some(KEYCODE_MEDIA_REWIND),
        "fast_forward" | "fast-forward" | "fastforward" | "ff" | "media_fast_forward"
        | "media-fast-forward" => Some(KEYCODE_MEDIA_FAST_FORWARD),
        "channel_up" | "channel-up" | "ch_up" | "ch-up" => Some(KEYCODE_CHANNEL_UP),
        "channel_down" | "channel-down" | "ch_down" | "ch-down" => Some(KEYCODE_CHANNEL_DOWN),
        "mute" | "volume_mute" | "volume-mute" => Some(KEYCODE_VOLUME_MUTE),
        "captions" | "cc" | "subtitles" => Some(KEYCODE_CAPTIONS),
        "guide" | "tv_guide" | "tv-guide" => Some(KEYCODE_GUIDE),
        "info" => Some(KEYCODE_INFO),
        "stem_primary" | "stem-primary" | "crown" | "watch_button" | "watch-button" => {
            Some(KEYCODE_STEM_PRIMARY)
        }
        "stem_1" | "stem-1" => Some(KEYCODE_STEM_1),
        "stem_2" | "stem-2" => Some(KEYCODE_STEM_2),
        "stem_3" | "stem-3" => Some(KEYCODE_STEM_3),
        "sleep" => Some(KEYCODE_SLEEP),
        "wakeup" | "wake_up" | "wake-up" | "wake" => Some(KEYCODE_WAKEUP),
        "paste" => Some(KEYCODE_PASTE),
        _ => None,
    }
}

/// Maps a canonical [`PressKey`] to its Android `KeyEvent` keycode.
#[must_use]
pub const fn android_keycode_for_press_key(key: PressKey) -> u32 {
    match key {
        PressKey::Enter | PressKey::Search => KEYCODE_ENTER,
        PressKey::Backspace => KEYCODE_DEL,
        PressKey::Tab => KEYCODE_TAB,
        PressKey::Escape => KEYCODE_ESCAPE,
        PressKey::ArrowUp => KEYCODE_DPAD_UP,
        PressKey::ArrowDown => KEYCODE_DPAD_DOWN,
        PressKey::ArrowLeft => KEYCODE_DPAD_LEFT,
        PressKey::ArrowRight => KEYCODE_DPAD_RIGHT,
        PressKey::DpadCenter => KEYCODE_DPAD_CENTER,
        PressKey::Menu => KEYCODE_MENU,
        PressKey::MediaPlayPause => KEYCODE_MEDIA_PLAY_PAUSE,
        PressKey::MediaPlay => KEYCODE_MEDIA_PLAY,
        PressKey::MediaPause => KEYCODE_MEDIA_PAUSE,
        PressKey::MediaNext => KEYCODE_MEDIA_NEXT,
        PressKey::MediaPrevious => KEYCODE_MEDIA_PREVIOUS,
        PressKey::MediaRewind => KEYCODE_MEDIA_REWIND,
        PressKey::MediaFastForward => KEYCODE_MEDIA_FAST_FORWARD,
        PressKey::ChannelUp => KEYCODE_CHANNEL_UP,
        PressKey::ChannelDown => KEYCODE_CHANNEL_DOWN,
        PressKey::VolumeMute => KEYCODE_VOLUME_MUTE,
        PressKey::Captions => KEYCODE_CAPTIONS,
        PressKey::Guide => KEYCODE_GUIDE,
        PressKey::Info => KEYCODE_INFO,
        PressKey::StemPrimary => KEYCODE_STEM_PRIMARY,
        PressKey::Stem1 => KEYCODE_STEM_1,
        PressKey::Stem2 => KEYCODE_STEM_2,
        PressKey::Stem3 => KEYCODE_STEM_3,
        PressKey::Sleep => KEYCODE_SLEEP,
        PressKey::Wakeup => KEYCODE_WAKEUP,
    }
}

/// Maps an Android media `KeyEvent` keycode to its `cmd media_session dispatch` argument.
#[must_use]
pub const fn android_media_session_dispatch_cmd(keycode: u32) -> Option<&'static str> {
    match keycode {
        KEYCODE_MEDIA_PLAY_PAUSE => Some("play-pause"),
        KEYCODE_MEDIA_PLAY => Some("play"),
        KEYCODE_MEDIA_PAUSE => Some("pause"),
        KEYCODE_MEDIA_NEXT => Some("next"),
        KEYCODE_MEDIA_PREVIOUS => Some("previous"),
        KEYCODE_MEDIA_REWIND => Some("rewind"),
        KEYCODE_MEDIA_FAST_FORWARD => Some("fast-forward"),
        _ => None,
    }
}

/// Maps a canonical [`PressKey`] to its `cmd media_session dispatch` argument when it is a media key.
#[must_use]
pub const fn android_media_session_dispatch_cmd_for_press_key(
    key: PressKey,
) -> Option<&'static str> {
    android_media_session_dispatch_cmd(android_keycode_for_press_key(key))
}

/// Returns `true` when `cmd media_session dispatch` stdout/stderr indicates a Binder,
/// service, or shell error (even if the command exited with status 0).
#[must_use]
pub fn media_session_dispatch_failed(stdout: &str, stderr: &str) -> bool {
    let failed = |text: &str| {
        if has_android_shell_error(text) {
            return true;
        }
        let lower = text.to_ascii_lowercase();
        lower.contains("failure calling service")
            || lower.contains("can't find service")
            || lower.contains("cannot find service")
            || lower.contains("unknown command")
            || lower.contains("no shell command implementation")
            || lower.contains("usage:")
            || lower.contains("not found")
            || text
                .split(|c: char| !c.is_ascii_alphanumeric())
                .any(|word| word.ends_with("Exception") || word.eq_ignore_ascii_case("error"))
    };
    failed(stdout) || failed(stderr)
}

fn parse_android_sdk_level(stdout: &str) -> Option<u32> {
    let trimmed = stdout.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    trimmed.parse::<u32>().ok().filter(|&sdk| sdk > 0)
}

/// Validates an Android reverse-DNS package name before passing it to `adb`.
///
/// # Errors
///
/// Returns [`AdbError::InvalidInput`] if `pkg` is not a valid package identifier.
pub fn validate_package_name(pkg: &str) -> Result<(), AdbError> {
    let mut segments = pkg.split('.');
    let Some(first) = segments.next() else {
        return Err(AdbError::InvalidInput(format!(
            "'{pkg}' is not a package id"
        )));
    };
    let mut count = 1usize;
    let first_ok = !first.is_empty()
        && first.as_bytes()[0].is_ascii_alphabetic()
        && first
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_');
    if !first_ok {
        return Err(AdbError::InvalidInput(format!(
            "'{pkg}' is not a package id"
        )));
    }
    for seg in segments {
        count += 1;
        if seg.is_empty() || !seg.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
            return Err(AdbError::InvalidInput(format!(
                "'{pkg}' is not a package id"
            )));
        }
    }
    if count < 2 {
        return Err(AdbError::InvalidInput(format!(
            "'{pkg}' is not a package id"
        )));
    }
    Ok(())
}

/// Validates an Android activity name (such as `.MainActivity` or `com.example.Main`).
///
/// # Errors
///
/// Returns [`AdbError::InvalidInput`] if `activity` contains invalid characters.
pub fn validate_activity_name(activity: &str) -> Result<(), AdbError> {
    let stripped = activity.strip_prefix('.').unwrap_or(activity);
    if stripped.is_empty() {
        return Err(AdbError::InvalidInput(format!(
            "'{activity}' is not an activity name"
        )));
    }
    for seg in stripped.split('.') {
        let Some(&first) = seg.as_bytes().first() else {
            return Err(AdbError::InvalidInput(format!(
                "'{activity}' is not an activity name"
            )));
        };
        if !(first.is_ascii_alphabetic() || first == b'_' || first == b'$') {
            return Err(AdbError::InvalidInput(format!(
                "'{activity}' is not an activity name"
            )));
        }
        if !seg
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'$')
        {
            return Err(AdbError::InvalidInput(format!(
                "'{activity}' is not an activity name"
            )));
        }
    }
    Ok(())
}

/// Validates a URL or deep link before passing it to `am start -a android.intent.action.VIEW`.
///
/// # Errors
///
/// Returns [`AdbError::InvalidInput`] if `url` is empty, exceeds 4096 characters, contains
/// NUL, whitespace, or ASCII control characters, or lacks a valid RFC 3986 scheme
/// (`[a-zA-Z][a-zA-Z0-9+.-]*:`).
pub fn validate_open_url(url: &str) -> Result<(), AdbError> {
    if url.is_empty() {
        return Err(AdbError::InvalidInput("url must not be empty".to_string()));
    }
    if url.chars().count() > MAX_URL_CHARS {
        return Err(AdbError::InvalidInput(format!(
            "url must be at most {MAX_URL_CHARS} characters"
        )));
    }
    if url
        .chars()
        .any(|c| c == '\0' || c.is_whitespace() || c.is_ascii_control())
    {
        return Err(AdbError::InvalidInput(
            "url must not contain NUL, whitespace, or control characters".to_string(),
        ));
    }
    let Some((scheme, rest)) = url.split_once(':') else {
        return Err(AdbError::InvalidInput(
            "url must start with a valid RFC scheme (for example https:// or myapp://)".to_string(),
        ));
    };
    let mut scheme_bytes = scheme.bytes();
    let Some(first) = scheme_bytes.next() else {
        return Err(AdbError::InvalidInput(
            "url scheme must not be empty".to_string(),
        ));
    };
    let scheme_ok = first.is_ascii_alphabetic()
        && scheme_bytes.all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'));
    if !scheme_ok {
        return Err(AdbError::InvalidInput(format!(
            "url has invalid scheme '{scheme}'"
        )));
    }
    if rest.is_empty() {
        return Err(AdbError::InvalidInput(
            "url must include a target after the scheme".to_string(),
        ));
    }
    Ok(())
}

/// Resolves a common case-insensitive Android app alias to its package identifier.
#[must_use]
pub fn resolve_android_app_alias(name: &str) -> Option<&'static str> {
    match name.trim().to_ascii_lowercase().as_str() {
        "settings" => Some("com.android.settings"),
        "chrome" => Some("com.android.chrome"),
        "youtube" => Some("com.google.android.youtube"),
        "play store" | "playstore" => Some("com.android.vending"),
        "messages" => Some("com.google.android.apps.messaging"),
        "calendar" => Some("com.google.android.calendar"),
        "gmail" => Some("com.google.android.gm"),
        "photos" => Some("com.google.android.apps.photos"),
        _ => None,
    }
}

/// Returns `true` when `pm path <pkg>` stdout reports at least one installed APK path.
#[must_use]
pub fn parse_pm_path_installed(stdout: &str) -> bool {
    stdout.lines().any(|line| {
        line.trim()
            .strip_prefix("package:")
            .is_some_and(|path| !path.trim().is_empty())
    })
}

/// Returns `true` when `adb uninstall` or `pm uninstall` output reports `Success`.
#[must_use]
pub fn parse_pm_uninstall_succeeded(stdout: &str) -> bool {
    stdout
        .lines()
        .any(|line| line.trim().eq_ignore_ascii_case("success"))
}

/// Splits the last `package/activity` line of `cmd package resolve-activity --brief` output.
fn parse_resolved_component(stdout: &str) -> Option<(&str, &str)> {
    let last = stdout
        .lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty())?;
    let (pkg, activity) = last.split_once('/')?;
    if activity.contains('/') {
        return None;
    }
    validate_activity_name(activity).ok()?;
    Some((pkg, activity))
}

/// Parses the resolved `package/activity` line returned by `cmd package resolve-activity --brief`.
#[must_use]
pub fn parse_resolved_launcher_activity(stdout: &str, expected_pkg: &str) -> Option<String> {
    let (pkg, activity) = parse_resolved_component(stdout)?;
    (pkg == expected_pkg).then(|| activity.to_string())
}

/// Looks up `name` in [`ANDROID_SYSTEM_APP_INTENTS`], ignoring case.
#[must_use]
pub fn android_system_app(name: &str) -> Option<(&'static str, Option<&'static str>)> {
    let lower = name.trim().to_ascii_lowercase();
    ANDROID_SYSTEM_APP_INTENTS
        .iter()
        .find_map(|(alias, intent, fallback)| (*alias == lower).then_some((*intent, *fallback)))
}

/// Parses the single `package/activity` that handles an intent, or `None` for no match or a chooser.
#[must_use]
pub fn parse_intent_handler(stdout: &str) -> Option<String> {
    let (pkg, activity) = parse_resolved_component(stdout)?;
    let chooser = pkg == "com.android.intentresolver"
        || activity.ends_with("ResolverActivity")
        || activity.ends_with("ChooserActivity");
    (!chooser && validate_package_name(pkg).is_ok()).then(|| format!("{pkg}/{activity}"))
}

/// Error detail when no single app handles a system app name.
#[must_use]
pub fn no_system_app_message(name: &str, intent: &str) -> String {
    format!(
        "no single app handles `{name}` on this device ({intent}); open it by package name instead"
    )
}

/// The first line, plus the next one when the first is only the header Android prints above an exception.
fn first_diagnostic_line(stdout: &str, stderr: &str, code: Option<i32>) -> String {
    let mut lines = stdout
        .lines()
        .chain(stderr.lines())
        .map(str::trim)
        .filter(|line| !line.is_empty());
    let Some(first) = lines.next() else {
        return match code {
            Some(c) => format!("exit {c}"),
            None => "terminated by signal".to_string(),
        };
    };
    let is_header =
        first.starts_with("Exception occurred while executing '") && first.ends_with("':");
    match lines.next() {
        Some(reason) if is_header => {
            let hint = if reason.contains("INJECT_EVENTS") {
                " The phone is blocking simulated input from adb. On Xiaomi phones, check that \"USB debugging (Security settings)\" is on in Developer options."
            } else {
                ""
            };
            format!("{first} {reason}{hint}")
        }
        _ if first.contains(IDLE_TIMEOUT) => format!(
            "{first} The screen keeps moving, for example while music or video plays. Pause it, or use a screenshot."
        ),
        _ => first.to_string(),
    }
}

/// What `uiautomator dump` prints, with exit code 0, when the screen never stops changing.
const IDLE_TIMEOUT: &str = "could not get idle state";

static UI_DUMP_SEQ: AtomicU64 = AtomicU64::new(0);

fn next_ui_dump_path() -> String {
    let seq = UI_DUMP_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("/data/local/tmp/lusor-ui-{}-{seq}.xml", std::process::id())
}

fn is_idle_timeout(text: &str) -> bool {
    text.to_ascii_lowercase().contains(IDLE_TIMEOUT)
}

fn has_dump_error(text: &str) -> bool {
    has_android_shell_error(text)
        || is_idle_timeout(text)
        || text
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == "ERROR")
}

fn format_not_idle_error(detail: &str, fallback_not_idle: bool) -> String {
    let base = format!(
        "the screen did not go idle, so its UI tree could not be read; it may be animating (uiautomator: {IDLE_TIMEOUT})"
    );
    let trimmed = detail.trim();
    if !fallback_not_idle && !trimmed.is_empty() && !is_idle_timeout(trimmed) {
        format!("{base}; fallback: {trimmed}")
    } else {
        base
    }
}

fn has_android_shell_error(output: &str) -> bool {
    output.contains("monkey aborted")
        || output.contains(IDLE_TIMEOUT)
        || output
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == "Exception" || word == "Error")
}

/// The message of a fatal line in the adb server log, such as `... F adb     : main.cpp:172 could not ...`.
fn fatal_adb_log_message(line: &str) -> Option<&str> {
    let (_, rest) = line.split_once(" F adb")?;
    let (location, message) = rest.trim_start().strip_prefix(": ")?.split_once(' ')?;
    let (_, line_number) = location.rsplit_once(':')?;
    line_number.parse::<u32>().ok().map(|_| message.trim())
}

/// The fatal line of the server log adb prints when its server cannot start, else the first line that is not adb's `* ...` progress.
fn adb_failure_reason(stdout: &str, stderr: &str, code: Option<i32>) -> String {
    let lines = || stdout.lines().chain(stderr.lines()).map(str::trim);
    lines()
        .find_map(fatal_adb_log_message)
        .or_else(|| lines().find(|line| !line.is_empty() && !line.starts_with("* ")))
        .map_or_else(
            || first_diagnostic_line(stdout, stderr, code),
            ToString::to_string,
        )
}

fn read_bounded_pipe<R: Read>(mut reader: R) -> Vec<u8> {
    let mut buf = Vec::new();
    let _ = reader
        .by_ref()
        .take(MAX_ADB_OUTPUT_BYTES)
        .read_to_end(&mut buf);
    buf
}

// INVARIANT: Unix test spawns take a read lock and stub-script writers take a write lock so no forked child inherits an open writable script fd (Linux ETXTBSY).
#[cfg(all(test, unix))]
static STUB_ADB_EXEC_LOCK: std::sync::RwLock<()> = std::sync::RwLock::new(());

#[cfg(any(windows, test))]
const DEFAULT_ADB_SERVER_PORT: u16 = 5037;

#[cfg(any(windows, test))]
fn is_adb_executable_path(program: &OsStr) -> bool {
    if let Some(raw) = program.to_str() {
        let name = raw.rsplit(['\\', '/']).next().unwrap_or(raw);
        let stem = match name.len().checked_sub(4) {
            Some(prefix_len)
                if name.is_char_boundary(prefix_len)
                    && name[prefix_len..].eq_ignore_ascii_case(".exe") =>
            {
                &name[..prefix_len]
            }
            _ => name,
        };
        return stem.eq_ignore_ascii_case("adb");
    }
    Path::new(program)
        .file_stem()
        .is_some_and(|stem| stem.eq_ignore_ascii_case("adb"))
}

#[cfg(any(windows, test))]
fn local_adb_server_addr(port_env: Option<&str>, socket_env: Option<&str>) -> Option<SocketAddr> {
    if let Some(raw_socket) = socket_env.map(str::trim).filter(|s| !s.is_empty()) {
        let spec = raw_socket.strip_prefix("tcp:")?;
        let (host, port_str) = spec.rsplit_once(':')?;
        if !host.eq_ignore_ascii_case("127.0.0.1") && !host.eq_ignore_ascii_case("localhost") {
            return None;
        }
        let port = port_str.parse::<u16>().ok().filter(|p| *p > 0)?;
        return Some(SocketAddr::from(([127, 0, 0, 1], port)));
    }
    let port = match port_env.map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => raw.parse::<u16>().ok().filter(|p| *p > 0)?,
        None => DEFAULT_ADB_SERVER_PORT,
    };
    Some(SocketAddr::from(([127, 0, 0, 1], port)))
}

#[cfg(any(windows, test))]
fn should_prestart_adb_server<'a>(
    program: &OsStr,
    args: impl IntoIterator<Item = &'a OsStr>,
) -> bool {
    if !is_adb_executable_path(program) {
        return false;
    }
    let mut skip_next = false;
    for arg in args {
        if skip_next {
            skip_next = false;
            continue;
        }
        if let Some(s) = arg.to_str() {
            if matches!(s, "-H" | "-P" | "-L") {
                return false;
            }
            if matches!(s, "-s" | "-t") {
                skip_next = true;
                continue;
            }
            if s.starts_with('-') {
                continue;
            }
            return !matches!(s, "version" | "kill-server");
        }
        return true;
    }
    false
}

#[cfg(windows)]
fn windows_powershell_path() -> std::path::PathBuf {
    if let Some(root) = std::env::var_os("SystemRoot") {
        let candidate = Path::new(&root)
            .join("System32")
            .join("WindowsPowerShell")
            .join("v1.0")
            .join("powershell.exe");
        if candidate.is_file() {
            return candidate;
        }
    }
    std::path::PathBuf::from("powershell.exe")
}

/// Starts the local `adb` daemon detached on Windows via `Start-Process` (`ShellExecuteExW`)
/// before invoking `adb` directly. Rust's `std::process::Command` spawns children with
/// `bInheritHandles = TRUE` on Windows, so letting `adb` auto-spawn `fork-server server`
/// leaks the caller's stdout/stderr pipe handles into the long-lived daemon and hangs piped
/// callers indefinitely even after this process exits.
#[cfg(windows)]
fn ensure_windows_adb_server(cmd: &Command) {
    use std::net::TcpStream;
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const PROBE_TIMEOUT: Duration = Duration::from_millis(50);
    const START_TIMEOUT: Duration = Duration::from_secs(5);

    if !should_prestart_adb_server(cmd.get_program(), cmd.get_args()) {
        return;
    }
    let port_env = std::env::var("ANDROID_ADB_SERVER_PORT").ok();
    let socket_env = std::env::var("ADB_SERVER_SOCKET")
        .ok()
        .or_else(|| std::env::var("ANDROID_ADB_SERVER_SOCKET").ok());
    let Some(addr) = local_adb_server_addr(port_env.as_deref(), socket_env.as_deref()) else {
        return;
    };
    if TcpStream::connect_timeout(&addr, PROBE_TIMEOUT).is_ok() {
        return;
    }

    let ps_cmd = if addr.port() == DEFAULT_ADB_SERVER_PORT {
        "Start-Process -FilePath $env:PHONE_CLI_ADB_START -ArgumentList 'start-server' -WindowStyle Hidden"
    } else {
        "Start-Process -FilePath $env:PHONE_CLI_ADB_START -ArgumentList @('-P', $env:PHONE_CLI_ADB_PORT, 'start-server') -WindowStyle Hidden"
    };
    let started = Command::new(windows_powershell_path())
        .args(["-NoProfile", "-NonInteractive", "-Command", ps_cmd])
        .env("PHONE_CLI_ADB_START", cmd.get_program())
        .env("PHONE_CLI_ADB_PORT", addr.port().to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    if !matches!(started, Ok(status) if status.success()) {
        return;
    }

    let deadline = Instant::now() + START_TIMEOUT;
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&addr, PROBE_TIMEOUT).is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }
}

fn run_command_with_timeout(
    cmd: &mut Command,
    label: &str,
    timeout: Duration,
) -> Result<Output, AdbError> {
    #[cfg(windows)]
    ensure_windows_adb_server(cmd);

    let mut child = {
        #[cfg(all(test, unix))]
        let _spawn_guard = STUB_ADB_EXEC_LOCK
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
    }
    .map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            AdbError::NotFound
        } else {
            AdbError::Io(err)
        }
    })?;

    let stdout_handle = child
        .stdout
        .take()
        .map(|pipe| thread::spawn(move || read_bounded_pipe(pipe)));
    let stderr_handle = child
        .stderr
        .take()
        .map(|pipe| thread::spawn(move || read_bounded_pipe(pipe)));

    let deadline = Instant::now() + timeout;
    let mut poll_ms = 2u64;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                let now = Instant::now();
                if now >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(AdbError::TimedOut {
                        command: label.to_string(),
                        timeout_ms: u64::try_from(timeout.as_millis()).unwrap_or(u64::MAX),
                    });
                }
                let remaining = deadline.saturating_duration_since(now);
                thread::sleep(Duration::from_millis(poll_ms).min(remaining));
                poll_ms = (poll_ms * 2).min(25);
            }
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(AdbError::Io(err));
            }
        }
    };

    let stdout = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    Ok(Output {
        status,
        stdout,
        stderr,
    })
}

fn is_executable_file(path: &std::path::Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

#[cfg(not(windows))]
fn wsl_windows_user_root_under(
    mnt_root: &std::path::Path,
    dir: &std::path::Path,
) -> Option<std::path::PathBuf> {
    use std::path::Component;

    let rel = dir.strip_prefix(mnt_root).ok()?;
    let mut comps = rel.components();
    let Component::Normal(drive) = comps.next()? else {
        return None;
    };
    let drive_str = drive.to_str()?;
    if drive_str.len() != 1 || !drive_str.as_bytes()[0].is_ascii_alphabetic() {
        return None;
    }
    let Component::Normal(users_dir) = comps.next()? else {
        return None;
    };
    if !users_dir.to_str()?.eq_ignore_ascii_case("Users") {
        return None;
    }
    let Component::Normal(user) = comps.next()? else {
        return None;
    };
    let user_str = user.to_str()?;
    if user_str.is_empty()
        || ["public", "default", "default user", "all users"]
            .iter()
            .any(|skip| user_str.eq_ignore_ascii_case(skip))
    {
        return None;
    }
    Some(mnt_root.join(drive).join(users_dir).join(user))
}

/// Discovered `adb` executable location and whether it was found directly on `PATH`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedAdb {
    /// Path to the discovered `adb` executable.
    pub path: std::path::PathBuf,
    /// `true` when found as the primary `adb` executable directly on `PATH`; `false` when
    /// resolved via `ANDROID_HOME`, `ANDROID_SDK_ROOT`, an OS default SDK path, or WSL2 fallback.
    pub on_path: bool,
}

#[derive(Clone, Copy)]
enum HostOs {
    MacOs,
    Linux,
    Windows,
    Other,
}

impl HostOs {
    const fn current() -> Self {
        if cfg!(target_os = "macos") {
            Self::MacOs
        } else if cfg!(target_os = "linux") {
            Self::Linux
        } else if cfg!(windows) {
            Self::Windows
        } else {
            Self::Other
        }
    }
}

fn primary_adb_names() -> &'static [&'static str] {
    if cfg!(windows) {
        &["adb.exe", "adb"]
    } else {
        &["adb"]
    }
}

fn find_adb_in_dir(dir: &std::path::Path, names: &[&str]) -> Option<std::path::PathBuf> {
    if dir.as_os_str().is_empty() {
        return None;
    }
    for name in names {
        let candidate = dir.join(name);
        if is_executable_file(&candidate) {
            return Some(candidate);
        }
    }
    None
}

fn find_adb_in_sdk_root(sdk_root: &std::path::Path, names: &[&str]) -> Option<std::path::PathBuf> {
    if sdk_root.as_os_str().is_empty() {
        return None;
    }
    find_adb_in_dir(&sdk_root.join("platform-tools"), names)
}

fn default_android_sdk_roots_for_os(
    os: HostOs,
    home: Option<&std::path::Path>,
    local_app_data: Option<&std::path::Path>,
) -> Vec<std::path::PathBuf> {
    let mut roots = Vec::new();
    match os {
        HostOs::MacOs => {
            if let Some(home) = home.filter(|p| !p.as_os_str().is_empty()) {
                roots.push(home.join("Library").join("Android").join("sdk"));
            }
        }
        HostOs::Linux => {
            if let Some(home) = home.filter(|p| !p.as_os_str().is_empty()) {
                roots.push(home.join("Android").join("Sdk"));
            }
        }
        HostOs::Windows => {
            if let Some(local) = local_app_data.filter(|p| !p.as_os_str().is_empty()) {
                roots.push(local.join("Android").join("Sdk"));
            }
        }
        HostOs::Other => {}
    }
    roots
}

fn find_adb_executable_with_roots(
    path_var: Option<&std::ffi::OsStr>,
    android_home: Option<&std::path::Path>,
    android_sdk_root: Option<&std::path::Path>,
    default_sdk_roots: &[std::path::PathBuf],
    #[cfg_attr(windows, allow(unused_variables))] wsl_mnt_root: &std::path::Path,
) -> Option<(std::path::PathBuf, bool)> {
    let primary_names = primary_adb_names();

    if let Some(paths) = path_var.filter(|p| !p.is_empty()) {
        for dir in std::env::split_paths(paths) {
            if let Some(candidate) = find_adb_in_dir(&dir, primary_names) {
                return Some((candidate, true));
            }
        }
    }

    if let Some(candidate) =
        android_home.and_then(|sdk_root| find_adb_in_sdk_root(sdk_root, primary_names))
    {
        return Some((candidate, false));
    }

    if let Some(candidate) =
        android_sdk_root.and_then(|sdk_root| find_adb_in_sdk_root(sdk_root, primary_names))
    {
        return Some((candidate, false));
    }

    for sdk_root in default_sdk_roots {
        if let Some(candidate) = find_adb_in_sdk_root(sdk_root, primary_names) {
            return Some((candidate, false));
        }
    }

    #[cfg(not(windows))]
    if let Some(paths) = path_var.filter(|p| !p.is_empty()) {
        for dir in std::env::split_paths(paths) {
            if let Some(candidate) = find_adb_in_dir(&dir, &["adb.exe"]) {
                return Some((candidate, false));
            }
        }

        let mut seen_roots = HashSet::new();
        for dir in std::env::split_paths(paths) {
            let Some(user_root) = wsl_windows_user_root_under(wsl_mnt_root, &dir) else {
                continue;
            };
            if !seen_roots.insert(user_root.clone()) {
                continue;
            }
            let candidate = user_root
                .join("AppData")
                .join("Local")
                .join("Android")
                .join("Sdk")
                .join("platform-tools")
                .join("adb.exe");
            if is_executable_file(&candidate) {
                return Some((candidate, false));
            }
        }
    }

    None
}

/// Locates the `adb` executable and reports whether it was found directly on `PATH`.
///
/// Searches in order: `PATH`, `$ANDROID_HOME/platform-tools`, `$ANDROID_SDK_ROOT/platform-tools`,
/// OS default Android SDK locations (`~/Library/Android/sdk` on macOS, `~/Android/Sdk` on Linux,
/// `%LOCALAPPDATA%\Android\Sdk` on Windows), and on non-Windows hosts the WSL2 `adb.exe` and
/// Windows user SDK fallback.
#[must_use]
pub fn resolve_adb_executable() -> Option<ResolvedAdb> {
    let path_var = std::env::var_os("PATH");
    let android_home = std::env::var_os("ANDROID_HOME").map(std::path::PathBuf::from);
    let android_sdk_root = std::env::var_os("ANDROID_SDK_ROOT").map(std::path::PathBuf::from);
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
    let local_app_data = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from);
    let default_sdk_roots = default_android_sdk_roots_for_os(
        HostOs::current(),
        home.as_deref(),
        local_app_data.as_deref(),
    );
    find_adb_executable_with_roots(
        path_var.as_deref(),
        android_home.as_deref(),
        android_sdk_root.as_deref(),
        &default_sdk_roots,
        std::path::Path::new("/mnt"),
    )
    .map(|(path, on_path)| ResolvedAdb { path, on_path })
}

/// Locates the `adb` executable across `PATH`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, OS default
/// Android SDK directories, and WSL2 fallback paths.
#[must_use]
pub fn find_adb_executable() -> Option<std::path::PathBuf> {
    resolve_adb_executable().map(|resolved| resolved.path)
}

/// Returns the `adb` program string to pass to [`std::process::Command::new`].
///
/// Uses `"adb"` when primary `adb` is on `PATH` (or when no binary is discovered so process spawn
/// reports a standard not-found error), and the resolved executable path when `adb` was discovered
/// outside `PATH`.
#[must_use]
pub fn resolve_adb_program() -> String {
    match resolve_adb_executable() {
        Some(ResolvedAdb { on_path: true, .. }) | None => "adb".to_string(),
        Some(ResolvedAdb {
            path,
            on_path: false,
        }) => path.to_string_lossy().into_owned(),
    }
}

/// Fixed-argument wrapper around the local `adb` binary.
#[derive(Debug, Clone)]
pub struct AdbClient {
    adb_path: Option<String>,
    serial: Option<String>,
    timeout: Duration,
    sdk_level: OnceLock<Option<u32>>,
}

fn strip_xml_prolog(raw: &str) -> &str {
    let trimmed = raw.trim_start();
    if let Some(rest) = trimmed.strip_prefix("<?xml") {
        if let Some(end) = rest.find("?>") {
            return rest[end + 2..].trim_start();
        }
    }
    trimmed
}

fn extract_direct_ui_xml(raw: &str) -> Option<&str> {
    let xml = complete_ui_xml(raw)?;
    (!xml.starts_with("<displays") || has_active_window(xml)).then_some(xml)
}

fn complete_ui_xml(raw: &str) -> Option<&str> {
    let body = strip_xml_prolog(raw);
    if body.starts_with("<displays") {
        let end = body.rfind("</displays>")?;
        return Some(&body[..end + "</displays>".len()]);
    }
    if body.starts_with("<hierarchy") {
        let end = body.rfind("</hierarchy>")?;
        return Some(&body[..end + "</hierarchy>".len()]);
    }
    None
}

impl AdbClient {
    /// Creates an `adb` client bound to a specific device serial.
    #[must_use]
    pub fn new(serial: impl Into<String>) -> Self {
        Self {
            adb_path: None,
            serial: Some(serial.into()),
            timeout: DEFAULT_ADB_TIMEOUT,
            sdk_level: OnceLock::new(),
        }
    }

    /// Creates an `adb` client with no `-s` serial (for host-wide commands like `devices -l`).
    #[must_use]
    pub fn global() -> Self {
        Self {
            adb_path: None,
            serial: None,
            timeout: DEFAULT_ADB_TIMEOUT,
            sdk_level: OnceLock::new(),
        }
    }

    /// Overrides the `adb` binary path (for testing or custom SDK paths).
    #[must_use]
    pub fn with_adb_path(mut self, adb_path: impl Into<String>) -> Self {
        self.adb_path = Some(adb_path.into());
        self
    }

    fn effective_adb_path(&self) -> String {
        self.adb_path.clone().unwrap_or_else(resolve_adb_program)
    }

    /// Overrides the per-command timeout applied to blocking `adb` invocations.
    #[must_use]
    pub const fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// Returns the bound device serial, if any.
    #[must_use]
    pub fn serial(&self) -> Option<&str> {
        self.serial.as_deref()
    }

    fn run_raw_with_timeout(
        &self,
        args: &[&str],
        label: &str,
        timeout: Duration,
    ) -> Result<Output, AdbError> {
        let adb_path = self.effective_adb_path();
        let mut cmd = Command::new(&adb_path);
        if let Some(serial) = &self.serial {
            cmd.arg("-s").arg(serial);
        }
        cmd.args(args);
        run_command_with_timeout(&mut cmd, label, timeout)
    }

    fn run_raw(&self, args: &[&str], label: &str) -> Result<Output, AdbError> {
        self.run_raw_with_timeout(args, label, self.timeout)
    }

    fn run_shell_checked_with_timeout(
        &self,
        shell_args: &[&str],
        label: &str,
        timeout: Duration,
    ) -> Result<String, AdbError> {
        let mut args = Vec::with_capacity(shell_args.len() + 1);
        args.push("shell");
        args.extend_from_slice(shell_args);
        let output = self.run_raw_with_timeout(&args, label, timeout)?;
        let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
        let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
        let combined = format!("{stdout}\n{stderr}");
        if !output.status.success() || has_android_shell_error(&combined) {
            return Err(AdbError::CommandFailed {
                command: label.to_string(),
                code: output.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
            });
        }
        Ok(stdout)
    }

    fn run_shell_checked(&self, shell_args: &[&str], label: &str) -> Result<String, AdbError> {
        self.run_shell_checked_with_timeout(shell_args, label, self.timeout)
    }

    /// Lists all devices reported by `adb devices -l`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::NotFound`] if `adb` is missing, [`AdbError::TimedOut`] if the
    /// command exceeds its timeout, or [`AdbError::CommandFailed`] if `adb devices -l` fails.
    pub fn list_devices(&self) -> Result<Vec<AdbDevice>, AdbError> {
        let adb_path = self.effective_adb_path();
        let mut cmd = Command::new(&adb_path);
        cmd.args(["devices", "-l"]);
        let output = run_command_with_timeout(&mut cmd, "devices -l", self.timeout)?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(AdbError::CommandFailed {
                command: "devices -l".to_string(),
                code: output.status.code(),
                detail: adb_failure_reason(&stdout, &stderr, output.status.code()),
            });
        }
        Ok(parse_adb_devices(&stdout))
    }

    /// Probes one authorized Android device's form factor and OS variant via a single bounded
    /// `adb shell` call (`ro.build.characteristics`, manufacturer/model, and `pm list features`).
    #[must_use]
    pub fn probe_form_factor(&self) -> Option<(FormFactor, DeviceOs)> {
        let probe_timeout = self.timeout.min(FORM_FACTOR_PROBE_TIMEOUT);
        let output = self
            .run_raw_with_timeout(
                &["shell", FORM_FACTOR_PROBE_CMD],
                "shell form-factor probe",
                probe_timeout,
            )
            .ok()?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        parse_android_form_factor_probe(&stdout)
    }

    /// Reads the physical Android hardware serial (`ro.serialno`) for this device
    /// via a bounded `adb shell getprop ro.serialno` call.
    #[must_use]
    pub fn probe_hardware_serial(&self) -> Option<String> {
        let probe_timeout = self.timeout.min(HARDWARE_SERIAL_PROBE_TIMEOUT);
        let output = self
            .run_raw_with_timeout(
                &["shell", "getprop", "ro.serialno"],
                "shell getprop ro.serialno",
                probe_timeout,
            )
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let serial = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if serial.is_empty() || serial.eq_ignore_ascii_case("unknown") {
            return None;
        }
        Some(serial)
    }

    /// Deduplicates authorized wireless ADB `<ip>:<port>` and mDNS TLS
    /// (`adb-..._adb-tls-connect._tcp`) entries that refer to the same physical device.
    ///
    /// Makes zero `adb` calls unless `devices` contains both an authorized `<ip>:<port>`
    /// entry and a metadata-compatible authorized mDNS TLS entry.
    #[must_use]
    pub fn deduplicate_wireless_devices(&self, devices: Vec<AdbDevice>) -> Vec<AdbDevice> {
        let mut resolved_adb_path: Option<String> = None;
        deduplicate_wireless_adb_devices(devices, |serial| {
            let adb_path = resolved_adb_path.get_or_insert_with(|| self.effective_adb_path());
            Self::new(serial)
                .with_adb_path(adb_path.clone())
                .with_timeout(self.timeout)
                .probe_hardware_serial()
        })
    }

    /// Lists devices reported by `adb devices -l`, deduplicates overlapping wireless
    /// `<ip>:<port>` and mDNS TLS entries for the same physical device, and classifies each
    /// authorized device's [`FormFactor`] and [`DeviceOs`] via one fast bounded shell probe
    /// per device.
    ///
    /// Intended for device discovery (`phone devices`, `phone doctor`), never for hot
    /// tap/action paths.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::NotFound`], [`AdbError::TimedOut`], or [`AdbError::CommandFailed`]
    /// if `adb devices -l` fails.
    pub fn list_devices_detailed(&self) -> Result<Vec<AdbDevice>, AdbError> {
        let adb_path = self.effective_adb_path();
        let resolved = self.clone().with_adb_path(adb_path.clone());
        let mut devices = resolved.deduplicate_wireless_devices(resolved.list_devices()?);
        for dev in &mut devices {
            if !dev.state.is_authorized() {
                continue;
            }
            let client = Self::new(dev.serial.clone())
                .with_adb_path(adb_path.clone())
                .with_timeout(self.timeout);
            if let Some((form_factor, device_os)) = client.probe_form_factor() {
                dev.form_factor = Some(form_factor);
                dev.device_os = Some(device_os);
            }
        }
        Ok(devices)
    }

    /// Reads the current foreground Android package and activity via a bounded `adb shell` query.
    ///
    /// Runs [`ANDROID_FOREGROUND_COMMAND`] with a timeout capped at 3 seconds. Treats empty
    /// stdout or `grep` exit code `1` with no diagnostic stderr output as `Ok(None)`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::NotFound`], [`AdbError::Io`], [`AdbError::TimedOut`], or
    /// [`AdbError::CommandFailed`] if `adb` fails to execute the foreground query.
    pub fn foreground_app(&self) -> Result<Option<(String, Option<String>)>, AdbError> {
        let fg_timeout = self.timeout.min(FOREGROUND_APP_TIMEOUT);
        let output = self.run_raw_with_timeout(
            &["shell", ANDROID_FOREGROUND_COMMAND],
            "shell foreground app",
            fg_timeout,
        )?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            if output.status.code() == Some(1)
                && stdout.trim().is_empty()
                && stderr.trim().is_empty()
            {
                return Ok(None);
            }
            return Err(AdbError::CommandFailed {
                command: "shell foreground app".to_string(),
                code: output.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
            });
        }
        let Some(package) = parse_foreground_package(&stdout) else {
            return Ok(None);
        };
        let activity = parse_foreground_activity(&stdout);
        Ok(Some((package, activity)))
    }

    /// Reads the current foreground Android package name via [`Self::foreground_app`].
    ///
    /// # Errors
    ///
    /// Returns any [`AdbError`] reported by [`Self::foreground_app`].
    pub fn foreground_package(&self) -> Result<Option<String>, AdbError> {
        Ok(self.foreground_app()?.map(|(pkg, _)| pkg))
    }

    /// Refuses bare untargeted typing when an Android permission prompt is in the foreground.
    ///
    /// Fails open (`Ok(())`) when the foreground app cannot be read or is not a permission prompt.
    /// Call only from bare untargeted `type` paths, never from [`Self::text`].
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::PermissionPrompt`] if [`Self::foreground_app`] reports an active
    /// Android permission prompt.
    pub fn guard_untargeted_type(&self) -> Result<(), AdbError> {
        let Ok(Some((package, activity))) = self.foreground_app() else {
            return Ok(());
        };
        if is_android_permission_prompt(&package, activity.as_deref()) {
            return Err(AdbError::PermissionPrompt { package });
        }
        Ok(())
    }

    /// Reads the active display size via `adb shell wm size`.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails or returns an unparseable `wm size` reply.
    pub fn wm_size(&self) -> Result<ScreenSize, AdbError> {
        let output = self.run_raw(&["shell", "wm", "size"], "shell wm size")?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(AdbError::CommandFailed {
                command: "shell wm size".to_string(),
                code: output.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
            });
        }
        parse_wm_size(&stdout).ok_or_else(|| {
            AdbError::Parse(format!("unrecognized wm size output: {}", stdout.trim()))
        })
    }

    /// Reads the default display size in its current orientation.
    ///
    /// Falls back to [`Self::wm_size`] when the window manager dump has no usable size.
    ///
    /// # Errors
    ///
    /// Returns an error if both reads fail.
    pub fn current_display_size(&self) -> Result<ScreenSize, AdbError> {
        self.display_state().map(|(size, _)| size)
    }

    fn display_state(&self) -> Result<(ScreenSize, bool), AdbError> {
        let output = self
            .run_raw_with_timeout(
                &["shell", ANDROID_DISPLAY_SIZE_COMMAND],
                "shell dumpsys window displays",
                self.timeout.min(DISPLAY_SIZE_TIMEOUT),
            )
            .ok();
        let text = output
            .as_ref()
            .map(|out| String::from_utf8_lossy(&out.stdout))
            .unwrap_or_default();
        let size = parse_current_display_size(&text).map_or_else(|| self.wm_size(), Ok)?;
        Ok((size, may_have_split_panes(&text)))
    }

    /// Reads where the on-screen keyboard is, or `None` when it is closed.
    ///
    /// # Errors
    ///
    /// Returns an error if the shell command cannot run.
    pub fn soft_keyboard_frame(&self) -> Result<Option<Frame>, AdbError> {
        let out = self.run_raw_with_timeout(
            &["shell", ANDROID_SOFT_KEYBOARD_COMMAND],
            "shell dumpsys window displays",
            self.timeout.min(DISPLAY_SIZE_TIMEOUT),
        )?;
        Ok(parse_soft_keyboard_frame(&String::from_utf8_lossy(
            &out.stdout,
        )))
    }

    /// Reads whether a text field is connected to the keyboard, or `None` when the device does not
    /// report it.
    ///
    /// # Errors
    ///
    /// Returns an error if the shell command cannot run.
    pub fn text_input_connected(&self) -> Result<Option<bool>, AdbError> {
        let out = self.run_raw_with_timeout(
            &["shell", ANDROID_TEXT_INPUT_COMMAND],
            "shell dumpsys input_method",
            self.timeout.min(DISPLAY_SIZE_TIMEOUT),
        )?;
        Ok(parse_text_input_connected(&String::from_utf8_lossy(
            &out.stdout,
        )))
    }

    /// Reads whether the screen is on, or `None` when the device does not report it.
    ///
    /// # Errors
    ///
    /// Returns an error if the shell command cannot run.
    pub fn screen_on(&self) -> Result<Option<bool>, AdbError> {
        let out = self.run_raw_with_timeout(
            &["shell", ANDROID_SCREEN_STATE_COMMAND],
            "shell cmd deviceidle get screen",
            self.timeout.min(DISPLAY_SIZE_TIMEOUT),
        )?;
        Ok(parse_screen_on(&String::from_utf8_lossy(&out.stdout)))
    }

    fn dump_ui_to_file(&self, dump_path: &str, compressed: bool) -> Result<(), (AdbError, bool)> {
        let label = if compressed {
            "shell uiautomator dump --compressed"
        } else {
            "shell uiautomator dump"
        };
        let args: Vec<&str> = if compressed {
            vec!["shell", "uiautomator", "dump", "--compressed", dump_path]
        } else {
            vec!["shell", "uiautomator", "dump", dump_path]
        };
        let output = self.run_raw(&args, label).map_err(|err| (err, false))?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        let combined = format!("{stdout}\n{stderr}");
        let not_idle = is_idle_timeout(&combined);
        if !output.status.success() || not_idle || has_dump_error(&combined) {
            return Err((
                AdbError::CommandFailed {
                    command: label.to_string(),
                    code: output.status.code(),
                    detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
                },
                not_idle,
            ));
        }
        Ok(())
    }

    /// Dumps the raw Android accessibility hierarchy XML via `uiautomator dump`.
    ///
    /// Asks for every window, because an open menu is a separate window that a plain dump leaves
    /// out. Accepts a plain hierarchy from Android versions that ignore `--windows`, and falls
    /// back to a unique per-call temp file when the reply has no active window. When
    /// `uiautomator` reports `could not get idle state` (for example on an animating screen),
    /// retries once with `--compressed` before failing with an actionable error.
    ///
    /// # Errors
    ///
    /// Returns an error if both `/dev/tty` streaming and fallback file dump fail.
    pub fn dump_ui_xml(&self) -> Result<String, AdbError> {
        let direct = self.run_raw(
            &["exec-out", "uiautomator", "dump", "--windows", "/dev/tty"],
            "exec-out uiautomator dump --windows",
        )?;
        let direct_text = String::from_utf8_lossy(&direct.stdout);
        if let Some(xml) = extract_direct_ui_xml(&direct_text) {
            return Ok(xml.to_string());
        }
        let direct_stderr = String::from_utf8_lossy(&direct.stderr);
        let first_not_idle = is_idle_timeout(&direct_text) || is_idle_timeout(&direct_stderr);
        let mut saw_not_idle = first_not_idle;
        let mut fallback_not_idle = false;

        let dump_path = next_ui_dump_path();
        let mut dumped = self.dump_ui_to_file(&dump_path, first_not_idle);
        if let Err((_, not_idle)) = &dumped {
            if !first_not_idle && *not_idle {
                saw_not_idle = true;
                dumped = self.dump_ui_to_file(&dump_path, true);
            }
        }
        if let Err((err, not_idle)) = dumped {
            let _ = self.run_raw(&["shell", "rm", "-f", &dump_path], "shell rm");
            if not_idle {
                saw_not_idle = true;
                fallback_not_idle = true;
            }
            if saw_not_idle {
                return Err(AdbError::CommandFailed {
                    command: "uiautomator dump".to_string(),
                    code: None,
                    detail: format_not_idle_error(&err.to_string(), fallback_not_idle),
                });
            }
            return Err(err);
        }

        let read_result = self.run_raw(&["exec-out", "cat", &dump_path], "exec-out cat");
        let _ = self.run_raw(&["shell", "rm", "-f", &dump_path], "shell rm");

        let cat_out = match read_result {
            Ok(out) => out,
            Err(err) => {
                if saw_not_idle {
                    return Err(AdbError::CommandFailed {
                        command: "uiautomator dump".to_string(),
                        code: None,
                        detail: format_not_idle_error(&err.to_string(), fallback_not_idle),
                    });
                }
                return Err(err);
            }
        };
        if !cat_out.status.success() {
            let stdout = String::from_utf8_lossy(&cat_out.stdout);
            let stderr = String::from_utf8_lossy(&cat_out.stderr);
            let detail = first_diagnostic_line(&stdout, &stderr, cat_out.status.code());
            if saw_not_idle {
                return Err(AdbError::CommandFailed {
                    command: "uiautomator dump".to_string(),
                    code: cat_out.status.code(),
                    detail: format_not_idle_error(&detail, fallback_not_idle),
                });
            }
            return Err(AdbError::CommandFailed {
                command: "exec-out cat".to_string(),
                code: cat_out.status.code(),
                detail,
            });
        }
        let xml = String::from_utf8_lossy(&cat_out.stdout).into_owned();
        if !xml.contains("<hierarchy") {
            let snippet: String = xml.trim().chars().take(200).collect();
            let detail = if snippet.is_empty() {
                "no tree".to_string()
            } else {
                format!("uiautomator dump returned no hierarchy: {snippet}")
            };
            if saw_not_idle {
                return Err(AdbError::CommandFailed {
                    command: "uiautomator dump".to_string(),
                    code: None,
                    detail: format_not_idle_error(&detail, fallback_not_idle),
                });
            }
            return Err(AdbError::Parse(detail));
        }
        Ok(xml)
    }

    /// Captures, parses, and formats the current Android UI tree in a single XML pass.
    ///
    /// # Errors
    ///
    /// Returns an error if `uiautomator dump` fails.
    pub fn capture_ui(&self) -> Result<AndroidUiCapture, AdbError> {
        let xml = self.dump_ui_xml()?;
        let physical = self.wm_size().ok();
        let parsed = parse_uiautomator_hierarchy(&xml, physical);
        let formatted = format_elements(&parsed.nodes, &FormatOptions::default());
        Ok(AndroidUiCapture {
            nodes: parsed.nodes,
            formatted,
            screen: parsed.screen,
            package_name: parsed.package_name,
            rotation: parsed.rotation,
        })
    }

    /// Dispatches a tap at `(x, y)` via `adb shell input tap`.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn tap(&self, x: i32, y: i32) -> Result<(), AdbError> {
        let xs = x.to_string();
        let ys = y.to_string();
        self.run_shell_checked(&["input", "tap", &xs, &ys], "shell input tap")?;
        Ok(())
    }

    /// Dispatches a swipe via `adb shell input swipe`.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn swipe(
        &self,
        x1: i32,
        y1: i32,
        x2: i32,
        y2: i32,
        duration_ms: u32,
    ) -> Result<(), AdbError> {
        let x1s = x1.to_string();
        let y1s = y1.to_string();
        let x2s = x2.to_string();
        let y2s = y2.to_string();
        let ms = duration_ms.clamp(1, 60_000).to_string();
        self.run_shell_checked(
            &["input", "swipe", &x1s, &y1s, &x2s, &y2s, &ms],
            "shell input swipe",
        )?;
        Ok(())
    }

    /// Dispatches a long press by holding at `(x, y)` for `duration_ms`.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn long_press(&self, x: i32, y: i32, duration_ms: u32) -> Result<(), AdbError> {
        self.swipe(x, y, x, y, duration_ms.clamp(1, 10_000))
    }

    /// Dispatches a curved continuous touch path along `waypoints` using `input motionevent`,
    /// falling back cleanly to `input swipe` if the device does not support `motionevent`.
    ///
    /// Returns `Ok(true)` when the multi-point `motionevent` stream ran, or `Ok(false)` when
    /// the device fell back to a 2-point straight `input swipe`.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn swipe_waypoints(
        &self,
        waypoints: &[crate::humanize::SwipeWaypoint],
        fallback_duration_ms: u32,
    ) -> Result<bool, AdbError> {
        let Some(first) = waypoints.first() else {
            return Ok(true);
        };
        let Some(last) = waypoints.last() else {
            return Ok(true);
        };
        let Some(script) = crate::humanize::build_android_motionevent_script(waypoints) else {
            self.swipe(
                first.point.x,
                first.point.y,
                last.point.x,
                last.point.y,
                fallback_duration_ms,
            )?;
            return Ok(false);
        };
        let out = self.run_raw(&["shell", &script], "shell input motionevent")?;
        if out.status.code() == Some(42) {
            self.swipe(
                first.point.x,
                first.point.y,
                last.point.x,
                last.point.y,
                fallback_duration_ms,
            )?;
            return Ok(false);
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        let combined = format!("{stdout}\n{stderr}");
        let lower = combined.to_ascii_lowercase();
        if !out.status.success() && (lower.contains("unknown command") || lower.contains("usage:"))
        {
            self.swipe(
                first.point.x,
                first.point.y,
                last.point.x,
                last.point.y,
                fallback_duration_ms,
            )?;
            return Ok(false);
        }
        if !out.status.success() || has_android_shell_error(&combined) {
            return Err(AdbError::CommandFailed {
                command: "shell input motionevent".to_string(),
                code: out.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, out.status.code()),
            });
        }
        Ok(true)
    }

    fn try_media_session_dispatch(&self, cmd: &str) -> Result<bool, AdbError> {
        let out = self.run_raw(
            &["shell", "cmd", "media_session", "dispatch", cmd],
            "shell cmd media_session dispatch",
        )?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        Ok(out.status.success() && !media_session_dispatch_failed(&stdout, &stderr))
    }

    /// Dispatches one Android `KeyEvent` code.
    ///
    /// For media transport keycodes, tries `adb shell cmd media_session dispatch <cmd>`
    /// first so active media sessions receive the event even when foreground players
    /// ignore raw hardware keyevents, falling back to `adb shell input keyevent <keycode>`
    /// if the service call fails or is unavailable.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn keyevent(&self, keycode: u32) -> Result<(), AdbError> {
        if let Some(cmd) = android_media_session_dispatch_cmd(keycode) {
            if self.try_media_session_dispatch(cmd)? {
                return Ok(());
            }
        }
        let ks = keycode.to_string();
        self.run_shell_checked(&["input", "keyevent", &ks], "shell input keyevent")?;
        Ok(())
    }

    /// Sends Ctrl plus `keycode` via `input keycombination`. Returns `Ok(false)` when the device
    /// rejects it, as older Android builds without `keycombination` do.
    fn ctrl_combination(&self, keycode: u32) -> Result<bool, AdbError> {
        self.keycombination(&[KEYCODE_CTRL_LEFT, keycode])
    }

    /// Presses a chord from [`parse_android_key_chord`] with `input keycombination`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::CommandFailed`] on Android 12 and older (or an unknown version), where
    /// `keycombination` is missing or sends the keys without their modifiers, or if `adb` fails.
    pub fn key_chord(&self, codes: &[u32]) -> Result<(), AdbError> {
        let sdk = self.android_sdk_level()?;
        if sdk.is_none_or(|level| level < ANDROID_KEYCOMBINATION_MIN_SDK) {
            return Err(AdbError::CommandFailed {
                command: "shell input keycombination".to_string(),
                code: None,
                detail: key_chord_unsupported_message(sdk),
            });
        }
        if !self.keycombination(codes)? {
            return Err(AdbError::CommandFailed {
                command: "shell input keycombination".to_string(),
                code: None,
                detail: key_chord_rejected_message(sdk),
            });
        }
        Ok(())
    }

    /// Sends `codes` via `input keycombination`, or returns `Ok(false)` when the device rejects it.
    fn keycombination(&self, codes: &[u32]) -> Result<bool, AdbError> {
        let codes: Vec<String> = codes.iter().map(u32::to_string).collect();
        let mut args = vec!["shell", "input", "keycombination"];
        args.extend(codes.iter().map(String::as_str));
        let out = self.run_raw(&args, "shell input keycombination")?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        let stderr = String::from_utf8_lossy(&out.stderr);
        let combined = format!("{stdout}\n{stderr}");
        let lower = combined.to_ascii_lowercase();
        Ok(out.status.success()
            && !has_android_shell_error(&combined)
            && !lower.contains("unknown command")
            && !lower.contains("usage:"))
    }

    fn android_sdk_level(&self) -> Result<Option<u32>, AdbError> {
        if let Some(&cached) = self.sdk_level.get() {
            return Ok(cached);
        }
        let out = self.run_raw(
            &["shell", "getprop", "ro.build.version.sdk"],
            "shell getprop ro.build.version.sdk",
        )?;
        let level = if out.status.success() {
            parse_android_sdk_level(&String::from_utf8_lossy(&out.stdout))
        } else {
            None
        };
        let _ = self.sdk_level.set(level);
        Ok(level)
    }

    /// Pastes the clipboard into the focused field.
    ///
    /// On Android 12/12L (API 31-32) and older, `input keycombination` dispatches keys
    /// with `metaState=0`, so send `KEYCODE_PASTE` directly. On Android 13+ (API 33+) or
    /// when the SDK level is unavailable, send Ctrl+V first because Flutter text fields
    /// ignore `KEYCODE_PASTE`, keeping `KEYCODE_PASTE` as the fallback when `keycombination`
    /// is unsupported. A timeout is returned as an error, because the first paste may still
    /// have landed and a second one would repeat the text.
    fn paste(&self) -> Result<(), AdbError> {
        if let Some(sdk) = self.android_sdk_level()? {
            if sdk < ANDROID_KEYCOMBINATION_MIN_SDK {
                return self.keyevent(KEYCODE_PASTE);
            }
        }
        if self.ctrl_combination(KEYCODE_V)? {
            return Ok(());
        }
        self.keyevent(KEYCODE_PASTE)
    }

    /// Clears the currently focused Android text field.
    ///
    /// Uses `input keycombination 113 29` (Ctrl+A) plus `KEYCODE_DEL` on Android 13+
    /// (API 33+) or when the SDK level is unavailable. On Android 12/12L (API 31-32)
    /// and older, `input keycombination` dispatches keys with `metaState=0` and would
    /// type a literal `a`, so this skips `keycombination` and falls through directly
    /// to `KEYCODE_MOVE_END` plus one `KEYCODE_DEL` per character in the focused
    /// `EditText`, because surplus deletes can move into a previous field (Material
    /// time picker). Sends 200 deletes when that length cannot be read.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn clear_focused(&self) -> Result<(), AdbError> {
        let skip_keycombination = self
            .android_sdk_level()
            .ok()
            .flatten()
            .is_some_and(|sdk| sdk < ANDROID_KEYCOMBINATION_MIN_SDK);
        if !skip_keycombination && matches!(self.ctrl_combination(KEYCODE_A), Ok(true)) {
            return self.keyevent(KEYCODE_DEL);
        }
        let del_count = self
            .focused_text_len()
            .unwrap_or(CLEAR_FALLBACK_DEL_COUNT)
            .min(CLEAR_FALLBACK_DEL_COUNT);
        if del_count == 0 {
            return Ok(());
        }
        self.keyevent(KEYCODE_MOVE_END)?;
        let mut del_args = Vec::with_capacity(2 + del_count);
        del_args.push("input");
        del_args.push("keyevent");
        del_args.extend(std::iter::repeat_n("67", del_count));
        self.run_shell_checked(&del_args, "shell input keyevent")?;
        Ok(())
    }

    /// Character count of the focused single-line `EditText`, or `None` when it cannot be
    /// trusted (no such node, password, multi-line text, or a failed UI dump).
    fn focused_text_len(&self) -> Option<usize> {
        let xml = self.dump_ui_xml().ok()?;
        focused_edit_text_len(&xml)
    }

    fn type_ascii_chunks(&self, line: &str) -> Result<(), AdbError> {
        let chunks = encode_adb_text_args(line);
        for (idx, chunk) in chunks.iter().enumerate() {
            if idx > 0 {
                thread::sleep(INPUT_TEXT_CHUNK_PACING);
            }
            let chunk_timeout = self.timeout.saturating_add(Duration::from_millis(
                (chunk.len() as u64).saturating_mul(50),
            ));
            self.run_shell_checked_with_timeout(
                &["input", "text", chunk],
                "shell input text",
                chunk_timeout,
            )?;
        }
        Ok(())
    }

    fn set_clipboard_text(&self, line: &str) -> Result<(), AdbError> {
        let quoted = single_quote_sh(line);
        let output = self.run_raw(
            &["shell", "cmd", "clipboard", "set-text", &quoted],
            "shell cmd clipboard set-text",
        )?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if let Some(reason) = clipboard_unsupported_reason(&stdout, &stderr) {
            return Err(AdbError::CommandFailed {
                command: "shell cmd clipboard set-text".to_string(),
                code: output.status.code(),
                detail: format!(
                    "clipboard input is unsupported on this device ({reason}); refusing to paste stale clipboard"
                ),
            });
        }
        let combined = format!("{stdout}\n{stderr}");
        if !output.status.success() || has_android_shell_error(&combined) {
            return Err(AdbError::CommandFailed {
                command: "shell cmd clipboard set-text".to_string(),
                code: output.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
            });
        }
        Ok(())
    }

    /// Types text into the focused Android field.
    ///
    /// Short ASCII lines use paced `input text` chunks of at most [`MAX_INPUT_TEXT_CHARS`]
    /// characters. ASCII lines of at least [`ASCII_CLIPBOARD_PASTE_MIN_CHARS`] characters prefer
    /// `cmd clipboard set-text` plus paste so long strings do not drop keystrokes on live-filtering
    /// fields, falling back to paced `input text` chunks when clipboard paste is unsupported or
    /// fails (except on paste timeout, where the paste may already have landed).
    /// Non-ASCII lines (such as Korean Hangul) require `cmd clipboard set-text` plus paste and
    /// return an error without pasting stale clipboard contents when `cmd clipboard` is
    /// unsupported (including exit-0 `No shell command implementation.`).
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `text` is empty, contains NUL bytes or horizontal
    /// tab (`\t`), or exceeds [`MAX_TEXT_CHARS`], or [`AdbError::CommandFailed`] /
    /// [`AdbError::TimedOut`] if `adb` fails.
    pub fn text(&self, text: &str) -> Result<(), AdbError> {
        validate_android_text(text)?;

        for (idx, line) in text.split('\n').enumerate() {
            let line = line.strip_suffix('\r').unwrap_or(line);
            if idx > 0 {
                self.keyevent(KEYCODE_ENTER)?;
            }
            if line.is_empty() {
                continue;
            }
            if line.is_ascii() {
                if line.len() >= ASCII_CLIPBOARD_PASTE_MIN_CHARS {
                    match self.set_clipboard_text(line) {
                        Ok(()) => match self.paste() {
                            Ok(()) => continue,
                            Err(
                                err @ (AdbError::NotFound
                                | AdbError::Io(_)
                                | AdbError::TimedOut { .. }),
                            ) => return Err(err),
                            Err(_) => {}
                        },
                        Err(
                            err
                            @ (AdbError::NotFound | AdbError::Io(_) | AdbError::TimedOut { .. }),
                        ) => return Err(err),
                        Err(_) => {}
                    }
                }
                self.type_ascii_chunks(line)?;
            } else {
                self.set_clipboard_text(line)?;
                self.paste()?;
            }
        }
        Ok(())
    }

    /// Starts the one activity that handles `intent`, or returns `false` when none does.
    ///
    /// # Errors
    ///
    /// Returns an error if a shell command fails.
    pub fn start_intent_handler(&self, intent: &str) -> Result<bool, AdbError> {
        let mut resolve = vec!["cmd", "package", "resolve-activity", "--brief"];
        resolve.extend(intent.split_whitespace());
        let out = self.run_shell_checked(&resolve, "shell cmd package resolve-activity")?;
        let Some(component) = parse_intent_handler(&out) else {
            return Ok(false);
        };
        let component = single_quote_sh(&component);
        let mut start = vec!["am", "start", "-W"];
        start.extend(intent.split_whitespace());
        start.extend(["-n", component.as_str()]);
        self.run_shell_checked(&start, "shell am start")?;
        Ok(true)
    }

    /// Launches an Android application via `am start` (with launcher-activity
    /// resolution and `monkey` fallback).
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `package` or `activity` is malformed,
    /// or [`AdbError::CommandFailed`] if launch fails.
    pub fn am_start(&self, package: &str, activity: Option<&str>) -> Result<(), AdbError> {
        validate_package_name(package)?;
        if let Some(act) = activity {
            validate_activity_name(act)?;
            let component = single_quote_sh(&format!("{package}/{act}"));
            self.run_shell_checked(&["am", "start", "-W", "-n", &component], "shell am start")?;
            return Ok(());
        }

        if let Ok(resolved_out) = self.run_raw(
            &[
                "shell",
                "cmd",
                "package",
                "resolve-activity",
                "--brief",
                "-a",
                "android.intent.action.MAIN",
                "-c",
                "android.intent.category.LAUNCHER",
                package,
            ],
            "shell cmd package resolve-activity",
        ) {
            if resolved_out.status.success() {
                let text = String::from_utf8_lossy(&resolved_out.stdout);
                if let Some(resolved_act) = parse_resolved_launcher_activity(&text, package) {
                    let component = single_quote_sh(&format!("{package}/{resolved_act}"));
                    if self
                        .run_shell_checked(
                            &[
                                "am",
                                "start",
                                "-W",
                                "-a",
                                "android.intent.action.MAIN",
                                "-c",
                                "android.intent.category.LAUNCHER",
                                "-n",
                                &component,
                            ],
                            "shell am start",
                        )
                        .is_ok()
                    {
                        return Ok(());
                    }
                }
            }
        }

        self.run_shell_checked(
            &[
                "monkey",
                "-p",
                package,
                "-c",
                "android.intent.category.LAUNCHER",
                "1",
            ],
            "shell monkey",
        )?;
        Ok(())
    }

    /// Stops an Android application via `adb shell am force-stop`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] for an invalid package name or
    /// [`AdbError::CommandFailed`] if `am force-stop` fails.
    pub fn force_stop(&self, package: &str) -> Result<(), AdbError> {
        validate_package_name(package)?;
        self.run_shell_checked(&["am", "force-stop", package], "shell am force-stop")?;
        Ok(())
    }

    /// Checks whether an Android package is installed via language-independent `pm path`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] for an invalid package name, or an [`AdbError`]
    /// if `adb` fails with a transport or shell error.
    pub fn is_package_installed(&self, package: &str) -> Result<bool, AdbError> {
        validate_package_name(package)?;
        let output = self.run_raw(&["shell", "pm", "path", package], "shell pm path")?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if parse_pm_path_installed(&stdout) {
            return Ok(true);
        }
        let combined = format!("{stdout}\n{stderr}");
        let has_transport_err = !stderr.trim().is_empty()
            || has_android_shell_error(&combined)
            || combined.to_ascii_lowercase().contains("error:");
        if has_transport_err {
            return Err(AdbError::CommandFailed {
                command: "shell pm path".to_string(),
                code: output.status.code(),
                detail: adb_failure_reason(&stdout, &stderr, output.status.code()),
            });
        }
        if output.status.success() || output.status.code() == Some(1) {
            return Ok(false);
        }
        Err(AdbError::CommandFailed {
            command: "shell pm path".to_string(),
            code: output.status.code(),
            detail: adb_failure_reason(&stdout, &stderr, output.status.code()),
        })
    }

    /// Opens Android Settings App Info for `package` via `APPLICATION_DETAILS_SETTINGS`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] for an invalid package name, or an [`AdbError`]
    /// if `am start` fails.
    pub fn open_app_info(&self, package: &str) -> Result<(), AdbError> {
        validate_package_name(package)?;
        let data_uri = format!("package:{package}");
        self.run_shell_checked(
            &[
                "am",
                "start",
                "-W",
                "-a",
                "android.settings.APPLICATION_DETAILS_SETTINGS",
                "-d",
                &data_uri,
            ],
            "shell am start app-info",
        )?;
        Ok(())
    }

    /// Uninstalls an Android package directly via `adb uninstall` (falling back to
    /// `pm uninstall --user 0` when needed).
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] for an invalid package name or
    /// [`AdbError::CommandFailed`] if uninstallation fails.
    pub fn uninstall_package(&self, package: &str) -> Result<(), AdbError> {
        validate_package_name(package)?;
        let output = self.run_raw(&["uninstall", package], "uninstall")?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if output.status.success() && parse_pm_uninstall_succeeded(&stdout) {
            return Ok(());
        }
        let primary_detail = adb_failure_reason(&stdout, &stderr, output.status.code());

        let user_out = self.run_raw(
            &["shell", "pm", "uninstall", "--user", "0", package],
            "shell pm uninstall",
        )?;
        let user_stdout = String::from_utf8_lossy(&user_out.stdout);
        let user_stderr = String::from_utf8_lossy(&user_out.stderr);
        if user_out.status.success() && parse_pm_uninstall_succeeded(&user_stdout) {
            return Ok(());
        }
        let fallback_detail =
            adb_failure_reason(&user_stdout, &user_stderr, user_out.status.code());
        Err(AdbError::CommandFailed {
            command: "uninstall".to_string(),
            code: user_out.status.code().or_else(|| output.status.code()),
            detail: format!("{primary_detail}; pm uninstall --user 0: {fallback_detail}"),
        })
    }

    /// Creates an `adb forward` port mapping and returns trimmed stdout.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::CommandFailed`] if `adb forward` exits non-zero.
    pub fn forward(&self, local: &str, remote: &str) -> Result<String, AdbError> {
        self.forward_with_args(&["forward", local, remote], "forward")
    }

    /// Creates an `adb forward --no-rebind` port mapping and returns trimmed stdout.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::CommandFailed`] if `local` is already forwarded or `adb` fails.
    pub fn forward_no_rebind(&self, local: &str, remote: &str) -> Result<String, AdbError> {
        self.forward_with_args(
            &["forward", "--no-rebind", local, remote],
            "forward --no-rebind",
        )
    }

    fn forward_with_args(&self, args: &[&str], label: &str) -> Result<String, AdbError> {
        let output = self.run_raw(args, label)?;
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(AdbError::CommandFailed {
                command: label.to_string(),
                code: output.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
            });
        }
        Ok(stdout)
    }

    /// Removes an existing `adb forward` local port mapping.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::CommandFailed`] if `adb forward --remove` fails for a reason
    /// other than the listener already being absent.
    pub fn forward_remove(&self, local: &str) -> Result<(), AdbError> {
        let output = self.run_raw(&["forward", "--remove", local], "forward --remove")?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            let combined = format!("{stdout}\n{stderr}").to_ascii_lowercase();
            if !combined.contains("not found") {
                return Err(AdbError::CommandFailed {
                    command: "forward --remove".to_string(),
                    code: output.status.code(),
                    detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
                });
            }
        }
        Ok(())
    }

    /// Forwards Chrome's Android `DevTools` socket (`localabstract:chrome_devtools_remote`).
    ///
    /// When `requested_port` is `Some(port)`, uses `adb forward --no-rebind` so an existing
    /// forward on that port is never overwritten. When `None`, passes `tcp:0` for an ephemeral port.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb forward` fails or returns an invalid port.
    pub fn forward_chrome_cdp(&self, requested_port: Option<u16>) -> Result<u16, AdbError> {
        match requested_port {
            Some(0) => Err(AdbError::InvalidInput(
                "port must be between 1 and 65535".to_string(),
            )),
            Some(port) => {
                let local = format!("tcp:{port}");
                let _ = self.forward_no_rebind(&local, "localabstract:chrome_devtools_remote")?;
                Ok(port)
            }
            None => {
                let printed = self.forward("tcp:0", "localabstract:chrome_devtools_remote")?;
                let parsed = printed
                    .parse::<u16>()
                    .ok()
                    .filter(|&p| p > 0)
                    .ok_or_else(|| {
                        AdbError::Parse(format!(
                            "adb forward tcp:0 returned invalid port: '{printed}'"
                        ))
                    })?;
                Ok(parsed)
            }
        }
    }

    /// Captures a PNG screenshot from the Android device.
    ///
    /// Runs `adb exec-out screencap -p` first and verifies the 8-byte PNG signature.
    /// If direct streaming fails or returns invalid or empty PNG data, falls back to
    /// writing `/data/local/tmp/lusor-screen-<pid>.png`, streaming it with
    /// `adb exec-out cat`, and removing the temporary file with `adb shell rm -f`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::NotFound`], [`AdbError::Io`], [`AdbError::TimedOut`], or
    /// [`AdbError::CommandFailed`] if `adb` fails, or [`AdbError::Parse`] if the fallback
    /// still does not produce valid PNG bytes.
    pub fn screenshot(&self) -> Result<Vec<u8>, AdbError> {
        match self.run_raw(&["exec-out", "screencap", "-p"], "exec-out screencap") {
            Ok(direct) if direct.status.success() && direct.stdout.starts_with(&PNG_SIGNATURE) => {
                return Ok(direct.stdout);
            }
            Err(err @ (AdbError::NotFound | AdbError::Io(_))) => return Err(err),
            Ok(_) | Err(_) => {}
        }

        let tmp_path = format!("/data/local/tmp/lusor-screen-{}.png", std::process::id());
        let cap_result = self.run_shell_checked(&["screencap", "-p", &tmp_path], "shell screencap");
        let read_result = match cap_result {
            Ok(_) => self.run_raw(&["exec-out", "cat", &tmp_path], "exec-out cat"),
            Err(err) => {
                let _ = self.run_raw(&["shell", "rm", "-f", &tmp_path], "shell rm");
                return Err(err);
            }
        };
        let _ = self.run_raw(&["shell", "rm", "-f", &tmp_path], "shell rm");

        let cat_out = read_result?;
        if !cat_out.status.success() {
            let stdout = String::from_utf8_lossy(&cat_out.stdout);
            let stderr = String::from_utf8_lossy(&cat_out.stderr);
            return Err(AdbError::CommandFailed {
                command: "exec-out cat".to_string(),
                code: cat_out.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, cat_out.status.code()),
            });
        }
        if !cat_out.stdout.starts_with(&PNG_SIGNATURE) {
            return Err(AdbError::Parse(format!(
                "screencap returned invalid PNG data ({} bytes)",
                cat_out.stdout.len()
            )));
        }
        Ok(cat_out.stdout)
    }

    /// Opens a URL or deep link via `am start -W -a android.intent.action.VIEW`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `url` fails [`validate_open_url`], or an
    /// [`AdbError`] if `adb shell am start` fails.
    pub fn open_url(&self, url: &str) -> Result<(), AdbError> {
        validate_open_url(url)?;
        let quoted = single_quote_sh(url);
        self.run_shell_checked(
            &[
                "am",
                "start",
                "-W",
                "-a",
                "android.intent.action.VIEW",
                "-d",
                &quoted,
            ],
            "shell am start",
        )?;
        Ok(())
    }

    /// Opens a URL, deep link, reverse-DNS package identifier, or common Android app alias.
    ///
    /// Trims `target` and routes targets containing `://` or starting with `mailto:`, `tel:`,
    /// or `geo:` (case-insensitive) to [`Self::open_url`], valid package names to
    /// [`Self::am_start`], names in [`ANDROID_SYSTEM_APP_INTENTS`] to the app that handles their
    /// intent (or their fallback package), and aliases from [`resolve_android_app_alias`] to
    /// [`Self::am_start`].
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `target` is empty or unrecognized, or an
    /// [`AdbError`] if launching the target fails.
    pub fn open(&self, target: &str) -> Result<(), AdbError> {
        let trimmed = target.trim();
        if trimmed.is_empty() {
            return Err(AdbError::InvalidInput(
                "open target must not be empty".to_string(),
            ));
        }
        let lower = trimmed.to_ascii_lowercase();
        if trimmed.contains("://")
            || lower.starts_with("mailto:")
            || lower.starts_with("tel:")
            || lower.starts_with("geo:")
        {
            return self.open_url(trimmed);
        }
        if validate_package_name(trimmed).is_ok() {
            return self.am_start(trimmed, None);
        }
        if let Some((intent, fallback)) = android_system_app(trimmed) {
            return match (self.start_intent_handler(intent), fallback) {
                (Ok(true), _) => Ok(()),
                (_, Some(pkg)) => self.am_start(pkg, None),
                (Ok(false), None) => Err(AdbError::CommandFailed {
                    command: "shell cmd package resolve-activity".to_string(),
                    code: None,
                    detail: no_system_app_message(trimmed, intent),
                }),
                (Err(err), None) => Err(err),
            };
        }
        if let Some(pkg) = resolve_android_app_alias(trimmed) {
            return self.am_start(pkg, None);
        }
        Err(AdbError::InvalidInput(format!(
            "unsupported Android open target '{trimmed}': expected a URL, package name, or common app alias"
        )))
    }

    /// Performs a centered directional swipe within the display or active split-screen pane.
    ///
    /// When display 0 positively reports a visible `multi-window` or `split-screen-*` task,
    /// checks a window dump for a divider on display 0. If `uiautomator` fails or truncates
    /// (for example on an animating pane), falls back to the full display bounds. Complete
    /// dumps with a divider but ambiguous or invalid active-pane bounds still stop the gesture.
    ///
    /// Reads rotated display dimensions from [`Self::current_display_size`] (falling back to
    /// [`Self::wm_size`]), clamps `amount` to `0.1..=0.9`
    /// (default `0.55`), and computes centered start and end points clamped to `[0.15, 0.85]`
    /// along the swipe axis so gestures stay clear of status-bar, navigation-bar, and edge insets:
    /// - [`SwipeDirection::Up`] drags from a lower `y` to an upper `y` (scrolls content down).
    /// - [`SwipeDirection::Down`] drags from an upper `y` to a lower `y` (scrolls content up).
    /// - [`SwipeDirection::Left`] drags from a right `x` to a left `x`.
    /// - [`SwipeDirection::Right`] drags from a left `x` to a right `x`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `amount` is not finite, or an [`AdbError`] if
    /// reading display size, validating complete split-screen bounds, or dispatching the swipe fails.
    pub fn swipe_direction(
        &self,
        direction: SwipeDirection,
        amount: Option<f32>,
        duration_ms: Option<u32>,
    ) -> Result<(), AdbError> {
        let (screen, possible_split) = self.display_state()?;
        let pane = if possible_split {
            match self.run_raw(
                &["exec-out", "uiautomator", "dump", "--windows", "/dev/tty"],
                "exec-out uiautomator dump --windows",
            ) {
                Ok(windows) => {
                    let xml = String::from_utf8_lossy(&windows.stdout);
                    // Fall back to full display bounds if uiautomator cannot settle or truncates.
                    match complete_ui_xml(&xml) {
                        Some(xml) => {
                            active_split_pane(xml).map_err(|msg| AdbError::Parse(msg.into()))?
                        }
                        None => None,
                    }
                }
                Err(_) => None,
            }
        } else {
            None
        };
        let (size, left, top) = if let Some(b) = pane {
            // Below four pixels, rounding the 85% endpoint can reach the exclusive edge.
            if b.left < 0
                || b.top < 0
                || i64::from(b.right) > i64::from(screen.width)
                || i64::from(b.bottom) > i64::from(screen.height)
                || b.right.saturating_sub(b.left) < 4
                || b.bottom.saturating_sub(b.top) < 4
            {
                return Err(AdbError::Parse("invalid active split-screen bounds".into()));
            }
            (
                ScreenSize::new(b.right.abs_diff(b.left), b.bottom.abs_diff(b.top)),
                b.left,
                b.top,
            )
        } else {
            (screen, 0, 0)
        };
        let (x1, y1, x2, y2) = swipe_direction_points(size, direction, amount)?;
        self.swipe(
            left + x1,
            top + y1,
            left + x2,
            top + y2,
            duration_ms.unwrap_or(DEFAULT_SWIPE_DURATION_MS),
        )
    }

    /// Returns the first non-empty trimmed line printed by `adb version`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::NotFound`] if `adb` is missing, [`AdbError::TimedOut`] if the
    /// command exceeds its timeout, [`AdbError::CommandFailed`] if `adb version` exits
    /// non-zero, or [`AdbError::Parse`] if output is empty.
    pub fn adb_version(&self) -> Result<String, AdbError> {
        let adb_path = self.effective_adb_path();
        let mut cmd = Command::new(&adb_path);
        cmd.arg("version");
        let output = run_command_with_timeout(&mut cmd, "version", self.timeout)?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        if !output.status.success() {
            return Err(AdbError::CommandFailed {
                command: "version".to_string(),
                code: output.status.code(),
                detail: first_diagnostic_line(&stdout, &stderr, output.status.code()),
            });
        }
        stdout
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .map(ToString::to_string)
            .ok_or_else(|| AdbError::Parse("adb version returned empty output".to_string()))
    }

    /// Runs a read-only diagnostic probe against one authorized Android device.
    ///
    /// Reads Android release and SDK properties, display size, read-only clipboard shell
    /// support (`cmd clipboard help`, without modifying clipboard contents), Ctrl+V
    /// `keycombination` support, and a timed UI hierarchy capture.
    #[must_use]
    pub fn probe_device(&self, dev: &AdbDevice) -> AndroidDeviceProbe {
        let device_client = Self::new(dev.serial.clone())
            .with_adb_path(self.effective_adb_path())
            .with_timeout(self.timeout);

        let (form_factor, device_os) = match (dev.form_factor, dev.device_os) {
            (Some(ff), Some(os)) => (Some(ff), Some(os)),
            _ => match device_client.probe_form_factor() {
                Some((ff, os)) => (Some(ff), Some(os)),
                None => (dev.form_factor, dev.device_os),
            },
        };

        let android_release = device_client
            .run_raw(
                &["shell", "getprop", "ro.build.version.release"],
                "shell getprop ro.build.version.release",
            )
            .ok()
            .filter(|out| out.status.success())
            .and_then(|out| {
                let value = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if value.is_empty() {
                    None
                } else {
                    Some(value)
                }
            });

        let sdk_level = device_client.android_sdk_level().ok().flatten();
        let mut screen = device_client.wm_size().ok();

        let clipboard_supported = match device_client.run_raw(
            &["shell", "cmd", "clipboard", "help"],
            "shell cmd clipboard help",
        ) {
            Ok(out) => {
                let stdout = String::from_utf8_lossy(&out.stdout);
                let stderr = String::from_utf8_lossy(&out.stderr);
                let combined = format!("{stdout}\n{stderr}");
                out.status.success()
                    && clipboard_unsupported_reason(&stdout, &stderr).is_none()
                    && !has_android_shell_error(&combined)
            }
            Err(_) => false,
        };

        let ctrl_v_supported = sdk_level.is_some_and(|s| s >= ANDROID_KEYCOMBINATION_MIN_SDK);

        let started = Instant::now();
        let (ui_tree_ok, ui_tree_elements, ui_tree_error) = match device_client.capture_ui() {
            Ok(capture) => {
                if screen.is_none() {
                    screen = capture.screen;
                }
                (true, capture.formatted.element_count, None)
            }
            Err(err) => (false, 0, Some(err.to_string())),
        };
        let ui_tree_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

        AndroidDeviceProbe {
            serial: dev.serial.clone(),
            connection: dev.connection,
            model: dev.model.clone(),
            form_factor,
            device_os,
            android_release,
            sdk_level,
            screen,
            clipboard_supported,
            ctrl_v_supported,
            ui_tree_ok,
            ui_tree_ms,
            ui_tree_elements,
            ui_tree_error,
        }
    }

    /// Runs zero-LLM-key, zero-account Android diagnostics across Wi-Fi, USB, and emulators.
    ///
    /// Probes `target_serial` when provided (or this client's bound serial, otherwise the first
    /// authorized device) and sets `ok: true` when `adb` is available, the selected device is
    /// authorized, and `capture_ui` succeeds.
    #[must_use]
    pub fn doctor_android(&self, target_serial: Option<&str>) -> AndroidDoctorReport {
        let client = self.clone().with_adb_path(self.effective_adb_path());
        let adb_version = match client.adb_version() {
            Ok(version) => Some(version),
            Err(AdbError::NotFound) => return missing_adb_doctor_report(),
            Err(_) => None,
        };

        let devices = match client.list_devices() {
            Ok(devices) => devices,
            Err(AdbError::NotFound) => return missing_adb_doctor_report(),
            Err(err) => {
                return AndroidDoctorReport {
                    ok: false,
                    adb_available: true,
                    adb_version,
                    adb_install_hint: None,
                    authorized_count: 0,
                    total_count: 0,
                    devices: Vec::new(),
                    recovery_steps: Vec::new(),
                    device_probe: None,
                    summary: err.to_string(),
                    fix: Some(err.recovery_hint().unwrap_or(START_ADB_HINT).to_string()),
                };
            }
        };

        let total_count = devices.len();
        let authorized_count = devices.iter().filter(|d| d.state.is_authorized()).count();
        let recovery_steps: Vec<String> = adb_recovery_steps(&devices)
            .into_iter()
            .map(ToString::to_string)
            .collect();

        let effective_serial = target_serial.or(self.serial.as_deref());
        let selected = match effective_serial {
            Some(wanted) => match devices.iter().find(|d| d.serial == wanted) {
                Some(dev) if dev.state.is_authorized() => Ok(dev),
                Some(dev) => Err((
                    format!(
                        "Android device '{}' is {} (not authorized)",
                        dev.serial,
                        dev.state.as_str()
                    ),
                    Some(adb_recovery_hint(&dev.state).to_string()),
                )),
                None => Err((
                    format!(
                        "Android device '{wanted}' not found ({authorized_count} authorized of {total_count} attached)"
                    ),
                    Some(
                        "Connect your Android phone over Wi-Fi (adb connect <host:port> or Wireless Debugging), USB, or start an Android Emulator, then check `adb devices -l`."
                            .to_string(),
                    ),
                )),
            },
            None => match devices.iter().find(|d| d.state.is_authorized()) {
                Some(dev) => Ok(dev),
                None if devices.is_empty() => Err((
                    "No Android devices attached".to_string(),
                    Some(
                        "Connect an Android phone over Wi-Fi (adb connect <host:port> or Wireless Debugging), USB, or start an Android Emulator, then check `adb devices -l`."
                            .to_string(),
                    ),
                )),
                None => {
                    let plural = if total_count == 1 { "" } else { "s" };
                    let fix = recovery_steps.first().cloned().or_else(|| {
                        Some(
                            "Authorize or reconnect your Android phone over Wi-Fi, USB, or an Android Emulator."
                                .to_string(),
                        )
                    });
                    Err((
                        format!("{total_count} Android device{plural} attached, none authorized"),
                        fix,
                    ))
                }
            },
        };

        let (ok, device_probe, summary, fix) = match selected {
            Ok(dev) => {
                let probe = client.probe_device(dev);
                let (ok, summary, fix) = format_probe_outcome(&probe);
                (ok, Some(probe), summary, fix)
            }
            Err((summary, fix)) => (false, None, summary, fix),
        };

        AndroidDoctorReport {
            ok,
            adb_available: true,
            adb_version,
            adb_install_hint: None,
            authorized_count,
            total_count,
            devices,
            recovery_steps,
            device_probe,
            summary,
            fix,
        }
    }
}

fn missing_adb_doctor_report() -> AndroidDoctorReport {
    let hint = adb_install_hint().to_string();
    AndroidDoctorReport {
        ok: false,
        adb_available: false,
        adb_version: None,
        adb_install_hint: Some(hint.clone()),
        authorized_count: 0,
        total_count: 0,
        devices: Vec::new(),
        recovery_steps: Vec::new(),
        device_probe: None,
        summary: "adb not found on PATH".to_string(),
        fix: Some(hint),
    }
}

fn format_probe_outcome(probe: &AndroidDeviceProbe) -> (bool, String, Option<String>) {
    if probe.ui_tree_ok {
        let conn = match probe.connection {
            AdbConnection::Emulator => "emulator",
            AdbConnection::Wifi => "wifi",
            AdbConnection::Usb => "usb",
        };
        let os_tag = match (probe.form_factor, probe.device_os) {
            (Some(ff), Some(os)) if os != DeviceOs::Android || ff != FormFactor::Phone => {
                format!(", {} [{}]", os.display_label(), ff.as_str())
            }
            _ => String::new(),
        };
        let release = probe
            .android_release
            .as_deref()
            .map_or(String::new(), |r| format!(", Android {r}"));
        let sdk = probe
            .sdk_level
            .map_or(String::new(), |s| format!(" (API {s})"));
        let summary = format!(
            "Android ready: {} ({conn}{os_tag}{release}{sdk}), UI tree OK ({} elements in {} ms)",
            probe.serial, probe.ui_tree_elements, probe.ui_tree_ms
        );
        return (true, summary, None);
    }

    let detail = probe
        .ui_tree_error
        .as_deref()
        .unwrap_or("uiautomator dump failed");
    (
        false,
        format!(
            "Android device {} connected, but UI tree capture failed: {detail}",
            probe.serial
        ),
        Some(
            "Wake and unlock the Android device screen, ensure no other uiautomator process holds the dump lock, and retry."
                .to_string(),
        ),
    )
}

fn round_coord(value: f64, max: u32) -> i32 {
    let clamped = value.round().clamp(0.0, f64::from(max));
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let px = clamped as u32;
    i32::try_from(px).unwrap_or(i32::MAX)
}

fn swipe_direction_points(
    screen: ScreenSize,
    direction: SwipeDirection,
    amount: Option<f32>,
) -> Result<(i32, i32, i32, i32), AdbError> {
    let raw_amount = amount.unwrap_or(DEFAULT_SWIPE_AMOUNT);
    if !raw_amount.is_finite() {
        return Err(AdbError::InvalidInput(
            "swipe amount must be a finite number".to_string(),
        ));
    }
    let frac = f64::from(raw_amount.clamp(0.1, 0.9));
    let w = f64::from(screen.width);
    let h = f64::from(screen.height);
    let cx = round_coord(w / 2.0, screen.width);
    let cy = round_coord(h / 2.0, screen.height);
    let start_y_offset =
        (0.5 - frac / 2.0).clamp(SWIPE_SAFE_VERTICAL_INSET, 1.0 - SWIPE_SAFE_VERTICAL_INSET);
    let end_y_offset =
        (0.5 + frac / 2.0).clamp(SWIPE_SAFE_VERTICAL_INSET, 1.0 - SWIPE_SAFE_VERTICAL_INSET);
    let start_x_offset = (0.5 - frac / 2.0).clamp(
        SWIPE_SAFE_HORIZONTAL_INSET,
        1.0 - SWIPE_SAFE_HORIZONTAL_INSET,
    );
    let end_x_offset = (0.5 + frac / 2.0).clamp(
        SWIPE_SAFE_HORIZONTAL_INSET,
        1.0 - SWIPE_SAFE_HORIZONTAL_INSET,
    );
    let high_y = round_coord(h * start_y_offset, screen.height);
    let low_y = round_coord(h * end_y_offset, screen.height);
    let left_x = round_coord(w * start_x_offset, screen.width);
    let right_x = round_coord(w * end_x_offset, screen.width);

    Ok(match direction {
        SwipeDirection::Up => (cx, low_y, cx, high_y),
        SwipeDirection::Down => (cx, high_y, cx, low_y),
        SwipeDirection::Left => (right_x, cy, left_x, cy),
        SwipeDirection::Right => (left_x, cy, right_x, cy),
    })
}

fn single_quote_sh(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('\'');
    for ch in value.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_whether_a_text_field_is_connected_to_the_keyboard() {
        let connected = "      mInputShown=false\n  mServedInputConnection=RemoteInputConnectionImpl{connection=gko@191c37c mDeactivateRequested=false}\n";
        assert_eq!(parse_text_input_connected(connected), Some(true));
        assert_eq!(
            parse_text_input_connected("  mInputShown=true\n"),
            Some(true)
        );
        for closed in [
            "  mInputShown=false\n",
            "  mInputShown=false\n  mServedInputConnection=null\n",
            "  mInputShown=false\n  mServedInputConnectionWrapper=null\n",
        ] {
            assert_eq!(parse_text_input_connected(closed), Some(false), "{closed}");
        }
        assert_eq!(parse_text_input_connected(""), None);
    }

    #[test]
    fn parses_adb_devices_all_states_and_transports() {
        let output = "\
* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached
R3CT100ABCD            device usb:1-2 product:dm1q model:SM_S911U device:dm1q transport_id:1
192.168.1.42:5555      unauthorized transport_id:2
emulator-5554          offline product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:3
ABC123456789           no permissions (user in plugdev group; are your udev rules wrong?); see [http://developer.android.com/tools/device.html] usb:1-4 transport_id:4
adb-R5CX123._adb-tls-connect._tcp device product:b0q model:Pixel_9 transport_id:5
";

        let devices = parse_adb_devices(output);
        assert_eq!(devices.len(), 5);

        assert_eq!(devices[0].serial, "R3CT100ABCD");
        assert_eq!(devices[0].state, AdbDeviceState::Device);
        assert_eq!(devices[0].connection, AdbConnection::Usb);
        assert_eq!(devices[0].model.as_deref(), Some("SM_S911U"));
        assert!(devices[0].state.recovery_hint().is_none());

        assert_eq!(devices[1].serial, "192.168.1.42:5555");
        assert_eq!(devices[1].state, AdbDeviceState::Unauthorized);
        assert_eq!(devices[1].connection, AdbConnection::Wifi);
        assert!(devices[1]
            .state
            .recovery_hint()
            .unwrap_or("")
            .contains("authorization prompt"));

        assert_eq!(devices[2].serial, "emulator-5554");
        assert_eq!(devices[2].state, AdbDeviceState::Offline);
        assert_eq!(devices[2].connection, AdbConnection::Emulator);
        assert!(devices[2]
            .state
            .recovery_hint()
            .unwrap_or("")
            .contains("Reconnect the offline"));

        assert_eq!(devices[3].serial, "ABC123456789");
        assert_eq!(devices[3].state, AdbDeviceState::NoPermissions);
        assert_eq!(devices[3].connection, AdbConnection::Usb);
        assert_eq!(devices[3].transport_id.as_deref(), Some("4"));
        assert!(devices[3]
            .state
            .recovery_hint()
            .unwrap_or("")
            .contains("udev rules"));

        assert_eq!(devices[4].state, AdbDeviceState::Device);
        assert_eq!(devices[4].connection, AdbConnection::Wifi);

        let steps = adb_recovery_steps(&devices);
        assert_eq!(steps.len(), 3);
    }

    #[test]
    fn diagnostic_keeps_the_reason_below_an_android_exception_header() {
        let security = "java.lang.SecurityException: Injecting input events requires the caller (or the source of the instrumentation, if any) to have the INJECT_EVENTS permission.";
        let stderr = format!(
            "\nException occurred while executing 'text':\n{security}\n\tat com.android.server.input.InputManagerService.injectInputEventToTarget(InputManagerService.java:922)\n"
        );
        assert_eq!(
            first_diagnostic_line("", &stderr, Some(255)),
            format!("Exception occurred while executing 'text': {security} The phone is blocking simulated input from adb. On Xiaomi phones, check that \"USB debugging (Security settings)\" is on in Developer options.")
        );

        let null_array = "java.lang.NullPointerException: Attempt to get length of null array";
        assert_eq!(
            first_diagnostic_line(
                "",
                &format!("Exception occurred while executing 'text':\n{null_array}\n\tat x\n"),
                Some(255)
            ),
            format!("Exception occurred while executing 'text': {null_array}")
        );
    }

    #[test]
    fn diagnostic_keeps_one_line_for_other_failures() {
        let header = "Exception occurred while executing 'text':";
        assert_eq!(first_diagnostic_line("", header, Some(255)), header);
        let idle = "ERROR: could not get idle state.";
        assert!(has_android_shell_error(idle));
        assert!(first_diagnostic_line(idle, "", Some(0)).starts_with(&format!("{idle} The screen")));
        assert_eq!(
            first_diagnostic_line("", "adb: device offline\nsecond line\n", Some(1)),
            "adb: device offline"
        );
        assert_eq!(first_diagnostic_line("\n", "", Some(1)), "exit 1");
        assert_eq!(first_diagnostic_line("", "", None), "terminated by signal");
    }

    #[test]
    fn parses_wm_size_physical_and_override() {
        assert_eq!(
            parse_wm_size("Physical size: 1080x2400\n"),
            Some(ScreenSize::new(1080, 2400))
        );
        assert_eq!(
            parse_wm_size("Physical size: 1080x2400\nOverride size: 720x1600\n"),
            Some(ScreenSize::new(720, 1600))
        );
        assert_eq!(parse_wm_size("Physical size: 0x2400\n"), None);
        assert_eq!(parse_wm_size(""), None);
    }

    #[test]
    fn parses_current_display_size_of_the_default_display() {
        let landscape = "  Display: mDisplayId=0 (organized)\n    init=1080x2400 420dpi mMinSizeOfResizeableTaskDp=220 cur=2400x1080 app=2298x1080 rng=1080x978-2400x2298\n";
        assert_eq!(
            parse_current_display_size(landscape),
            Some(ScreenSize::new(2400, 1080))
        );
        let second_display_first = "  Display: mDisplayId=2\n    init=800x600 160dpi cur=800x600 app=800x600\n  Display: mDisplayId=0\n    init=1080x2400 420dpi base=720x1600 280dpi cur=720x1600 app=720x1520\n";
        assert_eq!(
            parse_current_display_size(second_display_first),
            Some(ScreenSize::new(720, 1600))
        );
        assert_eq!(
            parse_current_display_size("  Display: mDisplayId=0\n    cur=0x0 app=0x0\n"),
            None
        );
        assert_eq!(parse_current_display_size(""), None);
    }

    #[cfg(unix)]
    #[test]
    fn current_display_size_falls_back_to_wm_size() {
        let dir = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            dir.path(),
            r#"case "$*" in
*"wm size"*) echo "Physical size: 720x1600" ;;
esac"#,
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.to_str().expect("utf8"));
        assert_eq!(
            client.current_display_size().expect("size"),
            ScreenSize::new(720, 1600)
        );
    }

    #[test]
    fn swipe_skips_window_dump_unless_split_mode_is_visible() {
        assert!(!may_have_split_panes(""));
        assert!(!may_have_split_panes("mDisplayId=0\ncur=1080x2400"));
        assert!(!may_have_split_panes(
            "visible=true visibleRequested=true mode=fullscreen"
        ));
        assert!(!may_have_split_panes("visible=true mode=pinned"));
        assert!(!may_have_split_panes("visible=true mode=freeform"));
        assert!(!may_have_split_panes("visible=false mode=multi-window"));
        assert!(!may_have_split_panes(
            "visible=false mode=split-screen-primary"
        ));
        assert!(!may_have_split_panes(
            "Display: mDisplayId=1\n Task{ visible=true mode=multi-window}"
        ));
        assert!(may_have_split_panes(
            "Display: mDisplayId=0\n Task{ visible=true mode=multi-window}"
        ));
        assert!(may_have_split_panes(
            "visible=true mode=split-screen-primary"
        ));
        assert!(may_have_split_panes("mode=multi-window visible=true"));
        assert!(may_have_split_panes(
            "visible=true mode=fullscreen\nvisible=true mode=split-screen-secondary"
        ));
    }

    #[cfg(unix)]
    #[test]
    fn display_size_command_uses_grep_e_for_split_modes() {
        assert!(!ANDROID_DISPLAY_SIZE_COMMAND.contains("grep -oE"));
        let command =
            format!("dumpsys() {{ printf '%s\\n' \"$FIXTURE\"; }}\n{ANDROID_DISPLAY_SIZE_COMMAND}");
        for (task, needs_dump) in [
            ("visible=true visibleRequested=true mode=fullscreen", false),
            ("visible=true mode=pinned", false),
            ("visible=true mode=freeform", false),
            ("visible=false mode=split-screen-primary", false),
            ("visible=true mode=multi-window", true),
            ("mode=multi-window visible=true", true),
            ("visible=true mode=split-screen-secondary", true),
        ] {
            let fixture = format!(
                "  Display: mDisplayId=0 rootTasks=2\n    init=1080x2400 cur=1080x2400\n    * Task{{ {task}}}"
            );
            let output = Command::new("sh")
                .args(["-c", &command])
                .env("FIXTURE", fixture)
                .output()
                .expect("run display filter");
            assert!(output.status.success());
            let text = String::from_utf8(output.stdout).unwrap();
            assert_eq!(
                parse_current_display_size(&text),
                Some(ScreenSize::new(1080, 2400))
            );
            assert_eq!(may_have_split_panes(&text), needs_dump, "{task}: {text}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn swipe_direction_scopes_gestures_to_the_active_split_pane() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("calls");
        let xml = dir.path().join("windows");
        let stub = write_stub_adb(
            dir.path(),
            &format!(
                r#"
case "$*" in
  *"dumpsys window displays"*) printf 'Display: mDisplayId=0\n cur=2400x2400\n Task{{ visible=true mode=fullscreen}}\n Task{{ visible=true mode=multi-window}}\n' ;;
  *"uiautomator dump --windows"*)
    if [ -f "{0}.fail" ]; then
      echo "ERROR: could not get idle state"
      exit 1
    fi
    cat "{0}" ;;
  *"input swipe"*) echo "$*" >> "{1}" ;;
esac"#,
                xml.display(),
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let divider = r#"<window type="TYPE_SPLIT_SCREEN_DIVIDER"/>"#;
        let bottom =
            r#"<window active="true" type="TYPE_APPLICATION" bounds="[0,1183][1080,2400]"/>"#;
        let right =
            r#"<window type="TYPE_APPLICATION" bounds="[1183,0][2400,1080]" active="true"/>"#;
        let send = |windows: &str, other: &str, direction| {
            std::fs::write(&xml, format!(r#"<displays><display id="1">{other}</display><display id="0">{windows}</display></displays>"#)).unwrap();
            client.swipe_direction(direction, None, None)
        };
        send(&format!("{bottom}{divider}"), right, SwipeDirection::Up).unwrap();
        send(&format!("{divider}{right}"), bottom, SwipeDirection::Left).unwrap();
        send(bottom, divider, SwipeDirection::Down).unwrap();
        for invalid in [
            String::new(),
            format!("{bottom}{right}"),
            bottom.replace("1183", "2500"),
            bottom.replace("1080", "3000"),
        ] {
            assert!(send(&format!("{divider}{invalid}"), right, SwipeDirection::Right).is_err());
        }
        // Truncated or failing uiautomator dumps fall back to full display bounds.
        std::fs::write(&xml, "<displays><display id='0'>").unwrap();
        client
            .swipe_direction(SwipeDirection::Up, None, None)
            .expect("truncated dump falls back");
        std::fs::write(format!("{}.fail", xml.display()), "1").unwrap();
        client
            .swipe_direction(SwipeDirection::Up, None, None)
            .expect("failed dump falls back");
        let calls = std::fs::read_to_string(log).unwrap();
        let swipes: Vec<_> = calls.lines().collect();
        assert_eq!(swipes.len(), 5);
        assert!(swipes[0].ends_with("input swipe 540 2126 540 1457 300"));
        assert!(swipes[1].ends_with("input swipe 2126 540 1457 540 300"));
        assert!(swipes[2].ends_with("input swipe 1200 540 1200 1860 300"));
        assert!(swipes[3].ends_with("input swipe 1200 1860 1200 540 300"));
        assert!(swipes[4].ends_with("input swipe 1200 1860 1200 540 300"));
    }

    #[cfg(unix)]
    #[test]
    fn swipe_direction_uses_rotated_current_display_size_in_landscape() {
        let dir = tempfile::tempdir().expect("tempdir");
        let log = dir.path().join("calls.log");
        let stub = write_stub_adb(
            dir.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
case "$*" in *"uiautomator dump --windows"*) echo "ERROR: could not get idle state"; exit 1 ;; esac
case "$*" in
*"dumpsys window displays"*) printf '  Display: mDisplayId=0 rootTasks=1\n    init=1080x2400 450dpi cur=2400x1080 app=2187x1080\n Task{{ visible=true mode=fullscreen}}\n Task{{ visible=false mode=multi-window}}\n Display: mDisplayId=1\n Task{{ visible=true mode=multi-window}}\n' ;;
*"wm size"*) echo "Physical size: 1080x2400" ;;
esac
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.to_str().expect("utf8"));
        client
            .swipe_direction(SwipeDirection::Up, None, Some(300))
            .expect("landscape swipe up");
        client
            .swipe_direction(SwipeDirection::Left, None, Some(300))
            .expect("landscape swipe left");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(
            !calls.contains("uiautomator"),
            "unexpected window dump: {calls}"
        );
        let swipes: Vec<&str> = calls
            .lines()
            .filter(|l| l.contains("input swipe"))
            .collect();
        assert_eq!(swipes.len(), 2, "calls: {calls}");
        assert!(
            swipes[0].contains("input swipe 1200 837 1200 243 300"),
            "expected centered landscape Up swipe within 2400x1080, got: {}",
            swipes[0]
        );
        assert!(
            swipes[1].contains("input swipe 1860 540 540 540 300"),
            "expected centered landscape Left swipe within 2400x1080, got: {}",
            swipes[1]
        );
    }

    #[test]
    fn parses_the_visible_keyboard_on_the_default_display() {
        let open = "  Display: mDisplayId=0 (organized)
        InsetsSource id=3 type=ime frame=[0,1392][1080,2400] visibleFrame=[0,1392][1080,2400] visible=true flags= sideHint=BOTTOM boundingRects=null
        mSource=InsetsSource id=3 type=ime frame=[0,1392][1080,2400] visibleFrame=[0,1392][1080,2400] visible=true flags= sideHint=BOTTOM boundingRects=null
";
        let closed = "  Display: mDisplayId=0 (organized)
        InsetsSource id=3 type=ime frame=[0,0][0,0] visibleFrame=[0,1392][1080,2400] visible=false flags= sideHint=NONE boundingRects=null
";
        assert_eq!(parse_soft_keyboard_frame(open), Some([0, 1392, 1080, 1008]));
        assert_eq!(parse_soft_keyboard_frame(closed), None);
        assert_eq!(parse_soft_keyboard_frame(""), None);

        let older_name = "InsetsSource type=ITYPE_IME frame=[0,900][720,1600] visible=true";
        assert_eq!(
            parse_soft_keyboard_frame(older_name),
            Some([0, 900, 720, 700])
        );
        for ignored in [
            "InsetsSource id=3 type=ime frame=[0,1392][1080,2400] visible=false",
            "InsetsSource id=3 type=ime frame=[0,0][0,0] visible=true",
            "InsetsSource id=3 type=ime frame=[0,x][1080,2400] visible=true",
            "InsetsSource id=1 type=navigationBars frame=[0,2265][1080,2400] visible=true",
            "Display: mDisplayId=2\nInsetsSource id=3 type=ime frame=[0,400][800,600] visible=true",
        ] {
            assert_eq!(parse_soft_keyboard_frame(ignored), None, "{ignored}");
        }
    }

    #[test]
    fn encodes_adb_text_with_spaces_punctuation_and_percent_s() {
        assert_eq!(encode_adb_text_args("hello world"), vec!["hello%sworld"]);
        assert_eq!(encode_adb_text_args("a+b=c"), vec!["a\\+b\\=c"]);
        assert_eq!(encode_adb_text_args("100%safe"), vec!["100\\%", "safe"]);
        assert_eq!(
            encode_adb_text_args("Lusor Eval C WithSkill"),
            vec!["Lusor%sEval%sC", "%sWithSkill"]
        );
    }

    #[test]
    fn encodes_long_adb_text_in_short_complete_pieces() {
        let text = format!("100%safe {}", "two words & 5% off, ".repeat(40));
        let pieces = encode_adb_text_args(&text);
        // What `input text` types for one piece: `%s` is a space, a backslash quotes the next char.
        let typed = |piece: &str| {
            let mut out = String::new();
            let mut chars = piece.chars();
            while let Some(ch) = chars.next() {
                match ch {
                    '%' if chars.as_str().starts_with('s') => {
                        chars.next();
                        out.push(' ');
                    }
                    '\\' => out.extend(chars.next()),
                    _ => out.push(ch),
                }
            }
            out
        };
        for piece in &pieces {
            let len = typed(piece).chars().count();
            assert!((1..=MAX_INPUT_TEXT_CHARS).contains(&len), "{len}: {piece}");
        }
        assert_eq!(pieces.iter().map(|p| typed(p)).collect::<String>(), text);
    }

    #[test]
    fn validates_package_activity_and_text_limits() {
        assert!(validate_package_name("com.android.settings").is_ok());
        assert!(validate_package_name("settings").is_err());
        assert!(validate_package_name("com.bad;rm -rf /").is_err());
        assert!(validate_activity_name(".MainActivity").is_ok());
        assert!(validate_activity_name("com.example.Main$Inner").is_ok());
        assert!(validate_activity_name(";id").is_err());
        assert_eq!(
            parse_resolved_launcher_activity(
                "priority=0 preferredOrder=0\ncom.android.settings/.Settings\n",
                "com.android.settings"
            )
            .as_deref(),
            Some(".Settings")
        );
        assert!(validate_text("").is_err());
        assert!(validate_text("hello\0world").is_err());
        assert!(validate_text("\t").is_ok());
        assert!(validate_text("hello\tworld").is_ok());
        assert!(validate_text(&"a".repeat(MAX_TEXT_CHARS + 1)).is_err());
        assert!(validate_text(&"a".repeat(MAX_TEXT_CHARS)).is_ok());
        assert!(validate_android_text("").is_err());
        assert!(validate_android_text("hello\0world").is_err());
        for tabbed in ["\t", "hello\tworld", "\tabc", "abc\t"] {
            let err = validate_android_text(tabbed).expect_err("tab must be rejected");
            assert!(matches!(err, AdbError::InvalidInput(_)));
            assert!(err.to_string().contains("phone press tab"), "{err}");
        }
        assert!(validate_android_text(&"a".repeat(MAX_TEXT_CHARS + 1)).is_err());
        assert!(validate_android_text(&"a".repeat(MAX_TEXT_CHARS)).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn adb_client_text_refuses_tab_without_invoking_adb() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(r#"printf '%s\n' "$*" >> "{}""#, log.display()),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let err = client
            .text("hello\tworld")
            .expect_err("tab must be rejected before invoking adb");
        assert!(matches!(err, AdbError::InvalidInput(_)));
        assert!(err.to_string().contains("phone press tab"), "{err}");
        assert!(
            !log.exists(),
            "adb must not be invoked when text contains tab"
        );
    }

    #[cfg(unix)]
    fn write_stub_adb(dir: &std::path::Path, script_body: &str) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("adb-stub");
        let full = format!("#!/bin/sh\n{script_body}\n");
        let _guard = STUB_ADB_EXEC_LOCK
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        std::fs::write(&path, full).expect("write stub");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        path
    }

    #[cfg(unix)]
    #[test]
    fn refuses_hangul_clipboard_when_cmd_reports_no_shell_command_implementation_without_pasting() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "cmd" ] && [ "$5" = "clipboard" ]; then
  printf 'No shell command implementation.\n'
  exit 0
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let err = client
            .text("강남 맛집")
            .expect_err("must refuse unsupported clipboard");
        assert!(matches!(err, AdbError::CommandFailed { .. }));
        assert!(err.to_string().contains("No shell command implementation."));

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains("cmd clipboard set-text"));
        assert!(
            !calls.contains("keycombination"),
            "must never paste stale clipboard via keycombination when set-text is unsupported: {calls}"
        );
        assert!(
            !calls.contains("keyevent 279"),
            "must never paste stale clipboard via keyevent 279 when set-text is unsupported: {calls}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn paste_uses_keycode_paste_directly_on_android_12_and_caches_sdk_level() {
        for api in ["31", "32"] {
            let tmp = tempfile::tempdir().expect("tempdir");
            let log = tmp.path().join("calls.log");
            let stub = write_stub_adb(
                tmp.path(),
                &format!(
                    r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf '{api}\n'
fi
exit 0"#,
                    log.display()
                ),
            );

            let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
            client.text("강남").expect("first paste on API 31/32");
            client.text("쿠팡").expect("second paste on API 31/32");

            let calls = std::fs::read_to_string(&log).expect("read log");
            let getprop_count = calls
                .lines()
                .filter(|line| line.contains("getprop ro.build.version.sdk"))
                .count();
            assert_eq!(
                getprop_count, 1,
                "must cache SDK level on API {api}: {calls}"
            );
            assert!(
                !calls.contains("keycombination"),
                "must not use keycombination on API {api}: {calls}"
            );
            let paste_count = calls
                .lines()
                .filter(|line| line.contains("input keyevent 279"))
                .count();
            assert_eq!(paste_count, 2, "must paste twice via keyevent 279: {calls}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn paste_uses_ctrl_v_on_android_13_plus_and_caches_sdk_level() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf '33\n'
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client.text("강남").expect("first paste on API 33");
        client.text("쿠팡").expect("second paste on API 33");

        let calls = std::fs::read_to_string(&log).expect("read log");
        let getprop_count = calls
            .lines()
            .filter(|line| line.contains("getprop ro.build.version.sdk"))
            .count();
        assert_eq!(getprop_count, 1, "must cache SDK level on API 33: {calls}");
        let combo_count = calls
            .lines()
            .filter(|line| line.contains("input keycombination 113 50"))
            .count();
        assert_eq!(combo_count, 2, "must paste twice via Ctrl+V: {calls}");
        assert!(
            !calls.contains("keyevent 279"),
            "must not fall back to keyevent 279 when Ctrl+V succeeds: {calls}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn pastes_non_ascii_text_with_ctrl_v() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!("printf '%s\\n' \"$*\" >> \"{}\"\nexit 0", log.display()),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client.text("شاورما").expect("type Arabic text");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains("cmd clipboard set-text"));
        assert!(
            calls.contains("input keycombination 113 50"),
            "must paste with Ctrl+V, which Flutter text fields handle: {calls}"
        );
        assert!(!calls.contains("keyevent 279"), "must paste once: {calls}");
    }

    #[cfg(unix)]
    #[test]
    fn paste_falls_back_to_keycode_paste_without_keycombination() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "input" ] && [ "$5" = "keycombination" ]; then
  printf "Error: Unknown command 'keycombination'\n" >&2
  exit 1
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client.text("쿠팡").expect("type Korean text");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains("input keycombination 113 50"), "{calls}");
        assert!(calls.contains("keyevent 279"), "{calls}");
    }

    #[cfg(unix)]
    #[test]
    fn long_ascii_text_prefers_clipboard_paste_and_skips_input_text() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf '35\n'
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client
            .text("Lusor Eval C WithSkill")
            .expect("long ASCII text should paste via clipboard");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(
            calls.contains("cmd clipboard set-text 'Lusor Eval C WithSkill'"),
            "{calls}"
        );
        assert!(calls.contains("input keycombination 113 50"), "{calls}");
        assert!(
            !calls.contains("input text"),
            "must not duplicate via input text when clipboard paste succeeds: {calls}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn long_ascii_text_falls_back_to_paced_chunks_when_clipboard_unsupported() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "cmd" ] && [ "$5" = "clipboard" ]; then
  printf 'No shell command implementation.\n'
  exit 0
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client
            .text("Lusor Eval C WithSkill")
            .expect("long ASCII text should fall back to chunked input text");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains("cmd clipboard set-text"), "{calls}");
        assert!(
            !calls.contains("keycombination") && !calls.contains("keyevent 279"),
            "must never paste stale clipboard when set-text is unsupported: {calls}"
        );
        let input_lines: Vec<&str> = calls
            .lines()
            .filter(|line| line.contains("input text "))
            .collect();
        assert_eq!(
            input_lines,
            vec![
                "-s emulator-5554 shell input text Lusor%sEval%sC",
                "-s emulator-5554 shell input text %sWithSkill",
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn long_ascii_text_falls_back_when_paste_fails_but_not_on_paste_timeout() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf '35\n'
  exit 0
fi
if [ "$4" = "input" ] && [ "$5" = "keycombination" ]; then
  printf "Error: Unknown command 'keycombination'\n" >&2
  exit 1
fi
if [ "$4" = "input" ] && [ "$5" = "keyevent" ] && [ "$6" = "279" ]; then
  printf "Error: paste failed\n" >&2
  exit 1
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client
            .text("Lusor Eval C WithSkill")
            .expect("must fall back to chunked input text when paste fails");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains("input text Lusor%sEval%sC"), "{calls}");
        assert!(calls.contains("input text %sWithSkill"), "{calls}");

        let timeout_log = tmp.path().join("timeout.log");
        let timeout_stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf '35\n'
  exit 0
fi
if [ "$4" = "input" ] && [ "$5" = "keycombination" ]; then
  sleep 2
fi
exit 0"#,
                timeout_log.display()
            ),
        );

        let timeout_client = AdbClient::new("emulator-5554")
            .with_adb_path(timeout_stub.display().to_string())
            .with_timeout(Duration::from_millis(150));
        let err = timeout_client
            .text("Lusor Eval C WithSkill")
            .expect_err("paste timeout must return error instead of duplicating text");
        assert!(matches!(err, AdbError::TimedOut { .. }), "{err:?}");
        let timeout_calls = std::fs::read_to_string(&timeout_log).expect("read timeout log");
        assert!(
            !timeout_calls.contains("input text"),
            "must not fall back to input text after paste timeout: {timeout_calls}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn short_ascii_text_uses_input_text_without_clipboard_and_splits_newlines() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!("printf '%s\\n' \"$*\" >> \"{}\"\nexit 0", log.display()),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client
            .text("hello world\n100%safe")
            .expect("short ASCII multi-line text should succeed");

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(
            !calls.contains("cmd clipboard"),
            "short ASCII lines must not touch clipboard: {calls}"
        );
        let lines: Vec<&str> = calls.lines().collect();
        assert_eq!(
            lines,
            vec![
                "-s emulator-5554 shell input text hello%sworld",
                "-s emulator-5554 shell input keyevent 66",
                "-s emulator-5554 shell input text 100\\%",
                "-s emulator-5554 shell input text safe",
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn clear_focused_fallback_sends_200_del_keyevents() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "input" ] && [ "$5" = "keycombination" ]; then
  printf "Error: Unknown command 'keycombination'\n" >&2
  exit 1
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        client.clear_focused().expect("clear fallback");

        let calls = std::fs::read_to_string(&log).expect("read log");
        let lines: Vec<&str> = calls.lines().collect();
        assert!(lines[0].ends_with("shell getprop ro.build.version.sdk"));
        assert!(lines[1].ends_with("shell input keycombination 113 29"));
        assert!(calls.contains("shell input keyevent 123"), "{calls}");
        let del_count = lines
            .last()
            .unwrap_or(&"")
            .split_whitespace()
            .filter(|tok| *tok == "67")
            .count();
        assert_eq!(del_count, CLEAR_FALLBACK_DEL_COUNT);
    }

    #[test]
    fn maps_hyphenated_android_key_aliases() {
        assert_eq!(
            android_keycode_for_name("volume-up"),
            Some(KEYCODE_VOLUME_UP)
        );
        assert_eq!(android_keycode_for_name("vol-up"), Some(KEYCODE_VOLUME_UP));
        assert_eq!(
            android_keycode_for_name("volume-down"),
            Some(KEYCODE_VOLUME_DOWN)
        );
        assert_eq!(
            android_keycode_for_name("vol-down"),
            Some(KEYCODE_VOLUME_DOWN)
        );
        assert_eq!(
            android_keycode_for_name("app-switch"),
            Some(KEYCODE_APP_SWITCH)
        );
        assert_eq!(
            android_keycode_for_name("app-switcher"),
            Some(KEYCODE_APP_SWITCH)
        );
        assert_eq!(android_keycode_for_name("search-key"), Some(KEYCODE_SEARCH));
        assert_eq!(android_keycode_for_name("dpad-up"), Some(KEYCODE_DPAD_UP));
        assert_eq!(
            android_keycode_for_name("dpad-down"),
            Some(KEYCODE_DPAD_DOWN)
        );
        assert_eq!(
            android_keycode_for_name("dpad-left"),
            Some(KEYCODE_DPAD_LEFT)
        );
        assert_eq!(
            android_keycode_for_name(" DPAD-RIGHT "),
            Some(KEYCODE_DPAD_RIGHT)
        );
        assert_eq!(android_keycode_for_name("unknown-key"), None);
    }

    #[test]
    fn validates_open_urls_and_app_aliases() {
        assert!(validate_open_url("https://example.com/path?a=1&b=2").is_ok());
        assert!(validate_open_url("myapp+v1.0-beta://open/123").is_ok());
        assert!(validate_open_url("mailto:user@example.com").is_ok());
        assert!(validate_open_url("tel:+15551234567").is_ok());
        assert!(validate_open_url("geo:37.7749,-122.4194").is_ok());
        assert!(validate_open_url("").is_err());
        assert!(validate_open_url("https://example.com/has space").is_err());
        assert!(validate_open_url("https://example.com/\0bad").is_err());
        assert!(validate_open_url("https://example.com/\x07bell").is_err());
        assert!(validate_open_url("1invalid://example.com").is_err());
        assert!(validate_open_url("noscheme.example.com").is_err());
        assert!(validate_open_url("https:").is_err());
        let long_url = format!("https://example.com/{}", "a".repeat(MAX_URL_CHARS));
        assert!(validate_open_url(&long_url).is_err());

        assert_eq!(
            resolve_android_app_alias("Settings"),
            Some("com.android.settings")
        );
        assert_eq!(
            resolve_android_app_alias("chrome"),
            Some("com.android.chrome")
        );
        assert_eq!(
            resolve_android_app_alias("YouTube"),
            Some("com.google.android.youtube")
        );
        assert_eq!(
            resolve_android_app_alias("Play Store"),
            Some("com.android.vending")
        );
        assert_eq!(
            resolve_android_app_alias("playstore"),
            Some("com.android.vending")
        );
        assert_eq!(
            resolve_android_app_alias("messages"),
            Some("com.google.android.apps.messaging")
        );
        assert_eq!(
            resolve_android_app_alias("calendar"),
            Some("com.google.android.calendar")
        );
        assert_eq!(
            resolve_android_app_alias("gmail"),
            Some("com.google.android.gm")
        );
        assert_eq!(
            resolve_android_app_alias("photos"),
            Some("com.google.android.apps.photos")
        );
        assert_eq!(resolve_android_app_alias("not-a-real-alias"), None);
    }

    #[test]
    fn parses_swipe_directions_and_computes_install_hint() {
        assert_eq!(SwipeDirection::parse_str("up"), Some(SwipeDirection::Up));
        assert_eq!(
            SwipeDirection::parse_str(" DOWN "),
            Some(SwipeDirection::Down)
        );
        assert_eq!(
            SwipeDirection::parse_str("Left"),
            Some(SwipeDirection::Left)
        );
        assert_eq!(
            SwipeDirection::parse_str("right"),
            Some(SwipeDirection::Right)
        );
        assert_eq!(SwipeDirection::parse_str("diagonal"), None);

        let serialized = serde_json::to_string(&SwipeDirection::Up).expect("serialize");
        assert_eq!(serialized, "\"up\"");
        let parsed: SwipeDirection = serde_json::from_str(&serialized).expect("deserialize");
        assert_eq!(parsed, SwipeDirection::Up);

        let hint = adb_install_hint();
        assert!(hint.contains("Install Android Platform Tools:"));
        if cfg!(target_os = "macos") {
            assert!(hint.contains("brew install android-platform-tools"));
        } else if cfg!(target_os = "windows") {
            assert!(hint.contains("winget install Google.PlatformTools"));
        } else {
            assert!(hint.contains("sudo apt install adb"));
        }
    }

    #[cfg(unix)]
    #[test]
    fn clear_focused_skips_keycombination_on_android_12() {
        for api in ["31", "32"] {
            let tmp = tempfile::tempdir().expect("tempdir");
            let log = tmp.path().join("calls.log");
            let stub = write_stub_adb(
                tmp.path(),
                &format!(
                    r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf '{api}\n'
fi
exit 0"#,
                    log.display()
                ),
            );

            let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
            client.clear_focused().expect("clear focused on API 31/32");

            let calls = std::fs::read_to_string(&log).expect("read log");
            assert!(
                !calls.contains("keycombination"),
                "API {api} must never invoke keycombination in clear_focused: {calls}"
            );
            assert!(calls.contains("shell input keyevent 123"), "{calls}");
            let del_count = calls
                .lines()
                .last()
                .unwrap_or("")
                .split_whitespace()
                .filter(|tok| *tok == "67")
                .count();
            assert_eq!(del_count, CLEAR_FALLBACK_DEL_COUNT);
        }
    }

    #[cfg(unix)]
    #[test]
    fn clear_focused_deletes_only_the_focused_field_length_on_android_12() {
        for (text, expected) in [("00", 2), ("", 0)] {
            let tmp = tempfile::tempdir().expect("tempdir");
            let log = tmp.path().join("calls.log");
            let stub = write_stub_adb(
                tmp.path(),
                &format!(
                    r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "getprop" ]; then
  printf '31\n'
fi
if [ "$4" = "uiautomator" ]; then
  printf '%s' '<hierarchy rotation="0"><node class="android.widget.EditText" text="{text}" focused="true" enabled="true" bounds="[0,0][100,100]" /></hierarchy>'
fi
exit 0"#,
                    log.display()
                ),
            );
            let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
            client.clear_focused().expect("clear focused");

            let calls = std::fs::read_to_string(&log).expect("read log");
            let dels = calls.split_whitespace().filter(|tok| *tok == "67").count();
            assert_eq!(dels, expected, "{calls}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn screenshot_uses_exec_out_and_falls_back_with_cleanup() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("direct.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$3" = "exec-out" ] && [ "$4" = "screencap" ]; then
  printf '\211PNG\r\n\032\nDIRECT'
  exit 0
fi
exit 1"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let bytes = client.screenshot().expect("direct screenshot");
        assert!(bytes.starts_with(&PNG_SIGNATURE));
        assert!(bytes.ends_with(b"DIRECT"));
        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(!calls.contains("/data/local/tmp/lusor-screen-"));

        let tmp2 = tempfile::tempdir().expect("tempdir");
        let log2 = tmp2.path().join("fallback.log");
        let stub2 = write_stub_adb(
            tmp2.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$3" = "exec-out" ] && [ "$4" = "screencap" ]; then
  printf 'corrupt'
  exit 0
fi
if [ "$3" = "exec-out" ] && [ "$4" = "cat" ]; then
  printf '\211PNG\r\n\032\nFALLBACK'
  exit 0
fi
exit 0"#,
                log2.display()
            ),
        );
        let client2 = AdbClient::new("emulator-5554").with_adb_path(stub2.display().to_string());
        let bytes2 = client2.screenshot().expect("fallback screenshot");
        assert!(bytes2.starts_with(&PNG_SIGNATURE));
        assert!(bytes2.ends_with(b"FALLBACK"));
        let calls2 = std::fs::read_to_string(&log2).expect("read log2");
        assert!(calls2.contains("shell screencap -p /data/local/tmp/lusor-screen-"));
        assert!(calls2.contains("exec-out cat /data/local/tmp/lusor-screen-"));
        assert!(calls2.contains("shell rm -f /data/local/tmp/lusor-screen-"));

        let tmp3 = tempfile::tempdir().expect("tempdir");
        let log3 = tmp3.path().join("invalid.log");
        let stub3 = write_stub_adb(
            tmp3.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$3" = "exec-out" ] && [ "$4" = "screencap" ]; then
  exit 1
fi
if [ "$3" = "exec-out" ] && [ "$4" = "cat" ]; then
  printf 'not-a-png'
  exit 0
fi
exit 0"#,
                log3.display()
            ),
        );
        let client3 = AdbClient::new("emulator-5554").with_adb_path(stub3.display().to_string());
        let err = client3
            .screenshot()
            .expect_err("invalid fallback png must error");
        assert!(matches!(err, AdbError::Parse(_)));
        let calls3 = std::fs::read_to_string(&log3).expect("read log3");
        assert!(calls3.contains("shell rm -f /data/local/tmp/lusor-screen-"));
    }

    #[cfg(unix)]
    #[test]
    fn open_routes_urls_packages_and_aliases() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "cmd" ] && [ "$5" = "package" ]; then
  exit 1
fi
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());

        client
            .open("  https://example.com/search?q=a&b=2  ")
            .expect("open https url");
        client
            .open("MAILTO:team@example.com")
            .expect("open mailto url");
        client.open("tel:+15550100").expect("open tel url");
        client.open("geo:37.77,-122.41").expect("open geo url");
        client
            .open("com.example.customapp")
            .expect("open package id");
        client.open("Play Store").expect("open alias");
        assert!(matches!(
            client.open("unknown-app-name"),
            Err(AdbError::InvalidInput(_))
        ));
        assert!(matches!(client.open("   "), Err(AdbError::InvalidInput(_))));

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains(
            "shell am start -W -a android.intent.action.VIEW -d 'https://example.com/search?q=a&b=2'"
        ));
        assert!(calls.contains(
            "shell am start -W -a android.intent.action.VIEW -d 'MAILTO:team@example.com'"
        ));
        assert!(
            calls.contains("shell am start -W -a android.intent.action.VIEW -d 'tel:+15550100'")
        );
        assert!(calls
            .contains("shell am start -W -a android.intent.action.VIEW -d 'geo:37.77,-122.41'"));
        assert!(calls.contains("shell monkey -p com.example.customapp"));
        assert!(calls.contains("shell monkey -p com.android.vending"));
    }

    #[cfg(unix)]
    #[test]
    fn swipe_direction_computes_centered_clamped_coordinates() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "wm" ] && [ "$5" = "size" ]; then
  printf 'Physical size: 1080x2400\n'
fi
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());

        client
            .swipe_direction(SwipeDirection::Up, None, None)
            .expect("swipe up");
        client
            .swipe_direction(SwipeDirection::Down, Some(5.0), Some(450))
            .expect("swipe down clamped");
        client
            .swipe_direction(SwipeDirection::Left, Some(0.01), None)
            .expect("swipe left clamped");
        client
            .swipe_direction(SwipeDirection::Right, Some(0.55), None)
            .expect("swipe right");
        assert!(matches!(
            client.swipe_direction(SwipeDirection::Up, Some(f32::NAN), None),
            Err(AdbError::InvalidInput(_))
        ));
        assert!(matches!(
            client.swipe_direction(SwipeDirection::Up, Some(f32::INFINITY), None),
            Err(AdbError::InvalidInput(_))
        ));

        let calls = std::fs::read_to_string(&log).expect("read log");
        let swipes: Vec<&str> = calls
            .lines()
            .filter(|line| line.contains("shell input swipe"))
            .collect();
        assert_eq!(swipes.len(), 4, "{calls}");
        assert!(swipes[0].ends_with("shell input swipe 540 1860 540 540 300"));
        assert!(swipes[1].ends_with("shell input swipe 540 360 540 2040 450"));
        assert!(swipes[2].ends_with("shell input swipe 594 1200 486 1200 300"));
        assert!(swipes[3].ends_with("shell input swipe 243 1200 837 1200 300"));
    }

    #[test]
    fn swipe_direction_points_clamps_away_from_system_gesture_insets() {
        let pixel9 = ScreenSize::new(1080, 2424);
        assert_eq!(
            swipe_direction_points(pixel9, SwipeDirection::Down, Some(0.9)).expect("down 0.9"),
            (540, 364, 540, 2060)
        );
        assert_eq!(
            swipe_direction_points(pixel9, SwipeDirection::Up, Some(0.9)).expect("up 0.9"),
            (540, 2060, 540, 364)
        );
        assert_eq!(
            swipe_direction_points(pixel9, SwipeDirection::Right, Some(0.9)).expect("right 0.9"),
            (162, 1212, 918, 1212)
        );
        assert_eq!(
            swipe_direction_points(pixel9, SwipeDirection::Left, Some(0.9)).expect("left 0.9"),
            (918, 1212, 162, 1212)
        );

        let landscape = ScreenSize::new(2424, 1080);
        assert_eq!(
            swipe_direction_points(landscape, SwipeDirection::Down, Some(0.9))
                .expect("landscape down 0.9"),
            (1212, 162, 1212, 918)
        );
        assert_eq!(
            swipe_direction_points(landscape, SwipeDirection::Right, Some(0.9))
                .expect("landscape right 0.9"),
            (364, 540, 2060, 540)
        );

        let screen = ScreenSize::new(1000, 2000);
        assert_eq!(
            swipe_direction_points(screen, SwipeDirection::Up, Some(0.5)).expect("up 0.5"),
            (500, 1500, 500, 500)
        );
    }

    #[cfg(unix)]
    #[test]
    fn doctor_android_handles_missing_adb_and_unauthorized_devices() {
        let missing_client = AdbClient::global().with_adb_path("/nonexistent/lusor-missing-adb");
        let missing = missing_client.doctor_android(None);
        assert!(!missing.ok);
        assert!(!missing.adb_available);
        assert!(missing.adb_version.is_none());
        assert!(missing.adb_install_hint.is_some());
        assert!(missing.fix.is_some());

        let tmp_unauth = tempfile::tempdir().expect("tempdir");
        let stub_unauth = write_stub_adb(
            tmp_unauth.path(),
            r#"if [ "$1" = "version" ]; then
  printf 'Android Debug Bridge version 1.0.41\nVersion 35.0.2\n'
  exit 0
fi
if [ "$1" = "devices" ]; then
  printf 'List of devices attached\n192.168.1.42:5555\tunauthorized transport_id:2\n'
  exit 0
fi
exit 0"#,
        );
        let unauth_client = AdbClient::global().with_adb_path(stub_unauth.display().to_string());
        let unauth = unauth_client.doctor_android(None);
        assert!(!unauth.ok);
        assert!(unauth.adb_available);
        assert_eq!(
            unauth.adb_version.as_deref(),
            Some("Android Debug Bridge version 1.0.41")
        );
        assert_eq!(unauth.authorized_count, 0);
        assert_eq!(unauth.total_count, 1);
        assert!(!unauth.recovery_steps.is_empty());
        assert!(unauth.device_probe.is_none());
    }

    #[cfg(unix)]
    #[test]
    fn doctor_android_probes_ready_device_and_clipboard_read_only() {
        let tmp_ready = tempfile::tempdir().expect("tempdir");
        let ready_log = tmp_ready.path().join("ready.log");
        let stub_ready = write_stub_adb(
            tmp_ready.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$1" = "version" ]; then
  printf 'Android Debug Bridge version 1.0.41\n'
  exit 0
fi
if [ "$1" = "devices" ]; then
  printf 'List of devices attached\n192.168.1.50:5555\tdevice model:Pixel_9 transport_id:1\nemulator-5554\tdevice model:sdk_gphone64_arm64 transport_id:2\n'
  exit 0
fi
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.release" ]; then
  printf '15\n'
  exit 0
fi
if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  if [ "$2" = "emulator-5554" ]; then
    printf '32\n'
  else
    printf '35\n'
  fi
  exit 0
fi
if [ "$4" = "wm" ] && [ "$5" = "size" ]; then
  printf 'Physical size: 1080x2400\n'
  exit 0
fi
if [ "$4" = "cmd" ] && [ "$5" = "clipboard" ] && [ "$6" = "help" ]; then
  if [ "$2" = "emulator-5554" ]; then
    printf 'No shell command implementation.\n'
  else
    printf 'Clipboard service (clipboard) commands:\n  help\n  set-text <text>\n'
  fi
  exit 0
fi
if [ "$3" = "exec-out" ] && [ "$4" = "uiautomator" ]; then
  printf '<hierarchy rotation="0"><node index="0" text="Search" resource-id="com.example:id/search" class="android.widget.Button" package="com.example" content-desc="" checkable="false" checked="false" clickable="true" enabled="true" focusable="true" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[100,200][500,320]" /></hierarchy>\n'
  exit 0
fi
exit 0"#,
                ready_log.display()
            ),
        );
        let ready_client = AdbClient::global().with_adb_path(stub_ready.display().to_string());

        let report_wifi = ready_client.doctor_android(None);
        assert!(report_wifi.ok);
        assert!(report_wifi.adb_available);
        assert_eq!(report_wifi.authorized_count, 2);
        assert_eq!(report_wifi.total_count, 2);
        let probe = report_wifi
            .device_probe
            .as_ref()
            .expect("wifi device probe");
        assert_eq!(probe.serial, "192.168.1.50:5555");
        assert_eq!(probe.connection, AdbConnection::Wifi);
        assert_eq!(probe.model.as_deref(), Some("Pixel_9"));
        assert_eq!(probe.android_release.as_deref(), Some("15"));
        assert_eq!(probe.sdk_level, Some(35));
        assert_eq!(probe.screen, Some(ScreenSize::new(1080, 2400)));
        assert!(probe.clipboard_supported);
        assert!(probe.ctrl_v_supported);
        assert!(probe.ui_tree_ok);
        assert_eq!(probe.ui_tree_elements, 1);
        assert!(probe.ui_tree_error.is_none());

        let report_emu = ready_client.doctor_android(Some("emulator-5554"));
        assert!(report_emu.ok);
        let emu_probe = report_emu.device_probe.as_ref().expect("emulator probe");
        assert_eq!(emu_probe.serial, "emulator-5554");
        assert_eq!(emu_probe.connection, AdbConnection::Emulator);
        assert_eq!(emu_probe.sdk_level, Some(32));
        assert!(!emu_probe.clipboard_supported);
        assert!(!emu_probe.ctrl_v_supported);
        assert!(emu_probe.ui_tree_ok);

        let missing_target = ready_client.doctor_android(Some("does-not-exist"));
        assert!(!missing_target.ok);
        assert!(missing_target.device_probe.is_none());

        let calls = std::fs::read_to_string(&ready_log).expect("read ready log");
        assert!(calls.contains("cmd clipboard help"));
        assert!(
            !calls.contains("cmd clipboard set-text"),
            "doctor probe must never mutate the device clipboard: {calls}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn capture_ui_lists_open_menu_options() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            tmp.path(),
            r#"case "$*" in
*"wm size"*) printf 'Physical size: 1080x2340\n' ;;
*"--windows"*) printf '%s' '<displays><display id="0"><window active="true" layer="0" type="TYPE_APPLICATION"><window active="false" layer="1" type="TYPE_APPLICATION"><hierarchy rotation="0"><node package="com.example" text="Friday" clickable="true" enabled="true" bounds="[48,200][528,320]" /></hierarchy></window><hierarchy rotation="0"><node package="com.example" text="Hours" clickable="true" enabled="true" bounds="[48,900][528,1000]" /></hierarchy></window></display></displays>UI hierchary dumped to: /dev/tty' ;;
*"uiautomator dump"*) printf '<hierarchy rotation="0"><node package="com.example" text="Hours" clickable="true" enabled="true" bounds="[48,900][528,1000]" /></hierarchy>' ;;
esac
exit 0"#,
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let capture = client.capture_ui().expect("capture");
        let texts: Vec<_> = capture
            .nodes
            .iter()
            .filter_map(|n| n.text.as_deref())
            .collect();
        assert_eq!(texts, ["Friday", "Hours"]);
    }

    #[cfg(unix)]
    #[test]
    fn capture_ui_falls_back_when_window_dump_has_no_active_window() {
        for window_dump in [
            "ERROR: unknown option",
            r#"<displays><display id="0"><window active="false" layer="1" type="TYPE_SYSTEM"><hierarchy rotation="0"><node package="com.android.systemui" text="Clock" bounds="[0,0][90,90]" /></hierarchy></window></display></displays>"#,
        ] {
            let tmp = tempfile::tempdir().expect("tempdir");
            let stub = write_stub_adb(
                tmp.path(),
                &format!(
                    r#"case "$*" in
*"wm size"*) printf 'Physical size: 1080x2340\n' ;;
*"--windows"*) printf '%s' '{window_dump}' ;;
*"exec-out cat"*) printf '<hierarchy rotation="0"><node package="com.example" text="Hours" clickable="true" enabled="true" bounds="[48,900][528,1000]" /></hierarchy>' ;;
esac
exit 0"#
                ),
            );
            let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
            let capture = client.capture_ui().expect("capture");
            let texts: Vec<_> = capture
                .nodes
                .iter()
                .filter_map(|n| n.text.as_deref())
                .collect();
            assert_eq!(texts, ["Hours"], "{window_dump}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_slices_through_closing_displays_tag() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            tmp.path(),
            r#"case "$*" in
*"--windows"*) printf '%s' '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><displays><display id="0"><window active="true" layer="0" type="TYPE_APPLICATION"><hierarchy rotation="0"><node package="com.example" text="Hours" clickable="true" enabled="true" bounds="[48,900][528,1000]" /></hierarchy></window></display></displays>UI hierchary dumped to: /dev/tty' ;;
esac
exit 0"#,
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let xml = client.dump_ui_xml().expect("dump_ui_xml");
        assert!(xml.starts_with("<displays>"));
        assert!(xml.ends_with("</displays>"));
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_accepts_plain_hierarchy_with_window_tag_in_node_text() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            tmp.path(),
            r#"case "$*" in
*"--windows"*) printf '%s' '<?xml version="1.0" encoding="UTF-8" ?><hierarchy rotation="0"><node package="com.example" text="literal <window foo> text" clickable="true" enabled="true" bounds="[48,900][528,1000]" /></hierarchy>UI hierchary dumped to: /dev/tty' ;;
*"exec-out cat"*) exit 1 ;;
esac
exit 0"#,
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let xml = client.dump_ui_xml().expect("dump_ui_xml");
        assert!(xml.starts_with("<hierarchy "));
        assert!(xml.ends_with("</hierarchy>"));
        assert!(xml.contains("literal <window foo> text"));
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_uses_unique_temp_paths_across_calls() {
        let p1 = next_ui_dump_path();
        let p2 = next_ui_dump_path();
        assert_ne!(p1, p2);
        assert!(p1.starts_with("/data/local/tmp/lusor-ui-"));
        assert_eq!(
            std::path::Path::new(&p1).extension(),
            Some(std::ffi::OsStr::new("xml"))
        );
        assert!(p2.starts_with("/data/local/tmp/lusor-ui-"));
        assert_eq!(
            std::path::Path::new(&p2).extension(),
            Some(std::ffi::OsStr::new("xml"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_goes_straight_to_compressed_on_direct_not_idle_and_cleans_up() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
case "$*" in
*"--windows"*) printf 'ERROR: could not get idle state.\n' ;;
*"--compressed"*) printf 'UI hierchary dumped to file\n' ;;
*"exec-out cat"*) printf '<hierarchy rotation="0"><node package="com.example" text="Live" bounds="[0,0][100,100]" /></hierarchy>' ;;
esac
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let xml = client.dump_ui_xml().expect("compressed fallback");
        assert!(xml.contains("Live"));

        let calls = std::fs::read_to_string(&log).expect("read log");
        let lines: Vec<&str> = calls.lines().collect();
        assert!(lines
            .iter()
            .any(|l| l.contains("uiautomator dump --compressed")));
        assert!(!lines.iter().any(
            |l| l.contains("uiautomator dump /data/local/tmp/") && !l.contains("--compressed")
        ));
        assert!(lines
            .iter()
            .any(|l| l.contains("shell rm -f /data/local/tmp/lusor-ui-")));
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_retries_compressed_on_exit_zero_uppercase_not_idle_fallback() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
case "$*" in
*"--windows"*) printf 'ERROR: unknown option\n' ;;
*"--compressed"*) printf 'UI hierchary dumped to file\n' ;;
*"uiautomator dump /data/local/tmp/"*) printf 'ERROR: Could not get idle state.\n' ;;
*"exec-out cat"*) printf '<hierarchy rotation="0"><node package="com.example" text="RetryOk" bounds="[0,0][100,100]" /></hierarchy>' ;;
esac
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let xml = client.dump_ui_xml().expect("compressed retry");
        assert!(xml.contains("RetryOk"));

        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(calls.contains("uiautomator dump --compressed"));
        assert!(calls.contains("shell rm -f /data/local/tmp/lusor-ui-"));
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_reports_animating_screen_when_compressed_retry_also_hits_not_idle() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
case "$*" in
*"--windows"*) printf 'ERROR: could not get idle state.\n' ;;
*"--compressed"*) printf 'ERROR: could not get idle state.\n' ;;
esac
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let err = client.dump_ui_xml().expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("did not go idle"), "unexpected error: {msg}");
        assert!(msg.contains("animating"), "unexpected error: {msg}");
        let calls = std::fs::read_to_string(&log).expect("read log");
        assert!(!calls.contains("exec-out cat"));
        assert!(calls.contains("shell rm -f /data/local/tmp/lusor-ui-"));
    }

    #[cfg(unix)]
    #[test]
    fn dump_ui_xml_keeps_distinct_fallback_detail_after_direct_not_idle() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            tmp.path(),
            r#"case "$*" in
*"--windows"*) printf 'ERROR: could not get idle state.\n' ;;
*"--compressed"*) printf 'ERROR: null root node\n' ;;
esac
exit 0"#,
        );
        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let err = client.dump_ui_xml().expect_err("must fail");
        let msg = err.to_string();
        assert!(msg.contains("did not go idle"), "unexpected error: {msg}");
        assert!(msg.contains("null root node"), "unexpected error: {msg}");
    }

    #[cfg(unix)]
    #[test]
    fn times_out_and_reaps_hanging_adb_child() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(tmp.path(), "exec sleep 5");
        let client = AdbClient::new("emulator-5554")
            .with_adb_path(stub.display().to_string())
            .with_timeout(Duration::from_millis(150));

        let started = Instant::now();
        let err = client.tap(10, 20).expect_err("must time out");
        assert!(matches!(err, AdbError::TimedOut { .. }));
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "timeout took too long: {:?}",
            started.elapsed()
        );
    }

    #[cfg(unix)]
    #[test]
    fn forward_chrome_cdp_uses_no_rebind_for_explicit_port() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "tcp:0" ]; then
  printf '41234\n'
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        assert_eq!(client.forward_chrome_cdp(Some(9222)).expect("port"), 9222);
        assert_eq!(client.forward_chrome_cdp(None).expect("ephemeral"), 41234);

        let calls = std::fs::read_to_string(&log).expect("read log");
        let lines: Vec<&str> = calls.lines().collect();
        assert_eq!(
            lines[0],
            "-s emulator-5554 forward --no-rebind tcp:9222 localabstract:chrome_devtools_remote"
        );
        assert_eq!(
            lines[1],
            "-s emulator-5554 forward tcp:0 localabstract:chrome_devtools_remote"
        );
    }

    #[test]
    fn classifies_android_tv_fire_tv_wear_os_tablet_foldable_desktop_and_phone() {
        assert_eq!(
            classify_android_form_factor(
                "default",
                "Google",
                "Pixel 9",
                &["android.hardware.touchscreen"]
            ),
            (FormFactor::Phone, DeviceOs::Android)
        );
        assert_eq!(
            classify_android_form_factor("nosdcard,tablet", "Samsung", "SM-X910", &[]),
            (FormFactor::Tablet, DeviceOs::Android)
        );
        assert_eq!(
            classify_android_form_factor(
                "default",
                "NVIDIA",
                "SHIELD Android TV",
                &["feature:android.software.leanback"]
            ),
            (FormFactor::Tv, DeviceOs::AndroidTv)
        );
        assert_eq!(
            classify_android_form_factor(
                "default",
                "Amazon",
                "AFTMM",
                &[
                    "feature:amazon.hardware.fire_tv",
                    "feature:android.software.leanback"
                ]
            ),
            (FormFactor::Tv, DeviceOs::FireTv)
        );
        assert_eq!(
            classify_android_form_factor("default", "Amazon", "AFTKA", &[]),
            (FormFactor::Tv, DeviceOs::FireTv)
        );
        assert_eq!(
            classify_android_form_factor("tablet", "Amazon", "KFMAWI", &[]),
            (FormFactor::Tablet, DeviceOs::Android)
        );
        assert_eq!(
            classify_android_form_factor(
                "nosdcard,watch",
                "Google",
                "Pixel Watch 3",
                &["feature:android.hardware.type.watch"]
            ),
            (FormFactor::Watch, DeviceOs::WearOs)
        );
        assert_eq!(
            classify_android_form_factor(
                "default",
                "Samsung",
                "SM-F956U",
                &["feature:android.hardware.sensor.hinge_angle"]
            ),
            (FormFactor::Foldable, DeviceOs::Android)
        );
        assert_eq!(
            classify_android_form_factor(
                "default",
                "Google",
                "Chromebook",
                &["feature:android.hardware.type.pc"]
            ),
            (FormFactor::Desktop, DeviceOs::Android)
        );

        assert_eq!(parse_android_form_factor_probe(""), None);
        assert_eq!(
            parse_android_form_factor_probe("error: device offline"),
            None
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=default\nmf=Amazon\nmd=AFTMM\nfeature:amazon.hardware.fire_tv\n"
            ),
            Some((FormFactor::Tv, DeviceOs::FireTv))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=nosdcard\nmf=Google\nmd=Pixel 9\nfeature:android.hardware.touchscreen\n"
            ),
            Some((FormFactor::Phone, DeviceOs::Android))
        );
    }

    #[test]
    fn classifies_emulator_foldable_phone_and_tablet_form_factors() {
        assert_eq!(
            classify_android_form_factor(
                "emulator",
                "Google",
                "sdk_gphone64_arm64",
                &["feature:android.hardware.sensor.hinge_angle"]
            ),
            (FormFactor::Phone, DeviceOs::Android)
        );
        assert_eq!(
            classify_android_form_factor(
                "emulator,tablet",
                "Google",
                "sdk_gphone64_arm64",
                &["feature:android.hardware.sensor.hinge_angle"]
            ),
            (FormFactor::Tablet, DeviceOs::Android)
        );
        assert_eq!(
            classify_android_form_factor(
                "emulator,foldable",
                "Google",
                "sdk_gphone64_arm64",
                &["feature:android.hardware.sensor.hinge_angle"]
            ),
            (FormFactor::Foldable, DeviceOs::Android)
        );

        assert_eq!(
            parse_android_form_factor_probe(
                "ch=emulator\nmf=Google\nmd=sdk_gphone64_arm64\nqemu=1,1\nSupported states: [\n  DeviceState{identifier=0, name='DEFAULT'}\n]\nfeature:android.hardware.sensor.hinge_angle\n"
            ),
            Some((FormFactor::Phone, DeviceOs::Android))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=default\nmf=Google\nmd=sdk_gphone64_x86_64\nqemu=1,\nSupported states: [\n  DeviceState{identifier=0, name='DEFAULT'}\n]\nfeature:android.hardware.sensor.hinge_angle\n"
            ),
            Some((FormFactor::Phone, DeviceOs::Android))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=tablet,nosdcard\nmf=Google\nmd=sdk_gphone64_arm64\nqemu=,1\nSupported states: [\n  DeviceState{identifier=0, name='DEFAULT'}\n]\nfeature:android.hardware.sensor.hinge_angle\n"
            ),
            Some((FormFactor::Tablet, DeviceOs::Android))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=emulator\nmf=Google\nmd=sdk_gphone64_arm64\nqemu=1,1\nSupported states: [\n  DeviceState{identifier=0, name='CLOSED'},\n  DeviceState{identifier=1, name='HALF_OPENED'},\n  DeviceState{identifier=2, name='OPENED'}\n]\nfeature:android.hardware.sensor.hinge_angle\n"
            ),
            Some((FormFactor::Foldable, DeviceOs::Android))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=emulator,foldable\nmf=Google\nmd=sdk_gphone64_arm64\nqemu=1,1\nfeature:android.hardware.touchscreen\n"
            ),
            Some((FormFactor::Foldable, DeviceOs::Android))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=default\nmf=Samsung\nmd=SM-F956U\nqemu=0,0\nfeature:android.hardware.sensor.hinge_angle\n"
            ),
            Some((FormFactor::Foldable, DeviceOs::Android))
        );
        assert_eq!(
            parse_android_form_factor_probe(
                "ch=default\nmf=Samsung\nmd=SM-F956U\nfeature:android.hardware.sensor.hinge_angle\n"
            ),
            Some((FormFactor::Foldable, DeviceOs::Android))
        );
    }

    #[test]
    fn classifies_apple_physical_vphone_and_simulator_devices() {
        assert_eq!(
            classify_apple_device(Some("AppleTV18,1"), None, None, Some("Living Room")),
            Some((FormFactor::Tv, DeviceOs::TvOs))
        );
        assert_eq!(
            classify_apple_device(Some("Watch7,18"), None, None, Some("My Watch")),
            Some((FormFactor::Watch, DeviceOs::WatchOs))
        );
        assert_eq!(
            classify_apple_device(Some("iPad16,3"), None, None, Some("Work Tablet")),
            Some((FormFactor::Tablet, DeviceOs::IpadOs))
        );
        assert_eq!(
            classify_apple_device(Some("RealityDevice14,1"), None, None, Some("Vision")),
            Some((FormFactor::Vision, DeviceOs::VisionOs))
        );
        assert_eq!(
            classify_apple_device(Some("iPhone19,4"), None, None, Some("iPhone Duo")),
            Some((FormFactor::Foldable, DeviceOs::Ios))
        );
        assert_eq!(
            classify_apple_device(Some("iPhone17,1"), None, None, Some("TV Remote")),
            Some((FormFactor::Phone, DeviceOs::Ios))
        );
        assert_eq!(
            classify_apple_device(
                Some("Apple TV 4K (3rd generation)"),
                None,
                Some("tvOS 18.2"),
                Some("Apple TV 4K (3rd generation)")
            ),
            Some((FormFactor::Tv, DeviceOs::TvOs))
        );
        assert_eq!(
            classify_apple_device(
                Some("Apple Watch Ultra 2 (49mm)"),
                None,
                Some("watchOS 11.2"),
                Some("Apple Watch Ultra 2 (49mm)")
            ),
            Some((FormFactor::Watch, DeviceOs::WatchOs))
        );
        assert_eq!(
            classify_apple_device(
                Some("Apple Vision Pro"),
                None,
                Some("xrOS 2.2"),
                Some("Apple Vision Pro")
            ),
            Some((FormFactor::Vision, DeviceOs::VisionOs))
        );
        assert_eq!(
            classify_apple_device(
                Some("iPad Pro 13-inch"),
                None,
                Some("iOS 18.2"),
                Some("iPad Pro 13-inch")
            ),
            Some((FormFactor::Tablet, DeviceOs::IpadOs))
        );
        assert_eq!(classify_apple_device(None, None, None, None), None);
    }

    #[test]
    fn maps_all_tv_remote_and_wear_os_android_keycodes() {
        let press_expected = [
            (PressKey::ArrowUp, 19),
            (PressKey::ArrowDown, 20),
            (PressKey::ArrowLeft, 21),
            (PressKey::ArrowRight, 22),
            (PressKey::DpadCenter, 23),
            (PressKey::Menu, 82),
            (PressKey::MediaPlayPause, 85),
            (PressKey::MediaPlay, 126),
            (PressKey::MediaPause, 127),
            (PressKey::MediaNext, 87),
            (PressKey::MediaPrevious, 88),
            (PressKey::MediaRewind, 89),
            (PressKey::MediaFastForward, 90),
            (PressKey::ChannelUp, 166),
            (PressKey::ChannelDown, 167),
            (PressKey::VolumeMute, 164),
            (PressKey::Captions, 175),
            (PressKey::Guide, 172),
            (PressKey::Info, 165),
            (PressKey::StemPrimary, 264),
            (PressKey::Stem1, 265),
            (PressKey::Stem2, 266),
            (PressKey::Stem3, 267),
            (PressKey::Sleep, 223),
            (PressKey::Wakeup, 224),
        ];
        for (key, expected_code) in press_expected {
            assert_eq!(android_keycode_for_press_key(key), expected_code, "{key:?}");
        }

        let name_expected = [
            ("dpad_up", 19),
            ("up", 19),
            ("dpad_down", 20),
            ("dpad_left", 21),
            ("dpad_right", 22),
            ("dpad_center", 23),
            ("select", 23),
            ("ok", 23),
            ("menu", 82),
            ("play_pause", 85),
            ("media_play", 126),
            ("media_pause", 127),
            ("media_next", 87),
            ("media_prev", 88),
            ("rewind", 89),
            ("fast_forward", 90),
            ("channel_up", 166),
            ("channel_down", 167),
            ("mute", 164),
            ("captions", 175),
            ("guide", 172),
            ("info", 165),
            ("stem_primary", 264),
            ("crown", 264),
            ("watch_button", 264),
            ("stem_1", 265),
            ("stem_2", 266),
            ("stem_3", 267),
            ("sleep", 223),
            ("wakeup", 224),
        ];
        for (name, expected_code) in name_expected {
            assert_eq!(
                android_keycode_for_name(name),
                Some(expected_code),
                "name={name}"
            );
        }
    }

    #[cfg(unix)]
    fn doctor_when_devices_fails(stderr: &str) -> AndroidDoctorReport {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            tmp.path(),
            &format!("[ \"$1\" = devices ] || exit 0\ncat >&2 <<'EOF'\n{stderr}\nEOF\nexit 1"),
        );
        AdbClient::global()
            .with_adb_path(stub.display().to_string())
            .doctor_android(None)
    }

    #[cfg(unix)]
    fn adb_start_failure(log_line: &str) -> String {
        format!(
            "* daemon not running; starting now at tcp:5037\nADB server didn't ACK\nFull server startup log: /tmp/adb.1000.log\nServer had pid: 4242\n--- adb starting (pid 4242) ---\n12-28 12:21:18.563  4242  4242 I adb     : main.cpp:65 Android Debug Bridge version 1.0.41\n{log_line}\n\n* failed to start daemon\nadb: failed to check server version: cannot connect to daemon"
        )
    }

    #[cfg(unix)]
    #[test]
    fn doctor_names_the_taken_port_when_the_adb_server_cannot_start() {
        let report = doctor_when_devices_fails(&adb_start_failure(
            "12-28 12:21:19.064  4242  4242 F adb     : main.cpp:172 could not install *smartsocket* listener: Address already in use",
        ));
        assert_eq!(
            report.summary,
            "adb devices -l failed: could not install *smartsocket* listener: Address already in use"
        );
        assert_eq!(
            report.fix.as_deref(),
            Some("Another program is using the adb server's port (5037 by default). Stop that program, then re-run lusor doctor.")
        );
    }

    #[cfg(unix)]
    #[test]
    fn doctor_skips_adb_progress_lines_and_keeps_other_failures() {
        for (stderr, summary) in [
            (
                adb_start_failure("--- end of log ---"),
                "adb devices -l failed: ADB server didn't ACK",
            ),
            (
                "adb: some other failure\nsecond line".to_string(),
                "adb devices -l failed: adb: some other failure",
            ),
            (String::new(), "adb devices -l failed: exit 1"),
        ] {
            let report = doctor_when_devices_fails(&stderr);
            assert_eq!(report.summary, summary);
            assert!(report.fix.unwrap_or_default().contains("adb start-server"));
        }
    }

    #[cfg(unix)]
    #[test]
    fn list_devices_detailed_probes_authorized_devices_once_and_list_devices_does_not() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$1" = "devices" ]; then
  printf 'List of devices attached\n192.168.1.20:5555\tdevice model:SHIELD_Android_TV transport_id:1\n192.168.1.21:5555\tdevice model:AFTMM transport_id:2\nwatch-01\tdevice model:Pixel_Watch_3 transport_id:3\nunauth-01\tunauthorized transport_id:4\n'
  exit 0
fi
if [ "$1" = "-s" ] && [ "$3" = "shell" ]; then
  case "$2" in
    192.168.1.20:5555)
      printf 'ch=default\nmf=NVIDIA\nmd=SHIELD Android TV\nfeature:android.software.leanback\n'
      ;;
    192.168.1.21:5555)
      printf 'ch=default\nmf=Amazon\nmd=AFTMM\nfeature:amazon.hardware.fire_tv\nfeature:android.software.leanback\n'
      ;;
    watch-01)
      printf 'ch=nosdcard,watch\nmf=Google\nmd=Pixel Watch 3\nfeature:android.hardware.type.watch\n'
      ;;
  esac
  exit 0
fi
exit 0"#,
                log.display()
            ),
        );

        let client = AdbClient::global().with_adb_path(stub.display().to_string());

        let fast = client.list_devices().expect("fast list");
        assert_eq!(fast.len(), 4);
        assert!(fast
            .iter()
            .all(|d| d.form_factor.is_none() && d.device_os.is_none()));
        let fast_calls = std::fs::read_to_string(&log).expect("read log");
        assert_eq!(fast_calls.lines().count(), 1);
        std::fs::write(&log, "").expect("clear log");

        let detailed = client.list_devices_detailed().expect("detailed list");
        assert_eq!(detailed.len(), 4);
        assert_eq!(detailed[0].form_factor, Some(FormFactor::Tv));
        assert_eq!(detailed[0].device_os, Some(DeviceOs::AndroidTv));
        assert_eq!(detailed[1].form_factor, Some(FormFactor::Tv));
        assert_eq!(detailed[1].device_os, Some(DeviceOs::FireTv));
        assert_eq!(detailed[2].form_factor, Some(FormFactor::Watch));
        assert_eq!(detailed[2].device_os, Some(DeviceOs::WearOs));
        assert_eq!(detailed[3].form_factor, None);
        assert_eq!(detailed[3].device_os, None);

        let detailed_calls = std::fs::read_to_string(&log).expect("read log");
        let lines: Vec<&str> = detailed_calls.lines().collect();
        assert_eq!(
            lines.len(),
            4,
            "expected 1 devices -l + 3 probes: {lines:?}"
        );
        assert!(!lines.iter().any(|l| l.contains("unauth-01")));
    }

    #[test]
    fn parses_foreground_package_and_activity_from_dumpsys_output() {
        let perm = "  topResumedActivity=ActivityRecord{1234abcd u0 com.google.android.permissioncontroller/com.android.permissioncontroller.permission.ui.GrantPermissionsActivity t42}\n";
        assert_eq!(
            parse_foreground_package(perm).as_deref(),
            Some("com.google.android.permissioncontroller")
        );
        assert_eq!(
            parse_foreground_activity(perm).as_deref(),
            Some("com.google.android.permissioncontroller/com.android.permissioncontroller.permission.ui.GrantPermissionsActivity")
        );

        let termux =
            "  mResumedActivity: ActivityRecord{5678ef01 u10 com.termux/.app.TermuxActivity t12}\n";
        assert_eq!(
            parse_foreground_package(termux).as_deref(),
            Some("com.termux")
        );
        assert_eq!(
            parse_foreground_activity(termux).as_deref(),
            Some("com.termux/.app.TermuxActivity")
        );

        let inner = "  mResumedActivity: ActivityRecord{abcd u0 com.vendor.security/com.vendor.security.GrantPermissionsActivity$Dialog t9}";
        assert_eq!(
            parse_foreground_package(inner).as_deref(),
            Some("com.vendor.security")
        );
        assert_eq!(
            parse_foreground_activity(inner).as_deref(),
            Some("com.vendor.security/com.vendor.security.GrantPermissionsActivity$Dialog")
        );

        assert_eq!(parse_foreground_package(" u0 settings/.Main t1"), None);
        assert_eq!(parse_foreground_package(" u0 com..bad/.Main t1"), None);
        assert_eq!(parse_foreground_package(" u0 .leading.pkg/.Main t1"), None);
        assert_eq!(parse_foreground_package(" u0 com.trailing./.Main t1"), None);
        assert_eq!(parse_foreground_package(""), None);

        let missing_activity = " u0 com.example.app/ t1";
        assert_eq!(
            parse_foreground_package(missing_activity).as_deref(),
            Some("com.example.app")
        );
        assert_eq!(parse_foreground_activity(missing_activity), None);

        let after_invalid = "✓ u0 nodot/Act u0 com.real.app/.Main t3";
        assert_eq!(
            parse_foreground_package(after_invalid).as_deref(),
            Some("com.real.app")
        );
        assert_eq!(
            parse_foreground_activity(after_invalid).as_deref(),
            Some("com.real.app/.Main")
        );
    }

    #[test]
    fn classifies_android_permission_prompt_packages_and_grant_permissions_activities() {
        for pkg in ANDROID_PERMISSION_PROMPT_PACKAGES {
            assert!(is_android_permission_prompt(pkg, None));
            assert!(is_android_permission_prompt(
                &pkg.to_ascii_uppercase(),
                None
            ));
        }

        assert!(is_android_permission_prompt(
            "com.vendor.security",
            Some("com.vendor.security/com.vendor.security.perm.GrantPermissionsActivity")
        ));
        assert!(is_android_permission_prompt(
            "com.vendor.security",
            Some(".grantpermissionsdialog")
        ));
        assert!(!is_android_permission_prompt(
            "com.termux",
            Some("com.termux/.app.TermuxActivity")
        ));
        assert!(!is_android_permission_prompt(
            "com.google.android.permissioncontroller.extra",
            None
        ));
        assert!(!is_android_permission_prompt("", None));

        assert_eq!(
            android_permission_prompt_type_error("com.google.android.permissioncontroller"),
            "type refused: an Android permission prompt (com.google.android.permissioncontroller) is in front; run state/snapshot and tap a choice explicitly, or use targeted fill"
        );
    }

    #[cfg(unix)]
    #[test]
    fn guard_untargeted_type_refuses_permission_prompts_and_fails_open_otherwise() {
        let tmp = tempfile::tempdir().expect("tempdir");

        let blocked_cases = [
            (
                "com.google.android.permissioncontroller",
                "com.android.permissioncontroller.permission.ui.GrantPermissionsActivity",
            ),
            (
                "com.android.permissioncontroller",
                ".permission.ui.GrantPermissionsActivity",
            ),
            (
                "com.google.android.packageinstaller",
                ".permission.ui.GrantPermissionsActivity",
            ),
            (
                "com.android.packageinstaller",
                ".permission.ui.ManagePermissionsActivity",
            ),
            (
                "com.vendor.security",
                "com.vendor.security.GrantPermissionsActivity",
            ),
        ];

        for (pkg, act) in blocked_cases {
            let line = format!("  topResumedActivity=ActivityRecord{{abc u0 {pkg}/{act} t42}}");
            let stub = write_stub_adb(tmp.path(), &format!("printf '%s\\n' '{line}'\nexit 0"));
            let client = AdbClient::new("emu-1").with_adb_path(stub.display().to_string());

            assert_eq!(
                client.foreground_package().expect("foreground package"),
                Some(pkg.to_string())
            );
            assert_eq!(
                client.foreground_app().expect("foreground app"),
                Some((pkg.to_string(), Some(format!("{pkg}/{act}"))))
            );

            let err = client
                .guard_untargeted_type()
                .expect_err("permission prompt must be refused");
            match &err {
                AdbError::PermissionPrompt { package } => assert_eq!(package, pkg),
                other => panic!("expected PermissionPrompt for {pkg}, got {other:?}"),
            }
            assert_eq!(err.to_string(), android_permission_prompt_type_error(pkg));
        }

        let termux_stub = write_stub_adb(
            tmp.path(),
            "printf '  mResumedActivity: ActivityRecord{def u0 com.termux/.app.TermuxActivity t12}\\n'\nexit 0",
        );
        let termux_client =
            AdbClient::new("emu-1").with_adb_path(termux_stub.display().to_string());
        assert!(termux_client.guard_untargeted_type().is_ok());

        let empty_ok_stub = write_stub_adb(tmp.path(), "exit 0");
        let empty_ok_client =
            AdbClient::new("emu-1").with_adb_path(empty_ok_stub.display().to_string());
        assert_eq!(empty_ok_client.foreground_app().expect("empty ok"), None);
        assert!(empty_ok_client.guard_untargeted_type().is_ok());

        let grep_nomatch_stub = write_stub_adb(tmp.path(), "exit 1");
        let grep_nomatch_client =
            AdbClient::new("emu-1").with_adb_path(grep_nomatch_stub.display().to_string());
        assert_eq!(
            grep_nomatch_client.foreground_app().expect("grep exit 1"),
            None
        );
        assert!(grep_nomatch_client.guard_untargeted_type().is_ok());

        let adb_err_stub =
            write_stub_adb(tmp.path(), "printf 'adb: device offline\\n' >&2\nexit 1");
        let adb_err_client =
            AdbClient::new("emu-1").with_adb_path(adb_err_stub.display().to_string());
        assert!(matches!(
            adb_err_client.foreground_app(),
            Err(AdbError::CommandFailed { .. })
        ));
        assert!(adb_err_client.guard_untargeted_type().is_ok());

        let text_log = tmp.path().join("text-calls.log");
        let text_stub = write_stub_adb(
            tmp.path(),
            &format!(
                "printf '%s\\n' \"$*\" >> \"{}\"\nexit 0",
                text_log.display()
            ),
        );
        let text_client = AdbClient::new("emu-1").with_adb_path(text_stub.display().to_string());
        text_client.text("hello world").expect("text succeeds");
        let logged = std::fs::read_to_string(&text_log).expect("read text log");
        assert!(
            !logged.contains("dumpsys"),
            "text must not run dumpsys: {logged}"
        );
        assert!(logged.contains("input text hello%sworld"));
    }

    #[test]
    fn parses_pm_path_and_uninstall_outputs() {
        assert!(parse_pm_path_installed(
            "package:/data/app/~~abc/com.anthropic.claude-xyz/base.apk\n"
        ));
        assert!(parse_pm_path_installed(
            "package:/data/app/base.apk\npackage:/data/app/split_config.arm64_v8a.apk\n"
        ));
        assert!(!parse_pm_path_installed(""));
        assert!(!parse_pm_path_installed("package:\n"));
        assert!(!parse_pm_path_installed("error: device offline\n"));

        assert!(parse_pm_uninstall_succeeded("Success\n"));
        assert!(parse_pm_uninstall_succeeded("  success \r\n"));
        assert!(!parse_pm_uninstall_succeeded(
            "Failure [DELETE_FAILED_INTERNAL_ERROR]\n"
        ));
        assert!(!parse_pm_uninstall_succeeded(""));
    }

    #[cfg(unix)]
    #[test]
    fn adb_package_presence_app_info_and_uninstall_pass_exact_package() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let dir = |name: &str| {
            let p = tmp.path().join(name);
            std::fs::create_dir_all(&p).expect("mkdir");
            p
        };

        let installed_log = tmp.path().join("installed.log");
        let installed_stub = write_stub_adb(
            &dir("installed"),
            &format!(
                "printf '%s\\n' \"$*\" >> \"{}\"\nprintf 'package:/data/app/com.anthropic.claude/base.apk\\n'\nexit 0",
                installed_log.display()
            ),
        );
        let client = AdbClient::new("emu-1").with_adb_path(installed_stub.display().to_string());
        assert!(client
            .is_package_installed("com.anthropic.claude")
            .expect("installed check"));
        let logged = std::fs::read_to_string(&installed_log).expect("read log");
        assert!(logged.contains("-s emu-1 shell pm path com.anthropic.claude"));

        let missing_stub = write_stub_adb(&dir("missing"), "exit 1");
        let missing_client =
            AdbClient::new("emu-1").with_adb_path(missing_stub.display().to_string());
        assert!(!missing_client
            .is_package_installed("com.anthropic.claude")
            .expect("missing exit 1 should be false"));

        let err_stub = write_stub_adb(&dir("err"), "printf 'error: device offline\\n' >&2\nexit 1");
        let err_client = AdbClient::new("emu-1").with_adb_path(err_stub.display().to_string());
        assert!(matches!(
            err_client.is_package_installed("com.anthropic.claude"),
            Err(AdbError::CommandFailed { .. })
        ));

        let info_log = tmp.path().join("info.log");
        let info_stub = write_stub_adb(
            &dir("info"),
            &format!(
                "printf '%s\\n' \"$*\" >> \"{}\"\nprintf 'Starting: Intent\\n'\nexit 0",
                info_log.display()
            ),
        );
        let info_client = AdbClient::new("emu-1").with_adb_path(info_stub.display().to_string());
        info_client
            .open_app_info("com.anthropic.claude")
            .expect("open app info");
        let info_logged = std::fs::read_to_string(&info_log).expect("read info log");
        assert!(info_logged.contains(
            "am start -W -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:com.anthropic.claude"
        ));

        let uninstall_log = tmp.path().join("uninstall.log");
        let uninstall_stub = write_stub_adb(
            &dir("uninstall"),
            &format!(
                "printf '%s\\n' \"$*\" >> \"{}\"\nif [ \"$3\" = \"uninstall\" ]; then\n  printf 'Failure [DELETE_FAILED_INTERNAL_ERROR]\\n'\n  exit 1\nfi\nprintf 'Success\\n'\nexit 0",
                uninstall_log.display()
            ),
        );
        let uninstall_client =
            AdbClient::new("emu-1").with_adb_path(uninstall_stub.display().to_string());
        uninstall_client
            .uninstall_package("com.anthropic.claude")
            .expect("fallback pm uninstall --user 0 succeeds");
        let uninstall_logged = std::fs::read_to_string(&uninstall_log).expect("read uninstall log");
        assert!(uninstall_logged.contains("-s emu-1 uninstall com.anthropic.claude"));
        assert!(
            uninstall_logged.contains("-s emu-1 shell pm uninstall --user 0 com.anthropic.claude")
        );
    }

    #[cfg(unix)]
    #[test]
    fn swipe_waypoints_dispatches_planned_sleep_delays_and_falls_back_on_exit_42() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let dir = |name: &str| {
            let p = tmp.path().join(name);
            std::fs::create_dir_all(&p).expect("create stub dir");
            p
        };

        let waypoints = [
            crate::humanize::SwipeWaypoint {
                point: crate::interact::Point { x: 100, y: 800 },
                at_ms: 0,
            },
            crate::humanize::SwipeWaypoint {
                point: crate::interact::Point { x: 112, y: 500 },
                at_ms: 65,
            },
            crate::humanize::SwipeWaypoint {
                point: crate::interact::Point { x: 100, y: 200 },
                at_ms: 190,
            },
        ];

        let ok_log = tmp.path().join("ok.log");
        let ok_stub = write_stub_adb(
            &dir("ok"),
            &format!("printf '%s\\n' \"$*\" >> \"{}\"\nexit 0", ok_log.display()),
        );
        let ok_client = AdbClient::new("emu-1").with_adb_path(ok_stub.display().to_string());
        assert!(ok_client
            .swipe_waypoints(&waypoints, 200)
            .expect("motionevent succeeds"));
        let ok_logged = std::fs::read_to_string(&ok_log).expect("read ok log");
        assert!(ok_logged.contains("input motionevent DOWN 100 800"));
        assert!(
            ok_logged.contains("sleep 0.065 2>/dev/null || true; input motionevent MOVE 112 500")
        );
        assert!(
            ok_logged.contains("sleep 0.125 2>/dev/null || true; fi; input motionevent UP 100 200")
        );

        let fallback_log = tmp.path().join("fallback.log");
        let fallback_stub = write_stub_adb(
            &dir("fallback"),
            &format!(
                "printf '%s\\n' \"$*\" >> \"{}\"\nif [ \"$4\" = \"input\" ] && [ \"$5\" = \"swipe\" ]; then\n  exit 0\nfi\nexit 42",
                fallback_log.display()
            ),
        );
        let fallback_client =
            AdbClient::new("emu-1").with_adb_path(fallback_stub.display().to_string());
        assert!(!fallback_client
            .swipe_waypoints(&waypoints, 200)
            .expect("exit 42 falls back to input swipe"));
        let fallback_logged = std::fs::read_to_string(&fallback_log).expect("read fallback log");
        assert!(fallback_logged.contains("-s emu-1 shell input swipe 100 800 100 200 200"));
    }

    #[test]
    fn media_session_dispatch_maps_all_seven_media_keys_and_ignores_non_media() {
        let cases = [
            ("play_pause", PressKey::MediaPlayPause, 85, "play-pause"),
            ("media_play", PressKey::MediaPlay, 126, "play"),
            ("media_pause", PressKey::MediaPause, 127, "pause"),
            ("media_next", PressKey::MediaNext, 87, "next"),
            ("media_prev", PressKey::MediaPrevious, 88, "previous"),
            ("rewind", PressKey::MediaRewind, 89, "rewind"),
            (
                "fast_forward",
                PressKey::MediaFastForward,
                90,
                "fast-forward",
            ),
        ];
        for (name, press_key, expected_code, expected_cmd) in cases {
            assert_eq!(android_keycode_for_name(name), Some(expected_code));
            assert_eq!(android_keycode_for_press_key(press_key), expected_code);
            assert_eq!(
                android_media_session_dispatch_cmd(expected_code),
                Some(expected_cmd)
            );
            assert_eq!(
                android_media_session_dispatch_cmd_for_press_key(press_key),
                Some(expected_cmd)
            );
        }

        for non_media_code in [
            KEYCODE_HOME,
            KEYCODE_BACK,
            KEYCODE_ENTER,
            KEYCODE_DEL,
            KEYCODE_TAB,
            KEYCODE_ESCAPE,
            KEYCODE_VOLUME_UP,
            KEYCODE_POWER,
        ] {
            assert_eq!(android_media_session_dispatch_cmd(non_media_code), None);
        }
        for non_media_key in [
            PressKey::Enter,
            PressKey::Backspace,
            PressKey::Tab,
            PressKey::Escape,
            PressKey::ArrowUp,
            PressKey::Menu,
        ] {
            assert_eq!(
                android_media_session_dispatch_cmd_for_press_key(non_media_key),
                None
            );
        }

        assert!(!media_session_dispatch_failed("", ""));
        assert!(!media_session_dispatch_failed(
            "Dispatching media key KeyEvent { action=ACTION_DOWN, keyCode=KEYCODE_MEDIA_PAUSE }\n",
            "",
        ));
        for err_text in [
            "cmd: Failure calling service media_session: Broken pipe (-32)\n",
            "cmd: Can't find service: media_session\n",
            "Unknown command: dispatch\n",
            "No shell command implementation.\n",
            "Error: unknown key\n",
            "java.lang.SecurityException: denied\n",
            "Exception occurred while executing 'dispatch':\n",
            "usage: media_session [subcommand]\n",
            "/system/bin/sh: cmd: not found\n",
        ] {
            assert!(
                media_session_dispatch_failed(err_text, ""),
                "stdout error must be detected: {err_text:?}"
            );
            assert!(
                media_session_dispatch_failed("", err_text),
                "stderr error must be detected: {err_text:?}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn media_keyevent_prefers_cmd_media_session_dispatch_without_input_keyevent() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("media-ok.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
printf 'Dispatching media key KeyEvent {{ action=ACTION_DOWN, keyCode=KEYCODE_MEDIA_PAUSE }}\n'
exit 0"#,
                log.display()
            ),
        );
        let client = AdbClient::new("emu-1").with_adb_path(stub.display().to_string());

        let expected = [
            (KEYCODE_MEDIA_PLAY_PAUSE, "play-pause"),
            (KEYCODE_MEDIA_PLAY, "play"),
            (KEYCODE_MEDIA_PAUSE, "pause"),
            (KEYCODE_MEDIA_NEXT, "next"),
            (KEYCODE_MEDIA_PREVIOUS, "previous"),
            (KEYCODE_MEDIA_REWIND, "rewind"),
            (KEYCODE_MEDIA_FAST_FORWARD, "fast-forward"),
        ];
        for (code, _) in expected {
            client
                .keyevent(code)
                .expect("media_session dispatch succeeds");
        }

        let logged = std::fs::read_to_string(&log).expect("read media log");
        let lines: Vec<&str> = logged.lines().collect();
        assert_eq!(lines.len(), expected.len(), "logged calls: {logged}");
        for ((_, cmd), line) in expected.iter().zip(lines.iter()) {
            assert_eq!(
                *line,
                format!("-s emu-1 shell cmd media_session dispatch {cmd}")
            );
        }
        assert!(
            !logged.contains("input keyevent"),
            "must not call input keyevent when media_session dispatch succeeds: {logged}"
        );
    }

    #[cfg(unix)]
    #[test]
    fn media_keyevent_falls_back_to_input_keyevent_on_service_or_shell_errors() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let failure_cases = [
            (
                "failure-calling-service",
                "printf 'cmd: Failure calling service media_session: Broken pipe (-32)\\n'; exit 0",
            ),
            (
                "cant-find-service",
                "printf 'cmd: Can'\"'\"'t find service: media_session\\n' >&2; exit 0",
            ),
            (
                "unknown-command",
                "printf 'Unknown command: dispatch\\n'; exit 0",
            ),
            (
                "no-shell-command",
                "printf 'No shell command implementation.\\n'; exit 0",
            ),
            ("error-word", "printf 'Error: unknown key\\n'; exit 0"),
            (
                "security-exception",
                "printf 'java.lang.SecurityException: denied\\n' >&2; exit 0",
            ),
            ("nonzero-silent", "exit 1"),
        ];

        for (name, fail_snippet) in failure_cases {
            let dir = tmp.path().join(name);
            std::fs::create_dir_all(&dir).expect("create case dir");
            let log = dir.join("calls.log");
            let stub = write_stub_adb(
                &dir,
                &format!(
                    r#"printf '%s\n' "$*" >> "{}"
if [ "$4" = "cmd" ] && [ "$5" = "media_session" ]; then
  {fail_snippet}
fi
exit 0"#,
                    log.display()
                ),
            );
            let client = AdbClient::new("emu-1").with_adb_path(stub.display().to_string());
            client
                .keyevent(KEYCODE_MEDIA_PAUSE)
                .expect("fallback to input keyevent succeeds");

            let logged = std::fs::read_to_string(&log).expect("read fallback log");
            let lines: Vec<&str> = logged.lines().collect();
            assert_eq!(
                lines,
                vec![
                    "-s emu-1 shell cmd media_session dispatch pause",
                    "-s emu-1 shell input keyevent 127",
                ],
                "case {name}: {logged}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn non_media_keyevent_goes_straight_to_input_keyevent() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("non-media.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!("printf '%s\\n' \"$*\" >> \"{}\"\nexit 0", log.display()),
        );
        let client = AdbClient::new("emu-1").with_adb_path(stub.display().to_string());

        for code in [KEYCODE_HOME, KEYCODE_BACK, KEYCODE_ENTER, KEYCODE_VOLUME_UP] {
            client.keyevent(code).expect("non-media keyevent succeeds");
        }

        let logged = std::fs::read_to_string(&log).expect("read non-media log");
        let lines: Vec<&str> = logged.lines().collect();
        assert_eq!(
            lines,
            vec![
                "-s emu-1 shell input keyevent 3",
                "-s emu-1 shell input keyevent 4",
                "-s emu-1 shell input keyevent 66",
                "-s emu-1 shell input keyevent 24",
            ]
        );
        assert!(!logged.contains("media_session"), "{logged}");
    }

    #[test]
    fn mdns_tls_serial_matching_handles_legacy_random_suffix_trailing_dot_and_mismatches() {
        assert!(mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A._adb-tls-connect._tcp.",
            "R52W123456A"
        ));
        assert!(mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A-aB3dEf._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A-aB3dEf._adb-tls-connect._tcp.",
            "R52W123456A"
        ));
        assert!(mdns_tls_serial_matches_hardware_serial(
            "adb-r52w123456a-ab3def._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(mdns_tls_serial_matches_hardware_serial(
            "adb-0123-4567-k9x2Lm._adb-tls-connect._tcp",
            "0123-4567"
        ));

        assert!(!mdns_tls_serial_matches_hardware_serial(
            "adb-R52W999999B._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(!mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A0._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(!mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A-._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(!mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A-foo-bar._adb-tls-connect._tcp",
            "R52W123456A"
        ));
        assert!(!mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A._adb-tls-connect._tcp",
            ""
        ));
        assert!(!mdns_tls_serial_matches_hardware_serial(
            "adb-R52W123456A._adb-tls-connect._tcp",
            "unknown"
        ));
        assert!(!mdns_tls_serial_matches_hardware_serial(
            "192.168.1.50:41235",
            "R52W123456A"
        ));
    }

    #[test]
    fn deduplicate_wireless_adb_devices_collapses_same_serial_and_keeps_distinct_same_model() {
        let same_legacy = parse_adb_devices(
            "\
List of devices attached
192.168.1.50:41235                     device product:gta9p model:SM_X115 device:gta9p transport_id:1
adb-R52W123456A._adb-tls-connect._tcp  device product:gta9p model:SM_X115 device:gta9p transport_id:2
",
        );
        let mut probed = Vec::new();
        let deduped = deduplicate_wireless_adb_devices(same_legacy, |serial| {
            probed.push(serial.to_string());
            Some("R52W123456A".to_string())
        });
        assert_eq!(probed, vec!["192.168.1.50:41235"]);
        assert_eq!(deduped.len(), 1);
        assert_eq!(deduped[0].serial, "192.168.1.50:41235");

        let mdns_first_with_rand = parse_adb_devices(
            "\
List of devices attached
adb-R52W123456A-aB3dEf._adb-tls-connect._tcp.  device product:gta9p model:SM_X115 device:gta9p transport_id:1
192.168.1.50:41235                             device transport_id:2
",
        );
        let mut probed_rand = Vec::new();
        let deduped_rand = deduplicate_wireless_adb_devices(mdns_first_with_rand, |serial| {
            probed_rand.push(serial.to_string());
            Some("R52W123456A".to_string())
        });
        assert_eq!(probed_rand, vec!["192.168.1.50:41235"]);
        assert_eq!(deduped_rand.len(), 1);
        assert_eq!(deduped_rand[0].serial, "192.168.1.50:41235");
        assert_eq!(deduped_rand[0].model.as_deref(), Some("SM_X115"));
        assert_eq!(deduped_rand[0].product.as_deref(), Some("gta9p"));
        assert_eq!(deduped_rand[0].device.as_deref(), Some("gta9p"));

        let distinct_same_model = parse_adb_devices(
            "\
List of devices attached
192.168.1.50:41235                             device product:gta9p model:SM_X115 device:gta9p transport_id:1
adb-R52W999999B-xY7zQr._adb-tls-connect._tcp   device product:gta9p model:SM_X115 device:gta9p transport_id:2
",
        );
        let distinct_out = deduplicate_wireless_adb_devices(distinct_same_model, |_| {
            Some("R52W123456A".to_string())
        });
        assert_eq!(distinct_out.len(), 2);
        assert_eq!(distinct_out[0].serial, "192.168.1.50:41235");
        assert_eq!(
            distinct_out[1].serial,
            "adb-R52W999999B-xY7zQr._adb-tls-connect._tcp"
        );

        let common_cases = [
            "R52W123456A device model:SM_X115 transport_id:1\nR52W999999B device model:SM_X115 transport_id:2\n",
            "192.168.1.50:41235 device model:SM_X115 transport_id:1\n192.168.1.51:41235 device model:SM_X115 transport_id:2\n",
            "adb-R52W123._adb-tls-connect._tcp device model:SM_X115 transport_id:1\nadb-R52W999._adb-tls-connect._tcp device model:SM_X115 transport_id:2\n",
            "192.168.1.50:41235 device model:Pixel_9 transport_id:1\nadb-R52W123._adb-tls-connect._tcp device model:SM_X115 transport_id:2\n",
        ];
        for raw in common_cases {
            let parsed = parse_adb_devices(raw);
            let mut probe_calls = 0usize;
            let result = deduplicate_wireless_adb_devices(parsed, |_| {
                probe_calls += 1;
                Some("R52W123".to_string())
            });
            assert_eq!(probe_calls, 0, "unexpected probe for:\n{raw}");
            assert_eq!(result.len(), 2);
        }

        let probe_failed = parse_adb_devices(
            "192.168.1.50:41235 device model:SM_X115\nadb-R52W123456A._adb-tls-connect._tcp device model:SM_X115\n",
        );
        let kept_both = deduplicate_wireless_adb_devices(probe_failed, |_| None);
        assert_eq!(kept_both.len(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn list_devices_detailed_deduplicates_wireless_ip_and_mdns_for_same_serial() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let log = tmp.path().join("dedup-calls.log");
        let stub = write_stub_adb(
            tmp.path(),
            &format!(
                r#"printf '%s\n' "$*" >> "{}"
if [ "$1" = "devices" ]; then
  printf 'List of devices attached\n192.168.1.50:41235\tdevice product:gta9p model:SM_X115 device:gta9p transport_id:1\nadb-R52W123456A-aB3dEf._adb-tls-connect._tcp\tdevice product:gta9p model:SM_X115 device:gta9p transport_id:2\n'
  exit 0
fi
if [ "$1" = "-s" ] && [ "$2" = "192.168.1.50:41235" ] && [ "$3" = "shell" ] && [ "$4" = "getprop" ] && [ "$5" = "ro.serialno" ]; then
  printf 'R52W123456A\n'
  exit 0
fi
if [ "$1" = "-s" ] && [ "$2" = "192.168.1.50:41235" ] && [ "$3" = "shell" ]; then
  printf 'ch=tablet\nmf=samsung\nmd=SM-X115\n'
  exit 0
fi
exit 1"#,
                log.display()
            ),
        );

        let client = AdbClient::global().with_adb_path(stub.display().to_string());

        let raw = client.list_devices().expect("raw list");
        assert_eq!(raw.len(), 2);
        let raw_calls = std::fs::read_to_string(&log).expect("read raw log");
        assert_eq!(raw_calls.lines().count(), 1);
        std::fs::write(&log, "").expect("clear log");

        let detailed = client.list_devices_detailed().expect("detailed list");
        assert_eq!(detailed.len(), 1);
        assert_eq!(detailed[0].serial, "192.168.1.50:41235");
        assert_eq!(detailed[0].form_factor, Some(FormFactor::Tablet));
        assert_eq!(detailed[0].device_os, Some(DeviceOs::Android));

        let detailed_calls = std::fs::read_to_string(&log).expect("read detailed log");
        let lines: Vec<&str> = detailed_calls.lines().collect();
        assert_eq!(
            lines.len(),
            3,
            "expected 1 devices -l + 1 ro.serialno + 1 form-factor probe: {lines:?}"
        );
        assert!(!lines
            .iter()
            .any(|l| l.contains("adb-R52W123456A-aB3dEf._adb-tls-connect._tcp")));
    }

    #[test]
    fn parses_wsl2_adb_exe_crlf_and_bom_output() {
        let crlf_devices = concat!(
            "\u{feff}* daemon not running; starting now at tcp:5037\r\n",
            "* daemon started successfully\r\n",
            "List of devices attached\r\n",
            "emulator-5554          device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64xa transport_id:1\r\n",
            "\r\n",
        );
        let devices = parse_adb_devices(crlf_devices);
        assert_eq!(devices.len(), 1);
        assert_eq!(devices[0].serial, "emulator-5554");
        assert_eq!(devices[0].state, AdbDeviceState::Device);
        assert_eq!(devices[0].connection, AdbConnection::Emulator);
        assert_eq!(devices[0].model.as_deref(), Some("sdk_gphone64_x86_64"));
        assert_eq!(devices[0].transport_id.as_deref(), Some("1"));

        let bom_header_only = "\u{feff}List of devices attached\r\n\r\n";
        assert!(parse_adb_devices(bom_header_only).is_empty());

        let probe_crlf = "ch=emulator\r\nmf=Google\r\nmd=sdk_gphone64_x86_64\r\nfeature:android.hardware.faketouch\r\n";
        assert_eq!(
            parse_android_form_factor_probe(probe_crlf),
            Some((FormFactor::Phone, DeviceOs::Android))
        );
        assert_eq!(parse_android_sdk_level("35\r\n"), Some(35));
        assert_eq!(
            parse_wm_size("Physical size: 1080x2400\r\n"),
            Some(ScreenSize::new(1080, 2400))
        );
        assert!(parse_pm_path_installed(
            "package:/data/app/com.resy.android/base.apk\r\n"
        ));
        assert_eq!(
            parse_resolved_launcher_activity(
                "priority=0 preferredOrder=0\r\ncom.resy.android/.MainActivity\r\n",
                "com.resy.android"
            )
            .as_deref(),
            Some(".MainActivity")
        );
    }

    #[cfg(unix)]
    fn write_named_stub(
        dir: &std::path::Path,
        file_name: &str,
        script_body: &str,
    ) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        std::fs::create_dir_all(dir).expect("create stub dir");
        let path = dir.join(file_name);
        let full = format!("#!/bin/sh\n{script_body}\n");
        let _guard = STUB_ADB_EXEC_LOCK
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        std::fs::write(&path, full).expect("write named stub");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
            .expect("chmod named stub");
        path
    }

    #[cfg(unix)]
    #[test]
    fn resolves_adb_exe_from_wsl2_path_and_windows_user_sdk() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mnt_root = tmp.path().join("mnt");
        let empty_bin = tmp.path().join("empty-bin");
        std::fs::create_dir_all(&empty_bin).expect("empty bin");

        assert!(find_adb_executable_with_roots(
            Some(empty_bin.as_os_str()),
            None,
            None,
            &[],
            &mnt_root,
        )
        .is_none());

        let win_apps = mnt_root
            .join("c")
            .join("Users")
            .join("alice")
            .join("AppData")
            .join("Local")
            .join("Microsoft")
            .join("WindowsApps");
        std::fs::create_dir_all(&win_apps).expect("win apps");
        let win_sdk_pt = mnt_root
            .join("c")
            .join("Users")
            .join("alice")
            .join("AppData")
            .join("Local")
            .join("Android")
            .join("Sdk")
            .join("platform-tools");
        let win_sdk_adb = write_named_stub(
            &win_sdk_pt,
            "adb.exe",
            r"printf 'List of devices attached\r\nemulator-5554\tdevice model:sdk_gphone64_x86_64 transport_id:1\r\n\r\n'",
        );
        let wsl_path = std::env::join_paths([&empty_bin, &win_apps]).expect("join paths");
        let (resolved_wsl_sdk, is_primary) =
            find_adb_executable_with_roots(Some(wsl_path.as_os_str()), None, None, &[], &mnt_root)
                .expect("find wsl sdk adb.exe");
        assert!(!is_primary);
        assert_eq!(resolved_wsl_sdk, win_sdk_adb);

        let devs = AdbClient::global()
            .with_adb_path(resolved_wsl_sdk.display().to_string())
            .list_devices()
            .expect("list devices via CRLF adb.exe stub");
        assert_eq!(devs.len(), 1);
        assert_eq!(devs[0].serial, "emulator-5554");
        assert_eq!(devs[0].state, AdbDeviceState::Device);

        let path_exe_dir = tmp.path().join("path-exe");
        let path_adb_exe = write_named_stub(&path_exe_dir, "adb.exe", "exit 0");
        let path_with_exe =
            std::env::join_paths([&path_exe_dir, &win_apps]).expect("join exe paths");
        let (resolved_exe, is_primary_exe) = find_adb_executable_with_roots(
            Some(path_with_exe.as_os_str()),
            None,
            None,
            &[],
            &mnt_root,
        )
        .expect("find path adb.exe");
        assert!(!is_primary_exe);
        assert_eq!(resolved_exe, path_adb_exe);

        let native_dir = tmp.path().join("native-bin");
        let native_adb = write_named_stub(&native_dir, "adb", "exit 0");
        let path_with_native =
            std::env::join_paths([&native_dir, &path_exe_dir, &win_apps]).expect("join native");
        let (resolved_native, is_primary_native) = find_adb_executable_with_roots(
            Some(path_with_native.as_os_str()),
            None,
            None,
            &[],
            &mnt_root,
        )
        .expect("find native adb");
        assert!(is_primary_native);
        assert_eq!(resolved_native, native_adb);
    }

    #[cfg(unix)]
    #[test]
    fn resolves_adb_precedence_env_vars_os_defaults_and_empty_path() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mnt_root = tmp.path().join("mnt");
        let empty_bin = tmp.path().join("empty-bin");
        std::fs::create_dir_all(&empty_bin).expect("empty bin");

        let home_dir = tmp.path().join("home");
        let mac_sdk = default_android_sdk_roots_for_os(HostOs::MacOs, Some(&home_dir), None);
        assert_eq!(mac_sdk, vec![home_dir.join("Library/Android/sdk")]);

        let linux_sdk = default_android_sdk_roots_for_os(HostOs::Linux, Some(&home_dir), None);
        assert_eq!(linux_sdk, vec![home_dir.join("Android/Sdk")]);

        let local_app_data = tmp.path().join("localappdata");
        let win_sdk =
            default_android_sdk_roots_for_os(HostOs::Windows, None, Some(&local_app_data));
        assert_eq!(win_sdk, vec![local_app_data.join("Android/Sdk")]);

        assert!(default_android_sdk_roots_for_os(
            HostOs::Linux,
            Some(std::path::Path::new("")),
            None
        )
        .is_empty());

        let default_adb = write_named_stub(&linux_sdk[0].join("platform-tools"), "adb", "exit 0");
        let (found_default, on_path) =
            find_adb_executable_with_roots(None, None, None, &linux_sdk, &mnt_root)
                .expect("find default SDK adb when PATH is unset");
        assert!(!on_path);
        assert_eq!(found_default, default_adb);

        let (found_empty_path, on_path_empty) = find_adb_executable_with_roots(
            Some(std::ffi::OsStr::new("")),
            None,
            None,
            &linux_sdk,
            &mnt_root,
        )
        .expect("find default SDK adb when PATH is empty");
        assert!(!on_path_empty);
        assert_eq!(found_empty_path, default_adb);

        let sdk_root_dir = tmp.path().join("sdk-root");
        let sdk_root_adb = write_named_stub(&sdk_root_dir.join("platform-tools"), "adb", "exit 0");
        let (found_sdk_root, on_path_sdk_root) = find_adb_executable_with_roots(
            Some(empty_bin.as_os_str()),
            Some(std::path::Path::new("")),
            Some(&sdk_root_dir),
            &linux_sdk,
            &mnt_root,
        )
        .expect("ANDROID_SDK_ROOT beats OS default and skips empty ANDROID_HOME");
        assert!(!on_path_sdk_root);
        assert_eq!(found_sdk_root, sdk_root_adb);

        let android_home_dir = tmp.path().join("android-home");
        let android_home_adb =
            write_named_stub(&android_home_dir.join("platform-tools"), "adb", "exit 0");
        let (found_home, on_path_home) = find_adb_executable_with_roots(
            None,
            Some(&android_home_dir),
            Some(&sdk_root_dir),
            &linux_sdk,
            &mnt_root,
        )
        .expect("ANDROID_HOME beats ANDROID_SDK_ROOT even with unset PATH");
        assert!(!on_path_home);
        assert_eq!(found_home, android_home_adb);

        let path_dir = tmp.path().join("path-bin");
        let path_adb = write_named_stub(&path_dir, "adb", "exit 0");
        let (found_path, on_path_flag) = find_adb_executable_with_roots(
            Some(path_dir.as_os_str()),
            Some(&android_home_dir),
            Some(&sdk_root_dir),
            &linux_sdk,
            &mnt_root,
        )
        .expect("PATH beats ANDROID_HOME");
        assert!(on_path_flag);
        assert_eq!(found_path, path_adb);
    }

    #[cfg(unix)]
    #[test]
    fn key_chord_distinguishes_api_33_rejection_from_minimum_sdk_guard() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let stub = write_stub_adb(
            tmp.path(),
            r#"if [ "$4" = "getprop" ] && [ "$5" = "ro.build.version.sdk" ]; then
  printf "34\n"
  exit 0
fi
if [ "$4" = "input" ] && [ "$5" = "keycombination" ]; then
  printf "Error: Unknown command 'keycombination'\n" >&2
  exit 1
fi
exit 0"#,
        );

        let client = AdbClient::new("emulator-5554").with_adb_path(stub.display().to_string());
        let err = client
            .key_chord(&[KEYCODE_CTRL_LEFT, KEYCODE_A])
            .expect_err("API 34 rejection must surface as command failure");
        let msg = err.to_string();
        assert!(msg.contains("rejected `input keycombination`"), "{msg}");
        assert!(msg.contains("API 34"), "{msg}");
        assert!(!msg.contains("Android 13 (API 33) or newer"), "{msg}");
    }

    #[test]
    fn focused_edit_text_len_matches_android_editable_subclasses_safely() {
        let wrap = |class: &str, text: &str, password: bool| {
            format!(
                r#"<hierarchy rotation="0"><node class="{class}" text="{text}" focused="true" password="{password}" bounds="[0,0][400,100]" /></hierarchy>"#
            )
        };
        assert_eq!(
            focused_edit_text_len(&wrap("android.widget.EditText", "hello", false)),
            Some(5)
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "android.widget.AutoCompleteTextView",
                "Search",
                false
            )),
            Some(6)
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "android.widget.MultiAutoCompleteTextView",
                "tags",
                false
            )),
            Some(4)
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "androidx.appcompat.widget.AppCompatEditText",
                "test",
                false
            )),
            Some(4)
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "androidx.appcompat.widget.AppCompatAutoCompleteTextView",
                "query",
                false
            )),
            Some(5)
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "com.google.android.material.textfield.TextInputEditText",
                "billing",
                false
            )),
            Some(7)
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "androidx.appcompat.widget.SearchView$SearchAutoComplete",
                "maps",
                false
            )),
            Some(4)
        );

        // Non-editable wrappers under textfield package and buttons must return None.
        assert_eq!(
            focused_edit_text_len(&wrap(
                "com.google.android.material.textfield.TextInputLayout",
                "",
                false
            )),
            None
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "com.google.android.material.textfield.StartCompoundLayout",
                "",
                false
            )),
            None
        );
        assert_eq!(
            focused_edit_text_len(&wrap(
                "com.google.android.material.textfield.CheckableImageButton",
                "",
                false
            )),
            None
        );
        assert_eq!(
            focused_edit_text_len(&wrap("android.widget.Button", "Submit", false)),
            None
        );
        assert_eq!(
            focused_edit_text_len(&wrap("android.widget.AutoCompleteTextView", "secret", true)),
            None
        );
        assert_eq!(
            focused_edit_text_len(&wrap("android.widget.EditText", "a&#10;b", false)),
            None
        );

        // Outer focused editable/container must not shadow the inner focused input.
        let nested = r#"<hierarchy rotation="0"><node class="com.google.android.material.textfield.TextInputLayout" text="" focused="true" bounds="[0,0][400,120]"><node class="android.widget.EditText" text="outer" focused="true" bounds="[0,0][400,120]"><node class="com.google.android.material.textfield.TextInputEditText" text="inner!" focused="true" bounds="[0,0][400,120]" /></node></node></hierarchy>"#;
        assert_eq!(focused_edit_text_len(nested), Some(6));
    }

    #[test]
    fn windows_adb_prestart_helpers_guard_paths_ports_and_flags() {
        fn args<'a>(items: &[&'a str]) -> Vec<&'a OsStr> {
            items.iter().map(|s| OsStr::new(*s)).collect()
        }

        assert!(is_adb_executable_path(OsStr::new("adb")));
        assert!(is_adb_executable_path(OsStr::new("adb.exe")));
        assert!(is_adb_executable_path(OsStr::new(
            r"C:\Users\dev\AppData\Local\Android\Sdk\platform-tools\ADB.EXE"
        )));
        assert!(!is_adb_executable_path(OsStr::new("stub-adb.cmd")));
        assert!(!is_adb_executable_path(OsStr::new("adb.cmd")));
        assert!(!is_adb_executable_path(OsStr::new("adb-wrapper.exe")));

        assert_eq!(
            local_adb_server_addr(None, None),
            Some(SocketAddr::from(([127, 0, 0, 1], 5037)))
        );
        assert_eq!(
            local_adb_server_addr(Some("5038"), None),
            Some(SocketAddr::from(([127, 0, 0, 1], 5038)))
        );
        assert_eq!(local_adb_server_addr(Some("0"), None), None);
        assert_eq!(local_adb_server_addr(Some("not-a-port"), None), None);
        assert_eq!(
            local_adb_server_addr(Some("5038"), Some("tcp:127.0.0.1:5040")),
            Some(SocketAddr::from(([127, 0, 0, 1], 5040)))
        );
        assert_eq!(
            local_adb_server_addr(None, Some("tcp:localhost:5041")),
            Some(SocketAddr::from(([127, 0, 0, 1], 5041)))
        );
        assert_eq!(local_adb_server_addr(None, Some("tcp:10.0.0.2:5037")), None);
        assert_eq!(
            local_adb_server_addr(None, Some("localfilesystem:/tmp/adb")),
            None
        );

        assert!(should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["devices", "-l"])
        ));
        assert!(should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["-s", "SERIAL123", "shell", "echo", "hi"])
        ));
        assert!(!should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["version"])
        ));
        assert!(!should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["kill-server"])
        ));
        assert!(!should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["-P", "5040", "devices"])
        ));
        assert!(!should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["-H", "192.168.1.5", "devices"])
        ));
        assert!(!should_prestart_adb_server(
            OsStr::new("adb.exe"),
            args(&["-L", "tcp:127.0.0.1:5040", "devices"])
        ));
        assert!(!should_prestart_adb_server(
            OsStr::new("stub-adb.cmd"),
            args(&["devices", "-l"])
        ));
    }
}
