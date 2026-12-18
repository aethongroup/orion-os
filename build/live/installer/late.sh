#!/bin/sh
# Runs inside the freshly installed ORION system, from the installer's late stage.
# Everything here has to survive being the first boot of a real machine.
set -e

# a marker the install test (and a curious user) can look for
echo "ORBIT Preview, installed $(date -u '+%Y-%m-%d %H:%M UTC')" > /etc/orion-installed

# The password the preseed declares, said again here inside the target. This
# system is a copy of the live filesystem, and that copy carries the live
# session's own password (orion:live, set in the live build's chroot hook), so
# the installed machine was left with the live password instead of the one the
# installer promises. Run 47868052634 showed it: sudo on the installed system
# rejected "orion". Set it where it cannot be skipped.
echo 'orion:orion' | chpasswd

# The boot loader. d-i's own GRUB step is skipped by the preseed because it fails in
# this environment; this is the install path doing it instead, every time, unattended,
# with the target's /proc, /sys and /dev in place - which is exactly what the hand run
# that returned 0 had and what the failing step evidently did not.
BOOTDEV="${1:-/dev/vda}"
for d in proc sys dev; do
  mountpoint -q "/$d" 2>/dev/null || mount --bind "/$d" "/$d" 2>/dev/null || true
done
{
  echo "boot device: $BOOTDEV"
  echo "grub-install:"
} > /root/orion-bootloader.log 2>&1
GRUB_RC=0
grub-install --recheck "$BOOTDEV" >> /root/orion-bootloader.log 2>&1 || GRUB_RC=$?
echo "grub-install exit: $GRUB_RC" >> /root/orion-bootloader.log
if [ "$GRUB_RC" = 0 ] && grep -q "No error reported" /root/orion-bootloader.log; then
  echo "ORION: boot loader installed on $BOOTDEV"
else
  echo "ORION: BOOT LOADER FAILED on $BOOTDEV, see /root/orion-bootloader.log"
fi

# Serial console: off on a normal boot. A getty that answers on a serial line as
# a passwordless user is remote access we would have put there ourselves, so the
# unit only starts when the kernel command line asks for it by name
# (orion.serial=1). The install test adds that argument to a disk it owns; a
# machine in someone's hands does not have it.
mkdir -p /etc/systemd/system/serial-getty@ttyS0.service.d
cat > /etc/systemd/system/serial-getty@ttyS0.service.d/orion-gated.conf <<'EOA'
[Unit]
ConditionKernelCommandLine=orion.serial=1
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin orion --noclear %I $TERM
Type=simple
EOA
systemctl enable serial-getty@ttyS0.service >/dev/null 2>&1 || true

# the boot menu has to stay on screen long enough to pick the previous kernel,
# which is the whole point of keeping it there
sed -i 's/^GRUB_TIMEOUT=.*/GRUB_TIMEOUT=30/' /etc/default/grub 2>/dev/null || true
sed -i 's/^GRUB_TIMEOUT_STYLE=.*/GRUB_TIMEOUT_STYLE=menu/' /etc/default/grub 2>/dev/null || true
grep -q '^GRUB_TIMEOUT=' /etc/default/grub || echo 'GRUB_TIMEOUT=30' >> /etc/default/grub
# one list, not a submenu: the previous kernel is visible without digging for it
sed -i 's/^#*GRUB_DISABLE_SUBMENU=.*/GRUB_DISABLE_SUBMENU=y/' /etc/default/grub 2>/dev/null || true
grep -q '^GRUB_DISABLE_SUBMENU=' /etc/default/grub || echo 'GRUB_DISABLE_SUBMENU=y' >> /etc/default/grub
grep -q '^GRUB_TIMEOUT_STYLE=' /etc/default/grub || echo 'GRUB_TIMEOUT_STYLE=menu' >> /etc/default/grub
grep -q 'console=ttyS0' /etc/default/grub || \
  sed -i 's|^GRUB_CMDLINE_LINUX="\(.*\)"|GRUB_CMDLINE_LINUX="\1 console=ttyS0,115200"|' /etc/default/grub
# The Android runtime's two kernel parameters, on the installed system as well as on the disc:
# binder wants pressure-stall information (psi=1) and oopses with Indirect Branch Tracking on
# kernels 5.18 and newer (ibt=off). The live entries get them from 0420; an installed machine
# writes its own grub.cfg, so it has to be told here too.
for p in psi=1 ibt=off; do
  grep -q "$p" /etc/default/grub || \
    sed -i "s|^GRUB_CMDLINE_LINUX=\"\(.*\)\"|GRUB_CMDLINE_LINUX=\"\1 $p\"|" /etc/default/grub
done
update-grub

# say it once, on the installed system, so nobody wonders where the login screen went
cat > /etc/motd <<'EOM'

  ORBIT Preview  -  by DATUM

  This system boots without a login screen, as the live system does.
  Kernel and driver packages are held: they are never updated by themselves.
  A newer kernel, once installed by hand, leaves the previous one in the boot menu.

EOM

# ---------- the split: part one is the base, part two is the changes ----------
# The installer made a second partition for the changes; this puts the five paths on it
# and writes the bind mounts. A failure here is said out loud and leaves a machine that
# boots on one partition, which is worse than a split and better than a half-applied
# partition change. The base is recorded afterwards, from the machine's own files, on the
# data partition - so the record of the previous base survives the write that replaces it.
{
  echo "--- orion-split ---"
  /usr/local/bin/orion-split || echo "ORION: orion-split exit $? - see above"
  echo "--- orion-base-version ---"
  /usr/local/bin/orion-base-version || echo "ORION: the base version could not be recorded"
} >> /root/orion-install.log 2>&1
if grep -q 'ORION split: done' /root/orion-install.log 2>/dev/null; then
  echo "ORION: the changes are on their own partition"
else
  echo "ORION: this machine is on one partition; see /root/orion-install.log"
fi
