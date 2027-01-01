# Google Maps baseline evaluation

- Device: Android Emulator, Pixel_9_Pro_XL_API_35, model sdk_gphone64_arm64.
- Android: 15. Google Maps: 26.45.00.1011720968.
- Tool: phone-cli 0.7.6, local ADB. No app skill was loaded.
- No sign-in, personal content, messages, saved places, or settings changes.
- This is a baseline only, not a before-versus-after skill comparison.

An action step is an `open`, `tap`, or `type` command; snapshots are counted
separately as CLI calls. Elapsed times below are the sums of shell `real`
times for the listed task commands, not wall-clock durations including pauses.
The redacted [command log](./commands.md) contains the commands and observations.

| Task | Result | Action steps | CLI calls | Command elapsed |
| --- | --- | ---: | ---: | ---: |
| Launch Maps and identify the current screen | Pass: Explore screen, with a sign-in option | 1 | 2 | 12.261 s |
| Search for the Eiffel Tower and identify the result | Pass: result included Eiffel Tower and Av. Gustave Eiffel | 2 | 4 | 7.646 s |
| Inspect the layers panel and return without changing a layer | Pass: Default was checked; Explore screen restored | 2 | 4 | 11.920 s |
| Open the Coffee category and return | Pass: category results and filters appeared; Explore screen restored | 2 | 4 | 12.240 s |

## Errors and quirks

- The first `npx --no-install` check failed because phone-cli was not locally
  available. The documented `npx -y phone-cli@0.7.6` invocation was then used.
- Initial discovery found no Android device. The existing emulator was started,
  booted, and subsequently detected by phone-cli.
- After the landmark result appeared, the next snapshot unexpectedly showed
  the Android launcher. A targeted crash-buffer check yielded no matching
  crash lines. The cause was not established; reopening Maps restored Explore.
- The interactive snapshot did not label the layers checkbox, although the
  full snapshot exposed a nearby `Layers` label. The layers menu itself had
  labeled controls.
- Search results included sponsored content. No links, ads, or external
  actions were opened.

No skill, pull request, or claim of real-phone verification is included.
