#!/bin/bash
# Install ORION to a disk in QEMU, boot the installed system, and prove the kernel
# rules on it: the kernel is held, the automatic updater is gone, and a kernel
# installed by hand leaves the previous one in the boot menu and bootable.
#
# Everything here runs under software emulation (no KVM), so it is slow. Every
# stage is guarded and screenshotted; the run reports what it managed to prove and
# what it did not, and exits non-zero only if a proof stage actually failed.
#
# The installed system has no serial shell on a normal boot. That is the point of
# the kernel-argument gate, and this test has to work around it the honest way:
# boot the live system once, add the argument to the installed system's boot
# configuration, and only then does the serial console exist.
#
# usage: install-test.sh [iso] [outdir]
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${2:-$HERE/../screenshots}"
WORK=/tmp/orion-install
SHOTS=$WORK/shots
DISK=$WORK/disk.qcow2
LOG1=$WORK/serial-install.log
# Stage selection. The full run is the release gate; a run that only needs the tail
# should not pay for the middle. Run 48455452859 hit the step's own cap at stage 4h, so
# stages 5 to 8 never ran - and a row that is never reached reads as covered. With
# ORION_STAGES=tail this script installs, boots the installed system once, enables its
# serial console, and then goes straight to the kernel stages on that same disk. The
# stages it did not run are written into the table as not run, so the table is never
# silently short.
#
# ORION_STAGES=split is the second disk size. The release-gate run installs onto a 24 GB
# disk, and by the sizing rule a disk that small gets one partition: the split-layout row
# proves the layout the rule asks for and says in its own sentence that a base write
# would reach the changes there. This mode is the other half - ORION_DISK=64G, where the
# rule does make a data partition - and it proves the two things a partition is for: the
# changes are on a device of their own, and they are still there after a reboot.
STAGES="${ORION_STAGES:-all}"
case "$STAGES" in all|tail|kernel|split|launch) ;; *)
  echo "ERROR: ORION_STAGES=$STAGES is not a mode this script has (all, tail, kernel, split, launch)" >&2; exit 2 ;;
esac
# A kernel-stages run needs the machine, not the programs. It installs the system,
# then tells the first boot to bring the desktop up and install nothing, so the kernel
# stages are not queued behind twenty-two downloads. Every row it produces carries
# MODE_NOTE, so no kernel row can ever be quoted as proof that a full first boot worked.
SKIP_FB_APPS=0
MODE_NOTE=""
if [ "$STAGES" = "kernel" ]; then
  SKIP_FB_APPS=1
  MODE_NOTE=" [kernel-stages run: the first boot was started with program installs skipped, so this row says nothing about a full first boot]"
fi
# A launch-stages run is about one question: does a program with a Linux build open a window on
# the installed system. On the last full disc the answer was unmeasurable because the proof sat
# behind twenty-seven installs and the list stalled on android-studio with seven still to go - not
# a launch failure, a proof held hostage by an install list. So this mode asks the first boot for
# the fewest programs that can answer it and nothing else, and no row it produces speaks for the
# full list.
ONLY_FB_APPS=""
if [ "$STAGES" = "launch" ]; then
  ONLY_FB_APPS="${ORION_LAUNCH_APPS:-vlc,firefox}"
  MODE_NOTE=" [launch-stages run: the first boot was asked for ${ONLY_FB_APPS} only, so no row here speaks for the full install list]"
fi

CURLOG=$WORK/serial-boot1.log
mkdir -p "$OUT" "$WORK" "$SHOTS"
rm -f "$LOG1" "$WORK"/serial-boot*.log "$WORK"/ser*.sock "$WORK"/qmon*
: > "$LOG1"; : > "$CURLOG"

# The installer needs about twenty-five minutes under emulation to finish a real
# install: the run of 447c5a9 was still at "remove-live-packages..." at eighteen
# minutes, which is the last thing live-installer does. Twenty minutes marked a
# finished install as unfinished, so the window is back to forty-five.
# Forty-five minutes was too close to the real time: one run finished at 2580s and
# the next was still installing when the window closed, which turned a claim that
# had just been proven into an unproven one. The window is patience, not a
# product claim, so it is 55 minutes and the claim still names how long it took.
INSTALL_TIMEOUT="${INSTALL_TIMEOUT:-5400}"
BOOT_TIMEOUT_SET="${BOOT_TIMEOUT:+set}"
BOOT_TIMEOUT="${BOOT_TIMEOUT:-900}"
STEP_TIMEOUT="${STEP_TIMEOUT:-300}"
# The cap was 8400s (140 minutes) and it, not the work, ended three runs in a row:
# each one stopped mid-install, which cannot be told apart from a hang. It is now
# 13200s (220 minutes) with the install phase itself allowed 90 minutes, so one run
# can actually finish and answer whether the install works. It still ends at a phase
# boundary and prints the table, well inside the workflow's step timeout.
# A run killed by the workflow leaves no readable log at all - that is what happened
# to the cancelled run - so this cap is not about saving time, it is about making
# sure the run ends in a state where its own evidence can still be read.
# 13200, not 9600: the comment above is what the number is meant to be, and the code said
# 9600 - a cap nobody chose, 60 minutes under the 220 the workflow's own comment promises.
# The first run that goes past 160 minutes is the one that would have found it by being cut
# off mid-install and reported as a hang. No run has needed more than 124 minutes yet.
MAX_TOTAL="${MAX_TOTAL:-13200}"
START_TS=$(date +%s)
# THE CAP MUST NOT DEPEND ON REACHING A PHASE BOUNDARY. total_guard below is called between phases, and a phase that
# hangs never reaches one: measured 2026-12-25, run 51702169927 sat in this script from 02:56:40Z past 07:08 - more
# than half an hour past MAX_TOTAL - because the later phases are chains of bounded waits that each reset. The same
# number is enforced here from wall clock: the script re-executes itself under `timeout`, and the parent prints why
# when it ends. A background watchdog was tried first and is wrong: a sleeping child that inherits the step's pipe
# keeps it open after the script has gone, so `$(...)` around this script hangs for as long as the child lives.
if [ -z "${ORION_TOTAL_WRAPPED:-}" ] && [ "${ORION_TOTAL_WATCHDOG:-1}" = 1 ]; then
  ORION_TOTAL_WRAPPED=1 timeout --signal=TERM --kill-after=60 "$MAX_TOTAL" bash "$0" "$@"; _rc=$?
  if [ "$_rc" = 124 ] || [ "$_rc" = 137 ]; then
    echo "PHASE_TOTAL_CAP reached ${MAX_TOTAL}s (wall clock, not a phase boundary) - ending here so the log stays readable"
  fi
  exit "$_rc"
fi
# What the machine was doing when the cap ended the run. A cap that exits with only
# "reached the cap" is the most expensive kind of failure there is: it cannot be told
# apart from a hang, and the next run repeats it. So the cap leaves evidence: a frame,
# the host's busiest processes, the guest's own process list if it still answers, the
# disk, and the last stage that was announced.
evidence(){
  local tag="$1"
  echo "CAP_EVIDENCE $tag: frame, host processes, guest processes, disk"
  shot2 "$SHOTS/99-cap-${tag}.ppm" 2>/dev/null || true
  echo "CAP_FRAME=[$SHOTS/99-cap-${tag}.png]"
  echo "CAP_LAST_PHASE=[${LAST_PHASE:-none}]"
  echo "CAP_HOST_PS=[$(ps -eo pid,etime,pcpu,pmem,comm --sort=-pcpu 2>/dev/null | head -10 | tr '\n' '|')]"
  echo "CAP_QEMU=[$(pgrep -af qemu-system 2>/dev/null | head -2 | tr '\n' '|' | tail -c 400)]"
  if [ -n "$Q" ] && kill -0 "$Q" 2>/dev/null; then
    echo "CAP_GUEST=[$(ser --send "S=CAPPS; echo CAPPS_BEGIN; ps aux --sort=-pcpu | head -12; echo \${S}_END" \
        --wait CAPPS_END --timeout 40 2>/dev/null | tr '\n' '|' | tail -c 1400)]"
  else
    echo "CAP_GUEST=[no qemu running]"
  fi
  echo "CAP_DISK=[$(ls -l "$DISK" 2>/dev/null | tr -s ' ')]"
  echo "CAP_SHOTS=[$(ls -1 "$SHOTS" 2>/dev/null | tail -6 | tr '\n' ' ')]"
}

cap_evidence(){ evidence "cap-$(date -u +%H%M%S)"; }

total_guard(){ # call at every phase boundary: exits when the run has outlived its cap
  local now elapsed
  now=$(date +%s); elapsed=$((now - START_TS))
  if [ "$elapsed" -ge "$MAX_TOTAL" ]; then
    echo "PHASE_TOTAL_CAP reached ${elapsed}s of ${MAX_TOTAL}s - ending here so the log stays readable"
    cap_evidence
    convert_shots 2>/dev/null || true
    exit 1
  fi
}

# The accelerator, named rather than left to qemu's default. A hosted runner has no writable
# /dev/kvm, so this machine runs under TCG, which is 10 to 30 times slower - and the old line said
# "kvm: no" without saying what it did instead, so a slow install and a broken one read the same.
# thread=multi gives TCG one host thread per vCPU, which is the difference between an install that
# nearly fits a budget and one that does not.
ACCEL="tcg"; CPU="max"
if python3 "$HERE/kvm-ready.py"; then ACCEL="kvm"; CPU="host"; fi
KVM="-accel $ACCEL -cpu $CPU"
echo "install test: $ISO (accel: $ACCEL, cpu: $CPU, started $(date -u +%H:%M:%SZ))"
# Every wait in this script was measured on a machine with KVM. Under TCG the same work takes 10 to
# 30 times as long, so a wait that expires reports a failure that belongs to the harness and not to
# the image: run 49796404088's installed-boot claim failed at 913 s, which is the 900 s window plus
# its eight-second frame, on an install that had just taken 3540 s to write the disk. The windows
# scale with the accelerator and the log says so, so a timeout under TCG is not read as a defect.
if [ "$ACCEL" = "tcg" ]; then
  if [ -z "${BOOT_TIMEOUT_SET:-}" ]; then BOOT_TIMEOUT=3600; fi
  echo "install test: TCG, so the installed-boot window is ${BOOT_TIMEOUT}s (it is 900s under KVM)"
fi
# The disk is sized from what the install actually needs, measured, plus headroom:
#   4.8 GB  the installer's own write (run 48227255618, 4,790,251,520 bytes)
#   3.0 GB  the twenty programs the first boot installs
#   0.5 GB  a second kernel and its initramfs
#  12.0 GB  headroom, so a program that grows and a kernel that is bigger both fit
# 12G was not enough: run 48227255618 filled it during the first boot and the kernel
# update after it could not write its initramfs, leaving the package half-configured.
# 24G is that arithmetic with room to spare, and the stage before the kernel update now
# refuses to start on less than 2500 MB free and says how much there is.
# ORION_DISK is the size of the disk the machine is installed onto. It is the small case on
# purpose: the sizing rule gives a disk under 28 GB no data partition, which is a real machine
# shape and has to be proved as one. 64G is the other shape (ORION_STAGES=split), where the
# rule makes a data partition.
#
# 27G, not 24G. The arithmetic above assumed the first boot installs 3.0 GB of programs; on
# run 49930912399 the installed disk had 1,603 MB free when stage 5 reached the kernel update,
# which needs about 2,500 MB, so the update was "not attempted" and whichnew, whichold and
# previous-kernel fell over behind it. The programs are what grew - twenty-six of them now,
# including android-studio, flutter, netbeans and office2010 - not the kernel. 27G is the
# largest disk the sizing rule still treats as one partition, and it leaves about 4.6 GB free
# at the same point: one kernel update, its initramfs, and headroom, without changing which
# machine shape this gate proves.
qemu-img create -f qcow2 "$DISK" "${ORION_DISK:-27G}" >/dev/null || exit 1
echo "install test: disk ${ORION_DISK:-27G}"

Q=""
# A frame is written as a PNG the moment it is taken, by whichever monitor took it.
# It used to be that only shot2() did that, while shot() left the .ppm for a batch
# conversion at the end of the run, so every installer stage claimed a picture that
# did not exist yet and read "unproven (no file at ...)" even when the frame was
# there and showed the installer (run 48059097654: install-13-confirm.png was
# 18,121 colours on disk, and the table still called it missing).
shot_png(){
  case "$1" in
    *.ppm) python3 - "$1" "$OUT" >/dev/null 2>&1 <<'PY3' || true
import os, sys
from PIL import Image
src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
Image.open(src).convert("RGB").save(
    os.path.join(out, "install-%s.png" % os.path.basename(src)[:-4]))
PY3
    ;;
  esac
}
shot(){ python3 "$HERE/qmon-shot.py" "$WORK/qmon" "$1" >/dev/null 2>&1 || true; shot_png "$1"; }
shot2(){
  python3 "$HERE/qmon-shot.py" "$WORK/qmon2" "$1" >/dev/null 2>&1 || true
  # the PNG is written next to the frame as it is taken, so a claim made right after
  # can see the picture it names.
  shot_png "$1"
}
stopq(){ [ -n "$Q" ] && kill "$Q" 2>/dev/null; sleep 2; Q=""; }
# How many distinct colours a frame has. A screen with a desktop on it has thousands; a
# firmware screen has a handful, and run 48720017785's 32-no-network.png is 1,020,463
# black pixels and 3,537 grey ones - the SeaBIOS screen. A row that says a person saw a
# desktop has to be judged on the picture, not on the window list beside it.
frame_colours(){
  # -1 means "could not count", and it is not the same fact as 0. Every run up to build 181
  # called this on "$SHOTS/32-no-network.png", a file that never exists - the captures are
  # .ppm here and become install-*.png only when convert_shots runs - so the counter threw,
  # the throw printed 0, and 0 was read as "the frame shows nothing". Build 181's
  # firstboot-usable went red on a frame with 19,341 colours in it. A counter that cannot
  # count has to say so, not answer zero.
  if [ ! -f "$1" ]; then echo -1; return 0; fi
  python3 - "$1" <<'PYFC' 2>/dev/null || echo -1
import sys
from PIL import Image
try:
    im = Image.open(sys.argv[1]).convert("RGB")
    cols = im.getcolors(maxcolors=1000000)
    # None means "more distinct colours than the cap", which is content by any measure.
    print(len(cols) if cols is not None else 1000000)
except Exception:
    print(-1)
PYFC
}
cleanup(){ stopq; }
trap cleanup EXIT

# The automatic install entry is a kernel, an initrd and an append line. Booting those three
# is the boot the menu entry performs, without a menu to navigate. Selecting it with arrow
# presses was wrong twice (50933423318 and 50946863610): the bar was read one row below where the
# log said it was, so the guided entry booted instead - and that entry asks its questions on the
# screen and used to say nothing on the serial, so the stage read "the installer never started"
# while the installer's language question sat in its own frame. A stage that presses no keys
# cannot drift when the menu changes. The ISO stays attached: the append line's preseed lives on
# it at /cdrom/install/preseed-auto.cfg.
INSTALL_APPEND="auto=true priority=critical preseed/file=/cdrom/install/preseed-auto.cfg console=ttyS0,115200 --- quiet"
unpack_installer(){
  local k="$WORK/installer/vmlinuz" i="$WORK/installer/initrd.gz"
  [ -s "$k" ] && [ -s "$i" ] && return 0
  mkdir -p "$WORK/installer"
  # e, not x: the ISO keeps these at install/vmlinuz and install/initrd.gz, and x would
  # recreate that directory under the output dir while the boot below names the flat paths.
  7z e -y -o"$WORK/installer" "$ISO" install/vmlinuz install/initrd.gz >/dev/null 2>&1 || return 1
  [ -s "$k" ] && [ -s "$i" ]
}
start_install_vm(){
  rm -f "$WORK/ser.sock" "$WORK/qmon"
  qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
    -cdrom "$ISO" -drive file="$DISK",if=virtio,format=qcow2 \
    -kernel "$WORK/installer/vmlinuz" -initrd "$WORK/installer/initrd.gz" -append "$INSTALL_APPEND" \
    -vga std -display none -nic user,model=virtio-net-pci \
    -monitor "unix:$WORK/qmon,server,nowait" \
    -chardev "socket,id=ser0,path=$WORK/ser.sock,server=on,wait=off,logfile=$LOG1" \
    -serial chardev:ser0 -no-reboot &
  Q=$!
}

# boot the live ISO with the installed disk attached (used to edit the installed
# system's boot configuration, since it has no serial shell of its own yet)
start_live_edit_vm(){
  rm -f "$WORK/ser3.sock" "$WORK/qmon3"
  qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
    -cdrom "$ISO" -drive file="$DISK",if=virtio,format=qcow2 -boot d \
    -vga std -display none -nic none \
    -monitor "unix:$WORK/qmon3,server,nowait" \
    -chardev "socket,id=ser3,path=$WORK/ser3.sock,server=on,wait=off,logfile=$CURLOG" \
    -serial chardev:ser3 -no-reboot &
  Q=$!
}

start_installed_vm(){
  # NIC_OVERRIDE lets a stage boot the same disk with no network at all, which is
  # the only way to see what a person with no connection gets on the first boot.
  local nic="${NIC_OVERRIDE:--nic user,model=virtio-net-pci}"
  rm -f "$WORK/ser2.sock" "$WORK/qmon2"
  qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
    -drive file="$DISK",if=virtio,format=qcow2 -boot c \
    -vga std -display none $nic \
    -monitor "unix:$WORK/qmon2,server,nowait" \
    -chardev "socket,id=ser1,path=$WORK/ser2.sock,server=on,wait=off,logfile=$CURLOG" \
    -serial chardev:ser1 -no-reboot &
  Q=$!
}

menu_index(){
  # the hook writes the order the boot menu actually shows
  local f=/tmp/orion-bootentries.log
  # A stage run takes an ISO from an earlier run and never runs the build, so that hook
  # log does not exist - and run 48490881526 then stopped at stage 1 with "no menu index
  # at all" and measured no kernel row at all. The menu comes from isolinux/isolinux.cfg
  # inside the ISO, so read the order out of the ISO with the hook's own parser.
  if [ ! -s "$f" ] && [ -n "${ISO:-}" ] && [ -f "$ISO" ]; then
    echo "boot menu: no build hook log in this run, so the order was read out of the ISO" >&2
    python3 "$HERE/menu-index.py" "$ISO" > "$f" 2>/dev/null || :
    [ -s "$f" ] && echo "# read from $ISO by menu-index.py, not written by the build hook" >> "$f"
  fi
  [ -s "$f" ] || { echo -1; return; }
  # match on what the entry does, not on a label that has been reworded twice:
  # "Install ORION (erases disk 1 - type orion)" is the automatic one
  awk '/^MENUINDEX /{i=$2; $1=""; $2=""; sub(/^  /,""); if (tolower($0) ~ /install/ && tolower($0) ~ /automatic|erases/) {print i; found=1; exit}} END{if(!found) print -1}' "$f"
}

_probe(){
  local sock="$1"; shift
  python3 "$HERE/serial-run.py" "$sock" "$CURLOG" "$@"
  local rc=$?
  # rc 2 is "could not connect at all". If the machine is also gone, that is not a product
  # result: it is the end of what this run can measure, and it says so once.
  if [ "$rc" = 2 ] && [ -n "${Q:-}" ] && ! kill -0 "$Q" 2>/dev/null && [ -z "${MACHINE_LOST_AFTER:-}" ]; then
    MACHINE_LOST_AFTER="${LAST_STAGE:-before any row}"
    echo "ERROR: the machine is gone at ${SECONDS}s, after row ${MACHINE_LOST_AFTER}: every row after this one is not a measurement" >&2
  fi
  return $rc
}
ser(){ _probe "$WORK/ser2.sock" "$@"; }
serlive(){ _probe "$WORK/ser3.sock" "$@"; }

# The live medium logs itself in on ttyS0 now (cd8558c), so waiting for a password prompt is
# waiting for something that will never come. Stage 2b waited exactly that way and failed in run
# 48997371410 with "could not log in to the live system over serial" while its own log showed a
# working "orion@orion:~$" - the console was fine and the assumption was stale. A shell is the
# thing both routes are trying to reach, so a shell is what is waited for; the password route
# stays for an image that asks for one.
live_login(){
  if serlive --until "login:" --wait "orion@" --timeout 300 >/dev/null 2>&1; then
    echo "the live console logged itself in (autologin), no password needed"
    return 0
  fi
  if serlive --send "orion" --wait "assword" --timeout 120 >/dev/null 2>&1; then
    serlive --send "live" --wait "orion@" --timeout 60 >/dev/null 2>&1 || true
    return 0
  fi
  return 1
}

# the serial console has to be a shell before anything can be typed into it
wait_shell(){
  local i
  for i in $(seq 1 20); do
    if ser --send "" --wait "orion@" --timeout 25 >/dev/null 2>&1; then return 0; fi
    sleep 5
  done
  echo "WARN: no shell on the serial console"
  return 1
}

# run a root step on the installed system: the script goes over the serial line
# base64-encoded, so nothing in it needs quoting on the way in
# A command typed into a console that is still printing is a command the shell never
# sees: stage 4b timed out at 300 seconds on run 447c5a9 while the boot's own self-test
# was still writing to that console. Wait for the output to stop before typing.
wait_quiet(){
  local last=-1 stable=0 i sz
  for i in $(seq 1 90); do
    sz=$(stat -c%s "$CURLOG" 2>/dev/null || echo 0)
    if [ "$sz" = "$last" ]; then stable=$((stable+1)); else stable=0; last=$sz; fi
    [ "$stable" -ge 3 ] && return 0
    sleep 1
  done
  return 1
}
# A HEARTBEAT THAT CARRIES THE WAIT, NOT JUST THE PULSE. The install loop has kept the heartbeat
# moving since run 51758972651's install step was stopped at "the heartbeat stopped 1205s ago"; stage
# 2b never got the same treatment, and it is the quietest place in this script - the live VM's boot,
# two login routes, the edit and the power-off are all silent, and together they can outrun the 20
# minute heartbeat bound the step declares. Measured 2026-12-27: runs 51809977668 and 52096723858
# both stopped in this stage at elapsed 4575 and 4691, two days apart.
# A bare "alive" would be worse than silence: a stage that is stuck and a stage that is working would
# read the same. So each fire names the wait it is inside and how much of that wait's own bound has
# gone, and a wait that runs past its bound says so rather than going quiet.
wait_begin(){
  # a wait inside a wait would clobber the flag and the pid, so the outer one ends first
  [ -n "${WAIT_PID:-}" ] && wait_end
  WAIT_LABEL="$1"; WAIT_BOUND="$2"
  WAIT_CTX="${3:-${LAST_STAGE:-stage}}"
  WAIT_T0=$(date +%s)
  WAIT_TICK=$(( WAIT_BOUND / 4 )); [ "$WAIT_TICK" -lt 20 ] && WAIT_TICK=20
  WAIT_STOP="$WORK/.wait-stop"; rm -f "$WAIT_STOP"   # absent means keep beating; wait_end creates it
  (
    while [ ! -e "$WAIT_STOP" ]; do
      sleep "$WAIT_TICK"
      [ -e "$WAIT_STOP" ] && break
      _now=$(( $(date +%s) - WAIT_T0 ))
      if [ "$_now" -gt "$WAIT_BOUND" ]; then
        LAST_PHASE="${WAIT_CTX}: ${WAIT_LABEL}, ${_now}s - PAST ITS OWN ${WAIT_BOUND}s BOUND"
      else
        LAST_PHASE="${WAIT_CTX}: ${WAIT_LABEL}, ${_now}s of ${WAIT_BOUND}s"
      fi
      stage_write 2>/dev/null || true
      heartbeat_push 2>/dev/null || true
    done
  ) &
  WAIT_PID=$!
}
wait_end(){
  [ -n "${WAIT_STOP:-}" ] && : > "$WAIT_STOP"
  [ -n "${WAIT_PID:-}" ] && kill "$WAIT_PID" 2>/dev/null
  wait "$WAIT_PID" 2>/dev/null
  WAIT_PID=""
}


run_step(){
  # The script is typed into the console, so it has to be proved to have arrived
  # byte for byte before it is allowed to run: a base64 payload that lost a
  # character decodes into a script that does something else and still exits 0.
  #
  # One long line does not survive the trip. Run 48028503317 lost a character inside
  # a single 800-byte command on ten different payloads, so ten stages printed a
  # failure that was really "never arrived", and that reads as a broken product. The
  # payload now goes in short pieces, appended one at a time, and the guest's own
  # hash is still what decides whether it runs.
  local name="$1" tmo="$2" src b64 want try k piece
  STEP_ARRIVED=0
  STEP_WHY=""
  # A machine that is not there is not a payload that arrived wrong. Without this,
  # a dead console burns five attempts of sixty-second connect timeouts and then
  # reports "never arrived intact", which reads as a transport bug in the product.
  if ! ser --send "" --timeout 3 --connect-timeout 10 >/dev/null 2>&1; then
    echo "ERROR: nothing is listening on $WORK/ser2.sock; $name cannot be sent at all"
    return 1
  fi
  src="$(cat)"
  want="$(printf '%s' "$src" | sha256sum | cut -d' ' -f1)"
  b64="$(printf '%s' "$src" | base64 -w0)"
  for try in 1 2 3 4 5; do
    wait_quiet || echo "WARN: the console never went quiet; typing anyway"
    ser --send "rm -f /tmp/$name.b64" --timeout 30 >/dev/null 2>&1 || true
    k=0
    while [ "$k" -lt "${#b64}" ]; do
      piece="${b64:$k:240}"
      ser --send "printf '%s' $piece >> /tmp/$name.b64" \
          --pace 16 --pace-delay 0.03 --timeout 30 >/dev/null 2>&1 || true
      k=$((k + 240))
    done
    if ser --send "base64 -d /tmp/$name.b64 > /tmp/$name.sh" \
           --send "sha256sum /tmp/$name.sh" \
           --wait "$want" --timeout 180; then
      STEP_ARRIVED=1
      break
    fi
    echo "WARN: /tmp/$name.sh did not arrive intact (attempt $try of 5); sending it again"
  done
  # The guest printing the sha256 of the decoded file IS the proof it arrived: that hash
  # is computed by the machine that will run the script, from the file it will run, and
  # the wait string cannot be satisfied by the echo of the command (serial-run.py refuses
  # that shape outright). This used to be re-checked by grepping $CURLOG, which the
  # hypervisor writes and buffers: run 886f7ee's whichnew printed its hash, the grep read
  # the file before the flush, and the row said "never arrived intact" about a script that
  # had arrived. That one false red emptied RUN_NEW and took whichold and previous-kernel
  # red with it - three rows of my defect wearing the product's name.
  if [ "$STEP_ARRIVED" != 1 ]; then
    STEP_WHY="its script never reached the guest intact after five tries"
    echo "ERROR: /tmp/$name.sh never arrived intact; not running it"
    return 1
  fi
  grep -q "$want" "$CURLOG" 2>/dev/null || \
    echo "NOTE: $name arrived (the guest printed its sha256) but $CURLOG had not kept the line yet"
  local before_sz
  before_sz=$(stat -c%s "$CURLOG" 2>/dev/null || echo 0)
  # THE WAIT FOR A GUEST STEP IS THE LONGEST SILENT STRETCH IN THIS SCRIPT, and it is silent by
  # construction: the guest is doing the work and the host is only listening. Every stage that runs
  # a long guest step inherits it - the first boot's Wine wait alone is 1800s against a 1200s
  # heartbeat bound. Naming the step and its bound while it runs is one fix for all of them.
  wait_begin "waiting for the guest step ${name} to finish" "$tmo"
  ser --send "echo orion | sudo -S sh /tmp/$name.sh" --wait "ORIONSTEP_$name" --timeout "$tmo"
  local rc=$?
  wait_end
  # A full disk fails everything downstream in a different way each time, and the
  # only trace is one line inside a package manager's output. Name it here.
  if tail -c +$((before_sz + 1)) "$CURLOG" 2>/dev/null | grep -q 'No space left on device'; then
    echo "STEP_DISK_FULL $name: the installed system ran out of disk space during this step"
  fi
  # A step that never answered is the shape a hang takes here, and "no ORIONSTEP_x after
  # N seconds" on its own says nothing about what the machine was doing. Leave the same
  # evidence the cap leaves, named for the step.
  if [ "$rc" -ne 0 ]; then
    echo "STEP_TIMEOUT $name: no ORIONSTEP_$name within ${tmo}s (rc=$rc)"
    evidence "step-$name"
  fi
  return "$rc"
}

FAILED=()
UNPROVEN=()
CANNOT_RUN=()
NAPPL=()
# Blocked: the check has a subject and the machine could show it, but the piece of the product it
# needs is not built. Named in the summary every run until it is.
BLOCKED=()
# Frames that came back as one flat colour. These are failures of the capture path,
# not results about the stage, and the summary names them separately.
CAPTURE_BLANK=()
PROOF=()
# Which row was being measured when the machine stopped answering, and which row was the last
# one out. The boot test had a defect where a stopped machine was reported as a product failure;
# this script does not, but nothing here said out loud that the machine had gone, so a stage that
# lost its guest mid-way could still read as a stage that was measured and failed.
LAST_STAGE=""
# A watchdog outside this script can only say "the step was silent". This file is how it says WHICH stage
# was silent: the script writes its current phase and stage here on every boundary, and tools/ci/no-silence.sh
# reads the last line when it fires. A watchdog that names the stage turns five hours of nothing into one
# readable sentence. Unset means the old behaviour, so nothing that does not set it changes.
STAGE_FILE="${ORION_STAGE_FILE:-}"
# The repository is the only surface readable WHILE this runs: the run's log is not retrievable until the job
# ends (the API answers BlobNotFound), so a heartbeat printed here is invisible for the window that matters.
# This pushes one small file to a branch nothing watches, every five minutes, and never fails the install.
# The rows this run has made so far, kept in a file the heartbeat carries with it. A cancelled
# run used to leave nothing at all: run 51628851517 was cancelled four hours in and its artifact
# and its log were both gone, so the stages it had already measured went with it. The rows are
# small, they are the thing a reader needs, and they now travel to the heartbeat branch as they
# are made - so a run that is stopped still says what it proved.
ROWS_TMP="${ORION_ROWS_TMP:-/tmp/orion-install-rows.txt}"
rows_write(){
  [ "${#PROOF[@]}" -gt 0 ] || return 0
  printf '%s\n' "${PROOF[@]}" > "$ROWS_TMP" 2>/dev/null || true
}
heartbeat_push(){
  [ -n "${ORION_HEARTBEAT:-}" ] || return 0
  rows_write
  bash "$(cd "$(dirname "$0")" && pwd)/../tools/ci/heartbeat-push.sh" \
    --phase "${LAST_PHASE:-none}" --stage "${LAST_STAGE:-none}" --elapsed "$(( $(date +%s) - START_TS ))" \
    --rows-file "$ROWS_TMP" --log-file "${CURLOG:-}" --step-log "${ORION_STEP_LOG:-}" >/dev/null 2>&1 || true
}
stage_write(){
  [ -n "$STAGE_FILE" ] || return 0
  { printf '%s phase=%s stage=%s elapsed=%ss\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${LAST_PHASE:-none}" "${LAST_STAGE:-none}" "$(( $(date +%s) - START_TS ))"; } >> "$STAGE_FILE" 2>/dev/null || true
  beat_life
}

# A BEAT FROM ITS OWN CLOCK, BECAUSE A BEAT THE FOREGROUND OWNS STOPS WHEN THE FOREGROUND STOPS.
# Measured 2026-12-27 on run 52122780460: step 74 ran 4368s and its last heartbeat was at elapsed 675s.
# The install loop pushes on paper every 300s, and for the remaining 62 minutes the phase line went on
# saying "installing" from an hour earlier, so the step's death could not be placed anywhere inside it -
# the run was red and unreadable at the same time. A push the loop makes is a push the loop can stop
# making, and the one thing a reader needs is the beat that outlives the loop.
#
# So the beat runs in its own subshell, on its own clock, and reads what it reports from files the
# foreground keeps current (a subshell cannot see the parent's variables change after the fork):
#   .beat-phase  the phase the script last recorded
#   .beat-life   the epoch of the last time the script did anything measurable
#   .beat-bound  "<seconds>|<label>" the wait this beat is counting against
# Every fire says: still in <label>, N of <bound> seconds, last sign of life X seconds ago. A beat that
# says "last sign of life 900s ago" is the sentence this run could not produce.
beat_life(){
  LIFE_TS=$(date +%s)
  [ -n "${WORK:-}" ] || return 0
  printf '%s\n' "${LAST_PHASE:-none}" > "$WORK/.beat-phase" 2>/dev/null || true
  printf '%s\n' "$LIFE_TS" > "$WORK/.beat-life" 2>/dev/null || true
  return 0
}
beat_bound(){ # <seconds> <label>
  [ -n "${WORK:-}" ] || return 0
  # Three fields: the ceiling, the label, and WHEN THIS STAGE STARTED. Without the third the beat
  # can only print the script's age, and on run 52542612970 it printed it against this label's
  # ceiling: "the first boot of the installed system: 8104s of 5400s" about a first boot that had
  # just begun. The reader took the natural reading and reported a bound that does bite (the
  # fb_wait/FB_CEIL comparison below) as a label that binds nothing. beat-line.sh keeps the two
  # numbers apart, and is the one place both heartbeats get their arithmetic from.
  printf '%s|%s|%s\n' "${1:-0}" "${2:-stage}" "$(date +%s)" > "$WORK/.beat-bound" 2>/dev/null || true
  return 0
}
beat_push(){
  local bound=0 label=stage start=none phase life now now_epoch out beat
  if [ -r "${WORK:-/nonexistent}/.beat-bound" ]; then
    IFS='|' read -r bound label start < "$WORK/.beat-bound" || true
  fi
  phase=$(cat "${WORK:-/nonexistent}/.beat-phase" 2>/dev/null || echo "${LAST_PHASE:-none}")
  life=$(cat "${WORK:-/nonexistent}/.beat-life" 2>/dev/null || echo "$START_TS")
  now=$(( $(date +%s) - START_TS ))
  now_epoch=$(date +%s)
  rows_write
  beat=$(sh "$HERE/../tools/ci/beat-line.sh" --bound "${bound:-0}" --label "${label:-stage}" \
    --start "${start:-none}" --now "$now_epoch" --script "$now" \
    --life "$(( now_epoch - ${life:-$START_TS} ))" 2>/dev/null) || beat="${label:-stage}: bound ${bound:-0}s, stage start not recorded (script ${now}s)"
  out=$(bash "$(cd "$(dirname "$0")" && pwd)/../tools/ci/heartbeat-push.sh" \
    --phase "${phase} [still in ${beat}]" \
    --stage "${LAST_STAGE:-none}" --elapsed "$now" \
    --rows-file "$ROWS_TMP" --log-file "${CURLOG:-}" 2>&1) || true
  # A PUSH THAT SAID NOTHING IS STILL A RECORD. The push script exits 0 when it cannot reach the branch
  # (no token, no network, a refused write) and prints why; that reason used to go to /dev/null, so a
  # heartbeat that had stopped working looked exactly like a step that had. It goes to the stage file now.
  if [ -n "${out:-}" ]; then
    printf '%s beat=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-240)" \
      >> "${STAGE_FILE:-/dev/null}" 2>/dev/null || true
  fi
  return 0
}
beat_start(){
  [ -n "${ORION_HEARTBEAT:-}" ] || return 0
  [ -n "${BEAT_PID:-}" ] && beat_stop
  BEAT_STOP="$WORK/.beat-stop"; rm -f "$BEAT_STOP"
  # THE SLEEP IS A CHILD OF THE BEAT AND THE BEAT OWNS IT. A bare `sleep 180` inside the subshell is
  # not interruptible: killing the subshell leaves the sleep running, and a `wait` on the dead subshell
  # then sits out the rest of that sleep - measured 2026-12-27 while testing this block, a stop that
  # should take milliseconds blocked for the remaining nine hundred seconds. A stop that can hang the
  # step it was added to make readable is worse than the silence. So the sleep is backgrounded, the
  # subshell waits on it, and a TERM takes the sleep with it.
  (
    _beat_sleep=""
    trap 'kill "$_beat_sleep" 2>/dev/null; exit 0' TERM INT
    while [ ! -e "$BEAT_STOP" ]; do
      sleep "${ORION_BEAT_SECS:-180}" & _beat_sleep=$!
      wait "$_beat_sleep" 2>/dev/null
      [ -e "$BEAT_STOP" ] && break
      beat_push
    done
  ) &
  BEAT_PID=$!
  return 0
}
beat_stop(){
  [ -n "${BEAT_STOP:-}" ] && : > "$BEAT_STOP"
  # No `wait` here, deliberately: the trap in beat_start is what ends the sleep, and waiting on a
  # subshell whose sleep outlived a kill is how a stop becomes a hang.
  [ -n "${BEAT_PID:-}" ] && kill "$BEAT_PID" 2>/dev/null
  BEAT_PID=""
  return 0
}
MACHINE_LOST_AFTER=""
# Set when the image has no newer kernel to install, which takes the whole kernel
# family of checks off the table. It is a verdict, not a pass.
KERNEL_NA=""
KERNEL_NA_WHY=""

# The table is printed by a trap, not only at the end of the file. A run that is
# stopped by its outside timeout still has to say what it proved: on run
# 47931674262 the timeout landed during the last boot stage and the summary that
# the whole report is built from was never written.
SUMMARY_PRINTED=0
na_reasons(){ # reads the rows this run wrote, prints "<row>: <its own reason>; ..." for the n/a rows
  # The rows are "<stage>|<claim>|<artifact>|<state>", and an n/a row's claim carries its reason in
  # parentheses: "... (not applicable: this image ships no Wine, Windows support was none)". This takes
  # the sentence the row itself wrote, so the exit line can never borrow another family's reason.
  local row out=""
  for row in "${PROOF[@]:-}"; do
    [ -n "$row" ] || continue
    case "$row" in
      *"|not-applicable"*)
        out="${out}$(printf '%s' "$row" | python3 -c '
import sys
row = sys.stdin.read()
stage = row.split("|", 1)[0]
claim = row.split("|")[1] if row.count("|") >= 1 else ""
why = ""
for marker in ("(not applicable: ", "(n/a: "):
    if marker in claim:
        why = claim.split(marker, 1)[1]
        if why.endswith(")"):
            why = why[:-1]
        break
print("%s: %s; " % (stage, why or "no reason in the row"))
')"
        ;;
    esac
  done
  printf '%s' "${out%; }"
}

print_summary(){
  [ "$SUMMARY_PRINTED" = 1 ] && return 0
  SUMMARY_PRINTED=1
  echo
  echo "--- install test summary (${SUMMARY_WHY:-ran to the end}, $(date -u +%H:%M:%SZ)) ---"
  # A table with ten stages missing reads as a clean sheet unless it says otherwise.
  # Say which stages this run was asked for, at the top, in the same place every time.
  echo "stages asked for: ${STAGES} (all is the release gate; tail measures the kernel stages on the same disk and names the rest not run)"
  # One line that makes a short test look short, and carries the mode so a count can never be
  # read against the wrong one. A single planned total would be a lie here: the modes ask for
  # different stages, and this script already emits explicit "not run in this mode" rows.
  local _emitted=0 _measured=0 _unmeasured=0 _nappl=0 _blocked=0 _cnr=0 _row _a _b _d
  for _row in "${PROOF[@]:-}"; do
    [ -n "$_row" ] || continue
    _emitted=$((_emitted + 1))
    IFS='|' read -r _a _b _ _d <<< "$_row"
    case "$_d" in
      proven*|failed*|limit*) _measured=$((_measured + 1)) ;;
      not-applicable*) _nappl=$((_nappl + 1)) ;;
      blocked*) _blocked=$((_blocked + 1)) ;;
      # A machine that could not run the row, counted on its own so it can never be read as a harness
      # that could not read an answer.
      could-not-run*) _cnr=$((_cnr + 1)) ;;
      *) _unmeasured=$((_unmeasured + 1)) ;;
    esac
  done
  local _line="STAGES mode=${STAGES} emitted=${_emitted} measured=${_measured} unmeasured=${_unmeasured} could-not-run=${_cnr} not-applicable=${_nappl} blocked=${_blocked}"
  if [ -n "${MACHINE_LOST_AFTER:-}" ]; then
    _line="$_line; the machine stopped answering after ${MACHINE_LOST_AFTER} at ${SECONDS}s"
  else
    _line="$_line; no machine was lost during this run"
  fi
  echo "$_line"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "**${_line}**" >> "$GITHUB_STEP_SUMMARY" || true
  # The same three end-of-install markers the install-finish stage reads. Grepping for
  # only "installation complete" printed "unclear" in the header while the table below
  # said proven, because this installer ends by announcing the reboot instead.
  echo "installer ran to the end: $(grep -qi 'installation complete\|Reboot: Power down\|reboot: Restarting' "${LOG1:-/nonexistent}" 2>/dev/null && echo yes || echo unclear)"
  echo "bytes written to the disk: ${ALLOC:-0}"
  local k_new="${NEWK:-unknown}" k_run="${RUN_NEW:-unknown}" k_old="${RUN_OLD:-unknown}"
  if [ -n "$KERNEL_NA" ]; then k_new="not applicable"; k_run="not applicable"; k_old="not applicable"; fi
  echo "kernel after update: ${k_new}"
  echo "kernel on default boot: ${k_run}"
  echo "kernel after picking the previous entry: ${k_old}"
  echo
  printf '%-18s %-58s %-32s %s\n' "STAGE" "CLAIM" "ARTIFACT" "STATE"
  printf '%-18s %-58s %-32s %s\n' "-----" "-----" "--------" "-----"
  local row st cl ar state
  for row in "${PROOF[@]:-}"; do
    [ -n "$row" ] || continue
    IFS='|' read -r st cl ar state <<< "$row"
    printf '%-18s %-58s %-32s %s\n' "$st" "$cl" "$ar" "$state"
  done
  echo
  if [ "$STAGES" = "tail" ]; then
    # What this run was for, in one line, so nobody has to read a forty-row table to
    # find out whether the kernel question was answered.
    local k="" want row2 a2 d2 got2
    for want in tail-firstboot holdblocks newkernel whichnew whichold; do
      got2=""
      for row2 in "${PROOF[@]:-}"; do
        IFS='|' read -r a2 _ _ d2 <<< "$row2"
        if [ "$a2" = "$want" ]; then got2="$d2"; break; fi
      done
      k="$k $want=${got2:-missing}"
    done
    echo "tail result (the rows this run exists for):$k"
    echo
  fi
  if [ "${#CAPTURE_BLANK[@]}" -gt 0 ]; then
    echo "capture failures (blank frames - the screenshot path, not the stages): ${CAPTURE_BLANK[*]}"
  fi
  if [ "${#FAILED[@]}" -gt 0 ] || [ "${#UNPROVEN[@]}" -gt 0 ]; then
    echo "ERROR: failed: ${FAILED[*]:-none}; unproven: ${UNPROVEN[*]:-none}" >&2
    [ "${#NAPPL[@]}" -gt 0 ] && echo "not applicable on this image: ${NAPPL[*]}" >&2
    [ "${#BLOCKED[@]}" -gt 0 ] && echo "blocked on unbuilt work (not a failure, not a pass): ${BLOCKED[*]}" >&2
  else
    echo "OK: every stage produced its own proof"
    [ "${#NAPPL[@]}" -gt 0 ] && echo "not applicable on this image (no subject for the check, not a pass): ${NAPPL[*]}"
    [ "${#BLOCKED[@]}" -gt 0 ] && echo "blocked on unbuilt work (not a pass): ${BLOCKED[*]}"
  fi
}
# THE BEAT STARTS WHEN THE STAGE STARTS, NOT WHEN SOMETHING INTERESTING HAPPENS. Measured 2026-12-28 on
# run 52194079668: the install step ran 96 minutes and the heartbeat branch never named it once, because
# the beat was started at the `note "installing ..."` line - which runs only after the live system has
# booted and the installer has named itself on the console. The step was stuck in front of that line the
# whole time, so the silence meant two different things and nothing could tell them apart. A beat that
# begins at the first interesting event cannot report that the machine never got there.
#
# So it starts here, with the step's own budget as its bound, and the later beat_bound calls only refine
# the label and the bound for the wait that is running.
beat_bound "${STEP_BUDGET:-7200}" "step 74, the install step"
beat_start
trap '[ -n "${SUMMARY_WHY:-}" ] || SUMMARY_WHY="stopped early"; beat_stop 2>/dev/null || true; convert_shots 2>/dev/null || true; print_summary; cleanup' EXIT
# Every phase boundary prints a line with a timestamp and the elapsed time, and the
# total guard runs here. A stuck run then leaves a last marker behind it that says
# which phase it was in and for how long, instead of a progress bar and no answer.
note(){
  local elapsed; elapsed=$(( $(date +%s) - START_TS ))
  LAST_PHASE="$*"
  echo "PHASE $(date -u +%H:%M:%S) +${elapsed}s :: $*"
  stage_write
  heartbeat_push
  total_guard
}

# A claim only counts when its precondition holds. A check that can pass on an
# empty disk is worse than no check at all: it says ok when nothing happened.
# Every stage records one line here, and the summary is printed from these lines
# instead of being written by hand.
claim(){
  local stage="$1" what="$2" artifact="$3" state="$4" why=""
  LAST_STAGE="$stage"
  stage_write
  # One place, so no row in a kernel-stages run can be read as a full first boot.
  [ -n "${MODE_NOTE:-}" ] && what="$what$MODE_NOTE"
  # The file is the proof. A stage that says "proven" and names a screenshot nobody
  # can open is worse than an honest unproven: run 48002161347 printed
  # "install-30-installed-desktop.png proven" and uploaded an artifact with eight
  # logs and zero pictures. So the claim is checked against the disk here, at the
  # moment it is made, and anything missing becomes UNPROVEN with the reason.
  if [ "$state" = "proven" ] && [ -n "$artifact" ] && [ "$artifact" != "-" ]; then
    local found=""
    for base in "$OUT" "$WORK" "$OUT/../install-logs" "$HERE/../install-logs" "$HERE/.." "."; do
      if [ -s "$base/$artifact" ]; then found="$base/$artifact"; break; fi
    done
    if [ -z "$found" ] && [ "${artifact#install-logs/}" != "$artifact" ] && [ -s "$WORK/${artifact#install-logs/}" ]; then
      found="$WORK/${artifact#install-logs/}"
    fi
    if [ -z "$found" ]; then
      state="unproven"
      why=" (the check could not show its evidence: no file at $artifact)"
    fi
    case "$artifact" in
      *.png)
        # A frame that exists is not a frame that shows anything: run 48028503317
        # called the install stage proven with install-28-install.png, which was 3 KB
        # of one colour, because the installer draws on a text console and the
        # capture came back black. One colour is not a picture of a stage, and it is
        # not a stage result at all - it is the capture that failed, so the claim says
        # so in those words and the summary lists the blank frames by name. A frame
        # that cannot be read at all is a different thing again: that is unmeasured.
        if [ -n "$found" ]; then
          python3 "$HERE/shot-has-content.py" "$found" >/dev/null 2>&1
          local hc=$?
          if [ "$hc" -eq 1 ]; then
            state="unproven"
            why=" (the capture of $artifact came back as one flat colour: the screenshot failed, so this says nothing about the stage itself)"
            CAPTURE_BLANK+=("$stage:$artifact")
          elif [ "$hc" -ne 0 ]; then
            state="unproven"
            why=" ($artifact could not be read, so it is not evidence of anything)"
          fi
        fi
        ;;
    esac
  fi
  case "$state" in
    # The table says not-applicable in full; the short form is only for the case below.
    na) PROOF+=("$stage|$what|${artifact:--}|not-applicable") ;;
    blocked) PROOF+=("$stage|$what|${artifact:--}|blocked-on-unbuilt-work") ;;
    # A machine that could not run the row is not a harness that could not read it. Its own word, so
    # the rows file carries the difference and nothing has to parse a sentence to find it.
    could-not-run) PROOF+=("$stage|$what|${artifact:--}|could-not-run") ;;
    *)  PROOF+=("$stage|$what|${artifact:--}|$state$why") ;;
  esac
  rows_write
  case "$state" in
    proven) echo "CLAIM proven    $stage: $what${artifact:+ [$artifact]}" ;;
    failed) echo "CLAIM failed    $stage: $what${artifact:+ [$artifact]}"; FAILED+=("$stage") ;;
    limit)  echo "CLAIM limited   $stage: $what${artifact:+ [$artifact]}" ;;
    # Blocked is its own verdict: the check has a subject, the machine would be able to show it,
    # and the piece of the product it needs does not exist yet. That is not a product failure and
    # it is not a pass - a red everyone learns to ignore costs more than no row at all. It is
    # listed by name in the summary, every time, until the work lands and the row is pointed at it.
    blocked) echo "CLAIM blocked   $stage: $what${artifact:+ [$artifact]}"; BLOCKED+=("$stage") ;;
    # Not applicable is its own verdict, not a failure and not a pass: the check had no
    # subject on this image. It is listed by name in the summary so it can never read as
    # green, and it never counts as a proven stage.
    na)     echo "CLAIM n/a       $stage: $what${artifact:+ [$artifact]}"; NAPPL+=("$stage") ;;
    # Unmeasured, and not the same unmeasured as a harness that could not read an answer: this is a
    # machine that could not run the row at all.
    could-not-run) echo "CLAIM could-not-run $stage: $what${artifact:+ [$artifact]}"; UNPROVEN+=("$stage"); CANNOT_RUN+=("$stage") ;;
    unproven) echo "CLAIM unproven  $stage: $what${artifact:+ [$artifact]}"; UNPROVEN+=("$stage") ;;
    # A state nobody defined is a row that was never written correctly; it used to fall through to
    # unproven and read as an honest could-not-measure for ever.
    *)      echo "CLAIM REFUSED   $stage: the state '${state}' is not one this harness knows, so the row is not recorded as measured: $what"; FAILED+=("$stage") ;;
  esac
}

# every screenshot this test took, as PNG, whatever stage stopped the run
convert_shots(){
  python3 - "$OUT" "$SHOTS" <<'PY2'
import glob, os, sys
from PIL import Image
out, shots = sys.argv[1:3]
for ppm in sorted(glob.glob(os.path.join(shots, '*.ppm'))):
    try:
        Image.open(ppm).convert('RGB').save(os.path.join(out, 'install-%s.png' % os.path.basename(ppm)[:-4]))
    except Exception:
        pass
PY2
}

# ---------------------------------------------------------------- install ----
note "stage 1: install to disk (automatic entry, typed confirmation)"
IDX="$(menu_index)"
echo "boot menu: the automatic install entry is at index $IDX"
if [ "$IDX" -lt 0 ]; then
  echo "ERROR: the menu index has no install entry; the menu is:"
  grep -a "MENUINDEX" /tmp/orion-bootentries.log 2>/dev/null || echo "(no menu index at all)"
  claim "install-start" "the automatic entry starts the Debian installer after the typed word" "-" "failed"
  exit 1
fi

# The menu auto-boots three seconds after it is drawn. Shoot frames until it is
# there, then send every arrow and the Enter as one burst: the first keypress
# cancels the countdown, and nothing after it can lose that race.

# What actually started: the installer writes d-i text to the serial console, the
# live system writes its own boot and desktop. A test that cannot tell those two
# apart will photograph the live desktop and call it an install.
# What actually started, from the guest's own words. The automatic preseed writes
# ORION_INSTALL_ENTRY=auto to the serial console as its first act and the guided preseed writes
# =guided, so the entry that booted names itself instead of being inferred from which frame
# arrived first or which console happened to be loud. The live system is still told apart by its
# own marker: a boot that reached the desktop is not an install.
what_started(){
  # The entry names itself first, and that line is the answer. When it does not come, the
  # installer's own words are the next best thing: a stage that gives up as soon as "something
  # wrote to the serial" leaves the reason in an artifact nobody opens. So the window is the
  # window, the tail of the serial goes into the log either way, and the caller gets a word that
  # says what was seen rather than one that rounds it up to "installer".
  local i sz
  for i in $(seq 1 48); do
    grep -aq "ORION_INSTALL_ENTRY=auto" "$LOG1" 2>/dev/null && { echo auto; return; }
    grep -aq "ORION_INSTALL_ENTRY=guided" "$LOG1" 2>/dev/null && { echo guided; return; }
    grep -qi 'ORION_DESKTOP_READY\|ORBIT Preview\|ORION Preview' "$LOG1" 2>/dev/null && { echo live; return; }
    kill -0 "$Q" 2>/dev/null || break
    sleep 5
  done
  sz="$(stat -c%s "$LOG1" 2>/dev/null || echo 0)"
  echo "installer serial tail (${sz} bytes):" >&2
  tail -c 3000 "$LOG1" 2>/dev/null | tr -d '\r' | tail -30 >&2 || true
  if [ "$sz" -gt 200 ]; then echo "installer-no-marker"; else echo none; fi
}

if ! unpack_installer; then
  echo "ERROR: cannot read the installer's kernel and initrd out of $ISO"
  claim "install-start" "the automatic install entry boots the Debian installer" "-" "unmeasured"
  exit 1
fi

STARTED=none
for attempt in 1 2; do
  : > "$LOG1"
  start_install_vm
  STARTED="$(what_started)"
  echo "attempt $attempt: what the install VM started: $STARTED"
  [ "$STARTED" = auto ] && break
  shot "$SHOTS/14-attempt$attempt.ppm"
  stopq
done
if [ "$STARTED" != auto ]; then
  echo "ERROR: the automatic install entry never named itself on the serial console (it started: $STARTED)"
  claim "install-start" "the automatic install entry starts the Debian installer and says so on the serial console (it started: $STARTED)" "serial-install.log" "failed"
  convert_shots
  echo "ERROR: stopping here; nothing after this stage can be proven" >&2
  exit 1
fi
claim "install-start" "the automatic install entry starts the Debian installer and names itself on the serial console (ORION_INSTALL_ENTRY=auto)" "serial-install.log" "proven"

# The beat starts here, before the wait it counts against, and it is not the loop's to stop.
beat_bound "$INSTALL_TIMEOUT" "step 74, the disk install"
note "installing (waiting for the installer to finish and reboot, up to ${INSTALL_TIMEOUT}s)"
elapsed=0
last_size=0
stalled=0
why="nothing measured yet"
STALLED=0
rm -f "$WORK/stall.state" "$WORK/stall.state.secs"
while [ "$elapsed" -lt "$INSTALL_TIMEOUT" ]; do
  kill -0 "$Q" 2>/dev/null || { echo "installer finished after ~${elapsed}s"; break; }
  # a failed step leaves a dialog nobody will answer: stop in minutes, not at the cap
  if grep -qi "Installation step failed" "$LOG1" 2>/dev/null; then
    echo "ERROR: the installer reported a failed step after ~${elapsed}s"
    grep -i -m1 "failing step is:" "$LOG1" | cut -c1-200
    break
  fi
  sleep 30
  elapsed=$((elapsed + 30))
  # a hung installer writes nothing and shows a blank screen; say so in ten minutes
  # instead of sitting out the whole cap on a dialog nobody will answer
  size=$(stat -c%s "$LOG1" 2>/dev/null || echo 0)
  # Progress, not output. Silence is not stall: update-initramfs writes forty megabytes
  # into /boot without saying a word, and run 49215813291 was failed by a detector that
  # watched the console alone - it tore the machine down mid-write and left a 0-byte
  # /boot/initrd.img-....new behind. The detector in build/lib/stall.sh counts a new
  # installer line OR a change to the disk image as progress, and its own self-test
  # proves both directions (a clock-only console with no writes is stalled; a silent
  # console with the image growing is not).
  read -r verdict stalled why < <(bash "$HERE/lib/stall.sh" "$LOG1" "$DISK" "$WORK/stall.state" 2>/dev/null)
  [ -n "${verdict:-}" ] || { verdict=still; why="the detector could not read anything"; }
  if [ "$verdict" = still ] && [ "$stalled" -ge 1500 ]; then
    echo "ERROR: nothing new on the console and nothing written to the disk for ${stalled}s; it is stuck"
    echo "last progress: ${why}"
    echo "last line: $(tail -c 300 "$LOG1" | tr -d '\r' | grep -v '^$' | tail -1 | cut -c1-160)"
    STALLED=1
    break
  fi
  # A heartbeat every minute, because the step's own silence is what a person watching the run sees and
  # what a watchdog outside this script can act on. Measured 2026-12-12 on a healthy run (48904997804):
  # this wait printed nothing for 40.6 minutes while the installer worked, so a silence watchdog on the
  # step could not tell a working install from a hung one. The stall detector above watches the serial
  # console; this line makes the wait visible without waiting for the console to move.
  if [ $((elapsed % 60)) -eq 0 ]; then
    echo "installing: ${elapsed}s of up to ${INSTALL_TIMEOUT}s, stage ${LAST_PHASE:-${LAST_STAGE:-none}}, console $(( $(stat -c%s "$LOG1" 2>/dev/null || echo 0) / 1024 )) KiB, last progress: ${why}, no failed step reported"
    stage_write
  fi
  if [ $((elapsed % 300)) -eq 0 ]; then shot "$SHOTS/2$((elapsed / 300))-install.ppm"; heartbeat_push; fi
done
# the last frame must be taken while the machine is still alive to give one
shot "$SHOTS/19-last.ppm"

stopq
echo "--- installer serial tail ---"
tail -40 "$LOG1"

if grep -qi "Installation step failed" "$LOG1" 2>/dev/null; then
  STEP="$(grep -i -m1 "failing step is:" "$LOG1" | sed 's/.*failing step is: *//' | tr -d '\r')"
  echo "ERROR: the installer stopped at: ${STEP:-a failed step}"
  claim "install-finish" "the installer reported that it ran to the end (it failed at: ${STEP:-a step})" "install-logs/serial-install.log" "failed"
elif [ "${STALLED:-0}" = 1 ]; then
  echo "ERROR: the installer stopped responding"
  claim "install-finish" "the installer reported that it ran to the end (it stopped responding)" "install-logs/serial-install.log" "failed"
elif grep -qi "installation complete\|Reboot: Power down\|reboot: Restarting" "$LOG1"; then
  echo "OK: the installer ran to the end"
  INSTALL_OK=1
  claim "install-finish" "the installer ran to the end, with d-i's own GRUB step skipped by the preseed and the loader installed by our late_command" "install-logs/serial-install.log" "proven"
else
  echo "WARN: no clear end-of-install message in the installer log"
  claim "install-finish" "the installer reported that it ran to the end" "install-logs/serial-install.log" "unproven"
fi
qemu-img info "$DISK" | sed -n '1,6p'

# A failed install is not the end of the evidence: the disk it half-wrote is right
# here. Boot the live system with that disk attached, mount the target and read
# what is actually on it - whether grub-pc is in its dpkg status, whether
# grub-install exists, what /boot holds and what apt sources it got. That is the
# difference between knowing and guessing.
if [ "${INSTALL_OK:-0}" != 1 ]; then
  note "reading what the failed install actually left on the disk"
  CURLOG=$WORK/serial-diag.log; : > "$CURLOG"
  start_live_edit_vm
  DIAG_SH=$(cat <<'EOS'
for p in /dev/vda1 /dev/vda2 /dev/vda3; do
  mkdir -p /mnt/t
  mount "$p" /mnt/t 2>/dev/null || continue
  if [ -f /mnt/t/var/lib/dpkg/status ]; then echo "DIAG_MOUNT=$p"; break; fi
  umount /mnt/t 2>/dev/null
done
echo "DIAG_ROOT=$(ls /mnt/t 2>&1 | tr '\n' ' ')"
echo "DIAG_STATUS_LINES=$(wc -l < /mnt/t/var/lib/dpkg/status 2>&1)"
echo "DIAG_GRUBPC=$(grep -c '^Package: grub-pc$' /mnt/t/var/lib/dpkg/status 2>&1)"
echo "DIAG_GRUBINSTALL=$(ls -l /mnt/t/usr/sbin/grub-install 2>&1)"
echo "DIAG_GRUBMODS=$(ls /mnt/t/usr/lib/grub/i386-pc 2>/dev/null | wc -l)"
echo "DIAG_BOOT=$(ls /mnt/t/boot 2>&1 | tr '\n' ' ')"
echo "DIAG_SOURCES=$(head -4 /mnt/t/etc/apt/sources.list 2>&1 | tr '\n' '|')"
echo "DIAG_LIVEINST=$(grep -c '^Package: live-installer$' /mnt/t/var/lib/dpkg/status 2>&1)"
# The one line that actually separates "copy of the live filesystem" from "fresh base
# pulled from the medium": does the target carry OUR files. live-installer's own
# package does not settle it - in live mode it is a udeb and need never appear in the
# target's dpkg status even when it ran - and apt-setup writes its cdrom and mirror
# lines on both paths. Our tree, our unit and our live user are unambiguous.
echo "DIAG_ORION_TREE=$(ls /mnt/t/usr/share/orion 2>&1 | tr '\n' ' ' | cut -c1-200)"
echo "DIAG_ORION_UNIT=$(ls -l /mnt/t/etc/systemd/system/orion-performance.service 2>&1 | cut -c1-160)"
echo "DIAG_ORION_HOME=$(ls /mnt/t/home 2>&1 | tr '\n' ' ')"
echo "DIAG_LIVEBOOT=$(grep -c '^Package: live-boot$' /mnt/t/var/lib/dpkg/status 2>&1)"
echo "DIAG_PKGS=$(grep -c '^Package: ' /mnt/t/var/lib/dpkg/status 2>&1)"
echo "DIAG_SQUASHFS=$(grep -c '^Package: squashfs-tools$' /mnt/t/var/lib/dpkg/status 2>&1)"
echo "DIAG_SOURCES_FULL=$(cat /mnt/t/etc/apt/sources.list 2>&1 | tr '\n' '|')"
# The second line read as "deebian" once. Byte-exact this time: od shows what is
# really in the file, so a typo and a console artefact cannot be confused again.
echo "DIAG_SOURCES_L2_BYTES=$(sed -n '2p' /mnt/t/etc/apt/sources.list 2>&1 | od -An -c -v | tr -s ' ' | tr '\n' '|' | cut -c1-300)"
# The target already has grub-pc, grub-install and the i386-pc modules, so the
# installer's GRUB step is not failing for want of a package. Run the same command
# it runs, in the same target, and read what grub-install itself says.
for d in proc sys dev; do mount --bind /$d /mnt/t/$d 2>/dev/null; done
chroot /mnt/t grub-install --recheck /dev/vda >/tmp/gi.log 2>&1
echo "DIAG_GRUBINSTALL_RC=$?"
echo "DIAG_GRUBINSTALL_LOG=$(tail -25 /tmp/gi.log 2>&1 | tr '\n' '|')"
chroot /mnt/t update-grub >/tmp/ug.log 2>&1
echo "DIAG_UPDATEGRUB_RC=$?"
echo "DIAG_UPDATEGRUB_LOG=$(tail -8 /tmp/ug.log 2>&1 | tr '\n' '|')"
for d in dev sys proc; do umount /mnt/t/$d 2>/dev/null; done
# Whether the boot loader reached the disk at all, at the level of bytes. "Never
# written" and "written but not found" are different bugs: the first is grub-install
# refusing, the second is a gap too small to hold core.img.
echo "DIAG_MBR_HEAD=$(dd if=/dev/vda bs=1 count=16 2>/dev/null | od -An -tx1 -v | tr -d ' \n')"
echo "DIAG_MBR_GRUB_OFFSET=$(dd if=/dev/vda bs=1 skip=384 count=64 2>/dev/null | od -An -c -v | tr -d '\n' | tr -s ' ')"
echo "DIAG_MBR_SIG=$(dd if=/dev/vda bs=1 skip=510 count=2 2>/dev/null | od -An -tx1 -v | tr -d ' \n')"
echo "DIAG_GAP_NONZERO=$(dd if=/dev/vda bs=512 skip=1 count=2047 2>/dev/null | tr -d '\000' | wc -c)"
echo "DIAG_GAP_STR=$(dd if=/dev/vda bs=512 skip=1 count=2047 2>/dev/null | strings 2>/dev/null | head -3 | tr '\n' '|' | cut -c1-200)"
echo "DIAG_PART=$(sfdisk -d /dev/vda 2>&1 | tr '\n' '|' | cut -c1-300)"
# The installer keeps its own log, and on a finished install it copies it to the
# target. That log is what happened in the minutes the serial console only showed as
# a progress bar - the d-i side of the story, in its own words.
echo "DIAG_INSTALLER_LOGS=$(ls /mnt/t/var/log/installer 2>&1 | tr '\n' ' ' | cut -c1-200)"
# The installer's own syslog, copied to the target every five seconds while it ran.
# This is the d-i side of the story, which the serial console never showed.
echo "DIAG_INSTALLER_SYSLOG=$(tail -25 /mnt/t/root/.installer-syslog 2>&1 | tr '\n' '|' | cut -c1-1400)"
# Which side installed the boot loader. d-i's GRUB step is skipped by the preseed and
# our late_command does it; this line is what keeps the report from claiming d-i works.
echo "DIAG_BOOTLOADER=$(cat /mnt/t/root/orion-bootloader.log 2>&1 | tr '\n' '|' | cut -c1-400)"
echo "DIAG_DI_SYSLOG_TAIL=$(tail -25 /mnt/t/var/log/installer/syslog 2>&1 | tr '\n' '|' | cut -c1-1200)"
# Whether the medium could serve as a package archive at all - the question that
# decides if an offline debootstrap is possible, or whether installing ourselves
# means copying this filesystem instead.
echo "DIAG_MEDIUM_DISTS=$(ls /run/live/medium/dists 2>&1 | tr '\n' ' ' | cut -c1-200)"
echo "DIAG_MEDIUM_PACKAGES=$(ls /run/live/medium/dists/*/main/binary-amd64/Packages* 2>&1 | tr '\n' ' ' | cut -c1-200)"
echo DIAG_DONE
EOS
)
  DIAG_B64=$(printf '%s\n' "$DIAG_SH" | base64 -w0)
  if live_login; then
    if serlive --send "echo $DIAG_B64 | base64 -d > /tmp/diag.sh" \
                --send "echo live | sudo -S sh /tmp/diag.sh" \
                --wait "DIAG_DONE" --timeout 300; then
      echo "OK: the disk answered"
      grep -a "^DIAG_" "$CURLOG" | tail -12
    else
      echo "WARN: could not read the target disk"
    fi
    serlive --send "echo live | sudo -S poweroff" --timeout 15 || true
  else
    echo "WARN: could not log in to the live system to read the target disk"
  fi
  w=0
  while [ "$w" -lt 120 ] && kill -0 "$Q" 2>/dev/null; do sleep 5; w=$((w + 5)); done
  stopq
fi

# An install that wrote nothing cannot prove anything downstream. Stop in minutes
# instead of waiting out every later cap on an empty disk.
ALLOC="$(qemu-img info --output=json "$DISK" 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin).get("actual-size",0))' 2>/dev/null || echo 0)"
echo "bytes written to the disk: ${ALLOC:-0}"
if [ "${ALLOC:-0}" -lt 1073741824 ]; then
  echo "ERROR: the installer wrote nothing to the disk"
  claim "install-write" "the installer partitions the disk and writes the system" "install-19-last.png" "failed"
  convert_shots
  echo "ERROR: stopping here; nothing after this stage can be proven" >&2
  exit 1
fi
# The evidence for a write is the installer's own log. A photograph of a text console
# comes back one colour (run 48059097654: install-28-install.png was 3 KB of black), so
# the stage now reads what the installer actually said it did, and the disk size is
# asserted beside it. A frame is named only when it is a real picture.
WROTE="$(grep -Eio 'partitioning|creating file systems|mkfs|installing the base system|base system' "$LOG1" 2>/dev/null | head -1)"
FRAME=""
if [ -f "$SHOTS/19-last.ppm" ] && python3 "$HERE/shot-has-content.py" "$OUT/install-19-last.png" >/dev/null 2>&1; then
  FRAME="; frame install-19-last.png"
fi
if [ -n "$WROTE" ] && [ "${ALLOC:-0}" -ge 1073741824 ]; then
  echo "OK: the installer wrote the system (log says: $WROTE; ${ALLOC} bytes on the disk)"
  claim "install-write" "the installer partitions the disk and writes the system (log: $WROTE, ${ALLOC} bytes on the disk${FRAME})" "install-logs/serial-install.log" "proven"
else
  echo "ERROR: the installer log does not show the disk being partitioned and written"
  claim "install-write" "the installer partitions the disk and writes the system (no partitioning line in the installer log)" "install-logs/serial-install.log" "failed"
fi

# ------------------------------------------- installed system, first boot ----
beat_bound "${FB_CEIL:-5400}" "step 74, the first boot of the installed system"
note "stage 2: first boot of the installed system, as a user gets it"
CURLOG=$WORK/serial-boot1.log; : > "$CURLOG"
# A ROW BEFORE THE WAIT, SO A KILL INSIDE IT NAMES THE STAGE INSTEAD OF LEAVING A GAP. There is no claim between
# install-write and installed-boot, and the wait below runs for BOOT_TIMEOUT seconds (900, or 3600 when the
# kernel-stages run sets it) with nothing on the record. Measured 2026-12-26: run 51929977085's shape was three
# rows, 1h29m41s, failure, and no row naming what step 71 was doing when it died - the artifact carried no
# serial-boot1.log at all, because the capture is only written to and never claimed. The verdict below re-claims
# this stage with what it measured; what this row adds is that the stage is on the record while it runs, so the
# 45-minute silence bound or the workflow's own timeout names it rather than erasing it.
claim "installed-boot-wait" "the installed disk is booting and being waited on for up to ${BOOT_TIMEOUT}s for ORION_DESKTOP_READY, in $CURLOG" "install-logs/serial-boot1.log" "unproven"
start_installed_vm
w=0
while [ "$w" -lt "$BOOT_TIMEOUT" ] && ! grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; do
  kill -0 "$Q" 2>/dev/null || break
  sleep 10; w=$((w + 10))
  # It prints as it waits: a wait that says nothing for fifteen minutes is indistinguishable from a hung one from
  # outside the job, which is the lesson the behaviours drive paid for at 2h06m today.
  [ $((w % 60)) -eq 0 ] && echo "waiting for the installed desktop: ${w}s of ${BOOT_TIMEOUT}s, last line: $(tail -c 200 "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | cut -c1-120)"
  [ $((w % 120)) -eq 0 ] && shot2 "$SHOTS/3$((w / 120))-boot.ppm"
done
sleep 8
shot2 "$SHOTS/30-installed-desktop.ppm"
INSTALLED_BOOTED=0
if grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; then
  INSTALLED_BOOTED=1
  echo "OK: the installed system booted to the ORION desktop on its own"
  claim "installed-boot" "the installed disk boots to the ORION desktop on its own" "install-30-installed-desktop.png" "proven"
else
  echo "ERROR: the installed system did not reach the desktop"
  claim "installed-boot" "the installed disk boots to the ORION desktop on its own" "install-30-installed-desktop.png" "failed"
fi
# a disk with nothing on it also has no login prompt, so the gate claim is only
# worth anything once the installed system has booted
if [ "$INSTALLED_BOOTED" -eq 1 ]; then
  if grep -q "login:" "$CURLOG" 2>/dev/null; then
    echo "ERROR: the installed system offered a serial login on a normal boot"
    claim "serial-gate" "no serial login prompt on a normal boot" "install-logs/serial-boot1.log" "failed"
  else
    echo "OK: no serial login on a normal boot (the gate holds)"
    claim "serial-gate" "no serial login prompt on a normal boot" "install-logs/serial-boot1.log" "proven"
  fi
else
  echo "UNPROVEN: serial gate - the installed system never booted, so no login prompt proves nothing"
  claim "serial-gate" "no serial login prompt on a normal boot" "" "unproven"
fi
stopq

# ------------------------------- enable the test's serial channel, from outside ----
note "stage 2b: add orion.serial=1 to the installed boot configuration (from the live system)"
SERIAL_ENABLED=0
if [ "$INSTALLED_BOOTED" -ne 1 ]; then
  echo "UNPROVEN: there is no installed system to edit, so there is no boot configuration to change"
  claim "serial-enable" "the installed boot configuration can be given the serial console" "" "unproven"
else
CURLOG=$WORK/serial-boot1b.log; : > "$CURLOG"
start_live_edit_vm
# A VM THAT NEVER STARTED MUST SAY SO HERE, not eight minutes later as "could not log in".
# Measured 2026-12-27, run 52096723858: the step ended inside this stage and the machine's last
# heartbeat named it, and there was no way to tell from outside whether qemu had failed to start,
# the console had never reached a prompt, or the edit had hung - the stage's first sentence after
# its note was whatever live_login said when it gave up. Each wait below now names itself, its
# bound, and what the console last showed.
edit_vm_ready(){
  local i
  for i in $(seq 1 30); do
    if ! kill -0 "$Q" 2>/dev/null; then
      echo "ERROR: the edit VM exited ${i}s after starting (qemu pid $Q), so there is no console to log in to"
      return 1
    fi
    [ -S "$WORK/ser3.sock" ] && { echo "the edit VM is up: qemu pid $Q, serial socket $WORK/ser3.sock after ${i}s"; return 0; }
    sleep 1
  done
  echo "ERROR: the edit VM is running (qemu pid $Q) but opened no serial socket at $WORK/ser3.sock within 30s"
  return 1
}
EDIT_VM_OK=0
wait_begin "waiting for the edit VM to open its console" 30 "stage 2b"
if edit_vm_ready; then EDIT_VM_OK=1; fi
wait_end
EDIT_SH=$(cat <<'EOS'
set -x
mkdir -p /mnt/inst
mount /dev/vda1 /mnt/inst
# refuse to "succeed" on a disk that has no boot configuration to edit: writing the
# file ourselves and then grepping it proves nothing about the installed system
if [ ! -s /mnt/inst/etc/default/grub ] || [ ! -s /mnt/inst/boot/grub/grub.cfg ]; then
  echo NO_GRUB_FILE
  umount /mnt/inst 2>/dev/null
  exit 1
fi
# The first boot reads /etc/orion/firstboot.conf. A kernel-stages run writes the skip
# input here, on the installed disk, before that system boots for the first time - a
# variable on this script's own launch would never reach the copy systemd starts.
if [ "${SKIP_APPS:-0}" = __SKIP_APPS__ ]; then
  mkdir -p /mnt/inst/etc/orion
  printf 'SKIP_APPS=1\n' > /mnt/inst/etc/orion/firstboot.conf
  echo "SKIPCONF=$(cat /mnt/inst/etc/orion/firstboot.conf)"
elif [ -n "__ONLY_APPS__" ]; then
  mkdir -p /mnt/inst/etc/orion
  printf 'ONLY_APPS=__ONLY_APPS__\n' > /mnt/inst/etc/orion/firstboot.conf
  echo "SKIPCONF=$(cat /mnt/inst/etc/orion/firstboot.conf)"
else
  echo "SKIPCONF=none"
fi
sed -i 's|^GRUB_CMDLINE_LINUX="|GRUB_CMDLINE_LINUX="orion.serial=1 |' /mnt/inst/etc/default/grub
sed -i -E 's|^([[:space:]]*linux[[:space:]].*)$|\1 orion.serial=1|' /mnt/inst/boot/grub/grub.cfg
echo "cmdline now: $(grep '^GRUB_CMDLINE_LINUX=' /mnt/inst/etc/default/grub)"
EDIT_N=$(grep -c 'orion.serial=1' /mnt/inst/boot/grub/grub.cfg 2>/dev/null || true)
echo "EDIT_N=$EDIT_N"
umount /mnt/inst
# The marker used to print whether or not the edit took, so a sed that matched nothing
# still reported the boot configuration "given the serial console".
[ "${EDIT_N:-0}" -gt 0 ] && echo EDIT_DONE || echo EDIT_FAILED
EOS
)
# SKIP_APPS travels into the edit script, which runs on the live system as root and
# can write the installed disk. It is 0 or 1 and nothing else reaches this line.
EDIT_SH="${EDIT_SH//__SKIP_APPS__/$SKIP_FB_APPS}"
# The program ids this mode asks for reach a root shell on the live system, so they are checked
# against the alphabet an id is made of before they go: [a-z0-9], dot, comma and dash, nothing else.
case "$ONLY_FB_APPS" in
  *[!a-z0-9.,-]*) echo "ERROR: ORION_LAUNCH_APPS=$ONLY_FB_APPS is not a list of program ids" >&2; exit 2 ;;
esac
EDIT_SH="${EDIT_SH//__ONLY_APPS__/$ONLY_FB_APPS}"
EDIT_B64=$(printf '%s\n' "$EDIT_SH" | base64 -w0)
wait_begin "waiting for the live console's shell" 480 "stage 2b"
LIVE_LOGIN_OK=0
if [ "$EDIT_VM_OK" -eq 1 ] && live_login; then LIVE_LOGIN_OK=1; fi
# the wait ends here, on every path: a heartbeat left running would overwrite the next stage's phase
wait_end
if [ "$LIVE_LOGIN_OK" -eq 1 ]; then
  echo "the live console has a shell; typing the edit script, waiting up to 300s for EDIT_DONE"
  wait_begin "waiting for EDIT_DONE from the edit script" 300 "stage 2b"
  if serlive --send "echo $EDIT_B64 | base64 -d > /tmp/edit.sh" \
              --send "echo live | sudo -S sh /tmp/edit.sh" \
              --wait "EDIT_DONE" --timeout 300; then
    wait_end
    echo "OK: the installed boot configuration now asks for the serial console"
    SERIAL_ENABLED=1
    claim "serial-enable" "the installed boot configuration can be given the serial console" "install-logs/serial-boot1b.log" "proven"
  else
    # THE STAGE'S OWN SENTENCE, WITH THE CONSOLE IN IT. A row that says only "could not edit"
    # sends the next reader to a log that may not have been kept.
    wait_end
    echo "ERROR: the edit script ran and EDIT_DONE never appeared within 300s: either the disk would not mount, the installed system has no grub files to edit, or the sed matched nothing. The live console's last 20 lines:"
    tail -20 "$CURLOG" 2>/dev/null || true
    claim "serial-enable" "the installed boot configuration can be given the serial console" "install-logs/serial-boot1b.log" "failed"
  fi
  serlive --send "echo live | sudo -S poweroff" --timeout 15 || true
elif [ "$EDIT_VM_OK" -ne 1 ]; then
  echo "UNPROVEN: the edit VM never offered a console, so the boot configuration was not touched"
  claim "serial-enable" "the installed boot configuration can be given the serial console" "" "unproven"
else
  echo "ERROR: the live system booted but its console never reached a shell within the 300s+120s the two login routes allow. The live console's last 20 lines:"
  tail -20 "$CURLOG" 2>/dev/null || true
  claim "serial-enable" "the installed boot configuration can be given the serial console" "" "unproven"
fi
w=0
wait_begin "waiting for the edit VM to power off" 600 "stage 2b"
while [ "$w" -lt 120 ] && kill -0 "$Q" 2>/dev/null; do sleep 5; w=$((w + 5)); done
wait_end
if kill -0 "$Q" 2>/dev/null; then
  echo "the edit VM had not powered off 600s after the edit; stopping it (qemu pid $Q)"
fi
stopq
fi

# ------------------------------------------------ installed system, with shell ----
# Stages 3 to 8 need the two preconditions above: a system on the disk that boots,
# and a serial console on it. Without both, every one of them would report a
# timeout that looks like a separate failure. They are unproven, and say so.
if [ "$SERIAL_ENABLED" -ne 1 ]; then
  echo "SKIP: no installed system with a serial shell, so stages 3 to 8 cannot run"
  claim "serial-shell" "a shell on the installed system's serial console" "" "unproven"
  claim "state" "the installed system reports its own kernel, holds and menu" "" "unproven"
  claim "holdblocks" "apt refuses a kernel upgrade because of the hold" "" "unproven"
  claim "newkernel" "the newer kernel installs when the hold is overridden" "" "unproven"
  claim "whichnew" "the default boot runs the newer kernel" "" "unproven"
  claim "whichold" "picking the previous entry runs the older kernel" "" "unproven"
else
note "stage 3: boot the installed system with the serial console enabled"
CURLOG=$WORK/serial-boot2.log; : > "$CURLOG"
start_installed_vm

sleep 6
shot2 "$SHOTS/31-serial-desktop.ppm"
if wait_shell; then
  claim "serial-shell" "a shell on the installed system's serial console" "install-31-serial-desktop.png" "proven"
else
  claim "serial-shell" "a shell on the installed system's serial console" "install-31-serial-desktop.png" "failed"
fi

if [ "$STAGES" = "tail" ] || [ "$STAGES" = "kernel" ]; then
  note "stages 3b to 4h: not run (ORION_STAGES=$STAGES)"
  for s in 3b 4 4b 4b2 4c 4d 4e 4f 4g 4h; do
    claim "stage-$s" "stage $s was not run in this mode (ORION_STAGES=$STAGES measures the kernel stages on the same disk)" "-" "na"
  done
  # The stages just skipped are also the ones that wait for the first boot to finish
  # installing programs behind the desktop. Going straight to the kernel work would
  # put apt on top of the first boot's own apt: the lock, not the kernel hold, would be
  # what refused, and the row would blame the kernel for it. Wait for the machine to
  # settle first, and say how long it took.
  note "tail: waiting for the first boot to finish before the kernel stages"
  # Two questions in one wait, because they are the same wait. First: is apt free for
  # the kernel stages. Second, and the one a person actually feels: how long from
  # power-on to a usable desktop, on a machine that installs the whole pinned list.
  # /proc/uptime is the kernel's own count from boot, so the number does not depend on
  # when this script happened to look. The cap is 80 minutes because a first boot with
  # three 1.5 GB downloads ran past 30 on run 48499808330, and a window that ends before
  # the thing it measures turns a slow machine into "no answer".
  run_step tail_waitfb 4800 <<'EOS'
i=0
s=missing
while [ "$i" -lt 320 ]; do
  s=$(python3 -c "import json;d=json.load(open('/var/lib/orion/firstboot.json'));print('done' if d.get('done') else d.get('phase'))" 2>/dev/null || echo missing)
  [ "$s" = "done" ] && break
  sleep 15; i=$((i+1))
done
UP=$(cut -d' ' -f1 /proc/uptime 2>/dev/null | cut -d. -f1)
SK=$(python3 -c "import json;print('yes' if json.load(open('/var/lib/orion/firstboot.json')).get('apps_skipped') else 'no')" 2>/dev/null || echo unknown)
echo "TAILFB=$s after $((i*15))s uptime=${UP:-unknown}s skipped=$SK"
# Which programs cost the time, from the state's own timestamps: the gaps between one
# program finishing and the next, biggest first. A total with no breakdown cannot be
# made shorter, only endured.
python3 - <<'PYF'
import json
try:
    d = json.load(open('/var/lib/orion/firstboot.json'))
except Exception:
    raise SystemExit
apps = [(v.get("at") or 0, k) for k, v in (d.get("apps") or {}).items() if v.get("state") == "done"]
apps.sort()
prev = apps[0][0] if apps else 0
gaps = []
for at, k in apps[1:]:
    gaps.append((at - prev, k))
    prev = at
gaps.sort(reverse=True)
print("FBTIME_APPS=%d" % len(apps))
print("FBTIME_FIRST=%s" % (apps[0][1] if apps else "none"))
print("FBTIME_SLOWEST=%s" % ("; ".join("%s %ds" % (k, g) for g, k in gaps[:5]) or "none"))
PYF
echo ORIONSTEP_tail_waitfb
EOS
  TAILFB="$(grep -o 'TAILFB=[a-z-]* after [0-9]*s uptime=[0-9a-z]*s skipped=[a-z]*' "$CURLOG" | tail -1)"
  FB_SKIPPED="$(printf '%s' "$TAILFB" | grep -o 'skipped=[a-z]*' | cut -d= -f2)"
  if [ "$SKIP_FB_APPS" = 1 ]; then
    # The note on every row is a claim about this boot, so it is measured, not assumed:
    # the state file has to say the installs were skipped.
    if [ "${FB_SKIPPED:-}" = "yes" ]; then
      claim "fb-skip" "this kernel-stages run's first boot installed nothing and said so (apps_skipped in the state, ${TAILFB%% *} in ${FB_UP:-?}s)" "install-logs/serial-boot2.log" "proven"
    else
      claim "fb-skip" "this kernel-stages run's first boot installed nothing (the state does not say it skipped: skipped=${FB_SKIPPED:-unknown})" "install-logs/serial-boot2.log" "failed"
    fi
  fi
  FB_UP="$(printf '%s' "$TAILFB" | grep -o 'uptime=[0-9]*' | cut -d= -f2)"
  FB_APPS="$(grep -o 'FBTIME_APPS=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  FB_SLOW="$(grep -o 'FBTIME_SLOWEST=.*' "$CURLOG" | tail -1 | cut -d= -f2-)"
  echo "first boot before the kernel stages: ${TAILFB:-no answer}"
  if [ -n "${FB_UP:-}" ]; then
    echo "first boot to a usable desktop: ${FB_UP}s ($((FB_UP / 60))m$((FB_UP % 60))s) with ${FB_APPS:-?} programs; slowest: ${FB_SLOW:-no breakdown}"
  fi
  if [ "${TAILFB%% *}" = "TAILFB=done" ]; then
    claim "tail-firstboot" "the first boot finished before the kernel stages, so apt is free (${TAILFB}; to a usable desktop: ${FB_UP:-?}s with ${FB_APPS:-?} programs, slowest ${FB_SLOW:-unknown})" "install-logs/serial-boot2.log" "proven"
  else
    claim "tail-firstboot" "the first boot finished before the kernel stages (it had not: ${TAILFB:-no answer}; ${FB_UP:-?}s uptime, ${FB_APPS:-?} programs done, slowest ${FB_SLOW:-unknown})" "install-logs/serial-boot2.log" "failed"
  fi
else
note "stage 3b: the installed user's password is the one the installer declares"
if run_step pwcheck 180 <<'EOS'
echo "PW_WHOAMI=$(id -un) UID=$(id -u)"
# sudo succeeding proves sudo works, which a passwordless rule would also do. The claim
# is that the password is the one the preseed declares, so two things get measured: a
# wrong password is refused AND the declared one is accepted. Both are measured as the
# unprivileged user, because a root shell authenticates without asking anybody and then
# the answer says nothing about the user's password.
echo "PW_WRONG=$(su orion -s /bin/sh -c 'echo definitely-not-the-declared-password | sudo -S -k true >/dev/null 2>&1 && echo accepted || echo refused')"
echo "PW_RIGHT=$(su orion -s /bin/sh -c 'echo orion | sudo -S -k true >/dev/null 2>&1 && echo accepted || echo refused')"
echo "PW_SHADOW=$(passwd -S orion 2>/dev/null | awk '{print $2}')"
echo ORIONSTEP_pwcheck
EOS
then
  PW_WHOAMI="$(grep -o 'PW_WHOAMI=[^ ]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  PW_WRONG="$(grep -o 'PW_WRONG=[a-z]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  PW_RIGHT="$(grep -o 'PW_RIGHT=[a-z]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  PW_SHADOW="$(grep -o 'PW_SHADOW=[A-Za-z]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  echo "password check: ran as ${PW_WHOAMI:-unread}, wrong=${PW_WRONG:-unread}, declared=${PW_RIGHT:-unread}, passwd -S=${PW_SHADOW:-unread}"
  # Run 48311904375 claimed "a wrong password was accepted" while no PW_WRONG_ACCEPTED
  # line existed in any log the run uploaded: the parse turned "nothing was measured"
  # into a positive accusation about the password. Nothing is asserted now unless both
  # answers are in the log, and the two failures are told apart - a wrong password that
  # is accepted is sudo not asking at all, a declared password that is refused is the
  # preseed's password not being the installed one.
  if [ -z "$PW_WRONG" ] || [ -z "$PW_RIGHT" ]; then
    echo "ERROR: the password check produced no answer"
    claim "installed-password" "the installed user's password is the one the preseed declares (the check produced no answer: wrong=${PW_WRONG:-unread}, declared=${PW_RIGHT:-unread}) - nothing is known about the password" "install-logs/serial-boot2.log" "unproven"
  elif [ "$PW_WRONG" = "accepted" ]; then
    echo "ERROR: sudo accepted a wrong password, so it is not asking for one at all"
    claim "installed-password" "the installed user's password is the one the preseed declares (sudo accepted a wrong password as ${PW_WHOAMI:-?}, so it is not checking one)" "install-logs/serial-boot2.log" "failed"
  elif [ "$PW_RIGHT" != "accepted" ]; then
    echo "ERROR: the password the preseed declares is refused on the installed system"
    claim "installed-password" "the installed user's password is the one the preseed declares (the declared password was refused, so the installed one is something else)" "install-logs/serial-boot2.log" "failed"
  else
    echo "OK: as ${PW_WHOAMI:-?}, a wrong password is refused and the declared one is accepted (passwd -S says ${PW_SHADOW:-?})"
    claim "installed-password" "the installed user's password is the one the preseed declares (a wrong password refused, the declared one accepted, passwd -S ${PW_SHADOW:-?})" "install-logs/serial-boot2.log" "proven"
  fi
else
  echo "ERROR: the password check step did not finish"
  claim "installed-password" "the installed user's password is the one the preseed declares (the step did not finish, so nothing is known about it)" "install-logs/serial-boot2.log" "unproven"
fi

note "stage 3c: the base and the changes are on separate partitions"
# The split is a claim about where his files are, so it is measured where they are: on the
# installed system, by device number. A bind mount from the data partition reports the same
# device as /var/orion/data and a different device from /, which is exactly the claim. The
# record is read too, and so is the boot check that compares it - a record nobody checks is
# a file, not a version.
if run_step split "$STEP_TIMEOUT" <<'EOS'
echo "SPLIT_SRC_ROOT=$(findmnt -no SOURCE / 2>/dev/null)"
echo "SPLIT_SRC_DATA=$(findmnt -no SOURCE /var/orion/data 2>/dev/null)"
echo "SPLIT_DEV_ROOT=$(stat -c %d / 2>/dev/null)"
echo "SPLIT_DEV_DATA=$(stat -c %d /var/orion/data 2>/dev/null)"
echo "SPLIT_DEV_HOME=$(stat -c %d /home 2>/dev/null)"
echo "SPLIT_DEV_SHARE=$(stat -c %d /usr/share/orion 2>/dev/null)"
echo "SPLIT_DEV_ETC=$(stat -c %d /etc/orion 2>/dev/null)"
echo "SPLIT_DEV_LIB=$(stat -c %d /var/lib/orion 2>/dev/null)"
echo "SPLIT_DEV_CACHE=$(stat -c %d /var/cache/apt 2>/dev/null)"
echo "SPLIT_DEV_LISTS=$(stat -c %d /var/lib/apt/lists 2>/dev/null)"
echo "SPLIT_PARTS=$(sfdisk -d /dev/vda 2>/dev/null | grep -c '^/dev/vda[0-9]')"
echo "SPLIT_VERSION=$(tr -d '\n' < /etc/orion/base-version.json 2>/dev/null | cut -c1-300)"
echo "SPLIT_CHECK=$(/usr/local/bin/orion-base-check 2>&1 | tr '\n' '|')"
echo "SPLIT_FSTAB=$(grep -c 'bind' /etc/fstab 2>/dev/null)"
echo "SPLIT_ROOT_MB=$(df -Pm / 2>/dev/null | awk 'NR==2 {print $2}')"
# What is actually in /boot, by name. The base record hashes /boot/vmlinuz-* and
# /boot/initrd.img-* together, and run 49092492398's diagnostic listed a kernel and no
# initramfs - so either the machine boots without one or it has one under a name the glob
# does not match. One line answers which, and it costs nothing.
echo "SPLIT_BOOT=$(ls -1 /boot 2>/dev/null | tr '\n' ' ')"
echo "SPLIT_FREE_MB=$(df -Pm / 2>/dev/null | awk 'NR==2 {print $4}')"
echo ORIONSTEP_split
EOS
then
  # The serial console sends CRLF, so every value arrives with a carriage return on the
  # end. Run 49074900388 read SPLIT_DEV_DATA as a bare CR, which is not empty to a shell:
  # the row took the "only some paths moved" branch on a machine that had no data
  # partition at all, and failed it for the wrong reason.
  sp(){ grep -o "SPLIT_$1=.*" "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r'; }
  SRC_ROOT="$(sp SRC_ROOT)"; SRC_DATA="$(sp SRC_DATA)"
  DEV_ROOT="$(sp DEV_ROOT)"; DEV_DATA="$(sp DEV_DATA)"
  DEV_HOME="$(sp DEV_HOME)"; DEV_SHARE="$(sp DEV_SHARE)"
  DEV_ETC="$(sp DEV_ETC)"; DEV_LIB="$(sp DEV_LIB)"
  DEV_CACHE="$(sp DEV_CACHE)"; DEV_LISTS="$(sp DEV_LISTS)"
  SPLIT_PARTS="$(sp PARTS)"; SPLIT_CHECK="$(sp CHECK)"; SPLIT_VERSION="$(sp VERSION)"
  SPLIT_FSTAB="$(sp FSTAB)"
  SPLIT_ROOT_MB="$(sp ROOT_MB)"; SPLIT_FREE_MB="$(sp FREE_MB)"
  SPLIT_BOOT="$(sp BOOT)"
  echo "split: /boot holds ${SPLIT_BOOT:-unread}"
  echo "split: root=${SRC_ROOT:-unread} (dev ${DEV_ROOT:-unread}), data=${SRC_DATA:-unread} (dev ${DEV_DATA:-unread})"
  echo "split: home dev ${DEV_HOME:-unread}, share ${DEV_SHARE:-unread}, etc ${DEV_ETC:-unread}, lib ${DEV_LIB:-unread}, partitions ${SPLIT_PARTS:-unread}, fstab binds ${SPLIT_FSTAB:-unread}"
  echo "split check: ${SPLIT_CHECK:-unread}"
  if [ -z "${DEV_ROOT:-}" ] || [ -z "${DEV_HOME:-}" ]; then
    echo "ERROR: the split readings did not come back"
    claim "split-layout" "the installed system keeps its changes on a second partition (the readings did not come back: root=${DEV_ROOT:-unread} data=${DEV_DATA:-unread} home=${DEV_HOME:-unread}) - nothing is known about the layout" "install-logs/serial-boot2.log" "unproven"
  elif [ -z "${DEV_DATA:-}" ]; then
    # No /var/orion/data at all: this disk got one partition. That is the sizing rule
    # working on a small disk, and it is a different state from "the mount is missing on a
    # disk that should have had one" - which is what the equality branch below means.
    if [ "$DEV_HOME" = "$DEV_ROOT" ] && [ "$DEV_SHARE" = "$DEV_ROOT" ] && [ "$DEV_ETC" = "$DEV_ROOT" ] && [ "$DEV_LIB" = "$DEV_ROOT" ] && [ "$DEV_CACHE" = "$DEV_ROOT" ] && [ "$DEV_LISTS" = "$DEV_ROOT" ]; then
      echo "OK: one partition by the sizing rule - there is no /var/orion/data, and root, home, share, etc, lib, apt cache and apt lists are all device ${DEV_ROOT} (${SPLIT_PARTS:-unread} partitions)"
      claim "split-layout" "the installer laid this disk out by the sizing rule and every path is where the rule puts it (one partition: ${SPLIT_PARTS:-unread} partitions, root ${SRC_ROOT:-?} ${SPLIT_ROOT_MB:-unread} MB with ${SPLIT_FREE_MB:-unread} MB free, and home, share, etc, lib, apt cache and apt lists all device ${DEV_ROOT}, no /var/orion/data; a disk under 28 GB has no data partition, so a base written over / would reach the changes here)" "install-logs/serial-boot2.log" "proven"
    else
      echo "ERROR: no data partition, but the paths are not all on root: home=${DEV_HOME:-unread} share=${DEV_SHARE:-unread} etc=${DEV_ETC:-unread} lib=${DEV_LIB:-unread} cache=${DEV_CACHE:-unread} lists=${DEV_LISTS:-unread} root=${DEV_ROOT:-unread}"
      claim "split-layout" "the installer laid this disk out by the sizing rule and every path is where the rule puts it (no data partition, but the paths disagree: home ${DEV_HOME:-unread}, share ${DEV_SHARE:-unread}, etc ${DEV_ETC:-unread}, lib ${DEV_LIB:-unread}, apt cache ${DEV_CACHE:-unread}, apt lists ${DEV_LISTS:-unread}, root ${DEV_ROOT:-unread})" "install-logs/serial-boot2.log" "failed"
    fi
  elif [ "$DEV_DATA" = "$DEV_ROOT" ]; then
    # A /var/orion/data mount that reports the same device as / is not a partition: it is
    # a bind onto itself, or a mount that never happened. That is a defect whatever the
    # disk size, and it is not the one-partition layout above.
    echo "ERROR: /var/orion/data is mounted but on the same device as / (device ${DEV_ROOT}) - it is not a partition"
    claim "split-layout" "the installed system keeps its changes on a second partition (/var/orion/data is mounted but on the same device as /, ${DEV_ROOT})" "install-logs/serial-boot2.log" "failed"
  elif [ "$DEV_HOME" = "$DEV_DATA" ] && [ "$DEV_SHARE" = "$DEV_DATA" ] && [ "$DEV_ETC" = "$DEV_DATA" ] && [ "$DEV_LIB" = "$DEV_DATA" ] && [ "$DEV_CACHE" = "$DEV_DATA" ] && [ "$DEV_LISTS" = "$DEV_DATA" ]; then
    echo "OK: /home, /usr/share/orion, /etc/orion, /var/lib/orion, /var/cache/apt and /var/lib/apt/lists are all on device ${DEV_DATA}, the base is device ${DEV_ROOT}"
    claim "split-layout" "the installed system keeps its changes on a second partition (root ${SRC_ROOT:-?} device ${DEV_ROOT}; home, share, etc, lib, apt cache and apt lists all device ${DEV_DATA} on ${SRC_DATA:-?})" "install-logs/serial-boot2.log" "proven"
  else
    echo "ERROR: some paths are not on the data partition: home=${DEV_HOME:-unread} share=${DEV_SHARE:-unread} etc=${DEV_ETC:-unread} lib=${DEV_LIB:-unread} cache=${DEV_CACHE:-unread} lists=${DEV_LISTS:-unread} data=${DEV_DATA:-unread}"
    claim "split-layout" "the installed system keeps its changes on a second partition (only some paths moved: home ${DEV_HOME:-unread}, share ${DEV_SHARE:-unread}, etc ${DEV_ETC:-unread}, lib ${DEV_LIB:-unread}, apt cache ${DEV_CACHE:-unread}, apt lists ${DEV_LISTS:-unread}, against data ${DEV_DATA:-unread})" "install-logs/serial-boot2.log" "failed"
  fi
  if printf '%s' "${SPLIT_CHECK:-}" | grep -q 'matches its record'; then
    echo "OK: the base check agrees with the recorded base"
    claim "split-base-version" "the installed system records which base it is and the boot check agrees with the record (${SPLIT_CHECK})" "install-logs/serial-boot2.log" "proven"
  elif printf '%s' "${SPLIT_CHECK:-}" | grep -q 'MISMATCH'; then
    echo "ERROR: the base check says this base is not the one recorded"
    claim "split-base-version" "the installed system records which base it is and the boot check agrees with the record (the check reports a mismatch: ${SPLIT_CHECK})" "install-logs/serial-boot2.log" "failed"
  else
    echo "ERROR: the base check gave no reading: ${SPLIT_CHECK:-unread}"
    claim "split-base-version" "the installed system records which base it is and the boot check agrees with the record (the check gave no reading: ${SPLIT_CHECK:-unread}; record ${SPLIT_VERSION:-unread})" "install-logs/serial-boot2.log" "unproven"
  fi
else
  echo "ERROR: the split stage did not finish"
  claim "split-layout" "the installed system keeps its changes on a second partition (the stage did not finish) - nothing is known about the layout" "install-logs/serial-boot2.log" "unproven"
  claim "split-base-version" "the installed system records which base it is and the boot check agrees with the record (the stage did not finish) - nothing is known" "install-logs/serial-boot2.log" "unproven"
fi

# ---------------------------------------------------------------- split mode ---
# The second disk size. Everything above this line has already measured the layout; what
# this adds is the part a 24 GB machine cannot show: a data partition that exists, the
# changes sitting on it by device, and the same changes still there after a reboot -
# which is the claim the partition is for. The marker is written on the installed
# machine, the machine is rebooted, and the file is read back with the device it is on.
if [ "$STAGES" = "split" ]; then
  note "split mode: the changes are on their own device, and they survive a reboot"
  if run_step splitmark "$STEP_TIMEOUT" <<'EOS'
(echo orion-split-marker > /home/orion-split-marker && sync) 2>/dev/null
echo "SMARK_WRITE=$([ -f /home/orion-split-marker ] && echo ok || echo missing)"
echo "SMARK_HOME_DEV=$(stat -c %d /home 2>/dev/null)"
echo "SMARK_FILE_DEV=$(stat -c %d /home/orion-split-marker 2>/dev/null)"
echo "SMARK_DATA_DEV=$(stat -c %d /var/orion/data 2>/dev/null)"
echo "SMARK_ROOT_DEV=$(stat -c %d / 2>/dev/null)"
echo "SMARK_PARTS=$(sfdisk -d /dev/vda 2>/dev/null | grep -c '^/dev/vda[0-9]')"
echo "SMARK_ROOT_MB=$(df -Pm / 2>/dev/null | awk 'NR==2 {print $2}')"
echo "SMARK_DATA_MB=$(df -Pm /var/orion/data 2>/dev/null | awk 'NR==2 {print $2}')"
echo "SMARK_LAYOUT=$(grep -o 'ORION_LAYOUT[^|]*' /root/.installer-syslog 2>/dev/null | tail -1)"
echo ORIONSTEP_splitmark
EOS
  then
    sm(){ grep -o "SMARK_$1=.*" "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r'; }
    SM_WRITE="$(sm WRITE)"; SM_FILE="$(sm FILE_DEV)"; SM_DATA="$(sm DATA_DEV)"
    SM_ROOT="$(sm ROOT_DEV)"; SM_PARTS="$(sm PARTS)"; SM_RMB="$(sm ROOT_MB)"
    SM_DMB="$(sm DATA_MB)"; SM_LAYOUT="$(sm LAYOUT)"
    echo "split mode: wrote ${SM_WRITE:-unread}; file dev ${SM_FILE:-unread}, data dev ${SM_DATA:-unread}, root dev ${SM_ROOT:-unread}, partitions ${SM_PARTS:-unread}, root ${SM_RMB:-unread} MB, data ${SM_DMB:-unread} MB"
    echo "split mode: installer said ${SM_LAYOUT:-nothing readable}"
  else
    SM_WRITE=""; SM_FILE=""; SM_DATA=""; SM_ROOT=""; SM_PARTS=""; SM_RMB=""; SM_DMB=""; SM_LAYOUT=""
    echo "ERROR: the marker stage did not finish"
  fi
  # The reboot is the test. A bind mount that only exists in the running kernel is a
  # bind mount that disappears on the next boot, and his files would land on the base.
  ser --send "echo orion | sudo -S systemctl reboot" --timeout 20 || true
  w=0
  while [ "$w" -lt 180 ] && kill -0 "$Q" 2>/dev/null; do sleep 5; w=$((w + 5)); done
  stopq
  sleep 2
  CURLOG=$WORK/serial-boot5.log; : > "$CURLOG"
  start_installed_vm
  sleep 8
  shot2 "$SHOTS/60-split-desktop.ppm"
  wait_shell || true
  if run_step splitafter "$STEP_TIMEOUT" <<'EOS'
echo "SMARK_AFTER=$(cat /home/orion-split-marker 2>/dev/null | tr -d '\n')"
echo "SMARK_AFTER_DEV=$(stat -c %d /home/orion-split-marker 2>/dev/null)"
echo "SMARK_AFTER_SRC=$(findmnt -no SOURCE /home 2>/dev/null)"
echo "SMARK_AFTER_DATA=$(stat -c %d /var/orion/data 2>/dev/null)"
echo "SMARK_AFTER_ROOT=$(stat -c %d / 2>/dev/null)"
echo "SMARK_AFTER_BINDS=$(grep -c 'bind' /etc/fstab 2>/dev/null)"
echo ORIONSTEP_splitafter
EOS
  then
    sa(){ grep -o "SMARK_$1=.*" "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r'; }
    A_TEXT="$(sa AFTER)"; A_DEV="$(sa AFTER_DEV)"; A_SRC="$(sa AFTER_SRC)"
    A_DATA="$(sa AFTER_DATA)"; A_ROOT="$(sa AFTER_ROOT)"; A_BINDS="$(sa AFTER_BINDS)"
    echo "split mode after the reboot: marker '${A_TEXT:-unread}' on device ${A_DEV:-unread} (home from ${A_SRC:-unread}); data dev ${A_DATA:-unread}, root dev ${A_ROOT:-unread}, ${A_BINDS:-unread} bind lines in fstab"
    if [ "${A_TEXT:-}" = "orion-split-marker" ] && [ -n "${A_DEV:-}" ] && [ -n "${A_DATA:-}" ] && [ "$A_DEV" = "$A_DATA" ] && [ "${A_DEV:-x}" != "${A_ROOT:-y}" ]; then
      echo "OK: the marker written to /home before the reboot is on the data partition after it"
      claim "split-persists" "a file written to /home before a reboot is on the data partition after it (device ${A_DEV} against root ${A_ROOT}, /home from ${A_SRC:-unread}, ${A_BINDS:-unread} bind lines in fstab)" "install-60-split-desktop.png" "proven"
    elif [ "${A_TEXT:-}" = "orion-split-marker" ]; then
      echo "ERROR: the marker survived but not on a device of its own: file device ${A_DEV:-unread}, data ${A_DATA:-unread}, root ${A_ROOT:-unread}"
      claim "split-persists" "a file written to /home before a reboot is on the data partition after it (it survived, but on device ${A_DEV:-unread} against data ${A_DATA:-unread} and root ${A_ROOT:-unread})" "install-60-split-desktop.png" "failed"
    else
      echo "ERROR: the marker was not there after the reboot: '${A_TEXT:-unread}'"
      claim "split-persists" "a file written to /home before a reboot is on the data partition after it (the file read '${A_TEXT:-nothing}' after the reboot)" "install-60-split-desktop.png" "failed"
    fi
  else
    echo "ERROR: the stage after the reboot did not finish"
    claim "split-persists" "a file written to /home before a reboot is on the data partition after it (the stage after the reboot did not finish, so nothing is known)" "" "unproven"
  fi
  if [ -n "${SM_PARTS:-}" ] && [ "${SM_PARTS:-0}" -ge 3 ] 2>/dev/null && [ -n "${SM_DATA:-}" ] && [ "${SM_DATA:-x}" != "${SM_ROOT:-y}" ]; then
    echo "OK: ${SM_PARTS} partitions, root ${SM_RMB:-unread} MB on device ${SM_ROOT}, data ${SM_DMB:-unread} MB on device ${SM_DATA}"
    claim "split-two-partitions" "a disk this size gets a data partition and the changes are on it (${SM_PARTS} partitions, root ${SM_RMB:-unread} MB device ${SM_ROOT}, data ${SM_DMB:-unread} MB device ${SM_DATA}; installer: ${SM_LAYOUT:-not readable})" "install-60-split-desktop.png" "proven"
  else
    echo "ERROR: no data partition on this disk: partitions ${SM_PARTS:-unread}, root dev ${SM_ROOT:-unread}, data dev ${SM_DATA:-unread}"
    claim "split-two-partitions" "a disk this size gets a data partition and the changes are on it (partitions ${SM_PARTS:-unread}, root device ${SM_ROOT:-unread}, data device ${SM_DATA:-unread})" "install-60-split-desktop.png" "failed"
  fi
  convert_shots
  SUMMARY_WHY="split mode: the 64 GB layout, and the marker after a reboot"
  print_summary
  if [ "${#FAILED[@]}" -gt 0 ] || [ "${#UNPROVEN[@]}" -gt 0 ]; then
    exit 1
  fi
  exit 0
fi

note "stage 4: what the installed system says about its own kernel"
if run_step state "$STEP_TIMEOUT" <<'EOS'
set -x
cat /etc/orion-installed
uname -r
apt-mark showhold
apt-get -s upgrade 2>&1 | grep -i '^Inst linux' || echo "simulated upgrade: no kernel change"
grep '^menuentry' /boot/grub/grub.cfg | head -12
systemctl is-enabled unattended-upgrades 2>&1 || true
systemctl is-enabled serial-getty@ttyS0 2>&1 || true
grep -c 'orion.serial=1' /proc/cmdline || true
echo ORIONSTEP_state
EOS
then
  echo "OK: read the installed system's state"
  claim "state" "the installed system reports its own kernel, holds and menu" "install-logs/serial-boot2.log" "proven"
else
  echo "ERROR: could not read the installed system's state"
  claim "state" "the installed system reports its own kernel, holds and menu" "install-logs/serial-boot2.log" "failed"
fi

note "stage 4b: performance state, read back from the booted installed system"
if run_step perf "$STEP_TIMEOUT" <<'EOS'
echo "PERF_NPROC_ALL=$(nproc --all) PERF_NPROC_ONLINE=$(nproc)"
echo "PERF_OFFLINE=[$(cat /sys/devices/system/cpu/offline 2>/dev/null)]"
if grep -qE '(^| )(maxcpus=|nosmt|isolcpus=)' /proc/cmdline; then echo PERF_CMDLINE=restricted; else echo PERF_CMDLINE=clean; fi
echo "PERF_GOVERNORS=$(cat /sys/devices/system/cpu/cpufreq/policy*/scaling_governor 2>/dev/null | sort -u | tr '\n' ',')"
for d in power-profiles-daemon tlp auto-cpufreq; do echo "PERF_DAEMON_$d=$(systemctl is-active $d 2>&1 | head -1)"; done
echo "PERF_SERVICE=$(systemctl is-active orion-performance.service 2>&1 | head -1)"
echo "PERF_ENABLED=$(systemctl is-enabled orion-performance.service 2>&1 | head -1)"
echo "PERF_UNITSTATE=$(systemctl show -p ActiveState -p SubState -p Result -p ExecMainStatus --value orion-performance.service 2>&1 | tr '\n' ',' )"
echo "PERF_JOURNAL=$(journalctl -u orion-performance.service -n 4 --no-pager 2>&1 | tr '\n' '|' | tail -c 400)"
echo "PERF_PERFJS=$(test -s /usr/share/orion/shell/perf.js && echo present || echo missing)"
/usr/bin/orion-perf report; echo "PERF_RC=$?"
# The comparison is made where both values live, and only the verdict crosses the
# serial line. Two runs in a row had the console duplicate a character inside a
# 64-character hash, and a hash read off a console cannot be trusted to be the
# hash the system has.
echo "SHELL_MATCH=$(python3 -c "
import json,hashlib
try:
    want=json.load(open('/usr/share/orion/shell/SHELL-PROVENANCE.json'))['files']['index.html']['sha256']
    got=hashlib.sha256(open('/usr/share/orion/shell/index.html','rb').read()).hexdigest()
    print('yes' if want==got else 'no:'+got[:12])
except Exception as e:
    print('error:'+type(e).__name__)
" 2>&1 | tail -1)"
echo "SHELL_SHA=$(sha256sum /usr/share/orion/shell/index.html 2>/dev/null | cut -c1-16)"
echo "SHELL_ASSETS=$(ls /usr/share/orion/shell/manifest.webmanifest /usr/share/orion/shell/version.json /usr/share/orion/shell/icon-256.png /usr/share/orion/shell/orion-tile-96.png /usr/share/orion/shell/orion-icons.js 2>/dev/null | wc -l)"
echo "SHELL_API=$(grep -c '__orion' /usr/share/orion/shell/index.html 2>/dev/null || true)"
echo "SHELL_BUILD=$(python3 -c "import json;print(json.load(open('/usr/share/orion/shell/SHELL-PROVENANCE.json')).get('build',''))" 2>/dev/null)"
echo ORIONSTEP_perf
EOS
then
  PERF_RC="$(grep -o 'PERF_RC=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  PERF_CMD="$(grep -o 'PERF_CMDLINE=[a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  PERF_DAE="$(grep -c 'PERF_DAEMON_[a-z-]*=active' "$CURLOG")"
  PERF_JS="$(grep -o 'PERF_PERFJS=[a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  echo "performance read-back: orion-perf exit ${PERF_RC:-?}, cmdline ${PERF_CMD:-?}, power daemons active ${PERF_DAE:-?}, perf.js ${PERF_JS:-?}"
  # exit 0 = kernel confirms maximum. exit 3 = no cpufreq in this VM: cores were
  # read, the frequency policy was not, and that is NOT a pass.
  if [ "${PERF_RC:-}" = 0 ] && [ "$PERF_CMD" = clean ] && [ "$PERF_DAE" = 0 ] && [ "$PERF_JS" = present ]; then
    claim "performance" "all cores online, performance governor, turbo, no power daemon (read back after boot)" "install-logs/serial-boot2.log" "proven"
  elif [ "${PERF_RC:-}" = 3 ] && [ "$PERF_CMD" = clean ] && [ "$PERF_DAE" = 0 ] && [ "$PERF_JS" = present ]; then
    echo "NOTE: cores, cmdline, power daemons and perf.js confirmed; governor/turbo/EPP cannot be read in a VM (no cpufreq)"
    claim "performance" "cores/cmdline/daemons/perf.js read back; governor, turbo, EPP unverifiable in a VM" "install-logs/serial-boot2.log" "limit"
  else
    claim "performance" "all cores online, performance governor, turbo, no power daemon (read back after boot)" "install-logs/serial-boot2.log" "failed"
  fi
else
  echo "ERROR: could not read the performance state"
  claim "performance" "performance state read back after boot" "install-logs/serial-boot2.log" "failed"
fi

# whether this machine can host Android at all: the kernel driver, the device node,
# and the filesystem Waydroid allocates its own binder nodes from. Nothing here
# installs anything; it is the gate that says whether Waydroid is even possible on
# this ISO, and it is reported as its own line rather than assumed.
note "stage 4b2: whether this machine can host Android at all"
if run_step android 300 <<'EOS'
set +e
modprobe binder_linux 2>&1; echo "BINDER_MOD_RC=$?"
ls -l /dev/binder /dev/hwbinder /dev/vndbinder 2>&1 | sed 's/^/BINDER_DEV= /'
echo "BINDER_FS=[$(grep -w binder /proc/filesystems | head -1)]"
mkdir -p /tmp/binderfs; mount -t binder binder /tmp/binderfs 2>&1; echo "BINDERFS_MOUNT_RC=$?"
echo "BINDERFS_WHY=[$(dmesg 2>/dev/null | tail -5 | tr '\n' '|' | tail -c 300)]"
ls /tmp/binderfs 2>&1 | sed 's/^/BINDERFS_NODE= /'
umount /tmp/binderfs 2>/dev/null
# binderfs is not in this kernel (/proc/filesystems has no binder), so the device
# nodes have to come from the module itself. Debian builds it with only "binder"
# and the names can be given when it is loaded; Waydroid needs all three.
modprobe -r binder_linux 2>&1; echo "BINDER_UNLOAD_RC=$?"
# modprobe on a module that is still loaded returns 0 and applies nothing, so the
# reload's rc proves nothing on its own. Prove it unloaded, then load it with names.
if [ "$(grep -c '^binder_linux ' /proc/modules 2>/dev/null)" = 0 ]; then
  modprobe binder_linux devices=binder,hwbinder,vndbinder 2>&1; echo "BINDER_RELOAD_RC=$?"
else
  echo "BINDER_RELOAD_RC=loaded"
  echo "BINDER_RELOAD_WHY=the module was still loaded, so the device names were never applied"
fi
ls -l /dev/binder /dev/hwbinder /dev/vndbinder 2>&1 | sed 's/^/BINDER_DEV3= /'
echo "ANDROID_KO=[$(find /lib/modules/$(uname -r) -name 'binder*ko*' 2>/dev/null | tr '\n' ' ')]"
# WHY THERE IS NO MODULE, IN THE ROW RATHER THAN IN A BUILD LOG. The image hook that compiles binder
# writes its own refusal to /usr/share/orion/android/STATE ("unavailable: binder_linux.ko did not
# compile against 6.1.0-x: <error>") and the build carries on. Without this line a module that never
# compiled reads as "modprobe rc 1" in the row, which names the symptom and not the cause.
echo "ANDROID_STATE=[$(cat /usr/share/orion/android/STATE 2>/dev/null | tr '\n' '|' | tr '|' '/' | cut -c1-300)]"
echo "ANDROID_WAYLAND=[$(dpkg -l cage waydroid 2>/dev/null | grep '^ii' | awk '{printf "%s ", $2}')]"
echo ORIONSTEP_android
EOS
then
  BINDER_RC="$(grep -o 'BINDER_MOD_RC=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  # Count the nodes that exist, not the lines that mention them: ls prints one line
  # per argument and prefixes its own errors the same way, so a missing node counted
  # as a present one and one node read as three.
  BINDER_DEV="$(grep 'BINDER_DEV= ' "$CURLOG" | tail -3 | grep -c 'BINDER_DEV= c')"
  BINDERFS_RC="$(grep -o 'BINDERFS_MOUNT_RC=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  # Whether binderfs exists at all is the fact that decides the Android goal on this
  # kernel, and it was measured but never printed: the row said "mount rc 32" and no
  # one could tell a kernel without binderfs from a mount that was refused. These two
  # lines are the machine's own answer, in the job log where a reader can see them.
  BINDER_FS="$(grep -o 'BINDER_FS=\[[^]]*\]' "$CURLOG" | tail -1 | sed 's/^BINDER_FS=//')"
  BINDERFS_WHY="$(grep -o 'BINDERFS_WHY=.*' "$CURLOG" | tail -1 | sed 's/^BINDERFS_WHY=//' | cut -c1-300)"
  echo "android probe: modprobe rc ${BINDER_RC:-?}, binder device nodes ${BINDER_DEV:-?}, binderfs mount rc ${BINDERFS_RC:-?}, /proc/filesystems says ${BINDER_FS:-unread}"
  echo "android probe: dmesg tail at the mount ${BINDERFS_WHY:-unread}"
  ANDROID_KO="$(grep -o 'ANDROID_KO=\[.*\]' "$CURLOG" | tail -1)"
  ANDROID_WL="$(grep -o 'ANDROID_WAYLAND=\[.*\]' "$CURLOG" | tail -1)"
  ANDROID_STATE="$(grep -o 'ANDROID_STATE=\[.*\]' "$CURLOG" | tail -1 | sed 's/^ANDROID_STATE=//')"
  echo "android probe: modprobe rc ${BINDER_RC:-?}, binder device nodes ${BINDER_DEV:-?}, binderfs mount rc ${BINDERFS_RC:-?}"
  echo "android probe: ${ANDROID_KO:-ANDROID_KO=?} ${ANDROID_WL:-ANDROID_WAYLAND=?}"
  if [ "${BINDER_RC:-1}" = 0 ] && [ "${BINDER_DEV:-0}" -ge 1 ]; then
    claim "android-binder" "the installed kernel loads the Android binder driver and exposes /dev/binder" "install-logs/serial-boot2.log" "proven"
  else
    claim "android-binder" "the installed kernel loads the Android binder driver and exposes /dev/binder (modprobe rc ${BINDER_RC:-?}; the image says ${ANDROID_STATE:-nothing about why})" "install-logs/serial-boot2.log" "failed"
  fi
  BINDER_RELOAD="$(grep -o 'BINDER_RELOAD_RC=[0-9a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  BINDER_UNLOAD="$(grep -o 'BINDER_UNLOAD_RC=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  # The last probe block only. grep -c over the whole transcript counts every earlier
  # boot's answer too, which is how the same machine read 2 one run and 1 the next.
  BINDER_NODES="$(grep 'BINDER_DEV3=' "$CURLOG" | tail -3 | grep -c 'BINDER_DEV3= c')"
  BINDER_MISSING="$(grep 'BINDER_DEV3=' "$CURLOG" | tail -3 | grep -v 'BINDER_DEV3= c' | grep -o '/dev/[a-z]*' | sort -u | tr '\n' ' ')"
  BINDER_RELOAD_WHY="$(grep -o 'BINDER_RELOAD_WHY=[^\r]*' "$CURLOG" | tail -1 | cut -d= -f2-)"
  echo "android probe: reload with three device names rc ${BINDER_RELOAD:-?}, nodes present ${BINDER_NODES:-?} of 3, missing: ${BINDER_MISSING:-none named}${BINDER_RELOAD_WHY:+ ($BINDER_RELOAD_WHY)}"
  echo "android probe: unload rc ${BINDER_UNLOAD:-?}"
  if [ "${BINDER_RELOAD:-1}" = 0 ] && [ "${BINDER_NODES:-0}" -ge 3 ]; then
    claim "android-binder-nodes" "binder, hwbinder and vndbinder all exist, which is what Waydroid asks for" "install-logs/serial-boot2.log" "proven"
  elif [ "${BINDER_RELOAD:-1}" != 0 ]; then
    # The probe's own precondition, not the machine's answer. It unloads the module and
    # reloads it with devices=binder,hwbinder,vndbinder, and if the unload does not happen
    # the device names are never applied - so "1 of 3 present" measures the probe, not the
    # kernel. Reported as failed it read like a product defect for two runs. Unproven, with
    # the unload rc named: it was computed and never printed, so nobody could tell whether
    # the module was in use or the command was refused.
    claim "android-binder-nodes" "binder, hwbinder and vndbinder all exist, which is what Waydroid asks for (not measured: the probe could not reload the module to apply the device names - unload rc ${BINDER_UNLOAD:-?}, reload rc ${BINDER_RELOAD:-?}${BINDER_RELOAD_WHY:+ ($BINDER_RELOAD_WHY)}, ${BINDER_NODES:-?} of 3 present before it)" "install-logs/serial-boot2.log" "unproven"
  else
    claim "android-binder-nodes" "binder, hwbinder and vndbinder all exist, which is what Waydroid asks for (${BINDER_NODES:-?} of 3 present, missing: ${BINDER_MISSING:-none named}, rc ${BINDER_RELOAD:-?}${BINDER_RELOAD_WHY:+ - $BINDER_RELOAD_WHY})" "install-logs/serial-boot2.log" "failed"
  fi
  if [ "${BINDERFS_RC:-1}" = 0 ]; then
    claim "android-binderfs" "binderfs mounts, so Waydroid can make its own binder nodes" "install-logs/serial-boot2.log" "proven"
  else
    # THE ROW CARRIES THE REASON, NOT ONLY THE NUMBER. "mount rc 32" alone cannot tell a kernel
    # built without binderfs from a mount that was refused, and those are different fixes. The probe
    # already prints /proc/filesystems and the dmesg tail; both go in the row so the next reader does
    # not have to find the job log to know which machine this is.
    claim "android-binderfs" "binderfs mounts, so Waydroid can make its own binder nodes (mount rc ${BINDERFS_RC:-?}; /proc/filesystems says ${BINDER_FS:-unread}; dmesg tail ${BINDERFS_WHY:-unread}; the image says ${ANDROID_STATE:-nothing about why})" "install-logs/serial-boot2.log" "limit"
  fi
else
  echo "ERROR: could not run the Android gate on the installed system"
  claim "android-binder" "the installed kernel loads the Android binder driver and exposes /dev/binder" "install-logs/serial-boot2.log" "unproven"
fi

# the desktop the user sees is the deployed ORION shell, byte for byte
SHELL_SHA="$(grep -o 'SHELL_SHA=[0-9a-f]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
SHELL_MATCH="$(grep -o 'SHELL_MATCH=[a-z0-9:]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
SHELL_ASSETS="$(grep -o 'SHELL_ASSETS=[0-9]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
SHELL_API="$(grep -o 'SHELL_API=[0-9]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
SHELL_BUILD="$(grep -o 'SHELL_BUILD=[a-z0-9.-]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
echo "shell read-back: verdict ${SHELL_MATCH:-?} (index.html ${SHELL_SHA:-?}) assets ${SHELL_ASSETS:-?} shell-api-hits ${SHELL_API:-?}"
if [ -z "$SHELL_MATCH" ]; then
  claim "shell" "the installed system carries the deployed ORION shell, hash for hash" "install-logs/serial-boot2.log" "unproven"
elif [ "$SHELL_MATCH" = yes ] && [ "${SHELL_ASSETS:-0}" = 5 ] && [ "${SHELL_API:-0}" -ge 1 ]; then
  claim "shell" "the installed system carries the deployed ORION shell (${SHELL_BUILD:-build unknown}), index.html matches the recorded hash" "install-logs/serial-boot2.log" "proven"
else
  # A row that says "the check said yes" and reads failed is worse than an unmeasured row: it
  # looks like a verdict and names nothing. Run 51347795246 printed "verdict yes ... shell-api-hits
  # ?" and then failed, because the api count was unreadable and the row never said so. The row
  # now names each part it could not confirm.
  WHY=""
  case "${SHELL_MATCH:-}" in yes) ;; *) WHY="the hash comparison said ${SHELL_MATCH:-nothing}" ;; esac
  case "${SHELL_ASSETS:-}" in 5) ;; *) WHY="${WHY:+$WHY; }the asset count read ${SHELL_ASSETS:-nothing}, not 5" ;; esac
  case "${SHELL_API:-}" in
    ''|*[!0-9]*) WHY="${WHY:+$WHY; }the shell's own API answered ${SHELL_API:-nothing}, which is not a number of hits" ;;
    *) [ "$SHELL_API" -ge 1 ] || WHY="${WHY:+$WHY; }the shell's own API answered 0 times and at least one is needed" ;;
  esac
  claim "shell" "the installed system carries the deployed ORION shell (${SHELL_BUILD:-build unknown}, index.html ${SHELL_SHA:-unread}) and the check could not confirm it: ${WHY:-no reason was recorded}" "install-logs/serial-boot2.log" "failed"
fi

# --------------------------- first boot: the machine completes itself ----
# Three boots of the same installed disk, in the order a person meets them: no
# network at all, a link so slow it makes no progress, and a normal one. What
# matters is what each looks like on the screen, and that none of them leaves a
# machine that cannot be used.
note "stage 4c: the first boot with no network at all"
run_step fb_reset 180 <<'EOS'
# The state file is written by the first boot every time a program finishes. Deleting
# it while the previous boot's copy is still running let that process write it back
# mid-reset, and the no-network boot then started from net=up, phase=installing and
# carried on installing. Stop it first, then delete what it was writing.
# stopq is the harness's, not the machine's: typed into the guest it was one line of
# "stopq: not found" that stopped nothing. The copy is stopped here, in the guest, and
# the count has to reach zero before the file is deleted - the session's own .xinitrc
# starts a second copy behind the desktop.
pkill -f orion-firstboot 2>/dev/null || true
for i in $(seq 1 15); do [ "$(pgrep -c -f orion-firstboot 2>/dev/null || true)" = 0 ] && break; sleep 1; done
rm -f /var/lib/orion/firstboot.json /var/lib/orion/firstboot.json.new
# Run 48720017785 stopped this machine 1.4 seconds after this step returned, and the
# delete was still in the page cache: the no-network boot read the previous boot's
# net=up, phase=complete out of the file this step had removed, and the row reported it
# as that boot's own answer. sync puts the delete on the disk before the machine goes
# away, and the check says whether the file is gone instead of assuming it.
sync
if [ -e /var/lib/orion/firstboot.json ]; then echo "FB_RESET=still-there"; else echo "FB_RESET=gone"; fi
echo "STATE_DIR=$(ls /var/lib/orion 2>/dev/null | tr '\n' ' ')"
echo ORIONSTEP_fb_reset
EOS
FB_RESET="$(grep -o 'FB_RESET=[a-z-]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
if [ -z "$FB_RESET" ]; then
  echo "reset: the step's own line never reached $CURLOG, so whether the file is gone is unread"
else
  echo "reset: the state file is $FB_RESET"
fi
stopq
CURLOG=$WORK/serial-boot-nonet.log; : > "$CURLOG"
NIC_OVERRIDE="-nic none"
start_installed_vm
NIC_OVERRIDE=""

if wait_shell; then
  run_step fb_desk 360 <<'EOS'
# The frames these two rows name are the only thing that shows what a person saw, and
# 45 seconds after power-on this machine is still at GRUB: run 48720017785's
# 32-no-network.png and 32b are the SeaBIOS screen - 1,020,463 black pixels and 3,537
# grey ones - so the row that says "the desktop is still there" was claimed proven on a
# picture of the firmware. Wait for a window to exist, and say how long it took: a
# first boot that takes minutes to show a desktop with no link is a fact worth having.
i=0; n=0
while [ "$i" -lt 60 ]; do
  n=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | wc -l)
  [ "$n" -ge 1 ] && break
  sleep 5; i=$((i+1))
done
echo "DESK_AFTER=$(cut -d. -f1 /proc/uptime)s DESK_WINS=$n"
echo ORIONSTEP_fb_desk
EOS
  DESK_AFTER="$(grep -o 'DESK_AFTER=[0-9]*s' "$CURLOG" | tail -1 | cut -d= -f2)"
  echo "no network: a window was there after ${DESK_AFTER:-?}"
  # A window existing is not the screen being painted. On 50470544643 both frames named by this
  # row were taken while the machine still showed the ORBIT logo on a black field - 32 is a
  # cursor on black, 32b is the splash - and the setup card, which the window list already had,
  # did not appear on screen until later (install-34-installing.png shows it complete, with the
  # desktop behind it). So the frames are taken until the screen is actually painted, and how
  # long that took is part of what this row says.
  PAINT_WAIT=0; C=0
  for _try in $(seq 1 24); do
    shot2 "$SHOTS/32-no-network.ppm"
    C="$(frame_colours "$SHOTS/32-no-network.ppm")"
    [ "${C:-0}" -ge 500 ] && break
    PAINT_WAIT=$((PAINT_WAIT + 5)); sleep 5
  done
  echo "no network: the screen was painted after ${PAINT_WAIT}s more (${C:-0} colours)"
  sleep 5
  shot2 "$SHOTS/32b-no-network.ppm"
  # Pixels from the machine itself. A qemu screendump that comes back black says nothing
  # about what the guest is drawing, and the window list beside it says the card is there
  # with a sane geometry - two different defects produce that same pair of readings (a
  # guest that paints nothing, or a harness photographing a display the guest is not
  # drawing to), and only one of them is the product's. Gdk is on the disc for the shell,
  # so the guest can answer for its own screen without anything being installed.
  run_step fb_root 180 <<'EOS'
export DISPLAY=:0
xrandr --current 2>/dev/null | head -2 | sed 's/^/XRANDR=/'
xwininfo -root -tree 2>/dev/null | grep -i 'orion' | head -4 | sed 's/^/XWIN=/'
python3 - <<'PYR' 2>/dev/null || echo "ROOTSHOT=unavailable"
import os
import gi
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk
w = Gdk.get_default_root_window()
if w is None:
    print("ROOTSHOT=nowindow")
    raise SystemExit
width, height = w.get_width(), w.get_height()
pb = Gdk.pixbuf_get_from_window(w, 0, 0, width, height)
if pb is None or width < 1 or height < 1:
    print("ROOTSHOT=empty %dx%d" % (width, height))
    raise SystemExit
pb.savev("/tmp/root.png", "png", [], [])
px = pb.get_pixels()
stride = pb.get_rowstride()
ch = pb.get_n_channels()
cols = set()
for i in range(0, width * height, 997):
    row, col = divmod(i, width)
    off = row * stride + col * ch
    cols.add(bytes(px[off:off + 3]))
print("ROOTSHOT=%dx%d sampled_colours=%d bytes=%d" % (width, height, len(cols), os.path.getsize("/tmp/root.png")))
PYR
echo ORIONSTEP_fb_root
EOS
  ROOTSHOT="$(grep -oE 'ROOTSHOT=[0-9]+x[0-9]+ sampled_colours=[0-9]+ bytes=[0-9]+|ROOTSHOT=(unavailable|nowindow|empty[^ |]*)' "$CURLOG" | tail -1)"
  XRANDR_LINE="$(grep -o 'XRANDR=.*' "$CURLOG" | tail -1)"
  echo "guest screen: ${ROOTSHOT:-no answer}${XRANDR_LINE:+ [$XRANDR_LINE]}"
  run_step fb_nonet 600 <<'EOS'
# the first boot starts behind the desktop, so wait for it to have written
# something rather than sampling one moment and reporting that moment as nothing
i=0
FB=/var/lib/orion/firstboot.json
while [ ! -s "$FB" ] && [ "$i" -lt 60 ]; do sleep 5; i=$((i+1)); done
echo "FB_WAITED=$((i*5))s"
# The file exists from the machine's first second, and its first content is the state
# the first boot writes before it has looked at anything: net=unknown, phase=checking.
# Reading it the moment it appears measures this harness's timing, not the machine.
# Run 49967370759 reported "it reports: unknown checking False" about a first boot whose
# own log had already said "no network: waiting" - the gate sampled the machine while it
# was still deciding. So wait for the machine to settle its own answer, and say how long
# that took, so a slow machine and a silent one stay different readings.
j=0
SETTLED=no
while [ "$j" -lt 24 ]; do
  SETTLED=$(python3 -c "import json;d=json.load(open('/var/lib/orion/firstboot.json'));print('yes' if d.get('net') not in (None,'unknown') and d.get('phase') not in (None,'start','checking') else 'no')" 2>/dev/null || echo no)
  [ "$SETTLED" = "yes" ] && break
  sleep 5; j=$((j+1))
done
echo "FB_SETTLED_AFTER=$((j*5))s settled=$SETTLED"
# Whether this file is this boot's answer at all. A state written by an earlier boot
# reads exactly like a fresh one, and run 48720017785 judged the previous boot's
# net=up, phase=complete as this boot's first boot with no network interface at all.
# The boot's own start time is the line: a file older than it is not a measurement.
UP=$(cut -d. -f1 /proc/uptime)
BOOT_EPOCH=$(( $(date +%s) - UP ))
MT=$(stat -c %Y "$FB" 2>/dev/null || echo 0)
if [ "$MT" -ge "$BOOT_EPOCH" ]; then FRESH=yes; else FRESH=no; fi
echo "FB_FRESH=$FRESH FB_WRITTEN=$(( $(date +%s) - MT ))s_ago BOOT_UP=${UP}s"
# A sentence, not a traceback. Run 48455452859's row read "it reports: Traceback ...
# JSONDecodeError: Expecting value: line 1 column 1" - the file existed and was empty
# when it was read, and a traceback in a table says nothing about the machine. There
# are three answers and each one says which it is: the state is there, the first boot
# has not written it yet, or it is there and cannot be read.
if [ ! -s "$FB" ]; then
  echo "NET_STATE=the first boot had not written its state yet (no $FB after $((i*5))s)"
elif ! python3 -c "import json;json.load(open('$FB'))" 2>/dev/null; then
  echo "NET_STATE=the first boot's state file is there but not readable yet ($(wc -c < "$FB" 2>/dev/null) bytes)"
else
  echo "NET_STATE=$(python3 -c "import json;d=json.load(open('$FB'));print(d.get('net'),d.get('phase'),d.get('done'))" 2>&1 | tr '\n' ' ')"
fi
echo "FB_AUTOSTART=[$(ls /etc/xdg/autostart/ 2>/dev/null | tr '\n' ' ')]"
echo "FB_RUNNING=[$(pgrep -af orion-firstboot 2>/dev/null | tr '\n' '|' | tail -c 200)]"
echo "FB_LOG=[$(tail -8 /var/log/orion-firstboot.log 2>&1 | tr '\n' '|' | tail -c 600)]"
echo "FB_DIR=[$(ls /var/lib/orion/ 2>&1 | tr '\n' ' ')]"
echo "PRISM=$(dpkg -s prism 2>/dev/null | head -2 | tr '\n' ' ' || echo not-installed)"
echo "DESKTOP=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | wc -l)"
# The card's title is translated (orion-firstboot: t("ORION setup", "إعداد ORION")), and
# an Arabic desktop is the default here. A matcher that only knows the English string calls
# the same window absent: run 49587457974 read "no ORION setup window; no geometry" while
# the window list on that machine said top=[إعداد ORION] and the state said no-network.
echo "SETUP_WINDOW=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -cE 'ORION setup|إعداد ORION' || true)"
# where the window actually is, not only that it exists: run 48130552235's no-network
# frame showed the card hanging over the right edge with its text cut while the stage
# read the state file and called it proven. The geometry is what a person sees.
echo "SETUPGEO=[$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -lG' 2>/dev/null | grep -E 'ORION setup|إعداد ORION' | tr '\n' '|')]"
# wmctrl -lG reads the window manager's client list, which keeps a window that has been hidden:
# run 51587103755 listed the no-network card at 254,252 780x640 while the frame showed the bare
# desktop, and the row could not tell a hidden window from a drawn one. xwininfo answers the
# question geometry cannot: Map State, the absolute corner, and where the window sits in the
# stack. IsViewable with nothing above it means the card is drawn and the frame's reading is
# the thing to fix; IsUnMapped means the card is the defect.
for CWID in $(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -E 'ORION setup|إعداد ORION' | awk '{print $1}'); do
  echo "CARDMAP=$(su orion -s /bin/sh -c "DISPLAY=:0 xwininfo -id $CWID" 2>/dev/null | grep -E 'Map State|Absolute upper-left|Width|Height' | tr -s ' ' | tr '\n' '|')"
done
echo "STACK=[$(su orion -s /bin/sh -c 'DISPLAY=:0 xwininfo -root -tree' 2>/dev/null | grep -E '^ +0x' | head -8 | sed 's/^ *//' | cut -c1-90 | tr '\n' '|')]"
# Which window is on top. Run 48195699850's no-network frame had the card at correct
# geometry with a blank LUCID window over it: geometry said on screen, the pixels said
# unreadable. A card a person cannot see is not a card, so the stack is read too.
echo "WINDOWS=[$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | tr '\n' '|')]"
echo "ACTIVE=[$(su orion -s /bin/sh -c 'DISPLAY=:0 xdotool getactivewindow getwindowname' 2>/dev/null)]"
echo "TOPLINE=[$(grep -o 'card held the top:.*' /var/log/orion-firstboot.log 2>/dev/null | tail -1 | tr '\n' ' ' | tail -c 300)]"
# WHAT THE CARD'S OWN PLACEMENT CODE SAID, WHICH THE ROW CANNOT SEE FROM THE SCREEN. orion-firstboot logs
# every clamp call - "card inside the screen (why): WxH at x,y in SWxSH" when it left the card alone and
# "card moved inside the screen (why): ... frame +ft+fb" when it moved it - and on run 52731703515 the
# card was read at 254,252 780x640 on a 1280x800 screen with the clamp never moving it. place_card() on
# those numbers returns 152, so either the clamp never ran for that window or it ran believing a taller
# screen. The window geometry alone cannot tell those apart; this line can, and it is the difference
# between a placement bug and a screen-size bug.
echo "CLAMPLINE=[$(grep -oE 'card (moved )?inside the screen \([^)]*\): .*' /var/log/orion-firstboot.log 2>/dev/null | tail -1 | tr '\n' ' ' | tail -c 300)]"
# The frame and the window list disagreed on 2026-12-11: xdotool saw the shell and the
# setup card, the saved picture was the boot splash. A screendump from the hypervisor shows
# whichever virtual console is in front, so the machine itself settles it: the active
# console, whether plymouth still holds the screen, and which tty the shell runs on.
echo "VT_ACTIVE=$(fgconsole 2>&1)"
echo "PLYMOUTH_PING=$(plymouth --ping >/dev/null 2>&1 && echo alive || echo gone)"
echo "VT_OF_X=$(ps -o tty= -p "$(pgrep -f orion-shell.py | head -1)" 2>/dev/null | tr -d ' ')"
echo ORIONSTEP_fb_nonet
EOS
  NET_STATE="$(grep -o 'NET_STATE=.*' "$CURLOG" | tail -1 | sed 's/NET_STATE=//' | sed 's/[[:space:]]*$//')"
  FB_FRESH="$(grep -o 'FB_FRESH=[a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  FB_WRITTEN="$(grep -o 'FB_WRITTEN=[0-9]*s_ago' "$CURLOG" | tail -1 | cut -d= -f2)"
  # The .ppm is what shot2 wrote; the .png the claims name is made later by convert_shots.
  C32="$(frame_colours "$SHOTS/32-no-network.ppm")"
  C32B="$(frame_colours "$SHOTS/32b-no-network.ppm")"
  PRISM="$(grep -o 'PRISM=.*' "$CURLOG" | tail -1 | sed 's/PRISM=//')"
  DESKTOP_WINS="$(grep -o 'DESKTOP=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
  SETUPGEO="$(grep -o 'SETUPGEO=\[.*\]' "$CURLOG" | tail -1 | sed 's/^SETUPGEO=\[//; s/\]$//')"
  WINLIST="$(grep -o 'WINDOWS=\[.*\]' "$CURLOG" | tail -1 | sed 's/^WINDOWS=\[//; s/\]$//')"
  ACTIVE_WIN="$(grep -o 'ACTIVE=\[.*\]' "$CURLOG" | tail -1 | sed 's/^ACTIVE=\[//; s/\]$//')"
  TOPLINE="$(grep -o 'TOPLINE=\[.*\]' "$CURLOG" | tail -1 | sed 's/^TOPLINE=\[//; s/\]$//')"
  CLAMPLINE="$(grep -o 'CLAMPLINE=\[.*\]' "$CURLOG" | tail -1 | sed 's/^CLAMPLINE=\[//; s/\]$//')"
  CARDMAP="$(grep -o 'CARDMAP=.*' "$CURLOG" | tail -1 | cut -d= -f2-)"
  STACK="$(grep -o 'STACK=\[.*\]' "$CURLOG" | tail -1 | sed 's/^STACK=\[//; s/\]$//')"
  # the screen the frame was taken at, straight out of the frame itself
  read -r SCR_W SCR_H < <(head -c 32 "$SHOTS/32-no-network.ppm" 2>/dev/null | tr '\n' ' ' | awk '{print $2, $3}')
  # wmctrl -lG: id desktop x y w h host title. The card is on the screen only if all of
  # it is inside the frame: a window whose right or bottom edge is past the screen is a
  # card a person cannot read.
  ONSCREEN="$(printf '%s' "$SETUPGEO" | tr '|' '\n' | awk -v sw="${SCR_W:-0}" -v sh="${SCR_H:-0}" '
    /ORION setup|إعداد ORION/ { if ($3 >= 0 && $4 >= 0 && $3 + $5 <= sw && $4 + $6 <= sh) print "on"; else print "off"; exit }')"
  echo "no network: state=[${NET_STATE:-?}] prism=[${PRISM:-?}] desktop windows=${DESKTOP_WINS:-?} top=[${ACTIVE_WIN:-?}]"
  # On top is decided by either reading: the window with focus now, or the stack the
  # card itself recorded before it let go of the top. Either one naming the card means
  # the card was the window a person saw; a blank app window named there is the defect.
  ONTOP=no
  case "${ACTIVE_WIN:-}" in *"ORION setup"*|*"إعداد ORION"*) ONTOP=yes ;; esac
  # The card's title is translated: on an Arabic desktop it is "إعداد ORION", and a
  # matcher that only knows the English string calls the same state "not on top". Run
  # 48762790027's log had the Arabic title in TOPLINE and the row still said the card was
  # not in front.
  case "${TOPLINE:-}" in
    *"active window is 'ORION setup'"*|*"active window is 'إعداد ORION'"*) ONTOP=yes ;;
  esac
  case "$FB_FRESH" in
  yes)
  case "$NET_STATE" in
    "down no-network False"*)
      # The seconds matter as much as the pixels: a card that appears a minute after the desktop
      # is a person watching a black screen after their first install. The number is the row's.
      # TWO CLAIMS, NOT ONE, BECAUSE THE OLD ONE ARGUED WITH ITSELF. Measured 2026-12-29, run 52542612970:
      # this row concluded "with no network the first boot says so plainly, but the card is not on the
      # screen" while quoting, in the same sentence, xwininfo's "Map State: IsViewable" for a card at
      # x=253 y=206 780x640 in a 1280x800 frame. Both were true and the sentence was wrong: the card was
      # mapped, viewable and 46 pixels past the bottom edge (206+640 = 846 > 800). "The card is not on
      # the screen" and "the card hangs 46 px off the bottom" are different defects with different fixes,
      # and a reader given the first cannot find the second. So the two questions are two rows, and each
      # one's sentence carries the numbers it measured.
      claim "firstboot-says-no-network" "with no network the first boot says so plainly and offers to try again (its state says: ${NET_STATE})" "install-32-no-network.png" "proven"
      # How far the card hangs off each edge, from the window manager's own geometry rather than from the
      # pixels: a frame says something is drawn, this says what a person can read.
      OVER="$(printf '%s' "$SETUPGEO" | tr '|' '\n' | awk -v sw="${SCR_W:-0}" -v sh="${SCR_H:-0}" '
        /ORION setup|إعداد ORION/ {
          x=$3; y=$4; w=$5; h=$6; o="";
          if (x < 0) o = o sprintf("%d px past the left edge; ", -x);
          if (y < 0) o = o sprintf("%d px above the top edge; ", -y);
          if (x + w > sw) o = o sprintf("%d px past the right edge; ", x + w - sw);
          if (y + h > sh) o = o sprintf("%d px below the bottom edge; ", y + h - sh);
          printf "%s", o; exit }')"
      case "${CARDMAP:-}" in *IsUnMapped*) CARD_STATE="the window exists and is not mapped, so nothing of it is drawn" ;; *) CARD_STATE="the window is mapped" ;; esac
      if [ "${ONSCREEN:-}" = "on" ] && [ "$ONTOP" = "yes" ] && [ "${C32:-0}" -ge 500 ]; then
        claim "firstboot-no-network-card" "the no-network card is wholly on the ${SCR_W:-?}x${SCR_H:-?} screen, it is the window on top, and it was painted ${PAINT_WAIT:-0}s after the desktop's first window appeared (${SETUPGEO:-no geometry})${TOPLINE:+; ${TOPLINE}}" "install-32-no-network.png" "proven"
      elif [ "${ONSCREEN:-}" = "on" ] && [ "$ONTOP" = "yes" ]; then
        # The window list is a reading of the machine; the frame is what a person saw.
        # Run 48720017785 proved rows on a frame with two colours in it.
        claim "firstboot-no-network-card" "the no-network card is wholly on the ${SCR_W:-?}x${SCR_H:-?} screen and is the window on top, but the frame it names has only ${C32:-0} colour(s) after ${PAINT_WAIT:-0}s of waiting for the screen to paint, so it shows no card" "install-32-no-network.png" "failed"
      elif [ "${ONSCREEN:-}" = "on" ]; then
        claim "firstboot-no-network-card" "the no-network card is wholly on the ${SCR_W:-?}x${SCR_H:-?} screen, but it is not the window on top: focus is on [${ACTIVE_WIN:-nothing}], windows are [${WINLIST:-none}], the card recorded [${TOPLINE:-nothing}]" "install-32-no-network.png" "failed"
      elif [ -n "${SETUPGEO:-}" ]; then
        claim "firstboot-no-network-card" "the no-network card does not fit the ${SCR_W:-?}x${SCR_H:-?} screen: it sits at ${SETUPGEO} and ${OVER:-no edge is past the screen}; ${CARD_STATE} (xwininfo: ${CARDMAP:-not read}; the stack above it: ${STACK:-nothing})${CLAMPLINE:+; the placement log from the card says: ${CLAMPLINE}}" "install-32-no-network.png" "failed"
      else
        claim "firstboot-no-network-card" "the no-network card is not on the screen at all: no ORION setup window in the window manager's list on a ${SCR_W:-?}x${SCR_H:-?} frame; xwininfo says ${CARDMAP:-nothing - xwininfo is not on that image}; the stack: ${STACK:-nothing}" "install-32-no-network.png" "failed"
      fi ;;
    *)
      # "the first boot had not written its state yet" is a measurement that did not
      # happen, not a card that failed: the frames are on disk, the state is what is
      # missing, and nothing here says what the card showed.
      case "$NET_STATE" in
        "the first boot"*)
          claim "firstboot-says-no-network" "with no network the first boot says so plainly (not measured: ${NET_STATE})" "install-32-no-network.png" "unproven"
          claim "firstboot-no-network-card" "the no-network card is on the ${SCR_W:-?}x${SCR_H:-?} screen (not measured: ${NET_STATE})" "install-32-no-network.png" "unproven" ;;
        *)
          claim "firstboot-says-no-network" "with no network the first boot says so plainly (it reports: ${NET_STATE:-nothing})" "install-32-no-network.png" "failed"
          claim "firstboot-no-network-card" "the no-network card is on the ${SCR_W:-?}x${SCR_H:-?} screen (not measured: the first boot's state says ${NET_STATE:-nothing}, so which card to expect is not known)" "install-32-no-network.png" "unproven" ;;
      esac ;;
  esac ;;
  *)
    # A state file older than this boot is the previous boot's answer. Judged as this
    # boot's it reads as a status the machine never wrote: run 48720017785 read
    # "up complete True" out of a file the reset had deleted and the disk had not, and
    # the row went red on a value that came from a boot that had a network.
    claim "firstboot-says-no-network" "with no network the first boot says so plainly (not measured: the state file on disk was written ${FB_WRITTEN:-at an unknown time} before this boot started, so [${NET_STATE:-?}] is an earlier boot's answer and not this one's; the reset said ${FB_RESET:-nothing})" "install-32-no-network.png" "unproven"
    claim "firstboot-no-network-card" "the no-network card is on the ${SCR_W:-?}x${SCR_H:-?} screen (not measured: the first boot's state on disk is an earlier boot's, so which card to expect is not known)" "install-32-no-network.png" "unproven" ;;
  esac
  if [ "${DESKTOP_WINS:-0}" -ge 1 ] && ! echo "${PRISM:-}" | grep -q "^Package: prism" && [ "${C32B:-0}" -ge 500 ]; then
    claim "firstboot-usable" "with no network the desktop is still there and nothing was installed behind the message (${DESKTOP_WINS} window(s) after ${DESK_AFTER:-?}, the frame has ${C32B} colours)" "install-32b-no-network.png" "proven"
  elif [ "${DESKTOP_WINS:-0}" -ge 1 ] && ! echo "${PRISM:-}" | grep -q "^Package: prism" && [ "${C32B:--1}" -lt 0 ]; then
    # The frame could not be counted at all, so it is evidence about nothing either way.
    claim "firstboot-usable" "with no network the desktop is still there and nothing was installed behind the message (not measured: the frame could not be read to count its colours, so nothing is known about what it shows; the window list had ${DESKTOP_WINS})" "install-32b-no-network.png" "unproven"
  elif [ "${DESKTOP_WINS:-0}" -ge 1 ] && ! echo "${PRISM:-}" | grep -q "^Package: prism" && [ "${C32B:-0}" -eq 0 ]; then
    # Zero colours is not "the desktop is not drawn", it is "there is no picture". Build 181
    # had two windows listed and a capture with 0 colours in it, and this row called the
    # desktop failed on the strength of an empty file. A blank capture turned into a red is
    # the same false verdict as a blank capture turned into a green, so it reports what it
    # knows: the capture came back blank and the desktop was not measured.
    claim "firstboot-usable" "with no network the desktop is still there and nothing was installed behind the message (not measured: the capture came back blank, 0 colours, so the frame shows nothing either way; the window list had ${DESKTOP_WINS})" "install-32b-no-network.png" "unproven"
  elif [ "${DESKTOP_WINS:-0}" -ge 1 ] && ! echo "${PRISM:-}" | grep -q "^Package: prism"; then
    # A window list is not a picture. Run 48720017785 called this row proven on a frame
    # with two colours in it: the firmware screen, taken before the desktop existed. A frame
    # with a few colours IS a picture of something, and not of a desktop, so this stays red.
    claim "firstboot-usable" "with no network the desktop is still there and nothing was installed behind the message (the window list has ${DESKTOP_WINS}, but the frame has only ${C32B:-0} colour(s), so it shows no desktop; the guest's own screen says ${ROOTSHOT:-nothing})" "install-32b-no-network.png" "failed"
  else
    claim "firstboot-usable" "with no network the desktop is still usable (windows ${DESKTOP_WINS:-?}, prism ${PRISM:-?})" "install-32b-no-network.png" "failed"
  fi
else
  echo "ERROR: the no-network boot never reached a shell"
  claim "firstboot-says-no-network" "with no network the first boot says so plainly and offers to try again (not measured: the first boot's state could not be read)" "install-32-no-network.png" "unproven"
  claim "firstboot-no-network-card" "the no-network card is on the ${SCR_W:-?}x${SCR_H:-?} screen (not measured: the first boot's state could not be read, so which card to expect is not known)" "install-32-no-network.png" "unproven"
  claim "firstboot-usable" "with no network the desktop is still usable" "install-32b-no-network.png" "unproven"
fi
stopq

note "stage 4d: the same disk on a link so slow it makes no progress"
python3 "$HERE/slow-proxy.py" --port 8899 --rate 120000 >/tmp/slow-proxy.log 2>&1 &
PROXY_PID=$!
sleep 1
CURLOG=$WORK/serial-boot-slow.log; : > "$CURLOG"
start_installed_vm

if wait_shell; then
  run_step fb_slow 180 <<'EOS'
printf 'PROXY=http://10.0.2.2:8899\n' > /etc/orion/firstboot.conf
printf 'Acquire::http::Proxy "http://10.0.2.2:8899";\nAcquire::https::Proxy "http://10.0.2.2:8899";\n' > /etc/apt/apt.conf.d/99orion-test-proxy
# Stop the process before deleting the file it writes, not after: a running first
# boot writes its state back and the next start reads it as if it had done the work.
pkill -f orion-firstboot 2>/dev/null || true
rm -f /var/lib/orion/firstboot.json
# The session's own .xinitrc starts a copy behind the desktop. Waiting for the count to
# reach zero is the difference between "one first boot is running" and "two are fighting
# over dpkg", which is what run 48227255618 was: every line of the Windows question twice
# and "Could not get lock /var/lib/dpkg/lock-frontend".
for i in $(seq 1 15); do [ "$(pgrep -c -f orion-firstboot 2>/dev/null || true)" = 0 ] && break; sleep 1; done
echo "FB_ALIVE_BEFORE=$(pgrep -c -f orion-firstboot 2>/dev/null || true)"
su orion -s /bin/sh -c 'DISPLAY=:0 /usr/local/bin/orion-firstboot >>/var/log/orion-firstboot.log 2>&1 &' || true
sleep 3
echo "FB_ALIVE_AFTER=$(pgrep -c -f orion-firstboot 2>/dev/null || true)"
echo ORIONSTEP_fb_slow
EOS
  sleep 100
  shot2 "$SHOTS/33-slow.ppm"
  run_step fb_slowstate 180 <<'EOS'
python3 - <<'PYFB'
import json
d = json.load(open('/var/lib/orion/firstboot.json'))
print("SLOW_STATE=%s %s done=%s" % (d.get("net"), d.get("phase"), d.get("done")))
PYFB
echo ORIONSTEP_fb_slowstate
EOS
  SLOW_STATE="$(grep -o 'SLOW_STATE=.*' "$CURLOG" | tail -1 | sed 's/SLOW_STATE=//')"
  echo "slow network: state=[${SLOW_STATE:-?}]"
  case "$SLOW_STATE" in
    "up installing"*)
      claim "firstboot-slow-network" "on a link too slow to finish, the first boot shows what it is installing and how far it has got, and the machine stays usable" "install-33-slow.png" "proven" ;;
    *)
      claim "firstboot-slow-network" "on a slow link the first boot shows progress (it reports: ${SLOW_STATE:-nothing})" "install-33-slow.png" "unproven" ;;
  esac
else
  echo "ERROR: the slow-link boot never reached a shell"
  claim "firstboot-slow-network" "on a slow link the first boot shows progress" "install-33-slow.png" "unproven"
fi
stopq
kill "$PROXY_PID" 2>/dev/null

note "stage 4e: the same disk on a normal link, to the end"
CURLOG=$WORK/serial-boot-net.log; : > "$CURLOG"
start_installed_vm

FIRSTBOOT_DONE=0
if wait_shell; then
  run_step fb_net 180 <<'EOS'
rm -f /etc/orion/firstboot.conf /etc/apt/apt.conf.d/99orion-test-proxy
# Stop the process before deleting the file it writes, not after: a running first
# boot writes its state back and the next start reads it as if it had done the work.
pkill -f orion-firstboot 2>/dev/null || true
rm -f /var/lib/orion/firstboot.json
# The session's own .xinitrc starts a copy behind the desktop. Waiting for the count to
# reach zero is the difference between "one first boot is running" and "two are fighting
# over dpkg", which is what run 48227255618 was: every line of the Windows question twice
# and "Could not get lock /var/lib/dpkg/lock-frontend".
for i in $(seq 1 15); do [ "$(pgrep -c -f orion-firstboot 2>/dev/null || true)" = 0 ] && break; sleep 1; done
echo "FB_ALIVE_BEFORE=$(pgrep -c -f orion-firstboot 2>/dev/null || true)"
su orion -s /bin/sh -c 'DISPLAY=:0 /usr/local/bin/orion-firstboot >>/var/log/orion-firstboot.log 2>&1 &' || true
sleep 3
echo "FB_ALIVE_AFTER=$(pgrep -c -f orion-firstboot 2>/dev/null || true)"
echo ORIONSTEP_fb_net
EOS
  fb_wait=0
  # When the Windows support question first appeared. The 180s in the case below is
  # the age of the QUESTION, not the age of this loop: see the comment there.
  WINE_SINCE=""
  QUESTION_AGE=""
  # Real seconds, not iterations. This loop used to count 30s per turn, but each turn
  # costs about 50s - a shell round trip over the serial console is part of it - so a
  # "1200s" cap ran for 35 minutes and the run 48699379230 spent 2h39m to reach a line
  # that had already failed.
  #
  # The cap used to be 900s, and build 181 showed what a fixed budget on a 21-package
  # install is: at 938s the machine had 19 of 21 programs done, none failed, and the list
  # was still moving - so the stage called it failed and left fifteen claims downstream
  # of it unproven. A fixed number there is a guess about duration dressed as a check.
  # So the rule is progress, not time: a done count that has not moved for 600s is a
  # stall and a defect, and the ceiling below is only a backstop for something that keeps
  # moving forever. A run that reaches the ceiling while still advancing reports
  # "unproven, still installing", which is what it measured - not "failed", which would
  # be a verdict about the product.
  # 5400, not 3600. On run 51535361778 the first boot was at done=7 and STILL ADVANCING when the
  # 3600s ceiling ran out - the machine was working and the harness stopped looking. The row below
  # reports that as COULD-NOT-RUN, never as failed, and now prints the time it actually took.
  # 5400 is the budget the disk install already gets; the next number comes from that record.
  FB_CEIL=5400
  FB_T0="$(date +%s)"
  FB_DONE_PREV=""
  FB_APP_PREV=""
  FB_STALL_SINCE=0
  FB_SHOT_AT=0
  FB_TIMEOUT=0
  FB_STALLED=0
  FB_CLOSED=0
  FB_CLOSE_PROVEN=0
  FB_DONE_AT_CLOSE=""
  FB_APP_AT_CLOSE=""
  FB_CLOSE_LINE=""
  FB_CLOSE_WHY=""
  FB_CARD_BACK=""
# One reading of the first boot's state, used by the wait below and by the wait for the
# install list to go idle after it. Two copies of this reading would be two answers to one
# question the moment either is edited.
fb_poll_once(){
  run_step fb_poll 120 <<'EOS'
python3 - <<'PYFB'
import json, os
p = '/var/lib/orion/firstboot.json'
d = json.load(open(p)) if os.path.exists(p) else {}
done = [k for k, v in (d.get("apps") or {}).items() if v.get("state") == "done"]
failed = [k for k, v in (d.get("apps") or {}).items() if v.get("state") == "failed"]
print("FB=%s wine=%s by=%s wsec=%s done=%s failed=%s list=%s" % (d.get("phase"), d.get("wine"), d.get("wine_by"), d.get("wine_seconds"), len(done), len(failed), ",".join(sorted(done))))
# What the one program in flight is doing right now. A single 1.5 GB download moves no
# done count for as long as it runs, so the done count alone cannot tell a slow transfer
# from a frozen one. The state carries the percentage, and this prints it.
busy = [(k, v.get("state")) for k, v in (d.get("apps") or {}).items()
      if v.get("state") not in ("done", "failed", "skipped")]
print("FBAPP=%s" % (",".join("%s:%s" % (k, str(s).replace(" ", "")) for k, s in sorted(busy)) or "-"))
PYFB
echo ORIONSTEP_fb_poll
EOS
  FB_LINE="$(grep -o 'FB=[^ ]* wine=[^ ]* by=[^ ]* wsec=[^ ]* done=[0-9]* failed=[0-9]* list=[^ ]*' "$CURLOG" | tail -1)"
  FB_APP_LINE="$(grep -o 'FBAPP=[^ ]*' "$CURLOG" | tail -1)"
}
  while [ "$fb_wait" -lt $(( FB_CEIL + 300 )) ]; do
    fb_poll_once
    fb_wait=$(( $(date +%s) - FB_T0 ))
    echo "  [${fb_wait}s] ${FB_LINE:-no state yet} ${FB_APP_LINE:-FBAPP=-}${QUESTION_AGE:+ question on screen ${QUESTION_AGE}s}"
    # A FIRST-BOOT INSTALL IS NOT SILENCE. The watchdog reads the last line of the stage file, and this loop wrote
    # one only when the phase changed - so a machine installing programs for twenty minutes looked dead to it, and
    # run 51758972651's install step was stopped at "the heartbeat stopped 1205s ago" while done=7 of the first-boot
    # apps were installed and one was in flight. Every poll now writes the stage with what the machine says, so the
    # watchdog can tell a quiet install from a dead one. The stall rule above still owns "is it stuck"; this only
    # says "it is still here".
    LAST_PHASE="firstboot"
    LAST_STAGE="installing at ${fb_wait}s: ${FB_LINE:-no state yet} ${FB_APP_LINE:-FBAPP=-}"
    stage_write
    # The cap and the stall are read here, before the case below can break on a state:
    # both are about how long this has cost, not about what the machine said.
    if [ "$fb_wait" -ge "$FB_CEIL" ]; then FB_TIMEOUT=1; break; fi
    # The stall is about the installing phase only. While the Windows support question is
    # on screen the 180s guard below owns the timing, and while wine-install is running a
    # big download moves no count for minutes at a time - calling that stalled would
    # report a working install as a stuck one, which is the defect this file has been
    # fixed for twice already.
    # The stall decision is a pure reading of what the machine said and how long it has
    # said it: no console, no window, nothing typed. check-firstboot-stall.sh lifts this
    # block out of this file and runs it against planted state, and it is a step in the
    # build now - so anything that needs a guest has to live outside it. The card-close
    # work is a second case below for exactly that reason.
    case "${FB_LINE:-}" in
      "FB=installing"*)
        FB_DONE_NOW="$(printf '%s' "${FB_LINE:-}" | grep -o 'done=[0-9]*' | cut -d= -f2)"
        FB_APP_NOW="$(printf '%s' "${FB_APP_LINE:-}" | sed 's/^FBAPP=//')"
        # Progress is either a program finishing or the one in flight moving. The done
        # count cannot move during a single big download: run 207 sat at done=23 while
        # Flutter SDK's 1.5 GB came down, and the count-only rule called that a stall.
        # The percentage does move, so it counts as progress here, and a transfer that
        # really has frozen still fails after the same 600s because neither moves.
        if [ "${FB_DONE_NOW:-none}" != "${FB_DONE_PREV:-unknown}" ] || \
           [ "${FB_APP_NOW:-none}" != "${FB_APP_PREV:-unknown}" ]; then
          FB_DONE_PREV="${FB_DONE_NOW:-none}"; FB_APP_PREV="${FB_APP_NOW:-none}"; FB_STALL_SINCE="$fb_wait"
        elif [ $(( fb_wait - FB_STALL_SINCE )) -ge 600 ]; then
          FB_STALLED=1
        fi ;;
      *) FB_STALL_SINCE="$fb_wait" ;;
    esac
    [ "$FB_STALLED" -eq 1 ] && break
    case "${FB_LINE:-}" in
      "FB=installing"*)
        # The card has to be dismissible, and closing it must not end the installer. Do it
        # once, mid-install, and require the work to keep moving afterwards: a close that
        # stops the work looks exactly like a working install for one poll.
        if [ "${FB_CLOSED:-0}" -eq 0 ] && [ "${FB_DONE_NOW:-0}" -ge 1 ]; then
          run_step fb_close 90 <<'EOS'
# The card is a python GTK window; find it by the pid that owns it, never by title,
# because the shell's own window carries ORION in its title too.
# Anchored: the heredoc that runs this line has orion-firstboot in its own command
# line, and an unanchored match would close a window owned by the test instead.
P="$(pgrep -f '/orion-firstboot$' | head -1)"
export DISPLAY=:0
if [ -z "$P" ]; then echo "FBCLOSE=nopid"; else
  W="$(xdotool search --pid "$P" --onlyvisible 2>/dev/null | head -1)"
  # One token per fact, no spaces inside a value: the harness parses this out of a console
  # log, and a sentence with spaces lost the pid and the window id when it was read back.
  if [ -z "$W" ]; then echo "FBCLOSE=pid=$P nowindow"; else
    echo "FBCLOSE=pid=$P window=$W"
    xdotool windowclose "$W"
    sleep 3
    echo "FBCLOSE_VISIBLE_AFTER=$(xdotool search --pid "$P" --onlyvisible 2>/dev/null | wc -l)"
  fi
fi
echo ORIONSTEP_fb_close
EOS
          FB_CLOSE_LINE="$(grep -oE 'FBCLOSE=(nopid|pid=[0-9]+( window=[0-9]+| nowindow))' "$CURLOG" | tail -1)"
          # " window=" with its own token: "nowindow" contains the word and is the opposite
          case "$FB_CLOSE_LINE" in
            *" window="*) FB_CLOSED=1 ;;
            *) FB_CLOSED=0; FB_CLOSE_WHY="${FB_CLOSE_LINE:-no answer from the close step}" ;;
          esac
          FB_DONE_AT_CLOSE="${FB_DONE_NOW:-0}"
          FB_APP_AT_CLOSE="${FB_APP_NOW:-}"
          echo "  close the setup card at done=${FB_DONE_AT_CLOSE}, in flight ${FB_APP_AT_CLOSE:-none}: ${FB_CLOSE_LINE:-no answer}"
          shot2 "$SHOTS/43-card-closed.ppm"
        fi
        if [ "${FB_CLOSED:-0}" -eq 1 ] && [ "${FB_CLOSE_PROVEN:-0}" -eq 0 ]; then
          if [ "${FB_DONE_NOW:-0}" -gt "${FB_DONE_AT_CLOSE:-0}" ] || \
             [ "${FB_APP_NOW:-}" != "${FB_APP_AT_CLOSE:-}" ]; then
            FB_CLOSE_PROVEN=1
            echo "  the install kept moving after the card was closed: done ${FB_DONE_AT_CLOSE} -> ${FB_DONE_NOW:-?}, in flight ${FB_APP_NOW:-none}"
          fi
        fi ;;
    esac
    case "$FB_LINE" in
      "FB=complete"*) FIRSTBOOT_DONE=1; break ;;
      "FB=wine-install"*)
        # The question was answered and the machine is carrying it out. This is work,
        # not a stuck question, so the 180s guard below does not apply; the loop's own
        # 1200s cap still does. Run 48195699850 read this state as FB=wine-choice and
        # reported a working install as a question nobody answered.
        FB_INSTALLING=1
        WINE_SINCE="" ;;
      "FB=wine-choice"*)
        # Nobody is sitting at this screen. First boot has to answer its own
        # Windows support question within its countdown and finish; the countdown is
        # 30 seconds, so three minutes of asking is the defect, not a slow install.
        # This was 600s and cost run 48130552235 eight minutes of waiting for a
        # question that had already been answered by default.
        #
        # The three minutes are the age of the QUESTION, not the age of this loop.
        # Run 48455452859 polled for 720s while 28 programs installed, so its first
        # wine-choice reading was 14 seconds old and this line called the question
        # stuck on the spot. The card was counting down normally - the frame taken
        # right after, install-35-ready.png, catches it at 18 seconds left - and the
        # run lost six rows to it: this stage, firstboot-wine-default, and all four of
        # stage 4f, which only runs once the first boot says it is complete.
        [ -n "$WINE_SINCE" ] || WINE_SINCE="$fb_wait"
        QUESTION_AGE=$((fb_wait - WINE_SINCE))
        # The card was closed and the machine now needs an answer, so it has to be back on
        # screen by itself. That is what makes closing it safe, so it is measured once.
        if [ "${FB_CLOSED:-0}" -eq 1 ] && [ -z "${FB_CARD_BACK:-}" ]; then
          run_step fb_back 90 <<'EOS'
P="$(pgrep -f '/orion-firstboot$' | head -1)"
export DISPLAY=:0
if [ -z "$P" ]; then echo "FBBACK=nopid"; else
  echo "FBBACK=$(xdotool search --pid "$P" --onlyvisible 2>/dev/null | wc -l)"
fi
echo ORIONSTEP_fb_back
EOS
          FB_CARD_BACK="$(grep -o 'FBBACK=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
          echo "  setup card windows on screen when the question appeared: ${FB_CARD_BACK:-?}"
          shot2 "$SHOTS/44-card-back.ppm"
        fi
        if [ "$QUESTION_AGE" -ge 180 ]; then FB_STUCK=1; break; fi ;;
      *) WINE_SINCE="" ;;
    esac
    # A frame every five minutes of real time, not every tenth turn of a loop whose
    # turn is not a second.
    if [ $(( fb_wait / 300 )) -gt "$FB_SHOT_AT" ]; then shot2 "$SHOTS/34-installing.ppm"; FB_SHOT_AT=$(( fb_wait / 300 )); fi
    sleep 30
  done
  # "Complete" is about the list the first boot started with, not about the disk being quiet:
  # the light programs install first and the heavy ones behind a usable desktop. Run 51587103755
  # reached FB=complete with android-studio still extracting, and every launch row downstream
  # read "not measured: the install list was still working" - the harness gave up while the
  # machine was still working, which is the defect this file has been fixed for most often.
  # So: complete is not enough, the list has to be idle, and the wait says what it is waiting for.
  if [ "${FIRSTBOOT_DONE:-0}" -eq 1 ]; then
    # THE WAIT ENDS ON THE LIST'S OWN PROGRESS, NOT ON A CLOCK. Run 52247389390: the ceiling was
    # 1800s, android-studio was still extracting at 1801s, and every launch row downstream read
    # "the install list was still working" - a clock ran out while the machine was working, and the
    # rows blamed the product for it. The state file already carries the progress: a done count and
    # the in-flight app with the seconds it has spent. So the wait watches that. While the busy set
    # or its own counters move, it keeps waiting, up to FB_LIST_CEIL. When nothing has moved for
    # FB_STALL_CEIL it stops and says the list stalled, which is the one case where the machine is
    # the reason and the wait is not. A fixed ceiling against a variable job is how a gate reports
    # "unproven" forever while nobody can tell a broken product from a short wait.
    FB_LIST_CEIL=5400
    FB_STALL_CEIL=900
    FB_IDLE_T0="$(date +%s)"
    FB_IDLE_SEEN="${FB_LINE:-}|${FB_APP_LINE:-}"
    FB_IDLE_MOVED=0
    FB_IDLE_END=""
    while :; do
      case "${FB_APP_NOW:--}" in "-"|"") break ;; esac
      FB_IDLE_WAIT=$(( $(date +%s) - FB_IDLE_T0 ))
      if [ "$FB_IDLE_WAIT" -ge "$FB_LIST_CEIL" ]; then FB_IDLE_END=cap; break; fi
      if [ $(( FB_IDLE_WAIT - FB_IDLE_MOVED )) -ge "$FB_STALL_CEIL" ]; then FB_IDLE_END=stalled; break; fi
      sleep 30
      fb_poll_once
      if [ "${FB_LINE:-}|${FB_APP_LINE:-}" != "$FB_IDLE_SEEN" ]; then
        FB_IDLE_SEEN="${FB_LINE:-}|${FB_APP_LINE:-}"
        FB_IDLE_MOVED=$(( $(date +%s) - FB_IDLE_T0 ))
        echo "  [${FB_IDLE_WAIT}s] still installing, and it moved: ${FB_APP_NOW:-none}"
      fi
    done
    FB_IDLE_WAIT=$(( $(date +%s) - FB_IDLE_T0 ))
    echo "  the install list after the first boot said complete: ${FB_APP_NOW:--} (waited ${FB_IDLE_WAIT}s, last movement at ${FB_IDLE_MOVED}s, list ceiling ${FB_LIST_CEIL}s, stall ${FB_STALL_CEIL}s, ended: ${FB_IDLE_END:-finished})"
    case "${FB_IDLE_END:-finished}" in
      finished) FB_IDLE_NOTE="the install list finished before the desktop was measured (waited ${FB_IDLE_WAIT}s after the first boot said complete)" ;;
      stalled)  FB_IDLE_NOTE="the install list stopped moving for ${FB_STALL_CEIL}s and the desktop was measured anyway (in flight ${FB_APP_NOW:-unknown} at ${FB_IDLE_WAIT}s) - the list's own stall, not a timeout" ;;
      *)        FB_IDLE_NOTE="the install list was still moving when the ${FB_LIST_CEIL}s ceiling was reached, so nothing is known about the programs still behind ${FB_APP_NOW:-unknown}" ;;
    esac
  fi
  shot2 "$SHOTS/35-ready.ppm"
  # Why the first boot installed what it installed. A frame names a reason per
  # program, but a picture is not something the run can count, and "failed=19" told
  # nobody whether that was nineteen problems or one repeated nineteen times. Ask
  # the state file and the log, and count the distinct reasons.
  run_step fb_why 180 <<'EOS'
python3 - <<'PYW'
import json
d = json.load(open('/var/lib/orion/firstboot.json'))
for k, v in sorted((d.get("apps") or {}).items()):
    # 120 characters cut every one of these sentences off mid-word ("reason=refus"), and the
# only place the rest existed was a log nobody collected. A reason that cannot be read is
# not a reason.
    print("FBAPP=%s|%s|%s" % (k, v.get("state"), (v.get("why") or "")[:600].replace("\n", " ")))
PYW
echo "FBTAIL=$(tail -30 /var/log/orion-firstboot.log 2>/dev/null | tr '\n' '|' | tail -c 1800)"
# The machine's own account of the install, whole, because 30 lines of it are
# always somebody's dpkg output and never the reason a program failed. dpkg progress
# lines are most of the volume, so it is gzipped first; the serial console is the
# only channel out of the guest, so it travels as base64 and build/fb-log.py unpacks
# it into the proof on this side. One attempt, one file, named for the boot.
# 60 characters, not 200: the console wraps at 80 columns and a wrapped line's
# continuation carries no prefix, so a longer chunk arrives with two thirds of itself
# missing - which is exactly how run 886f7ee's log came back as "Incorrect padding".
# Records, not a stream. base64 of one long gzip is a single continuous stream, so one
# character the console drops shifts every byte after it and the whole log is lost - run
# 145 came back with 119 chunks of 40, 60 and 61 characters and nothing could be decoded
# from them. Each record below carries its own offset, its own checksum and its own
# padding, so a record that arrives damaged costs 240 bytes of the log and no more.
echo FBLOG_BEGIN
python3 - <<'PYG'
import base64, gzip, zlib
try:
    text = open('/var/log/orion-firstboot.log', 'rb').read()
except Exception:
    text = b''
# One gzip stream per record, not one for the whole file. gzip's back-references reach
# backwards across the whole stream, so a single missing record poisons everything after
# it ("invalid distance too far back"). A stream per record costs a few bytes of header
# and makes each record independent: a record that arrives damaged costs its own 3 KB.
for i in range(0, len(text), 3000):
    piece = gzip.compress(text[i:i + 3000], 6)
    print("FBLOGP %d %04x %s" % (i // 3000, zlib.crc32(piece) & 0xffff,
                                 base64.b64encode(piece).decode()))
PYG
echo FBLOG_END
echo ORIONSTEP_fb_why
EOS
  python3 "$HERE/fb-log.py" "$CURLOG" "$WORK/orion-firstboot-net.log" || true
  grep -o 'FBAPP=[a-z0-9-]*|[a-z]*|.*' "$CURLOG" | sed 's/^/  /' | tail -30
  FB_WHY="$(grep -o 'FBAPP=[a-z0-9-]*|failed|.*' "$CURLOG" | sed 's/^FBAPP=[a-z0-9-]*|failed|//' | sort | uniq -c | sort -rn | head -3 | tr '\n' ';')"
  echo "first-boot failure reasons, most common first: ${FB_WHY:-none}"
  FB_DONE_N="$(printf '%s' "${FB_LINE:-}" | grep -o 'done=[0-9]*' | cut -d= -f2)"
  FB_FAILED="$(printf '%s' "${FB_LINE:-}" | grep -o 'failed=[0-9]*' | cut -d= -f2)"
  # "complete" is the phase the first boot writes when it stops working, not a count of
  # what worked. Run 48227255618 was done=2 failed=18, and the phase alone would have
  # called that finished. The claim is the pinned list installed, so the failures count.
  FB_ALIVE="$(grep -o 'FB_ALIVE_AFTER=[0-9]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  echo "first boot copies running after the launch: ${FB_ALIVE:-?}"
  if [ -n "$ONLY_FB_APPS" ]; then
    # A launch-stages machine was never asked for the pinned list, so this row has no subject
    # here. The full list stays a row about the full list, on a run that installs it.
    claim "firstboot-network" "the first boot installs the pinned list by itself (this run asked it for ${ONLY_FB_APPS} only, so the pinned list is a different run's subject; it finished after ${fb_wait:-?}s with done=${FB_DONE_N:-?} failed=${FB_FAILED:-?})" "-" "na"
  elif [ "${FB_ALIVE:-0}" -gt 1 ]; then
    # Two copies means the state file is two people's opinion of the same machine, and
    # what this stage reads may be either one's. That is not a result, so it is not proven.
    claim "firstboot-network" "with a network the first boot installs the pinned list by itself (unproven: ${FB_ALIVE} copies were running at once, so the state is two opinions)" "install-35-ready.png" "unproven"
  elif [ "$FIRSTBOOT_DONE" -eq 1 ] && [ "${FB_FAILED:-1}" = 0 ] && [ "${FB_DONE_N:-0}" -gt 0 ]; then
    claim "firstboot-network" "with a network the first boot installs the pinned list by itself and finishes after ${fb_wait:-?}s, answering the Windows support question without anyone at the screen (${FB_LINE})" "install-35-ready.png" "proven"
  elif [ "$FIRSTBOOT_DONE" -eq 1 ]; then
    claim "firstboot-network" "with a network the first boot finishes after ${fb_wait:-?}s, but ${FB_FAILED:-?} of its programs did not install (${FB_WHY:-no reason recorded})" "install-35-ready.png" "failed"
  elif [ "${FB_STUCK:-0}" -eq 1 ]; then
    claim "firstboot-network" "with a network the first boot finishes by itself; it was still waiting on the Windows support question after ${QUESTION_AGE:-?}s on screen (${FB_LINE})" "install-34-installing.png" "failed"
  elif [ "${FB_STALLED:-0}" -eq 1 ]; then
    claim "firstboot-network" "with a network the first boot installs the pinned list by itself (it stopped making progress: done=${FB_DONE_PREV:-?} for 600s and the program in flight did not move either, in flight ${FB_APP_PREV:-?}, ${FB_LINE})" "install-34-installing.png" "failed"
  elif [ "${FB_TIMEOUT:-0}" -eq 1 ]; then
    # The ceiling, not the product: it was still installing and still moving. That is a slow
    # machine, and the honest row says so instead of calling the first boot a failure.
    claim "firstboot-network" "COULD-NOT-RUN: with a network the first boot installs the pinned list by itself, and this stage stopped looking at its ${FB_CEIL}s ceiling while the machine was still advancing (done=${FB_DONE_PREV:-?} and moving, ${fb_wait:-?}s spent, ${FB_LINE}) - a harness ceiling is not a product verdict" "install-34-installing.png" "unproven"
  else
    claim "firstboot-network" "with a network the first boot installs the pinned list by itself (not measured: the wait ended after ${fb_wait:-?}s without a state to read, ${FB_LINE})" "install-34-installing.png" "unproven"
  fi
  # Closing the card must not end the installer. The chip in the bar is decoration until
  # this row passes, and a close that stops the work looks like a working install for
  # exactly one poll, so the row reads the state before and after the close.
  if [ "${FB_CLOSED:-0}" -eq 0 ]; then
    claim "firstboot-card-close" "closing the setup card leaves the first boot installing (not measured: the card was not closed - ${FB_CLOSE_WHY:-no installing poll reached done>=1})" "-" "unproven"
  elif [ "${FB_CLOSE_PROVEN:-0}" -eq 1 ]; then
    claim "firstboot-card-close" "closing the setup card leaves the first boot installing (closed at done=${FB_DONE_AT_CLOSE} with ${FB_APP_AT_CLOSE:-none} in flight; afterwards done=${FB_DONE_NOW:-?} with ${FB_APP_NOW:-none} in flight)" "install-43-card-closed.png" "proven"
  else
    claim "firstboot-card-close" "closing the setup card leaves the first boot installing (nothing moved after the close: done stayed ${FB_DONE_AT_CLOSE} and the program in flight stayed ${FB_APP_AT_CLOSE:-none})" "install-43-card-closed.png" "failed"
  fi
  # And the card has to come back by itself when the machine needs an answer, which is
  # what makes closing it safe at all.
  case "${FB_CARD_BACK:-}" in
    "") claim "firstboot-card-return" "the setup card comes back by itself when the first boot needs an answer (not measured: no question appeared after the card was closed)" "-" "unproven" ;;
    0) claim "firstboot-card-return" "the setup card comes back by itself when the first boot needs an answer (it did not: no setup window was on screen when the state read wine-choice)" "install-44-card-back.png" "failed" ;;
    *) claim "firstboot-card-return" "the setup card comes back by itself when the first boot needs an answer (${FB_CARD_BACK} setup window on screen when the state read wine-choice)" "install-44-card-back.png" "proven" ;;
  esac
  note "stage 4e: the Windows support question answers itself with not now"
  # The decision this checks is the default itself, not just that the first boot
  # finished: a boot that spent a gigabyte nobody asked for finishes too. Nobody
  # answers the question in this test, so by=default is the answer under test.
  FB_WINE="$(printf '%s' "${FB_LINE:-}" | grep -o 'wine=[a-z-]*' | cut -d= -f2)"
  FB_BY="$(printf '%s' "${FB_LINE:-}" | grep -o 'by=[a-z-]*' | cut -d= -f2)"
  echo "Windows support answer at first boot: wine=${FB_WINE:-unread} by=${FB_BY:-unread}"
  if [ "${FB_WINE:-}" = "no" ] && [ "${FB_BY:-}" = "default" ]; then
    claim "firstboot-wine-default" "nobody answered the Windows support question, and the first boot left it at not now instead of downloading 1 GB by itself (wine=no, by=default)" "install-35-ready.png" "proven"
  elif [ "${FB_WINE:-}" = "yes" ] && [ "${FB_BY:-}" = "default" ]; then
    claim "firstboot-wine-default" "an unanswered Windows support question added Windows support by itself (wine=yes, by=default)" "install-35-ready.png" "failed"
  elif [ "${FB_BY:-}" = "person" ]; then
    claim "firstboot-wine-default" "the Windows support question was answered at the screen, so the default was not exercised (wine=${FB_WINE:-?}, by=person)" "install-35-ready.png" "unproven"
  else
    claim "firstboot-wine-default" "the Windows support question's default could not be read from the first boot state (${FB_LINE:-no state})" "install-35-ready.png" "unproven"
  fi
  note "stage 4f: every installed program has to open a window"
  # The launch row needs a settled desktop, not merely a state file that says complete: on run
  # 51479857001 the first boot reported FB=complete while the log's own FBAPP line still carried
  # "zoom:installing", and the launch row then measured a machine that was still installing. So the
  # gate is the install list being idle as well as the state being complete, and when it is not,
  # the four rows say which app was in flight instead of measuring a moving desktop.
  if [ "$FIRSTBOOT_DONE" -eq 1 ] && [ -z "${FB_APP_NOW:-}" -o "${FB_APP_NOW:-}" = "none" ]; then
    # WHICH PROGRAMS THIS RUN IS ABOUT. The check takes a list, so a launch-stages run asks it
    # about exactly the programs the first boot was asked for - one program opening a window is
    # the whole question - and a full run asks it about the whole catalogue as before.
    LAUNCH_ARGS="${ONLY_FB_APPS//,/ }"
    if [ -n "$LAUNCH_ARGS" ]; then
      NEED_N=$(printf '%s\n' $LAUNCH_ARGS | grep -c . || true)
    else
      NEED_N=10
    fi
    run_step launch 2400 <<EOS
su orion -s /bin/sh -c 'DISPLAY=:0 ORION_LAUNCH_WAIT=45 /usr/local/bin/orion-launch-check $LAUNCH_ARGS'
echo ORIONSTEP_launch
EOS
    # The whole catalogue, once, into this step's log: it is the row's subject, it is generated at
    # build time and it is not in the tree, and until run 51479857001 nothing captured it - the
    # row said "tried forgge" and there was no way to see the entry that said it.
    run_step catalogue 120 <<'EOS'
cat /usr/share/orion/firstboot/apps.json 2>/dev/null | head -c 20000
echo
echo ORIONSTEP_catalogue
EOS
    grep -o 'ORIONLAUNCH [a-z0-9.-]* [a-z]*.*' "$CURLOG" | sed 's/^/  /' | grep -v '^  ORIONLAUNCH catalogue' | tail -60
    OKN="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* ok' "$CURLOG" | wc -l)"
    FAILN="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* fail' "$CURLOG" | wc -l)"
    MISS="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* missing' "$CURLOG" | wc -l)"
    echo "launch check: ${OKN} opened, ${FAILN} did not, ${MISS} not shipped on this base"
    # THREE COUNTS, THREE VERDICTS. A product with no Linux build on this base is not a failed
    # launch: it is the "every product has a Linux build" debt showing up inside the image. On run
    # 49930912399 one row read "13 did, 24 did not (13 have no Linux build on this base)", and the
    # thirteen had no name - a debt that reads as a failure count is a debt nobody can work
    # through. So the not-shipped set gets its own row, named and countable, in the verdict this
    # script already has for "the check had no subject on this image" (na, printed as n/a and
    # counted apart from proven, failed and unproven). No row is deleted: the launch row still
    # says how many opened and how many did not, by name.
    # Which catalogue was read, in the row itself: the path and a digest of the bytes, because the
    # row's subject is that file and it is generated at build time, not in the tree.
    CATALOGUE="$(grep -o 'ORIONLAUNCH catalogue [^ ]* sha256=[0-9a-f]*' "$CURLOG" | tail -1 | sed 's/^ORIONLAUNCH catalogue //')"
    MISS_NAMES="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* missing' "$CURLOG" | awk '{print $2}' | sort | tr '\n' ' ')"
    FAIL_NAMES="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* fail' "$CURLOG" | awk '{print $2}' | sort | tr '\n' ' ')"
    # FOUR ROWS, NOT ONE AGGREGATE. "14 did, 16 did not" put a licence form and a missing binary
    # in the same sentence: a person reading it cannot tell a program that was never going to
    # ship from one that shipped and did not start. The split is by what the check itself said,
    # not by a list kept here: ok opened; fail has a Linux build and did not open, with the
    # check's own reason; missing web-app: is a web app that opens in a browser window; missing
    # anything else has no Linux build on this base, or waits for Windows support.
    ALLMISS="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* missing .*' "$CURLOG")"
    MISS_WEB_NAMES="$(printf '%s\n' "$ALLMISS" | awk '/ missing web-app:/ {print $2}' | sort | tr '\n' ' ')"
    MISS_WEB_N="$(printf '%s\n' "$ALLMISS" | awk '/ missing web-app:/ {print $2}' | grep -c . || true)"
    MISS_WEB_DETAIL="$(printf '%s\n' "$ALLMISS" | awk '/ missing web-app:/' | sed 's/^ORIONLAUNCH //; s/ missing /: /' | sort | tr '\n' ' ' | cut -c1-400)"
    MISS_REST_NAMES="$(printf '%s\n' "$ALLMISS" | awk '!/ missing web-app:/ {print $2}' | sort | tr '\n' ' ')"
    MISS_REST_N="$(printf '%s\n' "$ALLMISS" | awk '!/ missing web-app:/ {print $2}' | grep -c . || true)"
    MISS_REST_DETAIL="$(printf '%s\n' "$ALLMISS" | awk '!/ missing web-app:/' | sed 's/^ORIONLAUNCH //; s/ missing /: /' | sort | tr '\n' ' ' | cut -c1-500)"
    # A name on its own cannot be worked through. "capcut did not open" and "gimp did not open" are
    # different debts - one is a program with no Linux build on this base, the other is something
    # installed that does not start - and the row printed both in the same sentence. The reason the
    # check itself gave now goes beside each name, so the list says which it is checking.
    # Every name in the row, the reasons for the first few, a count of the rest. A row that names
    # four of the twenty things it found is an aggregate row wearing a list, and run 51347795246
    # shipped one: the reason text was cut at 700 characters and took the rest of the names with it.
    FAIL_DETAIL="$(grep -o 'ORIONLAUNCH [a-z0-9.-]* fail [^|]*' "$CURLOG" | sed 's/^ORIONLAUNCH //; s/ fail /: /' | sort | tr '\n' ' ' | cut -c1-500)"
    # Row 1: what launched. This row is about the programs that did open, so it cannot be
    # failed by the ones that did not - that is row 2's job, and one row that carries both is
    # how "16 did not" came to hide which sixteen and why.
    if [ "$OKN" -ge "$NEED_N" ] && [ -n "$ONLY_FB_APPS" ] && [ "$FAILN" -eq 0 ]; then
      claim "programs-launch" "a program with a Linux build opens a window on the installed system: all ${NEED_N} this run asked the first boot for opened (${ONLY_FB_APPS}), on a machine whose install list was only those (catalogue read: ${CATALOGUE:-path and digest not printed})" "install-35-ready.png" "proven"
    elif [ "$OKN" -ge "$NEED_N" ]; then
      claim "programs-launch" "the programs with a Linux build that the first boot installed open a window on the installed system: ${OKN} opened (catalogue read: ${CATALOGUE:-path and digest not printed})" "install-35-ready.png" "proven"
    elif [ -n "$ONLY_FB_APPS" ]; then
      claim "programs-launch" "a program with a Linux build opens a window on the installed system (only ${OKN} of the ${NEED_N} this run asked for opened: ${ONLY_FB_APPS})" "install-logs/serial-boot-net.log" "unproven"
    else
      claim "programs-launch" "the programs with a Linux build open a window on the installed system (only ${OKN} opened, which is fewer than the list carries, so the check itself did not finish and nothing is known about the rest)" "install-logs/serial-boot-net.log" "unproven"
    fi
    # Row 2: what had a Linux build and did not open, each with the reason the check gave.
    if [ "$FAILN" -gt 0 ]; then
      claim "programs-launch-failed" "these have a Linux build on this base and did not open a window (${FAILN} of $((OKN + FAILN + MISS))): ${FAIL_NAMES:-unnamed} - the check's own reasons, first few: ${FAIL_DETAIL:-none recorded} (catalogue read: ${CATALOGUE:-path and digest not printed})" "install-logs/serial-boot-net.log" "failed"
    elif [ -n "$ONLY_FB_APPS" ]; then
      claim "programs-launch-failed" "every program this run asked the first boot for opened a window (0 of ${NEED_N} did not)" "install-35-ready.png" "proven"
    else
      claim "programs-launch-failed" "every program with a Linux build on this base opened a window (0 of $((OKN + FAILN + MISS)) did not)" "install-35-ready.png" "proven"
    fi
    # Row 3: the web apps, named with the product's own reason.
    if [ "${MISS_WEB_N:-0}" -gt 0 ]; then
      claim "programs-launch-webapp" "these open in a browser window and have no Linux binary to launch, so there was nothing to start (${MISS_WEB_N} of $((OKN + FAILN + MISS))): ${MISS_WEB_NAMES:-unnamed} - the setup's own reasons, first few: ${MISS_WEB_DETAIL:-none recorded}" "install-logs/serial-boot-net.log" "na"
    elif [ -n "$ONLY_FB_APPS" ]; then
      claim "programs-launch-webapp" "this run asked the first boot for ${ONLY_FB_APPS} only, so the products that are a web app were not part of it" "-" "na"
    fi
    # Row 4: everything else that was never going to launch here, named with its reason.
    if [ "${MISS_REST_N:-0}" -gt 0 ]; then
      claim "programs-launch-not-shipped" "no Linux build on this base for these, or they wait for Windows support, so there was nothing to launch (${MISS_REST_N} of $((OKN + FAILN + MISS))): ${MISS_REST_NAMES:-unnamed} - the reasons, first few: ${MISS_REST_DETAIL:-none recorded}" "install-logs/serial-boot-net.log" "na"
    elif [ -n "$ONLY_FB_APPS" ]; then
      claim "programs-launch-not-shipped" "this run asked the first boot for ${ONLY_FB_APPS} only, so the products with no Linux build on this base were not part of it" "-" "na"
    fi
    run_step setupwin 240 <<'EOS'
su orion -s /bin/sh -c 'DISPLAY=:0 /usr/local/bin/orion-firstboot --ui &' >/dev/null 2>&1 || true
sleep 20
echo "SETUP_WIN=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -ciE 'ORION setup|إعداد ORION|ORION is ready|ORION جاهز|Windows programs|برامج ويندوز' || true)"
echo "SETUP_ENTRY=$(grep -c 'Name=ORION setup' /usr/share/applications/orion-setup.desktop 2>/dev/null || echo 0)"
su orion -s /bin/sh -c 'pkill -f "orion-firstboot --ui"' 2>/dev/null || true
echo ORIONSTEP_setupwin
EOS
    grep -o 'SETUP_WIN=[0-9]*\|SETUP_ENTRY=[0-9]*' "$CURLOG" | sed 's/^/  /'
    if [ "$(grep -o 'SETUP_WIN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)" -ge 1 ] &&
       [ "$(grep -o 'SETUP_ENTRY=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)" -ge 1 ]; then
      claim "wine-choice-on-desktop" "the Windows support choice is on the desktop afterwards: ORION setup opens and can change it" "install-35-ready.png" "proven"
    else
      claim "wine-choice-on-desktop" "the Windows support choice is on the desktop afterwards: ORION setup opens and can change it" "install-logs/serial-boot-net.log" "failed"
    fi
    # WhatsApp is not offered as a web app, and the product says so itself: the setup's own
    # catalogue marks it "غير متاح" because it publishes an unfree web app. This row used to
    # launch https://web.whatsapp.com by hand and call the product broken when no window
    # appeared - a row that overrides the product's own decision measures the harness, not the
    # machine. It reports the decision instead, as n/a with the product's reason.
    claim "whatsapp-web" "WhatsApp is not offered as a web app: the setup's own catalogue marks it unavailable because it publishes an unfree web app, so there is no window to prove" "-" "na"
    run_step webapps_kill 120 <<'EOS'
su orion -s /bin/sh -c 'pkill -f orion-webapp; pkill -f "class=WhatsApp"' 2>/dev/null || true
echo ORIONSTEP_webapps_kill
EOS

    # ---- ROW B: WHERE THE ADD WOULD FETCH FROM, AND HOW FAST ----
    # Two questions were being answered by one row. "Did the add finish inside 1800s" measures GitHub's
    # link to this runner as much as it measures ORBIT, and a row that can only pass on a fast runner is
    # a row that fails for reasons nobody can fix. This one measures the SOURCE: the address apt would
    # use, the version it would install, the bytes it would move, the rate over the first sixty seconds,
    # and the time to 1 GB projected from that rate. A slow source is a true fact about the source and
    # the row stays green with the projection in its own sentence. Whether the mechanism works - button,
    # apt, wine, a program on screen, an entry afterwards - is Row A's question, measured against a local
    # package set so it never reads the real download's progress.
    run_step wine_source 240 <<'EOS'
apt-get install -y --print-uris --no-install-recommends wine wine64 2>/dev/null \
  | grep -o "^'[^']*'[[:space:]].*" | head -40 > /tmp/wine-uris.txt
echo "WINE_URIS=$(wc -l < /tmp/wine-uris.txt)"
echo "WINE_TOTAL=$(awk '{s+=$3} END{print s+0}' /tmp/wine-uris.txt)"
echo "WINE_FIRST=$(head -1 /tmp/wine-uris.txt | cut -d"'" -f2)"
echo "WINE_HOST=$(head -1 /tmp/wine-uris.txt | cut -d"'" -f2 | sed -E 's#^https?://([^/]+)/.*#\1#')"
echo "WINE_VERSION=$(apt-cache policy wine 2>/dev/null | awk '/Candidate:/{print $2; exit}')"
FIRST=$(head -1 /tmp/wine-uris.txt | cut -d"'" -f2)
if [ -n "$FIRST" ]; then
  echo "WINE_RATE=$(curl -sS -o /dev/null --max-time 60 -w '%{speed_download}' "$FIRST" 2>/dev/null || echo 0)"
fi
echo ORIONSTEP_wine_source
EOS
    WINE_URIS_N="$(grep -o 'WINE_URIS=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
    WINE_TOTAL="$(grep -o 'WINE_TOTAL=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
    WINE_HOST="$(grep -o 'WINE_HOST=.*' "$CURLOG" | tail -1 | cut -d= -f2- | tr -d '\r')"
    WINE_VERSION="$(grep -o 'WINE_VERSION=.*' "$CURLOG" | tail -1 | cut -d= -f2- | tr -d '\r')"
    WINE_RATE="$(grep -o 'WINE_RATE=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
    WINE_PROJ="$(awk -v b="${WINE_TOTAL:-0}" -v r="${WINE_RATE:-0}" 'BEGIN{
        if (b <= 0 || r <= 0) { print ""; exit }
        s = b / r; g = 1073741824 / r;
        printf "%d bytes at %d bytes/s is %d minute(s); 1 GB at that rate is %d minute(s)", b, r, (s+59)/60, (g+59)/60 }')"
    echo "windows source: ${WINE_URIS_N:-?} package(s), ${WINE_TOTAL:-?} bytes from ${WINE_HOST:-?}, wine ${WINE_VERSION:-?}, rate ${WINE_RATE:-?} B/s"
    if [ "${WINE_URIS_N:-0}" -ge 1 ] && [ "${WINE_TOTAL:-0}" -gt 0 ]; then
      claim "windows-source" "the add would fetch ${WINE_URIS_N} package(s) totalling ${WINE_TOTAL} bytes from ${WINE_HOST:-an unnamed host}, and apt would install wine ${WINE_VERSION:-an unnamed version}" "-" "proven"
    elif [ -n "${WINE_HOST:-}" ]; then
      claim "windows-source" "the add names a source but no packages could be counted (${WINE_HOST}, wine ${WINE_VERSION:-unnamed}), so what the add would fetch is unmeasured" "-" "unproven"
    else
      claim "windows-source" "the add's source could not be read at all: apt-get --print-uris named no package for wine on this system, so where the add fetches from is unmeasured" "-" "unproven"
    fi
    if [ -n "${WINE_PROJ:-}" ]; then
      claim "windows-source-rate" "the add's source moves data at ${WINE_RATE} bytes/s over sixty seconds, so ${WINE_PROJ}" "-" "proven"
    else
      claim "windows-source-rate" "the add's source rate was not measured (packages counted: ${WINE_URIS_N:-0}, bytes: ${WINE_TOTAL:-0}, rate: ${WINE_RATE:-none}), so how long the add would take is unknown" "-" "unproven"
    fi

    # ---- Windows support, turned on the way a person would turn it on ----
    # The first boot now leaves this at not now, so the Windows programs are proved by
    # turning Windows support on from the desktop entry afterwards. The state file
    # decides, not the click: a button that was never pressed and a button that did
    # nothing look identical from the outside, so nothing is asserted until the state
    # says wine=yes with by=person.
    note "stage 4g: Windows support turned on from the desktop entry"
    run_step wineon_click 300 <<'EOS'
FB=/var/lib/orion/firstboot.json
state(){ python3 -c "import json;d=json.load(open('$FB'));print('%s %s' % (d.get('wine'), d.get('wine_by')))" 2>/dev/null; }
echo "WINEON_BEFORE=$(state)"
# The wait step runs in its own shell and cannot see this one, and "the state did not change"
# only means something against the state before the press. One file, read by the next step.
state > /tmp/wineon-before.txt 2>/dev/null || true
su orion -s /bin/sh -c 'DISPLAY=:0 gtk-launch orion-setup.desktop' >/dev/null 2>&1 &
sleep 15
echo "WINEON_WIN=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -ciE 'ORION setup|إعداد ORION|Windows programs|برامج ويندوز' || true)"
# The window is focused and the first button, Add Windows support, is taken. The keyboard
# is used instead of coordinates: a coordinate is a guess about a layout, and this card
# has been laid out again twice already.
# Activate by id, not by title: wmctrl -a matches the title, and on an Arabic desktop the
# title is "إعداد ORION", so the window was never raised and the Tab that followed went to
# whatever was in front. The id comes from the same union of titles the counts use.
WID=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -E 'ORION setup|إعداد ORION|Windows programs|برامج ويندوز' | awk '{print $1}' | head -1)
if [ -n "${WID:-}" ]; then su orion -s /bin/sh -c "DISPLAY=:0 wmctrl -i -a $WID" 2>/dev/null || true; fi
sleep 2
# Press the button by its accessible name, not by tab order. Tab order was the whole reason
# this row could not tell a working button from a missing one: run 51238205971 photographed the
# window with the button visible and the row still said "did not install Windows support",
# because all it knew was that Tab had not landed on it. The helper walks AT-SPI for the name
# and activates it, and says which of the three things happened: pressed, not-found (with the
# buttons the screen did offer), or no accessibility bus at all.
WINE_BUTTON="أضف دعم ويندوز"
# ONE RENDERING. This step used to echo WINEON_PRESS= while the row quoted a second capture of
# the same press, and on run 51291555658 the echo printed empty while the row carried the string -
# two renderings of one fact, one of them wrong. The helper's own line is the value now: the step
# prints nothing of its own, and the row quotes what the helper said, verbatim.
su orion -s /bin/sh -c "DISPLAY=:0 XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus /usr/local/bin/orion-press-button '$WINE_BUTTON'" 2>&1 || true
sleep 20
echo "WINEON_AFTER=$(state)"
echo ORIONSTEP_wineon_click
EOS
    # The frame that is meant to show "its Add Windows support button was taken" used to be
    # taken after the step killed the window, so it showed an empty desktop and proved nothing
    # about the click. The click is its own step now and the frame is taken while the window is
    # still up: what the click did - a spinner, an error, or the card still there - is visible.
    shot2 "$SHOTS/36b-wine-on.ppm"
    # read now, from the click step's own log: the wait step writes its own transcript and the
    # window count only exists in the one before it
    WINEON_WIN="$(grep -o 'WINEON_WIN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
    WINEON_AFTER="$(grep -o 'WINEON_AFTER=[a-z]* [a-z]*' "$CURLOG" | tail -1 | cut -d' ' -f1 | cut -d= -f2)"
    run_step wineon_wait 1800 <<'EOS'
FB=/var/lib/orion/firstboot.json
state(){ python3 -c "import json;d=json.load(open('$FB'));print('%s %s' % (d.get('wine'), d.get('wine_by')))" 2>/dev/null; }
title(){ su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -iE 'ORION setup|إعداد ORION|Windows programs|برامج ويندوز|Wine' | awk '{$1="";$2="";$3="";print}' | tr '\n' '|'; }
# The install is a 1 GB download. The old loop broke on the FIRST state it read, and that state is
# "no" before the press as well as after it, so it broke immediately and the row reported "state
# no" twenty seconds after a press that may have started a download - a red on an unfinished
# download, which is not a verdict. So the question is asked in two parts: did the press move
# anything at all inside 90 seconds, and then, only while it is moving, did it finish.
BEFORE="$(cat /tmp/wineon-before.txt 2>/dev/null)"
TITLE0="$(title)"
STAMP0="$(stat -c %Y "$FB" 2>/dev/null)"
echo "WINEON_WAIT_BEFORE=${BEFORE:-unread}"
echo "WINEON_TITLE_BEFORE=${TITLE0:-none}"
started=no
n=0
while [ $n -lt 6 ]; do
  [ "$(state)" != "$BEFORE" ] && { started=state; break; }
  [ "$(stat -c %Y "$FB" 2>/dev/null)" != "$STAMP0" ] && { started=statefile; break; }
  [ "$(title)" != "$TITLE0" ] && { started=title; break; }
  sleep 15
  n=$((n+1))
done
echo "WINEON_STARTED=${started}"
n=0
while [ "$started" != no ] && [ $n -lt 50 ]; do
  case "$(state | cut -d' ' -f1)" in yes|failed) break ;; esac
  sleep 30
  n=$((n+1))
done
echo "WINEON_FINAL=$(state)"
echo "WINEON_TITLE_AFTER=$(title)"
su orion -s /bin/sh -c 'pkill -f "orion-firstboot --ui"' 2>/dev/null || true
echo ORIONSTEP_wineon_wait
EOS
    grep -o 'WINEON_[A-Z]*=[a-z0-9 ]*' "$CURLOG" | sed 's/^/  /' | tail -6
    shot2 "$SHOTS/36c-wine-final.ppm"
    WINEON_FINAL="$(grep -o 'WINEON_FINAL=[a-z]* [a-z]*' "$CURLOG" | tail -1 | cut -d' ' -f1 | cut -d= -f2)"
    WINEON_BY="$(grep -o 'WINEON_FINAL=[a-z]* [a-z]*' "$CURLOG" | tail -1 | cut -d' ' -f2)"
    # 400 characters, not 400 bytes: the button's name is Arabic, and a byte cut left the row
    # quoting a name with half a glyph on the end on run 51291555658.
    WINEON_PRESS="$(grep -o 'ORIONPRESS .*' "$CURLOG" | tail -1 | python3 -c 'import sys; print(sys.stdin.read().strip()[:400])' 2>/dev/null)"
    WINEON_STARTED="$(grep -o 'WINEON_STARTED=[a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
    echo "Windows support from the desktop: setup window=${WINEON_WIN:-?}, state=${WINEON_FINAL:-?}, by=${WINEON_BY:-?}"
    echo "the button press: ${WINEON_PRESS:-nothing}"
    if [ "${WINEON_WIN:-0}" -ge 1 ] && [ "${WINEON_FINAL:-}" = "yes" ] && [ "${WINEON_BY:-}" = "person" ]; then
      claim "wine-on-desktop" "Windows support is turned on from the desktop entry: ORION setup opens, its Add Windows support button is taken, and the install finishes (wine=yes, by=person)" "install-36b-wine-on.png" "proven"
    elif [ "${WINEON_FINAL:-}" = "yes" ]; then
      claim "wine-on-desktop" "Windows support ends up installed, but not as the person's answer from the desktop (wine=yes, by=${WINEON_BY:-?})" "install-36b-wine-on.png" "unproven"
    elif [ "${WINEON_WIN:-0}" -ge 1 ] && [ -z "${WINEON_FINAL:-}" -o "${WINEON_FINAL:-}" = unread ]; then
      claim "wine-on-desktop" "ORION setup opens from the desktop, but whether its Add Windows support button installed Windows support could not be read, so nothing is known about it" "install-36b-wine-on.png" "unproven"
    elif printf '%s' "${WINEON_PRESS:-}" | grep -q "no-atspi"; then
      claim "wine-on-desktop" "ORION setup opens from the desktop, but the accessibility bus is not there, so the Add Windows support button could not be pressed by name and nothing is known about it (${WINEON_PRESS})" "install-36b-wine-on.png" "unproven"
    elif printf '%s' "${WINEON_PRESS:-}" | grep -q "disabled="; then
      claim "wine-on-desktop" "Windows support can be turned on from the desktop (the Add Windows support button is on the card and cannot be pressed: ${WINEON_PRESS:-nothing}, so a person pressing it with a mouse would get nothing either)" "install-36b-wine-on.png" "failed"
    elif printf '%s' "${WINEON_PRESS:-}" | grep -q "not-found"; then
      claim "wine-on-desktop" "ORION setup opens from the desktop but no button carries the name Add Windows support; the screen offered: ${WINEON_PRESS}" "install-36b-wine-on.png" "failed"
    elif [ "${WINEON_STARTED:-}" = "no" ] && [ "${WINEON_FINAL:-}" = "no" ]; then
      claim "wine-on-desktop" "ORION setup opens from the desktop and the Add Windows support button was pressed by its accessible name (${WINEON_PRESS:-the press helper printed nothing}), and nothing moved in 90 seconds: the state stayed ${WINEON_FINAL}, the setup's window title did not change and its state file was not written. A press that moves nothing is the defect this row exists for" "install-36b-wine-on.png" "failed"
    elif [ "${WINEON_STARTED:-}" != "no" ] && [ -n "${WINEON_STARTED:-}" ]; then
      claim "wine-on-desktop" "ORION setup opens from the desktop, the Add Windows support button was pressed by its accessible name (${WINEON_PRESS:-the press helper printed nothing}), and the setup started working on it (${WINEON_STARTED} moved) but Windows support had not finished when the window closed (state ${WINEON_FINAL:-unread}). An unfinished 1 GB download is not a failure and it is not a pass" "install-36b-wine-on.png" "unproven"
    elif [ "${WINEON_WIN:-0}" -ge 1 ]; then
      claim "wine-on-desktop" "ORION setup opens from the desktop, the Add Windows support button was pressed by its accessible name (${WINEON_PRESS:-the press helper printed nothing}), and Windows support did not install (state ${WINEON_FINAL:-unread})" "install-36b-wine-on.png" "failed"
    else
      claim "wine-on-desktop" "Windows support can be turned on from the desktop (ORION setup never opened from its desktop entry)" "install-36b-wine-on.png" "failed"
    fi
  else
    # Four rows with no artifact and no reason read as four small failures. They are
    # one thing: the first boot never said it was complete, so there was no desktop
    # this stage could stand on. Name it once, in every row.
    if [ "$FIRSTBOOT_DONE" -eq 1 ]; then
      NOWHY="the first boot's install list was still working when this row would have run (${FB_IDLE_NOTE:-no idle wait ran}; in flight ${FB_APP_NOW:-unknown}), so the desktop it measured would have been moving (last state: ${FB_LINE:-nothing})"
    else
      NOWHY="the first boot never reported itself complete, so this stage had no finished desktop to check (last state: ${FB_LINE:-nothing})"
    fi
    claim "programs-launch" "the programs with a Linux build open a window on the installed system (not measured: $NOWHY)" "" "unproven"
    claim "programs-launch-failed" "the programs with a Linux build that did not open (not measured: $NOWHY)" "" "unproven"
    claim "programs-launch-webapp" "the products that are a web app rather than a program (not measured: $NOWHY)" "" "unproven"
    claim "wine-choice-on-desktop" "the Windows support choice is on the desktop afterwards (not measured: $NOWHY)" "" "unproven"
    claim "wine-on-desktop" "Windows support can be turned on from the desktop (not measured: $NOWHY)" "" "unproven"
    claim "whatsapp-web" "WhatsApp is not offered as a web app, so there is nothing to measure here (the setup's own catalogue marks it unavailable)" "-" "na"
  fi
else
  echo "ERROR: the network boot never reached a shell"
  claim "firstboot-network" "with a network the first boot installs the pinned list by itself" "install-34-installing.png" "unproven"
  claim "programs-launch" "the programs with a Linux build open a window on the installed system" "" "unproven"
  claim "programs-launch-failed" "the programs with a Linux build that did not open" "" "unproven"
  claim "programs-launch-webapp" "the products that are a web app rather than a program" "" "unproven"
fi
stopq
# The first-boot stages each end by stopping their machine, and this is where that
# stopped being true for what follows: run 48059097654 ran stage 4g, the hold, the
# kernel update and their claims against a socket nobody was listening on, printing
# "cannot connect to ser2.sock" and "/tmp/holdblocks.sh never arrived intact" instead
# of a result. Those four stages are not failing, they are not running. Bring the
# machine back on the same disk before any of them type into a console.
CURLOG=$WORK/serial-boot2.log
start_installed_vm

if ! wait_shell; then
  echo "ERROR: the installed system did not come back after the first-boot stages; the stages that follow have no machine to run on"
fi

note "stage 4g: a file opened from Files lands in gdebi, and a .exe in Wine"
run_step filesopen 900 <<'EOS'
# The filesystem routes take a token, and a token is minted on the host's unix socket for the
# process the host started for an app - not over HTTP, where any local process could ask. This
# script runs as root, which the socket allows on purpose: root can read the disk anyway, and the
# boot test needs a token without pretending to be the Files program.
# The answer, not just the token: run 50625542953 got an empty token here, the three rows below
# reported it as the product refusing a scoped listing, and the reason was never printed. Whatever
# the host says now goes on the console, and a token that was never minted is an unmeasured row.
ANS="$(python3 - <<'PY2'
import json, os, socket
p = os.environ.get("ORION_HOST_SOCK") or "/run/user/1000/orion-host.sock"
# THE PATH IS CONSTRUCTED HERE, SO THE FAILURE MUST CARRY IT. A unix-socket connect raises
# FileNotFoundError with no filename in it - Python has none to give, because the path is not a
# file it opened - so run 52775210203 printed "FileNotFoundError: [Errno 2] No such file or
# directory" and the path it could not reach was nowhere in the log. The message is built from
# what this code knows rather than from what the exception happens to carry.
# AND THE SOCKET'S OWN STATE IS PRINTED BEFORE THE ATTEMPT, not after it: a diagnostic that only
# prints on the success path is absent exactly when it is needed.
print("SESSION_SOCKET=%s %s" % ("present" if os.path.exists(p) else "missing", p))
try:
    _st = os.stat(p)
    print("SESSION_SOCKET_LS=mode=%o size=%d" % (_st.st_mode, _st.st_size))
except OSError as _exc:
    print("SESSION_SOCKET_LS=cannot stat %s: %s" % (p, _exc))
try:
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM); c.settimeout(5); c.connect(p)
    c.sendall(b'{"cmd":"session","app":"files"}\n')
    raw = b""
    while b"\n" not in raw:
        chunk = c.recv(4096)
        if not chunk: break
        raw += chunk
    print(raw.split(b"\n",1)[0].decode("utf-8","replace"))
except Exception as exc:
    print(json.dumps({"ok": False, "error": "cannot connect to %s: %s: %s" % (p, type(exc).__name__, exc)}))
PY2
)"
TOK="$(printf '%s' "$ANS" | python3 -c 'import json,sys;print(json.loads(sys.stdin.read() or "{}").get("token",""))' 2>/dev/null)"
echo "SESSION_ANSWER=$(printf '%s' "$ANS" | head -c 300)"
echo "SESSION_SOCKET_SHELL=$([ -S /run/user/1000/orion-host.sock ] && echo present || echo missing) $(ls -l /run/user/1000/orion-host.sock 2>&1 | head -c 120)"
echo "SHELL_SOCKET_LINE=$(grep -o 'host-socket=[^ ]*' /var/log/orion-shell.log 2>/dev/null | tail -1)"
echo "SESSION_HTTP=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:8770/api/session)"
echo "TOKEN=${TOK:+minted}"
echo "FS_NOTOKEN=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 'http://127.0.0.1:8770/api/fs/list?path=/usr/share/orion/samples')"
echo "FS_OUTSIDE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H "X-Orion-Token: $TOK" 'http://127.0.0.1:8770/api/fs/list?path=/etc')"
echo "OPEN_NOTOKEN=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST -d '{"path":"/usr/share/orion/samples/orion-hello.deb"}' http://127.0.0.1:8770/api/open)"
echo "FS_LIST=$(curl -s --max-time 10 -H "X-Orion-Token: $TOK" 'http://127.0.0.1:8770/api/fs/list?path=/usr/share/orion/samples' | head -c 400)"
echo "FS_HEALTH=$(curl -s --max-time 10 http://127.0.0.1:8770/api/health)"
# The program a person actually uses. It is started through the host's own launch route, which is
# the only thing that makes its pid a credential on the minting socket: a Files started some other
# way has no claim on the app's files and says so in its window.
echo "LAUNCH_FILES=$(curl -s --max-time 15 -X POST -d '{"cmd":"launch","app":"files"}' http://127.0.0.1:8770/api/apps)"
sleep 25
echo "FILES_WIN=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -ciE "Files|الملفات" || true)"
# Opened the way a person opens it: the host starts Files on the document, and Files hands it to
# whatever the system says opens a .deb. The document has to be inside what Files may reach, which
# is the same rule that stops it reading the rest of the disk.
echo "OPEN_DEB=$(curl -s --max-time 15 -X POST -d '{"cmd":"launch","app":"files","doc":"/usr/share/orion/samples/orion-hello.deb"}' http://127.0.0.1:8770/api/apps)"
sleep 20
echo "DEB_WIN=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -ci orion-hello || true)"
su orion -s /bin/sh -c 'DISPLAY=:0 /usr/local/bin/orion-firstboot --accept-wine' >>/var/log/orion-firstboot.log 2>&1 || true
# THE CAUSE, RECORDED WHERE IT HAPPENS. Run 52645634462 proved windows-support on "wine
# state: yes" while the two rows that could have shown a person turning support on were
# unproven, and the disc ships no wine package at all - so the only thing on that machine
# that put Wine there was this line, three lines up, run by the harness to have an .exe to
# open. A state the row cannot attribute is unproven, not a pass, so the harness says out
# loud that it was the one who switched the support on.
echo "WINE_OURCALL=this harness ran orion-firstboot --accept-wine in stage 4g, to have an .exe to open"
# A Windows program where Files may actually reach it. This was /home/orion/notepad.exe, on the
# belief that Files reaches the home directory and the samples; run 52607354668, 2026-12-29 answered
# otherwise, in the launch's own words: {"error": "/home/orion/notepad.exe is outside what files may
# reach", "roots": ["/usr/share/orion/samples"]}. So the row measured the sandbox doing its job and
# read as a product failure. The sample goes inside the roots the server itself names, and the path is
# checked against them before the launch rather than assumed.
EXE_SRC="$(ls /usr/lib/x86_64-linux-gnu/wine/x86_64-windows/notepad.exe 2>/dev/null | head -1)"
# THE SAMPLE IS ON THE DISC NOW. It used to be copied out of Wine's own tree, so a machine without
# Wine had no sample at all and the row could only ever say "no sample" - a fixture that was never
# there, not a fact about the product (run 52731703515, 2026-12-30). build/make-sample-exe.sh puts a
# real Windows program beside orion-hello.deb, so the file a person could open exists whether or not
# Wine does. What changes with Wine is whether anything runs it, and the two claims are kept apart
# in the sentences below: reachable is not the same claim as run.
EXE=/usr/share/orion/samples/orion-hello.exe
if [ ! -f "$EXE" ] && [ -n "$EXE_SRC" ]; then cp -f "$EXE_SRC" "$EXE" 2>/dev/null; chown orion:orion "$EXE" 2>/dev/null; fi
[ -f "$EXE" ] || EXE="$(ls /usr/share/orion/samples/*.exe 2>/dev/null | head -1)"
echo "EXE=${EXE:-none}"
echo "WINE_STATE=$(python3 -c "import json;print(json.load(open('/var/lib/orion/firstboot.json')).get('wine'))" 2>/dev/null)"
# Who answered, in the setup's own record: "person" for the card, "default" for a question
# nobody answered, "command" for a command line (older images said "unattended"). Without this the row knows the state and
# not its cause, which is how a harness-installed Wine came to be reported as the machine's.
echo "WINE_BY=$(python3 -c "import json;print(json.load(open('/var/lib/orion/firstboot.json')).get('wine_by'))" 2>/dev/null)"
# "files", not "orion-files": the host knows the app by the id the registry gives it, and an id it
# does not know is a launch that never happened - which would read as "ORION cannot open a .exe".
echo "OPEN_EXE=$(curl -s --max-time 15 -X POST -d "{\"cmd\":\"launch\",\"app\":\"files\",\"doc\":\"$EXE\"}" http://127.0.0.1:8770/api/apps)"
sleep 35
echo "EXE_WIN=$(su orion -s /bin/sh -c 'DISPLAY=:0 wmctrl -l' 2>/dev/null | grep -ci notepad || true)"
# WHAT THE MACHINE SAYS ABOUT THE FILE, ASKED ON THE MACHINE. These three lines used to be run by the
# HARNESS, on the runner, against a variable that only exists inside this guest - so on run
# 52775210203 (2026-12-30) the row read an empty path, found no file type, and reported "the sample is
# none what Files may reach - no sample at all" while this very block had just printed EXE= with the
# sample's path and Files had opened it. The host cannot answer a question about the guest's files;
# the guest answers it here and the host reads the answer out of the log, the way it reads every other
# guest fact on this row.
echo "EXE_TYPE=$(xdg-mime query filetype "$EXE" 2>/dev/null | head -1)"
echo "EXE_HANDLER=$(xdg-mime query default "$(xdg-mime query filetype "$EXE" 2>/dev/null | head -1)" 2>/dev/null | head -1)"
echo "EXE_LAUNCH_LOG=$(tail -c 400 /tmp/orion-wine-launch.log 2>/dev/null | tr '\n' '|')"
echo ORIONSTEP_filesopen
EOS
shot2 "$SHOTS/35-files-window.ppm"
shot2 "$SHOTS/36-deb-open.ppm"
sleep 4
shot2 "$SHOTS/37-exe-open.ppm"
# Two claims, two frames, four seconds apart with no action between them: when neither window opens,
# the two pictures are the same file, and on run 49930912399 they were - identical sha256 - so the .deb
# row and the .exe row each named a photograph that could only ever show one of them, and it showed
# neither (an ORION window with a welcome popup). A frame that cannot tell two claims apart is not
# evidence for either, so when they are identical the claim says so in its own sentence.
SH36="$(sha256sum "$SHOTS/36-deb-open.ppm" 2>/dev/null | cut -d' ' -f1)"
SH37="$(sha256sum "$SHOTS/37-exe-open.ppm" 2>/dev/null | cut -d' ' -f1)"
if [ -n "$SH36" ] && [ "$SH36" = "$SH37" ]; then
  SAME_FRAME=" - and the two frames are the same picture (sha256 ${SH36%${SH36#??????}}...), so the screen did not change between the two actions: whatever it shows, it cannot tell this row from files-open-deb"
else
  SAME_FRAME=""
fi
FILES_WIN="$(grep -o 'FILES_WIN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
LAUNCH_FILES="$(grep -o 'LAUNCH_FILES=.*' "$CURLOG" | tail -1 | cut -d= -f2-)"
echo "ORION's Files: launch=[$(echo "$LAUNCH_FILES" | head -c 100)] window=${FILES_WIN:-?}"
# The row that closes this lane: a program a person opens, showing a real directory, with a frame
# to look at. A 200 from curl is not that, and this row exists because the promise is the window.
if [ "${FILES_WIN:-0}" -ge 1 ]; then
  # "opens a window", not "lists a directory": run 50625542953's frame shows the window with an empty
  # list and the app's own footer saying "Could not open orion-hello.deb: outside this token's scope".
  # The listing is files-real-tree's row; a row that claims both while the picture shows one is the
  # thing this file exists not to do.
  claim "files-window" "ORION's own Files opens from the launcher and draws its window on the machine (window present; the listing is its own row; launch said $(echo "$LAUNCH_FILES" | head -c 60))" "install-35-files-window.png" "proven"
else
  claim "files-window" "ORION's own Files opens from the launcher and draws its window on the machine (no Files window: the launch said $(echo "$LAUNCH_FILES" | head -c 120))" "install-35-files-window.png" "failed"
fi
FS_LIST="$(grep -o 'FS_LIST=.*' "$CURLOG" | tail -1)"
FS_NOTOKEN="$(grep -o 'FS_NOTOKEN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
FS_OUTSIDE="$(grep -o 'FS_OUTSIDE=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
OPEN_NOTOKEN="$(grep -o 'OPEN_NOTOKEN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
echo "files scope: no token=${FS_NOTOKEN:-?} outside-root=${FS_OUTSIDE:-?} open-without-token=${OPEN_NOTOKEN:-?}"
DEB_WIN="$(grep -o 'DEB_WIN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
EXE_WIN="$(grep -o 'EXE_WIN=[0-9]*' "$CURLOG" | tail -1 | cut -d= -f2)"
SESSION_ANSWER="$(grep -o 'SESSION_ANSWER=.*' "$CURLOG" | tail -1 | cut -d= -f2-)"
TOK_MINTED="$(grep -o 'TOKEN=minted' "$CURLOG" | tail -1)"
OPEN_DEB="$(grep -o 'OPEN_DEB=.*' "$CURLOG" | tail -1 | cut -d= -f2-)"
OPEN_EXE="$(grep -o 'OPEN_EXE=.*' "$CURLOG" | tail -1 | cut -d= -f2-)"
echo "files opens: deb=[$(echo "$OPEN_DEB" | head -c 120)] exe=[$(echo "$OPEN_EXE" | head -c 120)]"
echo "files token: ${TOK_MINTED:-none} answer=[$(echo "$SESSION_ANSWER" | head -c 200)]"
WINE_STATE="$(grep -o 'WINE_STATE=[a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
WINE_BY="$(grep -o 'WINE_BY=[a-z]*' "$CURLOG" | tail -1 | cut -d= -f2)"
WINE_OURCALL="$(grep -o 'WINE_OURCALL=.*' "$CURLOG" | tail -1 | cut -d= -f2- | tr -d '\r')"
# THE SOURCE OF THE WINE STATE, IN WORDS THE ROW CAN CARRY. A value is not a fact: on run
# 52645634462 the system had Wine, no row said what put it there, and the answer was the
# harness's own --accept-wine call. wine_by is the setup's record of who answered; the
# harness's own call is named separately, because support this test switched on is not
# support a person asked for. No answer at all means the row cannot claim the state.
wine_source() {
  case "${WINE_BY:-}" in
    person) printf 'put there by a person answering the setup card (wine_by=person)' ;;
    default) printf 'put there by the setup%s own default, with nobody answering (wine_by=default)' "'" ;;
    command) printf 'put there by a command line rather than the card (wine_by=command; %s)' "${WINE_OURCALL:-the harness made no such call}" ;;
    # A disc built before 2026-01-02 records the same fact under the old word, and a reader that
    # dropped it would call those machines unattributed. The old name is named as the old name.
    unattended) printf 'put there by a command line rather than the card (an older image recorded this as wine_by=unattended, now wine_by=command; %s)' "${WINE_OURCALL:-the harness made no such call}" ;;
    "") printf '' ;;
    *) printf 'the setup records wine_by=%s' "$WINE_BY" ;;
  esac
}
WINE_SRC="$(wine_source)"
echo "files: list=[$(echo "$FS_LIST" | head -c 120)] deb window=${DEB_WIN:-?} exe window=${EXE_WIN:-?} wine=${WINE_STATE:-?} by=${WINE_BY:-unread}"
# These rows used to call /api/fs/list and /api/open with no token. a55a9a9 removed the unscoped
# routes and put a token from /api/session in front of the scoped ones, and the rows were left
# behind: they read as product failures for four runs while the API was doing what it was built to
# do. They mint a token now, and the two refusals that make the scope worth having - no token, and a
# path outside the token's roots - are rows of their own rather than an assumption.
# The refusals are their own rows, because the scope is the thing that makes the API safe to
# have: a listing without a token, and a listing outside the token's roots, both have to be
# refused before anything is read. Neither is a pass for the listing itself.
case "$FS_NOTOKEN" in
  403) claim "files-scope" "the filesystem API refuses a listing with no token (403)" "-" "proven" ;;
  "")  claim "files-scope" "the filesystem API refuses a listing with no token (not measured: the request did not answer)" "-" "unproven" ;;
  *)   claim "files-scope" "the filesystem API refuses a listing with no token (it answered $FS_NOTOKEN)" "-" "failed" ;;
esac
case "$FS_OUTSIDE" in
  403) claim "files-outside" "the filesystem API refuses a path outside the token's roots (/etc answered 403)" "-" "proven" ;;
  "")  claim "files-outside" "the filesystem API refuses a path outside the token's roots (not measured: the request did not answer)" "-" "unproven" ;;
  *)   claim "files-outside" "the filesystem API refuses a path outside the token's roots (/etc answered $FS_OUTSIDE, so the scope did not hold)" "-" "failed" ;;
esac
# A token that was never minted is not the product refusing a scoped listing - that is what run
# 50625542953 reported, with the host's answer thrown away. Without a token nothing here was
# measured, and the row says so and says what the host said instead.
case "$FS_LIST" in
  *orion-hello.deb*) claim "files-real-tree" "the shell's server lists a real directory of the real filesystem, for a token scoped to it" "install-36-deb-open.png" "proven" ;;
  *) if [ -z "${TOK_MINTED:-}" ]; then
       claim "files-real-tree" "the shell's server lists a real directory of the real filesystem, for a token scoped to it (not measured: no token was minted on the host's socket - the host answered: $(echo "${SESSION_ANSWER:-nothing}" | head -c 200))" "install-36-deb-open.png" "unproven"
     else
       claim "files-real-tree" "the shell's server lists a real directory of the real filesystem, for a token scoped to it (the listing answered: $(echo "$FS_LIST" | head -c 80))" "install-36-deb-open.png" "failed"
     fi ;;
esac
if [ "${DEB_WIN:-0}" -ge 1 ]; then
  claim "files-open-deb" "a .deb opened through the shell's server lands in the graphical installer" "install-36-deb-open.png" "proven"
elif [ -z "${TOK_MINTED:-}" ]; then
  # Files cannot read the document without its token, so this row could not be measured either;
  # the launch's own answer goes in the sentence so the next run does not have to guess.
  claim "files-open-deb" "a .deb opened through the shell's server lands in the graphical installer (not measured: Files had no token, and the launch answered $(echo "${OPEN_DEB:-nothing}" | head -c 140))" "install-36-deb-open.png" "unproven"
else
  claim "files-open-deb" "a .deb opened through the shell's server lands in the graphical installer (the launch answered $(echo "${OPEN_DEB:-nothing}" | head -c 140))${SAME_FRAME}" "install-36-deb-open.png" "failed"
fi
# IS THE SAMPLE INSIDE WHAT FILES MAY REACH? A path outside the server's own roots measures the
# sandbox, not the product, and it must not be able to read as either a pass or a product failure.
exe_sample_state(){ # path -> inside | outside | none
  case "${1:-}" in
    "") printf 'none' ;;
    /usr/share/orion/samples/*) printf 'inside' ;;
    *) printf 'outside' ;;
  esac
}
# THE GUEST'S OWN ANSWER, READ OUT OF THE LOG. EXE is set inside the guest script, so on the host it
# was empty and every branch below judged a path nobody had asked about.
EXE="$(grep -o '^EXE=[^ ]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
[ "${EXE:-none}" = "none" ] && EXE=""
EXE_STATE="$(exe_sample_state "${EXE:-}")"
echo "EXE_STATE=${EXE_STATE} sample=${EXE:-none}"
if [ "${EXE_WIN:-0}" -ge 1 ]; then
  # WHICH OF THE TWO CLAIMS THIS IS. The sample being on the disc proves a file is reachable; only a
  # window proves Wine ran it. This sentence says the second one, and names the file that was opened.
  claim "files-open-exe" "a .exe opened through the shell's server lands in Wine (the sample is ${EXE} inside what Files may reach, and Wine ran it - wine state ${WINE_STATE:-?}${WINE_SRC:+; $WINE_SRC} - the window it opened is in this frame)" "install-37-exe-open.png" "proven"
elif [ "${EXE_STATE}" != "inside" ]; then
  claim "files-open-exe" "a .exe opened through the shell's server lands in Wine (not measured: the sample is ${EXE_STATE} what Files may reach - ${EXE:-no sample at all}; the server's roots are /usr/share/orion/samples, so launching this would test the sandbox and not Files; the launch answered $(echo "${OPEN_EXE:-nothing}" | head -c 140))" "install-37-exe-open.png" "unproven"
elif [ -z "${TOK_MINTED:-}" ]; then
  claim "files-open-exe" "a .exe opened through the shell's server lands in Wine (not measured: Files had no token, and the launch answered $(echo "${OPEN_EXE:-nothing}" | head -c 140))" "install-37-exe-open.png" "unproven"
elif [ "${WINE_STATE:-}" != "yes" ]; then
  # Nothing to open the .exe with. A row that says "failed" here reads as "ORION cannot
  # open a Windows program" when what happened is that the first boot never installed
  # Windows support: it was still installing programs when its stage ended, and dpkg was
  # left interrupted. The claim was never tested, so it is unproven and it says why.
  # AND IT SAYS WHICH CLAIM IT DID MEASURE. The file is on the disc and Files can reach it; nothing
  # on this machine can run it. Those are two different facts and the sentence carries both, so a
  # reader cannot take "reachable" for "ran".
  claim "files-open-exe" "a .exe opened through the shell's server lands in Wine (not measured: the sample ${EXE:-no sample at all} is inside what Files may reach, so the file is reachable - and nothing on this machine can run it, wine state ${WINE_STATE:-unknown}, first boot ${FB_LINE:-no state read}; reachable is not the same claim as run)" "install-37-exe-open.png" "unproven"
else
  claim "files-open-exe" "a .exe opened through the shell's server lands in Wine (wine state: ${WINE_STATE:-?}${WINE_SRC:+; $WINE_SRC})${SAME_FRAME}" "install-37-exe-open.png" "failed"
fi

# WHO SAYS IT OPENS A WINDOWS PROGRAM, AND WHO ACTUALLY DID. The row above asks whether a window
# appeared. A window can appear because Debian's wine package registered its own handler when it was
# installed, and that is a behaviour ORION would inherit and could lose without noticing. So the
# association is ours now (/etc/xdg/mimeapps.list -> orion-wine.desktop -> /usr/local/bin/orion-wine)
# and this row asks the machine three things in order: what it calls this file, which handler it says
# is the default for that type, and whether OUR launcher's own line is in the log. All three, or the
# row does not say it worked - and the case that matters most is the one where the package's handler
# still opens the file after ours is gone: the file opens, and the row must call that the wrong thing
# doing the work rather than a pass.
exe_handler_verdict(){ # filetype default-handler launch-log -> "<state>: <sentence>"
  local ty="${1:-}" h="${2:-}" log="${3:-}"
  case "$ty" in
    application/x-ms-dos-executable|application/vnd.microsoft.portable-executable) ;;
    "") printf 'unproven: the machine was not asked what this file is, so which handler answered cannot be said\n'; return 0 ;;
    *) printf 'failed: the machine calls this file %s, which is not a Windows program type, so nothing here tested the Windows handler\n' "$ty"; return 0 ;;
  esac
  case "$h" in
    orion-wine.desktop)
      case "$log" in
        *ORION_WINE_LAUNCH_NOWINE*) printf 'failed: the handler is ours and our launcher ran, and it found no wine on the machine (log: %s)\n' "$(printf '%s' "$log" | tail -c 200)" ;;
        *ORION_WINE_LAUNCH*) printf 'proven: the machine types the sample as %s, the default handler for it is ours (orion-wine.desktop), and our own launcher wrote its line for this file\n' "$ty" ;;
        *) printf 'failed: the default handler is ours but our launcher never ran for this file, so something else opened it (log: %s)\n' "$(printf '%s' "${log:-empty}" | tail -c 200)" ;;
      esac ;;
    "") printf 'failed: nothing on this machine claims a Windows program, so double-clicking one opens nothing\n' ;;
    *) printf 'failed: the default handler for a Windows program is %s, which is not ours - the association that did the work came with a package and would go with it\n' "$h" ;;
  esac
}
# AND THE SAME THREE FACTS, FROM THE SAME PLACE. xdg-mime is not on the runner either, so asking it
# here was asking the wrong machine twice: the type came back empty and the row said "the machine was
# not asked what this file is" about a machine that had never been asked anything.
EXE_TYPE="$(grep -o '^EXE_TYPE=.*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
EXE_HANDLER="$(grep -o '^EXE_HANDLER=.*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
EXE_WINE_LOG="$(grep -o '^EXE_LAUNCH_LOG=.*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
echo "EXE_TYPE=${EXE_TYPE:-unread} EXE_HANDLER=${EXE_HANDLER:-unread} EXE_LOG=${EXE_WINE_LOG:-empty}"
EXE_HV="$(exe_handler_verdict "$EXE_TYPE" "$EXE_HANDLER" "$EXE_WINE_LOG")"
case "${EXE_HV%%:*}" in
  proven) claim "files-exe-handler" "double-clicking a Windows program opens it through ORION's own association, not through whatever a package registered (${EXE_HV#*: })" "install-37-exe-open.png" "proven" ;;
  failed) claim "files-exe-handler" "double-clicking a Windows program opens it through ORION's own association, not through whatever a package registered (${EXE_HV#*: })" "install-37-exe-open.png" "failed" ;;
  *)      claim "files-exe-handler" "double-clicking a Windows program opens it through ORION's own association, not through whatever a package registered (${EXE_HV#*: })" "install-37-exe-open.png" "unproven" ;;
esac

# THE EVIDENCE CLAUSE, IN ONE PLACE. A row that fails must carry what the machine said, not its own
# conclusion: run 52607354668's four wine rows all read "nothing was started: the launcher does not
# exist ... the log says: WINE_<product>_NOLAUNCHER=1", which is this harness telling the row it set a
# flag. The installer's own state and its own last lines were read into WINST and WINSTLOG two rows
# earlier and never used here, so the record could not say whether Wine refused, the installer crashed,
# asked a question, or installed somewhere the launcher step does not look.
wine_evidence(){ # install-state install-log launcher-log -> "<the evidence, in the machine's words>"
  local inst="${1:-}" instlog="${2:-}" log="${3:-}" out=""
  if [ -n "$inst" ]; then
    out="the install said: ${inst}"
  else
    out="the install said nothing (no state for this program in /var/lib/orion/firstboot.json)"
  fi
  if [ -n "$instlog" ]; then
    out="${out}; the installer's own last lines: ${instlog}"
  else
    out="${out}; the installer left no line in /var/log/orion-firstboot.log for this program"
  fi
  if [ -n "$log" ]; then
    out="${out}; what the launcher wrote, if it ran: ${log}"
  else
    out="${out}; the launcher wrote nothing"
  fi
  printf '%s' "$out"
}

  # ---- a photograph of each Windows program under Wine, not an exit code ----
  note "stage 4h: the Windows programs under Wine, photographed"
  # ---- THE CATALOGUE'S OWN ANSWER ABOUT EACH PROGRAM ----
  # A product the image deliberately does not ship is not a failed Wine install. Run
  # 52645634462 tested whatsapp and teams, got "the install said: None" for both, and wrote
  # two reds - while the catalogue the same disc ships marks both "unavailable" and gives the
  # reason in its own sentence: "WhatsApp ships only through the Microsoft Store now, as an
  # MSIX Wine cannot install. WhatsApp Web is in the menu." A generator that tests every
  # product regardless is the harness asserting a capability the disc never claimed, and it
  # turns the product's own decision into a red. So the catalogue is read first, and for a
  # product it does not ship, its kind and its sentence are the row.
  run_step wine_cat 120 <<'EOS'
python3 - <<'PY'
import json
try:
    d = json.load(open('/usr/share/orion/firstboot/apps.json'))
except Exception as exc:
    print("WINEKIND none|unreadable|catalogue unreadable: %s: %s" % (type(exc).__name__, exc))
    raise SystemExit(0)
for a in (d.get('apps') or []):
    if a.get('kind') in ('wine', 'unavailable'):
        why = (a.get('why') or '').replace('|', '/').replace('\n', ' ')
        print("WINEKIND %s|%s|%s" % (a.get('id'), a.get('kind'), why))
PY
echo ORIONSTEP_wine_cat
EOS
  # The console echoes what it is typed, and the typed python carries the literal %s, so the
  # pattern only takes a real id and a real kind: an echo of the script cannot pass for one.
  WINE_CAT="$(grep -o 'WINEKIND [a-z0-9-]*|[a-z]*|[^|]*' "$CURLOG" 2>/dev/null | sed 's/^WINEKIND //' | sort -u)"
  wine_kind() { printf '%s\n' "$WINE_CAT" | awk -F'|' -v id="$1" '$1 == id { print $2; exit }'; }
  wine_why() { printf '%s\n' "$WINE_CAT" | awk -F'|' -v id="$1" '$1 == id { print $3; exit }'; }
  case "$WINE_CAT" in
    none\|unreadable\|*) CAT_READ=no ;;
    *) CAT_READ=yes ;;
  esac
  echo "catalogue: ${WINE_CAT:-nothing read} (read=${CAT_READ})"
  for wid in whatsapp teams steam winrar; do
    WID_KIND="$(wine_kind "$wid")"
    WID_WHY="$(wine_why "$wid")"
    if [ "$WID_KIND" = "unavailable" ]; then
      echo "$wid: the catalogue does not ship it - ${WID_WHY:-no reason given}"
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (not applicable: the setup's own catalogue does not ship this program - ${WID_WHY:-no reason given})" "-" "na"
      claim "wine-entry-$wid" "an installed Windows program can be found again (not applicable: the setup's own catalogue does not ship $wid, so there is no install to find - ${WID_WHY:-no reason given})" "-" "na"
      continue
    fi
    if [ "$CAT_READ" = "no" ] || [ -z "$WID_KIND" ]; then
      # Not a red: nothing about this program was measured, because the list that says whether
      # it is shipped at all could not be read on this system.
      echo "$wid: the catalogue's answer could not be read"
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (not measured: the setup's own catalogue could not be read on this system, so whether this program is shipped at all is unknown - ${WINE_CAT:-nothing was printed})" "-" "unproven"
      claim "wine-entry-$wid" "an installed Windows program can be found again (not measured: the setup's own catalogue could not be read on this system, so whether $wid is shipped at all is unknown - ${WINE_CAT:-nothing was printed})" "-" "unproven"
      continue
    fi
    # Each of these costs about three minutes of typing into the console. With no
    # Windows support installed they all fail the same way, so the honest answer is
    # one line per program and no typing: the precondition is what is missing.
    if [ "${WINE_STATE:-}" != "yes" ]; then
      # Not applicable, not a failure and not a pass: this image ships no Wine (1.24 GB base,
      # nothing baked in), so "does the Windows build of $wid open a window" has no subject
      # here. Four unproven rows for one absent precondition buried the rows that can fail -
      # a real Wine regression has to be able to show up as a red, and it cannot if its
      # neighbours are red for a reason that is by design.
      echo "$wid under Wine: not attempted, Windows support was ${WINE_STATE:-unknown}"
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (not applicable: this image ships no Wine, Windows support was ${WINE_STATE:-unknown})" "-" "na"
      continue
    fi
    # Every substitution here is escaped. The heredoc is unquoted, so each $(...) in it was
    # expanded by the HOST shell before the line was ever sent - which is why wmctrl "listed no
    # windows at all on a desktop that is on screen": it was asked on the runner, where there is no
    # display, and answered zero. Four rows, three runs, one unescaped dollar.
    run_step "wine_$wid" 420 <<EOS
XA=\$(ls -1 /home/orion/.Xauthority /var/run/lightdm/root/:0 /run/lightdm/root/:0 2>/dev/null | head -1)
# The windows that are already on screen, before anything is launched. On run 51291555658 this row
# counted every window on the desktop - three of them, the shell's own - and called them the
# program's, so four programs that were never started read as proven. Only a NEW window counts now.
su orion -s /bin/sh -c "DISPLAY=:0 XAUTHORITY=\$XA wmctrl -l" 2>/dev/null | sed 's/^[^ ]* *[^ ]* *[^ ]* *//' | sort > /tmp/wine-pre-$wid.txt
echo "WINE_${wid}_PRE=\$(wc -l < /tmp/wine-pre-$wid.txt)"
if [ -x /usr/local/bin/orion-$wid ]; then
  su orion -s /bin/sh -c "DISPLAY=:0 XAUTHORITY=\$XA /usr/local/bin/orion-$wid >/tmp/$wid.log 2>&1 &"
else
  # OUR FLAG IS NOT THE PROGRAM'S OUTPUT. This used to be appended to /tmp/$wid.log, and the row
  # quotes that log as "the log says" - so on run 52607354668 all four rows reported our own sentence
  # back to themselves ("the log says: WINE_steam_NOLAUNCHER=1") while the installer's own words sat
  # unread in the install state and the first boot's log. The flag goes to the serial console with the
  # other WINE_ lines; the program's log stays what the program wrote, which here is nothing.
  echo "WINE_${wid}_NOLAUNCHER=1"
fi
sleep 60
su orion -s /bin/sh -c "DISPLAY=:0 XAUTHORITY=\$XA wmctrl -l" 2>/dev/null | sed 's/^[^ ]* *[^ ]* *[^ ]* *//' | sort > /tmp/wine-post-$wid.txt
echo "WINE_${wid}_NEW=\$(comm -13 /tmp/wine-pre-$wid.txt /tmp/wine-post-$wid.txt | wc -l)"
echo "WINE_${wid}_NEWTITLES=\$(comm -13 /tmp/wine-pre-$wid.txt /tmp/wine-post-$wid.txt | tr '\n' '|' | cut -c1-160)"
echo "WINE_${wid}_XAUTH=\$XA"
echo "WINE_${wid}_WINS=\$(su orion -s /bin/sh -c "DISPLAY=:0 XAUTHORITY=\$XA wmctrl -l" 2>/dev/null | wc -l)"
echo "WINE_${wid}_ALL=\$(su orion -s /bin/sh -c "DISPLAY=:0 XAUTHORITY=\$XA wmctrl -l" 2>/dev/null | sed 's/ .*//' | wc -l)"
# A second instrument for the same question: wmctrl reads the window manager's client list, xdotool
# asks the X server for the visible windows. The row uses whichever saw more and prints both.
echo "WINE_${wid}_XDO=\$(su orion -s /bin/sh -c "DISPLAY=:0 XAUTHORITY=\$XA xdotool search --onlyvisible --name . 2>/dev/null" | wc -l)"
# The entry the person finds the program by, in each place the product puts one, read AFTER
# the install: the launcher menu entry, the shell's own list, and the script its Exec points at.
# "launcher missing" on run 51291555658 was the whole of this row's knowledge, and it could not
# say which of the three was absent or why - an installed program with no entry is a program
# the person has lost, so the row has to name the missing piece and the install's own reason.
echo "WINE_${wid}_LAUNCHER=\$(test -x /usr/local/bin/orion-$wid && echo present || echo missing)"
echo "WINE_${wid}_DESKTOP=\$(test -f /usr/share/applications/orion-$wid.desktop && echo present || echo missing)"
echo "WINE_${wid}_DESKNAME=\$(sed -n 's/^Name=//p' /usr/share/applications/orion-$wid.desktop 2>/dev/null | head -1)"
echo "WINE_${wid}_DESKEXEC=\$(sed -n 's/^Exec=//p' /usr/share/applications/orion-$wid.desktop 2>/dev/null | head -1)"
echo "WINE_${wid}_DESKICON=\$(sed -n 's/^Icon=//p' /usr/share/applications/orion-$wid.desktop 2>/dev/null | head -1)"
echo "WINE_${wid}_SHELLLIST=\$(python3 -c "import json;d=json.load(open('/usr/share/orion/apps.d/$wid.json'));print('%s exec=%s' % (d.get('id'), d.get('exec')))" 2>/dev/null || echo missing)"
echo "WINE_${wid}_INSTLOG=\$(grep -E 'wine download $wid|wine installer $wid|installed $wid|failed $wid' /var/log/orion-firstboot.log 2>/dev/null | tail -3 | tr '\n' ' ' | cut -c1-320)"
echo "WINE_${wid}_INSTALL=\$(python3 -c "import json;d=json.load(open('/var/lib/orion/firstboot.json'));a=(d.get('apps') or {}).get('$wid') or {};print('%s %s' % (a.get('state'), (a.get('why') or '')))" 2>/dev/null | cut -c1-150)"
echo "WINE_${wid}_LOG=\$(tail -3 /tmp/$wid.log 2>/dev/null | tr '\n' ' ' | cut -c1-200)"
echo ORIONSTEP_wine_$wid
EOS
    sleep 6
    shot2 "$SHOTS/38-$wid.ppm"
    WN="$(grep -o "WINE_${wid}_WINS=[0-9]*" "$CURLOG" | tail -1 | cut -d= -f2)"
    XD="$(grep -o "WINE_${wid}_XDO=[0-9]*" "$CURLOG" | tail -1 | cut -d= -f2)"
    WALL="$(grep -o "WINE_${wid}_ALL=[0-9]*" "$CURLOG" | tail -1 | cut -d= -f2)"
    WLN="$(grep -o "WINE_${wid}_LAUNCHER=[a-z]*" "$CURLOG" | tail -1 | cut -d= -f2)"
    WLOG="$(grep -o "WINE_${wid}_LOG=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WDESK="$(grep -o "WINE_${wid}_DESKTOP=[a-z]*" "$CURLOG" | tail -1 | cut -d= -f2)"
    WDESKN="$(grep -o "WINE_${wid}_DESKNAME=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WDESKE="$(grep -o "WINE_${wid}_DESKEXEC=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WDESKI="$(grep -o "WINE_${wid}_DESKICON=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WSLIST="$(grep -o "WINE_${wid}_SHELLLIST=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WINST="$(grep -o "WINE_${wid}_INSTALL=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WINSTLOG="$(grep -o "WINE_${wid}_INSTLOG=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    WNEW="$(grep -o "WINE_${wid}_NEW=[0-9]*" "$CURLOG" | tail -1 | cut -d= -f2)"
    WNEWT="$(grep -o "WINE_${wid}_NEWTITLES=.*" "$CURLOG" | tail -1 | cut -d= -f2-)"
    echo "$wid under Wine: windows on screen ${WN:-?} (wmctrl listed ${WALL:-?} in total), launcher ${WLN:-?}, log: ${WLOG:-empty}"
    # THE INSTRUMENT FIRST. On run 49930912399 all four rows read "it did not: see the photograph",
    # every photograph showed a healthy desktop with no window, the launcher's own log was EMPTY for
    # all four, and wmctrl listed ZERO windows in total - not even the shell's own taskbar, which was
    # on screen in the pictures. A window list that shows nothing on a desktop that is visibly up is
    # a blind instrument, not a finding about the application: the same shape as a 429 read as a
    # dead product. So the count is only believed when wmctrl can see the desktop at all, and the
    # claim carries the launcher's own last words instead of pointing at a picture.
    if [ "${WDESK:-}" = "present" ] && [ "${WSLIST:-}" != "missing" ] && [ "${WLN:-}" = "present" ]; then
      claim "wine-entry-$wid" "an installed Windows program can be found again: $wid has a launcher entry (${WDESKN:-unnamed}, Exec=${WDESKE:-?}, Icon=${WDESKI:-?}), a row in the shell's own list (${WSLIST}), and the script that entry runs (/usr/local/bin/orion-$wid)" "install-38-$wid.png" "proven"
    else
      claim "wine-entry-$wid" "an installed Windows program can be found again (it cannot: menu entry ${WDESK:-unread}${WDESKN:+, name ${WDESKN:-none}, exec ${WDESKE:-none}, icon ${WDESKI:-none}}, shell list ${WSLIST:-unread}, launcher script ${WLN:-unread}; $(wine_evidence "${WINST:-}" "${WINSTLOG:-}" "${WLOG:-}"))" "install-38-$wid.png" "failed"
    fi
    if [ "${WLN:-}" = "missing" ]; then
      # Nothing was started: the launcher script is not on the installed system. The windows on
      # screen belong to the desktop, and a row that counts them as the program's is the false
      # pass run 51291555658 shipped four times.
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (nothing was started: /usr/local/bin/orion-$wid does not exist on the installed system, so the ${WALL:-0} window(s) on screen are the desktop's own; $(wine_evidence "${WINST:-}" "${WINSTLOG:-}" "${WLOG:-}"))" "install-38-$wid.png" "failed"
    elif [ -z "${WN:-}" ] || [ -z "${WALL:-}" ]; then
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (not measured: the window list could not be read)" "install-38-$wid.png" "unproven"
    elif [ "${WALL:-0}" -eq 0 ] && [ "${XD:-0}" -eq 0 ]; then
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (not measured: neither wmctrl nor xdotool listed a single window on a desktop that is on screen, so both instruments were blind - launcher ${WLN:-unknown}, its log: ${WLOG:-empty})" "install-38-$wid.png" "unproven"
    elif [ "${WNEW:-0}" -ge 1 ]; then
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (photographed; a window that was not on screen before: ${WNEWT:-unnamed}, launcher ${WLN:-unknown}, ${WN:-0} window(s) on the desktop in total)" "install-38-$wid.png" "proven"
    else
      claim "wine-$wid" "the Windows build of $wid opens a window under Wine (it did not: no window appeared that was not already on screen, ${WN:-0} window(s) on the desktop in total, launcher ${WLN:-unknown}; $(wine_evidence "${WINST:-}" "${WINSTLOG:-}" "${WLOG:-}"))" "install-38-$wid.png" "failed"
    fi
    run_step "wine_kill_$wid" 120 <<EOS
# The pattern used to be the bare program name, and this script's own command line is
# "sh /tmp/wine_kill_$wid.sh" - so pkill matched the step itself and killed it before it
# could print its marker. Four times a run, 120 seconds each, waiting for a marker that
# was never going to be written. Match the launcher this step started instead.
echo "KILL_${wid}_RUNNING=\$(pgrep -c -f "orion-$wid" 2>/dev/null || true)"
pkill -f "orion-$wid" 2>/dev/null || true
wineserver -k 2>/dev/null || true
echo ORIONSTEP_wine_kill_$wid
EOS
  done

fi

# ---- THE CLAUSE, IN ONE ROW, ABOVE THE PRODUCT ROWS IT JUDGES ----
# THE PER-PRODUCT ROWS CANNOT CARRY THE CLAUSE. Each of them says "not applicable: this image ships no
# Wine", which is honest per row and dangerous as a set: twenty rows of not-applicable on a system with
# no Windows support read, to anyone scanning a green run, as "Windows support checked, nothing to
# report". The clause this lane exists for is that ORBIT runs Windows programs; a system with no Windows
# support does not run them, and no per-row wording can make that visible. So the aggregate is written
# here - after the product rows, because it counts them, and RED when the support is absent whatever
# each row below it says. It names no artifact on purpose: it is a summary of rows, not a picture, and a
# summary that claimed a screenshot it does not own would be downgraded to unproven by claim()'s own
# file rule for the wrong reason.
note "windows support: is it on this system at all"
WIN_ROWS="$(grep -o '^wine-[a-z0-9.-]*|' "$ROWS_TMP" 2>/dev/null | tr -d '|' | grep -vx 'wine-on-desktop' | grep -vx 'wine-choice-on-desktop' | sort -u | tr '\n' ' ')"
WIN_NA_N="$(printf '%s' "$WIN_ROWS" | wc -w | tr -d ' ')"
case "${WINE_STATE:-}" in
  yes)
    if [ -n "${WINE_SRC:-}" ]; then
      # The state, its cause, and the rows it judges, in one sentence. A system that has Wine
      # because this harness switched it on is a system the product rows can be measured on -
      # but it is not a system a person turned support on in, and the row says which one it is.
      claim "windows-support" "this system has Windows support installed - ${WINE_SRC} - so the rows above are about the programs rather than about a missing package (wine state: yes; ${WIN_NA_N} Windows program row(s) above this one)" "-" "proven"
    else
      # Run 52645634462 proved this row on "wine state: yes" with nothing on the machine
      # naming what put Wine there. A state without a source is unproven, not a pass.
      claim "windows-support" "this system has Windows support installed and nothing on it says what put it there, so the state is real and unattributed (wine state: yes, wine_by ${WINE_BY:-unread}; ${WIN_NA_N} Windows program row(s) above this one). A state without a source is unproven, not a pass" "-" "unproven"
    fi ;;
  "")
    claim "windows-support" "this system's Windows support could not be read, so whether ORBIT can run a Windows program here is unknown (not measured: /var/lib/orion/firstboot.json named no wine state; ${WIN_NA_N} Windows program row(s) above this one: ${WIN_ROWS:-none written})" "-" "unproven" ;;
  *)
    claim "windows-support" "THIS SYSTEM CANNOT RUN A WINDOWS PROGRAM: it has no Windows support (wine state: ${WINE_STATE}), and ${WIN_NA_N} Windows program row(s) above this one are therefore not-applicable rather than measured (${WIN_ROWS:-none written}). The clause this lane exists for is unmet on this disc until the support is added, whatever those rows say" "-" "failed" ;;
esac

note "stage 5: a kernel update by hand, and the hold that stops it happening on its own"
if run_step holdblocks 900 <<'EOS'
set -x
echo "KERNEL_BEFORE=$(uname -r)"
grep -q bookworm-backports /etc/apt/sources.list || echo "deb http://deb.debian.org/debian bookworm-backports main" >> /etc/apt/sources.list
apt-get update -qq 2>&1 | tail -3
echo "NEWK_CANDIDATE=$(apt-cache -t bookworm-backports policy linux-image-amd64 2>/dev/null | awk '/Candidate:/{print $2}')"
echo "NEWK_INSTALLED=$(apt-cache -t bookworm-backports policy linux-image-amd64 2>/dev/null | awk '/Installed:/{print $2}')"
apt-get install -y -t bookworm-backports linux-image-amd64 2>&1 | tail -20
echo "KERNEL_AFTER=$(uname -r)"
ls -1 /boot/vmlinuz-* 2>/dev/null
echo ORIONSTEP_holdblocks
EOS
then
  # The claim is that apt REFUSED because of the hold, so the refusal is what is
  # asserted. Until run 48059097654 this only checked that apt ran, so a kernel that
  # installed despite the hold still counted as "the hold blocks it".
  HELD="$(grep -Eio 'held back|kept back|is held|held package|held broken packages' "$CURLOG" 2>/dev/null | tail -1)"
  # The serial console writes \r\n, so every value read back off it carries a \r that
  # no comparison in this file expected. That is why "the default boot runs the newer
  # kernel" could never be true: $NEWK ended in a carriage return and never matched
  # uname -r. Strip it where the value is read, once, rather than at each comparison.
  KERNEL_BEFORE="$(grep -o 'KERNEL_BEFORE=[^ ]*' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | cut -d= -f2)"
  # The kernel family only has a subject if the archive offers a kernel newer than the
  # one on the disc. When the backports candidate is the version already installed there
  # is nothing for the hold to block and nothing new to boot, so these stages report not
  # applicable with both versions as the reason instead of failing a check that had no
  # subject. Both numbers have to be present: an apt that printed neither leaves the
  # question unmeasured, and unmeasured stays a failure.
  KERNEL_CAND="$(grep -o 'NEWK_CANDIDATE=[^ ]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  KERNEL_INST="$(grep -o 'NEWK_INSTALLED=[^ ]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  # An archive that answered with nothing is not "nothing newer exists": it is a
  # measurement that did not happen. Run 48417774327 got neither number and the five
  # kernel rows came out as failures - "the newer kernel did not install" against a
  # disc that carries one kernel and an apt that named no candidate at all. Both cases
  # have no subject, so both report not applicable with the versions named; the step
  # then exits 3, not 0, because an unmeasured family is not a pass.
  if [ -z "$KERNEL_CAND" ] || [ -z "$KERNEL_INST" ]; then
    KERNEL_NA=1
    KERNEL_NA_WHY="the archive named no kernel candidate (candidate='${KERNEL_CAND:-none}' installed='${KERNEL_INST:-none}'), so nothing newer exists to install, hold or boot"
  elif [ "$KERNEL_CAND" = "$KERNEL_INST" ]; then
    KERNEL_NA=1
    KERNEL_NA_WHY="bookworm-backports offers no kernel newer than the installed ${KERNEL_INST}"
  fi
  # An interrupted dpkg is its own fact, not a missing kernel. The .deb and apt work
  # earlier in the boot can leave dpkg mid-transaction (run 48417774327's installed
  # disk arrived that way: its first boot had started the daily upgrade and was powered
  # off), and then apt refuses everything, including this stage. Saying "the newer
  # kernel did not install" here blames the kernel for a broken package database.
  DPKG_BROKE="$(grep -a -o 'dpkg was interrupted[^.]*' "$CURLOG" 2>/dev/null | tail -1)"
  if [ -n "$DPKG_BROKE" ]; then
    KERNEL_NA=1
    KERNEL_NA_WHY="${KERNEL_NA_WHY:+$KERNEL_NA_WHY; }dpkg was already interrupted before this stage (${DPKG_BROKE}), so apt could not answer the kernel question at all"
  fi
  if [ -n "$KERNEL_NA" ]; then
    echo "NOT APPLICABLE: $KERNEL_NA_WHY"
    claim "holdblocks" "apt refuses a kernel upgrade because of the hold (not applicable: $KERNEL_NA_WHY)" "install-logs/serial-boot2.log" "na"
  elif [ -n "$HELD" ]; then
    echo "OK: apt refused the upgrade because of the hold (it said: $HELD)"
    claim "holdblocks" "apt refuses a kernel upgrade because of the hold (apt said: $HELD)" "install-logs/serial-boot2.log" "proven"
  else
    echo "ERROR: apt did not refuse the upgrade, so the hold is not doing its job"
    claim "holdblocks" "apt refuses a kernel upgrade because of the hold (it did not: no held message from apt)" "install-logs/serial-boot2.log" "failed"
  fi
else
  echo "ERROR: the hold-block step did not finish"
  claim "holdblocks" "apt refuses a kernel upgrade because of the hold (the step did not finish)" "install-logs/serial-boot2.log" "failed"
fi

if [ -n "$KERNEL_NA" ]; then
  # Two reboots and a menu pick would prove nothing here, so they are not spent.
  note "stages 6 to 8: not applicable - $KERNEL_NA_WHY"
  claim "newkernel" "the newer kernel installs when the hold is overridden (not applicable: $KERNEL_NA_WHY)" "install-logs/serial-boot2.log" "na"
  claim "whichnew" "the default boot runs the newer kernel (not applicable: $KERNEL_NA_WHY)" "-" "na"
  claim "whichold" "picking the previous entry runs the older kernel (not applicable: $KERNEL_NA_WHY)" "-" "na"
else
note "stage 6: install the newer kernel with the hold overridden on purpose"
# A kernel update on a disk that cannot hold it does not fail cleanly: dpkg unpacks the
# image, update-initramfs runs out of space, and the machine is left with a kernel that
# has no initramfs - which is what run 48227255618 ended with. Ask for the free space
# first and refuse to start, with the number, rather than leave that behind.
DISK_SHORT=""
if run_step disk_free 60 <<'EOS'
echo "DF_AVAIL_MB=$(df --output=avail -m / | tail -1 | tr -d ' ')"
echo ORIONSTEP_disk_free
EOS
then
  DF_AVAIL_MB="$(grep -o 'DF_AVAIL_MB=[0-9]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2)"
  if [ "${DF_AVAIL_MB:-0}" -lt 2500 ]; then
    DISK_SHORT="${DF_AVAIL_MB:-0}"
    echo "ERROR: only ${DISK_SHORT} MB free on the installed disk; a kernel update needs about 2500 MB and this one is not being started"
    claim "newkernel" "the newer kernel installs when the hold is overridden (not attempted: only ${DISK_SHORT} MB free on the installed disk, and the update needs about 2500 MB)" "install-logs/serial-boot2.log" "failed"
  else
    echo "OK: ${DF_AVAIL_MB} MB free on the installed disk before the kernel update"
  fi
fi
if [ -n "$DISK_SHORT" ]; then
  :
elif run_step newkernel 2400 <<'EOS'
set -x
echo "NEWK_AVAIL_BEFORE=$(df --output=avail -m / | tail -1 | tr -d ' ')"
# What dpkg already thought before this stage touches it. A package that is unpacked
# here was left that way by the image or by an earlier boot, and that is a different
# fact from a package this update failed to configure.
echo "--- packages dpkg had already left unconfigured before this stage ---"
dpkg-query -W -f='${Package} ${Status}\n' 'linux-image-*' 2>/dev/null | awk '$4 == "unpacked" || $4 == "half-configured" || $4 == "triggers-pending" || $4 == "half-installed" {print "NEWKBAD_BEFORE " $1}'
apt-get install -y --allow-change-held-packages -t bookworm-backports linux-image-amd64 > /tmp/newkernel.out 2>&1
echo "NEWK_RC=$?"
tail -25 /tmp/newkernel.out
echo "NEWK_AVAIL_AFTER=$(df --output=avail -m / | tail -1 | tr -d ' ')"
echo "--- kernels on disk ---"
ls -1 /boot/vmlinuz-* 2>/dev/null
echo "--- initrds on disk ---"
ls -1 /boot/initrd.img-* 2>/dev/null
# $4 is the state. "config-files" means a package dpkg knows about and this machine
# never had - it is not unconfigured, it is absent - and counting it turned a clean
# update into "dpkg left linux-image-6.1.0-50-amd64 unconfigured".
echo "--- packages dpkg left unconfigured ---"
dpkg-query -W -f='${Package} ${Status}\n' 'linux-image-*' 2>/dev/null | awk '$4 == "unpacked" || $4 == "half-configured" || $4 == "triggers-pending" || $4 == "half-installed" {print "NEWKBAD " $1}'
echo "--- boot menu entries ---"
grep '^menuentry' /boot/grub/grub.cfg | head -12
echo ORIONSTEP_newkernel
EOS
then
  NEWK="$(grep -o 'vmlinuz-[0-9][^ ]*' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | sed 's/vmlinuz-//')"
  # A kernel that unpacked is not a kernel that installed. Run 48227255618 called this
  # proven because /boot/vmlinuz-6.12.95 existed, while dpkg had left the package
  # unconfigured and update-initramfs had failed on a full disk: the next boot would
  # have had an image and no initramfs. Three things have to hold, not one.
  NEWK_RC="$(grep -o 'NEWK_RC=[0-9]*' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | cut -d= -f2)"
  # tr -d '\r' is not cosmetic: the console ends every line with \r\n, so the value
  # carried a carriage return and the reason line printed it as a line break - run
  # 886f7ee's newkernel row reads "dpkg left linux-image-generic" / " unconfigured"
  # across two lines, which looks like a broken table rather than a broken package.
  # Read the guest's own line, not the echo of the command that printed it. The marker
  # used to be "NEWK_BAD=" and the command text carries that string too, so this grep
  # matched the echo - the value came back as a single quote character and the row read
  # "the installed disk arrived with " already unpacked", with the package name missing.
  # The marker is a word at the start of a line now, which the echo cannot produce.
  NEWK_BAD="$(grep -a '^NEWKBAD ' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | sed 's/^NEWKBAD //')"
  NEWK_BAD_BEFORE="$(grep -a '^NEWKBAD_BEFORE ' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | sed 's/^NEWKBAD_BEFORE //')"
  NEWK_AVAIL="$(grep -o 'NEWK_AVAIL_AFTER=[0-9]*' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | cut -d= -f2)"
  NEWK_INITRD=""
  [ -n "$NEWK" ] && NEWK_INITRD="$(grep -o "initrd.img-${NEWK}" "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1)"
  NEWK_WHY=""
  [ "${NEWK_RC:-1}" = 0 ] || NEWK_WHY="the package install exited ${NEWK_RC:-nonzero}"
  if [ -n "$NEWK_BAD" ]; then
    if [ -n "$NEWK_BAD_BEFORE" ] && [ "$NEWK_BAD" = "$NEWK_BAD_BEFORE" ]; then
      # The disk arrived that way. "The update left it unconfigured" would blame the
      # kernel update for a state it inherited, and the row would point at the wrong
      # stage for as long as it stays red.
      NEWK_WHY="${NEWK_WHY:+$NEWK_WHY; }the installed disk arrived with $NEWK_BAD already unpacked, before this stage ran (it is still unpacked)"
    else
      NEWK_WHY="${NEWK_WHY:+$NEWK_WHY; }dpkg left $NEWK_BAD unconfigured"
    fi
  fi
  [ -n "$NEWK_INITRD" ] || NEWK_WHY="${NEWK_WHY:+$NEWK_WHY; }no initramfs was written for it"
  [ -n "${NEWK_AVAIL:-}" ] && [ "$NEWK_AVAIL" -lt 250 ] 2>/dev/null && NEWK_WHY="${NEWK_WHY:+$NEWK_WHY; }${NEWK_AVAIL} MB left on the disk"
  if [ -n "$NEWK" ] && [ -n "${KERNEL_BEFORE:-}" ] && [ "$NEWK" != "$KERNEL_BEFORE" ] && [ -z "$NEWK_WHY" ]; then
    echo "OK: installed the newer kernel ($NEWK, was $KERNEL_BEFORE, ${NEWK_AVAIL:-?} MB free)"
    claim "newkernel" "the newer kernel installs when the hold is overridden ($NEWK, was $KERNEL_BEFORE)" "install-logs/serial-boot2.log" "proven"
  elif [ -n "$NEWK" ] && [ -n "${KERNEL_BEFORE:-}" ] && [ "$NEWK" != "$KERNEL_BEFORE" ] && [ -n "$NEWK_WHY" ]; then
    echo "ERROR: $NEWK is on disk but not installed: $NEWK_WHY"
    claim "newkernel" "the newer kernel installs when the hold is overridden (it did not: $NEWK_WHY)" "install-logs/serial-boot2.log" "failed"
  elif [ -n "$NEWK" ]; then
    echo "ERROR: the only kernel on disk is still $NEWK; nothing new was installed"
    claim "newkernel" "the newer kernel installs when the hold is overridden (only $NEWK on disk, nothing new)" "install-logs/serial-boot2.log" "failed"
  else
    echo "ERROR: no kernel on disk after the step"
    claim "newkernel" "the newer kernel installs when the hold is overridden (no kernel on disk)" "install-logs/serial-boot2.log" "failed"
  fi
else
  echo "ERROR: could not install the newer kernel"
  claim "newkernel" "the newer kernel installs when the hold is overridden (the step did not finish)" "install-logs/serial-boot2.log" "failed"
fi
echo "kernel on disk after the update: ${NEWK:-unknown}"

note "stage 7: reboot into the newer kernel (default entry), with the boot menu captured"
ser --send "echo orion | sudo -S systemctl reboot" --timeout 20 || true
w=0
while [ "$w" -lt 180 ] && kill -0 "$Q" 2>/dev/null; do sleep 5; w=$((w + 5)); done
stopq
sleep 2
CURLOG=$WORK/serial-boot3.log; : > "$CURLOG"
start_installed_vm
for i in $(seq 1 24); do shot2 "$SHOTS/40-grub-$i.ppm"; sleep 0.5; done

sleep 6
shot2 "$SHOTS/41-newkernel-desktop.ppm"
wait_shell || true
if run_step whichnew "$STEP_TIMEOUT" <<'EOS'
echo "KERNEL=$(uname -r) ORIONSTEP_whichnew"
echo ORIONSTEP_whichnew
EOS
then
  RUN_NEW="$(grep -o 'KERNEL=[^ ]*' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | cut -d= -f2)"
  # Running is not the claim. The claim is that it ran the NEWER kernel, so the
  # version read back has to be the one the update put on disk. Until run 48059097654
  # this passed by reading any version at all, and it went green twice on 6.1.0-50.
  if [ -n "${RUN_NEW:-}" ] && [ -n "${NEWK:-}" ] && [ "$RUN_NEW" = "$NEWK" ]; then
    echo "OK: the default boot runs the newer kernel ($RUN_NEW)"
    claim "whichnew" "the default boot runs the newer kernel ($RUN_NEW)" "install-41-newkernel-desktop.png" "proven"
  elif [ -n "${RUN_NEW:-}" ]; then
    echo "ERROR: the default boot ran $RUN_NEW, and the newer kernel on disk is ${NEWK:-unknown}"
    claim "whichnew" "the default boot runs the newer kernel (it ran $RUN_NEW, newer on disk is ${NEWK:-unknown})" "install-41-newkernel-desktop.png" "failed"
  else
    echo "ERROR: could not read the running kernel after the default boot"
    claim "whichnew" "the default boot runs the newer kernel (the version could not be read, so nothing is known about it)" "install-41-newkernel-desktop.png" "unproven"
  fi
else
  echo "ERROR: could not read the running kernel after the default boot"
  claim "whichnew" "the default boot runs the newer kernel (the step did not finish, so nothing is known about it)" "install-41-newkernel-desktop.png" "unproven"
fi
echo "running kernel after default boot: ${RUN_NEW:-unknown}"

note "stage 8: reboot and pick the previous kernel from the menu"
ser --send "echo orion | sudo -S systemctl reboot" --timeout 20 || true
w=0
while [ "$w" -lt 180 ] && kill -0 "$Q" 2>/dev/null; do sleep 5; w=$((w + 5)); done
stopq
sleep 2
CURLOG=$WORK/serial-boot4.log; : > "$CURLOG"
start_installed_vm
for i in $(seq 1 24); do shot2 "$SHOTS/50-grub-$i.ppm"; sleep 0.5; done
python3 "$HERE/qmon-sendkey.py" "$WORK/qmon2" down 2 >/dev/null 2>&1
sleep 1
shot2 "$SHOTS/51-oldkernel-selected.ppm"
python3 "$HERE/qmon-sendkey.py" "$WORK/qmon2" ret 1 >/dev/null 2>&1

sleep 6
shot2 "$SHOTS/52-oldkernel-desktop.ppm"
wait_shell || true
if run_step whichold "$STEP_TIMEOUT" <<'EOS'
echo "KERNEL=$(uname -r) ORIONSTEP_whichold"
echo ORIONSTEP_whichold
EOS
then
  RUN_OLD="$(grep -o 'KERNEL=[^ ]*' "$CURLOG" 2>/dev/null | tr -d '\r' | tail -1 | cut -d= -f2)"
  # The previous entry has to run a DIFFERENT kernel from the one the default entry
  # ran, and it has to be the older one that was on the disk before the update.
  if [ -n "${RUN_OLD:-}" ] && [ -n "${RUN_NEW:-}" ] && [ "$RUN_OLD" != "$RUN_NEW" ] && { [ -z "${KERNEL_BEFORE:-}" ] || [ "$RUN_OLD" = "$KERNEL_BEFORE" ]; }; then
    echo "OK: picking the previous entry runs the older kernel ($RUN_OLD, after $RUN_NEW)"
    claim "whichold" "picking the previous entry runs the older kernel ($RUN_OLD, after $RUN_NEW)" "install-52-oldkernel-desktop.png" "proven"
  elif [ -z "${RUN_NEW:-}" ]; then
    # whichold compares two boots. When the first one was never read there is nothing
    # to compare against, and "the version could not be read" would blame this stage for
    # a value it did read (6.1.0-50-amd64 was printed one line later).
    echo "ERROR: nothing to compare against: the default boot's kernel was never read"
    claim "whichold" "picking the previous entry runs the older kernel (nothing to compare against: the default boot's kernel was never read, so this boot proves only that it ran ${RUN_OLD})" "install-52-oldkernel-desktop.png" "unproven"
  elif [ -n "${RUN_OLD:-}" ] && [ "$RUN_OLD" = "${RUN_NEW:-}" ]; then
    echo "ERROR: both boots ran the same kernel ($RUN_OLD), so the previous entry proved nothing"
    claim "whichold" "picking the previous entry runs the older kernel (both boots ran $RUN_OLD)" "install-52-oldkernel-desktop.png" "failed"
  else
    echo "ERROR: could not read the running kernel after picking the previous entry"
    claim "whichold" "picking the previous entry runs the older kernel (the version could not be read, so nothing is known about it)" "install-52-oldkernel-desktop.png" "unproven"
  fi
else
  echo "ERROR: could not read the running kernel after picking the previous entry"
  claim "whichold" "picking the previous entry runs the older kernel (the step did not finish, so nothing is known about it)" "install-52-oldkernel-desktop.png" "unproven"
fi
echo "running kernel after picking the previous entry: ${RUN_OLD:-unknown}"

stopq
fi  # end of the kernel-update branch

fi  # end of the guard around stages 3 to 8

# ------------------------------------------------------------- screenshots ---
convert_shots

if [ -n "$KERNEL_NA" ]; then
  echo "NOT APPLICABLE: $KERNEL_NA_WHY, so there is no second entry to fall back to"
  claim "previous-kernel" "the previous kernel stays in the menu and still boots (not applicable: $KERNEL_NA_WHY)" "-" "na"
elif [ -n "${RUN_OLD:-}" ] && [ -n "${RUN_NEW:-}" ] && [ "$RUN_OLD" != "$RUN_NEW" ]; then
  echo "OK: the previous kernel is still in the menu and still boots ($RUN_NEW, then $RUN_OLD)"
  claim "previous-kernel" "the previous kernel stays in the menu and still boots" "install-51-oldkernel-selected.png" "proven"
elif [ -z "${RUN_NEW:-}" ] || [ -z "${RUN_OLD:-}" ]; then
  echo "ERROR: nothing to compare: the two boots read ${RUN_NEW:-unread} and ${RUN_OLD:-unread}" >&2
  claim "previous-kernel" "the previous kernel stays in the menu and still boots (nothing to compare: the two boots read ${RUN_NEW:-unread} and ${RUN_OLD:-unread}, so nothing is known about it)" "" "unproven"
else
  echo "ERROR: could not show that the previous kernel still boots from the menu" >&2
  claim "previous-kernel" "the previous kernel stays in the menu and still boots" "" "failed"
fi

echo
SUMMARY_WHY="ran to the end"
print_summary
if [ "${#FAILED[@]}" -gt 0 ] || [ "${#UNPROVEN[@]}" -gt 0 ]; then
  exit 1
fi
# Exit 3 is "could not measure", and it is not a pass: the kernel family has no subject
# on a disc that carries one kernel, and a green tick over that would say the holds and
# the menu were proved when nobody looked.
if [ "${#NAPPL[@]}" -gt 0 ]; then
  # EACH NOT-APPLICABLE ROW CARRIES ITS OWN REASON INTO THE EXIT, because they are not all the same
  # reason. This printed KERNEL_NA_WHY for every one of them, so a run whose wine rows went
  # not-applicable because the package never installed said "the stage had no subject on this image" -
  # the kernel family's sentence about the Windows family. A count with the wrong reason under it is a
  # row that cannot be acted on, which is the defect this whole file is about.
  NA_WHY="$(na_reasons)"
  echo "COULD NOT MEASURE: ${NAPPL[*]} - ${NA_WHY:-no reason recorded on the rows}; not a pass" >&2
  exit 3
fi
# Blocked rows are named in the summary every run and do not change this exit code. The gate is
# about what this image does; a row whose feature does not exist yet would otherwise keep it red
# for a reason no change to this image could fix, and a red everyone learns to ignore costs more
# than the row. Each blocked row says, in its own sentence, what it is waiting for.
if [ "${#BLOCKED[@]}" -gt 0 ]; then
  echo "BLOCKED on unbuilt work: ${BLOCKED[*]} - named in the summary, not counted as a pass" >&2
fi
exit 0
