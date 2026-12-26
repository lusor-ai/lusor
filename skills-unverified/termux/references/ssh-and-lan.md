# SSH and local network checks

## Check another machine
- Prefer one command that connects, runs and returns: `ssh HOST "df -h /"; echo "exit=$?"`. The phone's own prompt comes back by itself, so later commands cannot land on the wrong machine.
- Use the host name the person gave you. `exit=255` usually means SSH itself failed, so read the message. `exit=127` with "not found" can mean `ssh` is missing on the phone: ask before installing `openssh`. Other numbers normally come from the remote command.
- Keep to commands that only read, such as `df -h /`, `uptime` or `free -h`. Ask before any that change the other machine.

## If you need an open session
The two prompts can look the same. Run `echo $PREFIX` after you connect and again before any command that matters: it contains `com.termux` only on the phone. When you are done, type `exit` and check for a "Connection to ... closed" line and the phone's prompt.

## Stop and hand over
- "The authenticity of host ... can't be established": do not answer `yes`. Show the person the fingerprint. They check it and answer it themselves.
- "REMOTE HOST IDENTIFICATION HAS CHANGED": stop. Do not remove the old key.
- `password:` or a passphrase prompt: nothing appears on screen while someone types there. Enter nothing.

If your own command caused the prompt, tap `CTRL`, type `c`, and check that the phone's `$` is back. If it was already there, leave it. Either way, tell the person what it asked for.

## Is a device up?
- `ping -c 3 ADDRESS; echo "exit=$?"`. Wait for `exit=` with a number. `0 received` means no reply. An error with no "packets transmitted" line means the check did not run, for example a wrong name or no network. Report that error instead.
- No reply does not prove a device is off. Some devices ignore ping. Say "did not respond".
- Check only the devices the person named. Ask before scanning a whole network.
