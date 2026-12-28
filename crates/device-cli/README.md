# device-cli

Unified zero-LLM-key CLI for controlling real and virtual devices across Apple and Android form factors.

`device-cli` wraps [`phone-cli`](https://github.com/lusor-ai/phone-cli) so agents and developers can drive iPhones, iPads, Android phones and tablets, Apple TV (tvOS), Apple Watch (watchOS), Android TV, Fire TV, Wear OS, simulators, emulators, and local `vphone-cli` 3.x virtual guests from one command set. Local control runs on your machine over USB, Wi-Fi, Tailscale, isolated tunnels, emulators, or simulators with no account and no model API key. Pass `--cloud` to run the same commands against Lusor Cloud devices.

Independent open-source tool, not affiliated with Apple or Google.

## Install

```bash
cargo install device-cli
```

Or install the npm package:

```bash
npm install -g device-cli
```

## Quick start

```bash
device-cli devices
device-cli doctor
device-cli snapshot -i
device-cli tap e4 --seq 1
device-cli press dpad_center
device-cli screenshot ./screen.png
device-cli mcp
```

## Backend resolution

`device-cli` resolves the `phone-cli` backend in this order:

1. `PHONE_CLI_BIN` environment variable, if set
2. `phone` on `PATH`
3. `phone-cli` on `PATH`
4. `npx --yes phone-cli@0.5.0` fallback when `npx` is on `PATH`

All arguments are forwarded as-is across all platforms and form factors, preserving stdout, stderr, stdin, and the exit code.

## Source and docs

Source, prebuilt binaries, MCP setup, and full command documentation live at [github.com/lusor-ai/phone-cli](https://github.com/lusor-ai/phone-cli).
