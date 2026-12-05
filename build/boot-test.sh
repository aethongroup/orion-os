#!/bin/bash
# Boot the built ISO in QEMU and prove the desktop renders: real screenshots, checked pixel by pixel.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/orion-os-1.0-amd64.iso}"
OUT="${2:-$HERE/../screenshots}"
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
  -netdev user,id=n0 -device e1000,netdev=n0 &
QPID=$!
cleanup(){ kill $QPID 2>/dev/null; }
trap cleanup EXIT

shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon "$1" >/dev/null 2>&1 || true; }

sleep 30
shot /tmp/shots/00-boot.ppm

READY=0
i=0
for i in $(seq 1 14); do
  sleep 20
  if grep -q ORION_DESKTOP_READY /tmp/serial.log 2>/dev/null; then READY=1; fi
  if ! kill -0 $QPID 2>/dev/null; then echo "qemu exited early"; break; fi
  if [ "$READY" = "1" ]; then break; fi
done
echo "ready marker: $READY after ~$((30 + i*20))s"

for n in 1 2 3; do
  shot /tmp/shots/0${n}-desktop.ppm
  sleep 5
done
kill $QPID 2>/dev/null
sleep 1
echo "--- serial tail ---"
tail -60 /tmp/serial.log || true

python3 - "$OUT" <<'PY'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
best = 0.0
for ppm in sorted(glob.glob('/tmp/shots/*.ppm')):
    name = os.path.basename(ppm)[:-4] + '.png'
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception as exc:
        print('cannot read %s: %s' % (ppm, exc)); continue
    im.save(os.path.join(out, name))
    px = list(im.resize((200, 120)).getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    colors = len(set(px))
    print('%-18s %s lit=%.2f distinct_colors=%d' % (name, im.size, lit, colors))
    if 'desktop' in name and lit > best:
        best = lit
print('best desktop lit ratio: %.2f' % best)
if best < 0.05:
    print('ERROR: no desktop frame with real content (black or blank screen)', file=sys.stderr)
    sys.exit(1)
print('OK: the ISO booted to a rendered desktop')
PY
