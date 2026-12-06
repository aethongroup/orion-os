#!/usr/bin/env python3
"""Rename guard. Checks the two things this layer owns, and reports what it does not.

GATE (fails the build):
  * plumbing stays orion-*: no datum-/datum_ in any path, id or variable name here
  * no "DATUM OS" in any visible string this layer writes
  * the generated brand artifacts are exactly what brand.env produces
    (same check as make-brand.py --check, repeated so a build cannot skip it)

REPORT (never fails the build):
  * the shell is fetched from the live site, so its ids, URLs, storage keys and
    assets change when the site changes. Its bytes are pinned by
    SHELL-PROVENANCE.json and checked by verify-shell.py; that is the real gate.
    Drift in its internals is printed for the record, not treated as a failure.
  * visible AETHON / product-name strings inside the shell are printed as NOTES
    for the shell's owner. This layer cannot edit them, and a build that stops
    for someone else's copy blocks every real check behind it.

    python3 build/guard.py
"""
import json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
BASE = os.path.join(HERE, "guard-baseline.json")
SKIP_DIRS = {"__pycache__", "apps-vendor", "output", ".git"}
# the shell and the vendored apps are other people's bundles, shipped byte for byte.
# They use datum-* names of their own; that is theirs to keep, not this layer's to police.
OTHER_PEOPLES = {"shell", "apps"}
SELF = os.path.abspath(__file__)


def text_files():
    """Only the files this layer writes: build scripts and my own chroot config."""
    for base, dirs, names in os.walk(HERE):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and d not in OTHER_PEOPLES]
        for n in names:
            p = os.path.join(base, n)
            if os.path.abspath(p) == SELF or os.path.getsize(p) > 4_000_000:
                continue
            try:
                yield p, open(p, encoding="utf-8").read()
            except (UnicodeDecodeError, OSError):
                continue


def facts(text):
    return {
        "ids": sorted(set(re.findall(r"""\bid\s*[:=]\s*["']([A-Za-z0-9_\-:.]+)["']""", text))),
        "urls": sorted(set(re.findall(r"https?://[^\s\"'<>)\\]+", text))),
        "storage_keys": sorted(set(re.findall(r"""["'](orion\.[A-Za-z0-9_.\-]+)["']""", text))),
        "assets": sorted(set(re.findall(r"""assets/[A-Za-z0-9_\-./]+\.[A-Za-z0-9]+""", text))),
    }


def gate():
    fail = 0
    for path, text in text_files():
        rel = os.path.relpath(path, ROOT)
        for i, line in enumerate(text.splitlines(), 1):
            if re.search(r"datum[-_]", line, re.I):
                print("GUARD FAIL %s:%d plumbing renamed: %s" % (rel, i, line.strip()[:110]))
                fail = 1
            if re.search(r"datum\s*os\b", line, re.I):
                print("GUARD FAIL %s:%d says DATUM OS: %s" % (rel, i, line.strip()[:110]))
                fail = 1
    r = subprocess.run([sys.executable, os.path.join(HERE, "make-brand.py"), "--check"],
                       capture_output=True, text=True)
    print("brand:", (r.stdout or r.stderr).strip())
    if r.returncode != 0:
        print("GUARD FAIL generated brand artifacts do not match brand.env")
        fail = 1
    return fail


def report():
    cur = open(os.path.join(SHELL, "index.html"), encoding="utf-8").read()
    now = facts(cur)
    if os.path.exists(BASE):
        base = json.load(open(BASE))
        for k in base:
            gone = sorted(set(base[k]) - set(now[k]))
            new = sorted(set(now[k]) - set(base[k]))
            if gone or new:
                print("NOTE shell %s moved since the baseline: %d removed, %d added"
                      % (k, len(gone), len(new)))
                if gone:
                    print("       removed: %s" % ", ".join(gone[:8]))
    t = re.sub(r"https?://[^\s\"'<>)\\]+", "", cur)
    t = re.sub(r"assets/[A-Za-z0-9_\-./]+", "", t)
    hits = [(i, l.strip()) for i, l in enumerate(t.splitlines(), 1) if re.search(r"AETHON", l)]
    for i, l in hits:
        print("NOTE shell index.html:%d visible AETHON (shell owner's copy): %s" % (i, l[:100]))
    for a in now["assets"]:
        if not os.path.exists(os.path.join(SHELL, a)):
            print("GUARD FAIL shell references an asset that is not in the image: %s" % a)
            return 1
    return 0


f = gate()
f |= report()
print("guard:", "FAILED" if f else "ok (orion-* plumbing intact, no DATUM OS, brand artifacts match)")
sys.exit(f)
