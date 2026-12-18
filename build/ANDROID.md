# Android apps inside ORION

His requirement (2026-12-16, app chat): «يكون على النظام بيشتغل apk الاندرويد والماك واللينكس
والويندوز» - the system should run Android APKs, macOS, Linux and Windows programs. This file
is the Android half: what is in the trees today, what was chosen and why, what it needs from
the kernel, the image and the session, and what has actually been measured.

## What the trees carry today (read 2026-12-18)

- `aethongroup/orion-os` builds a Debian 12 (bookworm) live image with live-build. The
  session is **X11**: lightdm autologin -> `~/.xinitrc` -> openbox plus the ORION shell
  (WebKit/Chromium page over loopback). The kernel is Debian's own `linux-image-amd64` (6.1).
- **No Android anything.** No waydroid, no anbox, no redroid, no binder, no Wayland
  compositor, and no mention of APKs anywhere in the build. The words "android" in the tree
  are the DATUM site's download page and the EtchDroid note for writing the USB stick.
- The pieces that make this tractable: `orion-launch-check` already proves "a program opened"
  by matching a window to the process that started it, `build/wine-proof.sh` already boots
  the ISO with the network off and photographs a real program running, and the shell's
  launcher reads one JSON file per program from `/usr/share/orion/apps.d/`.

## The runtime: Waydroid

Waydroid runs a full Android (LineageOS-based, Android 13) in an LXC container on the host
kernel. Chosen over the alternatives for three reasons, in order of weight:

1. **The proof has to run inside a machine that is itself emulated.** The CI harness boots
   the ISO under QEMU with `-accel tcg` when there is no KVM. A VM inside that VM (Android-x86
   under QEMU) would be emulation inside emulation and would not finish. Waydroid is a
   container: the app's code runs natively on the guest CPU, so the measurement is possible
   at all.
2. **It is the only one of them built for a desktop.** Android apps become windows in the
   session, install from a file with one command, and the app list is readable
   (`waydroid app list`) - which is what a launcher tile needs.
3. **It costs no RAM to speak of.** Redroid and Cuttlefish are aimed at servers and phones;
   Cuttlefish needs KVM, which a machine without VT-x does not have.

The cost, stated plainly: it needs a **binder** driver in the kernel, and Debian does not
ship one. Debian 12's `linux-image` has no binder module, Debian carries no
`anbox-modules` package at all, and Waydroid itself is not in bookworm (it arrived in
trixie). This is the whole of the work below.

macOS apps remain impossible on non-Apple hardware; that answer does not change here.

## What it needs

**Kernel.** `CONFIG_ANDROID_BINDER_IPC` as a module for the exact kernel the image ships, and
the module loaded with `devices=binder,hwbinder,vndbinder` so `/dev/binder` exists. Debian's
kernel does not provide it, so `build/live/hooks/live/0400-orion-android.hook.chroot` builds
`binder_linux.ko` from the kernel source that matches the shipped kernel, installs it into
`/lib/modules/<release>/extra/`, runs depmod, and **fails the build** if any of that does not
work. `binder_linux` is loaded at boot (`/etc/modules-load.d`) with its device names
(`/etc/modprobe.d`). Waydroid also wants PSI (`psi=1` on the kernel command line) and, on
kernels 5.18+, `ibt=off` when the driver oopses; both belong to the boot entries, and neither
is wired up yet - see "not done".

**Image.** `waydroid`, `python3-gbinder`, `libgbinder` from the project's own bookworm
repository (key pinned to `/usr/share/keyrings/waydroid.gpg`), plus `weston`, `lxc`,
`iptables`, `polkitd`, `python3-dbus` from Debian. And an Android system image
(`system.img` + `vendor.img`, ~1.3 GB), which is **not** baked into the shipped ISO: the base
is meant to stay around 1.2 GB and the rest arrives over the network - his two-part rule. The
hook stages the image into `/usr/share/orion/android/images` only when the build is asked for
an offline machine (`ORION_ANDROID_IMAGE=1`), which is what a proof run needs.

**Session.** Waydroid draws with Wayland and ORION's session is X11. Rather than change the
session - the desktop look is his and it is not up for negotiation - a Wayland compositor
(`weston`, kiosk shell, 1000x700, one X11 window) is nested inside the X11 session and the
Android screen is drawn in it. It is started on demand, never at boot, so nothing appears on
his desktop that he did not open.

**Privilege.** Loading the module and starting the container are root's work. The session user
gets exactly one sudoers line - `/usr/local/bin/orion-androidd run` - and that program checks
its own verbs and arguments (a package name has to match `^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$`,
an APK has to be a zip with a manifest and compiled code). No `NOPASSWD: ALL` anywhere.

## What was built

| file | what it is |
| --- | --- |
| `build/android-sample/` | the proof app's source, manifest, build script and the APK it produced |
| `build/live/includes.chroot/usr/local/bin/orion-androidd` | the root half: binder, session, install, launch, list, status |
| `build/live/includes.chroot/usr/local/bin/orion-android` | the session half: compositor, install with a launcher tile, launch with a window check |
| `build/live/hooks/live/0400-orion-android.hook.chroot` | kernel module, waydroid repository, sudoers, optional image staging |
| `build/check-android-runtime.py` | the gate: does the tree (and an ISO) carry the four things, and does it fail when they are broken |
| `build/check-android-cli.py` | the behavioural test of the two programs against a stand-in runtime |
| `build/android-proof.sh` | the proof: boot the ISO with no network, install, open, photograph |

`orion-android install FILE.apk` gives the app a tile the launcher already knows how to read
(`/usr/share/orion/apps.d/android-<package>.json` plus a wrapper it can exec), so an installed
Android app is in the program grid like anything else. The shell was not touched.

## Measured on 2026-12-18

- **The APK is real and permission-free.** Built here with JDK 17 + build-tools 34
  (`javac -> d8 -> aapt2 link -> zipalign -> apksigner`), then read back with
  `aapt2 dump badging`: `package=dev.orion.sample`,
  `launchable-activity=dev.orion.sample.MainActivity`, **0 `uses-permission` lines**,
  12,685 bytes, sha256 `1b7a86f5...`, signed with a self-made key, `classes.dex` carrying
  `MainActivity` and its handler.
- **The tree gate passes 17 checks**, and its self-test catches all five planted defects
  (module loaded without device names; a module build that no longer stops the build; an APK
  with no compiled code; an APK that gains a permission; a sudoers rule that hands out
  unrestricted root). The permission check reads the APK's *binary* manifest, so it measures
  the file that ships rather than the source it came from.
- **The two programs pass 14 behavioural checks** against a stand-in runtime: a non-APK is
  refused and writes no tile; the real APK installs and its tile is executable; an
  uninstalled package cannot be launched; a launch with nothing on screen fails; a window
  belonging to some other program is not accepted as the Android screen; and a copy with the
  window test disabled is caught, which is what makes the previous sentence mean anything.
  These runs found three real defects, all fixed: a hardcoded log path that crashed instead
  of reporting, a window test that could never match because the compositor window predates
  the check, and a gate that failed on its own explanatory comment.

## Not measured, and named as such

- **No frame of an APK running inside ORION exists yet.** The Android runtime cannot run on
  the machine this was written on: no root, no binder, no KVM, 1 CPU, 1.9 GB RAM. Everything
  about waydroid, binder and the kernel above is **design plus code that will be measured by
  the build and the proof**, not a result. `build/android-proof.sh` is what turns it into a
  result, and it exits 3 - "could not measure" - rather than 0 when the machine never comes up.
- **The binder module has never been compiled against this kernel.** The hook builds it at
  image-build time and stops the build if it fails; that is the first place the question gets
  an answer.
- **The Waydroid apt repository's amd64 side** was read (waydroid 1.5.1, python3-gbinder
  1.3.1 amd64, both present for bookworm) but never installed by a build here.
- `psi=1` / `ibt=off` on the boot entries, per-app icons for the launcher tiles (needs a
  resource parser), and multi-window Android (each app its own ORION window, which needs a
  Wayland session) are not done.

## The build that would carry it

The next ISO build after these files land - the tree is at shell `orion-web-v654`, and this
work adds no shell change, so it is the next image build number rather than a new one of his.
It ships with the runtime and without the Android system image; the image arrives in part 2.
A proof run is the same build with `ORION_ANDROID_IMAGE=1`, then:

    build/check-android-runtime.py --iso output/orion-os-0.9-amd64.iso
    build/android-proof.sh output/orion-os-0.9-amd64.iso

or, through the existing harness, `probe-in-image.yml` with `script_path: build/android-proof.sh`.
