#!/usr/bin/env python3
"""Write the list of what is on the stick into the stick's own page.

"View files" used to send the browser to the stick's root, which draws its own raw
directory index - on the build machine that index is headed
"Index of /tmp/orion-os/build/live/includes.binary/", a path from the machine that
built the ISO, in a surface a person is meant to read. A file:// page cannot list a
directory by itself, so the list is written here, from the same tree that becomes the
stick's root, and the page draws it in ORION's own style.

It is injected into the page rather than fetched, because a file:// page cannot fetch
a sibling file. The size of the page itself is listed, so the injection repeats until
the number it writes about itself stops changing.

usage: python3 build/stick-files.py [--root DIR]
"""
import argparse
import json
import os
import re
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "live/includes.binary")
PAGE = os.path.join(ROOT, "ORION.html")
MARK = "var STICK_FILES = "

# what each thing at the root is for, in words a person can use
WHAT = {
    "ORION.html": ("wPage", "This menu"),
    "Start ORION.cmd": ("wCmd", "Opens this menu on Windows"),
    "autorun.inf": ("wAuto", "The name and icon this drive shows"),
    "ORION.ico": ("wIcon", "The icon this drive shows"),
    "isolinux": ("wBoot", "The boot files: what starts when this stick boots"),
    "efi": ("wBoot", "The boot files for newer machines"),
    "boot": ("wBoot", "The boot files"),
    "live": ("wLive", "The running system, compressed"),
    "install": ("wInstall", "What the installer reads"),
    "files.json": ("wList", "This list"),
}


def entries(root, page_size):
    out = []
    for name in sorted(os.listdir(root), key=lambda n: (not os.path.isdir(os.path.join(root, n)), n.lower())):
        if name.startswith("."):
            continue
        p = os.path.join(root, name)
        is_dir = os.path.isdir(p)
        size = 0 if is_dir else (page_size if name == "ORION.html" else os.path.getsize(p))
        out.append({
            "name": name,
            "dir": is_dir,
            "size": size,
            "date": time.strftime("%Y-%m-%d", time.gmtime(os.path.getmtime(p))),
            "key": WHAT.get(name, ("", ""))[0],
            "what": WHAT.get(name, ("", ""))[1],
        })
    return out


def inject(page_text, rows):
    line = MARK + json.dumps(rows, ensure_ascii=False) + ";"
    pattern = re.compile(r"^var STICK_FILES = .*;$", re.M)
    if pattern.search(page_text):
        return pattern.sub(lambda _m: line, page_text, count=1)
    raise SystemExit("ERROR: %s has no 'var STICK_FILES = ...;' line to fill" % PAGE)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=ROOT)
    a = ap.parse_args()
    text = open(PAGE, encoding="utf-8").read()
    page_size = len(text.encode("utf-8"))
    rows = entries(a.root, page_size)
    for _ in range(6):
        new_text = inject(text, rows)
        new_size = len(new_text.encode("utf-8"))
        if new_size == page_size:
            text = new_text
            break
        page_size = new_size
        rows = entries(a.root, page_size)
        text = new_text
    open(PAGE, "w", encoding="utf-8").write(text)
    print("listed %d things at the stick's root; the page is %d bytes" % (len(rows), page_size))
    for r in rows:
        print("  %-22s %10s  %s  %s" % (r["name"], "dir" if r["dir"] else r["size"], r["date"], r["what"]))


if __name__ == "__main__":
    main()
