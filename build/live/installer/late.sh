#!/bin/sh
# Runs inside the freshly installed ORION system, from the installer's late stage.
# Everything here has to survive being the first boot of a real machine.
set -e

# a marker the install test (and a curious user) can look for
echo "ORION Preview, installed $(date -u '+%Y-%m-%d %H:%M UTC')" > /etc/orion-installed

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
update-grub

# say it once, on the installed system, so nobody wonders where the login screen went
cat > /etc/motd <<'EOM'

  ORION Preview  -  by DATUM

  This system boots without a login screen, as the live system does.
  Kernel and driver packages are held: they are never updated by themselves.
  A newer kernel, once installed by hand, leaves the previous one in the boot menu.

EOM
