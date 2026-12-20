#!/usr/bin/env python3
"""The image ships the deployed ORION shell byte for byte.

The hash of every shell file is recorded in SHELL-PROVENANCE.json next to it.
This refuses to build if a shipped file no longer matches that record, so the
shell in the ISO cannot drift from the shell on the site without someone
re-fetching it and updating the record on purpose.
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
PROV = os.path.join(SHELL, "SHELL-PROVENANCE.json")

prov = json.load(open(PROV))
bad = []
for name, rec in prov["files"].items():
    path = os.path.join(SHELL, name)
    if not os.path.isfile(path):
        bad.append("%s is missing" % name)
        continue
    got = hashlib.sha256(open(path, "rb").read()).hexdigest()
    if got != rec["sha256"]:
        bad.append("%s is %s, recorded %s" % (name, got[:16], rec["sha256"][:16]))
# A declared patch is part of the pin, not an exception to it. Each one is proved here, from local
# bytes only: the shipped file, with the patch reversed, has to be the upstream file the record
# names. That way "the shell in the ISO is the shell on the site" stays a checkable statement when
# the image has to change one thing in it, instead of becoming a promise in a comment.
import subprocess
import tempfile

for rec in prov.get("patches") or []:
    name, patch_path = rec.get("file") or "", rec.get("path") or ""
    shipped = os.path.join(SHELL, name)
    patch_file = os.path.join(os.path.dirname(HERE), patch_path)
    if not os.path.isfile(patch_file):
        bad.append("declared patch %s is missing" % patch_path)
        continue
    got = hashlib.sha256(open(patch_file, "rb").read()).hexdigest()
    if got != rec.get("sha256"):
        bad.append("%s is %s, recorded %s" % (patch_path, got[:16], (rec.get("sha256") or "")[:16]))
        continue
    with tempfile.TemporaryDirectory(prefix="orion-shell-patch-") as td:
        copy = os.path.join(td, name)
        with open(shipped, "rb") as fh, open(copy, "wb") as out:
            out.write(fh.read())
        rev = subprocess.run(["patch", "-R", "-p1", "-i", patch_file], cwd=td,
                             capture_output=True, text=True)
        if rev.returncode != 0:
            bad.append("%s does not reverse-apply to the shipped %s: %s"
                       % (patch_path, name, (rev.stdout + rev.stderr).strip()[:200]))
            continue
        back = hashlib.sha256(open(copy, "rb").read()).hexdigest()
        if back != rec.get("upstream_sha256"):
            bad.append("%s reversed gives %s, not the upstream %s the record names"
                       % (patch_path, back[:16], (rec.get("upstream_sha256") or "")[:16]))

# build.json carries the page's own digest, and the ISO check compares the packed page against
# both. A declared patch that changes the page has to move this with it, or the image ships a
# page and a record that disagree - which is what run 50621637912 stopped on.
try:
    with open(os.path.join(SHELL, "build.json"), encoding="utf-8") as fh:
        bj = json.load(fh)
    shipped_index = hashlib.sha256(open(os.path.join(SHELL, "index.html"), "rb").read()).hexdigest()
    if bj.get("digest") != shipped_index:
        bad.append("build.json carries digest %s but index.html is %s"
                   % ((bj.get("digest") or "")[:16], shipped_index[:16]))
except (OSError, ValueError) as exc:
    bad.append("cannot read the shell's build.json: %s" % exc)

if bad:
    print("SHELL PROVENANCE FAILED:")
    for b in bad:
        print("  " + b)
    sys.exit(1)
print("shell provenance ok: index.html %s (%d files from %s%s)"
      % (prov["files"]["index.html"]["sha256"], len(prov["files"]), prov["source"],
         ", plus %d declared patch(es) proved against upstream" % len(prov.get("patches") or [])
         if prov.get("patches") else ""))
