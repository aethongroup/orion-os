Verified in CI (QEMU, software emulation, network OFF): boots to the ORION desktop; launcher, window open and move, clock; all eight bundled apps open in their own window from bundles inside the image; firmware policy check (fwupd absent, masked, pinned). Screenshots are attached.

Done and checked in the VM:
- Firmware is never flashed by the system: fwupd and PackageKit are removed, masked and pinned to never install. The self-test checks this on every build.

Not done / not verified: no physical hardware test; no live-update pull of newer app bundles; PRISM bundle capped at 30 MB so some heavy assets may need internet; SENTRIX backend needs internet; placeholder ORION mark; no Wine, no offline voice; no safe mode or recovery boot entries yet; no previous-version rollback yet; kernel and drivers have no installed-system test and no previous-kernel entry yet; the UI does not state the firmware policy yet.
