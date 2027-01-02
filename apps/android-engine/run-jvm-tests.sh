#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ -n "${ANDROID_HOME:-}" ]; then
  SDK_ROOT="$ANDROID_HOME"
elif [ -n "${ANDROID_SDK_ROOT:-}" ]; then
  SDK_ROOT="$ANDROID_SDK_ROOT"
elif [ -d "$HOME/Library/Android/sdk" ]; then
  SDK_ROOT="$HOME/Library/Android/sdk"
else
  SDK_ROOT="$HOME/Android/Sdk"
fi

ANDROID_JAR="${ANDROID_JAR:-$SDK_ROOT/platforms/android-34/android.jar}"

if [ -z "${JAVAC:-}" ]; then
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac" ]; then
    JAVAC="$JAVA_HOME/bin/javac"
  elif command -v javac >/dev/null 2>&1; then
    JAVAC="$(command -v javac)"
  else
    JDK_ARCH=$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/')
    JAVAC="/usr/lib/jvm/java-17-openjdk-${JDK_ARCH}/bin/javac"
  fi
fi

JAVA_BIN="$(dirname "$JAVAC")/java"
[ -f "$ANDROID_JAR" ] || { echo "android.jar not found at $ANDROID_JAR" >&2; exit 1; }
[ -x "$JAVAC" ] || { echo "javac not found at $JAVAC" >&2; exit 1; }
[ -x "$JAVA_BIN" ] || { echo "java not found at $JAVA_BIN" >&2; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/classes" "$WORK/test-classes" "$WORK/shim-classes"

SRC_FILES=()
while IFS= read -r -d '' f; do
  SRC_FILES+=("$f")
done < <(find src local -name '*.java' -print0 | LC_ALL=C sort -z)

TEST_FILES=()
while IFS= read -r -d '' f; do
  TEST_FILES+=("$f")
done < <(find test -name '*.java' -print0 | LC_ALL=C sort -z)

SHIM_FILES=()
while IFS= read -r -d '' f; do
  SHIM_FILES+=("$f")
done < <(find test-shims -name '*.java' -print0 | LC_ALL=C sort -z)

"$JAVAC" -encoding UTF-8 -source 11 -target 11 -cp "$ANDROID_JAR" -d "$WORK/classes" "${SRC_FILES[@]}"
"$JAVAC" -encoding UTF-8 -source 11 -target 11 -cp "$WORK/classes:$ANDROID_JAR" -d "$WORK/test-classes" "${TEST_FILES[@]}"
"$JAVAC" -encoding UTF-8 -source 11 -target 11 -cp "$ANDROID_JAR" -d "$WORK/shim-classes" "${SHIM_FILES[@]}"

echo "Running HumanizedMotionTest..."
"$JAVA_BIN" -cp "$WORK/test-classes:$WORK/classes:$ANDROID_JAR" com.lusor.agent.HumanizedMotionTest

echo "Running LocalDaemonTest..."
"$JAVA_BIN" -cp "$WORK/test-classes:$WORK/classes:$ANDROID_JAR" com.lusor.agent.LocalDaemonTest

echo "Running UiCaptureScreenSizeTest..."
"$JAVA_BIN" -cp "$WORK/test-classes:$WORK/classes:$ANDROID_JAR" com.lusor.agent.UiCaptureScreenSizeTest

echo "Running UiCaptureWalkerTest..."
"$JAVA_BIN" -cp "$WORK/test-classes:$WORK/classes:$WORK/shim-classes:$ANDROID_JAR" com.lusor.agent.UiCaptureWalkerTest

echo "Running ClickableSpansTest..."
"$JAVA_BIN" -cp "$WORK/test-classes:$WORK/classes:$WORK/shim-classes:$ANDROID_JAR" com.lusor.agent.ClickableSpansTest

echo "Running LocalMain --serve --stdio subprocess smoke..."
python3 - "$JAVA_BIN" "$WORK/classes:$ANDROID_JAR" <<'PY'
import json
import subprocess
import sys

java_bin, cp = sys.argv[1], sys.argv[2]

def run_cli(args, stdin_text=None):
    return subprocess.run(
        [java_bin, "-cp", cp, "com.lusor.agent.LocalMain", *args],
        input=stdin_text,
        text=True,
        capture_output=True,
        timeout=15,
    )

# 1. Invalid socket name rejected with exit 2 and JSON error.
bad_sock = run_cli(["--serve", "--socket", "../escape"])
assert bad_sock.returncode == 2, f"expected rc=2, got {bad_sock.returncode}: {bad_sock.stdout} {bad_sock.stderr}"
err = json.loads(bad_sock.stdout.strip())
assert err["ok"] is False and "invalid socket name" in err["error"], err

# 2. --stdio + --socket rejected with exit 2.
conflict = run_cli(["--serve", "--stdio", "--socket", "valid-name"])
assert conflict.returncode == 2, f"expected rc=2, got {conflict.returncode}"

# 3. --help exits 0 and mentions serve.
help_res = run_cli(["--help"])
assert help_res.returncode == 0 and "--serve" in help_res.stdout, help_res.stdout

# 4. --serve --stdio handles ping, version, clock, malformed JSON, oversized line, shutdown.
huge = '{"op":"ping","pad":"' + ("a" * 70000) + '"}'
script = "\n".join([
    '{"id":"sub-1","op":"ping"}',
    '{"id":2,"op":"version"}',
    '{"id":"sub-3","op":"clock"}',
    '{malformed',
    huge,
    '{"id":"sub-4","op":"shutdown"}',
    '{"id":"ignored","op":"ping"}',
]) + "\n"
stdio_res = run_cli(["--serve", "--stdio"], stdin_text=script)
assert stdio_res.returncode == 0, f"expected rc=0, got {stdio_res.returncode}: {stdio_res.stderr}"
replies = [json.loads(line) for line in stdio_res.stdout.strip().splitlines()]
assert len(replies) == 6, f"expected 6 replies, got {len(replies)}: {replies}"
assert replies[0]["ok"] is True and replies[0]["id"] == "sub-1" and replies[0]["data"]["mode"] == "daemon"
assert replies[1]["ok"] is True and replies[1]["id"] == 2 and replies[1]["data"]["license"] == "MIT"
assert replies[1]["data"].get("humanize") is True and "humanize" in replies[1]["data"].get("capabilities", [])
assert replies[2]["ok"] is True and replies[2]["id"] == "sub-3" and "epoch_ms" in replies[2]["data"]
assert replies[3]["ok"] is False and replies[3]["error"] == "invalid JSON request"
assert replies[4]["ok"] is False and "exceeds maximum length" in replies[4]["error"]
assert replies[5]["ok"] is True and replies[5]["id"] == "sub-4" and replies[5]["op"] == "shutdown"
print("  PASS subprocess --serve --stdio & CLI flag checks")
PY
