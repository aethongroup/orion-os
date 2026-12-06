#!/bin/bash
# Boot the ISO, pick one boot-menu entry with the keyboard, and prove it started. Network off.
# usage: boot-entry-test.sh <serial-marker> <name> <menu-label-substring> [downs]
# The menu order is decided at build time (try, install, install, safe, recovery),
# so the number of Down presses is looked up in the menu index the build wrote
# instead of being hardcoded here and going stale the next time the order changes.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="$HERE/../output/orion-os-0.9-amd64.iso"; OUT="$HERE/../screenshots"
MARK="$1"; NAME="$2"; MATCH="${3:-}"; DOWNS="${4:-}"
if [ -z "$DOWNS" ] && [ -n "$MATCH" ] && [ -f /tmp/orion-bootentries.log ]; then
  DOWNS="$(awk -v m="$MATCH" 'tolower($0) ~ /^MENUINDEX / {i=$2; $1=""; $2=""; sub(/^  /,""); if (tolower($0) ~ tolower(m)) {print i; exit}}' /tmp/orion-bootentries.log)"
fi
DOWNS="${DOWNS:-1}"
echo "entry $NAME: menu index $DOWNS"
D=/tmp/shots-$NAME
mkdir -p "$OUT" $D; rm -f /tmp/qmon-$NAME /tmp/serial-$NAME.log; : > /tmp/serial-$NAME.log
KVM=""; if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then KVM="-enable-kvm -cpu host"; fi
qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon-$NAME,server,nowait -serial file:/tmp/serial-$NAME.log -no-reboot -nic none &
QPID=$!; trap 'kill $QPID 2>/dev/null' EXIT
shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$1" >/dev/null 2>&1 || true; }
# the menu auto-boots after 3s: catch it the moment it is drawn; any key stops the countdown
for i in $(seq 1 400); do
  shot $D/probe.ppm
  if python3 "$HERE/menu-drawn.py" $D/probe.ppm; then break; fi
  sleep 0.25
done
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME down 1 >/dev/null 2>&1
sleep 1
shot $D/1-menu.ppm
REST=$((DOWNS-1))
if [ "$REST" -gt 0 ]; then python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME down "$REST" >/dev/null 2>&1; fi
sleep 1
shot $D/2-selected.ppm
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
w=0; while [ $w -lt 600 ] && ! grep -q "$MARK" /tmp/serial-$NAME.log; do sleep 5; w=$((w+5)); done
sleep 6; shot $D/3-running.ppm
rm -f $D/probe.ppm
python3 - "$NAME" "$OUT" <<'PY'
import sys, glob, os
from PIL import Image
name, out = sys.argv[1:3]
for f in sorted(glob.glob('/tmp/shots-%s/*.ppm' % name)):
    Image.open(f).convert('RGB').save(os.path.join(out, 'entry-%s-%s.png' % (name, os.path.basename(f)[:-4])))
PY
grep -E "ORION_(SAFEMODE|RECOVERY)" /tmp/serial-$NAME.log || true
if grep -q "$MARK" /tmp/serial-$NAME.log; then echo "OK: entry $NAME started"; else echo "ERROR: entry $NAME never reported" >&2; exit 1; fi
