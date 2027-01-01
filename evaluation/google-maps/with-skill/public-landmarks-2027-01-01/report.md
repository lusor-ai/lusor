# Google Maps with-skill evaluation: blocked

## Status

No with-skill workflow was run. There are no with-skill screenshots, action
counts, execution times, success rates, accuracy measurements, improvements,
or regressions to report.

The documented local app-skill loading interface is `lusor-ai run` with
`--skill ./skills/google-maps`; see `docs/core/local-cli.mdx` and
`packages/cli/README.md`. `phone-cli skill install` installs phone-cli's own
agent guidance and is not an app-skill loader.

The working tree showed no staged or unstaged changes in `skills/google-maps`
when checked. This does not establish whether the skill differs from the
version in effect during the baseline.

## Checks and blockers

```text
$ npx --no-install lusor-ai --version
npm ERR! npx canceled due to missing packages and no YES option: ["lusor-ai@0.2.11"]
exit 1

$ node --version
v20.12.2
```

The repository documents Node 22.19 or later or Bun for `lusor-ai`; neither
an alternate Node 22 binary in the checked common locations nor Bun on PATH
was found. `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, and
`MOBILE_USE_CONFIG_PATH` were not set in the process environment. This check
does not rule out other model configuration.

`lusor-ai run` sends screen data to its configured model provider. A
privacy-appropriate, configured local model and compatible runtime are
needed before the requested run can be attempted without exposing potentially
personal screen contents to a third party. No credentials were collected.

Phone-cli device discovery listed no ready Android device. The previously
used emulator was not restarted for this blocked attempt.

## Baseline comparison

The [baseline](../../baseline/public-landmarks-2027-01-01/report.md) reported
5 of 5 workflows passing, 10 successful actions and 4 rejected actions. Its
57.449 seconds is the sum of recorded command times, not end-to-end elapsed
time. It used direct phone-cli control rather than an agent run. Until the
same workflows are actually repeated with the skill loaded, no improvement or
regression can be established. Different execution methods may also affect
action counts and timing.

No real-phone verification was performed.
