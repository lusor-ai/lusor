# Google Calendar Android emulator evaluation

## Scope

This records three read-only, multi-step tasks on Google Calendar, first using direct phone-cli navigation and then following the emulator guidance added to `SKILL.md`. No calendar events were created, edited, or deleted.

The baseline ran before the emulator-specific guidance was added. The guided run followed the updated skill manually while using phone-cli for device interaction. This was not an independent LLM agent A/B test.

## Environment

| Component | Version or details |
| --- | --- |
| Host | macOS 26.6.2, ARM64 |
| Device type | Android Emulator, not a real phone |
| AVD | `medium_phone`, `sdk_gphone64_arm64` |
| Android | 16, API 36 |
| Google Calendar | `2025.08.1-730459342-release` |
| phone-cli | `0.7.7` |
| System image | Android 36 Google Play, ARM64 |

The user completed sign-in directly in the emulator. Account identifiers and private event contents are excluded from this report. The account was removed from the emulator after testing, and the emulator was stopped. The AVD remains installed.

## Setup commands

The first Homebrew command below partially succeeded: Android command-line tools and platform-tools installed, while the Temurin installer stopped at a cancelled admin prompt. OpenJDK was then installed as a Homebrew formula.

```sh
brew install --cask temurin android-commandlinetools android-platform-tools
brew install openjdk
JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home android --sdk=/opt/homebrew/share/android-commandlinetools sdk install emulator
JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home android --sdk=/opt/homebrew/share/android-commandlinetools sdk install 'system-images;android-36;google_apis_playstore;arm64-v8a'
JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home android --sdk=/opt/homebrew/share/android-commandlinetools emulator create medium_phone
JAVA_HOME=/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home android --sdk=/opt/homebrew/share/android-commandlinetools emulator start medium_phone
npx -y phone-cli devices
npx -y phone-cli doctor android
npx -y phone-cli --device emulator-5554 open com.google.android.calendar
```

The Android SDK license was accepted by the user before the emulator image was downloaded. phone-cli reported the Android local driver ready. It also warned that direct ADB pairing expects stricter permissions on `~/.android`; this did not block the emulator, which used system ADB.

## Results

Each command was timed separately with `time -p`. Latency below is the sum of those commands' `real` times, not end-to-end wall-clock time. Step counts are phone-cli invocations, including verification reads. The ref IDs and sequence numbers are from the recorded session and must be refreshed on a new run.

| Task | Baseline result | Baseline calls | Baseline latency | Skill-guided result | Guided calls | Guided latency |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| Switch the current view to Schedule | Pass after retry | 6 | 4.25 s | Pass | 4 | 3.25 s |
| Search for a public holiday, open the matching year, and return | Pass | 12 | 10.55 s | Pass | 12 | 8.23 s |
| Switch from Schedule to Week and back to Month | Pass | 8 | 6.53 s | Pass | 8 | 5.06 s |
| **Total** | **3 of 3 passed** | **26** | **21.33 s** | **3 of 3 passed** | **24** | **16.54 s** |

The guided run's summed command time was 4.79 seconds, or about 22.5 percent, lower. This is an observation, not a causal performance result: the guided run was second and may have benefited from warm-up or cached state.

## Exact task commands

### Baseline

#### Task 1: Switch to Schedule

The text selector failed. A fresh read and current ref with its sequence completed the task.

```sh
time -p npx -y phone-cli --device emulator-5554 tap --text "Show Calendar List and Settings drawer"
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e12 --seq 4
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e50 --seq 5
time -p npx -y phone-cli --device emulator-5554 read
```

#### Task 2: Search for a public holiday

Typing the query did not display results until Enter was pressed. The result list contained multiple years; the requested year was selected.

```sh
time -p npx -y phone-cli --device emulator-5554 tap e22 --seq 6
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 type 'Republic Day'
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 press enter
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e21 --seq 9
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e17 --seq 10
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e34 --seq 11
time -p npx -y phone-cli --device emulator-5554 read
```

#### Task 3: Switch views

```sh
time -p npx -y phone-cli --device emulator-5554 tap e12 --seq 12
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e82 --seq 13
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e12 --seq 14
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e72 --seq 15
time -p npx -y phone-cli --device emulator-5554 read
```

### Skill-guided

#### Task 1: Switch to Schedule

The updated guidance uses fresh refs and their matching sequence numbers.

```sh
time -p npx -y phone-cli --device emulator-5554 tap e12 --seq 16
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e89 --seq 17
time -p npx -y phone-cli --device emulator-5554 read
```

#### Task 2: Search for a public holiday

The updated search guidance submits the query, reads fresh results, chooses the matching year, and verifies both dismissal transitions.

```sh
time -p npx -y phone-cli --device emulator-5554 tap e22 --seq 18
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 type 'Republic Day'
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 press enter
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e21 --seq 21
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e17 --seq 22
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e34 --seq 23
time -p npx -y phone-cli --device emulator-5554 read
```

#### Task 3: Switch views

```sh
time -p npx -y phone-cli --device emulator-5554 tap e12 --seq 24
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e82 --seq 25
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e12 --seq 26
time -p npx -y phone-cli --device emulator-5554 read
time -p npx -y phone-cli --device emulator-5554 tap e72 --seq 27
time -p npx -y phone-cli --device emulator-5554 read
```

## Findings

- The drawer control appeared in the accessibility tree, but a text selector for its full label returned `not_found`. Selecting the fresh ref with its matching sequence worked.
- Search results did not appear in the tree until Enter was pressed after typing.
- Annual holiday matches were grouped by year. Selecting by the requested year avoided opening a result from another year.
- View selection and search dismissal worked when each transition was followed by a fresh read.
- No reproducible phone-cli defect was confirmed, so no phone-cli issue was filed.
