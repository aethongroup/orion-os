#!/bin/sh
# ORION OS graphical session
xset -dpms
xset s off
xset s noblank
export XDG_CURRENT_DESKTOP=ORION
export XDG_SESSION_TYPE=x11
export GDK_BACKEND=x11
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export LIBGL_ALWAYS_SOFTWARE=1
export WEBKIT_DISABLE_COMPOSITING_MODE=1
export WEBKIT_DISABLE_DMABUF_RENDERER=1
export GDK_GL=disable
# this boot's accent, before anything draws: the desktop, the window decorations
# and the programs all take their colour from it, and it is a different one each
# boot. A failure here must not cost the session, so it is best-effort.
/usr/local/bin/orion-palette apply >/dev/null 2>&1 || true
# window manager: window management only, the shell draws the desktop
openbox --config-file /usr/share/orion/openbox/rc.xml --sm-disable &
sleep 1
# no window shorter than 640 px (openbox has no minimum-size rule); best effort
/usr/local/bin/orion-minheight >/dev/null 2>&1 &
# boot menu entries "safe mode" / "recovery": no desktop, no apps, just the state check
MODE=""
grep -q "orion.safe=1" /proc/cmdline && MODE=safe
grep -q "orion.recovery=1" /proc/cmdline && MODE=recovery
if [ -n "$MODE" ]; then
  case "$MODE" in
    safe) TITLE="ORION safe mode" ;;
    *)    TITLE="ORION recovery" ;;
  esac
  exec xterm -maximized -T "$TITLE" -fa Monospace -fs 14 -bg '#0a0d1c' -fg '#e9ecf3' -e /usr/local/bin/orion-recovery "$MODE"
fi
# Live session: the ISO is the computer for as long as it is running. Offer the
# two things a person can want here, then get out of the way. It is skipped when
# the system was installed to a disk, and it can never hold the session hostage:
# the window closes itself after a minute.
if [ -d /run/live/medium ] || [ -d /lib/live/mount/medium ]; then
  /usr/local/bin/orion-welcome || true
fi
python3 /usr/share/orion/shell/orion-appserver.py &
# Installed system only: the first boot finishes the machine. It runs behind the
# desktop, it can be closed, and it never blocks the session - a machine that
# boots to a system with nothing in it would be worse than a big ISO.
if [ ! -d /run/live/medium ] && [ ! -d /lib/live/mount/medium ]; then
  # after the shell has drawn its desktop, not before: a setup window that opens
  # first ends up behind a full-screen shell and looks like nothing happened
  ( for i in $(seq 1 90); do
      [ -e /run/orion/shell-ready ] && break
      [ -e /run/orion-shell-ready ] && break
      sleep 2
    done
    exec /usr/local/bin/orion-firstboot >>/var/log/orion-firstboot.log 2>&1 ) &
fi
# The shell's self-test opens real windows (it launches LUCID to read the packaged
# bytes and opens a second one for the rollback check). A person's machine never runs
# it: with no network that window is blank and sits on top of the first-boot card, and
# with a network it is a window nobody asked for that appears and closes itself. It is
# off unless a gate asks: build/boot-test.sh drops /etc/orion/selftest once it has a
# console, and the shell picks it up without a restart.
# The shell host's own stream goes to a file as well as to this console: a probe that runs
# inside the image can read a file and cannot read tty1, so without this every ORION_PERM
# line, every launch failure and every refused path is invisible in an in-image run and a
# red probe has to be diagnosed from fd listings. Append, so a session that restarts keeps
# what the last one said, and it changes nothing a person sees.
#
# A redirection that cannot be opened does not fail loudly and does not stop the script: the
# command is skipped, and the session carries on without it. That is how this line, pointing
# at a root-owned /var/log from a session that is not root, left a bare xterm where the
# desktop should have been - the shell host never ran and nothing said so. So the log is
# opened first, and when it cannot be, the stream goes somewhere this session owns. A missing
# log must cost the log, never the desktop.
ORION_SHELL_LOG=/var/log/orion-shell.log
# The open is tried in a subshell on purpose: a redirection error on a compound command, or on
# a special built-in like ":", is fatal to a non-interactive shell and would end the session
# here instead of skipping one command. A subshell that cannot open the file only exits
# non-zero, and this shell goes on to pick a path it can use.
if ! ( : >>"$ORION_SHELL_LOG" ) 2>/dev/null; then
  ORION_SHELL_LOG="$HOME/.local/state/orion-shell.log"
  mkdir -p "$HOME/.local/state" 2>/dev/null || true
  ( : >>"$ORION_SHELL_LOG" ) 2>/dev/null || ORION_SHELL_LOG=/dev/null
  # say it where the serial console and the harness can see it: a silent fallback would hide
  # the reason the log is not where the probe looks for it
  ( printf 'orion-shell: /var/log/orion-shell.log is not writable; logging to %s\n' "$ORION_SHELL_LOG" >/dev/ttyS0 ) 2>/dev/null || true
fi
# Belt and braces on the line itself: if the redirect still fails, the host runs anyway, with
# its stream on the console. The desktop does not depend on a file being writable.
( exec python3 /usr/share/orion/shell/orion-shell.py ) >>"$ORION_SHELL_LOG" 2>&1 || python3 /usr/share/orion/shell/orion-shell.py
# never leave the user staring at a dead session
exec xterm -fa Monospace -fs 11
