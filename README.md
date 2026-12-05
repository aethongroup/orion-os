# ORION OS

Build source for the ORION OS live ISO: a lightweight Debian base with the ORION
desktop session on top. Built and boot-tested in GitHub Actions.

- `shell/` - ORION desktop shell (HTML/CSS/JS) and the GTK/WebKit desktop host
- `build/` - live-build configuration, chroot hook, boot test
- `.github/workflows/build-iso.yml` - builds the ISO, boots it in QEMU, captures screenshots, publishes a release

Part of AETHON Technology Group. https://aethongroup.pages.dev
