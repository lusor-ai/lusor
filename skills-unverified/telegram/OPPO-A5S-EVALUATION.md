# Telegram Evaluation: OPPO A5s

## Test environment

| Component | Details |
|---|---|
| Device | OPPO A5s CPH1909 |
| Device type | Physical Android phone |
| Operating system | Android 8.1.0 |
| Telegram package | org.telegram.messenger |
| Telegram version | 13.5.0 |
| Automation | Lusor AI CLI 0.2.11 |
| Model | Google Gemini 3.5 Flash Lite |
| Evaluation date | 1 January 2027 |

## Baseline evaluation without custom skill

Five read-only tasks were evaluated.

| Task | Result | Recorded duration |
|---|---|---:|
| Open Telegram and identify IPO Ji | PASS | 4,021 ms |
| Inspect visible channel messages | PASS | 2,255 ms |
| Scroll and inspect additional messages | PARTIAL | 4,629 ms |
| Inspect channel information | PASS | 3,752 ms |
| Search channel messages by keyword | PASS | Multiple commands |

Baseline summary: 4 PASS, 1 PARTIAL.

## Evaluation with custom skill loaded

The following tasks were run using the Telegram skill supplied through the Lusor CLI `--skill` option.

### Task 1: Find a Telegram channel

Result: PASS.

The agent found and opened IPO Ji.

Reported information:
- Displayed name: IPO Ji.
- Subscriber count: 28.3K.
- Visible subjects included IPO updates and Zepto pre-IPO placement news.

### Task 2: Search channel messages

Result: PASS on retry.

The agent searched IPO Ji for Zepto and reported 11 matching results.

One matching result concerned a ₹444 crore pre-IPO placement.

The initial attempt encountered a temporary Gemini HTTP 503 error. The retry succeeded.

### Task 3: Inspect channel information

Result: PASS on retry.

The agent inspected the IPO Ji channel information and reported:
- Exact displayed subscriber count: 28,375.
- Public invite link: t.me/ipo_ji.
- Channel description and community links.

The initial attempt encountered an automation interaction refusal. A fresh app session allowed the retry to complete.

### Task 4: Scroll and inspect older messages

Result: INCOMPLETE.

The agent performed three scroll gestures, but Gemini returned HTTP 503 before the requested message summaries were produced.

No successful message extraction is claimed.

## Summary

| Evaluation | Result |
|---|---|
| Baseline | 4 PASS, 1 PARTIAL |
| Skill-loaded | 3 PASS, 1 INCOMPLETE |

## Observed behaviour and limitations

1. Telegram exposes useful accessibility information for visible messages and controls.
2. Accessibility references can become stale between interaction sessions.
3. Search requires the correct distinction between tapping, filling and submitting an input.
4. Starting interactions while Telegram is already open sometimes triggered an automation refusal.
5. Retrying after a fresh app session resolved one interaction failure.
6. Temporary Gemini HTTP 503 errors interrupted two test attempts.
7. Lusor saved MP4 recordings through frame capture even though the device screenrecord command was unavailable.

## Improvement opportunities

- Refresh snapshots after navigation and scrolling.
- Improve recovery from stale element references.
- Improve search interaction reliability.
- Return visible message text after each scroll.
- Improve recovery from temporary model-provider errors.

## Evidence and methodology

Testing was performed on a physical OPPO Android phone.

Baseline direct interactions and skill-loaded model-driven runs used different execution methods. They are not a controlled performance benchmark.

No measured speed improvement is claimed.

All evaluation tasks were read-only. No messages were intentionally sent, forwarded or deleted, and no account settings were intentionally changed.

The skill remains unverified pending Lusor review.
