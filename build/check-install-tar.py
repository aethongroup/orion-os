#!/usr/bin/env python3
"""Prove the tar installer before a first boot trusts it with root.

/usr/local/bin/orion-install-tar is the one step that unpacks a vendor archive as
root, so it has to be right about four things and this checks each one against a real
archive built here, with no network and no root: it refuses a file that is not the
bytes the build pinned, it refuses an archive that would write outside the place it
is allowed to write, it puts the program where it says it did, and it leaves nothing
behind when it fails.

ORION_PREFIX is what makes this possible: the installer writes under a temporary tree
instead of the running system, exactly as it does on a machine.

  python3 build/check-install-tar.py
"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
INSTALLER = os.path.join(HERE, "live/includes.chroot/usr/local/bin/orion-install-tar")
fails = []


def ok(name, cond, detail=""):
    print("%-58s %s%s" % (name, "ok" if cond else "FAIL", (" - " + detail) if (detail and not cond) else ""))
    if not cond:
        fails.append(name)


def make_tar(path, members, top="thing-1.0"):
    with tarfile.open(path, "w:xz") as t:
        for name, body, mode in members:
            data = body.encode()
            info = tarfile.TarInfo("%s/%s" % (top, name) if top else name)
            info.size = len(data)
            info.mode = mode
            t.addfile(info, io.BytesIO(data))


def run(prefix, *args):
    env = dict(os.environ)
    env["ORION_PREFIX"] = prefix
    p = subprocess.run([sys.executable, INSTALLER] + list(args), env=env,
                       capture_output=True, text=True)
    return p.returncode, (p.stdout + p.stderr).strip()


def main():
    root = tempfile.mkdtemp(prefix="orion-tar-test-")
    try:
        cache = os.path.join(root, "var/cache/orion/firstboot")
        os.makedirs(cache, exist_ok=True)

        good = os.path.join(cache, "thing.tar.xz")
        make_tar(good, [("bin/thing", "#!/bin/sh\necho thing\n", 0o644)])
        pin = "sha256:" + hashlib.sha256(open(good, "rb").read()).hexdigest()

        # 1. a good archive installs, and the pieces are where the desktop looks for them
        code, out = run(root, good, pin, "thing", "bin/thing", "--name", "Thing")
        exe = os.path.join(root, "opt/orion-apps/thing/bin/thing")
        link = os.path.join(root, "usr/local/bin/thing")
        reg = os.path.join(root, "usr/share/orion/apps.d/thing.json")
        ok("a pinned archive installs", code == 0, out)
        ok("the program is unpacked under /opt", os.path.isfile(exe))
        ok("it is executable", os.access(exe, os.X_OK))
        ok("it is on PATH", os.path.islink(link) and os.path.realpath(link) == os.path.realpath(exe))
        ok("the desktop can see it", os.path.isfile(reg))
        if os.path.isfile(reg):
            doc = json.load(open(reg))
            ok("the registry names the real executable", doc.get("exec") == exe, str(doc))
        ok("no temporary directory is left", not os.path.exists(os.path.join(root, "opt/orion-apps/.tmp-thing")))

        # 2. a different file under the right name is refused, and nothing is written
        code, out = run(root, good, "sha256:" + "0" * 64, "other", "bin/thing")
        ok("a wrong pin is refused", code != 0 and "mismatch" in out, out)
        ok("nothing is written for a refused pin", not os.path.exists(os.path.join(root, "opt/orion-apps/other")))

        # 3. an archive that climbs out of its directory is refused
        evil = os.path.join(cache, "evil.tar.xz")
        make_tar(evil, [("../../../etc/passwd", "x", 0o644)], top="")
        epin = "sha256:" + hashlib.sha256(open(evil, "rb").read()).hexdigest()
        code, out = run(root, evil, epin, "evil", "etc/passwd")
        ok("an archive that escapes is refused", code != 0 and "escapes" in out, out)
        ok("it did not write outside /opt", not os.path.exists(os.path.join(root, "etc/passwd")))

        # 4. an archive from anywhere but the cache is refused, even with a good pin
        outside = os.path.join(root, "elsewhere.tar.xz")
        shutil.copy(good, outside)
        code, out = run(root, outside, pin, "outside", "bin/thing")
        ok("a file outside the cache is refused", code != 0 and "cache" in out, out)

        # 5. an archive without the program it claims leaves no half-installed tree
        code, out = run(root, good, pin, "missing", "bin/nothing-here")
        ok("a missing executable fails", code != 0, out)
        ok("the failed install leaves nothing behind",
           not os.path.exists(os.path.join(root, "opt/orion-apps/missing")))

        # 6. a zip unpacks the same way (NetBeans ships one)
        zpath = os.path.join(cache, "zb.zip")
        import zipfile
        with zipfile.ZipFile(zpath, "w") as z:
            z.writestr("zb-32/bin/zb", "#!/bin/sh\necho zb\n")
        zpin = "sha256:" + hashlib.sha256(open(zpath, "rb").read()).hexdigest()
        code, out = run(root, zpath, zpin, "zb", "bin/zb", "--cli")
        ok("a zip installs too", code == 0, out)
        ok("a command-line program gets no menu entry",
           not os.path.exists(os.path.join(root, "usr/share/applications/orion-zb.desktop")))
    finally:
        shutil.rmtree(root, ignore_errors=True)

    if fails:
        print("\nFAIL: %d check(s)" % len(fails))
        return 1
    print("\nPASS: the tar installer pins, refuses escapes, places the program and cleans up after a failure")
    return 0


if __name__ == "__main__":
    sys.exit(main())
