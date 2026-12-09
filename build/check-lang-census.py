#!/usr/bin/env python3
"""Count where the shell's Arabic lives.

One Arabic source, resolved before first paint, is the rule. Inline `ar:{...}`
objects scattered through the shell's source are the other thing: they are what
the shell owner has to consolidate. This does not fix anything and it never
changes the tree. It prints a number and the hash of every file that carries
them, so "the Arabic is in your tree" and "the Arabic is in the shell's tree"
stop being opinions and become a count against a recorded hash.

    python3 build/check-lang-census.py [SHELL_DIR]

Exit 0 with a census on stdout. Exit 3 when a directory named on the command
line does not exist: that is "could not measure", not a finding and not a pass -
see build/GATES.md.
"""
import hashlib
import json
import os
import re
import sys

BLOCK = re.compile(r"\bar\s*:\s*\{")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main(argv):
    root = argv[1] if len(argv) > 1 else "/usr/share/orion/shell"
    if not os.path.isdir(root):
        print("UNMEASURED: cannot look - %s is not a directory" % root, file=sys.stderr)
        print("not a pass: nothing is known about the Arabic from this run", file=sys.stderr)
        return 3
    rows = []
    total = 0
    scanned = 0
    for dirpath, _dirnames, filenames in os.walk(root):
        for name in sorted(filenames):
            if not name.endswith((".html", ".js", ".mjs", ".json")):
                continue
            path = os.path.join(dirpath, name)
            try:
                text = open(path, encoding="utf-8", errors="replace").read()
            except OSError:
                continue
            scanned += 1
            n = len(BLOCK.findall(text))
            if n:
                rows.append((os.path.relpath(path, root), n, sha256(path), os.path.getsize(path)))
                total += n
    index = os.path.join(root, "index.html")
    prov = os.path.join(root, "SHELL-PROVENANCE.json")
    print("arabic census: %d inline ar:{ blocks in %d file(s), %d files scanned under %s"
          % (total, len(rows), scanned, root))
    for rel, n, digest, size in rows:
        print("  %-40s %3d blocks  %d bytes  sha256 %s" % (rel, n, size, digest))
    if os.path.exists(index):
        print("  index.html %d bytes sha256 %s" % (os.path.getsize(index), sha256(index)))
    if os.path.exists(prov):
        try:
            p = json.load(open(prov))
        except Exception:
            p = {}
        print("  provenance: build=%s deployment=%s version=%s fetched_at=%s"
              % (p.get("build") or p.get("build_id"), p.get("deployment") or p.get("deployment_id"),
                 p.get("version"), p.get("fetched_at")))
    if total == 0:
        print("  none: the shell's Arabic is not inline in these files")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
