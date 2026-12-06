Verified in CI (QEMU, software emulation, network OFF): boots to the ORION desktop; launcher, window open and move, clock; all eight bundled apps open in their own window from bundles inside the image; firmware policy check.

Done and seen working in the VM:
- Firmware is never flashed by the system: fwupd and PackageKit are removed, masked and pinned to never install. The self-test checks this on every build. The About panel states it.
- Safe mode and recovery are in the boot menu. Safe mode starts no desktop and no apps, only a terminal. Both show a state check (shell files, app bundles, free space, memory, firmware policy), what ORION can repair (its own settings and caches) and what it cannot (disks, firmware, hardware, memory). Each entry is booted and checked in CI on every build.
- The bundled apps are pinned copies kept in the repo; the exact set with dates is in /usr/share/orion/apps/MANIFEST.txt and in the About panel. They can be older than the live sites.

Not done / not verified: no physical hardware test; no live-update pull of newer app bundles; no previous-version rollback for apps yet; the boot menu still shows the stock Debian title and logo; there is no login screen (autologin), so recovery is reached from the boot menu; kernel and drivers have no installed-system test and no previous-kernel entry yet; PRISM bundle is capped at 30 MB; SENTRIX backend features need internet; placeholder ORION mark; no Wine, no offline voice.
