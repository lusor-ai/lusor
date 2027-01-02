# Historical challenge submissions

This folder archives historical submissions from Lusor's retired offline challenges. Do not add new files under `challenges/submissions/`.

## Current hiring challenge

All new optional hiring challenge submissions use one of two tracks:

- **Option A (recommended).** Open a real code pull request to [`github.com/lusor-ai/phone-cli`](https://github.com/lusor-ai/phone-cli) (Rust or TypeScript iPhone or Android driver, selector, snapshot, daemon, or cross-platform fixes; check [`github.com/lusor-ai/phone-cli/issues`](https://github.com/lusor-ai/phone-cli/issues)) or [`github.com/lusor-ai/lusor`](https://github.com/lusor-ai/lusor) (`packages/local`, `packages/cli`, `packages/sdk`, or `packages/sdk-python`) with reproduction steps, regression tests, and honest AI assistance disclosure.
- **Option B.** Follow the **App Evaluation + Skill + Proof** bar on a prioritized app from [`TARGET-APPS.md`](../../TARGET-APPS.md), adding a new app skill under `skills-unverified/<app>/SKILL.md` or a substantive verified flow or `references/*.md` update under `skills/<app>/` with 3 to 5 realistic multi-step `phone-cli` tasks and redacted before-versus-after proof naming real phone versus emulator or simulator.

Follow the full instructions in [`challenges/README.md`](../README.md) and the skill format guide in [`skills/README.md`](../../skills/README.md). Submitting a challenge pull request is voluntary and optional, and does not guarantee a response, timeline, interview, job offer, or cash payment.

## Contributor License Agreement

Signing the [Lusor Contributor License Agreement (v1.0)](../../CLA.md) at [https://lusor.ai/cla](https://lusor.ai/cla) is optional for hiring evaluation and required to merge and ship your pull request. If you sign the CLA, Lusor may merge, verify, publish, and ship your pull request with zero cash owed. Skills earn 2,500 Lusor credits only after Lusor verifies them on a real phone and promotes them into the main verified `skills/` catalog, and substantive flow or `references/*.md` updates to existing verified skills earn 500 credits only after real-phone verification and merge into `skills/`, under the [credit bounty policy](../../skills/README.md#credit-bounty). Opening a pull request or merging into `skills-unverified/` earns 0 credits. If you do not sign the CLA, Lusor evaluates your pull request for hiring consideration and closes it unused.
