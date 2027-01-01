#!/usr/bin/env python3
"""Does this tree - and this ISO, when one is named - actually carry an Android runtime?

"ORION runs Android apps" is a claim about four things being on the machine at once: a
binder driver for the kernel that ships, a runtime that uses it, a compositor to draw on in
an X11 session, and an APK that installs without asking anybody for a permission. This check
reads each of them where it lives, and it reads the APK's own binary manifest rather than the
source it was built from, because the file that ships is the claim.

    build/check-android-runtime.py                 # the tree
    build/check-android-runtime.py --iso output/x.iso   # the tree, then inside the image
    build/check-android-runtime.py --self-test     # plant defects and require this to fail

Exit codes are build/GATES.md's: 0 measured and true, 1 measured and false, 3 could not
measure (the reason is printed, and it is not a pass). There is no flag that turns 3 into 0.
"""
import argparse
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIVE = ROOT / "live"
CHROOT = LIVE / "includes.chroot"
HOOK = LIVE / "hooks" / "live" / "0400-orion-android.hook.chroot"
APK = ROOT / "android-sample" / "ORION-Sample.apk"
HELPER = CHROOT / "usr" / "local" / "bin" / "orion-androidd"
CLI = CHROOT / "usr" / "local" / "bin" / "orion-android"
MODPROBE_CONF = CHROOT / "etc" / "modprobe.d" / "binder_linux.conf"
MODULES_CONF = CHROOT / "etc" / "modules-load.d" / "binder_linux.conf"
PKGLIST = LIVE / "package-lists" / "orion.list.chroot"


# ---------------------------------------------------------------- the APK's binary manifest
def _pool_strings(data, off):
    """Strings of a ResStringPool chunk starting at `off`."""
    hsize = struct.unpack_from("<H", data, off + 2)[0]
    count = struct.unpack_from("<I", data, off + 8)[0]
    flags = struct.unpack_from("<I", data, off + 16)[0]
    strings_start = struct.unpack_from("<I", data, off + 20)[0]
    utf8 = bool(flags & 0x100)
    base = off + strings_start
    out = []
    for i in range(count):
        p = base + struct.unpack_from("<I", data, off + hsize + i * 4)[0]
        if utf8:
            n = data[p]
            p += 2 if (n & 0x80) else 1
            out.append(data[p:p + n].decode("utf-8", "replace"))
        else:
            n = struct.unpack_from("<H", data, p)[0]
            p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", data, p)[0]
                p += 2
            out.append(data[p:p + n * 2].decode("utf-16-le", "replace"))
    return out


def manifest_elements(apk_path):
    """Every start-element name in the APK's compiled AndroidManifest.xml."""
    with zipfile.ZipFile(apk_path) as z:
        data = z.read("AndroidManifest.xml")
    if struct.unpack_from("<H", data, 0)[0] != 0x0003:
        raise ValueError("not a compiled (binary) AndroidManifest.xml")
    strings = []
    names = []
    off = struct.unpack_from("<H", data, 2)[0]
    end = len(data)
    while off + 8 <= end:
        ctype, hsize, csize = struct.unpack_from("<HHI", data, off)
        if csize <= 0 or off + csize > end:
            break
        if ctype == 0x0001:
            strings = _pool_strings(data, off)
        elif ctype == 0x0102:  # START_ELEMENT
            idx = struct.unpack_from("<I", data, off + 20)[0]
            names.append(strings[idx] if idx < len(strings) else "")
        off += csize
    return names


# ---------------------------------------------------------------- checks
def check(cond, ok_detail, bad_detail):
    return (bool(cond), ok_detail if cond else bad_detail)


def tree_checks(root=ROOT):
    live = root / "live"
    chroot = live / "includes.chroot"
    hook = live / "hooks" / "live" / "0400-orion-android.hook.chroot"
    apk = root / "android-sample" / "ORION-Sample.apk"
    helper = chroot / "usr" / "local" / "bin" / "orion-androidd"
    cli = chroot / "usr" / "local" / "bin" / "orion-android"
    modprobe = chroot / "etc" / "modprobe.d" / "binder_linux.conf"
    modules = chroot / "etc" / "modules-load.d" / "binder_linux.conf"
    pkglist = live / "package-lists" / "orion.list.chroot"
    results = []

    # 1. binder is built for the kernel that ships, and a compiler error cannot become a pass
    hook_text = hook.read_text() if hook.exists() else ""
    results.append(check(
        hook.exists() and "obj-m := binder_linux.o" in hook_text,
        "the binder driver is built from the image's own kernel source at build time",
        "no build hook builds binder_linux.ko (%s)" % hook))
    results.append(check(
        "set -uo pipefail" in hook_text or "set -euo pipefail" in hook_text,
        "the hook runs with pipefail, so a compiler error inside a pipeline cannot read as success",
        "the hook does not set pipefail: a failing command in a pipeline reports the status of "
        "the last stage, which is how a compiler error became a pass on 2026-12-18"))
    # The make call's own status, in whatever shape the hook writes it. This check was a string
    # match for `if ! make -C`, and the binderfs fallback moved the build into build_binder(), where
    # the same property is spelled `make -C ... || return 1`. The shape moved, the property did not,
    # and the check went red on a hook that is right - red on main, where nothing runs this file, so
    # nobody saw it. Read the property: every line that runs the module build ends in a status the
    # hook acts on, and none of them is piped into tee, where the status would be tee's.
    make_lines = [l for l in hook_text.splitlines()
                  if 'make -C "/lib/modules/$KREL/build"' in l and not l.lstrip().startswith("#")]
    acts_on_status = [l for l in make_lines
                      if l.lstrip().startswith("if ! make") or re.search(r"\|\|\s*(return|exit)\b", l)]
    results.append(check(
        bool(make_lines) and len(acts_on_status) == len(make_lines),
        "the compiler's own exit status is what the hook acts on (%d build line(s))" % len(make_lines),
        "the hook does not read the compiler's status directly: %d build line(s), %d of them act on "
        "the status" % (len(make_lines), len(acts_on_status))))
    results.append(check(
        "| tee" not in "".join(l for l in hook_text.splitlines() if "make -C" in l),
        "the module build is not piped into tee, where its status would be lost",
        "the module build is piped into tee, so its failure would be invisible"))
    # the loop that names the files, not the word anywhere in the file: the hook also mentions
    # binder_trace.h in a comment explaining what broke, and the first version of this check
    # passed on that comment alone.
    need_line = ""
    for line in hook_text.splitlines():
        if line.strip().startswith("for need in"):
            need_line = line
    results.append(check(
        all(n in need_line for n in ("binder_trace.h", "binder_alloc.h", "binder_internal.h")),
        "the driver's headers are required by name before compiling, so a missing one is named",
        "the hook does not check for the driver's headers by name (binder_trace.h is what broke "
        "the first build)"))
    results.append(check(
        "cp -a \"$SRCDIR\"/." in hook_text,
        "the whole driver directory is copied, not a glob that can miss a header",
        "the hook copies the driver with a glob instead of the directory"))
    results.append(check(
        "unavailable:" in hook_text and "exit 0" in hook_text,
        "a runtime that cannot be built is recorded and the image continues without it",
        "the hook has no path that records a reason and lets the image build"))
    results.append(check(
        "exit 1" not in hook_text,
        "no step in the hook takes the ISO down (Android is one feature, not the image)",
        "the hook can exit non-zero, which loses the whole ISO to one feature"))
    results.append(check(
        "depmod -a" in hook_text and "modinfo -k" in hook_text,
        "the built module is installed for the shipped kernel and depmod is made to know it",
        "the hook does not install and register the module with depmod"))
    results.append(check(
        "STATE" in helper.read_text() and "blocked_by_image" in helper.read_text(),
        "the runtime reports the image's own reason instead of pretending it is there",
        "the runtime does not read the build's STATE file, so an image without a runtime would "
        "fail somewhere further in instead of saying why"))

    # 2. the module is loaded with the devices Android needs
    mt = modprobe.read_text() if modprobe.exists() else ""
    results.append(check(
        "options binder_linux devices=binder,hwbinder,vndbinder" in mt,
        "binder_linux loads with the three device names Android opens",
        "modprobe.d does not give binder_linux its devices= option (%s)" % modprobe))
    results.append(check(
        modules.exists() and "binder_linux" in modules.read_text(),
        "binder_linux is loaded at boot, so a driver that will not load is visible in the journal",
        "modules-load.d does not list binder_linux (%s)" % modules))

    # 3. one privileged entry point, not a general root grant
    sudoers = (chroot / "etc" / "sudoers.d" / "014_orion-android")
    su = sudoers.read_text() if sudoers.exists() else ""
    su_hook = "014_orion-android" in hook_text and "chmod 440" in hook_text
    results.append(check(
        su_hook and "orion ALL=(root) NOPASSWD: /usr/local/bin/orion-androidd run" in hook_text,
        "the session may run exactly one root command for Android (orion-androidd run)",
        "no single-command sudoers rule for orion-androidd (the hook must write it, mode 440)"))
    results.append(check(
        "ALL=(root) NOPASSWD: ALL" not in hook_text and "NOPASSWD: ALL" not in su,
        "no rule hands the session user unrestricted root",
        "a sudoers rule grants unrestricted root"))

    # 4. the runtime and a compositor are in the image
    pkg = pkglist.read_text() if pkglist.exists() else ""
    for name in ("weston", "lxc", "iptables"):
        results.append(check(name in pkg.split(), "%s is in the package list" % name,
                             "%s is not in the package list" % name))
    results.append(check(
        "repo.waydro.id" in hook_text and "waydroid" in hook_text,
        "waydroid comes from the project's bookworm repository (Debian 12 does not carry it)",
        "nothing installs waydroid"))

    # 3b. the kernel parameters binder needs, on the disc and on an installed machine
    cmdline_hook = live / "hooks" / "live" / "0420-orion-android-cmdline.hook.binary"
    ch = cmdline_hook.read_text() if cmdline_hook.exists() else ""
    results.append(check(
        "psi=1" in ch and "ibt=off" in ch,
        "the boot entries get psi=1 and ibt=off, which binder needs and oopses without",
        "no hook puts psi=1/ibt=off on the boot entries"))
    # and it is measured here, not assumed: a real isolinux/grub tree, the hook run twice
    tmp = tempfile.mkdtemp(prefix="orion-cmdline-")
    try:
        binroot = Path(tmp) / "binary"
        (binroot / "isolinux").mkdir(parents=True)
        (binroot / "boot/grub").mkdir(parents=True)
        (binroot / "isolinux/live.cfg").write_text(
            "label live\n\tlinux /vmlinuz\n\tappend initrd=/initrd.img boot=live quiet\n")
        (binroot / "boot/grub/grub.cfg").write_text(
            'menuentry "ORBIT" {\n\tlinux /vmlinuz boot=live quiet\n}\n')
        rc1 = subprocess.run(["sh", str(cmdline_hook)], cwd=tmp, capture_output=True, text=True,
                             timeout=120).returncode
        rc2 = subprocess.run(["sh", str(cmdline_hook)], cwd=tmp, capture_output=True, text=True,
                             timeout=120).returncode
        iso = (binroot / "isolinux/live.cfg").read_text()
        grub = (binroot / "boot/grub/grub.cfg").read_text()
        entries = [l for l in iso.splitlines() if l.strip().startswith(("append", "linux"))]
        entries += [l for l in grub.splitlines() if l.strip().startswith("linux")]
        ok = (rc1 == 0 and rc2 == 0 and bool(entries)
              and all("psi=1" in l and "ibt=off" in l for l in entries)
              and iso.count("psi=1") == 2 and iso.count("ibt=off") == 2)
        results.append(check(
            ok,
            "the parameter hook puts both parameters on every entry, and running it twice adds nothing",
            "the parameter hook did not put psi=1/ibt=off on every entry exactly once (%s)"
            % [e.strip()[:60] for e in entries]))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    late = live / "installer" / "late.sh"
    results.append(check(
        late.exists() and "psi=1" in late.read_text() and "ibt=off" in late.read_text(),
        "an installed machine's own boot entry gets the same two parameters",
        "late.sh does not add psi=1/ibt=off to the installed system's kernel command line"))

    # 3c. an icon that cannot be used says so instead of drawing the wrong thing
    results.append(check(
        "default icon" in cli.read_text(),
        "an icon that cannot be extracted falls back to the default mark and says why",
        "the installer falls back silently, so a wrong icon would look deliberate"))
    results.append(check(
        (root / "android-sample" / "ORBIT-AdaptiveIcon.apk").exists(),
        "the adaptive-icon case has a real APK to be measured against",
        "no adaptive-icon APK in the tree, so that fallback is only described"))

    # 3d. no private key and no build droppings in the tree
    # A keystore here is a private key in a public repository: tools/ci/no-keystores.sh refuses a
    # build that carries one, and the first version of build/android-sample did carry one. The
    # signing key is now generated in the work directory and dies with it.
    # scanned where this lane puts files, not over the whole repository: rglob over every path
    # in the tree cost more than everything else in this gate put together, and a keystore can
    # only appear where something writes one.
    stray = []
    owned = [root / "android-sample", root / "live/includes.chroot/usr/lib",
             root / "live/includes.chroot/usr/local/bin", root / "live/hooks"]
    for base in owned:
        if not base.exists():
            continue
        for pattern in ("*.keystore", "*.jks", "*.pyc"):
            stray += [str(p.relative_to(root)) for p in base.rglob(pattern)]
        stray += [str(p.relative_to(root)) for p in base.rglob("__pycache__")]
    results.append(check(
        not stray,
        "the tree carries no keystore and no compiled python (the signing key is throwaway)",
        "the tree carries files that must not ship: %s" % stray[:5]))
    results.append(check(
        "$W/sample.keystore" in (root / "android-sample" / "build.sh").read_text(),
        "the sample APK is signed by a key generated in the work directory and deleted with it",
        "build.sh does not sign with a throwaway key"))

    # 4b. opening an APK installs it: the association is the feature
    desktop = chroot / "usr/share/applications/orion-android-installer.desktop"
    mime_xml = chroot / "usr/share/mime/packages/orion-android.xml"
    mimeapps = chroot / "etc/xdg/mimeapps.list"
    installer = chroot / "usr/local/bin/orion-android-installer"
    apkmod = chroot / "usr/lib/orion/android/apk.py"
    dt = desktop.read_text() if desktop.exists() else ""
    results.append(check(
        "MimeType=application/vnd.android.package-archive" in dt
        and "orion-android-installer" in dt,
        "an APK file is associated with the installer, so opening one installs it",
        "no desktop entry claims Android package files (%s)" % desktop))
    results.append(check(
        mime_xml.exists() and "application/vnd.android.package-archive" in mime_xml.read_text(),
        "the image defines the Android package MIME type itself",
        "the image does not define the Android package MIME type (%s)" % mime_xml))
    results.append(check(
        mimeapps.exists()
        and "application/vnd.android.package-archive=orion-android-installer.desktop"
        in mimeapps.read_text(),
        "opening an APK is the installer by default, not a zip viewer",
        "no default application is set for Android package files (%s)" % mimeapps))
    for path in (installer, apkmod):
        ok = path.exists()
        if ok:
            try:
                compile(path.read_text(), str(path), "exec")
            except SyntaxError:
                ok = False
        results.append(check(ok, "%s is present and parses" % path.name,
                             "%s is missing or does not parse" % path.name))
    results.append(check(
        "apkread" in cli.read_text() and "icon" in cli.read_text(),
        "the launcher tile takes its icon and name from the APK, not from the filename",
        "the installer writes a tile without reading the APK's own icon and name"))

    # 5. the two programs are there and are valid Python
    for path in (helper, cli):
        ok = path.exists()
        if ok:
            try:
                compile(path.read_text(), str(path), "exec")
            except SyntaxError as exc:
                ok = False
                detail = "syntax error: %s" % exc
        results.append(check(ok, "%s is present and parses" % path.name,
                             "%s is missing or does not parse" % path.name))

    # 6. the APK that the proof installs: real, launchable, and asking for nothing
    if not apk.exists():
        results.append((False, "the proof APK is missing (%s)" % apk))
    else:
        try:
            names = manifest_elements(apk)
        except Exception as exc:
            results.append((False, "the proof APK's manifest cannot be read: %s" % exc))
            names = []
        if names:
            perms = [n for n in names if n == "uses-permission"]
            results.append(check(not perms,
                                 "the proof APK declares no permission at all (read from its binary manifest)",
                                 "the proof APK declares %d permission(s): %s" % (len(perms), perms[:3])))
            results.append(check("uses-sdk" in names and "activity" in names,
                                 "the manifest parser read real elements (%d, incl. uses-sdk and activity)"
                                 % len(names),
                                 "the manifest parser found no uses-sdk/activity, so a zero-permission "
                                 "reading from it would mean nothing"))
            with zipfile.ZipFile(apk) as z:
                entries = set(z.namelist())
            results.append(check({"AndroidManifest.xml", "classes.dex"} <= entries,
                                 "the APK carries a manifest and compiled code",
                                 "the APK is missing AndroidManifest.xml or classes.dex"))
            src = (root / "android-sample" / "AndroidManifest.xml").read_text()
            # the element, not the word, and not inside a comment: the file explains in a
            # comment that it has no permission, and the first two versions of this check
            # failed on that comment instead of on the manifest.
            src_code = re.sub(r"<!--.*?-->", "", src, flags=re.S)
            has_perm = re.search(r"<uses-permission\b", src_code) is not None
            results.append(check(not has_perm,
                                 "the manifest source the APK is built from asks for nothing",
                                 "the manifest source carries a <uses-permission> element"))
    return results


def iso_checks(iso):
    """The same claims, read out of the built image. Needs squashfs-tools on this machine."""
    if shutil.which("unsquashfs") is None:
        return None, "unsquashfs is not installed, so the image cannot be opened here"
    tmp = tempfile.mkdtemp(prefix="orion-android-iso-")
    try:
        p = subprocess.run(["unsquashfs", "-o", "0", "-ll", str(iso)],
                           capture_output=True, text=True, timeout=900)
        if p.returncode != 0:
            # an ISO is a hybrid: try the squashfs inside the filesystem image
            return None, "cannot list the squashfs inside %s: %s" % (iso, (p.stderr or "")[:200])
        listing = p.stdout
        results = []
        results.append(check("binder_linux.ko" in listing,
                             "the image carries binder_linux.ko",
                             "the image carries no binder_linux.ko"))
        results.append(check("/usr/local/bin/orion-androidd" in listing,
                             "the image carries the root half of the runtime",
                             "the image carries no orion-androidd"))
        results.append(check("/usr/share/orion/android/VERSION" in listing,
                             "the image records which kernel and runtime it built (VERSION)",
                             "the image records nothing about its Android runtime"))
        results.append(check("/usr/bin/waydroid" in listing or "waydroid" in listing,
                             "the image carries waydroid",
                             "the image carries no waydroid"))
        results.append(check("/usr/bin/weston" in listing,
                             "the image carries the compositor the Android screen draws on",
                             "the image carries no compositor"))
        return results, ""
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------- self-test
def _swallow_compiler_error(root):
    """Rewrite the module build into the pipeline that hid a compiler error on 2026-12-18.

    Shape-independent on purpose: the defect is planted on whatever the build line looks like now,
    so this mutation cannot go quietly stale the way the check it exercises did.
    """
    hook = root / "live/hooks/live/0400-orion-android.hook.chroot"
    text = hook.read_text()
    new = re.sub(r'(?m)^.*make -C "/lib/modules/\$KREL/build".*$',
                 '  make -C "/lib/modules/$KREL/build" M="$WORK" modules 2>&1 | tee -a "$LOG"',
                 text)
    if new == text:
        raise AssertionError("no module build line to break - the hook changed shape again")
    hook.write_text(new)


def self_test():
    """Plant defects and require the check to fail on each one.

    A check that cannot trip is not a check: build/GATES.md asks for the unmutated copy to
    pass in the same run, and for every planted defect to be caught.
    """
    base = tree_checks()
    if not all(ok for ok, _ in base):
        print("SELFTEST FAIL: the unmutated tree does not pass, so nothing below proves anything")
        for ok, detail in base:
            if not ok:
                print("   not passing: %s" % detail)
        return 1
    print("selftest: unmutated tree passes (%d checks)" % len(base))

    hook = ROOT / "live/hooks/live/0400-orion-android.hook.chroot"
    defects = [
        ("the module is loaded without its devices option",
         lambda r: (r / "live/includes.chroot/etc/modprobe.d/binder_linux.conf")
         .write_text("# no options line here\n")),
        ("a compiler error is swallowed into a pass", _swallow_compiler_error),
        ("the hook takes the ISO down",
         lambda r: (r / "live/hooks/live/0400-orion-android.hook.chroot").write_text(
             (r / "live/hooks/live/0400-orion-android.hook.chroot").read_text()
             .replace("  exit 0\n}", "  exit 1\n}"))),
        ("a driver header is not required by name",
         lambda r: (r / "live/hooks/live/0400-orion-android.hook.chroot").write_text(
             (r / "live/hooks/live/0400-orion-android.hook.chroot").read_text()
             .replace("binder_internal.h binder_trace.h", "binder_internal.h"))),
        ("the APK loses its compiled code",
         lambda r: _rewrite_apk(r / "android-sample/ORION-Sample.apk", drop="classes.dex")),
        ("the APK gains a permission",
         lambda r: _rewrite_apk(r / "android-sample/ORION-Sample.apk", add_perm=True)),
        ("a keystore is committed again",
         lambda r: (r / "android-sample" / "leaked.keystore").write_text("private key")),
        ("the icon fallback stops saying why",
         lambda r: (r / "live/includes.chroot/usr/local/bin/orion-android").write_text(
             (r / "live/includes.chroot/usr/local/bin/orion-android").read_text()
             .replace('default icon: %s." % (label, icon_detail))', 'default mark." % (label, icon_detail))'))),
        ("the boot entries lose psi=1",
         lambda r: (r / "live/hooks/live/0420-orion-android-cmdline.hook.binary").write_text(
             (r / "live/hooks/live/0420-orion-android-cmdline.hook.binary").read_text()
             .replace('psi=1 ibt=off', 'ibt=off'))),
        ("opening an APK no longer installs it",
         lambda r: (r / "live/includes.chroot/etc/xdg/mimeapps.list").unlink()),
        ("the session is handed unrestricted root",
         lambda r: (r / "live/hooks/live/0400-orion-android.hook.chroot").write_text(
             (r / "live/hooks/live/0400-orion-android.hook.chroot").read_text()
             .replace("/usr/local/bin/orion-androidd run\nEOSU", "ALL\nEOSU"))),
    ]
    failures = 0
    for name, mutate in defects:
        tmp = Path(tempfile.mkdtemp(prefix="orion-android-defect-"))
        try:
            shutil.copytree(ROOT / "live", tmp / "live")
            # the whole sample directory: the gate reads build.sh and both fixtures, so a copy
            # that carried only the APK made every defect look caught for the wrong reason
            shutil.copytree(ROOT / "android-sample", tmp / "android-sample")
            mutate(tmp)
            results = tree_checks(tmp)
            bad = [d for ok, d in results if not ok]
            if bad:
                print("selftest: caught - %s" % name)
                print("          %s" % bad[0][:120])
            else:
                print("SELFTEST FAIL: not caught - %s" % name)
                failures += 1
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    return 0 if failures == 0 else 1


def _rewrite_apk(path, drop=None, add_perm=False):
    """Rewrite the APK in place: drop an entry, or add a uses-permission element.

    The permission case edits the compiled manifest's string pool rather than the source, so
    the check is exercised on the kind of file that ships.
    """
    with zipfile.ZipFile(path) as z:
        items = [(i, z.read(i.filename)) for i in z.infolist()]
    if add_perm:
        # a start-element chunk for <uses-permission>, appended after the string pool
        data = bytearray(dict((i.filename, d) for i, d in items)["AndroidManifest.xml"])
        strings = _pool_strings(bytes(data), 8)
        strings.append("uses-permission")
        # rebuild the pool with the extra string, then append one START_ELEMENT naming it
        pool_off = 8
        hsize = struct.unpack_from("<H", data, pool_off + 2)[0]
        pool_size = struct.unpack_from("<I", data, pool_off + 4)[0]
        old_pool = bytes(data[pool_off:pool_off + pool_size])
        old_strings = _pool_strings(bytes(data), pool_off)
        new_pool = _build_pool(old_strings + ["uses-permission"])
        elem = bytearray(36)
        struct.pack_into("<HHI", elem, 0, 0x0102, 16, 36)
        struct.pack_into("<I", elem, 8, 1)                 # lineNumber
        struct.pack_into("<I", elem, 12, 0xFFFFFFFF)       # comment
        struct.pack_into("<I", elem, 16, 0xFFFFFFFF)       # namespace
        struct.pack_into("<I", elem, 20, len(old_strings))  # name: "uses-permission"
        struct.pack_into("<HHHHHH", elem, 24, 20, 20, 0, 0, 0, 0)
        head = bytearray(data[:8])
        total = 8 + len(new_pool) + len(elem)
        struct.pack_into("<I", head, 4, total)
        new = bytes(head) + new_pool + bytes(elem)
        items = [(i, new if i.filename == "AndroidManifest.xml" else d) for i, d in items]
    with zipfile.ZipFile(path, "w") as z:
        for info, blob in items:
            if drop and info.filename == drop:
                continue
            z.writestr(info, blob)


def _build_pool(strings):
    """A UTF-16 ResStringPool chunk holding `strings`."""
    count = len(strings)
    offsets = []
    body = bytearray()
    for s in strings:
        offsets.append(len(body))
        enc = s.encode("utf-16-le")
        body += struct.pack("<H", len(s)) + enc + b"\x00\x00"
    while len(body) % 4:
        body += b"\x00"
    hsize = 28
    strings_start = hsize + 4 * count
    size = strings_start + len(body)
    out = bytearray(size)
    struct.pack_into("<HHI", out, 0, 0x0001, hsize, size)
    struct.pack_into("<IIIII", out, 8, count, 0, 0, strings_start, 0)
    for i, o in enumerate(offsets):
        struct.pack_into("<I", out, hsize + 4 * i, o)
    out[strings_start:] = body
    return bytes(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--iso", help="also read the claims out of a built ISO")
    ap.add_argument("--self-test", action="store_true", help="plant defects and require a failure")
    args = ap.parse_args()

    if args.self_test:
        return self_test()

    results = tree_checks()
    rc = 0
    for ok, detail in results:
        print("%s %s" % ("PASS" if ok else "FAIL", detail))
        if not ok:
            rc = 1
    if args.iso:
        iso_results, why = iso_checks(args.iso)
        if iso_results is None:
            print("UNMEASURED the image: %s" % why)
            print("This is not a pass: nothing is known about the ISO from this run.")
            return 3 if rc == 0 else rc
        for ok, detail in iso_results:
            print("%s %s" % ("PASS" if ok else "FAIL", detail))
            if not ok:
                rc = 1
    print("RESULT: %d checks, %s" % (len(results), "all passed" if rc == 0 else "failures above"))
    return rc


if __name__ == "__main__":
    sys.exit(main())
