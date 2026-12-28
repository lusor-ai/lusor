//! Android Debug Bridge (`adb`) parsers and fixed-argument command wrappers.
//!
//! Supports Android phones connected over Wi-Fi (`adb connect` and Wireless
//! Debugging), USB `adb`, and Android Emulators. All command invocations pass
//! fixed argument arrays to `std::process::Command` with bounded timeouts and
//! guaranteed child reaping.

use std::collections::HashSet;
use std::fmt;
use std::io::Read;
use std::process::{Command, Output, Stdio};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

use lusor_format::{format_elements, FormatOptions, FormatResult, PressKey, StructuredNode};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::uiautomator::{parse_uiautomator_hierarchy, ScreenSize};

const START_ADB_HINT: &str = "Start the adb server (adb start-server) and reconnect your Android phone over Wi-Fi (adb connect or Wireless Debugging), USB, or an Android Emulator.";
const DEFAULT_ADB_TIMEOUT: Duration = Duration::from_secs(20);
const FORM_FACTOR_PROBE_TIMEOUT: Duration = Duration::from_secs(2);
const FORM_FACTOR_PROBE_CMD: &str = r#"echo "ch=$(getprop ro.build.characteristics)"; echo "mf=$(getprop ro.product.manufacturer)"; echo "md=$(getprop ro.product.model)"; pm list features 2>/dev/null"#;
const MAX_ADB_OUTPUT_BYTES: u64 = 16 * 1024 * 1024;
const CLEAR_FALLBACK_DEL_COUNT: usize = 200;
const MAX_URL_CHARS: usize = 4_096;
const DEFAULT_SWIPE_AMOUNT: f32 = 0.55;
const DEFAULT_SWIPE_DURATION_MS: u32 = 300;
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
const KEYCODE_A: u32 = 29;
const KEYCODE_V: u32 = 50;
const KEYCODE_CTRL_LEFT: u32 = 113;
const KEYCODE_MOVE_END: u32 = 123;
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

/// Validates user-supplied text before sending any tap, clear, or text action to Android.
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

/// Classifies an `adb` serial into emulator, Wi-Fi, or USB transport.
#[must_use]
pub fn classify_adb_connection(serial: &str) -> AdbConnection {
    if serial.starts_with("emulator-") {
        return AdbConnection::Emulator;
    }
    if serial.contains("_adb-tls-connect._tcp") {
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
        let trimmed = line.trim();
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
    if has_feature("android.hardware.sensor.hinge_angle") || has_char("foldable") {
        return (FormFactor::Foldable, DeviceOs::Android);
    }
    if has_char("tablet") {
        return (FormFactor::Tablet, DeviceOs::Android);
    }
    (FormFactor::Phone, DeviceOs::Android)
}

/// Parses stdout from the single bounded Android form-factor discovery shell probe.
///
/// Returns `None` when the output contains none of the expected `ch=`/`mf=`/`md=`/`feature:`
/// markers (for example when the shell command failed or returned unrelated text).
#[must_use]
pub fn parse_android_form_factor_probe(stdout: &str) -> Option<(FormFactor, DeviceOs)> {
    let mut saw_marker = false;
    let mut characteristics = "";
    let mut manufacturer = "";
    let mut model = "";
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
        } else if let Some(feat) = trimmed.strip_prefix("feature:") {
            saw_marker = true;
            let feat = feat.trim();
            if !feat.is_empty() {
                features.push(feat);
            }
        }
    }

    if !saw_marker {
        return None;
    }
    Some(classify_android_form_factor(
        characteristics,
        manufacturer,
        model,
        &features,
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

/// Parses stdout from `adb shell wm size`, preferring `Override size` over `Physical size`.
#[must_use]
pub fn parse_wm_size(stdout: &str) -> Option<ScreenSize> {
    parse_wm_size_prefix(stdout, "Override size:")
        .or_else(|| parse_wm_size_prefix(stdout, "Physical size:"))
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

/// Encodes one ASCII line into `adb shell input text` argument chunks.
///
/// Splits literal `%s` sequences across separate calls because Android's
/// `input text` interprets `%s` as a space.
#[must_use]
pub fn encode_adb_text_args(text: &str) -> Vec<String> {
    let parts: Vec<&str> = text.split("%s").collect();
    parts
        .iter()
        .enumerate()
        .map(|(idx, part)| {
            let mut combined = String::new();
            if idx > 0 {
                combined.push('s');
            }
            combined.push_str(part);
            if idx + 1 < parts.len() {
                combined.push('%');
            }
            encode_adb_chunk(&combined)
        })
        .collect()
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
        "contacts" => Some("com.google.android.contacts"),
        "camera" => Some("com.android.camera2"),
        "clock" => Some("com.google.android.deskclock"),
        "calendar" => Some("com.google.android.calendar"),
        "files" => Some("com.google.android.documentsui"),
        "gmail" => Some("com.google.android.gm"),
        "maps" => Some("com.google.android.apps.maps"),
        "photos" => Some("com.google.android.apps.photos"),
        "phone" | "dialer" => Some("com.google.android.dialer"),
        _ => None,
    }
}

/// Parses the resolved `package/activity` line returned by `cmd package resolve-activity --brief`.
#[must_use]
pub fn parse_resolved_launcher_activity(stdout: &str, expected_pkg: &str) -> Option<String> {
    let last = stdout
        .lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty())?;
    let (resolved_pkg, resolved_activity) = last.split_once('/')?;
    if resolved_activity.contains('/') || resolved_pkg != expected_pkg {
        return None;
    }
    validate_activity_name(resolved_activity).ok()?;
    Some(resolved_activity.to_string())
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
        _ => first.to_string(),
    }
}

fn has_android_shell_error(output: &str) -> bool {
    output.contains("monkey aborted")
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

fn run_command_with_timeout(
    cmd: &mut Command,
    label: &str,
    timeout: Duration,
) -> Result<Output, AdbError> {
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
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

/// Fixed-argument wrapper around the local `adb` binary.
#[derive(Debug, Clone)]
pub struct AdbClient {
    adb_path: String,
    serial: Option<String>,
    timeout: Duration,
    sdk_level: OnceLock<Option<u32>>,
}

impl AdbClient {
    /// Creates an `adb` client bound to a specific device serial.
    #[must_use]
    pub fn new(serial: impl Into<String>) -> Self {
        Self {
            adb_path: "adb".to_string(),
            serial: Some(serial.into()),
            timeout: DEFAULT_ADB_TIMEOUT,
            sdk_level: OnceLock::new(),
        }
    }

    /// Creates an `adb` client with no `-s` serial (for host-wide commands like `devices -l`).
    #[must_use]
    pub fn global() -> Self {
        Self {
            adb_path: "adb".to_string(),
            serial: None,
            timeout: DEFAULT_ADB_TIMEOUT,
            sdk_level: OnceLock::new(),
        }
    }

    /// Overrides the `adb` binary path (for testing or custom SDK paths).
    #[must_use]
    pub fn with_adb_path(mut self, adb_path: impl Into<String>) -> Self {
        self.adb_path = adb_path.into();
        self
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
        let mut cmd = Command::new(&self.adb_path);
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
        let mut cmd = Command::new(&self.adb_path);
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

    /// Lists devices reported by `adb devices -l` and classifies each authorized device's
    /// [`FormFactor`] and [`DeviceOs`] via one fast bounded shell probe per device.
    ///
    /// Intended for device discovery (`phone devices`, `phone doctor`), never for hot
    /// tap/action paths.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::NotFound`], [`AdbError::TimedOut`], or [`AdbError::CommandFailed`]
    /// if `adb devices -l` fails.
    pub fn list_devices_detailed(&self) -> Result<Vec<AdbDevice>, AdbError> {
        let mut devices = self.list_devices()?;
        for dev in &mut devices {
            if !dev.state.is_authorized() {
                continue;
            }
            let client = Self::new(dev.serial.clone())
                .with_adb_path(self.adb_path.clone())
                .with_timeout(self.timeout);
            if let Some((form_factor, device_os)) = client.probe_form_factor() {
                dev.form_factor = Some(form_factor);
                dev.device_os = Some(device_os);
            }
        }
        Ok(devices)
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

    /// Dumps the raw Android accessibility hierarchy XML via `uiautomator dump`.
    ///
    /// # Errors
    ///
    /// Returns an error if both `/dev/tty` streaming and fallback file dump fail.
    pub fn dump_ui_xml(&self) -> Result<String, AdbError> {
        let direct = self.run_raw(
            &["exec-out", "uiautomator", "dump", "/dev/tty"],
            "exec-out uiautomator dump",
        )?;
        let direct_text = String::from_utf8_lossy(&direct.stdout);
        if let (Some(start), Some(end)) = (direct_text.find('<'), direct_text.rfind("</hierarchy>"))
        {
            if start < end {
                return Ok(direct_text[start..end + "</hierarchy>".len()].to_string());
            }
        }

        let dump_path = format!("/data/local/tmp/lusor-ui-{}.xml", std::process::id());
        let dump_result = self.run_shell_checked(
            &["uiautomator", "dump", &dump_path],
            "shell uiautomator dump",
        );
        let read_result = match dump_result {
            Ok(_) => self.run_raw(&["exec-out", "cat", &dump_path], "exec-out cat"),
            Err(err) => {
                let _ = self.run_raw(&["shell", "rm", "-f", &dump_path], "shell rm");
                return Err(err);
            }
        };
        let _ = self.run_raw(&["shell", "rm", "-f", &dump_path], "shell rm");

        let cat_out = read_result?;
        let xml = String::from_utf8_lossy(&cat_out.stdout).into_owned();
        if !xml.contains("<hierarchy") {
            return Err(AdbError::Parse(format!(
                "uiautomator dump returned no hierarchy: {}",
                xml.trim().chars().take(200).collect::<String>()
            )));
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

    /// Dispatches one Android `KeyEvent` code via `adb shell input keyevent`.
    ///
    /// # Errors
    ///
    /// Returns an error if `adb` fails.
    pub fn keyevent(&self, keycode: u32) -> Result<(), AdbError> {
        let ks = keycode.to_string();
        self.run_shell_checked(&["input", "keyevent", &ks], "shell input keyevent")?;
        Ok(())
    }

    /// Sends Ctrl plus `keycode` via `input keycombination`. Returns `Ok(false)` when the device
    /// rejects it, as older Android builds without `keycombination` do.
    fn ctrl_combination(&self, keycode: u32) -> Result<bool, AdbError> {
        let ctrl = KEYCODE_CTRL_LEFT.to_string();
        let key = keycode.to_string();
        let out = self.run_raw(
            &["shell", "input", "keycombination", &ctrl, &key],
            "shell input keycombination",
        )?;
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
    /// to `KEYCODE_MOVE_END` plus 200 `KEYCODE_DEL` events.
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
        self.keyevent(KEYCODE_MOVE_END)?;
        let mut del_args = Vec::with_capacity(2 + CLEAR_FALLBACK_DEL_COUNT);
        del_args.push("input");
        del_args.push("keyevent");
        del_args.extend(std::iter::repeat_n("67", CLEAR_FALLBACK_DEL_COUNT));
        self.run_shell_checked(&del_args, "shell input keyevent")?;
        Ok(())
    }

    /// Types text into the focused Android field.
    ///
    /// ASCII lines use `input text`; non-ASCII lines (such as Korean Hangul)
    /// set the clipboard via `cmd clipboard set-text` and paste it with Ctrl+V, falling back to
    /// `KEYCODE_PASTE` when `input keycombination` is unsupported.
    /// If `cmd clipboard` is unsupported (including exit-0 `No shell command implementation.`),
    /// returns an error without pasting stale clipboard contents.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `text` is empty, contains NUL bytes, or exceeds
    /// [`MAX_TEXT_CHARS`], or [`AdbError::CommandFailed`] / [`AdbError::TimedOut`] if `adb` fails.
    pub fn text(&self, text: &str) -> Result<(), AdbError> {
        validate_text(text)?;

        for (idx, line) in text.split('\n').enumerate() {
            let line = line.strip_suffix('\r').unwrap_or(line);
            if idx > 0 {
                self.keyevent(KEYCODE_ENTER)?;
            }
            if line.is_empty() {
                continue;
            }
            if line.is_ascii() {
                for chunk in encode_adb_text_args(line) {
                    let chunk_timeout = self.timeout.saturating_add(Duration::from_millis(
                        (chunk.len() as u64).saturating_mul(50),
                    ));
                    self.run_shell_checked_with_timeout(
                        &["input", "text", &chunk],
                        "shell input text",
                        chunk_timeout,
                    )?;
                }
            } else {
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
                self.paste()?;
            }
        }
        Ok(())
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
    /// [`Self::am_start`], and aliases from [`resolve_android_app_alias`] to [`Self::am_start`].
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
        if let Some(pkg) = resolve_android_app_alias(trimmed) {
            return self.am_start(pkg, None);
        }
        Err(AdbError::InvalidInput(format!(
            "unsupported Android open target '{trimmed}': expected a URL, package name, or common app alias"
        )))
    }

    /// Performs a centered directional swipe scaled by `amount` of the display dimension.
    ///
    /// Reads display dimensions from [`Self::wm_size`], clamps `amount` to `0.1..=0.9`
    /// (default `0.55`), and computes centered start and end points along the swipe axis:
    /// - [`SwipeDirection::Up`] drags from a lower `y` to an upper `y` (scrolls content down).
    /// - [`SwipeDirection::Down`] drags from an upper `y` to a lower `y` (scrolls content up).
    /// - [`SwipeDirection::Left`] drags from a right `x` to a left `x`.
    /// - [`SwipeDirection::Right`] drags from a left `x` to a right `x`.
    ///
    /// # Errors
    ///
    /// Returns [`AdbError::InvalidInput`] if `amount` is not finite, or an [`AdbError`] if
    /// reading display size or dispatching the swipe fails.
    pub fn swipe_direction(
        &self,
        direction: SwipeDirection,
        amount: Option<f32>,
        duration_ms: Option<u32>,
    ) -> Result<(), AdbError> {
        let screen = self.wm_size()?;
        let (x1, y1, x2, y2) = swipe_direction_points(screen, direction, amount)?;
        self.swipe(
            x1,
            y1,
            x2,
            y2,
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
        let mut cmd = Command::new(&self.adb_path);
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
            .with_adb_path(self.adb_path.clone())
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
        let adb_version = match self.adb_version() {
            Ok(version) => Some(version),
            Err(AdbError::NotFound) => return missing_adb_doctor_report(),
            Err(_) => None,
        };

        let devices = match self.list_devices() {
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
                let probe = self.probe_device(dev);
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
    let start_offset = 0.5 - frac / 2.0;
    let end_offset = 0.5 + frac / 2.0;
    let high_y = round_coord(h * start_offset, screen.height);
    let low_y = round_coord(h * end_offset, screen.height);
    let left_x = round_coord(w * start_offset, screen.width);
    let right_x = round_coord(w * end_offset, screen.width);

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
    fn encodes_adb_text_with_spaces_punctuation_and_percent_s() {
        assert_eq!(encode_adb_text_args("hello world"), vec!["hello%sworld"]);
        assert_eq!(encode_adb_text_args("a+b=c"), vec!["a\\+b\\=c"]);
        assert_eq!(encode_adb_text_args("100%safe"), vec!["100\\%", "safe"]);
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
        assert!(validate_text(&"a".repeat(MAX_TEXT_CHARS + 1)).is_err());
        assert!(validate_text(&"a".repeat(MAX_TEXT_CHARS)).is_ok());
    }

    #[cfg(unix)]
    static STUB_ADB_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[cfg(unix)]
    fn write_stub_adb(dir: &std::path::Path, script_body: &str) -> std::path::PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("adb-stub");
        let full = format!("#!/bin/sh\n{script_body}\n");
        std::fs::write(&path, full).expect("write stub");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("chmod");
        path
    }

    #[cfg(unix)]
    #[test]
    fn refuses_hangul_clipboard_when_cmd_reports_no_shell_command_implementation_without_pasting() {
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
    fn clear_focused_fallback_sends_200_del_keyevents() {
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        assert_eq!(lines.len(), 4);
        assert!(lines[0].ends_with("shell getprop ro.build.version.sdk"));
        assert!(lines[1].ends_with("shell input keycombination 113 29"));
        assert!(lines[2].ends_with("shell input keyevent 123"));
        let del_count = lines[3]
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
            resolve_android_app_alias("contacts"),
            Some("com.google.android.contacts")
        );
        assert_eq!(
            resolve_android_app_alias("camera"),
            Some("com.android.camera2")
        );
        assert_eq!(
            resolve_android_app_alias("clock"),
            Some("com.google.android.deskclock")
        );
        assert_eq!(
            resolve_android_app_alias("calendar"),
            Some("com.google.android.calendar")
        );
        assert_eq!(
            resolve_android_app_alias("files"),
            Some("com.google.android.documentsui")
        );
        assert_eq!(
            resolve_android_app_alias("gmail"),
            Some("com.google.android.gm")
        );
        assert_eq!(
            resolve_android_app_alias("maps"),
            Some("com.google.android.apps.maps")
        );
        assert_eq!(
            resolve_android_app_alias("photos"),
            Some("com.google.android.apps.photos")
        );
        assert_eq!(
            resolve_android_app_alias("phone"),
            Some("com.google.android.dialer")
        );
        assert_eq!(
            resolve_android_app_alias("Dialer"),
            Some("com.google.android.dialer")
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
    fn screenshot_uses_exec_out_and_falls_back_with_cleanup() {
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        assert!(swipes[1].ends_with("shell input swipe 540 120 540 2280 450"));
        assert!(swipes[2].ends_with("shell input swipe 594 1200 486 1200 300"));
        assert!(swipes[3].ends_with("shell input swipe 243 1200 837 1200 300"));
    }

    #[cfg(unix)]
    #[test]
    fn doctor_android_handles_missing_adb_and_unauthorized_devices() {
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);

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
    fn times_out_and_reaps_hanging_adb_child() {
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
        let _guard = STUB_ADB_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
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
}
