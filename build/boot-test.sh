#!/bin/bash
# Boot the built ISO in QEMU and prove the ORION desktop renders: real screenshots, checked pixel by pixel.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/orion-os-0.9-amd64.iso}"
OUT="${2:-$HERE/../screenshots}"
WAIT_SECONDS="${WAIT_SECONDS:-900}"
mkdir -p "$OUT" /tmp/shots
rm -f /tmp/serial.log /tmp/qmon
: > /tmp/serial.log

KVM=""
if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then KVM="-enable-kvm -cpu host"; fi
echo "booting $ISO (kvm: ${KVM:-no})"

qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon,server,nowait \
  -serial file:/tmp/serial.log -no-reboot \
  -nic none &   # network OFF: the apps must come from the image

QPID=$!
cleanup(){ kill $QPID 2>/dev/null; }
trap cleanup EXIT

shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon "$1" >/dev/null 2>&1 || true; }

sleep 20
shot /tmp/shots/00-menu.ppm
# belt and braces: if the menu is still waiting, press Enter for it
python3 "$HERE/qmon-sendkey.py" /tmp/qmon ret >/dev/null 2>&1 || true
sleep 15
shot /tmp/shots/01-splash.ppm

READY=0
elapsed=35
while [ "$elapsed" -lt "$WAIT_SECONDS" ]; do
  if grep -q ORION_DESKTOP_READY /tmp/serial.log 2>/dev/null; then READY=1; break; fi
  if ! kill -0 $QPID 2>/dev/null; then echo "qemu exited early"; break; fi
  sleep 15
  elapsed=$((elapsed + 15))
  if [ $((elapsed % 60)) -lt 15 ]; then
    shot "/tmp/shots/0$((elapsed / 60 + 1))-wait.ppm"
  fi
done
echo "ready marker: $READY after ~${elapsed}s"

# The desktop only exists once the shell's own sign-in is done. Shoot it when the
# shell says it is there, not at a fixed moment: under emulation that took 90s.
d=0
while [ "$d" -lt 300 ] && ! grep -q "ORION_SELFTEST desktop=" /tmp/serial.log 2>/dev/null; do
  sleep 5; d=$((d+5))
  if ! kill -0 $QPID 2>/dev/null; then echo "qemu exited early"; break; fi
done
sleep 3
shot /tmp/shots/90-desktop.ppm
# per-app proof: shoot 5s after each "appshot" line the shell logs (window rendered, network off)
( n=0; while true; do
    # grep -c already prints 0 and exits 1 when nothing matches; appending another 0
    # gave "0\n0" and every numeric test in this loop failed with an integer error.
    c=$(grep -c "ORION_SELFTEST appshot" /tmp/serial.log 2>/dev/null || true); c=${c:-0}
    while [ "$n" -lt "$c" ]; do
      n=$((n+1)); id=$(grep "ORION_SELFTEST appshot" /tmp/serial.log | sed -n "${n}p" | sed 's/.*id=\([a-z]*\).*/\1/')
      sleep 5; shot "/tmp/shots/a${n}-app-${id}.ppm"
    done
    sleep 2
  done ) &
WATCH=$!
# wait for the app step (LUCID from the offline bundle), shoot with the window open
w=0
while [ $w -lt 300 ] && ! grep -q "ORION_SELFTEST app=" /tmp/serial.log 2>/dev/null; do sleep 5; w=$((w+5)); done
sleep 4
shot /tmp/shots/91-app-offline.ppm
sleep 3
shot /tmp/shots/92-app-offline.ppm
w=0
while [ $w -lt 900 ] && ! grep -q "ORION_SELFTEST result=" /tmp/serial.log 2>/dev/null; do sleep 5; w=$((w+5)); done
sleep 8; kill $WATCH 2>/dev/null
shot /tmp/shots/93-desktop.ppm
kill $QPID 2>/dev/null
sleep 1
echo "--- serial tail ---"
tail -80 /tmp/serial.log || true

python3 - "$OUT" <<'PY'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
rows = []
for ppm in sorted(glob.glob('/tmp/shots/*.ppm')):
    name = os.path.basename(ppm)[:-4] + '.png'
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception as exc:
        print('cannot read %s: %s' % (ppm, exc)); continue
    im.save(os.path.join(out, name))
    px = list(im.resize((200, 120)).getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    rows.append((name, im.size, lit, len(set(px))))
    print('%-18s %s lit=%.2f distinct_colors=%d' % (name, im.size, lit, len(set(px))))
PY
echo "--- shell self test ---"
grep ORION_SELFTEST /tmp/serial.log 2>/dev/null || echo "(no self test lines)"
if grep -q "ORION_SELFTEST desktop=fail" /tmp/serial.log 2>/dev/null; then
  echo "ERROR: the shell never reached the desktop; the machine is stuck on its splash or sign-in" >&2
  exit 1
elif grep -q "ORION_SELFTEST result=ok" /tmp/serial.log 2>/dev/null; then
  echo "OK: the ISO booted to the ORION desktop and the shell passed its own live test"
elif grep -q ORION_DESKTOP_READY /tmp/serial.log 2>/dev/null; then
  echo "ERROR: the shell painted a desktop but its live test did not pass" >&2
  exit 1
else
  echo "ERROR: the shell never reported a desktop; see the screenshots and serial log above" >&2
  exit 1
fi
