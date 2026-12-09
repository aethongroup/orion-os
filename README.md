# ORION OS

Build source for the ORION OS live ISO: a lightweight Debian base with the ORION
desktop session on top. Built and boot-tested in GitHub Actions.

The ISO runs from the disk it is written to, and it can also install itself: the
boot menu has "ORION install", which copies the live system to the first disk and
gives you a machine that boots on its own.

- `shell/` - ORION desktop shell (HTML/CSS/JS) and the GTK/WebKit desktop host
- `build/` - live-build configuration, chroot hook, boot test
- `build/GATES.md` - what a check's exit code means (0 passed, 1 failed, 3 could not measure)
- `.github/workflows/build-iso.yml` - builds the ISO, boots it in QEMU, captures screenshots, publishes a release

By DATUM. https://aethongroup.pages.dev

---

**DATUM site:** https://datumhq.pages.dev/ — products, release downloads and install links: https://datumhq.pages.dev/install/
