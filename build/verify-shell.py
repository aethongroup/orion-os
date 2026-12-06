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
if bad:
    print("SHELL PROVENANCE FAILED:")
    for b in bad:
        print("  " + b)
    sys.exit(1)
print("shell provenance ok: index.html %s (%d files from %s)"
      % (prov["files"]["index.html"]["sha256"], len(prov["files"]), prov["source"]))
