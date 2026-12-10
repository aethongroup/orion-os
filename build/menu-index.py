#!/usr/bin/env python3
"""Print the boot menu's order by reading it out of the ISO.

The build writes /tmp/orion-bootentries.log from a live-build hook, and the install test
reads it to find the index of the automatic install entry. A stage run takes an ISO from
an earlier run and never runs the build, so that file is not there and the install test
stopped at stage 1 with "no menu index at all" (run 48490881526) - a tail run that never
measured a single kernel row for want of a file another step writes.

The menu comes from isolinux/isolinux.cfg inside the ISO. This extracts that tree and runs
the hook's own parser over it, so there is one rule about what a row is and where the
arrows stop, not two.

usage: menu-index.py <iso>          prints MENUINDEX lines, exits 1 if it cannot
"""
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.join(HERE, "live/hooks/live/0210-orion-bootentries.hook.binary")


def hook_parser():
    src = open(HOOK, errors="replace").read()
    start = src.index("<<'PYIDX'") + len("<<'PYIDX'")
    end = src.index("\nPYIDX\n", start)
    return src[start:end]


def main():
    if len(sys.argv) < 2:
        print("usage: menu-index.py <iso>", file=sys.stderr)
        return 2
    iso = sys.argv[1]
    d = tempfile.mkdtemp(prefix="menuidx.")
    rc = subprocess.run(["7z", "x", "-y", "-o" + d, iso, "isolinux/*"],
                        capture_output=True, text=True)
    cfg = os.path.join(d, "isolinux", "isolinux.cfg")
    if not os.path.isfile(cfg):
        print("ERROR: the ISO carries no isolinux/isolinux.cfg (%s)"
              % (rc.stderr.strip()[:200] or "7z found nothing"), file=sys.stderr)
        return 1
    parser = os.path.join(d, "menu-index-parser.py")
    log = os.path.join(d, "bootentries.log")
    open(parser, "w").write(hook_parser())
    rc = subprocess.run([sys.executable, parser, cfg, log], capture_output=True, text=True)
    if rc.returncode != 0:
        print("ERROR: the hook's parser failed: %s"
              % (rc.stderr.strip()[:300] or "exit %d" % rc.returncode), file=sys.stderr)
        return 1
    lines = [l for l in open(log, errors="replace").read().splitlines()
             if l.startswith("MENUINDEX ")]
    if not lines:
        print("ERROR: the parser found no menu entries", file=sys.stderr)
        return 1
    for l in lines:
        print(l)
    return 0


if __name__ == "__main__":
    sys.exit(main())
