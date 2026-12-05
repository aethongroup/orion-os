#!/usr/bin/env python3
"""Rename guard. Fails the build if the DATUM rename touched anything but visible copy.

Compares the shell's ids, URLs, storage keys and asset file names to
build/guard-baseline.json (taken before the rename), and fails if a visible
string still says AETHON.  Run: guard.py            (check)
                                guard.py --make-baseline FILE   (one-off)
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
BASE = os.path.join(HERE, "guard-baseline.json")

def facts(text):
    return {
        "ids": sorted(set(re.findall(r"""\bid\s*[:=]\s*["']([A-Za-z0-9_\-:.]+)["']""", text))),
        "urls": sorted(set(re.findall(r"https?://[^\s\"'<>)\\]+", text))),
        "storage_keys": sorted(set(re.findall(r"""["'](orion\.[A-Za-z0-9_.\-]+)["']""", text))),
        "assets": sorted(set(re.findall(r"""assets/[A-Za-z0-9_\-./]+\.[A-Za-z0-9]+""", text))),
    }

def visible_aethon(text):
    # drop URLs, then script/style identifiers are not "visible"; scan what remains
    t = re.sub(r"https?://[^\s\"'<>)\\]+", "", text)
    t = re.sub(r"assets/[A-Za-z0-9_\-./]+", "", t)
    bad = []
    for i, line in enumerate(t.splitlines(), 1):
        if re.search(r"AETHON", line):
            bad.append((i, line.strip()[:100]))
    return bad

def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--make-baseline":
        json.dump(facts(open(sys.argv[2], encoding="utf-8").read()), open(BASE, "w"), indent=1)
        print("baseline written"); return
    cur = open(os.path.join(SHELL, "index.html"), encoding="utf-8").read()
    base = json.load(open(BASE))
    now = facts(cur)
    fail = 0
    for k in base:
        gone, new = sorted(set(base[k]) - set(now[k])), sorted(set(now[k]) - set(base[k]))
        if gone or new:
            fail = 1
            print("GUARD FAIL %s changed. removed=%s added=%s" % (k, gone, new))
    for p in os.listdir(os.path.join(SHELL, "assets")):
        if p not in [os.path.basename(a) for a in base["assets"]] and not any(os.path.basename(a) == p for a in now["assets"]):
            pass
    for i, line in visible_aethon(cur):
        fail = 1
        print("GUARD FAIL visible AETHON at index.html:%d: %s" % (i, line))
    for a in base["assets"]:
        if not os.path.exists(os.path.join(SHELL, a)):
            fail = 1
            print("GUARD FAIL asset missing on disk: %s" % a)
    print("guard:", "FAILED" if fail else "ok (ids, urls, storage keys, asset names identical to baseline; no visible AETHON)")
    sys.exit(fail)

main()
