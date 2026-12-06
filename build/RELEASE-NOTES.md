Verified in CI (QEMU, software emulation, network OFF): boots to the ORION desktop; launcher, window open and move, clock; all eight bundled apps open in their own window from bundles inside the image; firmware policy check.

Done and seen working in the VM:
- Firmware is never flashed by the system: fwupd and PackageKit are removed, masked and pinned to never install. The self-test checks this on every build. The About panel states it.
- Safe mode and recovery are in the boot menu. Safe mode starts no desktop and no apps, only a terminal. Both show a state check (shell files, app bundles, free space, memory, firmware policy), what ORION can repair (its own settings and caches) and what it cannot (disks, firmware, hardware, memory). Each entry is booted and checked in CI on every build.
- The bundled apps are pinned copies kept in the repo; the exact set with dates is in /usr/share/orion/apps/MANIFEST.txt and in the About panel. They can be older than the live sites.

Install to disk:
- ORION installs itself from the boot menu. The guided install asks the usual questions and is in both the BIOS and the EFI menus.
- The automatic install (erases the first disk, no questions) is in the BIOS menu only, and it asks for the word "orion" before it boots. That asymmetry is a decision, not a gap: the BIOS menu can ask for a typed word before it wipes anything, and GRUB's per-entry password behaviour varies between builds, so on EFI we offer the guided install instead of an entry whose guard we cannot test on the path most machines boot from. Do not "restore parity" by adding an untested wiping entry to the EFI menu.

Kernel and drivers:
- Kernel packages are held and the automatic updater is removed and masked, so nothing updates the kernel behind the user's back. The shell's self-test checks this on every build and fails if it stops being true.
- An installed system keeps every kernel in its boot menu as a top-level entry, so a machine that will not start on a new kernel still starts on the old one.
- The serial console on an installed system does not exist unless the kernel command line contains orion.serial=1. A getty that answers on a serial line as a passwordless user is remote access, so it is off by default.

Not done / not verified: no physical hardware test; no live-update pull of newer app bundles; no previous-version rollback for apps yet; the boot menu still shows the stock Debian title and logo; there is no login screen (autologin), so recovery is reached from the boot menu; kernel and drivers have no installed-system test and no previous-kernel entry yet; SENTRIX backend features need internet; placeholder ORION mark; no Wine, no offline voice.
