#!/usr/bin/env python3
"""The udeb prune is a hook that can fail a build, so it is tested on fixtures, not on a build.

The first version of this hook demanded a kernel-image udeb for the generation the installer's
initrd runs. Real discs do not always have one: live-build downloads the index's generation
while the initrd comes from the live system's kernel, so the two can differ, and the hook then
refused a disc that was exactly as Debian ships it. It failed the first build it ran in.

What has to hold, and what this checks:

  - a generation that is not the installer's loses its modules
  - the last kernel-image udeb on the disc is never removed, and the hook says so
  - an index that names a file the disc does not have fails the build
  - a disc that is already all one generation is left alone

    python3 build/check-prune-udebs.py
"""
import gzip
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.join(HERE, "live/hooks/live/0300-orion-prune-udebs.hook.binary")

DIR = "dists/bookworm/main/debian-installer/binary-amd64"
POOL = "pool-udeb/main/linux"


def stanza(name, path):
    return "Package: %s\nVersion: 1\nFilename: %s\nSize: 4\n\n" % (name, path)


def make(root, udebs, initrd_kernel, extra_index_rows=()):
    """udebs: list of file names. Each gets a real file and an index row."""
    os.makedirs(os.path.join(root, "binary/isolinux"))
    os.makedirs(os.path.join(root, "binary", DIR))
    os.makedirs(os.path.join(root, "binary", POOL))
    os.makedirs(os.path.join(root, "binary/install"))
    rows = []
    for name in udebs:
        rel = "%s/%s" % (POOL, name)
        with open(os.path.join(root, "binary", rel), "wb") as fh:
            fh.write(b"\0" * 4)
        rows.append(stanza(name.split("_", 1)[0], rel))
    rows.extend(extra_index_rows)
    body = "".join(rows)
    with open(os.path.join(root, "binary", DIR, "Packages"), "w") as fh:
        fh.write(body)
    with gzip.open(os.path.join(root, "binary", DIR, "Packages.gz"), "wb") as fh:
        fh.write(body.encode())
    with gzip.open(os.path.join(root, "binary/install/initrd.gz"), "wb") as fh:
        fh.write(b"kernel-image-%s-amd64-di" % initrd_kernel.encode())


def run(root):
    env = dict(os.environ)
    env.pop("ORION_KEEP_KERNEL", None)
    p = subprocess.run(["sh", HOOK], cwd=root, capture_output=True, text=True, timeout=120, env=env)
    return p.returncode, p.stdout + p.stderr


def alive(root, name):
    return os.path.isfile(os.path.join(root, "binary", POOL, name))


def main():
    bad = []

    def want(cond, what):
        print(("  ok   " if cond else "  FAIL ") + what)
        if not cond:
            bad.append(what)

    # A: the disc carries the other generation's kernel-image, as the real build did
    root = tempfile.mkdtemp(prefix="prune-a-")
    make(root, ["kernel-image-6.1.0-47-amd64-di_1_amd64.udeb",
                "nic-modules-6.1.0-47-amd64-di_1_amd64.udeb",
                "squashfs-modules-6.1.0-50-amd64-di_1_amd64.udeb"], "6.1.0-50")
    rc, out = run(root)
    want(rc == 0, "A: a disc whose kernel-image is a different generation still passes")
    want(not alive(root, "nic-modules-6.1.0-47-amd64-di_1_amd64.udeb"),
         "A: the other generation's modules are removed")
    want(alive(root, "squashfs-modules-6.1.0-50-amd64-di_1_amd64.udeb"),
         "A: the installer's own generation is kept")
    want(alive(root, "kernel-image-6.1.0-47-amd64-di_1_amd64.udeb"),
         "A: the last kernel-image is never removed")
    want("kept %s" % POOL in out and "last kernel-image" in out,
         "A: the hook says out loud that it spared it")
    shutil.rmtree(root, ignore_errors=True)

    # B: the disc carries the installer's generation, so nothing needs sparing
    root = tempfile.mkdtemp(prefix="prune-b-")
    make(root, ["kernel-image-6.1.0-50-amd64-di_1_amd64.udeb",
                "nic-modules-6.1.0-47-amd64-di_1_amd64.udeb",
                "squashfs-modules-6.1.0-50-amd64-di_1_amd64.udeb"], "6.1.0-50")
    rc, out = run(root)
    want(rc == 0, "B: the matching generation passes")
    want(alive(root, "kernel-image-6.1.0-50-amd64-di_1_amd64.udeb"), "B: its kernel-image survives")
    want(not alive(root, "nic-modules-6.1.0-47-amd64-di_1_amd64.udeb"), "B: the old modules go")
    shutil.rmtree(root, ignore_errors=True)

    # C: the index names something the disc does not have - the one thing that must fail
    root = tempfile.mkdtemp(prefix="prune-c-")
    make(root, ["squashfs-modules-6.1.0-50-amd64-di_1_amd64.udeb"], "6.1.0-50",
         extra_index_rows=[stanza("ghost-udeb", POOL + "/ghost-udeb_1_amd64.udeb")])
    rc, out = run(root)
    want(rc == 1, "C: an index naming a missing file fails the build")
    want("INCONSISTENT" in out and "ghost-udeb" in out, "C: and names the udeb")
    shutil.rmtree(root, ignore_errors=True)

    # D: already one generation
    root = tempfile.mkdtemp(prefix="prune-d-")
    make(root, ["kernel-image-6.1.0-50-amd64-di_1_amd64.udeb",
                "squashfs-modules-6.1.0-50-amd64-di_1_amd64.udeb"], "6.1.0-50")
    rc, out = run(root)
    want(rc == 0 and "nothing to prune" in out, "D: a disc already on one generation is left alone")
    shutil.rmtree(root, ignore_errors=True)

    if bad:
        print("\nFAIL: %d thing(s) the udeb prune gets wrong" % len(bad))
        return 1
    print("\nPASS: the udeb prune removes the other generation, keeps the last kernel-image, "
          "and fails the build when the index and the disc disagree")
    return 0


if __name__ == "__main__":
    sys.exit(main())
