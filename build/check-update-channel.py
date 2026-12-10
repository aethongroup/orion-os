#!/usr/bin/env python3
"""Prove the update channel this image ships with is one the image would accept.

Two things have to be true at once, and either can rot on its own: the image carries the
public key that signed the channel, and the channel that URL serves is signed by that key.
A key rotated without re-signing, or a channel re-uploaded under a different key, leaves
every machine silently unable to update - and nothing else in this build would notice,
because nothing else in this build reads the channel.

Exit 0: the channel verifies against the key in this tree.
Exit 1: it does not, and the line says which half failed.
Exit 3: not measured (no channel configured, or the network did not answer).
"""
import json
import os
import subprocess
import sys
import tempfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CONF = os.path.join(HERE, "live/includes.chroot/etc/orion/update.conf")
PUB = os.path.join(HERE, "live/includes.chroot/usr/share/orion/update.pub")


def channel():
    for line in open(CONF):
        line = line.strip()
        if line.startswith("CHANNEL="):
            return line.split("=", 1)[1].strip().strip('"')
    return ""


def fetch(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": "orion-build-check/1"})
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as fh:
        fh.write(r.read())


def main():
    if not os.path.isfile(PUB):
        print("FAIL: the image carries no update key at %s, so no channel can be trusted"
              % os.path.relpath(PUB, HERE))
        return 1
    r = subprocess.run(["openssl", "pkey", "-pubin", "-in", PUB, "-noout"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        print("FAIL: %s is not a public key (%s)" % (os.path.relpath(PUB, HERE),
                                                     r.stderr.strip()[:120]))
        return 1

    base = channel()
    if not base:
        print("NOT MEASURED: no CHANNEL is configured in %s, so this image never checks "
              "for updates and there is nothing to verify" % os.path.relpath(CONF, HERE))
        return 3
    if not base.startswith("https://"):
        print("FAIL: the channel is %s; an update must not travel over plain http" % base)
        return 1

    base = base.rstrip("/") + "/"
    tmp = tempfile.mkdtemp(prefix="orion-channel-check-")
    m = os.path.join(tmp, "manifest.json")
    s = os.path.join(tmp, "manifest.json.sig")
    try:
        fetch(base + "manifest.json", m)
        fetch(base + "manifest.json.sig", s)
    except Exception as exc:
        print("NOT MEASURED: could not reach %s (%s)" % (base, exc))
        return 3

    r = subprocess.run(["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", PUB,
                        "-rawin", "-in", m, "-sigfile", s],
                       capture_output=True, text=True)
    if r.returncode != 0:
        last = (r.stderr.strip().splitlines() or ["no detail"])[-1]
        print("FAIL: the channel at %s is not signed by the key this image carries (%s)"
              % (base, last))
        return 1

    man = json.load(open(m))
    comps = man.get("components") or {}
    missing = []
    for name, comp in comps.items():
        url = base + (comp.get("url") or (name + ".tar.gz"))
        try:
            req = urllib.request.Request(url, method="HEAD")
            with urllib.request.urlopen(req, timeout=60) as resp:
                size = int(resp.headers.get("Content-Length") or 0)
            if comp.get("size") and size != int(comp["size"]):
                print("FAIL: %s is %d bytes at the channel, the signed manifest says %s"
                      % (name, size, comp["size"]))
                return 1
        except Exception as exc:
            missing.append("%s (%s)" % (name, exc))
    if missing:
        print("FAIL: the signed manifest names files the channel does not serve: %s"
              % ", ".join(missing))
        return 1

    print("PASS: %s serves version %s signed by the key in this image, and every component "
          "it names is there at the size it states" % (base, man.get("version")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
