#!/usr/bin/env python3
"""Fail when a file a person reads names a product other than the one brand.env declares.

brand.env says the product name is one edit, and make-brand.py regenerates the boot menu, the
installer's branding and the boot splash from it. That covers the files make-brand.py writes. It
does not cover the files a person reads that nothing generates - the stick's autorun.inf, the
README on the desktop, the installer's own slide - nor the checks that read those names.

On 2026-12-18 the product was renamed ORBIT and four of those were left behind: the ISO carried
ORBIT.ico, ORBIT.html and "Start ORBIT.cmd" while this build's own stick check asked 7z for
ORION.ico and ORION.html, so run 50346410570 failed Inspect ISO on the check rather than on the
image; the desktop README told the person to press a button named "Install ORION"; the installer's
slide read "ORION OS Preview". Each was found by reading a log afterwards, not by looking.

So this looks. It takes the name from brand.env and asks every file that carries the name, in the
place a person reads it, whether it still agrees.

Exit: 0 every one agrees, 1 one does not and the message says which and what it says.
  check-brand.py
"""
import os
import re
import shlex
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CHROOT = os.path.join(ROOT, "build", "live", "includes.chroot")
BINARY = os.path.join(ROOT, "build", "live", "includes.binary")


def main():
    env = os.path.join(CHROOT, "usr", "share", "orion", "brand", "brand.env")
    m = re.search(r'(?m)^PRODUCT_NAME="([^"]+)"', open(env, encoding="utf-8").read())
    if not m:
        print("FAIL: brand.env has no PRODUCT_NAME, so there is no name to check")
        return 1
    name = m.group(1)
    bad = []

    def ok(msg):
        print("brand: %s" % msg)

    def no(msg):
        bad.append(msg)
        print("FAIL: %s" % msg)

    # The stick, as Windows sees it: the file the person double-clicks, the page it opens, the
    # icon the drive shows, and the autorun.inf that gives the drive its label.
    stick = ["autorun.inf", "%s.ico" % name, "%s.html" % name, "Start %s.cmd" % name]
    for f in stick:
        if os.path.isfile(os.path.join(BINARY, f)):
            ok("the stick carries %s" % f)
        else:
            no("the stick does not carry %s; a person who plugs it into Windows gets no menu" % f)
    auto = os.path.join(BINARY, "autorun.inf")
    if os.path.isfile(auto):
        s = open(auto, encoding="utf-8", errors="replace").read()
        for key, want in (("label", name), ("icon", "%s.ico" % name),
                          ("open", "Start %s.cmd" % name)):
            mm = re.search(r"(?m)^%s=(.*)$" % key, s)
            got = mm.group(1).strip() if mm else None
            if got == want:
                ok("autorun.inf %s=%s" % (key, want))
            else:
                no("autorun.inf %s=%r, but the product name is %r" % (key, got, want))

    # The README on the desktop: its name is the first thing read, and its first line repeats it.
    skel = os.path.join(CHROOT, "etc", "skel")
    readmes = sorted(f for f in os.listdir(skel) if f.endswith("-README.txt")) \
        if os.path.isdir(skel) else []
    want_readme = "%s-README.txt" % name
    if readmes == [want_readme]:
        first = open(os.path.join(skel, want_readme), encoding="utf-8").readline().strip()
        if first.startswith(name):
            ok("%s opens with the product name" % want_readme)
        else:
            no("%s opens with %r, but the product name is %r" % (want_readme, first[:70], name))
    else:
        no("etc/skel carries %s, expected exactly %s"
           % (", ".join(readmes) or "no *-README.txt", want_readme))

    # The installer's own slide, which is shown while the disk is being erased.
    qml = os.path.join(CHROOT, "etc", "calamares", "branding", "orion", "show.qml")
    if os.path.isfile(qml):
        mm = re.search(r'text:\s*"([^"]*)"',
                       open(qml, encoding="utf-8", errors="replace").read())
        got = mm.group(1) if mm else ""
        if got.startswith(name):
            ok("the installer's slide reads %r" % got)
        else:
            no("the installer's slide reads %r, but the product name is %r" % (got, name))

    # The image itself, which is the name most people will ever type. It is asked of the one place
    # the name lives, build/iso-name.sh, which derives it from brand.env's VERSION - not grepped out
    # of build/build.sh. build.sh's own output is live-image-amd64.hybrid.iso, an intermediate no
    # person ever sees or types, so the old probe failed a tree whose downloaded file was named
    # correctly, and the only way to satisfy it was to spell a name into a script that must not.
    iso = subprocess.run(["sh", os.path.join(ROOT, "build", "iso-name.sh")],
                         capture_output=True, text=True, timeout=60)
    named = iso.stdout.strip()
    if iso.returncode != 0 or not named:
        no("build/iso-name.sh could not name the image, so the name a person downloads is "
           "unmeasured: %s" % (iso.stderr.strip()[:200] or "it printed nothing"))
    elif named.lower().startswith("%s-os-" % name.lower()):
        ok("the file a person downloads is %s" % named)
    else:
        no("the file a person downloads is %s, which does not carry the product name %s"
           % (named, name))

    # And the check that reads the stick's names, because that is the one that broke: it was
    # looking for the previous product's files and failed a good image forty minutes in.
    wf = os.path.join(ROOT, ".github", "workflows", "build-iso.yml")
    s = open(wf, encoding="utf-8", errors="replace").read()
    anchor = s.find("what the stick carries at its root")
    mm = re.search(r"for f in ([^;]+); do", s[anchor:]) if anchor >= 0 else None
    if not mm:
        no("build-iso.yml has no stick list this check can read")
    else:
        names = shlex.split(mm.group(1))
        if names == stick:
            ok("build-iso.yml looks for %s" % ", ".join(stick))
        else:
            no("build-iso.yml looks for %s; the stick carries %s"
               % (", ".join(names), ", ".join(stick)))

    if bad:
        print("FAIL: %d file(s) a person reads do not carry the name brand.env declares (%s)"
              % (len(bad), name))
        return 1
    print("brand: every file a person reads carries %s" % name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
