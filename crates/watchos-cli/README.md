# watchos-cli

Zero-LLM-key CLI for controlling Apple Watch (watchOS) devices, simulators, and local virtual watchOS guests.

`watchos-cli` wraps [`phone-cli`](https://github.com/lusor-ai/phone-cli) with Apple platform defaults (`--platform ios`) and watch-focused commands. Local runs require no account and no model API key, and work across Wi-Fi, Tailscale, USB, isolated WDA tunnels (`--wda-url`), Xcode simulators, and local `vphone-cli` 3.x virtual guests (`--vphone-sock`, requires `phone-cli 0.6.0+`).

Independent open-source tool, not affiliated with Apple or Google.

## Install

```bash
cargo install watchos-cli
```

Or install the npm package:

```bash
npm install -g watchos-cli
```

## Quick start

```bash
watchos-cli devices
watchos-cli snapshot -i
watchos-cli tap e2 --seq 1
watchos-cli swipe up
watchos-cli press crown
watchos-cli press home
watchos-cli screenshot ./watch.png
```

## Platform default and backend resolution

`watchos-cli` prepends `--platform ios` on device commands unless `--platform`, `-p`, or `--cloud` is already present. Utility commands (`help`, `version`, `skill`, `mcp`, and `browser`) forward directly without injecting `--platform`.

Backend resolution order:

1. `PHONE_CLI_BIN` environment variable, if set
2. `phone` on `PATH`
3. `phone-cli` on `PATH`
4. `npx --yes phone-cli@0.5.0` fallback when `npx` is on `PATH`

## Source and docs

Source, prebuilt binaries, MCP setup, and full command documentation live at [github.com/lusor-ai/phone-cli](https://github.com/lusor-ai/phone-cli).
