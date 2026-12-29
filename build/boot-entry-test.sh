#!/bin/bash
# Boot the ISO, pick one boot-menu entry with the keyboard, and prove it started. Network off.
# usage: boot-entry-test.sh <serial-marker> <name> <menu-label-substring> [downs]
# The menu order is decided at build time (try, install, install, safe, recovery),
# so the number of Down presses is looked up in the menu index the build wrote
# instead of being hardcoded here and going stale the next time the order changes.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${ORION_ISO:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"; OUT="${ORION_SHOTS:-$HERE/../screenshots}"
MARK="$1"; NAME="$2"; MATCH="${3:-}"; DOWNS="${4:-}"
# The guest marker and the driver verdict are different records. Keep the
# driver's verdict and serial even when selection or capture exits early.
. "$HERE/../tools/ci/phase.sh"
# A refusal is not a finding, and the API gives both the same word. Exit 3 and exit 4 call orion_refuse,
# which files the sentence against the step name the workflow gave this script.
. "$HERE/../tools/ci/refuse.sh"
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
# A run that fetches an ISO instead of building it never runs the build hook, so
# /tmp/orion-bootentries.log is not there and every entry answered "no menu index" - run
# 51675402619 reported exit 3 on all six entries against a disc that boots perfectly well. The
# menu is inside the ISO, and menu-index.py reads it out of there with the hook's own parser, so
# a stage run has the same index the build would have written, from the same rule.
if [ -z "$DOWNS" ] && [ -n "$MATCH" ] && [ ! -f /tmp/orion-bootentries.log ] && [ -f "$ISO" ]; then
  echo "no /tmp/orion-bootentries.log: reading the menu out of $ISO with menu-index.py"
  python3 "$HERE/menu-index.py" "$ISO" > /tmp/orion-bootentries.log 2>/dev/null || rm -f /tmp/orion-bootentries.log
fi
if [ -z "$DOWNS" ] && [ -n "$MATCH" ] && [ -f /tmp/orion-bootentries.log ]; then
  # $1 is the word MENUINDEX. The old test lowercased the line and then matched
  # an uppercase pattern, so it never matched anything and every run silently
  # pressed one arrow and booted the wrong entry.
  DOWNS="$(awk -v m="$MATCH" '$1 == "MENUINDEX" {i=$2; $1=""; $2=""; sub(/^  /,""); if (tolower($0) ~ tolower(m)) {print i; exit}}' /tmp/orion-bootentries.log)"
fi
if [ -z "$DOWNS" ]; then
  echo "ERROR: no boot-menu entry matches \"$MATCH\"; the menu is:" >&2
  grep -a "^MENUINDEX" /tmp/orion-bootentries.log 2>/dev/null >&2 || echo "(no menu index)" >&2
  orion_refuse "NOT MEASURED: no boot-menu entry matches \"$MATCH\", so nothing was selected and nothing about $NAME was exercised" 3
fi
echo "entry $NAME: menu index $DOWNS"
D=/tmp/shots-$NAME
mkdir -p "$OUT" $D; rm -f /tmp/qmon-$NAME /tmp/serial-$NAME.log; : > /tmp/serial-$NAME.log
KVM="-accel tcg"; if python3 "$HERE/kvm-ready.py"; then KVM="-accel kvm -cpu host"; fi
qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon-$NAME,server,nowait -serial file:/tmp/serial-$NAME.log -no-reboot -nic none &
QPID=$!
shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$1" >/dev/null 2>&1 || true; }
# The window a marker gets is the window the entry needs on the machine it is running on. A flat
# 600 s is a KVM-sized window: on run 50933423318 the fail-safe entry reached graphical.target at
# 540 s under TCG, and the shell that writes its marker starts after that, so the row expired
# while the boot it was watching was still going. The frame harness has scaled its window by
# three under TCG since it was written; this one now does the same and says which it is using.
WAIT="${ORION_WAIT:-600}"
[ "$KVM" = "-accel tcg" ] && WAIT=$((WAIT * 3))
echo "entry $NAME: waiting up to ${WAIT}s for $MARK (600s would be the KVM window)"
# Wait for the selection bar (not just "something lit"), then stop the countdown
# with an arrow key so the menu stays put while the arrows are counted.
BAR=-1
for i in $(seq 1 900); do
  shot $D/probe.ppm
  BAR="$(python3 "$HERE/menu-bar.py" $D/probe.ppm 2>/dev/null || echo -1)"
  [ "$BAR" -ge 0 ] && break
  kill -0 $QPID 2>/dev/null || break
  sleep 0.15
done
if [ "$BAR" -lt 0 ]; then echo "ERROR: the boot menu never appeared on screen" >&2; orion_refuse "NOT MEASURED: the boot menu never appeared on screen in 900 frames, so no entry was selected and nothing about $NAME was exercised" 3; fi
echo "menu drawn, selection bar at y=$BAR"
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME up >/dev/null 2>&1
sleep 1
shot $D/1-menu.ppm
if [ "$DOWNS" -gt 0 ]; then python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME burst down "$DOWNS" >/dev/null 2>&1; fi
sleep 1
shot $D/2-selected.ppm
NEWBAR="$(python3 "$HERE/menu-bar.py" $D/2-selected.ppm 2>/dev/null || echo -1)"
if [ "$NEWBAR" -lt 0 ] || { [ "$DOWNS" -gt 0 ] && [ "$NEWBAR" -le "$BAR" ]; }; then
  echo "ERROR: the selection did not move to entry $DOWNS (bar $BAR -> $NEWBAR)" >&2
  orion_refuse "NOT MEASURED: the selection did not move to entry $DOWNS (bar $BAR -> $NEWBAR), so the entry that booted is not $NAME" 3
fi
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
# The wait says what it is waiting for while it waits, and the failure says what it saw
# instead. A probe that burns its whole budget and then prints only "never reported" costs
# a person the log: run 48417774327's safe-mode and recovery entries each spent exactly ten
# minutes here, and the previous run spent exactly ten minutes on each of them too. An exact
# duration twice over is a fixed wait expiring, and the row said nothing about why.
w=0; while [ $w -lt "$WAIT" ] && ! grep -Fqa -- "$MARK" /tmp/serial-$NAME.log; do
  sleep 5; w=$((w+5))
  if [ $((w % 60)) -eq 0 ]; then
    echo "waiting for $MARK in the serial log: ${w}s so far, last line: $(tail -c 300 /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | tail -1)"
  fi
done
# The fail-safe entry announces its mode from boot, and the report that says what systemd did
# about the session runs only after graphical.target - which is minutes later, not seconds. The
# marker used to be the end of the test, so the machine was torn down before the report could
# run and run 51121525607's serial had no ORION_FALLBACK_REPORT in it at all. Wait for the block
# when the entry is the one that writes it, print it, and only then stop the machine.
if [ "$MARK" = "boot-mode=fallback" ]; then
  w2=0
  while [ "$w2" -lt 300 ] && ! grep -Fqa -- "ORION_FALLBACK_REPORT end" /tmp/serial-$NAME.log; do
    sleep 5; w2=$((w2+5))
    if [ $((w2 % 60)) -eq 0 ]; then
      echo "waiting for ORION_FALLBACK_REPORT: ${w2}s so far, last line: $(tail -c 200 /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | tail -1 | cut -c1-120)"
    fi
  done
  echo "--- the fail-safe report, as the machine printed it ---"
  # The block grew when the question moved from systemd to X (run 51291555658: lightdm reached,
  # then "Active: failed ... status=1/FAILURE"), and a 40-line excerpt cut off exactly the X and
  # lightdm logs that answer it. Print the block up to a length a person reads, and say so when
  # the serial carries more.
  BLOCK_N="$(sed -n '/ORION_FALLBACK_REPORT begin/,/ORION_FALLBACK_REPORT end/p' /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | wc -l)"
  sed -n '/ORION_FALLBACK_REPORT begin/,/ORION_FALLBACK_REPORT end/p' /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | head -160 || true
  if [ "${BLOCK_N:-0}" -gt 160 ]; then
    echo "(the report is ${BLOCK_N} lines; the whole block is in the serial log this step keeps)"
  fi
  grep -Fqa -- "ORION_FALLBACK_REPORT end" /tmp/serial-$NAME.log || echo "(no report block after ${w2}s)"
  # The gate that decides the console-startx route says what it decided on the serial console, and
  # nothing read that line. Run 51702169927's fail-safe boot printed "console-startx: yes" with no
  # Xorg, no socket and no session process, and from that record nobody could tell whether startx
  # ran and said nothing or was never invoked. So the entry test prints the line, and refuses to
  # pass a boot that carries the switch without it: an absent line is a gap in the evidence, not a
  # pass, and it is the whole reason the instrument was built.
  gate_lines="$(grep -a -o 'ORION_CONSOLE_STARTX[^|]*' /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | tail -5)"
  if [ -n "$gate_lines" ]; then
    echo "--- the console-startx gate, from this entry's serial log ---"
    printf '%s\n' "$gate_lines"
  elif grep -qa 'console-startx: yes' /tmp/serial-$NAME.log 2>/dev/null; then
    orion_refuse "NOT MEASURED: this entry carries orion.console-startx=1 and its serial log has no ORION_CONSOLE_STARTX line, so nothing in this run records whether startx ran" 4
  fi
fi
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
if grep -Fqa -- "$MARK" /tmp/serial-$NAME.log; then
  ENTRY_MARKER_SEEN=yes
  echo "OK: the guest reported the expected marker for $NAME"
else
  # The row carries the reason, so the next person does not have to open the log to learn
  # what this waited for and what the machine actually said.
  echo "NOT MEASURED: entry $NAME never printed $MARK in ${w}s" >&2
  echo "entry markers that did appear in the serial log:" >&2
  grep -a -o "ORION_[A-Z_]*" /tmp/serial-$NAME.log 2>/dev/null | sort -u | head -20 >&2 || true
  echo "last 25 lines of the serial log:" >&2
  tail -c 4000 /tmp/serial-$NAME.log 2>/dev/null | tr -d '\r' | tail -25 >&2 || true
  orion_refuse "NOT MEASURED: entry $NAME never printed $MARK in ${w}s, so what this entry does was not measured" 3
fi
