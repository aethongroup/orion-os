#!/bin/bash
# The Files rows, measured on the live image instead of after an install.
#
# Why this exists: the install test measures these rows on the installed system, five hours into a run,
# and run 50625542953 came back with an empty token and three rows that blamed the product for it. This
# probe asks the same questions in about twenty minutes, and prints every answer as it gets it:
#
#   - is the host's minting socket there, and does the shell say it made one;
#   - can root mint a token for Files on it, and what does the host answer;
#   - does a scoped listing of the samples answer with a real directory;
#   - are the two refusals still refusals (no token, and a path outside the roots);
#   - does a .deb opened through the desktop's own launch route land in the graphical installer, and a
#     .exe in Wine.
#
# Nothing here is a pass: it prints what the machine said, and the frames the probe harness keeps are
# the evidence. Run as the orion user on the live desktop.
set -u
SOCK=/run/user/1000/orion-host.sock
SAMPLES=/usr/share/orion/samples
DEB=$SAMPLES/orion-hello.deb
EXE_SRC=/usr/lib/x86_64-linux-gnu/wine/x86_64-windows/notepad.exe
EXE=$SAMPLES/notepad.exe   # inside the roots the shell server names; /home/orion is not one of them

echo "== the minting socket"
ls -l "$SOCK" 2>&1 | head -c 200; echo
echo "SHELL_SOCKET_LINE=$(grep -o 'host-socket=[^ ]*' /var/log/orion-shell.log 2>/dev/null | tail -1)"

echo "== a token for Files, minted as root - the same path the install test takes"
ANS="$(echo orion | sudo -S python3 - "$SOCK" <<'PY' 2>/dev/null
import json, socket, sys
try:
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); c.settimeout(5); c.connect(sys.argv[1])
    c.sendall(b'{"cmd":"session","app":"files"}\n')
    raw = b""
    while b"\n" not in raw:
        chunk = c.recv(4096)
        if not chunk:
            break
        raw += chunk
    print(raw.split(b"\n", 1)[0].decode("utf-8", "replace"))
except Exception as exc:
    print(json.dumps({"ok": False, "error": "%s: %s" % (type(exc).__name__, exc)}))
PY
)"
echo "SESSION_ANSWER=$(printf '%s' "$ANS" | head -c 400)"
TOK="$(printf '%s' "$ANS" | python3 -c 'import json,sys;print(json.loads(sys.stdin.read() or "{}").get("token",""))' 2>/dev/null)"
echo "TOKEN=$([ -n "$TOK" ] && echo minted || echo none)"

echo "== the scoped listing"
echo "FS_LIST=$(curl -s --max-time 10 -H "X-Orion-Token: $TOK" "http://127.0.0.1:8770/api/fs/list?path=$SAMPLES" | head -c 400)"
curl -s -o /dev/null -w 'FS_NOTOKEN=%{http_code}\n' --max-time 10 "http://127.0.0.1:8770/api/fs/list?path=$SAMPLES"
curl -s -o /dev/null -w 'FS_OUTSIDE=%{http_code}\n' --max-time 10 -H "X-Orion-Token: $TOK" 'http://127.0.0.1:8770/api/fs/list?path=/etc'
curl -s -o /dev/null -w 'OPEN_NOTOKEN=%{http_code}\n' --max-time 10 -X POST -d "{\"path\":\"$DEB\"}" http://127.0.0.1:8770/api/open

echo "== what Files itself says about this machine"
/usr/local/bin/orion-files --check 2>&1 | head -c 800; echo
echo "APP_DIR=$(ls -l /home/orion/.cache/orion/apps/ /tmp/orion-apps/ 2>&1 | tr '\n' '|' | head -c 400)"
echo "WMCTRL_LX_BEFORE=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | tr '\n' '|' | head -c 500)"

# main's route, kept first: the .deb opened through the desktop's own launch route, before the
# person has answered anything. The same route runs again after the answer below. They are two
# states of one machine, not two versions of one row, so each carries its own keys: everything
# this side prints ends in _PRE, and the row after the answer keeps the plain names. A reader
# that takes the last reading of a key therefore gets the state a person is in after saying yes,
# and the pre-answer reading is still there under a name that says what it is.
echo "== Files opens on the .deb, through the desktop's own launch route, before the answer"
echo "DEB_PRESENT_PRE=$([ -f "$DEB" ] && echo yes || echo no)"
echo "LAUNCH_DEB_PRE=$(curl -s --max-time 15 -X POST -d "{\"cmd\":\"launch\",\"app\":\"files\",\"doc\":\"$DEB\"}" http://127.0.0.1:8770/api/apps)"
sleep 30
echo "WINDOWS_AFTER_DEB_PRE=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | tr '\n' '|' | head -c 500)"
echo "FILES_PS_PRE=$(ps -eo pid,comm,args 2>/dev/null | grep -i orion-files | grep -v grep | head -c 300)"
echo "DEB_WIN_PRE=$(DISPLAY=:0 wmctrl -l 2>/dev/null | grep -ci orion-hello || true)"
echo "GDEBI_WIN_PRE=$(DISPLAY=:0 wmctrl -l 2>/dev/null | grep -ci -e gdebi -e 'Installer' -e 'المثبت' || true)"
echo "FILES_WIN_PRE=$(DISPLAY=:0 wmctrl -l 2>/dev/null | grep -ci -e Files -e 'الملفات' || true)"
echo "APP_LOG_PRE=$(tail -c 600 /home/orion/.cache/orion/apps/files.log 2>&1 | tr '\n' '|')"

echo "== Files run straight from the console, so its own errors are on the console"
echo "FILES_DIRECT=$(DISPLAY=:0 timeout 15 /usr/local/bin/orion-files 2>&1 | head -c 600)"
sleep 3
# in the background, so the window is looked for while the program is still running
DISPLAY=:0 /usr/local/bin/orion-files >/tmp/direct-files.log 2>&1 &
sleep 6
echo "DIRECT_WIN=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | grep -c 'orion-files\.' || true)"
echo "DIRECT_LOG=$(head -c 400 /tmp/direct-files.log | tr '\n' '|')"
pkill -f "/usr/local/bin/orion-files" 2>/dev/null || true

# The person's answer comes before the .deb on purpose: every app asks for its permissions at
# first open, so this row is measured in the state a person is in after saying yes - not the
# state of a machine nobody has answered on, where the question is still up and the hand-off
# behind it has nowhere to go (run 50685177338: the question, and no installer).
echo "== the grant question, answered the way a person answers it"
echo "GRANT=$(echo orion | sudo -S python3 - "$SOCK" <<'PY3' 2>/dev/null
import json, socket, sys
try:
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); c.settimeout(5); c.connect(sys.argv[1])
    c.sendall(b'{"cmd":"grant","app":"files","answer":"yes","roots":["~","/usr/share/orion/samples","/media","/run/media"]}\n')
    raw = b""
    while b"\n" not in raw:
        chunk = c.recv(4096)
        if not chunk:
            break
        raw += chunk
    print(raw.split(b"\n", 1)[0].decode("utf-8", "replace"))
except Exception as exc:
    print(json.dumps({"ok": False, "error": "%s: %s" % (type(exc).__name__, exc)}))
PY3
)"
TOK2="$(echo orion | sudo -S python3 - "$SOCK" <<'PY2' 2>/dev/null
import json, socket, sys
try:
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); c.settimeout(5); c.connect(sys.argv[1])
    c.sendall(b'{"cmd":"session","app":"files"}\n')
    raw = b""
    while b"\n" not in raw:
        chunk = c.recv(4096)
        if not chunk:
            break
        raw += chunk
    print(json.loads(raw.split(b"\n", 1)[0].decode()).get("token", ""))
except Exception:
    print("")
PY2
)"
echo "TOKEN2=$([ -n "$TOK2" ] && echo minted || echo none)"
echo "FS_LIST_HOME=$(curl -s --max-time 10 -H "X-Orion-Token: $TOK2" 'http://127.0.0.1:8770/api/fs/list?path=/home/orion' | head -c 300)"

echo "== Files opens on the .deb, through the desktop's own launch route, after the answer"
echo "DEB_PRESENT=$([ -f "$DEB" ] && echo yes || echo no)"
echo "LAUNCH_DEB=$(curl -s --max-time 15 -X POST -d "{\"cmd\":\"launch\",\"app\":\"files\",\"doc\":\"$DEB\"}" http://127.0.0.1:8770/api/apps)"
sleep 30
echo "WINDOWS_AFTER_DEB=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | tr '\n' '|' | head -c 500)"
echo "FILES_PS=$(ps -eo pid,comm,args 2>/dev/null | grep -i orion-files | grep -v grep | head -c 300)"
echo "BUS_ADDRESS=${DBUS_SESSION_BUS_ADDRESS:-none}"
echo "DEB_WIN=$(DISPLAY=:0 wmctrl -l 2>/dev/null | grep -ci orion-hello || true)"
echo "GDEBI_WIN=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | grep -ci -e gdebi -e installer || true)"
# by class, not by title: the window a program opens carries its class even when its title is
# still empty, and counting titles is how 50668150371 reported "no window" about a window that was there
echo "FILES_WIN=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | grep -c 'orion-files\.' || true)"
echo "FILES_WINDOW=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | grep 'orion-files\.' | head -1)"
# a window with the app's class and the app's own window are not the same thing: the permission
# question is a window with this class and no title, and counting it as "Files is open" is how run
# 50685177338 read a question as a listing
echo "FILES_MAIN=$(DISPLAY=:0 wmctrl -lx 2>/dev/null | grep 'orion-files\.' | grep -c ' Files$' || true)"
echo "APP_LOG=$( { cat /home/orion/.cache/orion/apps/files.log /tmp/orion-apps/files.log; } 2>&1 | tail -c 800 | tr '\n' '|')"

echo "== and a .exe, in the person's own folder"
if [ -f "$EXE_SRC" ]; then cp -f "$EXE_SRC" "$EXE" 2>/dev/null; chmod 0644 "$EXE" 2>/dev/null; fi
echo "EXE=$([ -f "$EXE" ] && echo "$EXE" || echo none)"
echo "LAUNCH_EXE=$(curl -s --max-time 15 -X POST -d "{\"cmd\":\"launch\",\"app\":\"files\",\"doc\":\"$EXE\"}" http://127.0.0.1:8770/api/apps)"
sleep 25
echo "WINDOWS_AFTER_EXE=$(DISPLAY=:0 wmctrl -l 2>/dev/null | tr '\n' '|' | head -c 400)"
echo "EXE_WIN=$(DISPLAY=:0 wmctrl -l 2>/dev/null | grep -ci notepad || true)"
echo PROBE_DONE
