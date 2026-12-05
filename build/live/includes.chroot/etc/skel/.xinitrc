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
python3 /usr/share/orion/shell/orion-appserver.py &
python3 /usr/share/orion/shell/orion-shell.py
# never leave the user staring at a dead session
exec xterm -fa Monospace -fs 11
