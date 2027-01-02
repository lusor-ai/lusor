#![doc = include_str!("../README.md")]

pub mod adb;
pub mod humanize;
pub mod interact;
pub mod uiautomator;
pub mod wda;

pub use adb::{
    adb_install_hint, adb_recovery_hint, adb_recovery_steps, android_keycode_for_name,
    android_keycode_for_press_key, android_permission_prompt_type_error, classify_adb_connection,
    classify_android_form_factor, classify_apple_device, clipboard_unsupported_reason,
    encode_adb_text_args, find_adb_executable, is_android_permission_prompt, parse_adb_devices,
    parse_android_form_factor_probe, parse_current_display_size, parse_foreground_activity,
    parse_foreground_package, parse_soft_keyboard_frame, parse_wm_size, resolve_adb_executable,
    resolve_adb_program, resolve_android_app_alias, validate_activity_name, validate_android_text,
    validate_open_url, validate_package_name, validate_text, AdbClient, AdbConnection, AdbDevice,
    AdbDeviceState, AdbError, AndroidDeviceProbe, AndroidDoctorReport, AndroidUiCapture, DeviceOs,
    FormFactor, ResolvedAdb, SwipeDirection, ANDROID_DISPLAY_SIZE_COMMAND,
    ANDROID_FOREGROUND_COMMAND, ANDROID_PERMISSION_PROMPT_PACKAGES, ANDROID_SOFT_KEYBOARD_COMMAND,
    MAX_TEXT_CHARS,
};
pub use humanize::{
    build_android_motionevent_script, clamp_point_to_screen, ease_in_out_cosine,
    humanize_env_enabled, parse_humanize_env_value, plan_host_swipe_catch, plan_humanized_swipe,
    plan_humanized_tap, plan_humanized_type, resolve_humanize_flag, resolve_humanize_option,
    HostSwipeCatchPlan, HumanizeRng, HumanizedSwipeOutcome, HumanizedSwipePlan, HumanizedTap,
    HumanizedTapOutcome, SwipeCatchOpts, SwipeCatchOutcome, SwipeWaypoint, TypeStep,
    HUMANIZE_ENV_VAR, MAX_DEX_HUMANIZED_TYPE_CHARS, MAX_TAP_HOLD_MS, MIN_TAP_HOLD_MS,
    SWIPE_CATCH_DEFAULT_AFTER_MS, SWIPE_CATCH_DEFAULT_DURATION_MS, SWIPE_CATCH_DEFAULT_HOLD_MS,
    SWIPE_CATCH_MAX_AFTER_MS, SWIPE_CATCH_MAX_DURATION_MS, SWIPE_CATCH_MAX_HOLD_MS,
    SWIPE_CATCH_MIN_DISTANCE, SWIPE_CATCH_MIN_HOLD_MS,
};
pub use interact::{
    host_swipe_catch_hazard, is_continuity_noise_element, is_picker_wheel, match_elements,
    parse_snapshot_ref, run_guarded_host_swipe_catch, same_label_ignoring_clocks, FillDispatch,
    Frame, HumanizedTapDispatch, InteractBackend, InteractElement, InteractEngine, InteractError,
    ParsedSnapshotRef, Point, RawScreen, ResolvedTarget, Selector, SelectorKind, SnapshotScreen,
    StaleRefError, Target,
};
pub use uiautomator::{
    parse_bounds, parse_uiautomator_hierarchy, parse_uiautomator_xml, uiautomator_package,
    uiautomator_rotation, unescape_xml, ParsedHierarchy, ScreenSize,
};
pub use wda::{
    format_rect, normalize_wda_key, normalize_wda_url, parse_wda_a11y_tree, WdaClient, WdaError,
    WdaStateResponse, WdaStatus,
};
