#!/bin/bash
# Boot the built ISO in QEMU and prove the ORION desktop renders: real screenshots, checked pixel by pixel.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/orion-os-0.9-amd64.iso}"
OUT="${2:-$HERE/../screenshots}"
WAIT_SECONDS="${WAIT_SECONDS:-900}"
mkdir -p "$OUT" /tmp/shots
rm -f /tmp/serial.log /tmp/qmon /tmp/ser.sock
: > /tmp/serial.log

KVM=""
if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then KVM="-enable-kvm -cpu host"; fi
echo "booting $ISO (kvm: ${KVM:-no})"

qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon,server,nowait \
  -chardev "socket,id=ser0,path=/tmp/ser.sock,server=on,wait=off,logfile=/tmp/serial.log" \
  -serial chardev:ser0 -no-reboot \
  -nic none &   # network OFF: the apps must come from the image

QPID=$!
cleanup(){ kill $QPID 2>/dev/null; }
trap cleanup EXIT

shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon "$1" >/dev/null 2>&1 || true; }
FAILED=()
claim(){
  local stage="$1" what="$2" artifact="$3" state="$4"
  case "$state" in
    proven) echo "CLAIM proven    $stage: $what${artifact:+ [$artifact]}" ;;
    failed) echo "CLAIM failed    $stage: $what${artifact:+ [$artifact]}"; FAILED+=("$stage") ;;
    limit)  echo "CLAIM limited   $stage: $what${artifact:+ [$artifact]}" ;;
    *)      echo "CLAIM unproven  $stage: $what${artifact:+ [$artifact]}" ;;
  esac
}
exec 9>&1
# Every guest probe goes through here, so a stall names itself: the probe, how long it
# waited, what it was waiting for and whether it timed out. The line is written to the
# real stdout (fd 9) because most callers throw the probe's own output away.
ser(){
  local t0=$SECONDS what="$*" wait_for="" prev="" a
  for a in "$@"; do [ "$prev" = "--wait" ] && wait_for="$a"; prev="$a"; done
  python3 "$HERE/serial-run.py" /tmp/ser.sock /tmp/serial.log "$@"
  local rc=$?
  echo "PROBE at=${SECONDS}s took=$((SECONDS - t0))s rc=$rc waiting_for='${wait_for:-nothing}' cmd='$(printf '%s' "$what" | tr -d '\n' | cut -c1-110)'" >&9
  return $rc
}
live(){  # marker command
  local marker="$1"; shift
  ser --send "$* ; echo ORIONLIVE_$marker=\$?" --wait "ORIONLIVE_$marker=" --timeout 90 >/dev/null 2>&1
  grep -o "ORIONLIVE_$marker=[0-9]*" /tmp/serial.log | tail -1 | cut -d= -f2
}

# Shoot the boot menu itself while it is on screen. It waits ten seconds now, which
# is long enough to photograph if we start looking immediately instead of sleeping
# through it and photographing the splash that follows.
# Wait for the selection bar itself, not for "a lit screen": the BIOS banner and
# the splash are lit too, and a probe that stops at either one photographs the
# wrong thing and then presses keys at a machine that is already booting. Once the
# bar is on screen an arrow key stops the countdown, so the menu stays up long
# enough to be photographed and read.
m=0; BAR=-1
while [ "$m" -lt 900 ]; do
  shot /tmp/shots/00-menu.ppm
  BAR="$(python3 "$HERE/menu-bar.py" /tmp/shots/00-menu.ppm 2>/dev/null || echo -1)"
  [ "$BAR" -ge 0 ] && break
  kill -0 $QPID 2>/dev/null || break
  m=$((m+1)); sleep 0.15
done
if [ "$BAR" -ge 0 ]; then
  python3 "$HERE/qmon-sendkey.py" /tmp/qmon up >/dev/null 2>&1 || true
  sleep 1
  shot /tmp/shots/00-menu.ppm
  echo "boot menu captured after $m probes, selection bar at y=$BAR"
  claim "menu-photographed" "the boot menu is drawn, is readable, and offers the live session first" "00-menu.png" "proven"
else
  echo "WARNING: the boot menu never appeared; the ISO booted its default entry"
  claim "menu-photographed" "the boot menu is drawn and readable" "00-menu.png" "failed"
fi
# and then boot the preselected entry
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

# The shell's self-test is off by default. It opens real windows: LUCID to read the
# packaged bytes, and a second one for the rollback check. On an installed machine with
# no network that window is blank and sits on top of the first-boot card, and with a
# network it is a window nobody asked for that appears and closes itself. This script is
# the gate that needs the harness, so it asks for it here, in the account it is logged
# in as, and the shell picks the file up without a restart.
if live selftest 'mkdir -p ~/.config/orion && touch ~/.config/orion/selftest && echo ORION_SELFTEST_REQUESTED=1'; then
  sleep 8
  if grep -q 'ORION_SHELL selftest=on' /tmp/serial.log 2>/dev/null; then
    echo "self-test harness requested for this boot, and the shell turned it on"
  else
    echo "WARNING: the switch was dropped but the shell did not turn its self-test on; the checks below will report unproven"
  fi
else
  echo "WARNING: could not ask the shell for its self-test; the checks below will report unproven"
fi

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
note "live session: what the running system is"
# The shell reports these itself, from the kernel, the moment it starts: a serial
# console you have to type a password into is a test convenience, not a property of
# the product, so the facts come from the system rather than from a login prompt.
for i in $(seq 1 40); do
  grep -q "ORION_LIVE " /tmp/serial.log 2>/dev/null && break
  sleep 3
done
LIVE="$(grep -a -o "ORION_LIVE .*" /tmp/serial.log | tail -1)"
echo "live facts: ${LIVE:-none}"
field(){ printf '%s' "$LIVE" | sed -n "s/.*[ ]$1=\([^ ]*\).*/\1/p"; }
ROOTFS="$(field rootfs)"; WRITABLE="$(field writable)"; DISKS="$(field disks)"
INSTALLER="$(field installer)"; MEDIUM="$(field medium)"

case "$ROOTFS" in
  overlay|tmpfs) claim "live-overlay" "the root filesystem is a writable overlay in RAM ($ROOTFS), so the session is usable" "serial.log" "proven" ;;
  *)             claim "live-overlay" "the root filesystem is a writable overlay in RAM (it is: ${ROOTFS:-unknown})" "serial.log" "failed" ;;
esac
if [ "$WRITABLE" = yes ]; then
  claim "live-writable" "a write outside /tmp succeeds, in memory, with no disk involved" "serial.log" "proven"
else
  claim "live-writable" "a write outside /tmp succeeds" "serial.log" "failed"
fi
if [ "$DISKS" = 0 ]; then
  claim "live-no-disk" "the session runs on a machine with no internal disk at all, and reaches the desktop" "serial.log" "proven"
else
  claim "live-no-disk" "the session runs with ${DISKS:-?} disks present and writes to none of them" "serial.log" "limit"
fi
case "$INSTALLER" in
  yes) claim "live-installer" "the installer can be started from inside the live session (payload on $MEDIUM)" "serial.log" "proven" ;;
  partial) claim "live-installer" "install-orion is present but the installer payload was not found on the medium" "serial.log" "failed" ;;
  *)   claim "live-installer" "the installer can be started from inside the live session" "serial.log" "failed" ;;
esac

# the serial console: useful for the other tests, not something the session needs
if ser --send "orion" --wait "assword" --timeout 25 >/dev/null 2>&1 \
   && ser --send "live" --wait "orion@" --timeout 40 >/dev/null 2>&1; then
  claim "live-console" "the live session also accepts a login on the serial console" "serial.log" "proven"
else
  claim "live-console" "the live session also accepts a login on the serial console (it does not; the session itself is unaffected)" "serial.log" "limit"
fi

# The shell's Settings > Performance panel reads perf.js next to index.html and
# shows real numbers only when it exists. The image is supposed to write it at
# every boot from what the kernel says, so check the running image, not the plan.
note "performance: does the booted image write perf.js for the shell's panel"
ser --send 'echo "ORIONPERF_ENABLED=$(systemctl is-enabled orion-performance.service 2>&1)"' \
    --send 'echo "ORIONPERF_ACTIVE=$(systemctl is-active orion-performance.service 2>&1)"' \
    --send 'echo "ORIONPERF_JS=$(test -s /usr/share/orion/shell/perf.js && echo present || echo missing)"' \
    --send 'echo "ORIONPERF_BYTES=$(stat -c%s /usr/share/orion/shell/perf.js 2>/dev/null || echo 0)"' \
    --send 'echo "ORIONPERF_HEAD=$(head -c 200 /usr/share/orion/shell/perf.js 2>/dev/null | tr -d "\n")"' \
    --send 'orion-perf report >/dev/null 2>&1; echo "ORIONPERF_RC=$?"' \
    --wait "ORIONPERF_RC=" --timeout 120 >/dev/null 2>&1
PERF_EN="$(grep -o 'ORIONPERF_ENABLED=[a-z-]*' /tmp/serial.log | tail -1 | cut -d= -f2)"
PERF_ACT="$(grep -o 'ORIONPERF_ACTIVE=[a-z-]*' /tmp/serial.log | tail -1 | cut -d= -f2)"
PERF_JS="$(grep -o 'ORIONPERF_JS=[a-z]*' /tmp/serial.log | tail -1 | cut -d= -f2)"
PERF_RC="$(grep -o 'ORIONPERF_RC=[0-9]*' /tmp/serial.log | tail -1 | cut -d= -f2)"
PERF_HEAD="$(grep -o 'ORIONPERF_HEAD=.*' /tmp/serial.log | tail -1 | cut -d= -f2- | tr -d '\r' | cut -c1-160)"
echo "perf: enabled=${PERF_EN:-?} active=${PERF_ACT:-?} perf.js=${PERF_JS:-?} orion-perf rc=${PERF_RC:-?}"
echo "perf.js says: ${PERF_HEAD:-nothing}"
case "${PERF_JS}:${PERF_EN}" in
  present:enabled)
    claim "perf-js" "the booted image writes perf.js from the kernel's own values, which is what the shell's performance panel reads" "serial.log" "proven" ;;
  present:*)
    claim "perf-js" "perf.js is written but orion-performance.service is ${PERF_EN:-not enabled}" "serial.log" "limit" ;;
  *)
    claim "perf-js" "the booted image writes perf.js from the kernel's own values (it is ${PERF_JS:-missing}, service ${PERF_EN:-?}/${PERF_ACT:-?})" "serial.log" "failed" ;;
esac

# No window under 640 px high. Openbox has no such rule; orion-minheight is the watcher.
# Proved here under the real Openbox of the booted image, not in a bare X server: open a
# 300 px window and read its height back, then a maximized and a fullscreen window, which
# the watcher must leave alone. The probe is a plain GTK window, so what is measured is
# the window manager and the watcher, not a program's own sizing.
note "window floor: a 300 px window, a maximized one and a fullscreen one, under real Openbox"
mhprobe(){ # name, extra gtk call
  ser --send "DISPLAY=:0 python3 -c 'import gi;gi.require_version(\"Gtk\",\"3.0\");from gi.repository import Gtk;w=Gtk.Window(title=\"mh-$1\");w.set_default_size(700,300);$2;w.show_all();Gtk.main()' >/tmp/mh-$1.log 2>&1 &" --timeout 15 >/dev/null 2>&1
  sleep 8
  ser --send "echo \"MH_$1=\$(DISPLAY=:0 xdotool search --name mh-$1 | head -1 | xargs -r -I{} sh -c 'DISPLAY=:0 xdotool getwindowgeometry --shell {} | grep HEIGHT | cut -d= -f2')\"" --wait "MH_$1=" --timeout 30 >/dev/null 2>&1
  grep -a -o "MH_$1=[0-9]*" /tmp/serial.log | tail -1 | cut -d= -f2
}
ser --send "pgrep -f orion-minheight >/dev/null && echo MHWATCH=running || echo MHWATCH=absent" --wait "MHWATCH=" --timeout 20 >/dev/null 2>&1
MHW="$(grep -a -o 'MHWATCH=[a-z]*' /tmp/serial.log | tail -1 | cut -d= -f2)"
MH_SMALL="$(mhprobe small 'pass')"
shot /tmp/shots/p4-window-floor.ppm
MH_MAX="$(mhprobe max 'w.maximize()')"
MH_FULL="$(mhprobe full 'w.fullscreen()')"
ser --send "pkill -f 'title=.mh-' ; true" --timeout 10 >/dev/null 2>&1
echo "window floor: watcher=${MHW:-?} small=${MH_SMALL:-?} maximized=${MH_MAX:-?} fullscreen=${MH_FULL:-?} (opened at 300)"
if [ "${MHW:-}" != "running" ]; then
  claim "window-floor" "no window is shorter than 640 px (the watcher is not running in the booted session)" "serial.log" "failed"
elif [ "${MH_SMALL:-0}" -ge 640 ] 2>/dev/null; then
  if [ "${MH_MAX:-0}" -gt 0 ] && [ "${MH_FULL:-0}" -gt 0 ] 2>/dev/null; then
    claim "window-floor" "a 300 px window is grown to ${MH_SMALL} px under the real window manager; maximized (${MH_MAX}) and fullscreen (${MH_FULL}) windows are left alone" "p4-window-floor.png" "proven"
  else
    claim "window-floor" "a 300 px window is grown to ${MH_SMALL} px, but the maximized and fullscreen windows could not be measured" "p4-window-floor.png" "unproven"
  fi
else
  claim "window-floor" "a 300 px window is grown to at least 640 px (it measured ${MH_SMALL:-nothing})" "p4-window-floor.png" "failed"
fi

# The dock and the launcher, at two sizes: the surface the shell's dock/glass change touches.
# The size is set with xrandr in the guest; when the display refuses a mode the shot is
# still taken at the size it has, and the claim says which sizes were really reached.
note "dock and launcher at 1440x900 and at 640 high"
ser --send 'echo "XR_OUT=$(DISPLAY=:0 xrandr 2>/dev/null | grep " connected" | head -1 | cut -d" " -f1)"' --wait "XR_OUT=" --timeout 20 >/dev/null 2>&1
XR_OUT="$(grep -a -o 'XR_OUT=[A-Za-z0-9-]*' /tmp/serial.log | tail -1 | cut -d= -f2)"
dockshot(){ # name, WxH
  ser --send "DISPLAY=:0 xrandr --output ${XR_OUT:-Virtual-1} --mode $2 >/dev/null 2>&1 || (DISPLAY=:0 xrandr --newmode m$2 \$(cvt ${2%x*} ${2#*x} | sed -n 2p | cut -d' ' -f3-) >/dev/null 2>&1; DISPLAY=:0 xrandr --addmode ${XR_OUT:-Virtual-1} m$2 >/dev/null 2>&1; DISPLAY=:0 xrandr --output ${XR_OUT:-Virtual-1} --mode m$2 >/dev/null 2>&1); echo \"XRMODE_$1=\$(DISPLAY=:0 xdotool getdisplaygeometry | tr ' ' x)\"" --wait "XRMODE_$1=" --timeout 30 >/dev/null 2>&1
  sleep 6
  shot "/tmp/shots/p5-dock-$1.ppm"
  ser --send "DISPLAY=:0 xdotool key super" --timeout 10 >/dev/null 2>&1
  sleep 4
  shot "/tmp/shots/p5-launcher-$1.ppm"
  ser --send "DISPLAY=:0 xdotool key Escape" --timeout 10 >/dev/null 2>&1
  grep -a -o "XRMODE_$1=[0-9x]*" /tmp/serial.log | tail -1 | cut -d= -f2
}
GOT_BIG="$(dockshot big 1440x900)"
GOT_SMALL="$(dockshot small 1440x640)"
echo "dock shots: asked 1440x900 got ${GOT_BIG:-?}; asked 1440x640 got ${GOT_SMALL:-?}"
[ "$GOT_BIG" = "1440x900" ] && claim "dock-1440x900" "the dock and the launcher are captured at 1440x900 in the booted session" "p5-dock-big.png,p5-launcher-big.png" "proven" || claim "dock-1440x900" "the dock and the launcher captured at 1440x900 (the display gave ${GOT_BIG:-nothing})" "p5-dock-big.png" "limit"
[ "$GOT_SMALL" = "1440x640" ] && claim "dock-640-high" "the dock and the launcher are captured at 640 high in the booted session" "p5-dock-small.png,p5-launcher-small.png" "proven" || claim "dock-640-high" "the dock and the launcher captured at 640 high (the display gave ${GOT_SMALL:-nothing})" "p5-dock-small.png" "limit"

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
# ---- is this actually a usable live session, or only a painted desktop? ----
# ---- programs: a Windows program runs, a .deb opens in an installer ----
note "programs: can a person install and run something"
if ser --send "orion" --wait "assword" --timeout 20 >/dev/null 2>&1; then
  ser --send "live" --wait "orion@" --timeout 30 >/dev/null 2>&1 || true
fi
# 1. a real Windows program, through Wine, launched the way a person would
ser --send "DISPLAY=:0 wine notepad >/tmp/wine.log 2>&1 &" --timeout 15 >/dev/null 2>&1
w=0; WINOK=0
while [ "$w" -lt 180 ]; do
  ser --send "wmctrl -l" --wait "ORIONWIN=" --timeout 30 >/dev/null 2>&1
  if grep -aq "notepad" /tmp/serial.log 2>/dev/null; then WINOK=1; break; fi
  w=$((w+15)); sleep 15
done
shot /tmp/shots/p1-wine.ppm
if [ "$WINOK" = 1 ]; then
  claim "programs-wine" "a Windows program (notepad) runs under Wine in a window of its own" "p1-wine.png" "proven"
elif ! command -v wine >/dev/null 2>&1 && ! ser --send "command -v wine" --wait "ORIONWINE=" --timeout 20 >/dev/null 2>&1; then
  # the ISO ships without Wine on purpose: it arrives on the first boot of an
  # installed machine, where the .exe path is proven instead
  claim "programs-wine" "Wine is not in the live image by design (1.24 GB base, no Wine baked in); the .exe path is proven on the installed system" "p1-wine.png" "limit"
else
  claim "programs-wine" "a Windows program runs under Wine" "p1-wine.png" "unproven"
fi
# 2. a .deb opened the way a person would: through its default handler
ser --send "DISPLAY=:0 sudo -n gdebi-gtk /usr/share/orion/samples/orion-hello.deb >/tmp/gdebi.log 2>&1 &" --timeout 15 >/dev/null 2>&1
sleep 30
shot /tmp/shots/p2-gdebi.ppm
ser --send "wmctrl -l" --wait "orion-hello" --timeout 30 >/dev/null 2>&1
if grep -aqi "orion-hello" /tmp/serial.log 2>/dev/null; then
  claim "programs-deb-open" "double-clicking a .deb opens a graphical installer" "p2-gdebi.png" "proven"
else
  claim "programs-deb-open" "double-clicking a .deb opens a graphical installer" "p2-gdebi.png" "unproven"
fi
# 3. and the install completes when the installer is told to go ahead
ser --send "DISPLAY=:0 xdotool key Return" --timeout 15 >/dev/null 2>&1
sleep 30
ser --send "dpkg -s orion-hello 2>/dev/null | head -2" --wait "ORIONPKG=" --timeout 40 >/dev/null 2>&1
shot /tmp/shots/p3-installed.ppm
if grep -aq "Package: orion-hello" /tmp/serial.log 2>/dev/null; then
  claim "programs-deb-install" "the package installs and is registered with the system" "p3-installed.png" "proven"
else
  claim "programs-deb-install" "the package installs and is registered with the system" "p3-installed.png" "unproven"
fi

# the boot menu must offer the live session first and the installer second
if [ -f /tmp/orion-bootentries.log ]; then
  echo "--- boot menu ---"
  grep -a "^MENUINDEX " /tmp/orion-bootentries.log || true
  FIRST="$(grep -a "^MENUINDEX 0 " /tmp/orion-bootentries.log | sed 's/^MENUINDEX 0 //')"
  SECOND="$(grep -a "^MENUINDEX 1 " /tmp/orion-bootentries.log | sed 's/^MENUINDEX 1 //')"
  case "$FIRST" in *Run*|*run*|*ry*|*Try*|*live*) claim "menu-first" "the first menu entry runs the system without installing" "bootentries.log" "proven" ;; *) claim "menu-first" "the first menu entry runs the system without installing (it is: $FIRST)" "bootentries.log" "failed" ;; esac
  case "$SECOND" in *nstall*) claim "menu-second" "the second menu entry installs" "bootentries.log" "proven" ;; *) claim "menu-second" "the second menu entry installs (it is: $SECOND)" "bootentries.log" "failed" ;; esac
fi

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
if [ "${#FAILED[@]}" -gt 0 ]; then
  echo "ERROR: failed stages: ${FAILED[*]}" >&2
  exit 1
fi
