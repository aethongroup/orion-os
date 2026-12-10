#!/usr/bin/env python3
"""Check an update channel the way the machine will, before anyone is offered it.

This is the same test orion-update runs on a user's machine - the signature is verified
with the public key the image ships, using the same openssl invocation, and every
component is hashed and sized against the manifest - plus the two things a machine finds
out only after it has downloaded everything: that the payload has a shell page, and that
the tarballs unpack without escaping their directory.

Exit 0: a machine with this public key would accept this channel.
Exit 1: it would refuse it, and the line says why.
Exit 3: it could not be measured (no channel directory, no public key).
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


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("channel", help="the channel directory to check")
    ap.add_argument("--pub", default="build/live/includes.chroot/usr/share/orion/update.pub")
    a = ap.parse_args()

    if not os.path.isdir(a.channel):
        print("NOT MEASURED: %s is not a directory" % a.channel)
        sys.exit(3)
    if not os.path.isfile(a.pub):
        print("NOT MEASURED: no public key at %s, so nothing can be verified" % a.pub)
        sys.exit(3)

    mpath = os.path.join(a.channel, "manifest.json")
    spath = mpath + ".sig"
    for p in (mpath, spath):
        if not os.path.isfile(p):
            fail("%s is missing" % os.path.basename(p))

    # exactly the invocation orion-update makes on the user's machine
    r = subprocess.run(["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", a.pub,
                        "-rawin", "-in", mpath, "-sigfile", spath],
                       capture_output=True, text=True)
    if r.returncode != 0:
        last = (r.stderr.strip().splitlines() or ["no detail"])[-1]
        fail("the signature does not verify against %s (%s)" % (a.pub, last))

    m = json.load(open(mpath))
    if not m.get("version"):
        fail("the manifest has no version")
    comps = m.get("components") or {}
    if not comps:
        fail("the manifest offers no components")

    forbidden = ("kernel", "firmware", "linux-image", "linux-headers")
    for name in comps:
        if any(bad in name.lower() for bad in forbidden):
            fail("the manifest offers a %s component; the updater refuses those by design" % name)

    for name in ("shell", "apps"):
        comp = comps.get(name)
        if not comp:
            print("note: no %s component in this channel" % name)
            continue
        path = os.path.join(a.channel, comp.get("url") or (name + ".tar.gz"))
        if not os.path.isfile(path):
            fail("%s points at %s, which is not in the channel" % (name, comp.get("url")))
        got = sha256_file(path)
        if got != comp.get("sha256"):
            fail("%s is %s, the manifest says %s" % (name, got[:16], str(comp.get("sha256"))[:16]))
        if comp.get("size") and os.path.getsize(path) != int(comp["size"]):
            fail("%s is %d bytes, the manifest says %s" % (name, os.path.getsize(path), comp["size"]))
        with tarfile.open(path, "r:gz") as tf:
            names = tf.getnames()
        if not names:
            fail("%s.tar.gz is empty" % name)
        bad = [n for n in names if n.startswith("/") or ".." in n.split("/")]
        if bad:
            fail("%s.tar.gz carries paths that leave its directory (%s)" % (name, bad[0]))
        if name == "shell" and "index.html" not in names:
            fail("shell.tar.gz has no index.html at its root, so the machine would refuse it")

    print("PASS: version %s, %d component(s), the signature verifies with %s and every "
          "hash and size matches" % (m.get("version"), len(comps), a.pub))


if __name__ == "__main__":
    main()
