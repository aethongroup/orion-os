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
    python3 build/guard.py --record   # re-record the baseline from the vendored shell

The baseline was recorded once, by hand, when this guard was written in commit 2cf3274,
and never again. By run 48257988233 it described a tree that does not exist: four storage
keys the shell never had (it keeps everything in one orion.v1 blob) and seven bare asset
names that are really assets/<wall>/<name>-d.svg. A guard that diffs against a baseline
from a different tree reports drift that is not there and hides drift that is, which is the
same fault as a check that reads the wrong pixel. fetch-shell.py re-records it on every
re-vendor, so it cannot fall behind again.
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
            # The baseline is a mirror of the shell's own internals, so it carries the
            # shell owner's datum-* URLs and ids by design. Policing it here would mean
            # the gate fails on the record of someone else's tree rather than on ours.
            if os.path.abspath(p) in (SELF, BASE) or os.path.getsize(p) > 4_000_000:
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


def datum_tokens(text):
    """Every DATUM-looking token, lowercased, in the order it appears."""
    return [m.group(0).lower() for m in re.finditer(r"datum[-_][A-Za-z0-9_.\-]*", text, re.I)]


def patch_rename(path):
    """A PATCH IS A QUOTATION, SO THE QUESTION IS WHAT IT CHANGES, NOT WHAT IT CONTAINS.

    Measured 2026-12-25: build/shell-patches/0010-fill-de-fr-cy-against-v845.patch was refused with
    "plumbing renamed" because the German value "DATUM-Firmware 1.0" sits in the pack, and the packs are
    single-line JSON - so every patch to one rewrites the whole line and quotes that value on both sides.
    The guard's subject is a rename: a token that leaves on a '-' line and does not come back on a '+'.
    A token quoted on both sides is preserved content, and the shell's own tree is explicitly other
    people's - OTHER_PEOPLES already excludes it from this scan for the same reason.
    """
    removed, added = [], []
    for line in open(path, encoding="utf-8", errors="replace").read().splitlines():
        if line.startswith("--- ") or line.startswith("+++ "):
            continue
        if line.startswith("-"):
            removed += datum_tokens(line[1:])
        elif line.startswith("+"):
            added += datum_tokens(line[1:])
    gone = sorted(set(removed) - set(added))
    came = sorted(set(added) - set(removed))
    return gone, came


def gate():
    fail = 0
    for path, text in text_files():
        rel = os.path.relpath(path, ROOT)
        if path.endswith(".patch"):
            gone, came = patch_rename(path)
            for tok in gone:
                print("GUARD FAIL %s plumbing renamed away: %s" % (rel, tok))
                fail = 1
            for tok in came:
                print("GUARD FAIL %s plumbing renamed to: %s" % (rel, tok))
                fail = 1
            continue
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


def record():
    """Write the baseline from the shell this image actually carries."""
    cur = open(os.path.join(SHELL, "index.html"), encoding="utf-8").read()
    now = facts(cur)
    with open(BASE, "w", encoding="utf-8") as fh:
        json.dump(now, fh, indent=2, sort_keys=True)
        fh.write("\n")
    print("guard baseline re-recorded from the vendored shell: %d ids, %d urls, "
          "%d storage keys, %d assets"
          % (len(now["ids"]), len(now["urls"]), len(now["storage_keys"]), len(now["assets"])))
    return 0


if "--record" in sys.argv:
    sys.exit(record())

f = gate()
f |= report()
print("guard:", "FAILED" if f else "ok (orion-* plumbing intact, no DATUM OS, brand artifacts match)")
sys.exit(f)
