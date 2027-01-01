#!/usr/bin/env python3
"""The two re-anchored proof checks can still go red, and the cut check can too.

Why this file exists. Both checks in build/check-proof-publication.py that guard the screen row were
anchored on a sentence - "no window within %ds (this row does not judge" and "this row does not judge"
- and both reported a rewording as a defect while the row they guard grew a new way to state the boot
fact. Re-anchoring them on the property fixes the blindness but repeats the trap one level up unless
something makes them fail: a check nothing can violate passes for ever and reads like coverage.

So each check is driven on a tree where the property is broken, and the real tree is required to pass
the same checks. A mutation that changes nothing is a failure, not a pass.

    python3 build/tests/proof-gate-can-fail.py
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

# Everything build/check-proof-publication.py reads. A path it cannot find reads as "", which fails
# other checks - this fixture only speaks about the three it names.
FILES = [
    "build/check-proof-publication.py",
    "build/write-proof-verdict.py",
    "build/android-proof.sh",
    "build/vm-state.py",
    "build/ANDROID.md",
    "build/live/includes.chroot/usr/local/bin/orion-android",
    "build/live/includes.chroot/usr/local/bin/orion-androidd",
    "build/live/hooks/live/0400-orion-android.hook.chroot",
    "tools/ci/phase.sh",
    "tools/ci/disc-build-flags.sh",
    ".github/workflows/build-iso.yml",
]

CHECKS = {
    "deadline": "a screen deadline that expires",
    "bootfact": "the screen row states what it saw",
    "caps": "every capture in front of a claim is uncut",
}


def tree():
    d = tempfile.mkdtemp()
    for rel in FILES:
        src = os.path.join(ROOT, rel)
        dst = os.path.join(d, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)
    return d


def edit(path, old, new):
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    if old not in text:
        return False
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text.replace(old, new, 1))
    return True


def failing(d):
    out = subprocess.run([sys.executable, os.path.join(d, "build", "check-proof-publication.py"),
                          "--root", d], capture_output=True, text=True).stdout
    return [line for line in out.splitlines() if line.strip().startswith("FAIL")]


def names(lines):
    hit = set()
    for line in lines:
        for key, phrase in CHECKS.items():
            if phrase in line:
                hit.add(key)
    return hit


def main():
    fails = 0

    def ok(msg):
        print("PASS %s" % msg)

    def bad(msg):
        nonlocal fails
        fails += 1
        print("FAIL %s" % msg)

    d = tree()
    got = names(failing(d))
    for key in CHECKS:
        if key in got:
            bad("the real tree fails %s, so this fixture cannot tell a mutation from the tree" % CHECKS[key])
    if not got:
        ok("the real tree passes all three checks")

    cases = [
        ("deadline", "build/live/includes.chroot/usr/local/bin/orion-android",
         "waited = int(time.time() - started)", "waited = 12",
         "a deadline that prints a constant instead of the time it measured"),
        ("bootfact", "build/live/includes.chroot/usr/local/bin/orion-android",
         "this row \"\n                   \"never saw boot_completed=1", "Android never reported boot_completed=1",
         "a screen row that states what Android reported"),
        ("caps", "build/android-proof.sh",
         None, '\n_qx="$(echo hi | cut -c1-5)"\n',
         "a capture that cuts without declaring how much it dropped"),
    ]
    for key, rel, old, new, what in cases:
        d = tree()
        target = os.path.join(d, rel)
        if old is None:
            # Appending needs no anchor, and the line is the defect itself: a capture that cuts.
            with open(target, "a", encoding="utf-8") as fh:
                fh.write(new)
            applied = True
        else:
            applied = edit(target, old, new)
        if not applied:
            bad("the mutation for %s matched nothing, so this case proves nothing" % what)
            shutil.rmtree(d, ignore_errors=True)
            continue
        got = names(failing(d))
        if key in got:
            ok("%s -> refused" % what)
        else:
            bad("%s -> the check passed a tree that breaks it" % what)
        shutil.rmtree(d, ignore_errors=True)

    if fails:
        print("FAILED: %d check(s). The gate cannot be shown to fail." % fails)
        return 1
    print("PASS: each of the three proof checks is refused when its property is broken, and the real "
          "tree passes all three")
    return 0


if __name__ == "__main__":
    sys.exit(main())
