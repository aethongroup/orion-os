#!/bin/bash
# Boot the ISO, pick one boot-menu entry with the keyboard, and prove it started. Network off.
# usage: boot-entry-test.sh <downs> <serial-marker> <name>
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="$HERE/../output/orion-os-1.0-amd64.iso"; OUT="$HERE/../screenshots"
DOWNS="$1"; MARK="$2"; NAME="$3"
mkdir -p "$OUT" /tmp/shots-$NAME; rm -f /tmp/qmon-$NAME /tmp/serial-$NAME.log; : > /tmp/serial-$NAME.log
KVM=""; if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then KVM="-enable-kvm -cpu host"; fi
qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon-$NAME,server,nowait -serial file:/tmp/serial-$NAME.log -no-reboot -nic none &
QPID=$!; trap 'kill $QPID 2>/dev/null' EXIT
shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$1" >/dev/null 2>&1 || true; }
sleep 12
shot /tmp/shots-$NAME/1-menu.ppm
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME down "$DOWNS" >/dev/null 2>&1
sleep 2
shot /tmp/shots-$NAME/2-selected.ppm
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
w=0; while [ $w -lt 600 ] && ! grep -q "$MARK" /tmp/serial-$NAME.log; do sleep 5; w=$((w+5)); done
sleep 6; shot /tmp/shots-$NAME/3-running.ppm
python3 - "$NAME" "$OUT" <<'PY'
import sys, glob, os
from PIL import Image
name, out = sys.argv[1:3]
for f in sorted(glob.glob('/tmp/shots-%s/*.ppm' % name)):
    Image.open(f).convert('RGB').save(os.path.join(out, 'entry-%s-%s.png' % (name, os.path.basename(f)[:-4])))
PY
grep -E "ORION_(SAFEMODE|RECOVERY)" /tmp/serial-$NAME.log || true
if grep -q "$MARK" /tmp/serial-$NAME.log; then echo "OK: entry $NAME started"; else echo "ERROR: entry $NAME never reported" >&2; exit 1; fi
