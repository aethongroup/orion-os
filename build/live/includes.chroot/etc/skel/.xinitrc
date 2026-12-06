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
# window manager: window management only, the shell draws the desktop
openbox --config-file /usr/share/orion/openbox/rc.xml --sm-disable &
sleep 1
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
python3 /usr/share/orion/shell/orion-appserver.py &
python3 /usr/share/orion/shell/orion-shell.py
# never leave the user staring at a dead session
exec xterm -fa Monospace -fs 11
