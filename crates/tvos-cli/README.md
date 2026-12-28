# tvos-cli

Zero-LLM-key CLI for controlling Apple TV (tvOS) devices, simulators, and local virtual Apple TV guests.

`tvos-cli` wraps [`phone-cli`](https://github.com/lusor-ai/phone-cli) with Apple platform defaults (`--platform ios`) and tvOS remote-control commands. Local runs require no account and no model API key, and work across Wi-Fi, Tailscale, USB, isolated WDA tunnels (`--wda-url`), Xcode simulators, and local `vphone-cli` 3.x virtual guests (`--vphone-sock`, requires `phone-cli 0.6.0+`).

Independent open-source tool, not affiliated with Apple or Google.

## Install

```bash
cargo install tvos-cli
```

Or install the npm package:

```bash
npm install -g tvos-cli
```

## Quick start

```bash
tvos-cli devices
tvos-cli snapshot -i
tvos-cli press dpad_right
tvos-cli press dpad_center
tvos-cli press menu
tvos-cli press play_pause
tvos-cli screenshot ./apple-tv.png
```

## Platform default and backend resolution

`tvos-cli` prepends `--platform ios` on device commands unless `--platform`, `-p`, or `--cloud` is already present. Utility commands (`help`, `version`, `skill`, `mcp`, and `browser`) forward directly without injecting `--platform`.

Backend resolution order:

1. `PHONE_CLI_BIN` environment variable, if set
2. `phone` on `PATH`
3. `phone-cli` on `PATH`
4. `npx --yes phone-cli@0.5.0` fallback when `npx` is on `PATH`

## Source and docs

Source, prebuilt binaries, MCP setup, and full command documentation live at [github.com/lusor-ai/phone-cli](https://github.com/lusor-ai/phone-cli).
