# wear-cli

Zero-LLM-key CLI for controlling Wear OS watches and emulators.

`wear-cli` wraps [`phone-cli`](https://github.com/lusor-ai/phone-cli) with Android platform defaults (`--platform android`) and Wear OS hardware key commands. Local runs require no account and no model API key, and work over Wi-Fi (`adb connect` and Wireless Debugging), USB `adb`, and Android Emulators.

Independent open-source tool, not affiliated with Apple or Google.

## Install

```bash
cargo install wear-cli
```

Or install the npm package:

```bash
npm install -g wear-cli
```

## Quick start

```bash
wear-cli devices
wear-cli doctor android
wear-cli snapshot -i
wear-cli tap e2 --seq 1
wear-cli press stem_primary
wear-cli press crown
wear-cli screenshot ./wear.png
```

## Platform default and backend resolution

`wear-cli` prepends `--platform android` on device commands unless `--platform`, `-p`, or `--cloud` is already present. Utility commands (`help`, `version`, `skill`, `mcp`, and `browser`) forward directly without injecting `--platform`.

Backend resolution order:

1. `PHONE_CLI_BIN` environment variable, if set
2. `phone` on `PATH`
3. `phone-cli` on `PATH`
4. `npx --yes phone-cli@0.5.0` fallback when `npx` is on `PATH`

## Source and docs

Source, prebuilt binaries, MCP setup, and full command documentation live at [github.com/lusor-ai/phone-cli](https://github.com/lusor-ai/phone-cli).
