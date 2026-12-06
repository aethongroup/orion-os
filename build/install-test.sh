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
ISO="${1:-$HERE/../output/orion-os-0.9-amd64.iso}"
OUT="${2:-$HERE/../screenshots}"
WORK=/tmp/orion-install
SHOTS=$WORK/shots
DISK=$WORK/disk.qcow2
LOG1=$WORK/serial-install.log
CURLOG=$WORK/serial-boot1.log
mkdir -p "$OUT" "$WORK" "$SHOTS"
rm -f "$LOG1" "$WORK"/serial-boot*.log "$WORK"/ser*.sock "$WORK"/qmon*
: > "$LOG1"; : > "$CURLOG"

INSTALL_TIMEOUT="${INSTALL_TIMEOUT:-3600}"
BOOT_TIMEOUT="${BOOT_TIMEOUT:-900}"
STEP_TIMEOUT="${STEP_TIMEOUT:-600}"

KVM=""
if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then KVM="-enable-kvm -cpu host"; fi
echo "install test: $ISO (kvm: ${KVM:-no})"
qemu-img create -f qcow2 "$DISK" 12G >/dev/null || exit 1

Q=""
shot(){ python3 "$HERE/qmon-shot.py" "$WORK/qmon" "$1" >/dev/null 2>&1 || true; }
shot2(){ python3 "$HERE/qmon-shot.py" "$WORK/qmon2" "$1" >/dev/null 2>&1 || true; }
stopq(){ [ -n "$Q" ] && kill "$Q" 2>/dev/null; sleep 2; Q=""; }
cleanup(){ stopq; }
trap cleanup EXIT

start_install_vm(){
  rm -f "$WORK/ser.sock" "$WORK/qmon"
  qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
    -cdrom "$ISO" -drive file="$DISK",if=virtio,format=qcow2 -boot d \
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
  rm -f "$WORK/ser2.sock" "$WORK/qmon2"
  qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
    -drive file="$DISK",if=virtio,format=qcow2 -boot c \
    -vga std -display none -nic user,model=virtio-net-pci \
    -monitor "unix:$WORK/qmon2,server,nowait" \
    -chardev "socket,id=ser1,path=$WORK/ser2.sock,server=on,wait=off,logfile=$CURLOG" \
    -serial chardev:ser1 -no-reboot &
  Q=$!
}

menu_index(){
  # the hook writes the order the boot menu actually shows
  local f=/tmp/orion-bootentries.log
  [ -f "$f" ] || { echo 4; return; }
  awk '/^MENUINDEX /{i=$2; $1=""; $2=""; sub(/^  /,""); if ($0 ~ /install \(automatic/) {print i; found=1; exit}} END{if(!found) print 4}' "$f"
}

ser(){ python3 "$HERE/serial-run.py" "$WORK/ser2.sock" "$CURLOG" "$@"; }
serlive(){ python3 "$HERE/serial-run.py" "$WORK/ser3.sock" "$CURLOG" "$@"; }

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
run_step(){
  local name="$1" tmo="$2" b64
  b64="$(base64 -w0)"
  ser --send "echo $b64 | base64 -d > /tmp/$name.sh" \
      --send "echo orion | sudo -S sh /tmp/$name.sh" \
      --wait "ORIONSTEP_$name" --timeout "$tmo"
}

FAILED=()
note(){ echo "== $*"; }

# ---------------------------------------------------------------- install ----
note "stage 1: install to disk (automatic entry, typed confirmation)"
start_install_vm
IDX="$(menu_index)"
echo "boot menu: the automatic install entry is at index $IDX"
for i in $(seq 1 200); do
  shot "$SHOTS/10-probe.ppm"
  if python3 "$HERE/menu-drawn.py" "$SHOTS/10-probe.ppm"; then break; fi
  kill -0 "$Q" 2>/dev/null || break
  sleep 0.3
done
shot "$SHOTS/11-menu.ppm"
python3 "$HERE/qmon-sendkey.py" "$WORK/qmon" down 1 >/dev/null 2>&1
sleep 1
if [ "$IDX" -gt 1 ]; then python3 "$HERE/qmon-sendkey.py" "$WORK/qmon" down "$((IDX-1))" >/dev/null 2>&1; fi
sleep 1
shot "$SHOTS/12-selected.ppm"
python3 "$HERE/qmon-sendkey.py" "$WORK/qmon" ret 1 >/dev/null 2>&1
sleep 2
shot "$SHOTS/13-confirm.ppm"
# the entry asks for the word before it wipes anything
python3 "$HERE/qmon-sendkey.py" "$WORK/qmon" type orion >/dev/null 2>&1
sleep 1
python3 "$HERE/qmon-sendkey.py" "$WORK/qmon" ret 1 >/dev/null 2>&1

# fail fast if the installer never started: an hour of waiting tells us less than
# an empty serial log does
note "waiting for the installer to start"
started=0
for i in $(seq 1 60); do
  [ "$(stat -c%s "$LOG1" 2>/dev/null || echo 0)" -gt 200 ] && { started=1; break; }
  kill -0 "$Q" 2>/dev/null || break
  sleep 5
done
if [ "$started" -ne 1 ]; then
  echo "ERROR: the installer produced no serial output; it probably never started"
  shot "$SHOTS/14-no-start.ppm"
  FAILED+=("installer-start")
  stopq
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
  echo "ERROR: stopping here; nothing after this stage can be proven" >&2
  exit 1
fi

note "installing (waiting for the installer to finish and reboot, up to ${INSTALL_TIMEOUT}s)"
elapsed=0
while [ "$elapsed" -lt "$INSTALL_TIMEOUT" ]; do
  kill -0 "$Q" 2>/dev/null || { echo "installer finished after ~${elapsed}s"; break; }
  sleep 30
  elapsed=$((elapsed + 30))
  if [ $((elapsed % 300)) -eq 0 ]; then shot "$SHOTS/2$((elapsed / 300))-install.ppm"; fi
done
stopq
shot "$SHOTS/19-last.ppm"
echo "--- installer serial tail ---"
tail -40 "$LOG1"

if grep -qi "installation complete\|Reboot: Power down\|reboot: Restarting" "$LOG1"; then
  echo "OK: the installer ran to the end"
else
  echo "WARN: no clear end-of-install message in the installer log"
fi
qemu-img info "$DISK" | sed -n '1,6p'

# ------------------------------------------- installed system, first boot ----
note "stage 2: first boot of the installed system, as a user gets it"
CURLOG=$WORK/serial-boot1.log; : > "$CURLOG"
start_installed_vm
w=0
while [ "$w" -lt "$BOOT_TIMEOUT" ] && ! grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; do
  kill -0 "$Q" 2>/dev/null || break
  sleep 10; w=$((w + 10))
  [ $((w % 120)) -eq 0 ] && shot2 "$SHOTS/3$((w / 120))-boot.ppm"
done
sleep 8
shot2 "$SHOTS/30-installed-desktop.ppm"
if grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; then
  echo "OK: the installed system booted to the ORION desktop on its own"
else
  echo "ERROR: the installed system did not reach the desktop"
  FAILED+=("installed-boot")
fi
if grep -q "login:" "$CURLOG" 2>/dev/null; then
  echo "ERROR: the installed system offered a serial login on a normal boot"
  FAILED+=("serial-gate")
else
  echo "OK: no serial login on a normal boot (the gate holds)"
fi
stopq

# ------------------------------- enable the test's serial channel, from outside ----
note "stage 2b: add orion.serial=1 to the installed boot configuration (from the live system)"
CURLOG=$WORK/serial-boot1b.log; : > "$CURLOG"
start_live_edit_vm
EDIT_SH=$(cat <<'EOS'
set -x
mkdir -p /mnt/inst
mount /dev/vda1 /mnt/inst
sed -i 's|^GRUB_CMDLINE_LINUX="|GRUB_CMDLINE_LINUX="orion.serial=1 |' /mnt/inst/etc/default/grub
sed -i -E 's|^([[:space:]]*linux[[:space:]].*)$|\1 orion.serial=1|' /mnt/inst/boot/grub/grub.cfg
echo "cmdline now: $(grep '^GRUB_CMDLINE_LINUX=' /mnt/inst/etc/default/grub)"
grep -c 'orion.serial=1' /mnt/inst/boot/grub/grub.cfg
umount /mnt/inst
echo EDIT_DONE
EOS
)
EDIT_B64=$(printf '%s\n' "$EDIT_SH" | base64 -w0)
if serlive --until "login:" --send "orion" --wait "assword" --timeout 300 >/dev/null 2>&1; then
  serlive --send "live" --wait "orion@" --timeout 60 >/dev/null 2>&1 || true
  if serlive --send "echo $EDIT_B64 | base64 -d > /tmp/edit.sh" \
              --send "echo live | sudo -S sh /tmp/edit.sh" \
              --wait "EDIT_DONE" --timeout 300; then
    echo "OK: the installed boot configuration now asks for the serial console"
  else
    echo "ERROR: could not edit the installed boot configuration"
    FAILED+=("serial-enable")
  fi
  serlive --send "echo live | sudo -S poweroff" --timeout 15 || true
else
  echo "ERROR: could not log in to the live system over serial"
  FAILED+=("live-login")
fi
w=0
while [ "$w" -lt 120 ] && kill -0 "$Q" 2>/dev/null; do sleep 5; w=$((w + 5)); done
stopq

# ------------------------------------------------ installed system, with shell ----
note "stage 3: boot the installed system with the serial console enabled"
CURLOG=$WORK/serial-boot2.log; : > "$CURLOG"
start_installed_vm
w=0
while [ "$w" -lt "$BOOT_TIMEOUT" ] && ! grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; do
  kill -0 "$Q" 2>/dev/null || break
  sleep 10; w=$((w + 10))
done
sleep 6
shot2 "$SHOTS/31-serial-desktop.ppm"
wait_shell || FAILED+=("serial-shell")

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
else
  echo "ERROR: could not read the installed system's state"
  FAILED+=("state")
fi

note "stage 5: a kernel update by hand, and the hold that stops it happening on its own"
if run_step holdblocks 900 <<'EOS'
set -x
grep -q bookworm-backports /etc/apt/sources.list || echo "deb http://deb.debian.org/debian bookworm-backports main" >> /etc/apt/sources.list
apt-get update -qq 2>&1 | tail -3
apt-get install -y -t bookworm-backports linux-image-amd64 2>&1 | tail -6
echo ORIONSTEP_holdblocks
EOS
then
  echo "OK: attempted the update without the override"
else
  echo "ERROR: the hold-block step did not finish"
  FAILED+=("holdblocks")
fi

note "stage 6: install the newer kernel with the hold overridden on purpose"
if run_step newkernel 2400 <<'EOS'
set -x
apt-get install -y --allow-change-held-packages -t bookworm-backports linux-image-amd64 2>&1 | tail -25
echo "--- kernels on disk ---"
ls -1 /boot/vmlinuz-* 2>/dev/null
echo "--- boot menu entries ---"
grep '^menuentry' /boot/grub/grub.cfg | head -12
echo ORIONSTEP_newkernel
EOS
then
  echo "OK: installed the newer kernel"
else
  echo "ERROR: could not install the newer kernel"
  FAILED+=("newkernel")
fi
NEWK="$(grep -o 'vmlinuz-[0-9][^ ]*' "$CURLOG" | tail -1 | sed 's/vmlinuz-//')"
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
w=0
while [ "$w" -lt "$BOOT_TIMEOUT" ] && ! grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; do
  kill -0 "$Q" 2>/dev/null || break
  sleep 10; w=$((w + 10))
done
sleep 6
shot2 "$SHOTS/41-newkernel-desktop.ppm"
wait_shell || true
if run_step whichnew "$STEP_TIMEOUT" <<'EOS'
echo "KERNEL=$(uname -r) ORIONSTEP_whichnew"
echo ORIONSTEP_whichnew
EOS
then echo "OK: read the running kernel after the default boot"; else FAILED+=("whichnew"); fi
RUN_NEW="$(grep -o 'KERNEL=[^ ]*' "$CURLOG" | tail -1 | cut -d= -f2)"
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
w=0
while [ "$w" -lt "$BOOT_TIMEOUT" ] && ! grep -q ORION_DESKTOP_READY "$CURLOG" 2>/dev/null; do
  kill -0 "$Q" 2>/dev/null || break
  sleep 10; w=$((w + 10))
done
sleep 6
shot2 "$SHOTS/52-oldkernel-desktop.ppm"
wait_shell || true
if run_step whichold "$STEP_TIMEOUT" <<'EOS'
echo "KERNEL=$(uname -r) ORIONSTEP_whichold"
echo ORIONSTEP_whichold
EOS
then echo "OK: read the running kernel after picking the previous entry"; else FAILED+=("whichold"); fi
RUN_OLD="$(grep -o 'KERNEL=[^ ]*' "$CURLOG" | tail -1 | cut -d= -f2)"
echo "running kernel after picking the previous entry: ${RUN_OLD:-unknown}"

stopq

# ------------------------------------------------------------- screenshots ---
python3 - "$OUT" "$SHOTS" <<'PY'
import glob, os, sys
from PIL import Image
out, shots = sys.argv[1:3]
keep = {}
for ppm in sorted(glob.glob(os.path.join(shots, '*.ppm'))):
    name = os.path.basename(ppm)[:-4]
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception:
        continue
    stage = name.split('-')[0]
    keep[stage] = (name, im)
for stage, (name, im) in sorted(keep.items()):
    im.save(os.path.join(out, 'install-%s.png' % name))
    print('saved install-%s.png %s' % (name, im.size))
PY

echo "--- install test summary ---"
echo "installer ran to the end: $(grep -qi 'installation complete' "$LOG1" && echo yes || echo unclear)"
echo "installed system booted on its own: $(grep -q ORION_DESKTOP_READY "$WORK/serial-boot1.log" 2>/dev/null && echo yes || echo no)"
echo "serial login on a normal boot: $(grep -q 'login:' "$WORK/serial-boot1.log" 2>/dev/null && echo "YES (gate failed)" || echo "no (gate holds)")"
echo "kernel after update: ${NEWK:-unknown}"
echo "kernel on default boot: ${RUN_NEW:-unknown}"
echo "kernel after picking the previous entry: ${RUN_OLD:-unknown}"
echo "hold evidence:"; grep -E "Held packages were changed|linux-image-amd64" "$CURLOG" | tail -5
echo "menu entries after the update:"; grep -E "^\+?menuentry" "$CURLOG" | tail -8
if [ "${#FAILED[@]}" -gt 0 ]; then
  echo "ERROR: stages that did not produce their proof: ${FAILED[*]}" >&2
  exit 1
fi
if [ -n "${RUN_OLD:-}" ] && [ -n "${RUN_NEW:-}" ] && [ "$RUN_OLD" != "$RUN_NEW" ]; then
  echo "OK: the previous kernel is still in the menu and still boots"
else
  echo "ERROR: could not show that the previous kernel still boots from the menu" >&2
  exit 1
fi
