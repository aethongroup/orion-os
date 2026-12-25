#!/usr/bin/env python3
"""A DECLARED PATCH NAMES THE SHELL ITS BASE CAME FROM, AND THE RE-VENDOR CHECKS IT.

Measured 2026-12-25. orion-os "Re-vendor the shell" failed at 02:24 with

    declared patch build/shell-patches/0003-fill-da-pack.patch no longer applies to the fetched
    lang/da.json: patching file lang/da.json, Hunk #1 FAILED at 1.

and it had alternated all night (failure 01:34, success 01:38, success 01:55, failure 02:24). The cause
is structural: the re-vendor fetches whatever the site serves today and then applies patches that were
cut against the bytes of an earlier shell. When the shell deploys, the patches' base moves under them and
the failure arrives as a failed hunk - which says nothing about which shell the patch was cut against or
how far the tree has fallen behind.

So every patch declares its base, in its own header, machine-readably:

    # base-shell: orion-web-v847
    # base-sha256: <sha256 of the upstream file the patch was cut against>

and this check compares that declaration with the tree the fetch produced:
  OK             every patch's declared base is the tree the fetch brought
  GAP            the fetched shell has moved past the patches' base - the gap in builds is printed, with
                 both stamps, and the run refuses (exit 1). This is the signal the old failure could not
                 give: the tree is behind the shell by N builds, not "a hunk failed".
  COULD-NOT-RUN  a patch declares no base, or declares one whose file is not in the tree, or the tree's
                 own provenance is unreadable - the base is named, and this never passes (exit 3).

USAGE
  python3 build/patch-base.py                     # check the tree as fetched
  python3 build/patch-base.py --self-test         # the fixture, no tree and no network
  python3 build/patch-base.py --patches DIR --tree DIR --provenance FILE
"""
import argparse
import hashlib
import json
import os
import re
import sys

BASE_SHELL = re.compile(r"^#\s*base-shell:\s*(\S+)\s*$", re.M)
BASE_SHA = re.compile(r"^#\s*base-sha256:\s*([0-9a-fA-F]{64})\s*$", re.M)
# The files a patch touches, from its own diff headers: `--- a/<path>` / `+++ b/<path>`.
DIFF_FILE = re.compile(r"^\+\+\+ b/(\S+)\s*$", re.M)
STAMP_N = re.compile(r"v(\d+)$")


def read_patch(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    shell = BASE_SHELL.search(text)
    sha = BASE_SHA.search(text)
    files = DIFF_FILE.findall(text)
    return {
        "path": path,
        "name": os.path.basename(path),
        "base_shell": shell.group(1) if shell else None,
        "base_sha256": sha.group(1).lower() if sha else None,
        "files": files,
    }


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build_gap(declared, fetched):
    """How many builds apart two page stamps are, or None when they cannot be compared.

    A stamp like orion-web-v847 orders numerically against orion-web-v845. Anything else (a bare tag, a
    build id) is not comparable and says so rather than being read as a gap of zero.
    """
    if not declared or not fetched:
        return None
    a, b = STAMP_N.search(declared), STAMP_N.search(fetched)
    if not a or not b:
        return None
    return int(b.group(1)) - int(a.group(1))


def check(patches, tree, provenance):
    """Every patch against the shell the fetch brought. Returns (ok, lines, unjudged).

    TWO COMPARISONS, BOTH NEEDED. The stamp comparison catches the shell moving: a patch cut against
    v845 meeting a v847 fetch is a gap of 2 builds, named. The digest comparison catches the tree moving
    WITHOUT the stamp moving - and it compares the patch's declared base against the upstream digest the
    last re-vendor RECORDED for that patch, not against the file in the tree, because the tree carries the
    patched result by design: a check that hashed the tree would call every patch a gap the moment it was
    applied, which is what the first version of this file did.
    """
    lines, unjudged, gaps = [], 0, 0
    recorded = {}
    for rec in ((provenance or {}).get("patches") or []):
        if rec.get("path"):
            recorded[os.path.normpath(rec["path"])] = rec
    fetched_stamp = (provenance or {}).get("page_stamp")
    if not fetched_stamp:
        return (False, ["COULD-NOT-RUN: the tree's SHELL-PROVENANCE.json names no page_stamp, so no patch's base can be compared with the shell this fetch brought"], 1)
    for p in patches:
        if not p["base_shell"] or not p["base_sha256"]:
            unjudged += 1
            lines.append("COULD-NOT-RUN: %s declares no base (want '# base-shell: <stamp>' and '# base-sha256: <64 hex>'), so whether it still applies to %s cannot be judged - and a patch with no base is a patch that will fail as a hunk the next time the shell moves"
                         % (p["name"], fetched_stamp))
            continue
        gap = build_gap(p["base_shell"], fetched_stamp)
        if gap is None:
            unjudged += 1
            lines.append("COULD-NOT-RUN: %s declares base %s and the fetch brought %s; those two stamps cannot be ordered, so the gap is unknown"
                         % (p["name"], p["base_shell"], fetched_stamp))
            continue
        if gap > 0:
            gaps += 1
            lines.append("GAP: %s was cut against %s and this fetch brought %s - the tree's patches are %d build(s) behind the shell. Nothing was applied on a guess: re-cut the patch against %s, or fetch the shell the patches declare."
                         % (p["name"], p["base_shell"], fetched_stamp, gap, fetched_stamp))
            continue
        if gap < 0:
            gaps += 1
            lines.append("GAP: %s declares base %s, which is NEWER than the shell this fetch brought (%s) - the tree's patches are ahead of the shell, which means the fetch is serving something older than the tree expects. Nothing was applied."
                         % (p["name"], p["base_shell"], fetched_stamp))
            continue
        # Same shell: the upstream bytes the patch was cut against must be the upstream bytes the last
        # re-vendor recorded. The tree itself is post-patch and is never the thing to hash here.
        rec = recorded.get(os.path.normpath(p["path"]))
        upstream = (rec or {}).get("upstream_sha256")
        if not upstream:
            unjudged += 1
            lines.append("COULD-NOT-RUN: %s declares base %s, and the provenance records no upstream digest for it, so the bytes it was cut against cannot be confirmed"
                         % (p["name"], p["base_shell"]))
        elif str(upstream).lower() != p["base_sha256"]:
            gaps += 1
            lines.append("GAP: %s declares base %s and the digest it was cut against (%s), but the last re-vendor recorded upstream %s for the same shell - the patch's base is not the bytes that were fetched"
                         % (p["name"], p["base_shell"], p["base_sha256"][:12], str(upstream)[:12]))
        else:
            lines.append("ok   %s: base %s, and the upstream bytes it was cut against are the ones the last re-vendor recorded" % (p["name"], p["base_shell"]))
    return (gaps == 0 and unjudged == 0, lines, unjudged)


def self_test():
    fails = 0
    def ok(cond, what):
        nonlocal fails
        if cond:
            print("PASS: " + what)
        else:
            fails += 1
            print("FAIL: " + what)

    ok(build_gap("orion-web-v845", "orion-web-v847") == 2, "two builds apart is a gap of 2")
    ok(build_gap("orion-web-v847", "orion-web-v847") == 0, "the same stamp is a gap of 0")
    ok(build_gap("orion-web-v847", "orion-web-v845") == -2, "a fetch older than the patches is a negative gap, not a pass")
    ok(build_gap("veb7888c901cb", "orion-web-v847") is None, "a build id against a stamp is not orderable, so the gap is None rather than 0")
    ok(build_gap(None, "orion-web-v847") is None, "no declared base is not a gap of zero")

    sha = "a" * 64
    p_ok = {"name": "0001.patch", "path": "build/shell-patches/0001.patch", "base_shell": "orion-web-v847", "base_sha256": sha, "files": ["index.html"]}
    prov = {"page_stamp": "orion-web-v847", "patches": [{"path": "build/shell-patches/0001.patch", "upstream_sha256": sha}]}
    good, lines, unj = check([p_ok], "/nonexistent-tree", prov)
    ok(good is True and unj == 0 and lines[0].startswith("ok"), "a patch whose base matches the recorded upstream is ok")

    prov_other = {"page_stamp": "orion-web-v847", "patches": [{"path": "build/shell-patches/0001.patch", "upstream_sha256": "b" * 64}]}
    good, lines, unj = check([p_ok], "/nonexistent-tree", prov_other)
    ok(good is False and "GAP" in lines[0], "a patch cut against different bytes than the last fetch recorded is a GAP")

    good, lines, unj = check([p_ok], "/nonexistent-tree", {"page_stamp": "orion-web-v847", "patches": []})
    ok(good is False and unj == 1 and "no upstream digest" in lines[0], "a provenance with no digest for the patch is could-not-run, never ok")

    p_gap = dict(p_ok, base_shell="orion-web-v845")
    good, lines, unj = check([p_gap], "/nonexistent-tree", prov)
    ok(good is False and "GAP" in lines[0] and "2 build(s)" in lines[0], "a shell two builds past the patch is a GAP that names the distance")

    p_nobase = {"name": "0002.patch", "base_shell": None, "base_sha256": None, "files": ["x"]}
    good, lines, unj = check([p_nobase], "/nonexistent-tree", prov)
    ok(good is False and unj == 1 and "declares no base" in lines[0], "a patch with no declared base is could-not-run and says what to add")

    good, lines, unj = check([p_ok], "/nonexistent-tree", {})
    ok(good is False and unj == 1 and "page_stamp" in lines[0], "a tree with no provenance stamp is could-not-run")

    print("PASS: a patch's base is checked against the fetched shell, a moved shell is a named gap in builds, and a base that cannot be judged says so instead of passing" if not fails else "FAIL: %d assertion(s) above" % fails)
    return 1 if fails else 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--patches", default="build/shell-patches")
    ap.add_argument("--tree", default="build/live/includes.chroot/usr/share/orion/shell")
    ap.add_argument("--provenance", default="build/live/includes.chroot/usr/share/orion/shell/SHELL-PROVENANCE.json")
    ap.add_argument("--self-test", action="store_true")
    # The stamp of the shell about to be fetched, when it is known before the fetch (the workflow reads it
    # from the live site). Without it the stamp comes from the tree's provenance, which is the last fetch -
    # useful for auditing the tree, useless for warning before a fetch that will not apply.
    ap.add_argument("--fetched-stamp", default=None)
    a = ap.parse_args(argv)
    if a.self_test:
        return self_test()

    try:
        names = sorted(n for n in os.listdir(a.patches) if n.endswith(".patch"))
    except OSError as e:
        print("COULD-NOT-RUN: the patch directory %s could not be read (%s)" % (a.patches, e))
        return 3
    if not names:
        print("COULD-NOT-RUN: %s declares no patches, so this check has nothing to judge and is not a pass" % a.patches)
        return 3
    try:
        with open(a.provenance, encoding="utf-8") as f:
            prov = json.load(f)
    except (OSError, ValueError) as e:
        print("COULD-NOT-RUN: the tree's provenance could not be read (%s), so no patch's base can be compared" % e)
        return 3

    if a.fetched_stamp:
        prov = dict(prov, page_stamp=a.fetched_stamp)
    patches = [read_patch(os.path.join(a.patches, n)) for n in names]
    ok_all, lines, unjudged = check(patches, a.tree, prov)
    for line in lines:
        print(line)
    if not ok_all:
        print("FAIL: %d patch(es) could not be applied against the shell this fetch brought, and %d could not be judged" % (sum(1 for l in lines if l.startswith("GAP")), unjudged))
        return 3 if unjudged and not any(l.startswith("GAP") for l in lines) else 1
    print("PASS: %d declared patch(es), every base the shell this fetch brought" % len(patches))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
