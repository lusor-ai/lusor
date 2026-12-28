//! Unified zero-LLM-key CLI wrapper for Apple and Android devices powered by `phone-cli`.

use std::env;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, ExitStatus};

const CLI_NAME: &str = "device-cli";
const VERSION: &str = env!("CARGO_PKG_VERSION");

const USAGE: &str = "\
device-cli: unified zero-LLM-key CLI for Apple and Android devices (powered by phone-cli)

Usage:
  device-cli [global options] <command> [args]

Form factors:
  iPhone, iPad, Apple TV (tvOS), Apple Watch (watchOS), local vphone-cli 3.x guests,
  Android phones and tablets, Android TV, Fire TV, Wear OS, simulators, emulators, and --cloud.

Common commands:
  devices [rename|unname|wifi]         List or alias connected devices across all platforms
  doctor [ios|android|cloud]           Check local Apple, Android, or Lusor Cloud readiness
  snapshot (tree) [-i] [--screenshot]  Read UI tree with generational seq + e0..eN refs
  read [-i] [--screenshot [path]]      Read current screen as Markdown
  tap <ref|x y|--text|...>             Tap a snapshot ref, coordinates, or selector
  type <text> [options]                Type text into the focused field or target element
  swipe <dir|x1 y1 x2 y2>              Swipe by direction or coordinates
  scroll <up|down|left|right>          Scroll the screen
  press <key>                          Send a hardware, keyboard, TV remote, or watch key
  open <app-or-url>                    Launch an app or URL
  screenshot [path] [--base64]         Capture a PNG screenshot
  browser (cdp) <subcommand>           Inspect Safari/WebView or Android Chrome/WebView
  skill [show|install]                 Print or install agent skill files
  mcp                                  Run the stdio JSON-RPC 2.0 MCP server

Examples:
  device-cli devices
  device-cli snapshot -i
  device-cli tap e4 --seq 1
  device-cli press dpad_center
  device-cli --platform android devices --json
  device-cli --cloud devices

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

fn build_forwarded_args(args: &[String]) -> Vec<String> {
    args.to_vec()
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
        assert!(!is_bare_version(&to_strings(&["devices", "--version"])));
    }

    #[test]
    fn forwards_all_args_as_is() {
        let args = to_strings(&["devices", "--json"]);
        assert_eq!(build_forwarded_args(&args), args);

        let cloud = to_strings(&["--cloud", "snapshot", "-i"]);
        assert_eq!(build_forwarded_args(&cloud), cloud);
    }

    #[test]
    fn resolves_backend_in_priority_order() {
        let tmp = TempDir::new("device-cli-resolve");
        let custom = tmp.create_executable("custom-phone");
        let phone = tmp.create_executable("phone");
        let phone_cli = tmp.create_executable("phone-cli");
        let npx = tmp.create_executable("npx");
        let path_os = env::join_paths([&tmp.path]).ok();

        let by_env = resolve_backend(custom.to_str(), path_os.as_deref());
        assert_eq!(
            by_env,
            Ok(BackendCommand {
                program: custom,
                prefix_args: Vec::new(),
            })
        );

        let by_phone = resolve_backend(None, path_os.as_deref());
        assert_eq!(
            by_phone,
            Ok(BackendCommand {
                program: phone.clone(),
                prefix_args: Vec::new(),
            })
        );

        assert!(fs::remove_file(&phone).is_ok());
        let by_phone_cli = resolve_backend(None, path_os.as_deref());
        assert_eq!(
            by_phone_cli,
            Ok(BackendCommand {
                program: phone_cli.clone(),
                prefix_args: Vec::new(),
            })
        );

        assert!(fs::remove_file(&phone_cli).is_ok());
        let by_npx = resolve_backend(None, path_os.as_deref());
        assert_eq!(
            by_npx,
            Ok(BackendCommand {
                program: npx.clone(),
                prefix_args: to_strings(&["--yes", "phone-cli@0.5.0"]),
            })
        );

        assert!(fs::remove_file(&npx).is_ok());
        let missing = resolve_backend(None, path_os.as_deref());
        assert!(missing.is_err());
    }

    #[test]
    fn errors_when_phone_cli_bin_points_to_missing_file() {
        let missing = resolve_backend(Some("/nonexistent/path/to/phone"), None);
        assert!(missing.is_err());
    }
}
