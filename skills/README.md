# Lusor iPhone agent skills

Agent skills that teach coding agents how to operate iPhone apps via the Lusor MCP tools / phone-cli.

## Skill format

Each skill lives in `skills-unverified/<App>/SKILL.md` and documents:

| Section | Purpose |
|---------|---------|
| Navigation paths | Verified tap sequences to reach each screen |
| Selectors | Element refs/text/desc used for each tap |
| Edge cases | Empty states, alerts, permission dialogs |
| Failure recoveries | What to do when a tap/step fails |

## Use

Open your agent and ask, for example:

- "Open WhatsApp and send a message"
- "Start a new chat in Messages"
- "Search YouTube for a video"

The agent uses only verified paths from the SKILL.md, reports pass/fail per step, and never logs sensitive data.
