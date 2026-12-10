#!/usr/bin/env python3
"""Build an ORION update channel directory: two component tarballs, a manifest, a signature.

The contract is set by /usr/local/bin/orion-update, which is the only reader that matters:

  <channel>/manifest.json        version, build, notes, components{shell,apps}
  <channel>/manifest.json.sig    openssl pkeyutl -sign -inkey KEY -rawin -in manifest.json
  <channel>/shell.tar.gz         extracted into <install>/shell, so index.html sits at its root
  <channel>/apps.tar.gz          extracted into <install>/apps

Nothing here trusts the caller: every component's sha256 and size are computed from the
bytes that go into the tarball, and the manifest is signed after it is written, so the
signature covers exactly what a machine will read.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tarfile


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def make_tar(src, dest):
    """Deterministic as far as it can be: sorted entries, no owner names, no times.

    A tarball that changes when nothing changed makes every build look like an update.
    """
    if not os.path.isdir(src):
        sys.exit("ERROR: %s is not a directory" % src)
    entries = []
    for root, dirs, files in os.walk(src):
        dirs.sort()
        for name in sorted(files):
            full = os.path.join(root, name)
            entries.append((full, os.path.relpath(full, src)))
    entries.sort(key=lambda e: e[1])
    with tarfile.open(dest, "w:gz", compresslevel=6) as tf:
        for full, rel in entries:
            info = tf.gettarinfo(full, arcname=rel)
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            info.mtime = 0
            with open(full, "rb") as fh:
                tf.addfile(info, fh)
    return len(entries)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="channel directory to write")
    ap.add_argument("--shell-dir", default="build/live/includes.chroot/usr/share/orion/shell")
    ap.add_argument("--apps-dir", default="build/live/includes.chroot/usr/share/orion/apps")
    ap.add_argument("--key", required=True, help="private key (never committed)")
    ap.add_argument("--version", required=True, help="the version this channel offers")
    ap.add_argument("--build", default="", help="a build label, for the person reading the log")
    ap.add_argument("--notes-from", default="", help="version.json to take the notes from")
    a = ap.parse_args()

    if not os.path.isfile(a.key):
        sys.exit("ERROR: no signing key at %s" % a.key)
    os.makedirs(a.out, exist_ok=True)

    notes = []
    src = a.notes_from or os.path.join(a.shell_dir, "version.json")
    if os.path.isfile(src):
        try:
            notes = json.load(open(src)).get("notes") or []
        except ValueError:
            sys.exit("ERROR: %s is not JSON" % src)

    comps = {}
    for name, where in (("shell", a.shell_dir), ("apps", a.apps_dir)):
        dest = os.path.join(a.out, name + ".tar.gz")
        n = make_tar(where, dest)
        comps[name] = {
            "url": name + ".tar.gz",
            "sha256": sha256_file(dest),
            "size": os.path.getsize(dest),
        }
        print("%s: %d files, %d bytes, sha256 %s" % (name, n, comps[name]["size"],
                                                     comps[name]["sha256"][:16]))

    manifest = {"version": a.version, "build": a.build or a.version,
                "notes": notes, "components": comps}
    mpath = os.path.join(a.out, "manifest.json")
    with open(mpath, "w") as fh:
        json.dump(manifest, fh, indent=1, sort_keys=True)
        fh.write("\n")

    sig = mpath + ".sig"
    r = subprocess.run(["openssl", "pkeyutl", "-sign", "-inkey", a.key,
                        "-rawin", "-in", mpath, "-out", sig],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("ERROR: signing failed: %s" % r.stderr.strip())
    print("manifest: %s (%d bytes) signed -> %s" % (mpath, os.path.getsize(mpath), sig))
    print("channel ready in %s" % a.out)


if __name__ == "__main__":
    main()
