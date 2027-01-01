//! Explicit, user-approved iOS 27+ RemotePairing transport over Wi-Fi and routed Tailscale.
//!
//! Uses upstream `idevice`'s `remote_pairing` module to pair explicitly with an iPhone
//! (requiring user Trust approval or a 6-digit PIN on the device), persist the resulting
//! `RpPairingFile` inside an owner-only `0700`/`0600` store, and open authenticated
//! TLS-PSK CoreDevice tunnels for [`crate::ConnectOptions::network`].
//!
//! Security invariants:
//! - Never auto-pairs or auto-trusts an unauthenticated network host.
//! - Pairing credentials are stored with `0700` directory and `0600` atomic symlink-safe writes.
//! - All pairing, parsing, verify, and tunnel setup calls execute under a no-op `tracing`
//!   subscriber so wire payloads and keys are never logged.
//! - Pairing keys and raw secrets never appear in `Debug`, `Display`, errors, or JSON output.

use std::fmt;
use std::future::Future;
use std::io::ErrorKind;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chacha20poly1305::{
    ChaCha20Poly1305, Key, KeyInit, Nonce,
    aead::{Aead, Payload},
};
use ed25519_dalek::{Signature, VerifyingKey};
use hkdf::Hkdf;
use idevice::IdeviceError;
use idevice::IdeviceService;
use idevice::RsdService;
use idevice::pairing_file::PairingFile;
use idevice::remote_pairing::errors::RemotePairingError;
use idevice::remote_pairing::{
    RemotePairingClient, RemotePairingLockdownService, RpPairingFile, RpPairingSocket,
    RpPairingSocketProvider, connect_tls_psk_tunnel_native,
};
use idevice::services::lockdown::LockdownClient;
use serde::{Deserialize, Serialize};
use sha2::Sha512;
use tokio::net::TcpStream;

use crate::doctor::DoctorDevice;
use crate::pairing::{
    AbortOnDrop, DefaultPairingStore, PairedProvider, PairingStore, checked_store_dir, quiet,
    read_secure_file, remove_secure_file, secure_file_exists, write_secure_file,
};
use crate::{
    DeviceConnection, Error, NetOpener, NetTunnel, Result, STEP_TIMEOUT, WEBINSPECTOR_RSD_SERVICES,
    bounded, boxed_net_adapter, ddi, ios_major, list_raw_devices, lockdown_info, pick_usb_device,
    provider, rsd, same_udid,
};

/// Default TCP port served by Apple's `remotepairingdeviced` on iOS 27+.
pub const DEFAULT_REMOTE_PAIRING_PORT: u16 = 49152;

/// Environment variable overriding the RemotePairing store directory.
pub const REMOTE_PAIRING_DIR_ENV: &str = "LUSOR_IOS_REMOTE_PAIRING_DIR";

const HOST_IDENTITY_FILE: &str = "host-identity.json";
const INDEX_FILE: &str = "index.json";
const REMOTE_TCP_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const REMOTE_PAIR_VERIFY_TIMEOUT: Duration = Duration::from_secs(25);
const REMOTE_PAIR_SETUP_TIMEOUT: Duration = Duration::from_secs(90);
const REMOTE_DOCTOR_TIMEOUT: Duration = Duration::from_secs(15);

const TLV_IDENTIFIER: u8 = 0x01;
const TLV_PUBLIC_KEY: u8 = 0x03;
const TLV_ENCRYPTED_DATA: u8 = 0x05;
const TLV_STATE: u8 = 0x06;
const TLV_ERROR: u8 = 0x07;
const TLV_SIGNATURE: u8 = 0x0a;

const PAIR_SETUP_ENCRYPT_SALT: &[u8] = b"Pair-Setup-Encrypt-Salt";
const PAIR_SETUP_ENCRYPT_INFO: &[u8] = b"Pair-Setup-Encrypt-Info";
const PAIR_SETUP_ACCESSORY_SIGN_SALT: &[u8] = b"Pair-Setup-Accessory-Sign-Salt";
const PAIR_SETUP_ACCESSORY_SIGN_INFO: &[u8] = b"Pair-Setup-Accessory-Sign-Info";
const PAIR_VERIFY_ENCRYPT_SALT: &[u8] = b"Pair-Verify-Encrypt-Salt";
const PAIR_VERIFY_ENCRYPT_INFO: &[u8] = b"Pair-Verify-Encrypt-Info";
const PS_MSG06_NONCE: &[u8; 12] = b"\x00\x00\x00\x00PS-Msg06";
const PV_MSG02_NONCE: &[u8; 12] = b"\x00\x00\x00\x00PV-Msg02";

fn default_remote_pairing_port() -> u16 {
    DEFAULT_REMOTE_PAIRING_PORT
}

/// Validated remote iOS host target (`<ip-or-host>[:port]`).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct RemoteIosHost {
    /// Canonical lowercase IP literal or DNS/Tailscale hostname (without brackets).
    pub host: String,
    /// RemotePairing TCP control port (defaults to [`DEFAULT_REMOTE_PAIRING_PORT`]).
    pub port: u16,
}

impl RemoteIosHost {
    /// Formats the endpoint in canonical `host:port` form (bracketing IPv6 addresses).
    #[must_use]
    pub fn normalized(&self) -> String {
        if self.host.contains(':') {
            format!("[{}]:{}", self.host, self.port)
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }

    /// Formats the endpoint concisely for CLI hints (omitting the default port `49152`).
    #[must_use]
    pub fn display_for_cli(&self) -> String {
        if self.port == DEFAULT_REMOTE_PAIRING_PORT {
            self.host.clone()
        } else {
            self.normalized()
        }
    }

    /// Resolves this endpoint to a concrete TCP [`SocketAddr`] within a bounded timeout.
    ///
    /// # Errors
    ///
    /// Returns [`Error`] with code `unreachable`, `timeout`, or `bad_request` if resolution fails.
    pub async fn resolve(&self) -> Result<SocketAddr> {
        if let Ok(ip) = self.host.parse::<IpAddr>() {
            return Ok(SocketAddr::new(ip, self.port));
        }
        let host = self.host.clone();
        let port = self.port;
        let addrs: Vec<SocketAddr> = bounded(
            "resolve remote iOS host",
            REMOTE_TCP_CONNECT_TIMEOUT,
            async move {
                tokio::net::lookup_host((host.as_str(), port))
                    .await
                    .map(Iterator::collect)
                    .map_err(|err| {
                        Error::new(
                            "unreachable",
                            format!("failed to resolve remote iOS host {host}: {err}"),
                        )
                    })
            },
        )
        .await?;
        addrs
            .into_iter()
            .find(|addr| !addr.ip().is_unspecified())
            .ok_or_else(|| {
                Error::new(
                    "unreachable",
                    format!(
                        "remote iOS host {} resolved to no usable address",
                        self.host
                    ),
                )
            })
    }
}

impl fmt::Display for RemoteIosHost {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.normalized())
    }
}

/// Parses and strictly validates a remote iOS host string (`<ip-or-host>[:port]`).
///
/// Accepts IPv4 (`192.168.1.42`, `100.64.0.2:49152`), IPv6 (`fd7a::1`, `[fd7a::1]:49152`),
/// and hostnames (`iphone.tailnet.ts.net`, `iphone.local:49152`). Rejects URL schemes,
/// paths, whitespace, control characters, unspecified addresses (`0.0.0.0`, `::`), and
/// invalid or zero ports.
///
/// # Errors
///
/// Returns [`Error`] with code `bad_request` when `raw` is not a valid `<host[:port]>`.
pub fn parse_remote_ios_host(raw: &str) -> Result<RemoteIosHost> {
    if raw.chars().any(|c| c.is_control() || c == '\0') {
        return Err(Error::new(
            "bad_request",
            "remote iOS host must not contain control characters",
        ));
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(Error::new(
            "bad_request",
            "remote iOS host cannot be empty; expected <ip-or-host>[:port]",
        ));
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err(Error::new(
            "bad_request",
            "remote iOS host must not contain whitespace or control characters",
        ));
    }
    if trimmed.contains("://") {
        return Err(Error::new(
            "bad_request",
            "remote iOS host must be <ip-or-host>[:port] without a URL scheme (omit http:// or tcp://)",
        ));
    }
    if trimmed.contains(['/', '?', '#', '@', '\\']) {
        return Err(Error::new(
            "bad_request",
            "remote iOS host must be <ip-or-host>[:port] with no path, query, or userinfo",
        ));
    }

    let (raw_host, port) = if let Some(after_open) = trimmed.strip_prefix('[') {
        let Some((inside, rest)) = after_open.split_once(']') else {
            return Err(Error::new(
                "bad_request",
                "invalid IPv6 remote iOS host: missing closing ']'",
            ));
        };
        if inside.is_empty() {
            return Err(Error::new(
                "bad_request",
                "invalid IPv6 remote iOS host: empty brackets",
            ));
        }
        let ip: IpAddr = inside.parse().map_err(|_| {
            Error::new(
                "bad_request",
                format!("invalid IPv6 literal in remote iOS host: {inside:?}"),
            )
        })?;
        if !matches!(ip, IpAddr::V6(_)) {
            return Err(Error::new(
                "bad_request",
                "bracketed remote iOS host must contain an IPv6 address",
            ));
        }
        let port = if rest.is_empty() {
            DEFAULT_REMOTE_PAIRING_PORT
        } else if let Some(port_str) = rest.strip_prefix(':') {
            parse_remote_port(port_str)?
        } else {
            return Err(Error::new(
                "bad_request",
                "invalid remote iOS host: expected optional :port after ']'",
            ));
        };
        (ip.to_string(), port)
    } else if trimmed.contains(']') {
        return Err(Error::new(
            "bad_request",
            "invalid remote iOS host: unexpected ']'",
        ));
    } else if let Ok(ip) = trimmed.parse::<IpAddr>() {
        (ip.to_string(), DEFAULT_REMOTE_PAIRING_PORT)
    } else if let Some((h, p)) = trimmed.rsplit_once(':') {
        if h.contains(':') {
            return Err(Error::new(
                "bad_request",
                "invalid IPv6 remote iOS host; wrap IPv6 addresses with a port in brackets like [fd7a::1]:49152",
            ));
        }
        let port = parse_remote_port(p)?;
        (h.to_string(), port)
    } else {
        (trimmed.to_string(), DEFAULT_REMOTE_PAIRING_PORT)
    };

    let canonical_host = if let Ok(ip) = raw_host.parse::<IpAddr>() {
        if ip.is_unspecified() {
            return Err(Error::new(
                "bad_request",
                "remote iOS host cannot be an unspecified address (0.0.0.0 or ::)",
            ));
        }
        ip.to_string()
    } else {
        validate_hostname(&raw_host)?
    };

    Ok(RemoteIosHost {
        host: canonical_host,
        port,
    })
}

fn parse_remote_port(raw: &str) -> Result<u16> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Error::new(
            "bad_request",
            format!("invalid remote iOS port {raw:?}: expected an integer between 1 and 65535"),
        ));
    }
    let port: u16 = raw.parse().map_err(|_| {
        Error::new(
            "bad_request",
            format!("invalid remote iOS port {raw:?}: expected an integer between 1 and 65535"),
        )
    })?;
    if port == 0 {
        return Err(Error::new(
            "bad_request",
            "remote iOS port must be between 1 and 65535 (got 0)",
        ));
    }
    Ok(port)
}

fn validate_hostname(raw: &str) -> Result<String> {
    let trimmed = raw.strip_suffix('.').unwrap_or(raw);
    if trimmed.is_empty() || trimmed.len() > 253 {
        return Err(Error::new(
            "bad_request",
            format!("invalid remote iOS hostname {raw:?}"),
        ));
    }
    for label in trimmed.split('.') {
        if label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return Err(Error::new(
                "bad_request",
                format!("invalid remote iOS hostname {raw:?}"),
            ));
        }
    }
    Ok(trimmed.to_ascii_lowercase())
}

/// Validates a 6-digit RemotePairing PIN without echoing the input on error.
///
/// # Errors
///
/// Returns [`Error`] with code `bad_request` if the trimmed PIN is not exactly 6 ASCII digits.
pub fn validate_remote_pin(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.len() != 6 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Error::new(
            "bad_request",
            "RemotePairing PIN must be exactly 6 digits",
        ));
    }
    Ok(trimmed.to_string())
}

/// Non-secret metadata for a stored RemotePairing device credential.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePairingRecord {
    /// Device UDID reported by the iPhone during RemotePairing setup.
    pub udid: String,
    /// Last paired IP address or hostname when configured for network RemotePairing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    /// RemotePairing TCP control port (defaults to 49152).
    #[serde(default = "default_remote_pairing_port")]
    pub port: u16,
    /// Device display name reported during pairing (for example `iPhone Air`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Hardware model identifier reported during pairing (for example `iPhone18,4`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Paired iPhone's long-term Ed25519 verifying key (32 bytes, lowercase hex).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peer_public_key: Option<String>,
    /// Paired iPhone's RemotePairing identity string (`accountID` / TLV `Identifier`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub peer_identifier: Option<String>,
    /// Unix timestamp in seconds when this pairing record was stored or verified.
    pub paired_at_unix: u64,
}

impl RemotePairingRecord {
    /// Returns the parsed [`RemoteIosHost`] when `host` is set and valid.
    #[must_use]
    pub fn endpoint(&self) -> Option<RemoteIosHost> {
        let host = self.host.as_deref()?;
        if host.contains(':') {
            parse_remote_ios_host(&format!("[{host}]:{}", self.port)).ok()
        } else {
            parse_remote_ios_host(&format!("{host}:{}", self.port)).ok()
        }
    }

    /// Formats the host/port concisely for CLI flags (omitting default port 49152).
    #[must_use]
    pub fn cli_host(&self) -> Option<String> {
        self.endpoint().map(|ep| ep.display_for_cli())
    }
}

/// Outcome returned by [`pair_remote`] and [`seed_remote_pairing_usb`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePairOutcome {
    /// Stored non-secret device pairing metadata.
    pub record: RemotePairingRecord,
    /// `true` when an existing stored credential was already accepted by the iPhone.
    pub already_paired: bool,
}

/// Diagnostic result returned by [`doctor_remote`].
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDoctorReport {
    /// Target host and port checked.
    pub endpoint: String,
    /// Whether a local RemotePairing credential exists for this host/UDID.
    pub paired_locally: bool,
    /// Whether the remote iPhone is iOS 27+, authenticated, and ready for control.
    pub ready: bool,
    /// Structured device readiness details when the tunnel connected.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device: Option<DoctorDevice>,
    /// Machine-readable error code when readiness check failed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    /// Human-readable status summary.
    pub summary: String,
    /// Actionable remediation hint when `ready` is `false`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HostIdentityFile {
    host_name: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemotePairingIndex {
    version: u32,
    #[serde(default)]
    records: Vec<RemotePairingRecord>,
}

/// Redacted holder for a parsed `RpPairingFile` so secrets can never format into `Debug`.
struct SecretPairingFile(RpPairingFile);

impl fmt::Debug for SecretPairingFile {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretPairingFile(<redacted>)")
    }
}

/// Owner-only file store for iOS RemotePairing credentials (`0700` dir, `0600` atomic writes).
///
/// Defaults to `LUSOR_IOS_REMOTE_PAIRING_DIR` when set and non-blank, otherwise
/// `~/.phone-cli/ios-remote-pairings/`. Refuses relative paths, `.` / `..`, invalid UDIDs,
/// and symbolic links.
#[derive(Debug, Clone)]
pub struct RemotePairingStore {
    dir: PathBuf,
}

impl RemotePairingStore {
    /// Creates a store rooted at `dir`.
    #[must_use]
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    /// Resolves the default store from `LUSOR_IOS_REMOTE_PAIRING_DIR` or
    /// `~/.phone-cli/ios-remote-pairings`.
    #[must_use]
    pub fn from_env() -> Self {
        if let Some(dir) = std::env::var_os(REMOTE_PAIRING_DIR_ENV) {
            let trimmed = dir.to_string_lossy().trim().to_string();
            if !trimmed.is_empty() {
                return Self::new(trimmed);
            }
        }
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/tmp"));
        Self::new(home.join(".phone-cli").join("ios-remote-pairings"))
    }

    /// Returns the configured store directory path.
    #[must_use]
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Returns the persistent per-install unique host name (`phone-cli-<uuid-prefix>`),
    /// generating and saving it on first use so separate machines never overwrite each other's
    /// RemotePairing record on the same iPhone.
    ///
    /// # Errors
    ///
    /// Returns [`Error`] if the store path is invalid, symlinked, or cannot be read/written.
    pub fn host_name(&self) -> Result<String> {
        let _ = checked_store_dir(&self.dir, REMOTE_PAIRING_DIR_ENV)?;
        if let Some(bytes) =
            read_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, HOST_IDENTITY_FILE)?
            && let Ok(parsed) = serde_json::from_slice::<HostIdentityFile>(&bytes)
        {
            let candidate = parsed.host_name.trim();
            if !candidate.is_empty()
                && candidate.len() <= 64
                && candidate.bytes().all(|b| b.is_ascii_graphic())
            {
                return Ok(candidate.to_string());
            }
        }
        let short = &uuid::Uuid::new_v4().simple().to_string()[..12];
        let generated = format!("phone-cli-{short}");
        let encoded = serde_json::to_vec_pretty(&HostIdentityFile {
            host_name: generated.clone(),
        })
        .map_err(|_| Error::new("pairing", "failed to encode host identity"))?;
        write_secure_file(
            &self.dir,
            REMOTE_PAIRING_DIR_ENV,
            HOST_IDENTITY_FILE,
            &encoded,
        )?;
        Ok(generated)
    }

    /// Lists all saved remote pairing records whose credential files are present on disk.
    ///
    /// # Errors
    ///
    /// Returns [`Error`] if the store directory or index violates path/symlink checks or is corrupt.
    pub fn list(&self) -> Result<Vec<RemotePairingRecord>> {
        let index = self.read_index()?;
        let mut out = Vec::with_capacity(index.records.len());
        for record in index.records {
            let Ok(file_name) = rppairing_filename(&record.udid) else {
                continue;
            };
            if secure_file_exists(&self.dir, REMOTE_PAIRING_DIR_ENV, &file_name)? {
                out.push(record);
            }
        }
        Ok(out)
    }

    /// Resolves the stored [`RemotePairingRecord`] for `endpoint` (and optional `udid`).
    ///
    /// # Errors
    ///
    /// Returns [`Error`] with code `unpaired`, `ambiguous_device`, or `pairing`.
    pub fn resolve_for_endpoint(
        &self,
        endpoint: &RemoteIosHost,
        explicit_udid: Option<&str>,
    ) -> Result<RemotePairingRecord> {
        let records = self.list()?;
        if let Some(want) = explicit_udid.map(str::trim).filter(|s| !s.is_empty()) {
            return records
                .into_iter()
                .find(|r| same_udid(&r.udid, want))
                .ok_or_else(|| {
                    Error::new(
                        "unpaired",
                        format!(
                            "no RemotePairing record found for UDID {want}; run `phone devices pair-remote {}` to pair explicitly",
                            endpoint.display_for_cli()
                        ),
                    )
                });
        }

        let exact_matches: Vec<RemotePairingRecord> = records
            .iter()
            .filter(|r| {
                r.host
                    .as_deref()
                    .is_some_and(|h| h.eq_ignore_ascii_case(&endpoint.host))
                    && r.port == endpoint.port
            })
            .cloned()
            .collect();
        if exact_matches.len() == 1 {
            return Ok(exact_matches.into_iter().next().unwrap());
        }
        if exact_matches.len() > 1 {
            return Err(Error::new(
                "ambiguous_device",
                format!(
                    "multiple RemotePairing records match {}; pass --device <udid>",
                    endpoint.normalized()
                ),
            ));
        }

        let host_matches: Vec<RemotePairingRecord> = records
            .iter()
            .filter(|r| {
                r.host
                    .as_deref()
                    .is_some_and(|h| h.eq_ignore_ascii_case(&endpoint.host))
            })
            .cloned()
            .collect();
        if host_matches.len() == 1 {
            return Ok(host_matches.into_iter().next().unwrap());
        }
        if host_matches.len() > 1 {
            return Err(Error::new(
                "ambiguous_device",
                format!(
                    "multiple RemotePairing records match host {}; pass --device <udid>",
                    endpoint.host
                ),
            ));
        }

        let unbound_hint = records
            .iter()
            .find(|r| r.host.is_none())
            .map(|r| {
                format!(
                    " (or pass --device {} --ios-host {} to use an existing USB-seeded pairing)",
                    r.udid,
                    endpoint.display_for_cli()
                )
            })
            .unwrap_or_default();

        Err(Error::new(
            "unpaired",
            format!(
                "no RemotePairing record found for {}; run `phone devices pair-remote {}` to pair explicitly{unbound_hint}",
                endpoint.normalized(),
                endpoint.display_for_cli()
            ),
        ))
    }

    /// Saves a pairing credential and its non-secret metadata atomically with `0700`/`0600` modes.
    ///
    /// # Errors
    ///
    /// Returns [`Error`] on invalid UDID, symlink/path-traversal violations, or I/O failure.
    pub fn save_record(&self, record: &RemotePairingRecord, rp_bytes: &[u8]) -> Result<()> {
        let file_name = rppairing_filename(&record.udid)?;
        // Validate the credential parses cleanly under a no-op tracing subscriber before persisting.
        let _ = parse_rp_pairing_file_quiet(rp_bytes)?;
        write_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, &file_name, rp_bytes)?;

        let mut index = self.read_index()?;
        index.version = 1;
        if let Some(existing) = index
            .records
            .iter_mut()
            .find(|r| same_udid(&r.udid, &record.udid))
        {
            *existing = record.clone();
        } else {
            index.records.push(record.clone());
        }
        self.write_index(&index)
    }

    /// Removes the stored RemotePairing credential matching `query` (UDID, `host`, or `host:port`).
    ///
    /// # Errors
    ///
    /// Returns [`Error`] with code `not_found`, `ambiguous_device`, or `pairing`.
    pub fn remove(&self, query: &str) -> Result<RemotePairingRecord> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Err(Error::new(
                "bad_request",
                "unpair-remote requires a device UDID or remote host",
            ));
        }

        let mut index = self.read_index()?;
        let parsed_host = parse_remote_ios_host(trimmed).ok();

        let matches: Vec<usize> = index
            .records
            .iter()
            .enumerate()
            .filter(|(_, r)| {
                same_udid(&r.udid, trimmed)
                    || parsed_host.as_ref().is_some_and(|ep| {
                        r.host
                            .as_deref()
                            .is_some_and(|h| h.eq_ignore_ascii_case(&ep.host))
                            && (r.port == ep.port || !trimmed.contains(':'))
                    })
                    || r.host
                        .as_deref()
                        .is_some_and(|h| h.eq_ignore_ascii_case(trimmed))
            })
            .map(|(i, _)| i)
            .collect();

        match matches.len() {
            0 => {
                // Clean up an orphaned `<UDID>.rppairing` file if the user passed a valid UDID.
                if let Ok(file_name) = rppairing_filename(trimmed)
                    && remove_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, &file_name)?
                {
                    return Ok(RemotePairingRecord {
                        udid: trimmed.to_string(),
                        host: None,
                        port: DEFAULT_REMOTE_PAIRING_PORT,
                        name: None,
                        model: None,
                        peer_public_key: None,
                        peer_identifier: None,
                        paired_at_unix: 0,
                    });
                }
                Err(Error::new(
                    "not_found",
                    format!("no saved RemotePairing record matches \"{trimmed}\""),
                ))
            }
            1 => {
                let removed = index.records.remove(matches[0]);
                let file_name = rppairing_filename(&removed.udid)?;
                let _ = remove_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, &file_name)?;
                self.write_index(&index)?;
                Ok(removed)
            }
            n => Err(Error::new(
                "ambiguous_device",
                format!(
                    "\"{trimmed}\" matches {n} saved RemotePairing records; pass the exact UDID"
                ),
            )),
        }
    }

    fn load_pairing_file(&self, udid: &str) -> Result<SecretPairingFile> {
        let file_name = rppairing_filename(udid)?;
        let Some(bytes) = read_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, &file_name)? else {
            return Err(Error::new(
                "unpaired",
                format!("no RemotePairing credential file found for UDID {udid}"),
            ));
        };
        parse_rp_pairing_file_quiet(&bytes)
    }

    fn read_index(&self) -> Result<RemotePairingIndex> {
        let Some(bytes) = read_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, INDEX_FILE)? else {
            return Ok(RemotePairingIndex {
                version: 1,
                records: Vec::new(),
            });
        };
        serde_json::from_slice(&bytes).map_err(|_| {
            Error::new(
                "pairing",
                "stored RemotePairing index is corrupt; remove or re-pair the device",
            )
        })
    }

    fn write_index(&self, index: &RemotePairingIndex) -> Result<()> {
        let bytes = serde_json::to_vec_pretty(index)
            .map_err(|_| Error::new("pairing", "failed to serialize RemotePairing index"))?;
        write_secure_file(&self.dir, REMOTE_PAIRING_DIR_ENV, INDEX_FILE, &bytes)
    }
}

fn validate_udid_key(udid: &str) -> Result<&str> {
    let trimmed = udid.trim();
    let valid = !trimmed.is_empty()
        && trimmed.len() <= 128
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if !valid {
        return Err(Error::new(
            "pairing",
            format!("the iPhone UDID {udid:?} is not a valid identifier"),
        ));
    }
    Ok(trimmed)
}

fn rppairing_filename(udid: &str) -> Result<String> {
    let clean = validate_udid_key(udid)?;
    Ok(format!("{clean}.rppairing"))
}

fn parse_rp_pairing_file_quiet(bytes: &[u8]) -> Result<SecretPairingFile> {
    // INVARIANT: `RpPairingFile::from_bytes` logs the raw plist dictionary at `tracing::debug!`,
    // which includes `private_key`. Run under `NoSubscriber` and never echo raw plist content.
    let parsed = tracing::subscriber::with_default(
        tracing::subscriber::NoSubscriber::default(),
        || RpPairingFile::from_bytes(bytes),
    )
    .map_err(|_| {
        Error::new(
            "pairing",
            "stored RemotePairing credential is invalid or unreadable; re-pair with `phone devices pair-remote <host>`",
        )
    })?;
    if parsed.identifier().trim().is_empty() {
        return Err(Error::new(
            "pairing",
            "stored RemotePairing credential is missing a host identifier",
        ));
    }
    Ok(SecretPairingFile(parsed))
}

fn serialize_rp_pairing_file_quiet(pf: &RpPairingFile) -> Vec<u8> {
    tracing::subscriber::with_default(tracing::subscriber::NoSubscriber::default(), || {
        pf.to_bytes()
    })
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

#[derive(Default)]
struct PairingTranscript {
    awaiting_pv_m2: bool,
    awaiting_ps_m6: bool,
    pv_m1_client_pk: Option<[u8; 32]>,
    pv_m2_server_pk: Option<[u8; 32]>,
    pv_m2_encrypted_data: Option<Vec<u8>>,
    ps_m6_encrypted_data: Option<Vec<u8>>,
}

struct InspectingPairingSocket<R: RpPairingSocketProvider> {
    inner: R,
    transcript: Arc<Mutex<PairingTranscript>>,
}

impl<R: RpPairingSocketProvider> InspectingPairingSocket<R> {
    fn new(inner: R) -> (Self, Arc<Mutex<PairingTranscript>>) {
        let transcript = Arc::new(Mutex::new(PairingTranscript::default()));
        (
            Self {
                inner,
                transcript: Arc::clone(&transcript),
            },
            transcript,
        )
    }
}

impl<R: RpPairingSocketProvider> fmt::Debug for InspectingPairingSocket<R> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("InspectingPairingSocket")
            .field("inner", &"<redacted>")
            .field("transcript", &"<redacted>")
            .finish()
    }
}

impl<R: RpPairingSocketProvider> RpPairingSocketProvider for InspectingPairingSocket<R> {
    fn send_plain(
        &mut self,
        value: impl Serialize,
        seq: usize,
    ) -> Pin<Box<dyn Future<Output = std::result::Result<(), IdeviceError>> + Send + '_>> {
        if let Ok(plist_val) = plist::to_value(&value) {
            inspect_outgoing_message::<R>(&self.transcript, &plist_val);
        }
        self.inner.send_plain(value, seq)
    }

    fn send_encrypted(
        &mut self,
        ciphertext: Vec<u8>,
        seq: usize,
    ) -> Pin<Box<dyn Future<Output = std::result::Result<(), IdeviceError>> + Send + '_>> {
        self.inner.send_encrypted(ciphertext, seq)
    }

    fn recv_plain<'a>(
        &'a mut self,
    ) -> Pin<Box<dyn Future<Output = std::result::Result<plist::Value, IdeviceError>> + Send + 'a>>
    {
        let transcript = Arc::clone(&self.transcript);
        let fut = self.inner.recv_plain();
        Box::pin(async move {
            let msg = fut.await?;
            inspect_incoming_message::<R>(&transcript, &msg);
            Ok(msg)
        })
    }

    fn serialize_bytes(b: &[u8]) -> plist::Value {
        R::serialize_bytes(b)
    }

    fn deserialize_bytes(v: plist::Value) -> Option<Vec<u8>> {
        R::deserialize_bytes(v)
    }
}

struct RemotePairingKeepalive {
    _client: RemotePairingClient<InspectingPairingSocket<RpPairingSocket<TcpStream>>>,
    expected_udid: String,
}

/// Returns the paired UDID bound to a [`NetTunnel::keepalive`] opened by [`remote_net_opener`].
pub(crate) fn keepalive_expected_udid(keepalive: &dyn std::any::Any) -> Option<&str> {
    keepalive
        .downcast_ref::<RemotePairingKeepalive>()
        .map(|k| k.expected_udid.as_str())
}

fn extract_pairing_data(msg: &plist::Value) -> Option<(Option<&str>, plist::Value)> {
    let pd = msg
        .as_dictionary()?
        .get("event")?
        .as_dictionary()?
        .get("_0")?
        .as_dictionary()?
        .get("pairingData")?
        .as_dictionary()?
        .get("_0")?
        .as_dictionary()?;
    let kind = pd.get("kind").and_then(|v| v.as_string());
    let data = pd.get("data")?.clone();
    Some((kind, data))
}

fn inspect_outgoing_message<R: RpPairingSocketProvider>(
    transcript: &Arc<Mutex<PairingTranscript>>,
    msg: &plist::Value,
) {
    let mut guard = transcript
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    guard.awaiting_pv_m2 = false;
    guard.awaiting_ps_m6 = false;

    let Some((kind, data_val)) = extract_pairing_data(msg) else {
        return;
    };
    let Some(raw) = R::deserialize_bytes(data_val) else {
        return;
    };
    let Ok(entries) = parse_tlv8(&raw) else {
        return;
    };
    match (kind, tlv_state(&entries)) {
        (Some("verifyManualPairing"), Some(0x01)) => {
            let pk = tlv_collect(&entries, TLV_PUBLIC_KEY);
            guard.pv_m1_client_pk = <[u8; 32]>::try_from(pk.as_slice()).ok();
            guard.pv_m2_server_pk = None;
            guard.pv_m2_encrypted_data = None;
            guard.awaiting_pv_m2 = guard.pv_m1_client_pk.is_some();
        }
        (Some("setupManualPairing"), Some(0x05)) => {
            guard.ps_m6_encrypted_data = None;
            guard.awaiting_ps_m6 = true;
        }
        _ => {}
    }
}

fn inspect_incoming_message<R: RpPairingSocketProvider>(
    transcript: &Arc<Mutex<PairingTranscript>>,
    msg: &plist::Value,
) {
    let mut guard = transcript
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let awaiting_pv_m2 = guard.awaiting_pv_m2;
    let awaiting_ps_m6 = guard.awaiting_ps_m6;
    if !awaiting_pv_m2 && !awaiting_ps_m6 {
        return;
    }
    guard.awaiting_pv_m2 = false;
    guard.awaiting_ps_m6 = false;

    let Some((_, data_val)) = extract_pairing_data(msg) else {
        return;
    };
    let Some(raw) = R::deserialize_bytes(data_val) else {
        return;
    };
    let Ok(entries) = parse_tlv8(&raw) else {
        return;
    };
    if tlv_has(&entries, TLV_ERROR) {
        return;
    }

    if awaiting_pv_m2 {
        if tlv_state(&entries) != Some(0x02) {
            return;
        }
        let pk = tlv_collect(&entries, TLV_PUBLIC_KEY);
        guard.pv_m2_server_pk = <[u8; 32]>::try_from(pk.as_slice()).ok();
        let enc = tlv_collect(&entries, TLV_ENCRYPTED_DATA);
        guard.pv_m2_encrypted_data = (!enc.is_empty()).then_some(enc);
    } else if awaiting_ps_m6 {
        if tlv_has(&entries, TLV_STATE) && tlv_state(&entries) != Some(0x06) {
            return;
        }
        let enc = tlv_collect(&entries, TLV_ENCRYPTED_DATA);
        guard.ps_m6_encrypted_data = (!enc.is_empty()).then_some(enc);
    }
}

fn parse_tlv8(input: &[u8]) -> std::result::Result<Vec<(u8, Vec<u8>)>, ()> {
    let mut idx = 0;
    let mut entries = Vec::new();
    while idx < input.len() {
        if idx + 2 > input.len() {
            return Err(());
        }
        let tag = input[idx];
        let len = usize::from(input[idx + 1]);
        idx += 2;
        if idx + len > input.len() {
            return Err(());
        }
        entries.push((tag, input[idx..idx + len].to_vec()));
        idx += len;
    }
    Ok(entries)
}

fn tlv_collect(entries: &[(u8, Vec<u8>)], tag: u8) -> Vec<u8> {
    let mut out = Vec::new();
    for (t, data) in entries {
        if *t == tag {
            out.extend_from_slice(data);
        }
    }
    out
}

fn tlv_has(entries: &[(u8, Vec<u8>)], tag: u8) -> bool {
    entries.iter().any(|(t, _)| *t == tag)
}

fn tlv_state(entries: &[(u8, Vec<u8>)]) -> Option<u8> {
    let mut found = None;
    for (t, data) in entries {
        if *t == TLV_STATE {
            if found.is_some() || data.len() != 1 {
                return None;
            }
            found = Some(data[0]);
        }
    }
    found
}

fn encode_hex(bytes: &[u8]) -> String {
    const LUT: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(LUT[usize::from(b >> 4)] as char);
        out.push(LUT[usize::from(b & 0x0f)] as char);
    }
    out
}

fn decode_hex_32(hex: &str) -> Option<[u8; 32]> {
    let bytes = hex.as_bytes();
    if bytes.len() != 64 {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, pair) in bytes.chunks_exact(2).enumerate() {
        let hi = hex_nibble(pair[0])?;
        let lo = hex_nibble(pair[1])?;
        out[i] = (hi << 4) | lo;
    }
    Some(out)
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn parse_stored_peer_identity(record: &RemotePairingRecord) -> Option<(VerifyingKey, String)> {
    let pk_hex = record.peer_public_key.as_deref()?;
    let peer_id = record
        .peer_identifier
        .as_deref()
        .filter(|s| !s.is_empty())?;
    let pk_bytes = decode_hex_32(pk_hex)?;
    let verifying_key = VerifyingKey::from_bytes(&pk_bytes).ok()?;
    if verifying_key.is_weak() {
        return None;
    }
    Some((verifying_key, peer_id.to_string()))
}

fn require_stored_peer_identity(
    record: &RemotePairingRecord,
    endpoint: &RemoteIosHost,
) -> Result<(VerifyingKey, String)> {
    parse_stored_peer_identity(record).ok_or_else(|| {
        Error::new(
            "pairing",
            format!(
                "stored RemotePairing record for {} is missing a valid verified peer identity; re-pair explicitly with `phone devices pair-remote {}`",
                record.udid,
                endpoint.display_for_cli()
            ),
        )
    })
}

fn derive_hkdf_sha512_32(salt: &[u8], ikm: &[u8], info: &[u8]) -> Result<[u8; 32]> {
    let hk = Hkdf::<Sha512>::new(Some(salt), ikm);
    let mut okm = [0u8; 32];
    hk.expand(info, &mut okm).map_err(|_| {
        Error::new(
            "peer_identity_mismatch",
            "RemotePairing HKDF-SHA512 key derivation failed",
        )
    })?;
    Ok(okm)
}

fn decrypt_chacha20_poly1305(
    key: &[u8; 32],
    nonce: &[u8; 12],
    ciphertext: &[u8],
    label: &str,
) -> Result<Vec<u8>> {
    let cipher = ChaCha20Poly1305::new(Key::from_slice(key));
    cipher
        .decrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: ciphertext,
                aad: b"",
            },
        )
        .map_err(|_| {
            Error::new(
                "peer_identity_mismatch",
                format!("failed to decrypt {label} peer identity payload"),
            )
        })
}

fn verify_pair_setup_peer_identity(
    transcript: &Arc<Mutex<PairingTranscript>>,
    srp_session_key: &[u8],
    expected_account_id: &str,
) -> Result<(String, String)> {
    let encrypted_data = {
        let mut guard = transcript
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.ps_m6_encrypted_data.take()
    }
    .filter(|d| !d.is_empty())
    .ok_or_else(|| {
        Error::new(
            "peer_identity_mismatch",
            "RemotePairing pair-setup response was missing PS-Msg06 encrypted peer identity",
        )
    })?;

    if srp_session_key.is_empty() || srp_session_key.iter().all(|&b| b == 0) {
        return Err(Error::new(
            "peer_identity_mismatch",
            "RemotePairing pair-setup did not establish a valid SRP session key",
        ));
    }

    let setup_key = derive_hkdf_sha512_32(
        PAIR_SETUP_ENCRYPT_SALT,
        srp_session_key,
        PAIR_SETUP_ENCRYPT_INFO,
    )?;
    let plaintext =
        decrypt_chacha20_poly1305(&setup_key, PS_MSG06_NONCE, &encrypted_data, "PS-Msg06")?;
    let entries = parse_tlv8(&plaintext).map_err(|()| {
        Error::new(
            "peer_identity_mismatch",
            "decrypted PS-Msg06 payload contained malformed TLV8",
        )
    })?;
    if tlv_has(&entries, TLV_ERROR) {
        return Err(Error::new(
            "peer_identity_mismatch",
            "decrypted PS-Msg06 payload contained a TLV error response",
        ));
    }

    let id_bytes = tlv_collect(&entries, TLV_IDENTIFIER);
    let peer_id = std::str::from_utf8(&id_bytes)
        .ok()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            Error::new(
                "peer_identity_mismatch",
                "decrypted PS-Msg06 payload was missing a valid peer Identifier",
            )
        })?;
    if peer_id != expected_account_id {
        return Err(Error::new(
            "peer_identity_mismatch",
            "PS-Msg06 peer Identifier did not match peer device accountID",
        ));
    }

    let pk_vec = tlv_collect(&entries, TLV_PUBLIC_KEY);
    let pk_bytes: [u8; 32] = pk_vec.as_slice().try_into().map_err(|_| {
        Error::new(
            "peer_identity_mismatch",
            "decrypted PS-Msg06 payload was missing a 32-byte Ed25519 peer public key",
        )
    })?;
    let verifying_key = VerifyingKey::from_bytes(&pk_bytes).map_err(|_| {
        Error::new(
            "peer_identity_mismatch",
            "decrypted PS-Msg06 peer public key is not a valid Ed25519 key",
        )
    })?;
    if verifying_key.is_weak() {
        return Err(Error::new(
            "peer_identity_mismatch",
            "decrypted PS-Msg06 peer public key is a weak small-order key",
        ));
    }

    let sig_vec = tlv_collect(&entries, TLV_SIGNATURE);
    let sig_bytes: [u8; 64] = sig_vec.as_slice().try_into().map_err(|_| {
        Error::new(
            "peer_identity_mismatch",
            "decrypted PS-Msg06 payload was missing a 64-byte Ed25519 signature",
        )
    })?;
    let signature = Signature::from_bytes(&sig_bytes);

    let accessory_x = derive_hkdf_sha512_32(
        PAIR_SETUP_ACCESSORY_SIGN_SALT,
        srp_session_key,
        PAIR_SETUP_ACCESSORY_SIGN_INFO,
    )?;
    let mut signbuf = Vec::with_capacity(32 + id_bytes.len() + 32);
    signbuf.extend_from_slice(&accessory_x);
    signbuf.extend_from_slice(&id_bytes);
    signbuf.extend_from_slice(&pk_bytes);

    verifying_key
        .verify_strict(&signbuf, &signature)
        .map_err(|_| {
            Error::new(
                "peer_identity_mismatch",
                "PS-Msg06 peer Ed25519 signature verification failed; credential not saved",
            )
        })?;

    Ok((encode_hex(&pk_bytes), peer_id.to_string()))
}

fn verify_pair_verify_peer_identity(
    transcript: &Arc<Mutex<PairingTranscript>>,
    shared_secret: &[u8],
    expected_key: &VerifyingKey,
    expected_peer_id: &str,
    endpoint_label: &str,
) -> Result<()> {
    let (client_ephemeral_pk, server_ephemeral_pk, encrypted_data) = {
        let mut guard = transcript
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        (
            guard.pv_m1_client_pk.take(),
            guard.pv_m2_server_pk.take(),
            guard.pv_m2_encrypted_data.take(),
        )
    };

    let client_ephemeral_pk = client_ephemeral_pk.ok_or_else(|| {
        Error::new(
            "peer_identity_mismatch",
            format!("pair-verify to {endpoint_label} did not capture client ephemeral public key"),
        )
    })?;
    let server_ephemeral_pk = server_ephemeral_pk.ok_or_else(|| {
        Error::new(
            "peer_identity_mismatch",
            format!("pair-verify from {endpoint_label} was missing server ephemeral public key"),
        )
    })?;
    let encrypted_data = encrypted_data.filter(|d| !d.is_empty()).ok_or_else(|| {
        Error::new(
            "peer_identity_mismatch",
            format!(
                "pair-verify from {endpoint_label} was missing PV-Msg02 encrypted peer identity"
            ),
        )
    })?;

    if shared_secret.len() != 32 || shared_secret.iter().all(|&b| b == 0) {
        return Err(Error::new(
            "peer_identity_mismatch",
            format!("pair-verify with {endpoint_label} produced an invalid shared secret"),
        ));
    }

    let okm = derive_hkdf_sha512_32(
        PAIR_VERIFY_ENCRYPT_SALT,
        shared_secret,
        PAIR_VERIFY_ENCRYPT_INFO,
    )?;
    let plaintext = decrypt_chacha20_poly1305(&okm, PV_MSG02_NONCE, &encrypted_data, "PV-Msg02")?;
    let entries = parse_tlv8(&plaintext).map_err(|()| {
        Error::new(
            "peer_identity_mismatch",
            format!("pair-verify from {endpoint_label} returned malformed PV-Msg02 TLV8"),
        )
    })?;
    if tlv_has(&entries, TLV_ERROR) {
        return Err(Error::new(
            "peer_identity_mismatch",
            format!("pair-verify from {endpoint_label} returned an error inside PV-Msg02"),
        ));
    }

    let id_bytes = tlv_collect(&entries, TLV_IDENTIFIER);
    let peer_id = std::str::from_utf8(&id_bytes)
        .ok()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            Error::new(
                "peer_identity_mismatch",
                format!("pair-verify from {endpoint_label} was missing peer Identifier"),
            )
        })?;
    if peer_id != expected_peer_id {
        return Err(Error::new(
            "peer_identity_mismatch",
            format!(
                "remote peer at {endpoint_label} presented a different RemotePairing identity than the paired iPhone"
            ),
        ));
    }

    let sig_vec = tlv_collect(&entries, TLV_SIGNATURE);
    let sig_bytes: [u8; 64] = sig_vec.as_slice().try_into().map_err(|_| {
        Error::new(
            "peer_identity_mismatch",
            format!("pair-verify from {endpoint_label} was missing a 64-byte Ed25519 signature"),
        )
    })?;
    let signature = Signature::from_bytes(&sig_bytes);

    let mut signbuf = Vec::with_capacity(32 + id_bytes.len() + 32);
    signbuf.extend_from_slice(&server_ephemeral_pk);
    signbuf.extend_from_slice(&id_bytes);
    signbuf.extend_from_slice(&client_ephemeral_pk);

    expected_key
        .verify_strict(&signbuf, &signature)
        .map_err(|_| {
            Error::new(
                "peer_identity_mismatch",
                format!(
                    "remote peer at {endpoint_label} failed Ed25519 identity verification; refusing to open tunnel"
                ),
            )
        })
}

fn handshake_reported_udid(handshake: &plist::Value) -> Option<&str> {
    let dict = handshake.as_dictionary()?;
    if let Some(peer_info) = dict.get("peerDeviceInfo").and_then(|v| v.as_dictionary()) {
        for key in ["udid", "UniqueDeviceID", "remotepairing_udid"] {
            if let Some(val) = peer_info
                .get(key)
                .and_then(|v| v.as_string())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                return Some(val);
            }
        }
    }
    for key in ["UniqueDeviceID", "udid"] {
        if let Some(val) = dict
            .get(key)
            .and_then(|v| v.as_string())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return Some(val);
        }
    }
    None
}

/// Lists saved RemotePairing records from [`RemotePairingStore::from_env`].
///
/// # Errors
///
/// Returns [`Error`] if the store path is invalid or unreadable.
pub fn list_remote_pairings() -> Result<Vec<RemotePairingRecord>> {
    RemotePairingStore::from_env().list()
}

/// Explicitly pairs this host with an iOS 27+ iPhone over Wi-Fi or Tailscale RemotePairing.
///
/// Requires explicit user approval on the iPhone (Trust / consent dialog or 6-digit PIN).
/// Persists the authenticated `RpPairingFile` and host metadata in `store` with `0700`/`0600`
/// atomic symlink-safe writes. Never logs keys or secrets.
///
/// # Errors
///
/// Returns [`Error`] on connection refusal, unreachability, timeout, user rejection, invalid PIN,
/// UDID mismatch, or storage failure.
pub async fn pair_remote<F, Fut>(
    endpoint: &RemoteIosHost,
    expected_udid: Option<&str>,
    store: &RemotePairingStore,
    on_wait_user: impl Fn(&str) + Send + Sync + 'static,
    on_pin_prompt: F,
) -> Result<RemotePairOutcome>
where
    F: Fn() -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<String>> + Send + 'static,
{
    let host_name = store.host_name()?;
    let existing = store
        .resolve_for_endpoint(endpoint, expected_udid)
        .ok()
        .and_then(|rec| {
            store
                .load_pairing_file(&rec.udid)
                .ok()
                .map(|pf| (rec, pf.0))
        });

    let addr = endpoint.resolve().await?;
    let tcp = connect_remote_tcp(addr, endpoint).await?;
    let socket = RpPairingSocket::new(tcp);

    let endpoint_clone = endpoint.clone();
    let expected = expected_udid.map(ToString::to_string);
    let outcome = run_remote_pairing_exchange(
        socket,
        host_name,
        existing,
        Some(endpoint_clone),
        expected,
        on_wait_user,
        on_pin_prompt,
    )
    .await?;

    let (record, rp_bytes, already_paired) = outcome;
    store.save_record(&record, &rp_bytes)?;
    Ok(RemotePairOutcome {
        record,
        already_paired,
    })
}

/// Explicitly seeds a RemotePairing credential over USB via
/// `com.apple.dt.remotepairingdeviced.lockdown` so the iPhone can later be driven over Wi-Fi
/// or Tailscale with `--ios-host`.
///
/// # Errors
///
/// Returns [`Error`] if no matching USB iPhone is connected, lockdown pairing is missing or
/// rejected, RemotePairing setup fails, or storage fails.
pub async fn seed_remote_pairing_usb<F, Fut>(
    udid: Option<&str>,
    host_hint: Option<&RemoteIosHost>,
    store: &RemotePairingStore,
    on_wait_user: impl Fn(&str) + Send + Sync + 'static,
    on_pin_prompt: F,
) -> Result<RemotePairOutcome>
where
    F: Fn() -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<String>> + Send + 'static,
{
    let host_name = store.host_name()?;
    let raw_devices = list_raw_devices().await?;
    let dev = match udid.map(str::trim).filter(|s| !s.is_empty()) {
        Some(want) => pick_usb_device(raw_devices, want)?,
        None => {
            let usb_only: Vec<_> = raw_devices
                .into_iter()
                .filter(|d| matches!(d.connection_type, idevice::usbmuxd::Connection::Usb))
                .collect();
            match usb_only.len() {
                0 => {
                    return Err(Error::new(
                        "no_device",
                        "no USB-attached iPhone found via usbmuxd; connect over USB or omit --usb to pair over Wi-Fi/Tailscale",
                    ));
                }
                1 => usb_only.into_iter().next().unwrap(),
                n => {
                    return Err(Error::new(
                        "ambiguous_device",
                        format!("{n} USB iPhones attached; pass --udid <udid>"),
                    ));
                }
            }
        }
    };

    let lockdown_store = DefaultPairingStore::from_env();
    let Some(lockdown_bytes) = lockdown_store.get(&dev.udid).await? else {
        return Err(Error::new(
            "untrusted",
            "this computer is not paired with the USB iPhone yet; unlock it and tap Trust first",
        ));
    };
    let lockdown_pf = PairingFile::from_bytes(&lockdown_bytes).map_err(|_| {
        Error::new(
            "pairing",
            "stored USB lockdown pairing record did not parse",
        )
    })?;

    let existing = store
        .list()?
        .into_iter()
        .find(|r| same_udid(&r.udid, &dev.udid))
        .and_then(|rec| {
            store
                .load_pairing_file(&rec.udid)
                .ok()
                .map(|pf| (rec, pf.0))
        });

    let rp_service = bounded(
        "remote pairing usb service",
        STEP_TIMEOUT,
        quiet(async {
            let prov = PairedProvider::new(provider(&dev), lockdown_pf);
            RemotePairingLockdownService::connect(&prov)
                .await
                .map_err(map_rp_err("connect remotepairingdeviced over USB"))
        }),
    )
    .await?;

    let socket = rp_service
        .idevice
        .get_socket()
        .ok_or_else(|| Error::new("transport", "USB remotepairingdeviced returned no socket"))?;
    let rp_socket = RpPairingSocket::new(socket);

    let (record, rp_bytes, already_paired) = run_remote_pairing_exchange(
        rp_socket,
        host_name,
        existing,
        host_hint.cloned(),
        Some(dev.udid.clone()),
        on_wait_user,
        on_pin_prompt,
    )
    .await?;

    store.save_record(&record, &rp_bytes)?;
    Ok(RemotePairOutcome {
        record,
        already_paired,
    })
}

async fn run_remote_pairing_exchange<R, F, Fut>(
    socket: R,
    host_name: String,
    existing: Option<(RemotePairingRecord, RpPairingFile)>,
    endpoint: Option<RemoteIosHost>,
    expected_udid: Option<String>,
    on_wait_user: impl Fn(&str) + Send + Sync + 'static,
    on_pin_prompt: F,
) -> Result<(RemotePairingRecord, Vec<u8>, bool)>
where
    R: RpPairingSocketProvider + Send + 'static,
    F: Fn() -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<String>> + Send + 'static,
{
    let task = AbortOnDrop(tokio::spawn(quiet(async move {
        let endpoint_label = endpoint.as_ref().map_or_else(
            || "USB RemotePairing peer".to_string(),
            RemoteIosHost::normalized,
        );
        let (inspecting, transcript) = InspectingPairingSocket::new(socket);
        let mut rp = RemotePairingClient::new(inspecting, &host_name);
        let handshake = rp
            .attempt_pair_verify()
            .await
            .map_err(map_rp_err("RemotePairing handshake"))?;

        let handshake_udid = handshake_reported_udid(&handshake).map(ToString::to_string);
        if let (Some(got), Some(want)) = (handshake_udid.as_deref(), expected_udid.as_deref())
            && !same_udid(got, want)
        {
            return Err(Error::new(
                "device_mismatch",
                format!(
                    "remote peer at {endpoint_label} reported UDID {got}, not expected --udid {want}"
                ),
            ));
        }

        let mut pf = if let Some((mut existing_record, mut existing_pf)) = existing
            && let Some((stored_key, stored_peer_id)) = parse_stored_peer_identity(&existing_record)
        {
            if let Some(got) = handshake_udid.as_deref()
                && !same_udid(got, &existing_record.udid)
            {
                return Err(Error::new(
                    "peer_identity_mismatch",
                    format!(
                        "remote peer at {endpoint_label} reported UDID {got}, not paired UDID {}",
                        existing_record.udid
                    ),
                ));
            }
            match rp.validate_pairing(&mut existing_pf).await {
                Ok(()) => {
                    verify_pair_verify_peer_identity(
                        &transcript,
                        rp.encryption_key(),
                        &stored_key,
                        &stored_peer_id,
                        &endpoint_label,
                    )?;
                    if let Some(ep) = endpoint {
                        existing_record.host = Some(ep.host);
                        existing_record.port = ep.port;
                    }
                    existing_record.paired_at_unix = now_unix_secs();
                    let rp_bytes = serialize_rp_pairing_file_quiet(&existing_pf);
                    return Ok((existing_record, rp_bytes, true));
                }
                Err(IdeviceError::RemotePairing(RemotePairingError::PairVerifyFailed)) => {
                    RpPairingFile::generate(&host_name)
                }
                Err(err) => return Err(map_rp_err("RemotePairing verify")(err)),
            }
        } else {
            let mut probe_pf = RpPairingFile::generate(&host_name);
            match rp.validate_pairing(&mut probe_pf).await {
                Err(IdeviceError::RemotePairing(RemotePairingError::PairVerifyFailed)) => probe_pf,
                Ok(()) => {
                    return Err(Error::new(
                        "pairing",
                        "unexpected pair-verify acceptance for an unstored key",
                    ));
                }
                Err(err) => return Err(map_rp_err("RemotePairing verify")(err)),
            }
        };

        on_wait_user(
            "Unlock your iPhone and approve the pairing prompt (or enter the 6-digit PIN if shown)",
        );

        let (pin_err_tx, mut pin_err_rx) = tokio::sync::oneshot::channel::<Error>();
        let pin_err_tx = Arc::new(Mutex::new(Some(pin_err_tx)));
        // INVARIANT: Keep one sender Arc alive past `request_pair_consent` dropping `pin_cb`.
        let _pin_err_tx_guard = Arc::clone(&pin_err_tx);
        let on_pin = Arc::new(on_pin_prompt);
        let pin_cb = move || {
            let on_pin = Arc::clone(&on_pin);
            let pin_err_tx = Arc::clone(&pin_err_tx);
            async move {
                match on_pin().await.and_then(|raw| validate_remote_pin(&raw)) {
                    Ok(valid_pin) => valid_pin,
                    Err(err) => {
                        if let Some(tx) = pin_err_tx
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner)
                            .take()
                        {
                            let _ = tx.send(err);
                        }
                        std::future::pending::<String>().await
                    }
                }
            }
        };

        let pair_res = tokio::select! {
            res = rp.pair(&mut pf, pin_cb) => res.map_err(map_rp_err("RemotePairing setup")),
            Ok(err) = &mut pin_err_rx => Err(err),
        };
        drop(_pin_err_tx_guard);
        pair_res?;

        let peer = rp
            .paired_peer_device()
            .map_err(map_rp_err("RemotePairing peer info"))?
            .clone();
        let peer_udid = validate_udid_key(&peer.remotepairing_udid)?.to_string();
        if let Some(want) = expected_udid.as_deref()
            && !same_udid(&peer_udid, want)
        {
            return Err(Error::new(
                "device_mismatch",
                format!(
                    "paired iPhone UDID {peer_udid} does not match expected --udid {want}; credential not saved"
                ),
            ));
        }
        if let Some(got) = handshake_udid.as_deref()
            && !same_udid(got, &peer_udid)
        {
            return Err(Error::new(
                "peer_identity_mismatch",
                format!(
                    "handshake UDID {got} did not match paired peer UDID {peer_udid}; credential not saved"
                ),
            ));
        }

        let (peer_public_key, peer_identifier) =
            verify_pair_setup_peer_identity(&transcript, rp.encryption_key(), &peer.account_id)?;

        let record = RemotePairingRecord {
            udid: peer_udid,
            host: endpoint.as_ref().map(|ep| ep.host.clone()),
            port: endpoint.map_or(DEFAULT_REMOTE_PAIRING_PORT, |ep| ep.port),
            name: (!peer.name.trim().is_empty()).then_some(peer.name),
            model: (!peer.model.trim().is_empty()).then_some(peer.model),
            peer_public_key: Some(peer_public_key),
            peer_identifier: Some(peer_identifier),
            paired_at_unix: now_unix_secs(),
        };
        let rp_bytes = serialize_rp_pairing_file_quiet(&pf);
        Ok((record, rp_bytes, false))
    })));

    bounded(
        "RemotePairing setup",
        REMOTE_PAIR_SETUP_TIMEOUT,
        async move {
            task.join().await.unwrap_or_else(|err| {
                Err(Error::new(
                    "pairing",
                    if err.is_panic() {
                        "RemotePairing setup aborted after an internal protocol error"
                    } else {
                        "RemotePairing setup was cancelled"
                    },
                ))
            })
        },
    )
    .await
}

/// Builds a [`NetOpener`] that opens an authenticated TLS-PSK CoreDevice tunnel over
/// Wi-Fi or Tailscale for [`crate::ConnectOptions::network`].
///
/// Validates upfront that a stored `RpPairingFile` exists in `store`. Never silently
/// re-pairs if the iPhone rejects the stored credential.
///
/// # Errors
///
/// Returns [`Error`] with code `unpaired`, `ambiguous_device`, or `pairing` if no valid
/// stored RemotePairing credential is available.
pub fn remote_net_opener(
    endpoint: RemoteIosHost,
    udid: Option<String>,
    store: RemotePairingStore,
) -> Result<NetOpener> {
    let record = store.resolve_for_endpoint(&endpoint, udid.as_deref())?;
    let (expected_peer_key, expected_peer_id) = require_stored_peer_identity(&record, &endpoint)?;
    let SecretPairingFile(mut pf) = store.load_pairing_file(&record.udid)?;
    let host_name = store.host_name()?;
    let expected_udid = record.udid;

    Ok(Box::new(move || {
        Box::pin(async move {
            let addr = endpoint.resolve().await?;
            let control_tcp = connect_remote_tcp(addr, &endpoint).await?;

            let endpoint_for_err = endpoint.clone();
            let expected_udid_for_keepalive = expected_udid.clone();
            let task = AbortOnDrop(tokio::spawn(quiet(async move {
                let (inspecting, transcript) =
                    InspectingPairingSocket::new(RpPairingSocket::new(control_tcp));
                let mut rp = RemotePairingClient::new(inspecting, &host_name);
                let handshake = rp
                    .attempt_pair_verify()
                    .await
                    .map_err(map_rp_err("RemotePairing handshake"))?;

                if let Some(got) = handshake_reported_udid(&handshake)
                    && !same_udid(got, &expected_udid)
                {
                    return Err(Error::new(
                        "peer_identity_mismatch",
                        format!(
                            "remote host {} reported UDID {got}, not paired UDID {expected_udid}",
                            endpoint_for_err.normalized()
                        ),
                    ));
                }

                match rp.validate_pairing(&mut pf).await {
                    Ok(()) => {}
                    Err(IdeviceError::RemotePairing(
                        RemotePairingError::PairVerifyFailed
                        | RemotePairingError::PairingRejected(_),
                    )) => {
                        return Err(Error::new(
                            "pairing_rejected",
                            format!(
                                "the iPhone at {} rejected the stored RemotePairing credential; re-pair explicitly with `phone devices pair-remote {}`",
                                endpoint_for_err.normalized(),
                                endpoint_for_err.display_for_cli()
                            ),
                        ));
                    }
                    Err(err) => return Err(map_rp_err("RemotePairing pair-verify")(err)),
                }

                // INVARIANT: Verify PV-Msg02 peer Ed25519 signature and Identifier against the
                // stored pairing record BEFORE calling create_tcp_listener() or opening any tunnel.
                verify_pair_verify_peer_identity(
                    &transcript,
                    rp.encryption_key(),
                    &expected_peer_key,
                    &expected_peer_id,
                    &endpoint_for_err.normalized(),
                )?;

                let tunnel_port = rp
                    .create_tcp_listener()
                    .await
                    .map_err(map_rp_err("RemotePairing createListener"))?;
                if tunnel_port == 0 {
                    return Err(Error::new(
                        "transport",
                        "RemotePairing createListener returned port 0",
                    ));
                }

                let tunnel_addr = SocketAddr::new(addr.ip(), tunnel_port);
                let tunnel_tcp = connect_remote_tcp(tunnel_addr, &endpoint_for_err).await?;
                let cd_tunnel = connect_tls_psk_tunnel_native(tunnel_tcp, rp.encryption_key())
                    .await
                    .map_err(map_rp_err("RemotePairing TLS-PSK tunnel"))?;

                let client_ip: IpAddr = cd_tunnel.info.client_address.parse().map_err(|_| {
                    Error::new(
                        "transport",
                        "RemotePairing CDTunnel returned an invalid client IPv6 address",
                    )
                })?;
                let server_ip: IpAddr = cd_tunnel.info.server_address.parse().map_err(|_| {
                    Error::new(
                        "transport",
                        "RemotePairing CDTunnel returned an invalid server IPv6 address",
                    )
                })?;
                let rsd_port = cd_tunnel.info.server_rsd_port;
                if rsd_port == 0 {
                    return Err(Error::new(
                        "transport",
                        "RemotePairing CDTunnel returned RSD port 0",
                    ));
                }

                let stream: Box<dyn crate::ReadWrite> = Box::new(cd_tunnel.into_inner());
                Ok((stream, client_ip, server_ip, rsd_port, rp))
            })));

            let (stream, client_ip, server_ip, rsd_port, rp) = bounded(
                "RemotePairing tunnel",
                REMOTE_PAIR_VERIFY_TIMEOUT,
                async move {
                    task.join().await.unwrap_or_else(|err| {
                        Err(Error::new(
                            "transport",
                            if err.is_panic() {
                                "RemotePairing tunnel aborted after an internal protocol error"
                            } else {
                                "RemotePairing tunnel task cancelled"
                            },
                        ))
                    })
                },
            )
            .await?;

            Ok(NetTunnel {
                stream,
                client_ip,
                server_ip,
                rsd_port,
                keepalive: Box::new(RemotePairingKeepalive {
                    _client: rp,
                    expected_udid: expected_udid_for_keepalive,
                }),
            })
        })
    }))
}

/// Probes an explicitly targeted RemotePairing iOS host without starting the display stream
/// or auto-pairing.
pub async fn doctor_remote(
    endpoint: &RemoteIosHost,
    udid: Option<&str>,
    store: &RemotePairingStore,
) -> RemoteDoctorReport {
    Box::pin(doctor_remote_inner(endpoint, udid, store)).await
}

async fn doctor_remote_inner(
    endpoint: &RemoteIosHost,
    udid: Option<&str>,
    store: &RemotePairingStore,
) -> RemoteDoctorReport {
    let record = match store.resolve_for_endpoint(endpoint, udid) {
        Ok(rec) => rec,
        Err(err) => {
            return RemoteDoctorReport {
                endpoint: endpoint.normalized(),
                paired_locally: false,
                ready: false,
                device: None,
                error_code: Some(err.code.to_string()),
                summary: err.message,
                fix: Some(format!(
                    "Run `phone devices pair-remote {}` to pair explicitly with this iPhone.",
                    endpoint.display_for_cli()
                )),
            };
        }
    };

    let opener = match remote_net_opener(endpoint.clone(), Some(record.udid.clone()), store.clone())
    {
        Ok(op) => op,
        Err(err) => {
            return RemoteDoctorReport {
                endpoint: endpoint.normalized(),
                paired_locally: false,
                ready: false,
                device: None,
                error_code: Some(err.code.to_string()),
                summary: err.message,
                fix: Some(format!(
                    "Run `phone devices pair-remote {}` to refresh this pairing record.",
                    endpoint.display_for_cli()
                )),
            };
        }
    };

    let probe_fut = Box::pin(async move {
        let net = opener().await?;
        let NetTunnel {
            stream,
            client_ip,
            server_ip,
            rsd_port,
            keepalive: _keepalive,
        } = net;
        let adapter = boxed_net_adapter(stream, client_ip, server_ip);
        let mut conn = rsd(adapter, rsd_port).await?;
        if let Some(got) = conn
            .1
            .properties
            .get("UniqueDeviceID")
            .and_then(|v| v.as_string())
            && !same_udid(got, &record.udid)
        {
            return Err(Error::new(
                "peer_identity_mismatch",
                format!(
                    "remote host {} reached iPhone {got}, not paired UDID {}",
                    endpoint.normalized(),
                    record.udid
                ),
            ));
        }

        let mut ld = LockdownClient::connect_rsd(&mut conn.0, &mut conn.1)
            .await
            .map_err(map_rp_err("lockdown over RSD"))?;
        let dev_mode = ld
            .get_value(
                Some("DeveloperModeStatus"),
                Some("com.apple.security.mac.amfi"),
            )
            .await
            .ok()
            .and_then(|v| v.as_boolean());
        let info = lockdown_info(&mut ld).await;
        let _ = ld.shutdown().await;

        let missing_ddi = ddi::missing_services(&conn.1);
        let ddi_ready = missing_ddi.is_empty();
        let webinspector_ready = WEBINSPECTOR_RSD_SERVICES
            .iter()
            .any(|svc| conn.1.services.contains_key(*svc));

        let mut issues = Vec::new();
        let (udid_out, device_name, model, ios_version, ios_supported, developer_mode) = match info
        {
            Ok(phone) => {
                let supported = ios_major(&phone.ios_version) >= 27;
                if !supported {
                    issues.push(format!(
                        "iOS {} detected; iOS 27 or later is required for zero-Xcode native control",
                        phone.ios_version
                    ));
                }
                (
                    phone.udid,
                    (!phone.name.is_empty()).then_some(phone.name),
                    (!phone.model.is_empty()).then_some(phone.model),
                    (!phone.ios_version.is_empty()).then_some(phone.ios_version),
                    Some(supported),
                    dev_mode.or(Some(true)),
                )
            }
            Err(err) if err.code == "developer_mode_off" => {
                issues.push(
                    "Developer Mode is off; enable Settings > Privacy & Security > Developer Mode"
                        .to_string(),
                );
                (
                    record.udid.clone(),
                    record.name.clone(),
                    record.model.clone(),
                    None,
                    None,
                    Some(false),
                )
            }
            Err(err) => return Err(err),
        };

        if !ddi_ready {
            issues.push(
                "Developer Disk Image services are not mounted yet (will auto-install on first connect)"
                    .to_string(),
            );
        }

        Ok(DoctorDevice {
            udid: udid_out,
            device_id: 0,
            connection: DeviceConnection::Network {
                address: endpoint.normalized(),
            },
            ios_version,
            model,
            ios_supported,
            paired: true,
            device_name,
            developer_mode,
            ddi_ready: Some(ddi_ready),
            webinspector_ready: Some(webinspector_ready),
            issues,
        })
    });
    let probe_res = bounded("doctor remote", REMOTE_DOCTOR_TIMEOUT, probe_fut).await;

    match probe_res {
        Ok(device) => {
            let ready = device.ios_supported == Some(true)
                && device.paired
                && device.developer_mode != Some(false);
            let label = device
                .device_name
                .as_deref()
                .or(device.model.as_deref())
                .unwrap_or(&device.udid);
            let ver = device.ios_version.as_deref().unwrap_or("unknown");
            let summary = if ready {
                format!(
                    "ready: {label} (iOS {ver}) reachable over RemotePairing at {}",
                    endpoint.normalized()
                )
            } else {
                format!(
                    "RemotePairing tunnel connected to {label} at {}, but setup action is needed",
                    endpoint.normalized()
                )
            };
            let fix = (!ready && !device.issues.is_empty()).then(|| device.issues.join(". "));
            RemoteDoctorReport {
                endpoint: endpoint.normalized(),
                paired_locally: true,
                ready,
                device: Some(device),
                error_code: None,
                summary,
                fix,
            }
        }
        Err(err) => {
            let fix = match err.code {
                "peer_identity_mismatch" => format!(
                    "Verify the endpoint {} is the expected paired iPhone, or re-pair explicitly with `phone devices pair-remote {}`.",
                    endpoint.normalized(),
                    endpoint.display_for_cli()
                ),
                "pairing_rejected" | "unpaired" => format!(
                    "Re-pair explicitly with `phone devices pair-remote {}`.",
                    endpoint.display_for_cli()
                ),
                "refused" | "unreachable" | "timeout" => format!(
                    "Verify the iPhone is unlocked, online on Wi-Fi or Tailscale, and reachable at {}.",
                    endpoint.normalized()
                ),
                _ => format!(
                    "Verify RemotePairing connectivity to {} and rerun `phone --ios-host {} doctor ios`.",
                    endpoint.normalized(),
                    endpoint.display_for_cli()
                ),
            };
            RemoteDoctorReport {
                endpoint: endpoint.normalized(),
                paired_locally: true,
                ready: false,
                device: None,
                error_code: Some(err.code.to_string()),
                summary: err.message,
                fix: Some(fix),
            }
        }
    }
}

async fn connect_remote_tcp(addr: SocketAddr, endpoint: &RemoteIosHost) -> Result<TcpStream> {
    let stream = bounded(
        "connect remote iOS host",
        REMOTE_TCP_CONNECT_TIMEOUT,
        async move {
            TcpStream::connect(addr).await.map_err(|err| {
                let code = match err.kind() {
                    ErrorKind::ConnectionRefused => "refused",
                    ErrorKind::TimedOut => "timeout",
                    ErrorKind::NetworkUnreachable
                    | ErrorKind::HostUnreachable
                    | ErrorKind::AddrNotAvailable => "unreachable",
                    _ => "unreachable",
                };
                Error::new(
                    code,
                    format!(
                        "cannot connect to remote iOS host {} ({addr}): {err}",
                        endpoint.normalized()
                    ),
                )
            })
        },
    )
    .await?;
    let _ = stream.set_nodelay(true);
    Ok(stream)
}

fn map_rp_err(ctx: &'static str) -> impl FnOnce(IdeviceError) -> Error {
    move |err| match err {
        IdeviceError::RemotePairing(RemotePairingError::PairVerifyFailed) => {
            Error::new("pairing_rejected", format!("{ctx}: pair-verify failed"))
        }
        IdeviceError::RemotePairing(RemotePairingError::PairingRejected(reason)) => {
            let clean = reason.trim();
            if clean.is_empty() {
                Error::new(
                    "pairing_rejected",
                    format!("{ctx}: pairing rejected by the iPhone"),
                )
            } else {
                Error::new(
                    "pairing_rejected",
                    format!("{ctx}: pairing rejected by the iPhone ({clean})"),
                )
            }
        }
        IdeviceError::RemotePairing(RemotePairingError::SrpAuthFailed) => Error::new(
            "pairing_rejected",
            format!("{ctx}: RemotePairing PIN or SRP authentication failed"),
        ),
        IdeviceError::RemotePairing(_) => {
            Error::new("pairing", format!("{ctx}: RemotePairing protocol error"))
        }
        IdeviceError::Socket(io_err) => {
            let code = match io_err.kind() {
                ErrorKind::ConnectionRefused => "refused",
                ErrorKind::TimedOut => "timeout",
                ErrorKind::NetworkUnreachable | ErrorKind::HostUnreachable => "unreachable",
                _ => "transport",
            };
            Error::new(code, format!("{ctx}: {io_err}"))
        }
        IdeviceError::Timeout => Error::new("timeout", format!("{ctx}: timed out")),
        IdeviceError::Plist(_) => {
            Error::new("pairing", format!("{ctx}: malformed RemotePairing plist"))
        }
        other => Error::new("transport", format!("{ctx}: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_remote_ios_host_accepts_ipv4_ipv6_and_hostnames() {
        let ipv4 = parse_remote_ios_host("100.92.14.8").unwrap();
        assert_eq!(ipv4.host, "100.92.14.8");
        assert_eq!(ipv4.port, DEFAULT_REMOTE_PAIRING_PORT);
        assert_eq!(ipv4.normalized(), "100.92.14.8:49152");
        assert_eq!(ipv4.display_for_cli(), "100.92.14.8");

        let ipv4_port = parse_remote_ios_host("192.168.1.42:55123").unwrap();
        assert_eq!(ipv4_port.host, "192.168.1.42");
        assert_eq!(ipv4_port.port, 55123);
        assert_eq!(ipv4_port.display_for_cli(), "192.168.1.42:55123");

        let ipv6 = parse_remote_ios_host("fd7a:115c:a1e0::1").unwrap();
        assert_eq!(ipv6.host, "fd7a:115c:a1e0::1");
        assert_eq!(ipv6.port, DEFAULT_REMOTE_PAIRING_PORT);
        assert_eq!(ipv6.normalized(), "[fd7a:115c:a1e0::1]:49152");

        let ipv6_port = parse_remote_ios_host("[fd7a:115c:a1e0::1]:49200").unwrap();
        assert_eq!(ipv6_port.host, "fd7a:115c:a1e0::1");
        assert_eq!(ipv6_port.port, 49200);
        assert_eq!(ipv6_port.display_for_cli(), "[fd7a:115c:a1e0::1]:49200");

        let ts = parse_remote_ios_host("iPhone-Air.Tail1234.ts.net").unwrap();
        assert_eq!(ts.host, "iphone-air.tail1234.ts.net");
        assert_eq!(ts.port, DEFAULT_REMOTE_PAIRING_PORT);

        let local = parse_remote_ios_host("127.0.0.1:49152").unwrap();
        assert_eq!(local.host, "127.0.0.1");
        assert_eq!(local.port, 49152);
    }

    #[test]
    fn parse_remote_ios_host_rejects_schemes_paths_whitespace_and_bad_ports() {
        for bad in [
            "",
            "   ",
            "http://100.64.0.1",
            "tcp://100.64.0.1:49152",
            "100.64.0.1/path",
            "100.64.0.1?a=1",
            "user@100.64.0.1",
            "100.64.0.1:0",
            "100.64.0.1:99999",
            "100.64.0.1:abc",
            "100.64.0.1:",
            "100.64.0.1 49152",
            "100.64.0.1\n",
            "0.0.0.0",
            "::",
            "[::]:49152",
            "[fd7a::1",
            "fd7a::1]",
            "[]",
            "bad..host",
            "-bad.host",
            "bad-.host",
        ] {
            let err = parse_remote_ios_host(bad).unwrap_err();
            assert_eq!(err.code, "bad_request", "expected bad_request for {bad:?}");
        }
    }

    #[test]
    fn validate_remote_pin_checks_six_digits_without_echoing_secret() {
        assert_eq!(validate_remote_pin(" 123456 ").unwrap(), "123456");
        for bad in ["", "12345", "1234567", "12345a", "abcdef"] {
            let err = validate_remote_pin(bad).unwrap_err();
            assert_eq!(err.code, "bad_request");
            assert!(
                !err.message.contains(bad) || bad.is_empty(),
                "error message must not echo PIN input"
            );
        }
    }

    #[test]
    fn remote_pairing_store_perms_atomic_write_symlink_and_secret_safety() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("remote-pairings");
        let store = RemotePairingStore::new(&dir);

        let host_a = store.host_name().unwrap();
        assert!(host_a.starts_with("phone-cli-"));
        assert_eq!(store.host_name().unwrap(), host_a);

        // Fresh store has its own unique host_name so two machines never collide.
        let store_b = RemotePairingStore::new(tmp.path().join("remote-pairings-b"));
        let host_b = store_b.host_name().unwrap();
        assert_ne!(host_a, host_b);

        let mut pf = RpPairingFile::generate(&host_a);
        pf.alt_irk = Some(vec![0x5Au8; 16]);
        let secret_priv_hex = format!("{:02x?}", pf.private_key_bytes());
        let rp_bytes = serialize_rp_pairing_file_quiet(&pf);

        let record = RemotePairingRecord {
            udid: "00008140-001A2B3C4D5E6F00".to_string(),
            host: Some("100.92.14.8".to_string()),
            port: DEFAULT_REMOTE_PAIRING_PORT,
            name: Some("iPhone Air".to_string()),
            model: Some("iPhone18,4".to_string()),
            peer_public_key: Some(encode_hex(
                test_signing_key(0x31).verifying_key().as_bytes(),
            )),
            peer_identifier: Some("peer-account-store-test".to_string()),
            paired_at_unix: 1_700_000_000,
        };
        store.save_record(&record, &rp_bytes).unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let dir_mode = std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
            assert_eq!(dir_mode, 0o700);
            let cred_mode = std::fs::metadata(dir.join("00008140-001A2B3C4D5E6F00.rppairing"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(cred_mode, 0o600);
            let idx_mode = std::fs::metadata(dir.join(INDEX_FILE))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(idx_mode, 0o600);
        }

        // Index JSON and Debug/Serialize output must never contain private key material.
        let idx_raw = std::fs::read_to_string(dir.join(INDEX_FILE)).unwrap();
        assert!(!idx_raw.contains("private_key"));
        assert!(!idx_raw.contains("alt_irk"));
        let debug_str = format!("{record:?}");
        assert!(!debug_str.contains(&secret_priv_hex));

        // SecretPairingFile Debug is redacted.
        let loaded = store.load_pairing_file(&record.udid).unwrap();
        let secret_debug = format!("{loaded:?}");
        assert_eq!(secret_debug, "SecretPairingFile(<redacted>)");
        assert!(!secret_debug.contains(&secret_priv_hex));

        let listed = store.list().unwrap();
        assert_eq!(listed, vec![record.clone()]);

        let ep = parse_remote_ios_host("100.92.14.8").unwrap();
        let resolved = store.resolve_for_endpoint(&ep, None).unwrap();
        assert_eq!(resolved, record);

        // Unpaired host must fail with `unpaired` and never auto-pair.
        let other_ep = parse_remote_ios_host("100.92.14.9").unwrap();
        let err = remote_net_opener(other_ep, None, store.clone())
            .err()
            .expect("unpaired host must fail");
        assert_eq!(err.code, "unpaired");
        assert!(err.message.contains("pair-remote"));

        // Relative paths and traversal UDIDs are rejected.
        let rel = RemotePairingStore::new("relative/dir");
        assert!(rel.list().is_err());
        let bad_rec = RemotePairingRecord {
            udid: "../escape".to_string(),
            ..record.clone()
        };
        assert!(store.save_record(&bad_rec, &rp_bytes).is_err());

        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            let outside = tmp.path().join("outside.rppairing");
            std::fs::write(&outside, &rp_bytes).unwrap();
            symlink(&outside, dir.join("SYMLINK-UDID.rppairing")).unwrap();
            let sym_rec = RemotePairingRecord {
                udid: "SYMLINK-UDID".to_string(),
                ..record.clone()
            };
            assert!(store.save_record(&sym_rec, &rp_bytes).is_err());
            assert!(store.load_pairing_file("SYMLINK-UDID").is_err());

            let link_dir = tmp.path().join("link-store");
            symlink(&dir, &link_dir).unwrap();
            let link_store = RemotePairingStore::new(&link_dir);
            assert!(link_store.list().is_err());

            // Refuse intermediate directory symlinks (both existing and uncreated leaf paths).
            let real_parent = tmp.path().join("real-parent");
            std::fs::create_dir_all(real_parent.join("existing-store")).unwrap();
            let sym_parent = tmp.path().join("sym-parent");
            symlink(&real_parent, &sym_parent).unwrap();

            let nested_new = RemotePairingStore::new(sym_parent.join("new-sub").join("rp"));
            assert!(nested_new.list().is_err());
            assert!(nested_new.host_name().is_err());
            assert!(nested_new.save_record(&record, &rp_bytes).is_err());
            assert!(
                !real_parent.join("new-sub").exists(),
                "must never create directories through an intermediate symlink"
            );

            let nested_existing = RemotePairingStore::new(sym_parent.join("existing-store"));
            assert!(nested_existing.list().is_err());
            assert!(nested_existing.save_record(&record, &rp_bytes).is_err());
        }

        // Remove by host cleans up both credential file and index entry.
        let removed = store.remove("100.92.14.8").unwrap();
        assert_eq!(removed.udid, record.udid);
        assert!(store.list().unwrap().is_empty());
        assert!(!dir.join("00008140-001A2B3C4D5E6F00.rppairing").exists());
    }

    #[tokio::test]
    async fn remote_net_opener_reports_pairing_rejected_without_autopairing() {
        // Loopback mock server speaking RPPairing handshake + verifyManualPairing ErrorResponse.
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();

            async fn read_frame(sock: &mut TcpStream) -> serde_json::Value {
                let mut magic = [0u8; 9];
                sock.read_exact(&mut magic).await.unwrap();
                assert_eq!(&magic, b"RPPairing");
                let mut len = [0u8; 2];
                sock.read_exact(&mut len).await.unwrap();
                let mut body = vec![0u8; u16::from_be_bytes(len) as usize];
                sock.read_exact(&mut body).await.unwrap();
                serde_json::from_slice(&body).unwrap()
            }

            async fn write_frame(sock: &mut TcpStream, val: serde_json::Value) {
                let body = serde_json::to_vec(&val).unwrap();
                sock.write_all(b"RPPairing").await.unwrap();
                sock.write_all(&(body.len() as u16).to_be_bytes())
                    .await
                    .unwrap();
                sock.write_all(&body).await.unwrap();
                sock.flush().await.unwrap();
            }

            // 1. Handshake
            let hs = read_frame(&mut sock).await;
            assert!(hs["message"]["plain"]["_0"]["request"]["_0"]["handshake"].is_object());
            write_frame(
                &mut sock,
                serde_json::json!({
                    "message": {
                        "plain": {
                            "_0": {
                                "response": {
                                    "_1": {
                                        "handshake": {
                                            "_0": { "wireProtocolVersion": 19 }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    "originatedBy": "device",
                    "sequenceNumber": 0
                }),
            )
            .await;

            // 2. verifyManualPairing M1 -> respond with TLV8 ErrorResponse (type=0x07, len=1, val=0x02)
            let verify = read_frame(&mut sock).await;
            assert_eq!(
                verify["message"]["plain"]["_0"]["event"]["_0"]["pairingData"]["_0"]["kind"],
                "verifyManualPairing"
            );
            // State=0x02 (0x06, 0x01, 0x02), ErrorResponse=0x02 (0x07, 0x01, 0x02) -> base64 "BgECBwEC"
            write_frame(
                &mut sock,
                serde_json::json!({
                    "message": {
                        "plain": {
                            "_0": {
                                "event": {
                                    "_0": {
                                        "pairingData": {
                                            "_0": {
                                                "data": "BgECBwEC",
                                                "kind": "verifyManualPairing",
                                                "startNewSession": false
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    "originatedBy": "device",
                    "sequenceNumber": 1
                }),
            )
            .await;

            // 3. Client sends pairVerifyFailed and MUST close without sending setupManualPairing.
            let failed = read_frame(&mut sock).await;
            assert!(
                failed["message"]["plain"]["_0"]["event"]["_0"]["pairVerifyFailed"].is_object()
            );
            let mut extra = [0u8; 16];
            let n = sock.read(&mut extra).await.unwrap_or(0);
            assert_eq!(n, 0, "client must never auto-pair after pair-verify fails");
        });

        let tmp = tempfile::tempdir().unwrap();
        let store = RemotePairingStore::new(tmp.path().join("rp"));
        let host_name = store.host_name().unwrap();
        let pf = RpPairingFile::generate(&host_name);
        let rp_bytes = serialize_rp_pairing_file_quiet(&pf);
        let record = RemotePairingRecord {
            udid: "00008140-0011223344556677".to_string(),
            host: Some("127.0.0.1".to_string()),
            port: addr.port(),
            name: Some("Loopback iPhone".to_string()),
            model: Some("iPhone18,4".to_string()),
            peer_public_key: Some(encode_hex(
                test_signing_key(0x32).verifying_key().as_bytes(),
            )),
            peer_identifier: Some("loopback-peer-reject".to_string()),
            paired_at_unix: 1_700_000_000,
        };
        store.save_record(&record, &rp_bytes).unwrap();

        let ep = parse_remote_ios_host(&format!("127.0.0.1:{}", addr.port())).unwrap();
        let opener = remote_net_opener(ep, None, store).unwrap();
        let err = opener().await.err().expect("verify rejection must fail");
        assert_eq!(err.code, "pairing_rejected");
        assert!(err.message.contains("pair-remote"));
        server.await.unwrap();
    }

    #[tokio::test]
    async fn remote_net_opener_maps_closed_port_to_refused() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);

        let tmp = tempfile::tempdir().unwrap();
        let store = RemotePairingStore::new(tmp.path().join("rp-refused"));
        let host_name = store.host_name().unwrap();
        let pf = RpPairingFile::generate(&host_name);
        let rp_bytes = serialize_rp_pairing_file_quiet(&pf);
        let record = RemotePairingRecord {
            udid: "00008140-00AABBCCDDEEFF00".to_string(),
            host: Some("127.0.0.1".to_string()),
            port,
            name: None,
            model: None,
            peer_public_key: Some(encode_hex(
                test_signing_key(0x33).verifying_key().as_bytes(),
            )),
            peer_identifier: Some("loopback-peer-refused".to_string()),
            paired_at_unix: 1_700_000_000,
        };
        store.save_record(&record, &rp_bytes).unwrap();

        let ep = parse_remote_ios_host(&format!("127.0.0.1:{port}")).unwrap();
        let opener = remote_net_opener(ep, None, store).unwrap();
        let err = opener().await.err().expect("closed port must fail");
        assert_eq!(err.code, "refused");
    }

    #[test]
    fn parse_rp_pairing_file_quiet_emits_zero_tracing_events() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tracing::Subscriber;

        struct CountingSubscriber(Arc<AtomicUsize>);
        impl Subscriber for CountingSubscriber {
            fn enabled(&self, _: &tracing::Metadata<'_>) -> bool {
                true
            }
            fn new_span(&self, _: &tracing::span::Attributes<'_>) -> tracing::span::Id {
                tracing::span::Id::from_u64(1)
            }
            fn record(&self, _: &tracing::span::Id, _: &tracing::span::Record<'_>) {}
            fn record_follows_from(&self, _: &tracing::span::Id, _: &tracing::span::Id) {}
            fn event(&self, _: &tracing::Event<'_>) {
                self.0.fetch_add(1, Ordering::SeqCst);
            }
            fn enter(&self, _: &tracing::span::Id) {}
            fn exit(&self, _: &tracing::span::Id) {}
        }

        let pf = RpPairingFile::generate("phone-cli-test");
        let bytes = serialize_rp_pairing_file_quiet(&pf);
        let events = Arc::new(AtomicUsize::new(0));
        let sub = CountingSubscriber(Arc::clone(&events));
        tracing::subscriber::with_default(sub, || {
            let parsed = parse_rp_pairing_file_quiet(&bytes).unwrap();
            assert_eq!(format!("{parsed:?}"), "SecretPairingFile(<redacted>)");
        });
        assert_eq!(
            events.load(Ordering::SeqCst),
            0,
            "quiet parsing must emit zero tracing events"
        );
    }

    fn test_signing_key(seed: u8) -> ed25519_dalek::SigningKey {
        ed25519_dalek::SigningKey::from_bytes(&[seed; 32])
    }

    fn test_serialize_tlv8(entries: &[(u8, &[u8])]) -> Vec<u8> {
        let mut out = Vec::new();
        for (tag, data) in entries {
            if data.is_empty() {
                out.push(*tag);
                out.push(0);
            } else {
                for chunk in data.chunks(255) {
                    out.push(*tag);
                    out.push(chunk.len() as u8);
                    out.extend_from_slice(chunk);
                }
            }
        }
        out
    }

    fn test_encode_opack_str(buf: &mut Vec<u8>, s: &str) {
        let bytes = s.as_bytes();
        if bytes.len() <= 0x20 {
            buf.push(0x40 + bytes.len() as u8);
        } else {
            buf.push(0x61);
            buf.push(bytes.len() as u8);
        }
        buf.extend_from_slice(bytes);
    }

    fn test_encode_opack_data(buf: &mut Vec<u8>, data: &[u8]) {
        if data.len() <= 0x20 {
            buf.push(0x70 + data.len() as u8);
        } else {
            buf.push(0x91);
            buf.push(data.len() as u8);
        }
        buf.extend_from_slice(data);
    }

    fn test_encode_opack_peer_info(
        account_id: &str,
        alt_irk: &[u8; 16],
        model: &str,
        name: &str,
        udid: &str,
    ) -> Vec<u8> {
        let mut buf = Vec::new();
        // Dictionary of 5 key-value entries: 0xE0 | 5 = 0xE5.
        buf.push(5u8.wrapping_sub(32));
        test_encode_opack_str(&mut buf, "accountID");
        test_encode_opack_str(&mut buf, account_id);
        test_encode_opack_str(&mut buf, "altIRK");
        test_encode_opack_data(&mut buf, alt_irk);
        test_encode_opack_str(&mut buf, "model");
        test_encode_opack_str(&mut buf, model);
        test_encode_opack_str(&mut buf, "name");
        test_encode_opack_str(&mut buf, name);
        test_encode_opack_str(&mut buf, "remotepairing_udid");
        test_encode_opack_str(&mut buf, udid);
        buf
    }

    async fn test_read_frame(sock: &mut TcpStream) -> Option<serde_json::Value> {
        use tokio::io::AsyncReadExt;
        let mut magic = [0u8; 9];
        if sock.read_exact(&mut magic).await.is_err() {
            return None;
        }
        assert_eq!(&magic, b"RPPairing");
        let mut len = [0u8; 2];
        sock.read_exact(&mut len).await.ok()?;
        let mut body = vec![0u8; u16::from_be_bytes(len) as usize];
        sock.read_exact(&mut body).await.ok()?;
        serde_json::from_slice(&body).ok()
    }

    async fn test_write_frame(sock: &mut TcpStream, val: serde_json::Value) {
        use tokio::io::AsyncWriteExt;
        let body = serde_json::to_vec(&val).unwrap();
        sock.write_all(b"RPPairing").await.unwrap();
        sock.write_all(&(body.len() as u16).to_be_bytes())
            .await
            .unwrap();
        sock.write_all(&body).await.unwrap();
        sock.flush().await.unwrap();
    }

    fn test_extract_tlv_from_frame(frame: &serde_json::Value) -> Vec<(u8, Vec<u8>)> {
        use base64::Engine as _;
        let b64 = frame["message"]["plain"]["_0"]["event"]["_0"]["pairingData"]["_0"]["data"]
            .as_str()
            .expect("pairingData base64 string");
        let raw = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .expect("valid base64");
        parse_tlv8(&raw).expect("valid TLV8")
    }

    fn test_pairing_data_frame(kind: &str, tlv: &[u8], seq: usize) -> serde_json::Value {
        use base64::Engine as _;
        serde_json::json!({
            "message": {
                "plain": {
                    "_0": {
                        "event": {
                            "_0": {
                                "pairingData": {
                                    "_0": {
                                        "data": base64::engine::general_purpose::STANDARD.encode(tlv),
                                        "kind": kind,
                                        "startNewSession": false
                                    }
                                }
                            }
                        }
                    }
                }
            },
            "originatedBy": "device",
            "sequenceNumber": seq
        })
    }

    async fn spawn_mock_pair_setup_server(
        phone_sk: ed25519_dalek::SigningKey,
        peer_id: &'static str,
        peer_udid: &'static str,
        pin: &'static str,
        tamper_sig: bool,
    ) -> (SocketAddr, tokio::task::JoinHandle<()>) {
        use ed25519_dalek::Signer as _;
        use idevice_srp::{client::SrpClient, groups::G_3072, server::SrpServer};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let handle = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();

            // 1. Handshake
            let hs = test_read_frame(&mut sock).await.unwrap();
            assert!(hs["message"]["plain"]["_0"]["request"]["_0"]["handshake"].is_object());
            test_write_frame(
                &mut sock,
                serde_json::json!({
                    "message": {
                        "plain": {
                            "_0": {
                                "response": {
                                    "_1": {
                                        "handshake": {
                                            "_0": { "wireProtocolVersion": 19 }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    "originatedBy": "device",
                    "sequenceNumber": 0
                }),
            )
            .await;

            // 2. Reject initial probe verifyManualPairing M1 so client enters pair-setup.
            let probe = test_read_frame(&mut sock).await.unwrap();
            assert_eq!(
                probe["message"]["plain"]["_0"]["event"]["_0"]["pairingData"]["_0"]["kind"],
                "verifyManualPairing"
            );
            let pv_err = test_serialize_tlv8(&[(TLV_STATE, &[0x02]), (TLV_ERROR, &[0x02])]);
            test_write_frame(
                &mut sock,
                test_pairing_data_frame("verifyManualPairing", &pv_err, 1),
            )
            .await;

            // Read client pairVerifyFailed event.
            let failed = test_read_frame(&mut sock).await.unwrap();
            assert!(
                failed["message"]["plain"]["_0"]["event"]["_0"]["pairVerifyFailed"].is_object()
            );

            // 3. Pair-setup M1 -> send M2 (salt + SRP B)
            let m1_frame = test_read_frame(&mut sock).await.unwrap();
            assert_eq!(
                m1_frame["message"]["plain"]["_0"]["event"]["_0"]["pairingData"]["_0"]["kind"],
                "setupManualPairing"
            );
            let m1 = test_extract_tlv_from_frame(&m1_frame);
            assert_eq!(tlv_state(&m1), Some(0x01));

            let srp_client = SrpClient::<Sha512>::new(&G_3072);
            let srp_server = SrpServer::<Sha512>::new(&G_3072);
            let salt = [0x42u8; 16];
            let verifier = srp_client.compute_verifier(b"Pair-Setup", pin.as_bytes(), &salt);
            let b_priv = [0x77u8; 32];
            let b_pub = srp_server.compute_public_ephemeral(&b_priv, &verifier);

            let m2 = test_serialize_tlv8(&[
                (TLV_STATE, &[0x02]),
                (0x02, &salt),
                (TLV_PUBLIC_KEY, &b_pub),
            ]);
            test_write_frame(
                &mut sock,
                test_pairing_data_frame("setupManualPairing", &m2, 2),
            )
            .await;

            // 4. Pair-setup M3 -> verify client SRP proof -> send M4
            let m3_frame = test_read_frame(&mut sock).await.unwrap();
            let m3 = test_extract_tlv_from_frame(&m3_frame);
            assert_eq!(tlv_state(&m3), Some(0x03));
            let a_pub = tlv_collect(&m3, TLV_PUBLIC_KEY);
            let client_proof = tlv_collect(&m3, 0x04);
            let srp_verifier = srp_server
                .process_reply(&b_priv, &verifier, &a_pub, b"Pair-Setup", &salt)
                .expect("SRP process_reply");
            srp_verifier
                .verify_client(&client_proof)
                .expect("SRP client proof");
            let session_key = srp_verifier.key().to_vec();

            let m4 = test_serialize_tlv8(&[(TLV_STATE, &[0x04]), (0x04, srp_verifier.proof())]);
            test_write_frame(
                &mut sock,
                test_pairing_data_frame("setupManualPairing", &m4, 3),
            )
            .await;

            // 5. Pair-setup M5 -> decrypt and verify -> send signed PS-Msg06
            let m5_frame = test_read_frame(&mut sock).await.unwrap();
            let m5 = test_extract_tlv_from_frame(&m5_frame);
            assert_eq!(tlv_state(&m5), Some(0x05));
            let m5_ct = tlv_collect(&m5, TLV_ENCRYPTED_DATA);

            let setup_key = derive_hkdf_sha512_32(
                PAIR_SETUP_ENCRYPT_SALT,
                &session_key,
                PAIR_SETUP_ENCRYPT_INFO,
            )
            .unwrap();
            let cipher = ChaCha20Poly1305::new(Key::from_slice(&setup_key));
            let m5_plain = cipher
                .decrypt(
                    Nonce::from_slice(b"\x00\x00\x00\x00PS-Msg05"),
                    Payload {
                        msg: &m5_ct,
                        aad: b"",
                    },
                )
                .expect("decrypt M5");
            assert!(parse_tlv8(&m5_plain).is_ok());

            let accessory_x = derive_hkdf_sha512_32(
                PAIR_SETUP_ACCESSORY_SIGN_SALT,
                &session_key,
                PAIR_SETUP_ACCESSORY_SIGN_INFO,
            )
            .unwrap();
            let phone_vk = phone_sk.verifying_key().to_bytes();
            let mut signbuf = Vec::new();
            signbuf.extend_from_slice(&accessory_x);
            signbuf.extend_from_slice(peer_id.as_bytes());
            signbuf.extend_from_slice(&phone_vk);
            let mut sig_bytes = phone_sk.sign(&signbuf).to_bytes();
            if tamper_sig {
                sig_bytes[0] ^= 0x01;
            }

            let info_opack = test_encode_opack_peer_info(
                peer_id,
                &[0xA5u8; 16],
                "iPhone18,4",
                "Loopback iPhone Air",
                peer_udid,
            );
            let m6_plain = test_serialize_tlv8(&[
                (TLV_IDENTIFIER, peer_id.as_bytes()),
                (TLV_PUBLIC_KEY, &phone_vk),
                (TLV_SIGNATURE, &sig_bytes),
                (0x11, &info_opack),
            ]);
            let m6_ct = cipher
                .encrypt(
                    Nonce::from_slice(PS_MSG06_NONCE),
                    Payload {
                        msg: &m6_plain,
                        aad: b"",
                    },
                )
                .unwrap();
            let m6 = test_serialize_tlv8(&[(TLV_ENCRYPTED_DATA, &m6_ct), (TLV_STATE, &[0x06])]);
            test_write_frame(
                &mut sock,
                test_pairing_data_frame("setupManualPairing", &m6, 4),
            )
            .await;
        });

        (addr, handle)
    }

    #[derive(Clone)]
    struct MockPairVerifyConfig {
        server_signing_key: ed25519_dalek::SigningKey,
        server_identifier: String,
        handshake_udid: Option<String>,
        tamper_signature: bool,
        omit_encrypted_data: bool,
        expected_client_vk: VerifyingKey,
    }

    async fn spawn_mock_pair_verify_server(
        cfg: MockPairVerifyConfig,
    ) -> (
        SocketAddr,
        Arc<std::sync::atomic::AtomicBool>,
        tokio::task::JoinHandle<()>,
    ) {
        use base64::Engine as _;
        use ed25519_dalek::Signer as _;
        use std::sync::atomic::{AtomicBool, Ordering};
        use tokio::net::TcpListener;
        use x25519_dalek::{EphemeralSecret, PublicKey as X25519PublicKey};

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let create_listener_seen = Arc::new(AtomicBool::new(false));
        let seen_flag = Arc::clone(&create_listener_seen);

        let handle = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();

            // 1. Handshake
            let Some(hs) = test_read_frame(&mut sock).await else {
                return;
            };
            assert!(hs["message"]["plain"]["_0"]["request"]["_0"]["handshake"].is_object());
            let mut hs_body = serde_json::json!({ "wireProtocolVersion": 19 });
            if let Some(udid) = cfg.handshake_udid {
                hs_body["peerDeviceInfo"] = serde_json::json!({ "udid": udid });
            }
            test_write_frame(
                &mut sock,
                serde_json::json!({
                    "message": {
                        "plain": {
                            "_0": {
                                "response": {
                                    "_1": {
                                        "handshake": { "_0": hs_body }
                                    }
                                }
                            }
                        }
                    },
                    "originatedBy": "device",
                    "sequenceNumber": 0
                }),
            )
            .await;

            // 2. PV-Msg01 -> PV-Msg02
            let Some(m1_frame) = test_read_frame(&mut sock).await else {
                return;
            };
            let m1 = test_extract_tlv_from_frame(&m1_frame);
            assert_eq!(tlv_state(&m1), Some(0x01));
            let client_pk_vec = tlv_collect(&m1, TLV_PUBLIC_KEY);
            let client_pk_bytes: [u8; 32] = client_pk_vec.as_slice().try_into().unwrap();
            let client_x_pub = X25519PublicKey::from(client_pk_bytes);

            let server_x_priv = EphemeralSecret::random_from_rng(&mut rand::rng());
            let server_x_pub = X25519PublicKey::from(&server_x_priv);
            let shared_secret = server_x_priv.diffie_hellman(&client_x_pub);
            let okm = derive_hkdf_sha512_32(
                PAIR_VERIFY_ENCRYPT_SALT,
                shared_secret.as_bytes(),
                PAIR_VERIFY_ENCRYPT_INFO,
            )
            .unwrap();
            let pv_cipher = ChaCha20Poly1305::new(Key::from_slice(&okm));

            let m2 = if cfg.omit_encrypted_data {
                test_serialize_tlv8(&[
                    (TLV_STATE, &[0x02]),
                    (TLV_PUBLIC_KEY, server_x_pub.as_bytes()),
                ])
            } else {
                let mut signbuf = Vec::new();
                signbuf.extend_from_slice(server_x_pub.as_bytes());
                signbuf.extend_from_slice(cfg.server_identifier.as_bytes());
                signbuf.extend_from_slice(client_x_pub.as_bytes());
                let mut sig_bytes = cfg.server_signing_key.sign(&signbuf).to_bytes();
                if cfg.tamper_signature {
                    sig_bytes[0] ^= 0x80;
                }
                let m2_plain = test_serialize_tlv8(&[
                    (TLV_IDENTIFIER, cfg.server_identifier.as_bytes()),
                    (TLV_SIGNATURE, &sig_bytes),
                ]);
                let m2_ct = pv_cipher
                    .encrypt(
                        Nonce::from_slice(PV_MSG02_NONCE),
                        Payload {
                            msg: &m2_plain,
                            aad: b"",
                        },
                    )
                    .unwrap();
                test_serialize_tlv8(&[
                    (TLV_STATE, &[0x02]),
                    (TLV_PUBLIC_KEY, server_x_pub.as_bytes()),
                    (TLV_ENCRYPTED_DATA, &m2_ct),
                ])
            };
            test_write_frame(
                &mut sock,
                test_pairing_data_frame("verifyManualPairing", &m2, 1),
            )
            .await;

            // 3. PV-Msg03 -> verify client signature -> send PV-Msg04
            let Some(m3_frame) = test_read_frame(&mut sock).await else {
                return;
            };
            let m3 = test_extract_tlv_from_frame(&m3_frame);
            assert_eq!(tlv_state(&m3), Some(0x03));
            let m3_ct = tlv_collect(&m3, TLV_ENCRYPTED_DATA);
            let m3_plain = pv_cipher
                .decrypt(
                    Nonce::from_slice(b"\x00\x00\x00\x00PV-Msg03"),
                    Payload {
                        msg: &m3_ct,
                        aad: b"",
                    },
                )
                .expect("decrypt PV-Msg03");
            let m3_entries = parse_tlv8(&m3_plain).unwrap();
            let client_id = tlv_collect(&m3_entries, TLV_IDENTIFIER);
            let client_sig_bytes: [u8; 64] = tlv_collect(&m3_entries, TLV_SIGNATURE)
                .as_slice()
                .try_into()
                .unwrap();
            let mut client_signbuf = Vec::new();
            client_signbuf.extend_from_slice(client_x_pub.as_bytes());
            client_signbuf.extend_from_slice(&client_id);
            client_signbuf.extend_from_slice(server_x_pub.as_bytes());
            cfg.expected_client_vk
                .verify_strict(&client_signbuf, &Signature::from_bytes(&client_sig_bytes))
                .expect("valid client PV-Msg03 signature");

            let m4 = test_serialize_tlv8(&[(TLV_STATE, &[0x04])]);
            test_write_frame(
                &mut sock,
                test_pairing_data_frame("verifyManualPairing", &m4, 2),
            )
            .await;

            // 4. Observe whether client sends createListener (streamEncrypted) or closes cleanly.
            let Some(next_frame) = test_read_frame(&mut sock).await else {
                return;
            };
            if let Some(ct_b64) = next_frame["message"]["streamEncrypted"]["_0"].as_str() {
                seen_flag.store(true, Ordering::SeqCst);
                let ct = base64::engine::general_purpose::STANDARD
                    .decode(ct_b64)
                    .unwrap();
                let mut client_key = [0u8; 32];
                Hkdf::<Sha512>::new(None, shared_secret.as_bytes())
                    .expand(b"ClientEncrypt-main", &mut client_key)
                    .unwrap();
                let mut server_key = [0u8; 32];
                Hkdf::<Sha512>::new(None, shared_secret.as_bytes())
                    .expand(b"ServerEncrypt-main", &mut server_key)
                    .unwrap();
                let client_cipher = ChaCha20Poly1305::new(Key::from_slice(&client_key));
                let server_cipher = ChaCha20Poly1305::new(Key::from_slice(&server_key));
                let nonce = [0u8; 12];
                let req_plain = client_cipher
                    .decrypt(Nonce::from_slice(&nonce), Payload { msg: &ct, aad: b"" })
                    .expect("decrypt createListener");
                let req_json: serde_json::Value = serde_json::from_slice(&req_plain).unwrap();
                assert!(req_json["request"]["_0"]["createListener"].is_object());

                let resp_plain = serde_json::to_vec(&serde_json::json!({
                    "response": {
                        "_1": {
                            "createListener": { "port": 0 }
                        }
                    }
                }))
                .unwrap();
                let resp_ct = server_cipher
                    .encrypt(
                        Nonce::from_slice(&nonce),
                        Payload {
                            msg: &resp_plain,
                            aad: b"",
                        },
                    )
                    .unwrap();
                test_write_frame(
                    &mut sock,
                    serde_json::json!({
                        "message": {
                            "streamEncrypted": {
                                "_0": base64::engine::general_purpose::STANDARD.encode(resp_ct)
                            }
                        },
                        "originatedBy": "device",
                        "sequenceNumber": 3
                    }),
                )
                .await;
            }
        });

        (addr, create_listener_seen, handle)
    }

    #[tokio::test]
    async fn pair_remote_verifies_ps_msg06_and_persists_peer_identity() {
        let phone_sk = test_signing_key(0x11);
        let expected_pk_hex = encode_hex(phone_sk.verifying_key().as_bytes());
        let peer_id = "peer-account-setup-001";
        let peer_udid = "00008140-00AABBCC11223344";

        let (addr, server) =
            spawn_mock_pair_setup_server(phone_sk, peer_id, peer_udid, "482913", false).await;

        let tmp = tempfile::tempdir().unwrap();
        let store = RemotePairingStore::new(tmp.path().join("rp-setup"));
        let ep = parse_remote_ios_host(&format!("127.0.0.1:{}", addr.port())).unwrap();

        let outcome = pair_remote(
            &ep,
            None,
            &store,
            |_| {},
            || async { Ok("482913".to_string()) },
        )
        .await
        .expect("genuine PS-Msg06 pair_remote must succeed");

        assert!(!outcome.already_paired);
        assert_eq!(outcome.record.udid, peer_udid);
        assert_eq!(
            outcome.record.peer_public_key.as_deref(),
            Some(expected_pk_hex.as_str())
        );
        assert_eq!(outcome.record.peer_identifier.as_deref(), Some(peer_id));

        let listed = store.list().unwrap();
        assert_eq!(listed, vec![outcome.record]);
        server.await.unwrap();
    }

    #[tokio::test]
    async fn pair_remote_rejects_tampered_ps_msg06_signature_and_saves_nothing() {
        let phone_sk = test_signing_key(0x12);
        let (addr, server) = spawn_mock_pair_setup_server(
            phone_sk,
            "peer-account-tampered",
            "00008140-00AABBCC11223355",
            "654321",
            true,
        )
        .await;

        let tmp = tempfile::tempdir().unwrap();
        let store = RemotePairingStore::new(tmp.path().join("rp-setup-bad"));
        let ep = parse_remote_ios_host(&format!("127.0.0.1:{}", addr.port())).unwrap();

        let err = pair_remote(
            &ep,
            None,
            &store,
            |_| {},
            || async { Ok("654321".to_string()) },
        )
        .await
        .expect_err("tampered PS-Msg06 signature must fail closed");
        assert_eq!(err.code, "peer_identity_mismatch");
        assert!(store.list().unwrap().is_empty());
        server.await.unwrap();
    }

    #[tokio::test]
    async fn pair_verify_genuine_pv_msg02_succeeds_and_reaches_create_listener() {
        use std::sync::atomic::Ordering;

        let phone_sk = test_signing_key(0x22);
        let peer_id = "iphone-peer-genuine-42";
        let peer_udid = "00008140-0022334455667788";

        let tmp = tempfile::tempdir().unwrap();
        let store = RemotePairingStore::new(tmp.path().join("rp-pv-ok"));
        let host_name = store.host_name().unwrap();
        let pf = RpPairingFile::generate(&host_name);
        let rp_bytes = serialize_rp_pairing_file_quiet(&pf);

        let (addr, create_listener_seen, server) =
            spawn_mock_pair_verify_server(MockPairVerifyConfig {
                server_signing_key: phone_sk.clone(),
                server_identifier: peer_id.to_string(),
                handshake_udid: Some(peer_udid.to_string()),
                tamper_signature: false,
                omit_encrypted_data: false,
                expected_client_vk: pf.e_public_key,
            })
            .await;

        let record = RemotePairingRecord {
            udid: peer_udid.to_string(),
            host: Some("127.0.0.1".to_string()),
            port: addr.port(),
            name: Some("Genuine iPhone".to_string()),
            model: Some("iPhone18,4".to_string()),
            peer_public_key: Some(encode_hex(phone_sk.verifying_key().as_bytes())),
            peer_identifier: Some(peer_id.to_string()),
            paired_at_unix: 1_700_000_000,
        };
        store.save_record(&record, &rp_bytes).unwrap();

        let ep = parse_remote_ios_host(&format!("127.0.0.1:{}", addr.port())).unwrap();
        let opener = remote_net_opener(ep, None, store.clone()).unwrap();
        let err = opener()
            .await
            .err()
            .expect("mock returns port 0 after createListener");
        assert_eq!(err.code, "transport");
        assert!(
            create_listener_seen.load(Ordering::SeqCst),
            "genuine PV-Msg02 must pass verification and proceed to createListener"
        );
        server.await.unwrap();

        // Also confirm pair_remote reuse succeeds as already_paired with genuine PV-Msg02.
        let (addr2, seen2, server2) = spawn_mock_pair_verify_server(MockPairVerifyConfig {
            server_signing_key: phone_sk.clone(),
            server_identifier: peer_id.to_string(),
            handshake_udid: Some(peer_udid.to_string()),
            tamper_signature: false,
            omit_encrypted_data: false,
            expected_client_vk: pf.e_public_key,
        })
        .await;
        let record2 = RemotePairingRecord {
            port: addr2.port(),
            ..record
        };
        store.save_record(&record2, &rp_bytes).unwrap();
        let ep2 = parse_remote_ios_host(&format!("127.0.0.1:{}", addr2.port())).unwrap();
        let reuse = pair_remote(
            &ep2,
            None,
            &store,
            |_| {},
            || async { panic!("reuse must not prompt for PIN") },
        )
        .await
        .expect("genuine reuse pair_remote must succeed");
        assert!(reuse.already_paired);
        assert_eq!(
            reuse.record.peer_public_key.as_deref(),
            Some(encode_hex(phone_sk.verifying_key().as_bytes()).as_str())
        );
        assert!(!seen2.load(Ordering::SeqCst));
        server2.await.unwrap();

        // Impostor presenting a wrong-key PV-Msg02 during pair_remote reuse MUST fail closed.
        let impostor_sk = test_signing_key(0xEE);
        let (addr3, seen3, server3) = spawn_mock_pair_verify_server(MockPairVerifyConfig {
            server_signing_key: impostor_sk,
            server_identifier: peer_id.to_string(),
            handshake_udid: Some(peer_udid.to_string()),
            tamper_signature: false,
            omit_encrypted_data: false,
            expected_client_vk: pf.e_public_key,
        })
        .await;
        let record3 = RemotePairingRecord {
            port: addr3.port(),
            ..reuse.record.clone()
        };
        store.save_record(&record3, &rp_bytes).unwrap();
        let ep3 = parse_remote_ios_host(&format!("127.0.0.1:{}", addr3.port())).unwrap();
        let reuse_err = pair_remote(
            &ep3,
            None,
            &store,
            |_| {},
            || async { panic!("impostor reuse must fail closed instead of re-pairing") },
        )
        .await
        .expect_err("impostor PV-Msg02 on pair_remote reuse must fail closed");
        assert_eq!(reuse_err.code, "peer_identity_mismatch");
        assert!(!seen3.load(Ordering::SeqCst));
        server3.await.unwrap();
    }

    #[tokio::test]
    async fn pair_verify_rejects_impostor_and_malformed_pv_msg02_before_create_listener() {
        use std::sync::atomic::Ordering;

        let paired_sk = test_signing_key(0x41);
        let impostor_sk = test_signing_key(0x99);
        let peer_id = "iphone-peer-expected";
        let peer_udid = "00008140-0099887766554433";

        enum Case {
            WrongKey,
            TamperedSignature,
            WrongIdentifier,
            MissingEncryptedData,
            WrongHandshakeUdid,
        }

        for (label, case) in [
            ("wrong Ed25519 key", Case::WrongKey),
            ("tampered PV-Msg02 signature", Case::TamperedSignature),
            ("wrong peer_identifier", Case::WrongIdentifier),
            ("missing PV-Msg02 EncryptedData", Case::MissingEncryptedData),
            ("unexpected handshake UDID", Case::WrongHandshakeUdid),
        ] {
            let tmp = tempfile::tempdir().unwrap();
            let store = RemotePairingStore::new(tmp.path().join("rp-neg"));
            let host_name = store.host_name().unwrap();
            let pf = RpPairingFile::generate(&host_name);
            let rp_bytes = serialize_rp_pairing_file_quiet(&pf);

            let cfg = match case {
                Case::WrongKey => MockPairVerifyConfig {
                    server_signing_key: impostor_sk.clone(),
                    server_identifier: peer_id.to_string(),
                    handshake_udid: None,
                    tamper_signature: false,
                    omit_encrypted_data: false,
                    expected_client_vk: pf.e_public_key,
                },
                Case::TamperedSignature => MockPairVerifyConfig {
                    server_signing_key: paired_sk.clone(),
                    server_identifier: peer_id.to_string(),
                    handshake_udid: None,
                    tamper_signature: true,
                    omit_encrypted_data: false,
                    expected_client_vk: pf.e_public_key,
                },
                Case::WrongIdentifier => MockPairVerifyConfig {
                    server_signing_key: paired_sk.clone(),
                    server_identifier: "different-peer-id".to_string(),
                    handshake_udid: None,
                    tamper_signature: false,
                    omit_encrypted_data: false,
                    expected_client_vk: pf.e_public_key,
                },
                Case::MissingEncryptedData => MockPairVerifyConfig {
                    server_signing_key: paired_sk.clone(),
                    server_identifier: peer_id.to_string(),
                    handshake_udid: None,
                    tamper_signature: false,
                    omit_encrypted_data: true,
                    expected_client_vk: pf.e_public_key,
                },
                Case::WrongHandshakeUdid => MockPairVerifyConfig {
                    server_signing_key: paired_sk.clone(),
                    server_identifier: peer_id.to_string(),
                    handshake_udid: Some("00008140-WRONG-PHONE-UDID".to_string()),
                    tamper_signature: false,
                    omit_encrypted_data: false,
                    expected_client_vk: pf.e_public_key,
                },
            };

            let (addr, create_listener_seen, server) = spawn_mock_pair_verify_server(cfg).await;

            let record = RemotePairingRecord {
                udid: peer_udid.to_string(),
                host: Some("127.0.0.1".to_string()),
                port: addr.port(),
                name: Some("Paired iPhone".to_string()),
                model: Some("iPhone18,4".to_string()),
                peer_public_key: Some(encode_hex(paired_sk.verifying_key().as_bytes())),
                peer_identifier: Some(peer_id.to_string()),
                paired_at_unix: 1_700_000_000,
            };
            store.save_record(&record, &rp_bytes).unwrap();

            let ep = parse_remote_ios_host(&format!("127.0.0.1:{}", addr.port())).unwrap();
            let opener = remote_net_opener(ep, None, store).unwrap();
            let err = opener()
                .await
                .err()
                .unwrap_or_else(|| panic!("{label}: must fail closed"));
            assert_eq!(
                err.code, "peer_identity_mismatch",
                "{label}: expected peer_identity_mismatch, got {} ({})",
                err.code, err.message
            );
            server.await.unwrap();
            assert!(
                !create_listener_seen.load(Ordering::SeqCst),
                "{label}: createListener must NEVER be sent to unverified peer"
            );
        }
    }

    #[test]
    fn remote_net_opener_fails_closed_when_stored_peer_identity_is_missing_or_invalid() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RemotePairingStore::new(tmp.path().join("rp-missing-pk"));
        let host_name = store.host_name().unwrap();
        let pf = RpPairingFile::generate(&host_name);
        let rp_bytes = serialize_rp_pairing_file_quiet(&pf);
        let valid_pk = encode_hex(test_signing_key(0x55).verifying_key().as_bytes());

        for (label, peer_public_key, peer_identifier) in [
            ("missing peer_public_key", None, Some("peer-1".to_string())),
            ("missing peer_identifier", Some(valid_pk.clone()), None),
            (
                "malformed peer_public_key",
                Some("not-hex".to_string()),
                Some("peer-1".to_string()),
            ),
            (
                "all-zero weak peer_public_key",
                Some("00".repeat(32)),
                Some("peer-1".to_string()),
            ),
        ] {
            let record = RemotePairingRecord {
                udid: "00008140-0011223344556677".to_string(),
                host: Some("127.0.0.1".to_string()),
                port: DEFAULT_REMOTE_PAIRING_PORT,
                name: None,
                model: None,
                peer_public_key,
                peer_identifier,
                paired_at_unix: 1_700_000_000,
            };
            store.save_record(&record, &rp_bytes).unwrap();
            let ep = parse_remote_ios_host("127.0.0.1").unwrap();
            let err = remote_net_opener(ep, None, store.clone())
                .err()
                .unwrap_or_else(|| panic!("{label}: must fail closed"));
            assert_eq!(err.code, "pairing", "{label}");
            assert!(
                err.message.contains("pair-remote"),
                "{label}: message must direct user to re-pair with pair-remote"
            );
        }
    }
}
