//! Zero-LLM-key CLI wrapper for Apple TV (`tvOS`) devices and simulators powered by `phone-cli`.

use std::env;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, ExitStatus};

const CLI_NAME: &str = "tvos-cli";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_PLATFORM: &str = "ios";

const SKIP_PLATFORM_COMMANDS: &[&str] = &["help", "version", "skill", "mcp", "browser", "cdp"];

const GLOBAL_VALUE_FLAGS: &[&str] = &[
    "-d",
    "--device",
    "--platform",
    "-p",
    "--wda-url",
    "--vphone-sock",
    "--vphone-url",
    "--session",
    "--id",
    "--format",
];

const USAGE: &str = "\
tvos-cli: zero-LLM-key CLI for Apple TV (tvOS) devices and simulators (powered by phone-cli)

Usage:
  tvos-cli [global options] <command> [args]

Platform default:
  Prepends \"--platform ios\" on device commands unless --platform, -p, or --cloud is passed.
  Does not inject --platform on help, version, skill, mcp, or browser.

Common commands:
  devices                              List connected Apple devices and virtual guests
  doctor ios                           Check local Apple transport and driver readiness
  snapshot [-i] [--screenshot]         Read UI tree with generational seq + e0..eN refs
  read [-i] [--screenshot [path]]      Read current screen as Markdown
  press <key>                          Send remote keys (dpad_up, dpad_down, dpad_left, dpad_right, dpad_center, menu, play_pause, home)
  tap <ref|x y|--text|...>             Select or tap a target element
  open <bundle-id-or-url>              Launch a tvOS app or URL
  screenshot [path] [--base64]         Capture a PNG screenshot
  skill [show|install]                 Print or install agent skill files
  mcp                                  Run the stdio JSON-RPC 2.0 MCP server

Examples:
  tvos-cli devices
  tvos-cli snapshot -i
  tvos-cli press dpad_right
  tvos-cli press dpad_center
  tvos-cli press menu
  tvos-cli --vphone-sock ~/.vphone/machines/tv/vphone.sock devices  (requires phone-cli 0.6.0+)

Options:
  -V, --version                        Print version
  -h, --help                           Show this help

Docs and source: https://github.com/lusor-ai/phone-cli
";

const INSTALL_HINT: &str = "\
phone-cli backend not found. Install phone-cli (`npm install -g phone-cli`), ensure `npx` is on PATH, or set PHONE_CLI_BIN to a compiled `phone` binary. See https://github.com/lusor-ai/phone-cli";

#[derive(Debug, Clone, PartialEq, Eq)]
struct BackendCommand {
    program: PathBuf,
    prefix_args: Vec<String>,
}

fn should_inject_platform(args: &[String]) -> bool {
    if args.is_empty() {
        return false;
    }

    let mut first_command: Option<String> = None;
    let mut i = 0;
    while i < args.len() {
        let arg = args[i].as_str();
        if arg == "--" {
            break;
        }
        if matches!(
            arg,
            "--platform" | "-p" | "--cloud" | "--help" | "-h" | "--version" | "-V"
        ) || arg.starts_with("--platform=")
            || arg.starts_with("-p=")
        {
            return false;
        }
        if GLOBAL_VALUE_FLAGS.contains(&arg) {
            i += 2;
            continue;
        }
        if first_command.is_none() {
            if arg.starts_with('-') {
                i += 1;
                continue;
            }
            first_command = Some(arg.to_ascii_lowercase());
        }
        i += 1;
    }

    let Some(cmd) = first_command else {
        return false;
    };
    !SKIP_PLATFORM_COMMANDS.contains(&cmd.as_str())
}

fn normalize_platform_args(args: &[String]) -> Vec<String> {
    let mut out = Vec::with_capacity(args.len());
    let mut passthrough = false;
    let mut i = 0;
    while i < args.len() {
        let arg = args[i].as_str();
        if passthrough {
            out.push(args[i].clone());
            i += 1;
            continue;
        }
        if arg == "--" {
            passthrough = true;
            out.push(args[i].clone());
            i += 1;
            continue;
        }
        if arg == "-p" {
            out.push("--platform".to_string());
            if let Some(val) = args.get(i + 1) {
                out.push(val.clone());
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        if let Some(val) = arg.strip_prefix("-p=") {
            out.push(format!("--platform={val}"));
            i += 1;
            continue;
        }
        if GLOBAL_VALUE_FLAGS.contains(&arg) {
            out.push(args[i].clone());
            if let Some(val) = args.get(i + 1) {
                out.push(val.clone());
                i += 2;
            } else {
                i += 1;
            }
            continue;
        }
        out.push(args[i].clone());
        i += 1;
    }
    out
}

fn build_forwarded_args(args: &[String]) -> Vec<String> {
    let normalized = normalize_platform_args(args);
    if should_inject_platform(args) {
        let mut out = Vec::with_capacity(normalized.len() + 2);
        out.push("--platform".to_string());
        out.push(DEFAULT_PLATFORM.to_string());
        out.extend(normalized);
        out
    } else {
        normalized
    }
}

#[cfg(unix)]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).is_ok_and(|meta| meta.is_file() && (meta.permissions().mode() & 0o111 != 0))
}

#[cfg(not(unix))]
fn is_executable_file(path: &Path) -> bool {
    path.is_file()
}

fn find_on_path(bin_name: &str, path_env: Option<&OsStr>) -> Option<PathBuf> {
    let path_var = path_env?;
    for dir in env::split_paths(path_var) {
        #[cfg(windows)]
        {
            for suffix in [".exe", ".cmd", ".bat", ""] {
                let candidate = dir.join(format!("{bin_name}{suffix}"));
                if is_executable_file(&candidate) {
                    return Some(candidate);
                }
            }
        }
        #[cfg(not(windows))]
        {
            let candidate = dir.join(bin_name);
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn resolve_backend(
    phone_cli_bin_env: Option<&str>,
    path_env: Option<&OsStr>,
) -> Result<BackendCommand, String> {
    if let Some(raw) = phone_cli_bin_env {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            let path = PathBuf::from(trimmed);
            if path.is_file() {
                return Ok(BackendCommand {
                    program: path,
                    prefix_args: Vec::new(),
                });
            }
            return Err(format!(
                "PHONE_CLI_BIN does not point to an existing file: {trimmed}"
            ));
        }
    }

    if let Some(program) = find_on_path("phone", path_env) {
        return Ok(BackendCommand {
            program,
            prefix_args: Vec::new(),
        });
    }

    if let Some(program) = find_on_path("phone-cli", path_env) {
        return Ok(BackendCommand {
            program,
            prefix_args: Vec::new(),
        });
    }

    if let Some(program) = find_on_path("npx", path_env) {
        return Ok(BackendCommand {
            program,
            prefix_args: vec!["--yes".to_string(), "phone-cli@0.5.0".to_string()],
        });
    }

    Err(INSTALL_HINT.to_string())
}

fn exit_code_from_status(status: ExitStatus) -> ExitCode {
    if let Some(code) = status.code() {
        return ExitCode::from(u8::try_from(code).unwrap_or(1));
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(signal) = status.signal() {
            let sig = u8::try_from(signal).unwrap_or(1);
            return ExitCode::from(128u8.saturating_add(sig));
        }
    }
    ExitCode::from(1)
}

fn is_bare_help(args: &[String]) -> bool {
    args.is_empty() || (args.len() == 1 && matches!(args[0].as_str(), "--help" | "-h"))
}

fn is_bare_version(args: &[String]) -> bool {
    args.len() == 1 && matches!(args[0].as_str(), "--version" | "-V")
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();

    if is_bare_help(&args) {
        print!("{USAGE}");
        return ExitCode::SUCCESS;
    }

    if is_bare_version(&args) {
        println!("{CLI_NAME} {VERSION}");
        return ExitCode::SUCCESS;
    }

    let phone_cli_bin = env::var("PHONE_CLI_BIN").ok();
    let path_env = env::var_os("PATH");
    let backend = match resolve_backend(phone_cli_bin.as_deref(), path_env.as_deref()) {
        Ok(cmd) => cmd,
        Err(msg) => {
            eprintln!("{CLI_NAME}: {msg}");
            return ExitCode::from(1);
        }
    };

    let forwarded = build_forwarded_args(&args);
    match Command::new(&backend.program)
        .args(&backend.prefix_args)
        .args(&forwarded)
        .status()
    {
        Ok(status) => exit_code_from_status(status),
        Err(err) => {
            eprintln!(
                "{CLI_NAME}: failed to run {}: {err}\n{INSTALL_HINT}",
                backend.program.display()
            );
            ExitCode::from(1)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_ID: AtomicU64 = AtomicU64::new(1);

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(prefix: &str) -> Self {
            let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let dir = env::temp_dir().join(format!("{prefix}-{}-{id}", std::process::id()));
            assert!(fs::create_dir_all(&dir).is_ok());
            Self { path: dir }
        }

        fn create_executable(&self, name: &str) -> PathBuf {
            let file_path = self.path.join(name);
            assert!(fs::write(&file_path, "#!/bin/sh\nexit 0\n").is_ok());
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert!(fs::set_permissions(&file_path, fs::Permissions::from_mode(0o755)).is_ok());
            }
            file_path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    fn to_strings(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn recognizes_bare_help_and_version() {
        assert!(is_bare_help(&[]));
        assert!(is_bare_help(&to_strings(&["--help"])));
        assert!(is_bare_help(&to_strings(&["-h"])));
        assert!(!is_bare_help(&to_strings(&["devices", "--help"])));

        assert!(is_bare_version(&to_strings(&["--version"])));
        assert!(is_bare_version(&to_strings(&["-V"])));
    }

    #[test]
    fn injects_ios_platform_for_device_commands() {
        assert_eq!(
            build_forwarded_args(&to_strings(&["devices", "--json"])),
            to_strings(&["--platform", "ios", "devices", "--json"])
        );
        assert_eq!(
            build_forwarded_args(&to_strings(&["-d", "living-room", "press", "dpad_center"])),
            to_strings(&[
                "--platform",
                "ios",
                "-d",
                "living-room",
                "press",
                "dpad_center"
            ])
        );
        assert_eq!(
            build_forwarded_args(&to_strings(&["--json", "snapshot", "-i"])),
            to_strings(&["--platform", "ios", "--json", "snapshot", "-i"])
        );
    }

    #[test]
    fn skips_platform_injection_on_excluded_commands_and_explicit_flags() {
        for case in [
            &["help"][..],
            &["help", "press"][..],
            &["version"][..],
            &["skill", "show"][..],
            &["mcp"][..],
            &["browser", "tabs"][..],
            &["--platform", "android", "devices"][..],
            &["--platform=android", "devices"][..],
            &["--cloud", "devices"][..],
            &["devices", "--cloud"][..],
            &["devices", "--help"][..],
        ] {
            let args = to_strings(case);
            assert_eq!(build_forwarded_args(&args), args);
        }
    }

    #[test]
    fn normalizes_short_platform_flag_before_forwarding() {
        assert_eq!(
            build_forwarded_args(&to_strings(&["-p", "android", "--json", "devices"])),
            to_strings(&["--platform", "android", "--json", "devices"])
        );
        assert_eq!(
            build_forwarded_args(&to_strings(&["-p=android", "devices"])),
            to_strings(&["--platform=android", "devices"])
        );
        assert_eq!(
            build_forwarded_args(&to_strings(&["devices", "-p", "android"])),
            to_strings(&["devices", "--platform", "android"])
        );
        assert_eq!(
            build_forwarded_args(&to_strings(&["devices", "--", "-p", "literal"])),
            to_strings(&["--platform", "ios", "devices", "--", "-p", "literal"])
        );
    }

    #[test]
    fn resolves_backend_in_priority_order() {
        let tmp = TempDir::new("tvos-cli-resolve");
        let custom = tmp.create_executable("custom-phone");
        let phone = tmp.create_executable("phone");
        let phone_cli = tmp.create_executable("phone-cli");
        let npx = tmp.create_executable("npx");
        let path_os = env::join_paths([&tmp.path]).ok();

        assert_eq!(
            resolve_backend(custom.to_str(), path_os.as_deref()),
            Ok(BackendCommand {
                program: custom,
                prefix_args: Vec::new(),
            })
        );
        assert_eq!(
            resolve_backend(None, path_os.as_deref()),
            Ok(BackendCommand {
                program: phone.clone(),
                prefix_args: Vec::new(),
            })
        );
        assert!(fs::remove_file(&phone).is_ok());
        assert_eq!(
            resolve_backend(None, path_os.as_deref()),
            Ok(BackendCommand {
                program: phone_cli.clone(),
                prefix_args: Vec::new(),
            })
        );
        assert!(fs::remove_file(&phone_cli).is_ok());
        assert_eq!(
            resolve_backend(None, path_os.as_deref()),
            Ok(BackendCommand {
                program: npx.clone(),
                prefix_args: to_strings(&["--yes", "phone-cli@0.5.0"]),
            })
        );
        assert!(fs::remove_file(&npx).is_ok());
        assert!(resolve_backend(None, path_os.as_deref()).is_err());
    }
}
