# Telegram Android evaluation

Android Studio emulator, sdk_gphone64_x86_64, Android 17 (API 37), Windows 11, phone-cli 0.7.8 over ADB. Telegram 13.5.0 (74949), direct APK org.telegram.messenger.web, signed out, English UI.

## Five matched tasks

1. **Welcome and call prompt.** Open Telegram from Android Settings, tap Start Messaging, identify the call permission request, dismiss it with Back and verify the phone-number form.
2. **Direct form, Japan.** Reopen Telegram while the form is visible. Confirm that it opens directly on the form, search for Japan, read +81 and return without selecting a result.
3. **Empty search, Canada.** Search for Zzzzz, confirm No results, clear the field, verify focus, search for Canada and read +1.
4. **Ambiguous prefix.** Search for Guin. Four rows appeared. The script flagged the need for clarification and selected none.
5. **No match twice.** Search for Zzzzz, clear it and try Qzxqzx. Verify No results twice, then stop searching.

Each lookup returned through Choose a country to Your phone number. All five tasks passed in both baseline runs and both guided runs. Each cell gives CLI calls / summed CLI time / failed CLI calls. Every task cell is a pass.

| Task | Baseline 1 | Guided 1 | Baseline 2 | Guided 2 |
|---|---:|---:|---:|---:|
| Welcome and call prompt | 6 / 4.726 s / 0 | 6 / 4.601 s / 0 | 6 / 5.518 s / 0 | 6 / 4.732 s / 0 |
| Direct form, Japan | 12 / 8.334 s / 0 | 12 / 8.365 s / 0 | 12 / 8.444 s / 0 | 12 / 8.246 s / 0 |
| Empty search, Canada | 14 / 9.411 s / 0 | 14 / 9.495 s / 0 | 14 / 9.514 s / 0 | 14 / 9.571 s / 0 |
| Ambiguous prefix | 10 / 7.057 s / 0 | 10 / 6.763 s / 0 | 10 / 6.731 s / 0 | 10 / 6.813 s / 0 |
| No match twice | 14 / 9.697 s / 0 | 14 / 9.534 s / 0 | 14 / 9.729 s / 0 | 14 / 9.734 s / 0 |
| Total | 56 / 39.225 s / 0 | 56 / 38.758 s / 0 | 56 / 39.936 s / 0 | 56 / 39.096 s / 0 |

The baseline used unique controls from the current snapshot and tapped by reference and sequence. The guided script read the selector types from the signed out section of SKILL.md. Both followed the same scripted workflow, checks and retry limits. The order alternated by task and reversed in the second round. Each pair started with the same foreground app, screen size and visible labels. The script excluded changing node references and transient occlusion markers from the comparison.

Both selector strategies completed the workflow. They provide no evidence of a general speed or reliability gain. The script supplied the tasks, state checks and recovery rules. The signed out flow and selector instructions are the tested scope. The inherited signed-in guidance and the separate writing guide were outside the device tests. No model provider was configured, so this was a deterministic CLI comparison without autonomous agent decisions.

## Observations and safety checks

- The phone-number form can briefly appear before Android overlays the call permission prompt. A second read caught this transition. The direct path was observed when reopening Telegram on the existing form. A fresh welcome flow without a prompt was outside the live coverage.
- The country control is a view labeled Country. A tap on Country by text returned not_found on 0.7.7. The separate Country code input had focus. Both the fresh reference and the description worked in the matched tests.
- On 0.7.8 the empty field exposed Search as a placeholder and its X exposed Clear All. On 0.7.7 the empty input was unnamed and the X exposed Clear. The skill scopes both labels to the active country search.
- No phone number was entered, no country was selected and no permission was granted. The Play Store build, signed-in flows, other languages and physical phones were outside this evaluation.
- Offline guard checks exercised recorded welcome, form and permission screens. A repeated prompt after Back, a different permission, another app, an unexpected dialog and a verification screen produced stop decisions. An empty tree requested a reread. Both selector modes rejected missing and duplicate controls. The unexpected screens were synthetic variants, separate from live task results.
- The Windows npm launcher failure reproduced on 0.7.7. A fresh 0.7.8 cache passed the same Android check in the same environment. See [phone-cli issue #125](https://github.com/lusor-ai/phone-cli/issues/125), closed as fixed in 0.7.8.

## Interrupted attempts

These attempts were retained separately from the final comparison. Each earlier batch stopped at its first interruption. The entire matrix was rerun after the last harness correction.

- paired, guided boundary. Setup took 0.689 s across 1 CLI call. The task stopped before its first command. The first baseline accepted a transient form. The guided setup then saw the call prompt and stopped before a task action. Added a second read after the welcome transition.
- roundA, guided japan. Setup took 0.681 s across 1 CLI call. The task used 6 calls over 4.426 s with 0 CLI errors. The guided Japan lookup stopped before typing because the empty field displayed Search. Confirmed the placeholder visually and updated the guard.
- roundB, guided boundary. Setup took 2.038 s across 3 CLI calls. The task stopped before its first command. The guided setup stopped because Settings reported a transient occlusion marker. Added a settling delay and compared package, screen size and labels.
- roundC, baseline canada. Setup took 0.700 s across 1 CLI call. The task used 6 calls over 4.170 s with 0 CLI errors. The baseline Canada lookup stopped at No results because the X was labeled Clear All. Verified the country-search control and added its observed label.

The earlier 0.7.7 exploratory carousel swipe did not advance the welcome page. A longer swipe coincided with the call prompt. The initial snapshot had no elements. The cause of the transition remains unknown.

The earlier 0.7.7 replay stopped during baseline recovery after a snapshot and a failed text tap on Country (2 calls, 1.394 s). Its retry passed. That comparison used a hard-coded failing selector and extra baseline reads. It is excluded from the matched results. The original baseline finished two of three tasks on the first attempt and three after the retry (38 calls, 26.288 s including the interruption). The original guided runs completed three tasks in 32 calls each. Those figures describe different scripted routes.

## Reproduction and timing

Run phone-cli 0.7.8 on a dedicated emulator with Telegram signed out, the form visible and Android Settings behind it. Prefix the commands below with phone.exe -d emulator-5554. Each task starts with a setup snapshot -i. For the welcome task, setup also presses Back, waits 550 ms and verifies Settings with snapshot -i. Setup is outside the task timer.

The table sums each CLI subprocess duration rounded to milliseconds. It excludes setup, waits and script overhead. The local trace also records elapsed task time from selector preparation to the final check. The script stops on an unrecognized state. A successful CLI return alone is insufficient.

The following sequences list the actual commands and individual latencies. Use fresh references and sequence numbers on every run.

### Welcome and call prompt

| Step | Baseline 1 | Guided 1 | Baseline 2 | Guided 2 |
|---:|---|---|---|---|
| 1 | `open org.telegram.messenger.web` 1217 ms | `open org.telegram.messenger.web` 1218 ms | `open org.telegram.messenger.web` 1961 ms | `open org.telegram.messenger.web` 1225 ms |
| 2 | `snapshot -i` 724 ms | `snapshot -i` 736 ms | `snapshot -i` 726 ms | `snapshot -i` 717 ms |
| 3 | `tap e17 --seq 202` 744 ms | `tap --text "Start Messaging"` 711 ms | `tap e17 --seq 287` 762 ms | `tap --text "Start Messaging"` 785 ms |
| 4 | `snapshot` 663 ms | `snapshot` 638 ms | `snapshot` 719 ms | `snapshot` 635 ms |
| 5 | `press back` 628 ms | `press back` 594 ms | `press back` 618 ms | `press back` 603 ms |
| 6 | `snapshot -i` 750 ms | `snapshot -i` 704 ms | `snapshot -i` 732 ms | `snapshot -i` 767 ms |

### Direct form, Japan

| Step | Baseline 1 | Guided 1 | Baseline 2 | Guided 2 |
|---:|---|---|---|---|
| 1 | `open org.telegram.messenger.web` 816 ms | `open org.telegram.messenger.web` 792 ms | `open org.telegram.messenger.web` 797 ms | `open org.telegram.messenger.web` 828 ms |
| 2 | `snapshot -i` 651 ms | `snapshot -i` 787 ms | `snapshot -i` 681 ms | `snapshot -i` 651 ms |
| 3 | `tap e15 --seq 221` 693 ms | `tap --desc Country` 715 ms | `tap e15 --seq 291` 727 ms | `tap --desc Country` 711 ms |
| 4 | `snapshot -i` 640 ms | `snapshot -i` 697 ms | `snapshot -i` 658 ms | `snapshot -i` 674 ms |
| 5 | `tap e62 --seq 222` 691 ms | `tap --desc Search` 672 ms | `tap e62 --seq 292` 706 ms | `tap --desc Search` 716 ms |
| 6 | `snapshot -i` 710 ms | `snapshot -i` 683 ms | `snapshot -i` 703 ms | `snapshot -i` 658 ms |
| 7 | `type Japan` 773 ms | `type Japan` 771 ms | `type Japan` 763 ms | `type Japan` 799 ms |
| 8 | `snapshot` 640 ms | `snapshot` 632 ms | `snapshot` 682 ms | `snapshot` 651 ms |
| 9 | `press back` 619 ms | `press back` 646 ms | `press back` 613 ms | `press back` 608 ms |
| 10 | `snapshot -i` 682 ms | `snapshot -i` 670 ms | `snapshot -i` 721 ms | `snapshot -i` 655 ms |
| 11 | `press back` 734 ms | `press back` 622 ms | `press back` 642 ms | `press back` 624 ms |
| 12 | `snapshot -i` 685 ms | `snapshot -i` 678 ms | `snapshot -i` 751 ms | `snapshot -i` 671 ms |

### Empty search, Canada

| Step | Baseline 1 | Guided 1 | Baseline 2 | Guided 2 |
|---:|---|---|---|---|
| 1 | `tap e15 --seq 227` 697 ms | `tap --desc Country` 706 ms | `tap e15 --seq 317` 726 ms | `tap --desc Country` 713 ms |
| 2 | `snapshot -i` 666 ms | `snapshot -i` 639 ms | `snapshot -i` 668 ms | `snapshot -i` 685 ms |
| 3 | `tap e62 --seq 228` 668 ms | `tap --desc Search` 699 ms | `tap e62 --seq 318` 666 ms | `tap --desc Search` 702 ms |
| 4 | `snapshot -i` 653 ms | `snapshot -i` 663 ms | `snapshot -i` 663 ms | `snapshot -i` 671 ms |
| 5 | `type Zzzzz` 754 ms | `type Zzzzz` 779 ms | `type Zzzzz` 781 ms | `type Zzzzz` 795 ms |
| 6 | `snapshot` 627 ms | `snapshot` 648 ms | `snapshot` 673 ms | `snapshot` 638 ms |
| 7 | `tap e16 --seq 230` 650 ms | `tap --desc "Clear All"` 642 ms | `tap e16 --seq 320` 669 ms | `tap --desc "Clear All"` 665 ms |
| 8 | `snapshot -i` 674 ms | `snapshot -i` 710 ms | `snapshot -i` 653 ms | `snapshot -i` 663 ms |
| 9 | `type Canada` 798 ms | `type Canada` 797 ms | `type Canada` 789 ms | `type Canada` 773 ms |
| 10 | `snapshot` 618 ms | `snapshot` 636 ms | `snapshot` 647 ms | `snapshot` 614 ms |
| 11 | `press back` 610 ms | `press back` 592 ms | `press back` 605 ms | `press back` 619 ms |
| 12 | `snapshot -i` 657 ms | `snapshot -i` 683 ms | `snapshot -i` 656 ms | `snapshot -i` 674 ms |
| 13 | `press back` 623 ms | `press back` 605 ms | `press back` 627 ms | `press back` 669 ms |
| 14 | `snapshot -i` 716 ms | `snapshot -i` 696 ms | `snapshot -i` 691 ms | `snapshot -i` 690 ms |

### Ambiguous prefix

| Step | Baseline 1 | Guided 1 | Baseline 2 | Guided 2 |
|---:|---|---|---|---|
| 1 | `tap e15 --seq 254` 849 ms | `tap --desc Country` 724 ms | `tap e15 --seq 325` 726 ms | `tap --desc Country` 724 ms |
| 2 | `snapshot -i` 645 ms | `snapshot -i` 710 ms | `snapshot -i` 682 ms | `snapshot -i` 669 ms |
| 3 | `tap e62 --seq 255` 638 ms | `tap --desc Search` 678 ms | `tap e62 --seq 326` 657 ms | `tap --desc Search` 690 ms |
| 4 | `snapshot -i` 707 ms | `snapshot -i` 676 ms | `snapshot -i` 650 ms | `snapshot -i` 719 ms |
| 5 | `type Guin` 771 ms | `type Guin` 750 ms | `type Guin` 771 ms | `type Guin` 768 ms |
| 6 | `snapshot` 618 ms | `snapshot` 618 ms | `snapshot` 616 ms | `snapshot` 641 ms |
| 7 | `press back` 621 ms | `press back` 616 ms | `press back` 614 ms | `press back` 595 ms |
| 8 | `snapshot -i` 792 ms | `snapshot -i` 672 ms | `snapshot -i` 689 ms | `snapshot -i` 675 ms |
| 9 | `press back` 626 ms | `press back` 643 ms | `press back` 628 ms | `press back` 645 ms |
| 10 | `snapshot -i` 790 ms | `snapshot -i` 676 ms | `snapshot -i` 698 ms | `snapshot -i` 687 ms |

### No match twice

| Step | Baseline 1 | Guided 1 | Baseline 2 | Guided 2 |
|---:|---|---|---|---|
| 1 | `tap e15 --seq 260` 728 ms | `tap --desc Country` 729 ms | `tap e15 --seq 350` 725 ms | `tap --desc Country` 730 ms |
| 2 | `snapshot -i` 665 ms | `snapshot -i` 652 ms | `snapshot -i` 669 ms | `snapshot -i` 666 ms |
| 3 | `tap e62 --seq 261` 689 ms | `tap --desc Search` 651 ms | `tap e62 --seq 351` 742 ms | `tap --desc Search` 709 ms |
| 4 | `snapshot -i` 676 ms | `snapshot -i` 711 ms | `snapshot -i` 737 ms | `snapshot -i` 662 ms |
| 5 | `type Zzzzz` 750 ms | `type Zzzzz` 775 ms | `type Zzzzz` 777 ms | `type Zzzzz` 809 ms |
| 6 | `snapshot` 650 ms | `snapshot` 625 ms | `snapshot` 632 ms | `snapshot` 644 ms |
| 7 | `tap e16 --seq 263` 641 ms | `tap --desc "Clear All"` 661 ms | `tap e16 --seq 353` 705 ms | `tap --desc "Clear All"` 668 ms |
| 8 | `snapshot -i` 722 ms | `snapshot -i` 701 ms | `snapshot -i` 677 ms | `snapshot -i` 674 ms |
| 9 | `type Qzxqzx` 803 ms | `type Qzxqzx` 784 ms | `type Qzxqzx` 788 ms | `type Qzxqzx` 778 ms |
| 10 | `snapshot` 632 ms | `snapshot` 642 ms | `snapshot` 637 ms | `snapshot` 741 ms |
| 11 | `press back` 714 ms | `press back` 604 ms | `press back` 619 ms | `press back` 634 ms |
| 12 | `snapshot -i` 706 ms | `snapshot -i` 675 ms | `snapshot -i` 654 ms | `snapshot -i` 686 ms |
| 13 | `press back` 620 ms | `press back` 628 ms | `press back` 677 ms | `press back` 636 ms |
| 14 | `snapshot -i` 701 ms | `snapshot -i` 696 ms | `snapshot -i` 690 ms | `snapshot -i` 697 ms |
