//! Runs the real `lusor` binary to check who owns an `interact` session lock.

use std::fs;
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, Command, Output, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

const DEADLINE: Duration = Duration::from_secs(10);

fn lusor(sessions_dir: &Path, args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_lusor"));
    command
        .env("LUSOR_SESSIONS_DIR", sessions_dir)
        .args(["interact", "--id", "sess"])
        .args(args);
    command
}

fn run(sessions_dir: &Path, args: &[&str]) -> Output {
    lusor(sessions_dir, args).output().expect("run lusor")
}

/// Waits for the turn to reach its phone, which it only does while holding the lock.
fn wait_until_turn_is_running(phone: &TcpListener, turn: &mut Child) -> TcpStream {
    phone.set_nonblocking(true).expect("nonblocking");
    let started = Instant::now();
    loop {
        if let Ok((stream, _)) = phone.accept() {
            return stream;
        }
        assert!(
            turn.try_wait().expect("turn status").is_none(),
            "the turn ended before it reached the phone"
        );
        assert!(
            started.elapsed() < DEADLINE,
            "the turn never reached the phone"
        );
        sleep(Duration::from_millis(10));
    }
}

#[test]
fn a_killed_turn_releases_its_session() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let sessions_dir = tmp.path().canonicalize().expect("real path");
    // A phone that accepts the connection and never answers keeps the turn running.
    let phone = TcpListener::bind("127.0.0.1:0").expect("bind");
    let url = format!("http://{}", phone.local_addr().expect("addr"));
    fs::write(
        sessions_dir.join("sess.json"),
        format!(r#"{{"id":"sess","platform":"ios","device":"{url}","wdaUrl":"{url}","seq":1}}"#),
    )
    .expect("session");

    let mut turn = lusor(&sessions_dir, &["--direct", r#"{"type":"state"}"#])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("spawn turn");
    let _connection = wait_until_turn_is_running(&phone, &mut turn);

    let while_running = run(&sessions_dir, &["--stop"]);
    turn.kill().expect("kill turn");
    turn.wait().expect("reap turn");
    assert_eq!(while_running.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&while_running.stdout).contains("busy"));

    let next_turn = run(&sessions_dir, &["--direct", r#"{"type":"wait","ms":1}"#]);
    assert_eq!(next_turn.status.code(), Some(0), "{next_turn:?}");
    let stop = run(&sessions_dir, &["--stop"]);
    assert_eq!(stop.status.code(), Some(0), "{stop:?}");
}

#[test]
fn a_session_that_does_not_exist_leaves_no_lock_behind() {
    let tmp = tempfile::tempdir().expect("tempdir");
    let sessions_dir = tmp.path().canonicalize().expect("real path");

    for args in [
        &["--stop"][..],
        &["--direct", r#"{"type":"wait","ms":1}"#][..],
    ] {
        let out = run(&sessions_dir, args);
        assert_eq!(out.status.code(), Some(2), "{out:?}");
        assert!(String::from_utf8_lossy(&out.stdout).contains("not_found"));
        assert!(!sessions_dir.join("sess.lock").exists(), "{args:?}");
    }
}
