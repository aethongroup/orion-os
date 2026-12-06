#!/usr/bin/env python3
"""Build one update channel: signed manifest, component tarballs, version.json.

This is the publishing side of orion-update. It takes the tree that is already in
the image and produces what a machine needs to move to it:

    manifest.json      version, build, notes, and the sha256 and size of each part
    manifest.json.sig  an ed25519 signature over the exact bytes of manifest.json
    shell.tar.gz       the shell, at the top level
    apps.tar.gz        the bundled apps, at the top level
    version.json       the same version and notes, in the shape the shell's own
                       update panel reads

The private key never ships. Only its public half goes into an image, as
/usr/share/orion/update.pub, and orion-update refuses any manifest it cannot
verify with it.

    python3 build/make-update.py --version 0.9.1 --build orion-web-v14 \
        --key /path/update.key --out /tmp/channel
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CHROOT = os.path.join(HERE, "live/includes.chroot")
ORION = os.path.join(CHROOT, "usr/share/orion")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def pack(src, out):
    """Tar a directory with its contents at the top level, reproducibly."""
    entries = []
    for base, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            full = os.path.join(base, f)
            entries.append((full, os.path.relpath(full, src)))
    with tarfile.open(out, "w:gz") as tf:
        for full, rel in entries:
            ti = tf.gettarinfo(full, arcname=rel)
            ti.uid = ti.gid = 0
            ti.uname = ti.gname = "root"
            ti.mtime = 1700000000
            with open(full, "rb") as fh:
                tf.addfile(ti, fh)
    return len(entries)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True)
    ap.add_argument("--build", default="")
    ap.add_argument("--key", required=True, help="ed25519 private key (PEM)")
    ap.add_argument("--out", required=True)
    ap.add_argument("--notes", default="", help="JSON file: [{\"en\":..,\"ar\":..}]")
    ap.add_argument("--shell", default=os.path.join(ORION, "shell"))
    ap.add_argument("--apps", default=os.path.join(ORION, "apps"))
    ap.add_argument("--no-apps", action="store_true")
    a = ap.parse_args()

    os.makedirs(a.out, exist_ok=True)
    notes = json.load(open(a.notes)) if a.notes else []
    comps = {}

    # The manifest version and the payload's own version.json must agree: the panel
    # reads version.json and the updater reads the manifest, and if the two disagree
    # the machine installs the same build forever. Pack a copy with the version set.
    payload = os.path.join(a.out, ".payload")
    shutil.rmtree(payload, ignore_errors=True)
    shutil.copytree(a.shell, payload)
    with open(os.path.join(payload, "version.json"), "w") as fh:
        json.dump({"version": a.version, "build": a.build, "notes": notes}, fh, indent=1)
        fh.write("\n")
    shell_tar = os.path.join(a.out, "shell.tar.gz")
    n = pack(payload, shell_tar)
    shutil.rmtree(payload, ignore_errors=True)
    comps["shell"] = {"url": "shell.tar.gz", "sha256": sha256(shell_tar),
                      "size": os.path.getsize(shell_tar), "files": n}

    if not a.no_apps and os.path.isdir(a.apps):
        apps_tar = os.path.join(a.out, "apps.tar.gz")
        n = pack(a.apps, apps_tar)
        comps["apps"] = {"url": "apps.tar.gz", "sha256": sha256(apps_tar),
                         "size": os.path.getsize(apps_tar), "files": n}

    manifest = {
        "product": "ORION",
        "version": a.version,
        "build": a.build,
        "released": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "notes": notes,
        "components": comps,
    }
    mpath = os.path.join(a.out, "manifest.json")
    with open(mpath, "w") as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)
        fh.write("\n")
    sig = os.path.join(a.out, "manifest.json.sig")
    r = subprocess.run(["openssl", "pkeyutl", "-sign", "-inkey", a.key, "-rawin",
                        "-in", mpath, "-out", sig], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("signing failed: %s" % r.stderr.strip())

    # the shell's own panel reads version.json, and it must agree with the manifest
    with open(os.path.join(a.out, "version.json"), "w") as fh:
        json.dump({"version": a.version, "build": a.build, "notes": notes}, fh, indent=1)
        fh.write("\n")
    print("channel written to %s: version %s (%s), %s"
          % (a.out, a.version, a.build, ", ".join(sorted(comps))))
    return 0


if __name__ == "__main__":
    sys.exit(main())
