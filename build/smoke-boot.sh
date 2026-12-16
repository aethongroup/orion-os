#!/bin/bash
# Boot the built ISO for a fixed wall and photograph the desktop. No shell, no claims.
#
# Why this exists: the full boot test takes 62 minutes and most of it types questions into a
# serial console. On 2026-12-12 that console had no getty for four runs in a row, so the step
# spent 57 minutes after its last useful reading writing 'unread' into rows that could not have
# said anything else, and the install test waited behind it. The question a person actually asks
# - does this image reach a desktop - is answered by a frame, and the frame arrives in under
# four minutes (run 48904997804: qemu started 02:00:45, ORION_DESKTOP_READY at 02:04:34).
#
# Usage: smoke-boot.sh <iso> [outdir]
# Exit 0: a desktop was reached and the frame carries content.
# Exit 1: measured, and it did not - no desktop inside the wall, or a frame with nothing drawn.
# Exit 3: could not measure - no ISO, no qemu, or the machine never started.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-}"
OUT="${2:-/tmp/smoke}"
WALL="${SMOKE_WALL:-600}"
FLOOR="${SMOKE_COLOUR_FLOOR:-500}"

test -n "$ISO" || { echo "COULD-NOT-MEASURE: no ISO given"; exit 3; }
test -f "$ISO" || { echo "COULD-NOT-MEASURE: $ISO is not a file"; exit 3; }
command -v qemu-system-x86_64 >/dev/null 2>&1 || { echo "COULD-NOT-MEASURE: qemu-system-x86_64 is not installed"; exit 3; }
mkdir -p "$OUT" /tmp/shots
rm -f /tmp/serial-smoke.log /tmp/qmon-smoke /tmp/ser-smoke.sock
: > /tmp/serial-smoke.log

# Named, not left to qemu's default: a runner with no writable /dev/kvm boots under TCG, 10 to 30
# times slower, and a line that says only "kvm: no" cannot tell a slow boot from a hung one.
ACCEL="tcg"; CPU="max"; KVM=""
if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then ACCEL="kvm"; CPU="host"; KVM="-enable-kvm"; fi
KVM="$KVM -accel $ACCEL -cpu $CPU"
echo "smoke: booting $(basename "$ISO") ($(stat -c%s "$ISO") bytes, accel: $ACCEL, cpu: $CPU, wall ${WALL}s, started $(date -u +%H:%M:%SZ))"
START=$(date +%s)
qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon-smoke,server,nowait \
  -chardev "socket,id=ser0,path=/tmp/ser-smoke.sock,server=on,wait=off,logfile=/tmp/serial-smoke.log" \
  -serial chardev:ser0 -no-reboot \
  -nic none &
QPID=$!
cleanup(){
  kill $QPID 2>/dev/null
  echo "--- serial tail ---"
  tail -20 /tmp/serial-smoke.log 2>/dev/null || true
}
trap cleanup EXIT

# The boot menu counts down; return picks the preselected entry, the same key the full test sends.
sleep 15
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-smoke ret >/dev/null 2>&1 || true

READY=0
while [ $(( $(date +%s) - START )) -lt "$WALL" ]; do
  if grep -qa ORION_DESKTOP_READY /tmp/serial-smoke.log 2>/dev/null; then READY=1; break; fi
  if ! kill -0 $QPID 2>/dev/null; then
    echo "smoke: qemu exited at $(( $(date +%s) - START ))s, before the desktop"
    break
  fi
  sleep 5
done
TOOK=$(( $(date +%s) - START ))
if [ "$READY" = "1" ]; then
  echo "smoke: ORION_DESKTOP_READY seen after ${TOOK}s"
else
  echo "smoke: ORION_DESKTOP_READY not seen within ${WALL}s"
  echo "FAIL: the image did not reach a desktop in ${WALL}s"
  exit 1
fi

# The desktop is drawn a moment before it is finished being painted; the full test waits 3s.
sleep 5
python3 "$HERE/qmon-shot.py" /tmp/qmon-smoke /tmp/shots/smoke-desktop.ppm >/dev/null 2>&1 || true
COLOURS=$(python3 - /tmp/shots/smoke-desktop.ppm "$OUT/desktop.png" <<'PY'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
try:
    im = Image.open(src).convert("RGB")
except Exception:
    print(0)
    raise SystemExit
im.save(dst)
print(len(im.getcolors(maxcolors=1 << 24) or []))
PY
)
echo "smoke: frame ${OUT}/desktop.png ${COLOURS:-0} distinct colours (floor ${FLOOR})"
if [ "${COLOURS:-0}" -le "$FLOOR" ]; then
  echo "FAIL: the frame has ${COLOURS:-0} colours, so nothing was drawn on it"
  exit 1
fi
echo "OK: the image reached a desktop in ${TOOK}s and the frame carries ${COLOURS} colours"
