---
name: termux
description: Run shell commands in the Termux terminal app on Android and report their real result. Use when the task involves Termux, a terminal or command line on the phone, checking another machine over SSH from the phone, or checking whether a device on the local network responds.
keywords: [termux, terminal, shell, command line, bash, ssh, ping, lan, network, exit code]
platform: android
app_package: com.termux
author: juanjosezap
---

# Termux

## Read the screen from a screenshot
The UI tree lists the extra keys (ESC, CTRL, arrows) but not the terminal text.

## Look before you type
Open `com.termux` and take a screenshot. Read its last line before you send any typing, never in the same batch:
- `$` with the cursor after it: ready. If an earlier `ssh` is on screen, first run only `echo $PREFIX`. Without `com.termux` in the answer you are on another machine, even if the prompt looks the same. For a phone task, stop, tell the person a session is open and ask before you type `exit`. Closing it can end their work.
- `>`: an unclosed quote or bracket will swallow whatever you type. Tap `CTRL`, type `c`, and check for `$`.
- No prompt: something is running. Do not type, because your text goes into it. Keep looking for at least two minutes. Then tell the person, and ask before you stop it.
- A question or `password:` that was already there: leave it and tell the person.

## Run a command
1. Add the exit code: `ls; echo "exit=$?"`.
2. If the command changes anything, or the app has just opened, take a screenshot before Enter. The first characters can be lost while typing still reports success. If the line is wrong, tap `CTRL`, type `c`, and type it again.
3. Press Enter, wait, and take a screenshot.
4. It has finished when `exit=` with a number and a new `$` appear below your command. If not, wait as above. Never resend a command that may have run.

`exit=0` covers only the last command on the line, so read the output too. Other numbers usually mean failure, but `grep` gives 1 for no match.

Limit endless commands, as in `ping -c 3 HOST`. `CTRL` then `c` stops one you started, and `exit=` may not print. Report it as stopped.

## Long output
- One swipe can skip lines. Print less instead: `tail -n 20 FILE` or `sed -n 137p FILE`.
- Long lines wrap without a mark. Join the pieces.

## Ask first
- Ask before you delete or overwrite files, install or upgrade packages, change settings, or send data anywhere unless the task says so.
- Never type or guess a password, passphrase or code.

## SSH and local network
Read [references/ssh-and-lan.md](references/ssh-and-lan.md) before you use `ssh` or check a network device.

## Before reporting
Give the output and exit code as shown. Leave out usernames, keys and addresses the person did not give you.
