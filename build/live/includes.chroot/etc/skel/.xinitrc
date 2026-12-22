#!/bin/sh
# ORION OS graphical session
# Say on the console that the graphical session is starting, and later how it ended. When a
# session dies the journal holds the reason and the console holds nothing, which is why the
# fail-safe entry read as a black box: it reached graphical.target, started session-1.scope, and
# then went quiet. A handful of lines on the console is what makes that legible from outside.
say_console() { printf '%s\n' "$*" >/dev/console 2>/dev/null || true; }
say_console "ORION_SESSION x11 starting"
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
# A session bus, before anything that needs one. Run 50668148641: waydroid's screen client asked for its
# service and the machine answered with the system bus only ("system bus names with waydro in them:
# id.waydro.Container"), because this session never started one - and the notifications service was
# missing for the same reason. dbus-launch prints the environment; every program this session starts
# inherits the address from here.
if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ] && command -v dbus-launch >/dev/null 2>&1; then
  eval "$(dbus-launch --sh-syntax)"
  export DBUS_SESSION_BUS_ADDRESS DBUS_SESSION_BUS_PID
fi
# this boot's accent, before anything draws: the desktop, the window decorations
# and the programs all take their colour from it, and it is a different one each
# boot. A failure here must not cost the session, so it is best-effort.
/usr/local/bin/orion-palette apply >/dev/null 2>&1 || true
# window manager: window management only, the shell draws the desktop
openbox --config-file /usr/share/orion/openbox/rc.xml --sm-disable &
sleep 1
# A compositor, because the look he approves from the preview has 10px corners and a shadow and
# openbox draws neither. Best effort on purpose: if it will not start, the desktop is the flat one
# it was before and the session is not held hostage by a picture - the log says which happened.
if command -v picom >/dev/null 2>&1; then
  picom --config /etc/xdg/picom.conf >/var/log/orion-picom.log 2>&1 &
  sleep 1
  if ! pgrep -x picom >/dev/null 2>&1; then
    echo "picom did not stay up; windows will be square (see /var/log/orion-picom.log)" \
      >>/var/log/orion-picom.log 2>&1
  fi
fi
# no window shorter than 640 px (openbox has no minimum-size rule); best effort
/usr/local/bin/orion-minheight >/dev/null 2>&1 &
# boot menu entries "safe mode" / "recovery": no desktop, no apps, just the state check
MODE=""
grep -q "orion.safe=1" /proc/cmdline && MODE=safe
grep -q "orion.recovery=1" /proc/cmdline && MODE=recovery
grep -q "orion.diskcheck=1" /proc/cmdline && MODE=diskcheck
if [ "$MODE" = "diskcheck" ]; then
  # The check is its own screen rather than a row in the recovery menu: it names the
  # partition, refuses the mounted ones and the disc it booted from, and asks for a typed
  # yes. That is a conversation, and it does not belong behind a number on another menu.
  exec xterm -maximized -T "ORION disk check" -fa Monospace -fs 14 -bg '#0a0d1c' -fg '#e9ecf3' -e /usr/local/bin/orion-diskcheck
fi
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
python3 /usr/share/orion/shell/orion-shell.py
shell_status=$?
say_console "ORION_SESSION shell exited status=$shell_status"
# never leave the user staring at a dead session
exec xterm -fa Monospace -fs 11
