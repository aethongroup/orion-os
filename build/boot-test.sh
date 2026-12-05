#!/bin/bash
# Boot the built ISO in QEMU and capture real screenshots of the desktop.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/orion-os-1.0-amd64.iso}"
OUT="${2:-$HERE/../screenshots}"
mkdir -p "$OUT"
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
trap 'kill $QPID 2>/dev/null' EXIT

READY=0
for i in $(seq 1 100); do
  sleep 5
  if [ $i -eq 6 ]; then
    python3 "$HERE/qmon-shot.py" /tmp/qmon "$OUT/00-boot.ppm" || true
  fi
  if grep -q ORION_DESKTOP_READY /tmp/serial.log 2>/dev/null; then
    READY=1; echo "desktop reported ready after $((i*5))s"; break
  fi
  if ! kill -0 $QPID 2>/dev/null; then echo "qemu exited early"; break; fi
done

sleep 6
python3 "$HERE/qmon-shot.py" /tmp/qmon "$OUT/01-desktop.ppm" || true
sleep 4
python3 "$HERE/qmon-shot.py" /tmp/qmon "$OUT/02-desktop.ppm" || true

kill $QPID 2>/dev/null
sleep 1

echo "--- serial tail ---"
tail -40 /tmp/serial.log || true

if [ "$READY" != "1" ]; then
  echo "ERROR: the desktop never reported ready" >&2
  exit 1
fi

python3 - "$OUT" <<'PY'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
ok = False
for ppm in sorted(glob.glob(os.path.join(out, "*.ppm"))):
    png = ppm[:-4] + ".png"
    try:
        im = Image.open(ppm).convert("RGB")
        im.save(png)
        os.remove(ppm)
        px = list(im.resize((160, 90)).getdata())
        lit = sum(1 for r, g, b in px if r + g + b > 40) / float(len(px))
        print("%s %s lit=%.2f" % (os.path.basename(png), im.size, lit))
        if "desktop" in png and lit > 0.05:
            ok = True
    except Exception as exc:
        print("could not convert %s: %s" % (ppm, exc))
if not ok:
    print("ERROR: no desktop screenshot with visible content", file=sys.stderr)
    sys.exit(1)
PY
