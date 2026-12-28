//! Canonical keyboard keys accepted by press actions.

use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Serialize};

/// Keyboard, TV remote, and watch key accepted by press actions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PressKey {
    /// Return / Enter key.
    Enter,
    /// Backspace / Delete-backward key.
    Backspace,
    /// Tab key.
    Tab,
    /// Escape key.
    Escape,
    /// Up arrow / D-pad up key.
    ArrowUp,
    /// Down arrow / D-pad down key.
    ArrowDown,
    /// Left arrow / D-pad left key.
    ArrowLeft,
    /// Right arrow / D-pad right key.
    ArrowRight,
    /// Mobile keyboard search or go key.
    Search,
    /// D-pad center / Select / OK key.
    DpadCenter,
    /// TV or system menu key.
    Menu,
    /// Media play/pause toggle key.
    MediaPlayPause,
    /// Media play key.
    MediaPlay,
    /// Media pause key.
    MediaPause,
    /// Media next track key.
    MediaNext,
    /// Media previous track key.
    MediaPrevious,
    /// Media rewind key.
    MediaRewind,
    /// Media fast-forward key.
    MediaFastForward,
    /// TV channel up key.
    ChannelUp,
    /// TV channel down key.
    ChannelDown,
    /// Audio mute toggle key.
    VolumeMute,
    /// TV closed-captions toggle key.
    Captions,
    /// TV program guide key.
    Guide,
    /// TV info / properties key.
    Info,
    /// Watch primary stem / Digital Crown press.
    StemPrimary,
    /// Watch auxiliary button 1 (side button).
    Stem1,
    /// Watch auxiliary button 2.
    Stem2,
    /// Watch auxiliary button 3.
    Stem3,
    /// Device sleep key.
    Sleep,
    /// Device wakeup key.
    Wakeup,
}

/// Ordered list of core keyboard [`PressKey`] values, matching `@lusor/format`'s `PRESS_KEYS`.
pub const PRESS_KEYS: [PressKey; 9] = [
    PressKey::Enter,
    PressKey::Backspace,
    PressKey::Tab,
    PressKey::Escape,
    PressKey::ArrowUp,
    PressKey::ArrowDown,
    PressKey::ArrowLeft,
    PressKey::ArrowRight,
    PressKey::Search,
];

/// Ordered list of all [`PressKey`] values including TV remote and Wear OS / Watch keys.
pub const ALL_PRESS_KEYS: [PressKey; 30] = [
    PressKey::Enter,
    PressKey::Backspace,
    PressKey::Tab,
    PressKey::Escape,
    PressKey::ArrowUp,
    PressKey::ArrowDown,
    PressKey::ArrowLeft,
    PressKey::ArrowRight,
    PressKey::Search,
    PressKey::DpadCenter,
    PressKey::Menu,
    PressKey::MediaPlayPause,
    PressKey::MediaPlay,
    PressKey::MediaPause,
    PressKey::MediaNext,
    PressKey::MediaPrevious,
    PressKey::MediaRewind,
    PressKey::MediaFastForward,
    PressKey::ChannelUp,
    PressKey::ChannelDown,
    PressKey::VolumeMute,
    PressKey::Captions,
    PressKey::Guide,
    PressKey::Info,
    PressKey::StemPrimary,
    PressKey::Stem1,
    PressKey::Stem2,
    PressKey::Stem3,
    PressKey::Sleep,
    PressKey::Wakeup,
];

/// Error returned when parsing an unrecognized [`PressKey`] string.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsePressKeyError {
    invalid: String,
}

impl fmt::Display for ParsePressKeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "unknown press key: {}", self.invalid)
    }
}

impl std::error::Error for ParsePressKeyError {}

impl PressKey {
    /// Returns the wire string name for this key.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Enter => "Enter",
            Self::Backspace => "Backspace",
            Self::Tab => "Tab",
            Self::Escape => "Escape",
            Self::ArrowUp => "ArrowUp",
            Self::ArrowDown => "ArrowDown",
            Self::ArrowLeft => "ArrowLeft",
            Self::ArrowRight => "ArrowRight",
            Self::Search => "Search",
            Self::DpadCenter => "DpadCenter",
            Self::Menu => "Menu",
            Self::MediaPlayPause => "MediaPlayPause",
            Self::MediaPlay => "MediaPlay",
            Self::MediaPause => "MediaPause",
            Self::MediaNext => "MediaNext",
            Self::MediaPrevious => "MediaPrevious",
            Self::MediaRewind => "MediaRewind",
            Self::MediaFastForward => "MediaFastForward",
            Self::ChannelUp => "ChannelUp",
            Self::ChannelDown => "ChannelDown",
            Self::VolumeMute => "VolumeMute",
            Self::Captions => "Captions",
            Self::Guide => "Guide",
            Self::Info => "Info",
            Self::StemPrimary => "StemPrimary",
            Self::Stem1 => "Stem1",
            Self::Stem2 => "Stem2",
            Self::Stem3 => "Stem3",
            Self::Sleep => "Sleep",
            Self::Wakeup => "Wakeup",
        }
    }
}

impl AsRef<str> for PressKey {
    fn as_ref(&self) -> &str {
        self.as_str()
    }
}

impl fmt::Display for PressKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for PressKey {
    type Err = ParsePressKeyError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "Enter" => Ok(Self::Enter),
            "Backspace" => Ok(Self::Backspace),
            "Tab" => Ok(Self::Tab),
            "Escape" => Ok(Self::Escape),
            "ArrowUp" => Ok(Self::ArrowUp),
            "ArrowDown" => Ok(Self::ArrowDown),
            "ArrowLeft" => Ok(Self::ArrowLeft),
            "ArrowRight" => Ok(Self::ArrowRight),
            "Search" => Ok(Self::Search),
            "DpadCenter" => Ok(Self::DpadCenter),
            "Menu" => Ok(Self::Menu),
            "MediaPlayPause" => Ok(Self::MediaPlayPause),
            "MediaPlay" => Ok(Self::MediaPlay),
            "MediaPause" => Ok(Self::MediaPause),
            "MediaNext" => Ok(Self::MediaNext),
            "MediaPrevious" => Ok(Self::MediaPrevious),
            "MediaRewind" => Ok(Self::MediaRewind),
            "MediaFastForward" => Ok(Self::MediaFastForward),
            "ChannelUp" => Ok(Self::ChannelUp),
            "ChannelDown" => Ok(Self::ChannelDown),
            "VolumeMute" => Ok(Self::VolumeMute),
            "Captions" => Ok(Self::Captions),
            "Guide" => Ok(Self::Guide),
            "Info" => Ok(Self::Info),
            "StemPrimary" => Ok(Self::StemPrimary),
            "Stem1" => Ok(Self::Stem1),
            "Stem2" => Ok(Self::Stem2),
            "Stem3" => Ok(Self::Stem3),
            "Sleep" => Ok(Self::Sleep),
            "Wakeup" => Ok(Self::Wakeup),
            _ => Err(ParsePressKeyError {
                invalid: s.to_string(),
            }),
        }
    }
}
