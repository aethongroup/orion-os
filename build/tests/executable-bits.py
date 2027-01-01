#!/usr/bin/env python3
"""The two things a person runs by hand are committed executable, and stay that way.

Why this file exists. 2027-01-01: a patch was applied by a lane whose checkout had core.fileMode
off, so its tree reported build/android-proof.sh and 0400-orion-android.hook.chroot as 644 while the
committed blobs were 755. It warned, applied, and nothing broke - because no automation needs the bit:
the workflow calls `bash build/android-proof.sh`, and build/build.sh runs
`chmod +x config/hooks/live/*.hook.chroot` on its copies before live-build sees them. What the bit is
for is the line in build/ANDROID.md that says `build/android-proof.sh output/orbit-os-0.9-amd64.iso`,
and for a person running a hook in the tree by hand. That is a small thing that is easy to lose
silently, and a mode is exactly the kind of fact a diff review does not read.

Later the same day the bit was lost where it is not small at all, and this fixture did not look
there. Commit 89da2715 committed build/live/includes.chroot/usr/local/bin/orion-android and
orion-androidd as 100755 -> 100644. Those two files ARE the Android runtime's user half and root
half on the image: nothing rewrites their mode on the way in, live-build copies the includes tree as
it stands. Run 53171373282 booted a disc built from that commit and every Android row died on it -
`-bash: /usr/local/bin/orion-android: Permission denied` (exit 126), and
`sudo: orion-androidd: command not found`, because sudo only resolves a file it may execute. Two
faults that read like a typo in a name and a broken launcher, one cause: a mode.

The same directory shipped two more 644 commands at the time - orion-diskcheck, run from .xinitrc,
and orion-shell-console, a systemd ExecStart - so the watch below is the whole directory, not a list
that someone has to remember to extend.

    python3 build/tests/executable-bits.py
    python3 build/tests/executable-bits.py --self-test
"""
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

FIXED = ["build/android-proof.sh", "build/build.sh"]
HOOKS_DIR = "build/live/hooks/live"
# Directories on the image that mean "these are commands". Everything a file in here needs to run is
# the bit itself: the desktop calls it by absolute path, systemd runs it, sudo resolves it. A 644 here
# is not a lost nicety, it is a broken command, and run 53171373282 measured exactly that.
BIN_DIRS = ["build/live/includes.chroot/usr/local/bin",
            "build/live/includes.chroot/usr/bin"]


def watched(root):
    """The files whose executable bit is a promise to a person, not to a runner."""
    paths = list(FIXED)
    hooks = os.path.join(root, HOOKS_DIR)
    if os.path.isdir(hooks):
        for name in sorted(os.listdir(hooks)):
            if name.endswith(".hook.chroot") or name.endswith(".hook.binary"):
                paths.append(os.path.join(HOOKS_DIR, name))
    for d in BIN_DIRS:
        full = os.path.join(root, d)
        if not os.path.isdir(full):
            continue
        for name in sorted(os.listdir(full)):
            if name.startswith("."):
                continue
            if os.path.isfile(os.path.join(full, name)):
                paths.append(os.path.join(d, name))
    return paths


def modes_from_git(root, paths):
    """The COMMITTED mode, which is the one that travels. None when git cannot answer."""
    out = subprocess.run(["git", "-C", root, "ls-files", "-s", "--"] + paths,
                         capture_output=True, text=True)
    if out.returncode != 0:
        return None
    modes = {}
    for line in out.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 4:
            modes[parts[3]] = parts[0]
    return modes or None


def modes_from_stat(root, paths):
    """The mode on disk, for a tree that is not a git checkout."""
    modes = {}
    for rel in paths:
        full = os.path.join(root, rel)
        if not os.path.exists(full):
            continue
        modes[rel] = "100755" if os.access(full, os.X_OK) else "100644"
    return modes


def check(modes):
    return ["%s is %s" % (rel, mode) for rel, mode in sorted(modes.items()) if mode != "100755"]


def main(argv):
    if "--self-test" in argv[1:]:
        return self_test()
    paths = watched(ROOT)
    modes = modes_from_git(ROOT, paths)
    source = "the index"
    if modes is None:
        modes = modes_from_stat(ROOT, paths)
        source = "the filesystem (no git here)"
    fails = check(modes)
    for f in fails:
        print("FAIL: %s - a person running it by hand gets 'Permission denied', and nothing in CI "
              "would notice" % f)
    if fails:
        return 1
    print("PASS: %d file(s) that are run by hand are committed executable, read from %s"
          % (len(modes), source))
    return 0


def self_test():
    fails = 0

    def ok(msg):
        print("PASS %s" % msg)

    def bad(msg):
        nonlocal fails
        fails += 1
        print("FAIL %s" % msg)

    paths = watched(ROOT)
    modes = modes_from_git(ROOT, paths)
    if modes is None:
        bad("git could not report the index, so this fixture cannot see the mode that travels")
        return 1
    if check(modes):
        bad("the real tree already fails: %s" % check(modes)[0])
        return 1
    ok("the real tree carries the bit on all %d file(s)" % len(modes))

    # The failing side, on the same function the real run uses.
    for rel in ("build/android-proof.sh", os.path.join(HOOKS_DIR, "0400-orion-android.hook.chroot"),
                os.path.join(BIN_DIRS[0], "orion-android"),
                os.path.join(BIN_DIRS[0], "orion-androidd")):
        if rel not in modes:
            bad("%s is not in the watched list, so a mutation of it would prove nothing" % rel)
            continue
        mutated = dict(modes)
        mutated[rel] = "100644"
        if check(mutated):
            ok("%s committed 100644 -> refused" % rel)
        else:
            bad("%s committed 100644 -> passed, so this check cannot fail" % rel)

    # The directory that broke run 53171373282 has to be IN the watch, not merely correct today.
    watched_bin = [p for p in modes if p.startswith(BIN_DIRS[0] + os.sep)]
    if not watched_bin:
        bad("nothing under %s is watched, so the directory that broke the Android rows is unguarded"
            % BIN_DIRS[0])
    else:
        ok("%d command(s) under %s are watched" % (len(watched_bin), BIN_DIRS[0]))

    # And through the fallback path, on a real file, for a tree with no git.
    d = tempfile.mkdtemp()
    try:
        target = os.path.join(d, "android-proof.sh")
        shutil.copyfile(os.path.join(ROOT, "build", "android-proof.sh"), target)
        os.chmod(target, 0o644)
        got = check(modes_from_stat(d, ["android-proof.sh"]))
        if got:
            ok("a 644 file on disk -> refused without git too")
        else:
            bad("a 644 file on disk -> passed without git, so the fallback cannot fail")
    finally:
        shutil.rmtree(d, ignore_errors=True)

    if fails:
        print("FAILED: %d check(s)." % fails)
        return 1
    print("PASS: a non-executable proof, hook or command is refused, through the index and through "
          "the filesystem, and the real tree carries the bit")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
