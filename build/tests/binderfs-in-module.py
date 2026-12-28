#!/usr/bin/env python3
"""The binder module we build carries binderfs, and the line that deleted it cannot come back.

Why this file exists. build/live/hooks/live/0400-orion-android.hook.chroot unpacks drivers/android
from linux-source and builds binder_linux.ko out of tree against the installed kernel's headers,
because Debian's kernel ships no binderfs. Until 2026-12-28 it also ran

    rm -f "$WORK/binderfs.c"   # binderfs is a second way to expose binder; the device way is used

and the comment was wrong. Run 52247389390 measured the consequence from the other end: the module
loaded and exposed /dev/binder (android-binder, proven), and the binderfs mount failed with rc 32,
so Waydroid could not make its own per-container nodes. The device nodes are enough to load the
driver and not enough to host a container.

So this checks the four things that together mean "the module carries binderfs", against the hook
itself, and its own failing side first: each check is driven on a mutated copy that must fail. A
check that cannot fail is not a check, and the edit that caused this was a single deletion with a
plausible comment - the kind of thing a green tick never catches.

    python3 build/tests/binderfs-in-module.py
    python3 build/tests/binderfs-in-module.py --self-test
"""
import os
import re
import sys
import tempfile

HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                    "..", "live/hooks/live/0400-orion-android.hook.chroot")


def check(text):
    """Every way this capability can be deleted quietly. Returns a list of failures."""
    fails = []
    if re.search(r'^\s*rm\s+-f\s+"?\$WORK/binderfs\.c"?', text, re.M):
        fails.append('the hook deletes binderfs.c again ("rm -f $WORK/binderfs.c") - that one line is '
                     'what made the binderfs mount fail with rc 32')
    m = re.search(r'^binder_linux-y\s*:=\s*(.+)$', text, re.M)
    if not m:
        fails.append("the hook has no binder_linux-y line, so the module's objects are not declared here")
    elif "binderfs.o" not in m.group(1).split():
        fails.append("binder_linux-y is %r and does not carry binderfs.o, so the filesystem is not in "
                     "the module even if its source is kept" % m.group(1).strip())
    if not re.search(r'^\s*ccflags-y\s*\+=\s*-DCONFIG_ANDROID_BINDERFS=1\s*$', text, re.M):
        fails.append("the hook does not set -DCONFIG_ANDROID_BINDERFS=1, and out of tree that define is "
                     "the only thing that makes binderfs.c compile into the module")
    m = re.search(r'^for need in ([^;]+); do', text, re.M)
    if not m:
        fails.append("the hook has no 'for need in ...' list, so a missing source file is not named")
    elif "binderfs.c" not in m.group(1).split():
        fails.append("the required-source list %r does not name binderfs.c, so a source tree without it "
                     "would build a module that silently has no binderfs" % m.group(1).strip())
    return fails


def self_test():
    """Drive every check on a mutated copy, and require each one to fail."""
    cases = []
    with open(HOOK, encoding="utf-8") as fh:
        good = fh.read()
    if check(good):
        print("FAIL the real hook does not pass its own check: %s" % check(good))
        return 1
    print("PASS the hook as it stands carries binderfs")
    mutations = [
        ("the deletion line comes back", lambda t: t.replace(
            "for need in binder.c", 'rm -f "$WORK/binderfs.c"\nfor need in binder.c', 1)),
        ("binderfs.o drops out of the module", lambda t: re.sub(
            r"(binder_linux-y\s*:=\s*)binder\.o binder_alloc\.o binderfs\.o", r"\1binder.o binder_alloc.o", t, count=1)),
        ("the define is dropped", lambda t: t.replace("-DCONFIG_ANDROID_BINDERFS=1", "", 1)),
        ("binderfs.c leaves the required list", lambda t: re.sub(
            r"(for need in [^;]*?)\s+binderfs\.c", r"\1", t, count=1)),
    ]
    for name, mutate in mutations:
        bad = mutate(good)
        if bad == good:
            print("FAIL the mutation %r changed nothing, so this case proves nothing" % name)
            return 1
        got = check(bad)
        if got:
            print("PASS %s -> refused: %s" % (name, got[0][:110]))
        else:
            print("FAIL %s -> the check passed a hook that has no binderfs" % name)
            return 1
    print("PASS: every way of removing binderfs from the module is refused")
    return 0


def main(argv):
    if "--self-test" in argv[1:]:
        return self_test()
    with open(HOOK, encoding="utf-8") as fh:
        text = fh.read()
    fails = check(text)
    for f in fails:
        print("FAIL: %s" % f)
    if fails:
        return 1
    print("PASS: the module we build carries binderfs - the source is kept, compiled in, defined, and "
          "required; Waydroid has the filesystem it makes its nodes from")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
