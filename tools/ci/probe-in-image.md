# Running a probe inside the ORION image

`probe-in-image.sh` boots the ISO this repository builds, waits for the ORION desktop, logs in on
the serial console, runs one bash script inside the machine as the `orion` user on `DISPLAY=:0`
(the real GTK/WebKit host, not a substitute), and keeps what it said.

It exists because the image is the only machine in this fleet with a real WebKit2 and a real
ORION session. A probe that needs either cannot be answered anywhere else.

## Dispatch it

    workflow: Probe in the image
    script_path: build/probe-permission-prompt.sh     # any bash file in this repo
    probe_timeout: 180                                # seconds inside the machine

The workflow copies that one file into the image before the build (the guest has **no network**),
builds, boots, runs it, and pushes everything to branch `probe-evidence` and the run's artifact.

## What comes back

| file | what it is |
|---|---|
| `probe.out` | the script's stdout and stderr, verbatim |
| `probe.rc` | its exit code |
| `PROBE-REPORT.txt` | the one-line verdict and the settings it ran with |
| `SHELL-HOST-LOG.txt` | both shell-log paths (`/var/log/orion-shell.log`, `~/.local/state/orion-shell.log`) and `~/.xsession-errors`, with `ls -ld /var/log` |
| `PROBE-DIAGNOSTICS.txt` | dmesg tail, journal tail, the session's process table, and where the shell host's fd 1 and 2 point |
| `before.png`, `after.png` | the session before the script started and after it ended |
| `serial-probe.log` | the guest console, start to finish |
| `from-guest/` | any PNG/PPM the script wrote, copied out over a 9p share |

Exit codes follow `build/GATES.md`: **0** the script ran and exited 0, **1** it ran and failed or
was not in the image, **3** could not measure - with the reason printed.

## Three things this harness learned the hard way

**Markers must be built from a nonce inside the machine.** `build/serial-run.py` refuses a wait
string that appears in the text it is about to send, because the echo of the command would
satisfy the wait and prove nothing. Two probe runs on 2026-12-15 ended with no report at all
because the waits were literal (`MNT_RC_`, `XSESS_END`) and appeared in their own commands. Write
`N=x9; ...; echo MARK_${N}_END` and wait for `MARK_x9_END`.

**A failed redirect kills the command, not just the log.** On 2026-12-15 the session's shell host
was started as `python3 orion-shell.py >>/var/log/orion-shell.log`. In a POSIX shell, a redirect
that cannot be opened means the command never runs, and `/var/log` is root-owned while the session
runs as `orion` - so the desktop never started and `.xinitrc` fell through to its fallback xterm.
When a session shows nothing but an `xterm` titled `orion@orion:~`, that is what happened.

**A redirect check can kill the session it was written to protect.** The first draft of the fix
pre-checked the log with `{ : >>"$LOG"; } 2>/dev/null` inside an `if`. In dash, a redirection error
on a compound command exits the shell with status 2, and `: >>file 2>/dev/null` behaves the same
because `:` is a special built-in - so the guard would have taken the session down in the act of
checking whether it could log. Opening in a subshell is the form that falls through. The lesson is
the same as the one above, one level deeper: the old line's failure mode was "command skipped,
script continues, host never runs", which is silent, not an error anyone can read.

**Do not look for the desktop in one place.** The shell host prints `ORION_DESKTOP_READY` on its
stdout, and where that stdout goes is a decision the image makes. The harness looks in the console
*and* in the shell log, and logs into the console first so the file can be read. There are two
paths to check, not one: `/var/log/orion-shell.log` when the hook created it, and
`~/.local/state/orion-shell.log` when the image fell back to a directory the user owns. A run that
reads only the first reports "(not captured)" for a session that logged perfectly well in the
second.

## Files out of the machine

The QEMU framebuffer can only give back what is on screen, and base64 over a 115200 serial line is
far too slow for a PNG. A 9p share (`-virtfs`, mounted in the guest with the image's own sudo) is
how a probe's own files leave. Every step there is bounded with `timeout`, and a mount that fails
is reported as could-not-extract with the mount error rather than as an empty folder.
