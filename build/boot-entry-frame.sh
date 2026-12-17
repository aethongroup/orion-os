#!/bin/bash
# Boot the ISO, pick one boot-menu entry, and photograph what it does.
#
# boot-entry-test.sh proves an entry by waiting for a word in the serial log. That works for the
# entries that print one (safe mode, recovery) and not for the three a person meets first: the
# asking installer draws a text UI, the fail-safe graphics entry is defined by what it draws, and
# Utilities is a menu of tools. A marker that does not exist cannot be waited for, and inventing one
# would be a claim about the image made by the harness. So this variant takes frames instead: it
# selects the entry, photographs the screen every few seconds for a bounded time, and leaves the
# pictures and the serial log behind for a person to read.
#
# usage: boot-entry-frame.sh <name> <menu-label-substring> [seconds] [downs]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${ORION_ISO:-$HERE/../output/orion-os-0.9-amd64.iso}"
OUT="${ORION_SHOTS:-$HERE/../screenshots}"
NAME="${1:?name}"; MATCH="${2:?menu label substring}"; SECS="${3:-90}"; DOWNS="${4:-}"
# The guest marker and the driver verdict are different records. Keep the
# driver's verdict and serial even when selection or capture exits early.
. "$HERE/../tools/ci/phase.sh"
entry_cleanup(){
  local status=$? result=unmeasured summary
  if [ "$status" -eq 0 ] && [ "${ENTRY_MARKER_SEEN:-}" = yes ]; then result=pass; fi
  summary="ORION_BOOT_ENTRY entry=$NAME result=$result exit=$status"
  mkdir -p "$OUT"
  printf '%s\n' "$summary" > "$OUT/entry-$NAME-verdict.log"
  if [ -n "${QPID:-}" ]; then
    kill "$QPID" 2>/dev/null || true
    cp -f "/tmp/serial-$NAME.log" "$OUT/serial-$NAME.log" 2>/dev/null || true
  fi
  orion_phase "$summary"
}
trap entry_cleanup EXIT
if [ -z "$DOWNS" ] && [ -f /tmp/orion-bootentries.log ]; then
  DOWNS="$(awk -v m="$MATCH" '$1 == "MENUINDEX" {i=$2; $1=""; $2=""; sub(/^  /,""); if (tolower($0) ~ tolower(m)) {print i; exit}}' /tmp/orion-bootentries.log)"
fi
if [ -z "$DOWNS" ]; then
  echo "ERROR: no boot-menu entry matches \"$MATCH\"; the menu the build wrote is:" >&2
  grep -a "^MENUINDEX" /tmp/orion-bootentries.log 2>/dev/null >&2 || echo "(no menu index at /tmp/orion-bootentries.log)" >&2
  exit 3
fi
echo "entry $NAME: menu index $DOWNS, photographing for ${SECS}s"
D=/tmp/frames-$NAME; mkdir -p "$OUT" "$D"; rm -f /tmp/qmon-$NAME /tmp/serial-$NAME.log; : > /tmp/serial-$NAME.log
# The accelerator, named: a runner with no writable /dev/kvm boots under TCG, which is 10 to 30
# times slower, and a log that says only "kvm: no" cannot tell a slow boot from a hung one.
ACCEL="tcg"; CPU="max"; KVM=""
if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then ACCEL="kvm"; CPU="host"; KVM="-enable-kvm"; fi
echo "entry $NAME: accel $ACCEL, cpu $CPU, iso $(basename "$ISO") $(stat -c%s "$ISO") bytes"
qemu-system-x86_64 $KVM -accel "$ACCEL" -cpu "$CPU" -m 2048 -smp 2 -machine q35 -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon-$NAME,server,nowait -serial file:/tmp/serial-$NAME.log -no-reboot -nic none &
QPID=$!
shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$1" >/dev/null 2>&1 || true; }

# Wait for the selection bar, then stop the countdown with an arrow so the menu stays put.
BAR=-1
for i in $(seq 1 1800); do
  shot "$D/probe.ppm"
  BAR="$(python3 "$HERE/menu-bar.py" "$D/probe.ppm" 2>/dev/null || echo -1)"
  [ "$BAR" -ge 0 ] && break
  kill -0 $QPID 2>/dev/null || break
  sleep 0.15
done
if [ "$BAR" -lt 0 ]; then echo "ERROR: the boot menu never appeared on screen" >&2; exit 3; fi
python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$D/menu.ppm" >/dev/null 2>&1 || true
# The same key sequence boot-entry-test.sh uses: one Up to stop the countdown, then the arrows the
# menu index asks for, then Return. Reused rather than re-invented, because that sequence is the part
# that has already been proved to land on the intended entry.
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME up >/dev/null 2>&1
echo "menu shown at bar $BAR, pressing Down $DOWNS time(s)"
if [ "$DOWNS" -gt 0 ]; then python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME burst down "$DOWNS" >/dev/null 2>&1; fi
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
# Frames across the whole window, so what the entry does is visible even if it never settles.
for t in $(seq 1 "$SECS"); do
  sleep 1
  if [ $((t % 5)) -eq 0 ]; then
    shot "$D/t$(printf '%03d' "$t").ppm"
  fi
  kill -0 $QPID 2>/dev/null || break
done
python3 - "$D" "$OUT" "$NAME" <<'PY'
import glob, os, sys
from PIL import Image
d, out, name = sys.argv[1], sys.argv[2], sys.argv[3]
files = sorted(glob.glob(os.path.join(d, 't*.ppm')))
for f in files:
    Image.open(f).convert('RGB').save(os.path.join(out, 'entry-%s-%s.png' % (name, os.path.basename(f)[:-4])))
print("entry %s: %d frame(s) written to %s" % (name, len(files), out))
PY
cp /tmp/serial-$NAME.log "$OUT/serial-$NAME.log" 2>/dev/null || true
echo "entry $NAME: serial tail:"
tail -5 /tmp/serial-$NAME.log 2>/dev/null | cut -c1-160

# This test had no verdict at all: it photographed the entry and printed "OK" whatever the
# frames showed. On 2026-12-17 the "install, the one that asks" step went green with all
# 24 of its frames black - a person choosing that entry sees a black screen for two
# minutes, and the run said the entry was fine. A frame test that cannot fail is the same
# defect as a rule that cannot trip, so it now says what it measured: the first frame with
# anything drawn on it, and how much the fullest frame carried. A screen with one colour is
# a screen with nothing on it.
python3 - "$D" "$NAME" <<'PY' > /tmp/frame-verdict-$NAME.txt
import glob, os, sys
from PIL import Image
d, name = sys.argv[1], sys.argv[2]
files = sorted(glob.glob(os.path.join(d, 't*.ppm')))
# Lit, not colourful. A text screen is black with white and green on it - six colours and a
# third of the screen - and a colour count would call that blank while a white splash with
# nothing on it passes. What a person sees is whether anything is lit at all.
first, best = None, 0.0
for f in files:
    im = Image.open(f).convert('RGB')
    small = im.resize((160, 100))
    px = list(small.getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    if lit >= 0.02 and first is None:
        first = os.path.basename(f)[:-4]
    best = max(best, lit)
print("frames=%d first_drawn=%s peak_lit=%.2f" % (len(files), first or "none", best))
PY
VERDICT="$(cat /tmp/frame-verdict-$NAME.txt 2>/dev/null)"
echo "entry $NAME: ${VERDICT:-no verdict}"
# Pixels prove that the capture is lit, not that the intended dialog, notice,
# or menu rendered. Leave a result for a reader without treating capture as a pass.
if [[ "${VERDICT:-}" == *first_drawn=none* ]]; then
  echo "Capture: no frame met the lit-pixel floor in ${SECS}s."
fi
echo "NOT MEASURED: $NAME is a frame-only capture; no semantic result marker was checked."
exit 3
