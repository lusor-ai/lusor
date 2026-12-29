#!/usr/bin/env bash
#
# build-ios-runner-lib.sh — build the unified Rust static library
# (liblusor_ios_runner.a from crates/lusor-ios-runner) for iOS targets.
#
# Supports two modes:
#   1. Xcode build-phase mode (when DERIVED_FILE_DIR is set):
#      Builds for PLATFORM_NAME (iphoneos or iphonesimulator) into
#      "$DERIVED_FILE_DIR/liblusor_ios_runner.a". Inside a staged driver tree
#      (CONTENT_HASH alongside Lusor/Vendor/ios-runner/device/liblusor_ios_runner.a),
#      copies the prebuilt device archive without invoking cargo.
#   2. Standalone CLI mode (when DERIVED_FILE_DIR is unset):
#      Cross-compiles device (aarch64-apple-ios) and simulator
#      (lipo: aarch64-apple-ios-sim + x86_64-apple-ios) archives into:
#        Lusor/Vendor/ios-runner/device/liblusor_ios_runner.a
#        Lusor/Vendor/ios-runner/simulator/liblusor_ios_runner.a
#      Pass --device-only or --simulator-only to build a single slice.
#
# MAC ONLY — Apple iOS targets require the Apple SDK.

set -euo pipefail

if [ "$(uname -s)" != "Darwin" ]; then
  echo "error: lusor-ios-runner requires the Apple iOS SDK and must be built on macOS" >&2
  exit 1
fi

if [ -n "${HOME:-}" ] && [ -d "$HOME/.cargo/bin" ]; then
  export PATH="$HOME/.cargo/bin:$PATH"
fi

ROOT="${SRCROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
CRATE="$ROOT/../../crates/lusor-ios-runner/Cargo.toml"
OUT_VENDOR="$ROOT/Lusor/Vendor/ios-runner"
PREBUILT_DEVICE="$OUT_VENDOR/device/liblusor_ios_runner.a"
PREBUILT_SIM="$OUT_VENDOR/simulator/liblusor_ios_runner.a"

ensure_cargo_targets() {
  if ! command -v cargo >/dev/null 2>&1; then
    echo "error: cargo is required to build lusor-ios-runner" >&2
    exit 1
  fi
  if [ ! -f "$CRATE" ]; then
    echo "error: missing Rust crate manifest at $CRATE" >&2
    exit 1
  fi
  if command -v rustup >/dev/null 2>&1; then
    local installed
    installed="$(rustup target list --installed)"
    local missing=()
    local t
    for t in "$@"; do
      if ! printf '%s\n' "$installed" | grep -qx "$t"; then
        missing+=("$t")
      fi
    done
    if [ "${#missing[@]}" -gt 0 ]; then
      add_cargo_targets "${missing[@]}"
    fi
  fi
}

# INVARIANT: Serialize rustup across parallel Xcode targets. Two targets carry
# this script as an always-out-of-date phase, so Xcode runs both at once. Each
# `rustup target add` fetches a component to the same content-addressed path
# under ~/.rustup/downloads, and whichever process renames it into place first
# leaves the other failing with a rename ENOENT, which surfaces only as an
# opaque PhaseScriptExecution failure.
add_cargo_targets() {
  local lock="${TMPDIR:-/tmp}/lusor-ios-runner-rustup.lock"
  local waited=0
  while ! mkdir "$lock" 2>/dev/null; do
    if [ "$waited" -ge 600 ]; then
      echo "error: timed out after ${waited}s waiting for $lock" >&2
      return 1
    fi
    sleep 1
    waited=$((waited + 1))
  done
  trap 'rmdir "$lock" 2>/dev/null || true' EXIT

  # The process that held the lock may have installed these while we waited.
  local installed
  installed="$(rustup target list --installed)"
  local still_missing=()
  local t
  for t in "$@"; do
    if ! printf '%s\n' "$installed" | grep -qx "$t"; then
      still_missing+=("$t")
    fi
  done

  local status=0
  if [ "${#still_missing[@]}" -gt 0 ]; then
    rustup target add "${still_missing[@]}" || status=$?
  fi

  rmdir "$lock" 2>/dev/null || true
  trap - EXIT
  return "$status"
}

build_targets() {
  local target_dir="$1"
  shift
  ensure_cargo_targets "$@"
  local target
  for target in "$@"; do
    echo ">> cargo build --release -p lusor-ios-runner --target $target"
    CARGO_TARGET_DIR="$target_dir" \
      cargo build --manifest-path "$CRATE" --release --target "$target"
  done
}

copy_if_changed() {
  local src="$1"
  local dst="$2"
  if [ ! -f "$dst" ] || ! cmp -s "$src" "$dst"; then
    cp "$src" "$dst"
  fi
}

# ---- Mode 1: Xcode build phase ----
if [ -n "${DERIVED_FILE_DIR:-}" ]; then
  PLATFORM="${PLATFORM_NAME:-iphoneos}"
  mkdir -p "$DERIVED_FILE_DIR"
  DST_LIB="$DERIVED_FILE_DIR/liblusor_ios_runner.a"

  if [ "$PLATFORM" = "iphoneos" ] \
      && { [ -f "$ROOT/../../CONTENT_HASH" ] || [ -f "$ROOT/../CONTENT_HASH" ]; } \
      && [ -f "$PREBUILT_DEVICE" ]; then
    copy_if_changed "$PREBUILT_DEVICE" "$DST_LIB"
    exit 0
  fi

  if [ ! -f "$CRATE" ]; then
    if [ "$PLATFORM" = "iphoneos" ] && [ -f "$PREBUILT_DEVICE" ]; then
      copy_if_changed "$PREBUILT_DEVICE" "$DST_LIB"
      exit 0
    elif [ "$PLATFORM" = "iphonesimulator" ] && [ -f "$PREBUILT_SIM" ]; then
      copy_if_changed "$PREBUILT_SIM" "$DST_LIB"
      exit 0
    fi
  fi

  # INVARIANT: Share OBJROOT target dir so parallel Xcode targets reuse one Cargo build.
  TARGET_DIR="${CARGO_TARGET_DIR:-${OBJROOT:-$DERIVED_FILE_DIR}/lusor-ios-runner-cargo-target}"
  case "$PLATFORM" in
    iphoneos)
      build_targets "$TARGET_DIR" aarch64-apple-ios
      copy_if_changed "$TARGET_DIR/aarch64-apple-ios/release/liblusor_ios_runner.a" "$DST_LIB"
      ;;
    iphonesimulator)
      build_targets "$TARGET_DIR" aarch64-apple-ios-sim x86_64-apple-ios
      TMP_LIB="$DERIVED_FILE_DIR/.liblusor_ios_runner.a.$$"
      lipo -create \
        "$TARGET_DIR/aarch64-apple-ios-sim/release/liblusor_ios_runner.a" \
        "$TARGET_DIR/x86_64-apple-ios/release/liblusor_ios_runner.a" \
        -output "$TMP_LIB"
      if [ ! -f "$DST_LIB" ] || ! cmp -s "$TMP_LIB" "$DST_LIB"; then
        mv -f "$TMP_LIB" "$DST_LIB"
      else
        rm -f "$TMP_LIB"
      fi
      ;;
    *)
      echo "error: unsupported Apple platform $PLATFORM/${CURRENT_ARCH:-unknown}" >&2
      exit 1
      ;;
  esac
  exit 0
fi

# ---- Mode 2: Standalone CLI ----
BUILD_DEVICE=1
BUILD_SIM=1
case "${1:-}" in
  --device-only)
    BUILD_SIM=0
    ;;
  --simulator-only)
    BUILD_DEVICE=0
    ;;
  "")
    ;;
  *)
    echo "usage: $0 [--device-only | --simulator-only]" >&2
    exit 2
    ;;
esac

TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT/../../crates/target}"
TARGETS=()
if [ "$BUILD_DEVICE" -eq 1 ]; then
  TARGETS+=(aarch64-apple-ios)
fi
if [ "$BUILD_SIM" -eq 1 ]; then
  TARGETS+=(aarch64-apple-ios-sim x86_64-apple-ios)
fi

build_targets "$TARGET_DIR" "${TARGETS[@]}"

echo ">> Staging archives under $OUT_VENDOR"
if [ "$BUILD_DEVICE" -eq 1 ]; then
  mkdir -p "$OUT_VENDOR/device"
  cp "$TARGET_DIR/aarch64-apple-ios/release/liblusor_ios_runner.a" "$PREBUILT_DEVICE"
  lipo -info "$PREBUILT_DEVICE"
fi

if [ "$BUILD_SIM" -eq 1 ]; then
  mkdir -p "$OUT_VENDOR/simulator"
  lipo -create \
    "$TARGET_DIR/aarch64-apple-ios-sim/release/liblusor_ios_runner.a" \
    "$TARGET_DIR/x86_64-apple-ios/release/liblusor_ios_runner.a" \
    -output "$PREBUILT_SIM"
  lipo -info "$PREBUILT_SIM"
fi
