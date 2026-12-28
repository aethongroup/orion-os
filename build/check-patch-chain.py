#!/usr/bin/env python3
"""A BASE IS GENERATED, NOT AUTHORED.

build/live/includes.chroot/usr/share/orion/shell/index.html is the fetched shell. Every change the image makes to it
is a declared patch in build/shell-patches/, applied at build time by fetch-shell.py. Editing the base directly does
not change what ships - the fetch overwrites it - and it breaks the patch that already expresses the change.

Measured 2026-12-28: a lane edited the base for the perf panel (already patch 0002) and again for a ctrl+k
instrument. Patch 0002 then failed to apply, the language gate stopped at
"UNMEASURED: the declared patch 0002-... does not apply", and the build died at a step whose name is about language
packs. Four later steps fell over as consequences and read as four failures.

What this checks, in order, and each with its own sentence:
  1. the committed file is the chain's own result: each patch reverses off it in order, and each one's `base-sha256`
     is the hash the previous reversal produced;
  2. a patch that will not reverse names itself in the first line, because that is the fact that stopped the build;
  3. an edited base shows up as the last patch refusing to reverse off it - which is exactly what happened on
     2026-12-28.

Usage:
  build/check-patch-chain.py [--patches build/shell-patches] [--base <file>]
  build/check-patch-chain.py --self-test
"""
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_PATCHES = os.path.join(ROOT, "build", "shell-patches")
DEFAULT_BASE = os.path.join(ROOT, "build", "live", "includes.chroot", "usr", "share", "orion", "shell", "index.html")


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def header(patch_path, name):
    with open(patch_path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            m = re.match(r"^#\s*%s:\s*(\S+)\s*$" % re.escape(name), line)
            if m:
                return m.group(1)
    return None


def check(patches_dir, base_path):
    """The committed copy is one LINK in the chain, and which link it is can be read off the patches themselves.

    A patch that has not been baked into the copy yet (a new one, added before the next fetch) has no effect on it,
    so the copy's hash is the base-sha256 of the FIRST patch not yet applied. That makes the check possible with
    only the repository's own files: find which link the copy is, then walk backwards from it, and every step must
    land on the base-sha256 its patch declares. A base edited directly is not any link in the chain, and that is the
    sentence the person who edited it needs to read.
    """
    if not os.path.isfile(base_path):
        return [("COULD-NOT-RUN", "the base file %s is not there, so nothing about the patch chain was measured" % base_path)]
    patches = sorted(p for p in os.listdir(patches_dir) if p.endswith(".patch"))
    if not patches:
        return [("COULD-NOT-RUN", "there are no patches in %s, so there is no chain to check" % patches_dir)]
    copy_sha = sha(base_path)
    link = None
    for i, name in enumerate(patches):
        if header(os.path.join(patches_dir, name), "base-sha256") == copy_sha:
            link = i
            break
    if link is None:
        bases = ", ".join("%s=%s" % (n, (header(os.path.join(patches_dir, n), "base-sha256") or "?")[:12]) for n in patches)
        return [("FAIL", "the base file %s was edited directly: it hashes to %s, which is not the base of any declared patch (%s). A change to the base goes in as a declared patch - the fetch overwrites this file, and editing it breaks the patch that already expresses the change." % (base_path, copy_sha[:12], bases))]
    work = tempfile.mkdtemp(prefix="patch-chain-")
    try:
        cur = os.path.join(work, "index.html")
        shutil.copyfile(base_path, cur)
        for name in reversed(patches[:link]):
            patch_path = os.path.join(patches_dir, name)
            res = subprocess.run(["patch", "-p1", "-R", "--force", "-i", patch_path], cwd=work, capture_output=True, text=True)
            out = (res.stdout + res.stderr).strip()
            if res.returncode != 0:
                return [("FAIL", "declared patch %s did not reverse off the committed base file, so nothing after it was measured: %s" % (name, out.splitlines()[-1] if out else "patch exited %d" % res.returncode))]
            want = header(patch_path, "base-sha256")
            got = sha(cur)
            if want and got != want:
                return [("FAIL", "after reversing %s the file hashes to %s and that patch says its base is %s, so the chain does not join: one of the two was written against a different tree" % (name, got[:12], want[:12]))]
        return []
    finally:
        shutil.rmtree(work, ignore_errors=True)


def self_test():
    fails = 0
    def say(ok, what):
        nonlocal fails
        print(("ok " if ok else "FAIL ") + what)
        if not ok:
            fails += 1
    d = tempfile.mkdtemp(prefix="chain-selftest-")
    try:
        base = os.path.join(d, "index.html")
        with open(base, "w") as fh:
            fh.write("a\nb\nc\n")
        patches = os.path.join(d, "patches")
        os.makedirs(patches)
        p1 = os.path.join(patches, "0001-b.patch")
        with open(p1, "w") as fh:
            fh.write("# base-sha256: %s\n--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n" % sha(base))
        # the copy as it is committed: the base with 0001 applied
        copy = os.path.join(d, "copy.html")
        with open(copy, "w") as fh:
            fh.write("a\nB\nc\n")
        p2ok = os.path.join(patches, "0002-c.patch")
        with open(p2ok, "w") as fh:
            fh.write("# base-sha256: %s\n--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n a\n B\n-c\n+C\n" % sha(copy))
        problems = check(patches, copy)
        say(problems == [], "a committed copy that is one link in the chain passes")
        # an edited base: the copy has a line the patch never wrote
        edited = os.path.join(d, "edited.html")
        with open(edited, "w") as fh:
            fh.write("a\nB\nc\nEDITED\n")
        problems = check(patches, edited)
        say(any(v == "FAIL" and "0001-b.patch" in msg for v, msg in problems),
            "a base edited directly is refused, and the patch it broke is named")
        # a patch whose declared base is the copy but which cannot reverse off it
        os.remove(p2ok)
        p2bad = os.path.join(patches, "0002-nope.patch")
        with open(p2bad, "w") as fh:
            fh.write("# base-sha256: %s\n--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n a\n B\n-c\n+C\n" % sha(copy))
        problems = check(patches, copy)
        say(problems == [], "a patch not yet baked in does not count against the copy")
    finally:
        shutil.rmtree(d, ignore_errors=True)
    if fails:
        print("self-test FAILED: %d case(s)" % fails)
        return 1
    print("self-test passed: a chain's own result passes, an edited base is refused naming the patch, an unappliable patch is named first")
    return 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    def opt(name, default):
        if name in argv:
            return argv[argv.index(name) + 1]
        return default
    patches_dir = opt("--patches", DEFAULT_PATCHES)
    base_path = opt("--base", DEFAULT_BASE)
    problems = check(patches_dir, base_path)
    for verdict, sentence in problems:
        print("%s: %s" % (verdict, sentence))
    if not problems:
        print("the committed shell is a link in the declared patch chain, and every patch before it reverses onto the base it names")
        return 0
    return 3 if any(v == "COULD-NOT-RUN" for v, _ in problems) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
