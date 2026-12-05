#!/bin/sh
# ORION OS graphical session
xset -dpms
xset s off
xset s noblank
export XDG_CURRENT_DESKTOP=ORION
export XDG_SESSION_TYPE=x11
# window manager: window management only, the shell draws the desktop
openbox --config-file /usr/share/orion/openbox/rc.xml --sm-disable &
sleep 1
python3 /usr/share/orion/shell/orion-shell.py
# never leave the user staring at a dead session
exec xterm -fa Monospace -fs 11
