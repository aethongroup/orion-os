#!/usr/bin/env python3
"""The palette seed the machine injects into the shell has to carry every setting
the shell itself defaults to.

This exists because of a real defect: a seed that wrote only the three keys it
cared about left the shell with no `look`, and the launcher drew every label with
no icons above it. The colours were fine and the screen was broken, which no
contrast floor would ever catch. So the seed is compared against the shell's own
default settings here, at build time, instead of on a screen.

    python3 build/check-shell-seed.py
"""
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHROOT = os.path.join(HERE, "live/includes.chroot")
INDEX = os.path.join(CHROOT, "usr/share/orion/shell/index.html")
ENGINE = os.path.join(CHROOT, "usr/local/bin/orion-palette")
PAL_DIR = os.path.join(CHROOT, "usr/share/orion/palette")


def shell_defaults():
    html = open(INDEX, encoding="utf-8", errors="replace").read(4_000_000)
    m = re.search(r"settings:\{([a-z_]+:'[^']*'(?:,[a-z_]+:[^,}]*)+)", html)
    if not m:
        return None
    keys = set()
    for part in m.group(1).split(","):
        if ":" in part:
            keys.add(part.split(":", 1)[0].strip())
    return keys


def main():
    keys = shell_defaults()
    if not keys:
        print("FAIL: could not find the shell's default settings in index.html")
        return 1
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, HOME=home, ORION_PALETTE_DIR=PAL_DIR)
        out = subprocess.run([sys.executable, ENGINE, "bootstrap"], env=env,
                             capture_output=True, text=True, timeout=60)
        if out.returncode != 0:
            print("FAIL: the palette engine could not produce a seed: %s" % out.stderr.strip()[:200])
            return 1
        seed = out.stdout
    problems = []
    if seed.count("<script>") != seed.count("</script>"):
        problems.append("the seed has %d <script> and %d </script>: an unclosed block is "
                        "a script that never runs" % (seed.count("<script>"), seed.count("</script>")))
    m = re.search(r"d=\{([^}]*)\}", seed)
    seeded = set()
    if m:
        for part in m.group(1).split(","):
            if ":" in part:
                seeded.add(part.split(":", 1)[0].strip())
    else:
        problems.append("the seed does not carry a defaults object at all")
    missing = sorted(keys - seeded)
    if missing:
        problems.append("the shell defaults these settings and the seed does not set them: %s"
                        % ", ".join(missing))
    if "WALLMOTION" not in seed:
        problems.append("the seed does not hand the accent to the wallpaper engine, so the "
                        "wallpaper would keep its own hardcoded colour")
    if problems:
        for p in problems:
            print("FAIL: %s" % p)
        return 1
    print("seed carries all %d of the shell's settings and the wallpaper palette" % len(keys))
    return 0


if __name__ == "__main__":
    sys.exit(main())
