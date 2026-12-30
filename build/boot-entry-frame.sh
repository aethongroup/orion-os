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
# The machine has a network card. It did not until now, and the cost was visible in the frames: the
# asking installer stopped at "[!!] Detect network hardware" and never reached the disk question, so
# the entry that exists to ask questions was photographed asking one question and nothing more. A
# machine with no cable must still install, and that is a separate proof; this harness is for the
# screen a person meets, and a person meets a machine with a card in it.
# usage: boot-entry-frame.sh <name> <menu-label-substring> [seconds] [downs]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${ORION_ISO:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${ORION_SHOTS:-$HERE/../screenshots}"
NAME="${1:?name}"; MATCH="${2:?menu label substring}"; SECS="${3:-90}"; DOWNS="${4:-}"
# SECS is the window a person would give this entry on a machine with KVM. Under TCG the same
# entry draws far later - the utilities menu appeared at 5 s and the fail-safe screen at 40 s on
# 18 Dec, both inside this window, but the installer's own UI had not drawn at all by 120 s - so
# the window is multiplied rather than left as a KVM-sized number that reads as a dead entry.
SECS_KVM="$SECS"
# The guest marker and the driver verdict are different records. Keep the
# driver's verdict and serial even when selection or capture exits early.
. "$HERE/../tools/ci/phase.sh"
# Exit 3 here is a refusal - nothing about the entry was exercised - and exit 4 and 5 are findings. The
# refusals call orion_refuse so the verdict files them as could-not-measure under this step own name.
. "$HERE/../tools/ci/refuse.sh"
entry_cleanup(){
  local status=$? result=unmeasured summary preseed=""
  # The label and the append line are two statements of intent, and nothing compared them until
  # 2026-12-19: the entry called "asks the questions" was loading the unattended preseed, because
  # live-build loads a preseed from config/preseed/ on every entry, and its serial log said so in
  # its first line. This reads that line back. ORION_EARLY_COMMAND_RAN is the unattended preseed's
  # own early_command, so it appearing on any other entry is a failure, not a note: that entry
  # would have written a disk without asking.
  if grep -aq "ORION_EARLY_COMMAND_RAN" "/tmp/serial-$NAME.log" 2>/dev/null; then
    case "$NAME" in
      install-auto) preseed="unattended-preseed-as-intended" ;;
      *) preseed="WRONG-PRESEED" ;;
    esac
  fi
  if [ "$status" -eq 0 ] && [ "${ENTRY_MARKER_SEEN:-}" = yes ] && [ "$preseed" != "WRONG-PRESEED" ]; then result=pass; fi
  # An entry whose own machinery has no console is not applicable to the console rule: nothing
  # about it was measured, and calling that a pass would be the false green the console rule was
  # written to stop. It gets its own word, and its reason is in the verdict line.
  [ "${ENTRY_NA:-}" = yes ] && result=na
  # A screen that was drawn and then lost is measured, and it is not a pass: the entry left a
  # person looking at a dark screen. It is not "unmeasured" either, so it gets its own word.
  [ "$status" -eq 4 ] && result=lost
  # A fail-safe boot whose own report says the display manager never came up is not a pass,
  # whatever the pixels show: on run 51423168975 this entry read result=pass on 12,665 lit pixels
  # (one per cent of a 1280x800 screen - a text console) while the same boot's report said
  # "lightdm.service active: failed". Pixels can say something is drawn; only the report can say
  # a session is up.
  [ "$status" -eq 5 ] && result=fail
  [ "$preseed" = "WRONG-PRESEED" ] && result=fail
  # THE CONSOLE'S OWN SIZE, IN THE VERDICT. On 2026-12-28 run 52194079668 the "install, the one that
  # asks" entry reported SUCCESS with a 0-byte serial log: nothing the machine said was on the record,
  # and the row still said the entry was fine. A reader could not see that from the verdict line, so
  # the number travels in it.
  local serial_bytes=0
  [ -f "/tmp/serial-$NAME.log" ] && serial_bytes=$(wc -c < "/tmp/serial-$NAME.log" 2>/dev/null || echo 0)
  summary="ORION_BOOT_ENTRY entry=$NAME result=$result exit=$status frames=${FRAMES:-0} first_drawn=${FIRST_DRAWN:-none} peak_lit=${PEAK_LIT:-0.00} last_lit=${LAST_LIT:-none} drawn_then_lost=${LOST:-no} serial_bytes=${serial_bytes} preseed=${preseed:-none}"
  mkdir -p "$OUT"
  printf '%s\n' "$summary" > "$OUT/entry-$NAME-verdict.log"
  if [ -n "${QPID:-}" ]; then
    kill "$QPID" 2>/dev/null || true
  fi
  # THE GUEST'S OWN WORDS, WHATEVER KILLED THE RUN. This copy used to sit inside the QPID branch, so an
  # entry that died before qemu started - a bad label, a refused selection, a crash in the first second -
  # left no serial log in the evidence at all, and the question "what did the guest say" then had no
  # answer in the artifact. It is copied unconditionally now, and the file is small.
  cp -f "/tmp/serial-$NAME.log" "$OUT/serial-$NAME.log" 2>/dev/null || true
  orion_phase "$summary"
}
trap entry_cleanup EXIT
# Same fallback as the marker test: a stage run has no build hook, so the index is read out of
# the ISO itself. Without it every entry photographed the wrong row, or none.
if [ -z "$DOWNS" ] && [ -n "$MATCH" ] && [ ! -f /tmp/orion-bootentries.log ] && [ -f "$ISO" ]; then
  echo "no /tmp/orion-bootentries.log: reading the menu out of $ISO with menu-index.py"
  python3 "$HERE/menu-index.py" "$ISO" > /tmp/orion-bootentries.log 2>/dev/null || rm -f /tmp/orion-bootentries.log
fi
if [ -z "$DOWNS" ] && [ -f /tmp/orion-bootentries.log ]; then
  DOWNS="$(awk -v m="$MATCH" '$1 == "MENUINDEX" {i=$2; $1=""; $2=""; sub(/^  /,""); if (tolower($0) ~ tolower(m)) {print i; exit}}' /tmp/orion-bootentries.log)"
fi
if [ -z "$DOWNS" ]; then
  echo "ERROR: no boot-menu entry matches \"$MATCH\"; the menu the build wrote is:" >&2
  grep -a "^MENUINDEX" /tmp/orion-bootentries.log 2>/dev/null >&2 || echo "(no menu index at /tmp/orion-bootentries.log)" >&2
  orion_refuse "NOT MEASURED: no boot-menu entry matches \"$MATCH\", so nothing was selected and nothing about $NAME was exercised" 3
fi
echo "entry $NAME: menu index $DOWNS, photographing for ${SECS}s"
D=/tmp/frames-$NAME; mkdir -p "$OUT" "$D"; rm -f /tmp/qmon-$NAME /tmp/serial-$NAME.log; : > /tmp/serial-$NAME.log
# The accelerator, named: a runner with no writable /dev/kvm boots under TCG, which is 10 to 30
# times slower, and a log that says only "kvm: no" cannot tell a slow boot from a hung one.
ACCEL="tcg"; CPU="max"
if python3 "$HERE/kvm-ready.py"; then ACCEL="kvm"; CPU="host"; fi
if [ "$ACCEL" = tcg ]; then SECS=$((SECS * 3)); fi
echo "entry $NAME: photographing for ${SECS}s (${SECS_KVM}s would be the KVM window)"
echo "entry $NAME: accel $ACCEL, cpu $CPU, iso $(basename "$ISO") $(stat -c%s "$ISO") bytes"
# A disk, unless the caller says otherwise. The asking installer's whole point is the question it
# puts before it writes, and a machine with no disk never gets asked it: the frames from
# 50497245440 end at "[!!] Detect disks - No disk drive was detected" after sixteen minutes of
# waiting, which is honest and answers the wrong question. This is a sparse 20 GB image in /tmp;
# it is thrown away with the run, and an installer that writes to it without asking is exactly
# what this harness is for.
DISK="${ORION_NO_DISK:-/tmp/disk-$NAME.qcow2}"
DISKARG=""
if [ -z "${ORION_NO_DISK:-}" ]; then
  rm -f "$DISK"; qemu-img create -q -f qcow2 "$DISK" 20G >/dev/null 2>&1 || DISK=""
  [ -n "$DISK" ] && DISKARG="-drive file=$DISK,if=virtio,format=qcow2,cache=unsafe"
fi
qemu-system-x86_64 -accel "$ACCEL" -cpu "$CPU" -m 2048 -smp 2 -machine q35 -cdrom "$ISO" -boot d -vga std -display none \
  $DISKARG \
  -monitor unix:/tmp/qmon-$NAME,server,nowait -serial file:/tmp/serial-$NAME.log -no-reboot \
  -nic user,model=e1000 &
QPID=$!
shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$1" >/dev/null 2>&1 || true; }

# TWO DECISIONS THAT USED TO BE FIXED SLEEPS. "Wait six seconds and then press the key" is a
# guess about how long a machine takes, and under TCG the same entry draws ten to thirty times
# later than with KVM. Run 52542612970, 2026-12-29: the Utilities entry opened its submenu at
# t005 and the harness pressed Return on the highlighted "Back..." row because the wait was a
# number; and the asking installer put Debian's language question on screen at t015 and was
# never answered at all, so the install never started and the entry's own serial word never
# landed. Both are decided by the picture now: the screen has left the menu, and it has stopped
# changing. The rule lives in frame-settled.py so it can be exercised without booting anything.
left_menu(){ python3 "$HERE/frame-settled.py" left-menu "$D/menu-after.ppm" "$1" >/dev/null 2>&1; }
settled(){ python3 "$HERE/frame-settled.py" settled "$1" "$2" >/dev/null 2>&1; }
wait_for_paint(){ # wait_for_paint <label> <max-seconds>: 0 once the screen has left the menu
  local label="$1" max="$2" i
  for i in $(seq 1 "$max"); do
    shot "$D/wait-$label.ppm"
    if left_menu "$D/wait-$label.ppm"; then
      echo "entry $NAME: $label drawn after ${i}s - the screen has left the menu"
      return 0
    fi
    kill -0 $QPID 2>/dev/null || return 1
    sleep 1
  done
  echo "entry $NAME: WARNING: the screen still shows the menu after ${max}s, so there was nothing to answer" >&2
  return 1
}
wait_settled(){ # two probes a second apart are the same picture
  local max="$1" i
  for i in $(seq 1 "$max"); do
    shot "$D/settle-a.ppm"; sleep 1; shot "$D/settle-b.ppm"
    if settled "$D/settle-a.ppm" "$D/settle-b.ppm"; then
      echo "entry $NAME: the screen stopped changing after ${i}s"
      return 0
    fi
    kill -0 $QPID 2>/dev/null || return 1
  done
  echo "entry $NAME: WARNING: the screen was still changing after ${max}s; answering it anyway" >&2
  return 1
}

# Wait for the selection bar, then stop the countdown with an arrow so the menu stays put.
BAR=-1
for i in $(seq 1 1800); do
  shot "$D/probe.ppm"
  BAR="$(python3 "$HERE/menu-bar.py" "$D/probe.ppm" 2>/dev/null || echo -1)"
  [ "$BAR" -ge 0 ] && break
  kill -0 $QPID 2>/dev/null || break
  sleep 0.15
done
if [ "$BAR" -lt 0 ]; then echo "ERROR: the boot menu never appeared on screen" >&2; orion_refuse "NOT MEASURED: the boot menu never appeared on screen in 1800 frames, so no entry was selected and nothing about $NAME was exercised" 3; fi
python3 "$HERE/qmon-shot.py" /tmp/qmon-$NAME "$D/menu.ppm" >/dev/null 2>&1 || true
# The same key sequence boot-entry-test.sh uses: one Up to stop the countdown, then the arrows the
# menu index asks for, then Return. Reused rather than re-invented, because that sequence is the part
# that has already been proved to land on the intended entry.
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME up >/dev/null 2>&1
sleep 1
shot "$D/menu-before.ppm"
# The entry a caller wants is sometimes ABOVE the default, not below it: the Language row sits at
# the top of the menu and the default is the entry under it, so reaching it is one Up, not any
# number of Downs.
if [ -n "${ORION_MENU_UPS:-}" ] && [ "${ORION_MENU_UPS}" -gt 0 ]; then
  python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME burst up "$ORION_MENU_UPS" >/dev/null 2>&1
  sleep 1
  shot "$D/menu-ups.ppm"
  echo "pressed Up $ORION_MENU_UPS time(s) to reach the entry above the default"
fi
echo "menu shown at bar $BAR, pressing Down $DOWNS time(s)"
if [ "$DOWNS" -gt 0 ]; then python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME burst down "$DOWNS" >/dev/null 2>&1; fi
sleep 1
shot "$D/menu-after.ppm"
# Did the menu take the keypress? This variant used to send the arrows and press Return
# without ever looking, and on 18 Dec a 90-minute window labelled "install-asks" photographed
# the live session instead: the bar never moved, the countdown expired, and the default entry
# booted. Ninety minutes of frames then answered a question nobody asked. boot-entry-test.sh
# has checked the bar since it was written; this one now does the same, and keeps both menu
# frames so the highlighted entry is in the record rather than inferred from a keypress.
NEWBAR="$(python3 "$HERE/menu-bar.py" "$D/menu-after.ppm" 2>/dev/null || echo -1)"
echo "selection bar: $BAR before the arrows, $NEWBAR after $DOWNS Down"
if [ "$NEWBAR" -lt 0 ] || { [ "$DOWNS" -gt 0 ] && [ "$NEWBAR" -le "$BAR" ]; }; then
  echo "ERROR: the menu did not take the keypress (bar $BAR -> $NEWBAR), so nothing was selected" >&2
  echo "and every frame after this would be the default entry, not \"$NAME\". See entry-$NAME-menu-*.png" >&2
  orion_refuse "NOT MEASURED: the menu did not take the keypress (bar $BAR -> $NEWBAR), so nothing was selected and every frame after it is the default entry, not \"$NAME\"" 3
fi
# AN ENTRY THAT ASKS A QUESTION HAS TO BE ANSWERED, because that is what the person at the
# machine does. Run 52542612970: the asking installer drew "Select a language" with English
# highlighted and sat there for the whole 360 s window; nothing was ever pressed, the install
# never started, and the entry's own serial word (ORION_INSTALL_ENTRY=guided, written by its
# preseed early_command to /dev/ttyS0) never had a chance to land. One Return, on a dialog that
# has finished drawing, is the difference between a row that measures the entry and a row that
# measures the harness. If the word STILL does not land after this, the entry is the defect.
python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
# An optional second selection, for an entry that opens another menu instead of booting. The
# Language row loads a submenu of languages, and the language a person wants there is a fixed number
# of rows down - so the caller says how many. Off unless asked for: every other entry boots on the
# first Return and nothing else must be pressed.
if [ -n "${ORION_MENU_SECOND_DOWNS:-}" ]; then
  # The submenu is waited for, not slept through: a Return sent to a submenu that has not drawn
  # yet lands on the row the outer menu left highlighted, which is how the Utilities row came to
  # press Return on "Back...".
  wait_for_paint second 120 || sleep 6
  wait_settled 20 || true
  shot "$D/second-before.ppm"
  if [ "${ORION_MENU_SECOND_DOWNS}" -gt 0 ]; then
    python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME burst down "$ORION_MENU_SECOND_DOWNS" >/dev/null 2>&1
  fi
  sleep 1
  shot "$D/second-after.ppm"
  python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
  # The menu that opens is a menu like any other and it counts down. On run 50953350886 the
  # French menu was on screen at t005 and had booted its default entry by t015, so the picture
  # that proves the translation existed survived by one frame of luck. One arrow stops the
  # countdown, exactly as the first menu's countdown is stopped; it also moves the bar one row,
  # which the frame shows, and it is what a person reading the menu does anyway.
  sleep 2
  python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME up >/dev/null 2>&1
  sleep 1
  shot "$D/second-stopped.ppm"
  echo "second selection: $ORION_MENU_SECOND_DOWNS Down then Return, countdown stopped with one Up"
fi
if [ "${ORION_FRAME_RETURN_ON_DIALOG:-}" = 1 ]; then
  if wait_for_paint dialog 240; then
    wait_settled 60 || true
    shot "$D/dialog-before.ppm"
    python3 "$HERE/qmon-sendkey.py" /tmp/qmon-$NAME ret 1 >/dev/null 2>&1
    sleep 2
    shot "$D/dialog-after.ppm"
    echo "entry $NAME: pressed Return on the first question, as the person at the machine does;"
    echo "entry $NAME: entry-$NAME-dialog-before.png and -dialog-after.png are the record of it"
  else
    echo "entry $NAME: no question was drawn to answer, so nothing was pressed" >&2
  fi
fi
# Frames across the whole window, so what the entry does is visible even if it never settles.
# The loop says where it has got to every minute: a window this long is silent otherwise, and a
# silent step is what the watchdog stops - which would kill the very measurement a long window
# exists to take. The line also carries what the newest frame holds, so a reader can watch the
# screen appear without waiting for the run to end.
for t in $(seq 1 "$SECS"); do
  sleep 1
  if [ $((t % 5)) -eq 0 ]; then
    shot "$D/t$(printf '%03d' "$t").ppm"
  fi
  if [ $((t % 60)) -eq 0 ]; then
    so_far="$(python3 "$HERE/entry-frame-verdict.py" "$D" "$NAME" 2>/dev/null || true)"
    echo "entry $NAME: ${t}s of ${SECS}s, ${so_far:-no frame measured yet}"
    orion_phase "entry $NAME: ${t}s of ${SECS}s, ${so_far:-no frame measured yet}"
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
# the menus themselves, before and after the arrows: the record of which entry was selected,
# and - for an entry that opens a second menu - the language list and the menu it opens. These
# stayed in /tmp until run 50953350886, where the only frames that could say which row the
# second selection landed on were the ones that were never kept.
for extra in ('menu-before.ppm', 'menu-after.ppm', 'menu-ups.ppm',
              'second-before.ppm', 'second-after.ppm', 'second-stopped.ppm',
              'dialog-before.ppm', 'dialog-after.ppm'):
    p = os.path.join(d, extra)
    if os.path.exists(p):
        Image.open(p).convert('RGB').save(os.path.join(out, 'entry-%s-%s.png' % (name, extra[:-4])))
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
# The verdict itself lives in its own script, so it can be exercised without booting anything:
# a frame directory with nothing lit must not read as a rendered screen.
python3 "$HERE/entry-frame-verdict.py" "$D" "$NAME" > /tmp/frame-verdict-$NAME.txt
FRAME_RC=$?
VERDICT="$(cat /tmp/frame-verdict-$NAME.txt 2>/dev/null)"
FRAMES="$(printf '%s' "$VERDICT" | sed -n 's/.*frames=\([0-9]*\).*/\1/p')"
FIRST_DRAWN="$(printf '%s' "$VERDICT" | sed -n 's/.*first_drawn=\([^ ]*\).*/\1/p')"
PEAK_LIT="$(printf '%s' "$VERDICT" | sed -n 's/.*peak_lit=\([0-9.]*\).*/\1/p')"
LAST_LIT="$(printf '%s' "$VERDICT" | sed -n 's/.*last_lit=\([^ ]*\).*/\1/p')"
LOST="$(printf '%s' "$VERDICT" | sed -n 's/.*drawn_then_lost=\([a-z]*\).*/\1/p')"
echo "entry $NAME: ${VERDICT:-no verdict}"
# Pixels prove that the capture is lit, not that the intended dialog, notice,
# or menu rendered. Leave a result for a reader without treating capture as a pass.
# The verdict this step can honestly give is about what the entry drew, not about which dialog
# it drew: pixels cannot name a dialog, and inventing a marker would be a claim about the image
# made by the harness. So the split is drawn against not-drawn, and the frames stay as the record
# a person reads. Before this, the script exited 3 whatever the frames showed, which made three
# steps permanently red on every run and taught everyone to skip them.
# A MARKER IS NOT A DESKTOP. On run 51758972651 the fail-safe entry passed its row while the screen showed
# 720x400 text at 11% lit for all 540 seconds: the announce the gate prints on the serial console had
# arrived and nothing had drawn. The row was measuring the instrument, so the entry that promises graphics
# is judged on its pixels as well, and this verdict cannot pass on a marker.
if [ "$NAME" = "fail-safe-graphics" ]; then
  DESKTOP_RC=0
  python3 "$HERE/entry-desktop-verdict.py" "$VERDICT" || DESKTOP_RC=$?
  if [ "$DESKTOP_RC" -eq 1 ]; then
    echo "FAIL: the fail-safe entry promised graphics and drew a console ($VERDICT)" >&2
    exit 1
  elif [ "$DESKTOP_RC" -eq 3 ]; then
    orion_refuse "NOT MEASURED: the fail-safe entry's frames carry no pixel verdict ($VERDICT)" 3
  fi
fi
# The entry that promises a desktop is judged by its own report first, and by pixels second.
# The decision lives in report-session.py so it can be exercised without booting anything: on run
# 51423168975 this entry read result=pass on 12,665 lit pixels - one per cent of a 1280x800 screen,
# a text console - while the same boot's report said "lightdm.service active: failed". A row that
# can only go green has not been fixed, it has been reworded, so check-report-session.py exercises
# both the red and the green case.
SESSION_RC=0
python3 "$HERE/report-session.py" "/tmp/serial-$NAME.log" > "/tmp/session-$NAME.txt" 2>&1 || SESSION_RC=$?
if [ "$SESSION_RC" -ne 2 ]; then
  cat "/tmp/session-$NAME.txt"
  if [ "$SESSION_RC" -ne 0 ]; then
    echo "MEASURED BUT NO SESSION: $NAME drew something (${VERDICT}) and the boot's own report says"
    echo "no session came up on that screen. A lit console is not a desktop, so this entry fails on"
    echo "its own evidence, not on the frames. What the machine said about the session:"
    sed -n '/ORION_FALLBACK_REPORT begin/,/ORION_FALLBACK_REPORT end/p' "/tmp/serial-$NAME.log" 2>/dev/null | tr -d '\r' | head -60 || true
    exit 5
  fi
fi
if [ "$FRAME_RC" -eq 4 ]; then
  # Drawn and then lost. Run 51291555658's fail-safe entry drew its boot log from t005 to t155
  # and every frame from t160 to t540 was black, because the display manager took the screen and
  # died - and until this branch existed the verdict called that "drew nothing", which hid the
  # two minutes of screen the entry did put up. Both halves are the finding: the entry drew, and
  # a person watching it was left with a dark screen.
  echo "MEASURED AND LOST: $NAME drew its screen (${VERDICT}) and the screen went dark after ${LAST_LIT:-unknown}:"
  echo "every frame from there to the end of the window is black. An entry that is drawn and then"
  echo "lost is not a session on screen: see entry-$NAME-t*.png and the serial log this step keeps."
  # The report that says what systemd and X did about the session is in this entry's own serial,
  # and it is the answer to the question the frames raise - so print it here, where the loss is
  # being reported, rather than leaving it for a reader to find in an artifact.
  if grep -Fqa -- "ORION_FALLBACK_REPORT begin" "/tmp/serial-$NAME.log" 2>/dev/null; then
    echo "--- what the machine said about the session ---"
    sed -n '/ORION_FALLBACK_REPORT begin/,/ORION_FALLBACK_REPORT end/p' "/tmp/serial-$NAME.log" 2>/dev/null | tr -d '\r' | head -160 || true
  else
    echo "(no ORION_FALLBACK_REPORT in this entry's serial: the report service did not reach the console)"
  fi
  exit 4
fi
if [ "$FRAME_RC" -ne 0 ]; then
  case "$VERDICT" in
    *left_menu=no*)
      orion_refuse "NOT MEASURED: $NAME never left the boot menu in ${SECS}s - every frame is the menu still on screen, so the Return never took and nothing about this entry was exercised (see entry-$NAME-menu-*.png)" 3 ;;
    *)
      # THE SCREEN LEFT THE MENU AND THEN DREW NOTHING IS A FINDING, NOT A SKIP. The entry was
      # selected, the machine took the Return, the menu went away, and the tool or the session
      # that replaced it put nothing on the screen. A person who picks it sees a black screen,
      # and a row that calls that "unmeasured" hides exactly that. Only a screen that never left
      # the menu is unmeasured, because then the keypress is what is in doubt.
      case "$VERDICT" in
        *left_menu=yes*)
          echo "FAIL: $NAME booted and drew nothing in ${SECS}s - the screen left the menu and"
          echo "nothing was painted into it, so a person selecting this entry is looking at a dark"
          echo "screen. See entry-$NAME-t*.png and the serial log this step keeps."
          exit 1 ;;
      esac
      orion_refuse "NOT MEASURED: $NAME drew nothing in ${SECS}s - every frame was below the lit-pixel floor, so this capture measured nothing about this entry (see entry-$NAME-t*.png)" 3 ;;
  esac
fi
# A CONSOLE THAT SAID NOTHING IS NOT AN ENTRY THAT BOOTED. Run 52194079668, 2026-12-28: this step
# reported SUCCESS for "install, the one that asks" while its serial log was 0 bytes - no boot text, no
# prompt, no kernel line, seven minutes of nothing. The frames are real evidence that SOMETHING drew,
# and they cannot say which entry ran or that the machine booted at all: a menu photographed after a
# Return that never took, a screen left over from the previous selection, and a booted installer all
# produce lit pixels. So the console is the half that names the boot, and when it is empty this step
# has measured a screen and not an entry.
# The rule lives in its own script so it can be exercised without booting anything, the same way the
# frame and session verdicts do.
CONSOLE_RC=0
if [ -n "${ORION_NO_SERIAL:-}" ]; then
  python3 "$HERE/entry-console-verdict.py" "/tmp/serial-$NAME.log" "$NAME" --no-serial "$ORION_NO_SERIAL" | tee /tmp/console-verdict-$NAME.txt || CONSOLE_RC=$?
else
  python3 "$HERE/entry-console-verdict.py" "/tmp/serial-$NAME.log" "$NAME" | tee /tmp/console-verdict-$NAME.txt || CONSOLE_RC=$?
fi
if [ "$CONSOLE_RC" -eq 6 ]; then
  # AN ENTRY WITH NO CONSOLE OF ITS OWN IS NOT APPLICABLE TO THE CONSOLE RULE. Run 52645634462,
  # 2026-12-30: the Utilities entry chainloads a tool that draws on the VGA screen and carries no
  # serial driver, and the installer entry's own boot line carries no console=ttyS0, so both sat at
  # 0 bytes of serial with their screens drawn - and both were counted as reds on a rule neither of
  # them can satisfy. The reason is the harness's own statement, in words a reader can disagree with,
  # and the row says NOT APPLICABLE rather than pass: nothing about the entry was measured.
  echo "NOT APPLICABLE: the console rule does not apply to $NAME - ${ORION_NO_SERIAL}"
  echo "What the frames measured: ${VERDICT}"
  ENTRY_NA=yes
  exit 0
fi
if [ "$CONSOLE_RC" -ne 0 ]; then
  echo "The frames drew (${VERDICT}) and the console is empty: see entry-$NAME-t*.png for what was drawn."
  echo "Either the entry's kernel command line does not send its console to the port this harness reads,"
  echo "or the boot never started. Fix the entry's console before trusting this row."
  exit "$CONSOLE_RC"
fi
SERIAL_BYTES=$(wc -c < "/tmp/serial-$NAME.log" 2>/dev/null || echo 0)
echo "MEASURED: $NAME booted and drew its screen (${VERDICT}, console ${SERIAL_BYTES} bytes). This proves"
echo "the entry rendered; the frames are the record of what it rendered, and no semantic marker was claimed."
ENTRY_MARKER_SEEN=yes
exit 0
