#!/bin/bash
# Press the desktop's "Install ORBIT" button and photograph what it puts on the screen.
#
# The boot menu's install entries were photographed (boot-entry-frame.sh) and the guided one
# draws. The desktop button is a different path to the same installer: a person in the live
# session presses it, orion-welcome execs install-orion, and install-orion kexecs the question
# entry. Every step of that could fail on its own - the button runs as the orion user and kexec
# needs root, the payload has to be on the medium, and the kexec'd kernel has to draw on tty0 -
# and none of it was ever pressed. So this boots the live session, types the same command the
# button types, into the guest's own console, and keeps frames and the console's words.
#
# What it can honestly claim: whether the session's own output said the handover started, and
# whether the screen changed from the desktop to something else. It cannot name the dialog that
# arrives; the frames are the record a person reads.
#
# usage: desktop-install-frame.sh [seconds]        ORION_ISO=... ORION_SHOTS=...
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${ORION_ISO:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${ORION_SHOTS:-$HERE/../screenshots}"
SECS="${1:-240}"
NAME=desktop-install
D=/tmp/frames-$NAME
mkdir -p "$OUT" "$D"; rm -f /tmp/qmon-$NAME /tmp/ser-$NAME.sock /tmp/serial-$NAME.log
: > /tmp/serial-$NAME.log

# The accelerator, named. A runner with no writable /dev/kvm boots under TCG, ten to thirty
# times slower, and a window sized for KVM would photograph a machine that had not got there.
ACCEL="tcg"; CPU="max"
if python3 "$HERE/kvm-ready.py"; then ACCEL="kvm"; CPU="host"; fi
SECS_KVM="$SECS"
[ "$ACCEL" = tcg ] && SECS=$((SECS * 3))
echo "desktop-install: accel $ACCEL, window ${SECS}s (${SECS_KVM}s would be the KVM window)"
echo "desktop-install: iso $(basename "$ISO") $(stat -c%s "$ISO") bytes"

qemu-system-x86_64 -accel "$ACCEL" -cpu "$CPU" -m 2048 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon-$NAME,server,nowait \
  -chardev "socket,id=ser0,path=/tmp/ser-$NAME.sock,server=on,wait=off,logfile=/tmp/serial-$NAME.log" \
  -serial chardev:ser0 -no-reboot \
  -nic none &
QPID=$!

WORDS=""; CHANGED=""; FRAMES=0
finish(){
  local status=$? result=unmeasured
  if [ -n "$WORDS" ] && printf '%s' "$WORDS" | grep -q "Starting the installer" \
     && [ -n "$CHANGED" ] && awk -v c="$CHANGED" 'BEGIN{exit !(c+0 >= 0.30)}'; then
    result=pass
  elif printf '%s' "$WORDS" | grep -q "would not load"; then
    result=fail
  fi
  local summary="ORION_DESKTOP_INSTALL result=$result exit=$status frames=$FRAMES changed=${CHANGED:-none} words=\"$WORDS\""
  printf '%s\n' "$summary" > "$OUT/desktop-install-verdict.log"
  kill "$QPID" 2>/dev/null || true
  cp -f /tmp/serial-$NAME.log "$OUT/serial-$NAME.log" 2>/dev/null || true
  printf '%s\n' "$summary"
  [ "$result" = pass ] || status=3
  exit "$status"
}
trap finish EXIT

shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$1" >/dev/null 2>&1 || true; }

# The live session's console logs in on its own ("orion login: orion (automatic login)"), so a
# prompt appearing is the machine saying the session is up. Everything is typed after it, which
# is the same place a person's terminal would be.
echo "desktop-install: waiting for the live session's console"
UP=0
for i in $(seq 1 3600); do
  if grep -aq "orion@orion" /tmp/serial-$NAME.log 2>/dev/null; then UP=1; break; fi
  kill -0 $QPID 2>/dev/null || break
  sleep 0.25
done
if [ "$UP" != 1 ]; then
  echo "ERROR: the live session never put a shell on its console; nothing could be typed." >&2
  WORDS="no console"
  exit 3
fi
sleep 3
shot "$D/before.ppm"

# The command is the button's: the same binary, run as the same user, with the session's display.
# Typed, not simulated by calling the script directly as root - a probe that runs it as root
# would prove a path nobody takes.
echo "desktop-install: typing the button's command"
( python3 "$HERE/serial-run.py" /tmp/ser-$NAME.sock /tmp/serial-$NAME.log \
    --send "DISPLAY=:0 XAUTHORITY=/home/orion/.Xauthority /usr/local/bin/install-orion" \
    --wait "Starting the installer" --timeout 45 >/dev/null 2>&1 || true ) &
SER=$!

for t in $(seq 1 "$SECS"); do
  sleep 1
  if [ $((t % 5)) -eq 0 ]; then shot "$D/t$(printf '%03d' "$t").ppm"; fi
  if [ $((t % 30)) -eq 0 ]; then
    echo "desktop-install: ${t}s of ${SECS}s; console tail: $(tail -2 /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | cut -c1-120 | tr '\n' '|')"
  fi
  kill -0 $QPID 2>/dev/null || break
done
kill "$SER" 2>/dev/null || true

# The session's own words about the handover, from its console.
WORDS="$(tr -d '\r' < /tmp/serial-$NAME.log 2>/dev/null | grep -a -m3 -E "Starting the installer|would not load|kexec is not available|did not start from" | tr '\n' ';' | cut -c1-300)"

# Did the screen become something other than the desktop? Compared against the frame taken before
# the command, so a session that stays on its desktop reads as no change however bright it is.
CHANGED="$(python3 - "$D/before.ppm" "$D" <<'PY'
import glob, os, sys
from PIL import Image
before, d = sys.argv[1], sys.argv[2]
frames = sorted(glob.glob(os.path.join(d, 't*.ppm')))
if not frames or not os.path.exists(before):
    print(''); raise SystemExit
a = Image.open(before).convert('RGB')
b = Image.open(frames[-1]).convert('RGB')
if a.size != b.size:
    print('1.00'); raise SystemExit
pa, pb = a.load(), b.load()
w, h = a.size
step = max(1, int((w * h / 20000) ** 0.5))
diff = tot = 0
for y in range(0, h, step):
    for x in range(0, w, step):
        tot += 1
        ca, cb = pa[x, y], pb[x, y]
        if abs(ca[0]-cb[0]) + abs(ca[1]-cb[1]) + abs(ca[2]-cb[2]) > 60:
            diff += 1
print('%.2f' % (diff / tot if tot else 0))
PY
)"
FRAMES="$(ls "$D"/t*.ppm 2>/dev/null | wc -l)"
python3 - "$D" "$OUT" "$NAME" <<'PY'
import glob, os, sys
from PIL import Image
d, out, name = sys.argv[1], sys.argv[2], sys.argv[3]
for f in sorted(glob.glob(os.path.join(d, '*.ppm'))):
    Image.open(f).convert('RGB').save(os.path.join(out, '%s-%s.png' % (name, os.path.basename(f)[:-4])))
PY
echo "desktop-install: words=\"$WORDS\" screen_changed=$CHANGED frames=$FRAMES"
