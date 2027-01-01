# Android apps inside ORBIT (the system renamed from ORION on 2026-12-18)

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
the module loaded with `devices=binder,hwbinder,vndbinder` so `/dev/binder` exists. Two
parameters go on every boot entry: `psi=1` (binder registers pressure-stall information, and
Waydroid's session manager dies without it) and `ibt=off` (the driver oopses with Indirect
Branch Tracking on kernels 5.18+). `0420-orion-android-cmdline.hook.binary` puts them on every
`append`/`linux` line in the disc's isolinux and GRUB entries - measured by running it against
a real entry tree twice, which also proves it adds nothing the second time - and `late.sh`
puts the same two on an installed machine's own `GRUB_CMDLINE_LINUX`. Debian's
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
| `build/android-sample/` | the proof app's source, manifest, build script and the APKs it produces (the script signs with a key it generates and deletes, so no private key is ever committed) |
| `build/live/includes.chroot/usr/local/bin/orion-androidd` | the root half: binder, session, install, launch, list, status |
| `build/live/includes.chroot/usr/local/bin/orion-android` | the session half: compositor, install with a launcher tile, launch with a window check |
| `build/live/hooks/live/0400-orion-android.hook.chroot` | kernel module, waydroid repository, sudoers, optional image staging |
| `build/check-android-runtime.py` | the gate: does the tree (and an ISO) carry the four things, and does it fail when they are broken |
| `build/check-android-cli.py` | the behavioural test of the two programs against a stand-in runtime |
| `build/android-proof.sh` | the proof: boot the ISO with no network, install, open, photograph |

`orion-android install FILE.apk` gives the app a tile the launcher already knows how to read
(`/usr/share/orion/apps.d/android-<package>.json` plus a wrapper it can exec), so an installed
Android app is in the program grid like anything else. The shell was not touched.

## What the first image build found (2026-12-18, and what changed)

The hook stopped every ISO build, from every lane, with:

    /usr/src/linux-headers-6.1.0-50-common/include/trace/define_trace.h:95:42:
      fatal error: ./binder_trace.h: No such file or directory
    FAIL: make said nothing and produced no binder_linux.ko

Two faults, and both were mine:

1. **A compiler error became a pass.** The build ran `if ! make ... | tee -a "$LOG"`, and the
   status of a pipeline is the status of `tee`. The compiler failed, `tee` succeeded, the hook
   walked on and reported "make said nothing and produced no binder_linux.ko" - a message that
   names the symptom and hides the cause.
2. **The header was never there.** The hook copied `*.c` and `*.h` out of the kernel source
   with a glob and a trailing `|| true`; `binder_trace.h` is included by `binder.c` through the
   kernel's trace machinery, and a glob that silently copies what it finds cannot tell you what
   it missed.

Both are fixed in the class, not the instance: `set -uo pipefail`; the compiler's status is
read directly and its own error lines are printed; the whole `drivers/android` directory is
copied; the five files the module needs are required **by name** before compiling, so a missing
one is named (`... has no binder_trace.h, which the module needs to compile`); and `-I$(src)`
is on the compile line.

And the rule the build needed: **this hook may not take the ISO down.** Android is one feature;
an image that does not boot because a kernel module would not compile has lost everything to
gain nothing, and the Windows lane and the boot proofs then have nothing to photograph. A step
that cannot finish now writes its reason to `/usr/share/orion/android/STATE` and the build
continues without the runtime. The image is not allowed to look capable: `orion-android status`
reads that file and answers `the Android runtime is not available in this image: <reason>`,
and install/launch/session-start refuse with the same words. The gate checks both rules, and
its self-test plants a hook that swallows the compiler error and a hook that exits non-zero,
and requires the gate to catch each.

## Measured on 2026-12-18

- **The APK is real, permission-free, and signed by a throwaway key.** The key is generated in
  the build's work directory and dies with it; the script verifies the signature in the same
  run. The first version kept a keystore in the tree and the ISO lane's no-keystores gate
  refused the build, correctly - a private key in a public repository is not a test fixture.
- **The APK is real and permission-free.** Built here with JDK 17 + build-tools 34
  (`javac -> d8 -> aapt2 link -> zipalign -> apksigner`), then read back with
  `aapt2 dump badging`: `package=dev.orion.sample`,
  `launchable-activity=dev.orion.sample.MainActivity`, **0 `uses-permission` lines**,
  12,685 bytes, sha256 `1b7a86f5...`, signed with a self-made key, `classes.dex` carrying
  `MainActivity` and its handler.
- **The tree gate passes 44 checks**, and its self-test catches all fourteen planted defects
  (module loaded without device names; a compiler error swallowed into a pass; a hook that
  takes the ISO down; a driver header not required by name; an APK with no compiled code; an
  APK that gains a permission; an APK whose file association was removed; an icon fallback
  that stops saying why; boot entries that lose psi=1; a keystore committed back into the tree;
  a sudoers rule that hands out unrestricted root). The gate also refuses a tree carrying a
  keystore or a `__pycache__`, which is how the second of those got caught here. The permission check reads the APK's *binary* manifest, so it measures
  the file that ships rather than the source it came from.
- **The three programs pass 26 behavioural checks** against a stand-in runtime: a non-APK is
  refused and writes no tile; the real APK installs and its tile is executable; an
  uninstalled package cannot be launched; a launch with nothing on screen fails; a window
  belonging to some other program is not accepted as the Android screen; and a copy with the
  window test disabled is caught, which is what makes the previous sentence mean anything.
  They include an image built without the runtime (it reports the build's own reason and
  refuses to install or launch), a session that dies under a launch (it comes back by itself),
  the window being renamed to the system's name, the tile carrying the APK's own icon byte for
  byte, the label coming from the APK rather than the filename, and the installer working with
  no display, and an adaptive icon falling back to the default mark with a sentence saying why
  (measured against `ORBIT-AdaptiveIcon.apk`, a second fixture built by the same script, so the
  fallback is exercised by a real adaptive icon rather than described).
  These runs found four real defects, all fixed: a hardcoded log path that crashed instead of
  reporting, a window test that could never match because the compositor window predates the
  check, a gate that failed on its own explanatory comment, and a header check in the gate that
  passed on a comment mentioning the header it was supposed to require.

## Opening an APK (built 2026-12-18, after the bar)

Double-clicking an `.apk` in the file manager now installs it. Three pieces:

- `usr/share/mime/packages/orion-android.xml` defines the MIME type, `etc/xdg/mimeapps.list`
  makes the installer its default application, and `usr/share/applications/orion-android-installer.desktop`
  claims `application/vnd.android.package-archive`. The hook rebuilds both databases, so the
  association is real on the machine rather than only in the tree.
- `orion-android-installer` is a small GTK window that shows the app's **own** name and icon,
  installs on a button, and says where the app went. With no display or no GTK it installs
  anyway and prints the result - an association that silently does nothing would be worse than
  none.
- `usr/lib/orion/android/apk.py` reads the APK itself: the compiled manifest for the package
  name, the label and the icon reference, and the resource table to find which icon file that
  reference points at, at the best density available. No Android build tools in the image, and
  nothing from the APK is executed - bytes in, one PNG out.

The tile then carries the app's real icon and its real label, and the app is in the app menu.
It is not pinned to the desktop by itself, and that is deliberate: his own rule is that the
desktop holds only the shortcuts a person pinned and everything else is in the app menu.
Pinning is one action in the launcher or in Settings, and an install that rearranged his
desktop would be the system doing something he did not ask for.

## Images and the session: what the first real runs found (2026-12-20)

Two blockers, both in this lane's code rather than in the kernel, and both fixed by reading
Waydroid's own source rather than guessing.

**The images were never staged, and `waydroid init` cannot stage them in a chroot.** Waydroid's
initializer (`tools/actions/initializer.py`) checks `preinstalled_images_paths` first -
`/etc/waydroid-extra/images` and `/usr/share/waydroid-extra/images` - and when a `system.img` +
`vendor.img` pair is there it sets both OTA URLs to `"None"` and returns without touching the
network. When there is no such pair it downloads, and then calls
`helpers.drivers.probeAshmemDriver(args)`, which probes the *running* kernel: in a build chroot
that is the build host's kernel, so the probe looks in the host's module tree, finds nothing and
refuses. That is exactly the failure the lane reported. The fix is not to change the probe: it
is to stage the images where the initializer looks and let it initialise on the machine itself,
where the kernel is ORBIT's.

Sources, checked 2026-12-20 from this machine: **`ota.waydro.id` answers 404** for `/system`,
`/vendor` and even `/`, so a fallback that fetches from those endpoints cannot work. Waydroid's
own published images do answer, on SourceForge:

- system: `lineage-20.0-20260927-VANILLA-waydroid_x86_64-system.zip` - 847,449,341 bytes
- vendor: `lineage-20.0-20261022-MAINLINE-waydroid_x86_64-vendor.zip` - 189,818,691 bytes

**The build now stages the pair itself.** With `ORION_ANDROID_IMAGE=1` the hook fetches both
zips (build time has the network), checks each against a pinned sha256, unpacks them into
`/usr/share/waydroid-extra/images`, and writes the source, the hashes and the two image sizes
to `/usr/share/orion/android/IMAGES`. The zips are kept in `/var/cache/orion/android-images`
and reused when they still match, so a rebuild does not fetch a gigabyte again. At run time
nothing is downloaded: `orion-androidd run init-images` finds the pair already preinstalled,
and Waydroid never looks at the network.

Measured on 2026-12-20 from this machine, with the hook's own `stage()` function and the real
files: `system.zip` 847,449,341 bytes sha256 `05355272...` unpacked to `system.img`
1,827,717,120 bytes; `vendor.zip` 189,818,691 bytes sha256 `91663c33...` unpacked to `vendor.img`
562,388,992 bytes. The pair is about 2.39 GB on disk, 1.04 GB as the two zips.

**The session never made a socket because it was started as root.** Waydroid's session manager
requires `XDG_RUNTIME_DIR` and an existing Wayland socket at `$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY`
(default `wayland-0`), and its source says it in one line: *"please don't start a Waydroid
session with 'sudo'"* - sudo drops `XDG_RUNTIME_DIR`. This lane started the session through
`sudo -n orion-androidd run session-start`, so the manager exited before creating anything, and
the run reported a socket that never appeared. Both values now travel as arguments (sudo keeps
arguments), are validated, and the container service is started before the session - a session
with no container is a socket with nothing behind it.

## Against the bar he set on 2026-12-18

His words: people move between Windows, Mac and Linux and never settle, because of the systems'
problems, the bad looks and the sudden stops - so ORION is the system they settle on. That
makes a crash, a freeze, a window that does not come back and an unfinished screen defects,
not follow-ups; it asks that everything a person needs is inside from the start; and it does
not accept "works on my machine".

What this work now does about that, and what it still does not:

- **A window that does not come back**: opening an app no longer assumes anything is running.
  `orion-android launch` brings up the compositor and the session if they are down, checks the
  Android screen is up, and if the screen dies between the check and the launch it restarts it
  and tries once more before failing. A person never has to repair a state.
- **An unfinished screen**: the compositor's X11 window is renamed "ORION Android", so the
  taskbar and the window list show one of the system's windows instead of a stray "weston".
- **Failures speak plainly**: the machine lines are unchanged (ORIONANDROID ...), and every
  refusal now also prints one sentence for a person - "Android is not ready on this machine:
  <reason>", "Android's screen did not appear within 60 seconds" - never a bare path.
- **An image that cannot look capable**: if the build could not produce the runtime, the image
  says so and refuses to install or launch, rather than offering an app that will not open.
- **Not inside from the start, yet**: the 1.3 GB Android system image arrives with the system's
  second part over the network (his two-part rule). That is delivery, not a person being asked
  to go and download something - but until part 2 actually delivers it and a real run proves
  it, Android is a feature that needs the network once, and this file says so rather than
  calling it complete.
- **Not finished as a screen**: Android appears as one screen inside one ORION window, with
  Android's own status bar inside it. Each app in its own ORION window, and a launcher tile
  with the app's real icon, are not done. On his bar that is an unfinished look, and it is
  written here as one.
- **No evidence yet**: nothing here has run inside ORION. On his bar, "it works on my machine"
  is not evidence and neither is this file: the frames and the app's own moving counter from
  `build/android-proof.sh` are what make it evidence, and they do not exist yet.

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
- Per-app windows (each app its own ORBIT window) are not started; the three options are
  recorded at the end of this file. Everything else in the kernel/image/session list is wired.

## The app window is the claim, not the launch command (2026-12-20, after run 50655239357)

Run 50655239357 got the fourth frame minus the app: session RUNNING, container RUNNING, binder
loaded, weston on `wayland-orion-android` with gl, and weston repeating "Failed to get service
waydroidplatform, trying again" - the client that hands the screen into the compositor cannot
reach the container over dbus. That is the ISO lane's to fix. While it does, the APK step was
made ready to fire without any further preparation:

- `orion-androidd run launch` no longer returns success on `waydroid app launch`'s exit code.
  It asks Android itself which window is focused - `waydroid shell dumpsys window windows`
  (`mCurrentFocus`, `mFocusedApp`) and `dumpsys activity activities` (`mResumedActivity`) - and
  succeeds only when the package it launched is the one in that line. Otherwise it fails with
  "package X was launched and no window of it is focused", which is a finding, not a silence.
- The proof has a claim of its own for that: `android-app-window`, separate from
  `android-install` and from `android-app-running` (the counter moving between two frames). A
  run now has to show all three to exit 0, so "installed" and "opened" cannot be confused again.
- Measured here against the stand-in runtime: a launch whose focus line names another package
  fails, and a launch whose focus line names the app reports the window. The gate refuses a tree
  whose launch path accepts the exit code, and its self-test proves that by planting exactly
  that defect.

## How the proof reports (four findings, never one red)

`build/android-proof.sh` keeps four separate claims, in the order the machine is built up, and
each one names the piece that failed:

| claim | what it means when it fails |
| --- | --- |
| `android-binder` | the image carries no binder module for its own kernel - the build hook did not produce one |
| `android-binder-device` | the module is there and did not load, or loaded without `/dev/binder` - the driver, not the runtime |
| `android-waydroid-session` | binder is fine and waydroid did not start - the runtime, not the APK |
| `android-install` | the runtime is up and the APK did not install |
| `android-app-window` | it installed and Android does not report a window of it focused - the app did not open |
| `android-app-running` | it opened and its own counter did not move between two frames five seconds apart |

Exit 0 means the app's own counter moved between two frames five seconds apart. Exit 1 means a
claim above failed and the console log says which. Exit 3 means the machine never came up **or
no frame was kept** - a run that could not look, which is never a pass.

## The build that would carry it

The next ISO build after these files land - the tree is at shell `orion-web-v654`, and this
work adds no shell change, so it is the next image build number rather than a new one of his.
It ships with the runtime and without the Android system image; the image arrives in part 2.
A proof run is the same build with `ORION_ANDROID_IMAGE=1`, then:

    build/check-android-runtime.py --iso output/orbit-os-0.9-amd64.iso
    build/android-proof.sh output/orbit-os-0.9-amd64.iso

or, through the existing harness, `probe-in-image.yml` with `script_path: build/android-proof.sh`
(the harness boots the ISO, runs the script as the session user with `DISPLAY=:0`, and keeps the
frames). The build must be the `ORION_ANDROID_IMAGE=1` one, or the machine has no image pair and
the proof stops at `init-images` with that reason named.


## The rename to ORBIT (2026-12-18)

He renamed the system: «واسم اوريون يتغير إلى اوربيت لحد ما نلاقي اسم احسن». What a person
reads now says ORBIT; what other software depends on still says ORION.

Changed (person-facing):
- the Android window's title: "ORBIT Android" (was "ORION Android");
- the installer window's sentence ("This Android app will be installed into ORBIT") and the
  desktop entry's Arabic comment (جوه أوربيت);
- the proof app's launcher label ("ORBIT Sample") and the line it draws on screen
  ("ORBIT is running an Android app");
- the proof's claims and result lines, and the docstrings a person reads in `orion-android`'s
  usage line;
- this file's prose.

Left alone, with the reason:
- `dev.orion.sample` - the APK's package id is its identity; renaming it makes every future
  build a different app, so an update cannot install over the previous one.
- `ORIONAPK` - the log tag the proof greps; it is a protocol between the app and the proof.
- `ORIONANDROID` - the machine-line prefix every tool in this lane prints and parses.
- `/usr/share/orion/...`, `/usr/local/bin/orion-*`, `/usr/lib/orion/...`, the repo names
  `orion-os` and the `orion-web-` build stamp - paths and identifiers, which break in-place
  updates and every existing build script if renamed.
- environment variables `ORION_ANDROID_*` - the same reason: they are an interface, not prose.

## Next: each app its own ORBIT window (not started)

Held until an image that a build produced carries the installer and the icons - so this is a
record of the options, not work in progress. Nothing below is built or measured.

The problem: today the Android screen is one surface inside one X11 window, because the
session is X11 and Waydroid draws with Wayland. For each app to be its own window in ORBIT,
one of these has to happen, in rough order of cost:

1. **The session goes Wayland.** Waydroid's multi-window mode then makes every Android app a
   toplevel, and ORBIT's shell would have to be a Wayland client. Largest change, and it
   touches the desktop he picked - so it needs his word, not ours.
2. **A compositor that maps Wayland toplevels to X11 windows.** `cage` is a single-surface
   kiosk and cannot; a wlroots compositor with a foreign-toplevel/X11 bridge could, at the
   cost of a piece of software ORBIT would own and maintain for one feature.
3. **Keep one screen, and treat the Android screen as an app.** What exists today: honest,
   cheap, and visibly not "each app its own window".

Whichever is chosen, the proof has to change with it: the claim stops being "the Android
screen is on screen" and becomes "this app's own window is on screen, and its process is the
runtime's" - the same identity test `orion-launch-check` already uses for native programs.

Outstanding and unrelated to windows: nothing in the kernel or image list; adaptive icons fall
back to the default mark with a sentence, which is the agreed behaviour rather than a gap.

## Known issues that look like something else (2026-12-21)

- **"Failed to get service waydroidplatform, trying again..." is not a compositor problem.**
  `waydroidplatform` is a binder service name: waydroid's own
  `/usr/lib/waydroid/tools/interfaces/IPlatform.py` sets `SERVICE_NAME = "waydroidplatform"` with
  `INTERFACE = "lineageos.waydroid.IPlatform"` and asks servicemanager for it through gbinder. No
  weston provides it, and waydroid 1.6.3 does not even depend on weston (its Depends: python3,
  lxc, python3-gbinder, python3-gi, gir1.2-gtk-3.0, python3-dbus, dbus, polkitd,
  pipewire-pulse | pulseaudio, iptables). The image's weston is Debian's, from
  `build/live/package-lists/orion.list.chroot`, and the Waydroid repository carries no weston at
  all. Read the package that provides the thing before believing what its error message sounds
  like - the same lesson FERRY taught about a build that looked shipped.
- **A guest that reports "Intel Core i7 9xx (Nehalem Class Core i7)" is running emulated, not
  accelerated.** That is QEMU's TCG model, which `build/android-proof.sh` chooses when
  `build/kvm-ready.py` cannot open `/dev/kvm`. GitHub's Linux x64 runners do have KVM, but the
  runner user is not in the `kvm` group and `usermod` cannot fix that mid-job, so the node exists
  and the open fails - the "KVM for this job" workflow step writes the udev rule and says whether
  it worked. Without it, audioserver's TimeCheck fires on a timeout that is the machine's speed and
  tears the container down (36 services where an accelerated run had 118), and the verdict reads as
  Android failing. The verdict's `host` block and the `host-speed` claim carry the answer.

## What this runner can and cannot prove (measured 2026-12-23, run 51247736168)

**The runner can prove Android. The image cannot boot it.** Both halves are measured, and they
are different files:

- KVM is usable on GitHub's Linux x64 runner for this job. The "KVM for this job" step wrote the
  udev rule and its probe answered: `KVM created a test VM and vCPU`, then `KVM: usable, the proof
  will run accelerated`. So the note in the section above - that the node exists and the open
  fails - no longer holds for this runner as of 2026-12-23.
- Waydroid's session starts and Android never finishes booting. The proof's own claims from that
  run: `android-waydroid-session: proven (session=ok Session: RUNNING)`,
  `android-compositor-window: proven (window=Weston Compositor - screen0)`, then
  `android-boot: unmeasured (no boot row: the probe did not get that far)` and
  `android-screen: failed (screen=fail the Android screen closed before it drew)`.
- The reason is in the console, once a second for forty-five minutes, in `serial-android.log`
  (348,329 bytes): `init: Control message: Could not ctl.interface_start for
  'android.hardware.audio@4.0::IDevicesFactory/default' ... Cannot find
  '/vendor/bin/hw/android.hardware.audio@2.0-service': No such file or directory`. That is an
  incomplete vendor image - a missing file - not a missing capability.

So, written down so nobody re-derives it: **this runner can prove Android; waydroid's image lacks
`/vendor/bin/hw/android.hardware.audio@2.0-service`.** The next step on this route is a complete
vendor image, not another run of the same one.

**A stock-Android emulator is a different sentence.** An AVD under KVM proves "an APK installs,
opens and draws on Android". It does not prove "ORION runs Android APK apps", which means inside
ORBIT's own desktop, and this file's requirement is the second one. If an AVD row is added it is
its own row with its own claim; it does not close this one.

## What starts the container, and what proves the attach

Written 2027-01-01, after run 53132614855 was red on the restore path and then found the container
stopped: `lxc-attach: ... get_attach_context` and the console's "WayDroid container is STTOPPED",
with `/var/lib/waydroid/images` absent (`ls` exit 11) while `android-runtime-in-image` was proven -
the images are on the disc, and the init step is what had not put them where the config points.

The order, and nothing may skip a step: the container is initialized against images that exist -
`system.img` and `vendor.img` in the directory `waydroid.cfg` names, or `/var/lib/waydroid/images`
- then `waydroid container start` runs as root, and only then is there anything to attach to.
`orion-androidd run start` does those in that order.

The proof that the attach worked is two facts, and neither alone: `waydroid status` run as the
session user reporting both "Session: RUNNING" and "Container: RUNNING", and an
`lxc-attach -P <lxc dir> -n waydroid -- /system/bin/getprop ro.build.version.release` that returns
a version string. An attach that answers "Failed to get init pid", "get_attach_context" or a usage
error is the container not being up, whatever the status line says.

**The images are never copied into place by a shell line.** `/usr/share/waydroid-extra/images` is
where waydroid 1.6.3 looks for images to initialise FROM, and `waydroid init` is what lays them
down where its config points. A `cp` before the start would pass on this machine and fail on the
next machine, and it would hide the init step's own bug behind something that looks like setup.
Either the init lays them down, or the config names where they already are.
