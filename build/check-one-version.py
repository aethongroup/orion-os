#!/usr/bin/env python3
"""One product, one version: no code spells the ISO's file name itself.

The version lived in two places that disagreed. build/build.sh named the image after one
number and brand.env's version line said another ("Version 1.0 · Aurora"), which make-brand.py
drew on the installer's welcome screen - so a person who downloaded the 0.9 image was told they
had 1.0. Fixing
the two places would not have fixed the defect: the defect is that a number was written down
more than once. The version now lives in brand.env, build/iso-name.sh derives the file name
from it, and the build header and the welcome banner read the same key.

This is what keeps it that way. It fails on a name typed into a script, a workflow or a tool,
and it fails on brand.env losing the key the rest of it reads.

A line that is a comment is not a copy of the name: the comments in iso-name.sh, brand.env and
make-splash.py explain what went wrong, and they have to be able to say it.

usage: check-one-version.py [tree-root]
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent)
ENV = ROOT / "build/live/includes.chroot/usr/share/orion/brand/brand.env"

# Code that builds, names, publishes or boots the image. Prose is not checked: a page that tells
# a person which file they downloaded is describing a file they already have, and the release
# notes are generated with the name the run actually built.
PATTERNS = ("build/**/*.sh", "build/**/*.py", "tools/ci/*.sh", "tools/ci/*.py",
            ".github/workflows/*.yml")
NAME = re.compile(r"(orbit|orion)-os-[0-9][0-9.]*-amd64")

problems = []

if not ENV.is_file():
    problems.append("%s is missing" % ENV)
else:
    env = {}
    for line in ENV.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"\'')
    if not env.get("VERSION"):
        problems.append("brand.env has no VERSION: nothing can name the image")

    for pattern in PATTERNS:
        for path in sorted(ROOT.glob(pattern)):
            if path.name.endswith(".orig"):
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                stripped = line.strip()
                if stripped.startswith("#"):
                    continue
                if NAME.search(line):
                    problems.append("%s:%d spells the image's name: %s"
                                    % (path.relative_to(ROOT), number, stripped[:120]))

if problems:
    print("REFUSED: the image's version is written down more than once, or cannot be read:")
    for p in problems:
        print("  %s" % p)
    print("  The version lives in brand.env. build/iso-name.sh prints the file name derived from")
    print("  it; call that instead of typing the name.")
    sys.exit(1)

print("PASS: brand.env carries the version (%s) and no build, publish or proof script spells the "
      "image's name itself" % env.get("VERSION"))
