# Lusor hiring challenge

The optional Lusor engineering hiring challenge has two tracks. **Option A** is the primary track. Ship a real code pull request to [`github.com/lusor-ai/phone-cli`](https://github.com/lusor-ai/phone-cli) or [`github.com/lusor-ai/lusor`](https://github.com/lusor-ai/lusor) with reproduction steps, regression tests, and honest AI assistance disclosure. **Option B** is the **App Evaluation + Skill + Proof** track on a prioritized mobile app from [`TARGET-APPS.md`](../TARGET-APPS.md). Submitting a challenge pull request is voluntary and optional for hiring applicants, and does not guarantee a response, timeline, interview, job offer, or cash payment.

## Contributor License Agreement

Signing the [Lusor Contributor License Agreement (v1.0)](../CLA.md) at [https://lusor.ai/cla](https://lusor.ai/cla) is optional for hiring evaluation and required to merge and ship your pull request. If you sign the CLA, Lusor may merge, verify, publish, and ship your pull request with zero cash owed. Skills earn 2,500 Lusor credits only after Lusor verifies them on a real phone and promotes them into the main verified `skills/` catalog, and substantive flow or `references/*.md` updates to existing verified skills earn 500 credits only after real-phone verification and merge into `skills/`, under the [credit bounty policy](../skills/README.md#credit-bounty). Opening a pull request or merging into `skills-unverified/` earns 0 credits. If you do not sign the CLA, Lusor evaluates your pull request for hiring consideration and closes it unused.

## Option A. Code pull request (recommended)

Ship a real fix or improvement to Lusor's open-source phone control stack:

1. Star [`lusor-ai/lusor`](https://github.com/lusor-ai/lusor) and [`lusor-ai/phone-cli`](https://github.com/lusor-ai/phone-cli) on GitHub, and follow and like [Lusor on LinkedIn](https://www.linkedin.com/company/lusor).
2. Pick a real issue or bug in either repository:
   - [`github.com/lusor-ai/phone-cli`](https://github.com/lusor-ai/phone-cli): Rust or TypeScript fixes in the iPhone or Android driver, selector engine, snapshot pipeline, daemon, or cross-platform support. Check open issues at [`github.com/lusor-ai/phone-cli/issues`](https://github.com/lusor-ai/phone-cli/issues).
   - [`github.com/lusor-ai/lusor`](https://github.com/lusor-ai/lusor): fixes or improvements in `packages/local`, `packages/cli`, `packages/sdk`, or `packages/sdk-python`.
3. Test your change against a real phone, emulator, or simulator when the fix touches device behavior. You can connect an iPhone via native iOS 27+ in `phone-cli`, WebDriverAgent over an isolated tunnel (`--wda-url`), USB `iproxy`, or iOS Simulator. You can connect an Android device via Wi-Fi (`adb connect` and Wireless Debugging), USB `adb`, or Android Emulator.
4. Open a pull request that includes exact reproduction steps, regression tests covering the fix, redacted verification output naming the device or environment used, and an honest disclosure of any AI assistance you used to write or debug the code.

## Option B. App Evaluation + Skill + Proof

Run `phone-cli` against a prioritized mobile app from [`TARGET-APPS.md`](../TARGET-APPS.md), report reproducible CLI or driver bugs and app quirks, write a battle-tested app skill, and share redacted before-versus-after proof:

1. Star [`lusor-ai/lusor`](https://github.com/lusor-ai/lusor) on GitHub, and follow and like [Lusor on LinkedIn](https://www.linkedin.com/company/lusor).
2. Pick a prioritized app from [`TARGET-APPS.md`](../TARGET-APPS.md), either a [Tier 1 high-demand missing app](../TARGET-APPS.md#tier-1-high-demand-missing-apps) or a [Tier 2 core app stress evaluation](../TARGET-APPS.md#tier-2-core-app-stress-evaluations). Trivial offline utilities such as calculators, timers, and paint apps are [low priority](../TARGET-APPS.md#low-priority-apps) unless your submission reproduces and fixes a real `phone-cli` bug.
3. Run an **App Evaluation** of 3 to 5 realistic multi-step tasks using `phone-cli` (`npm install -g phone-cli` or `npx -y phone-cli`, or `npx lusor-ai` or Lusor MCP). You can connect an iPhone via native iOS 27+ in `phone-cli`, WebDriverAgent over an isolated tunnel (`--wda-url`), USB `iproxy`, or iOS Simulator. You can connect an Android device via Wi-Fi (`adb connect` and Wireless Debugging), USB `adb`, or Android Emulator. Record exact commands, pass or fail per task, step count and latency, and every CLI bug, driver failure, or app quirk you hit. If you discover a real `phone-cli` bug, open a bug issue or fix pull request in [`github.com/lusor-ai/phone-cli`](https://github.com/lusor-ai/phone-cli) and link it in your pull request.
4. Open a pull request against `lusor-ai/lusor` with a battle-tested **Skill** under `skills-unverified/<app>/SKILL.md`, or a substantive flow or `references/*.md` update under `skills/<app>/` for a Tier 2 verified app, following [`skills/README.md`](../skills/README.md). Optionally capture, scrub, and validate a companion `app-map.json` using `phone map sanitize` and `phone map validate <path> --strict` per [`app_maps/SCHEMA.md`](https://github.com/lusor-ai/phone-cli/blob/main/app_maps/SCHEMA.md) and [`phone-cli/CONTRIBUTING.md`](https://github.com/lusor-ai/phone-cli/blob/main/CONTRIBUTING.md).
5. Include **Redacted Proof** in your pull request description, attaching run output, logs, or recordings with zero credentials, emails, phone numbers, payment numbers, session IDs, or private tokens. State clearly whether you ran on a **real phone** or an **emulator or simulator**, list the device, OS version, and app version, and show **before-versus-after** results comparing the baseline run without the skill against the run with the skill. See [`TARGET-APPS.md#what-to-submit`](../TARGET-APPS.md#what-to-submit) for the full requirements.

## Historical submissions

[`challenges/submissions/`](submissions/README.md) archives historical submissions from retired offline challenges. All new hiring challenge submissions use Option A (a code pull request to `phone-cli` or `lusor`) or Option B (the App Evaluation + Skill + Proof format under `skills-unverified/<app>/SKILL.md`, or `skills/<app>/` for Tier 2 verified app updates).

## License

Everything under `challenges/` is MIT licensed. See [`LICENSE`](LICENSE).
