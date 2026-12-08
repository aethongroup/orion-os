#!/usr/bin/env python3
"""Every palette ORION may pick, checked for legibility before it can ship.

A palette is picked fresh on each boot, so nobody chooses it and nobody can look
away from a bad one: a colour set that reads badly in Arabic or English, on a
light or a dark surface, would be a defect that appears on its own. This checks
each palette in both surface sets against the WCAG contrast floors and fails the
build if any pair is under them, so "legible in every one it picks" is a property
of the shipped set rather than a hope.

    python3 build/check-palettes.py [--quiet]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PALETTES = os.path.join(HERE, "live/includes.chroot/usr/share/orion/palette/palettes.json")

# what must stay readable, and the floor for each pair
RULES = [
    ("tx", "bg", 7.0, "body text on the background"),
    ("tx", "bg2", 7.0, "body text on a raised surface"),
    ("tx2", "bg", 4.5, "secondary text on the background"),
    ("tx2", "bg2", 4.5, "secondary text on a raised surface"),
    ("ac", "bg", 4.5, "accent text and icons on the background"),
    ("ac", "bg2", 4.5, "accent text and icons on a raised surface"),
    # A label on an accent button is the background ink, not the paper colour: the
    # accent is a light surface, so "bg on ac" is the pair that has to hold. Asking
    # for the light text colour on the accent as well would demand a mid-grey accent
    # in every palette, which is how a palette set ends up looking like one palette.
    ("bg", "ac", 4.5, "a label on an accent button"),
    ("ac2", "bg", 3.0, "the second accent, used as decoration"),
]


def lum(hex_colour):
    h = hex_colour.lstrip("#")
    parts = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    f = [(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4) for c in parts]
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]


def ratio(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def main():
    quiet = "--quiet" in sys.argv
    doc = json.load(open(PALETTES))
    bad = 0
    for pal in doc["palettes"]:
        name = pal["name"]
        for mode in ("dark", "light"):
            cols = pal[mode]
            worst = []
            for fg, bg, floor, what in RULES:
                got = ratio(cols[fg], cols[bg])
                ok = got >= floor
                if not ok:
                    bad += 1
                worst.append((got, floor, ok, "%s on %s: %s" % (fg, bg, what)))
            walls = pal.get("wall" if mode == "dark" else "wall_light") or {}
            for key in ("a", "b", "c"):
                if key in walls:
                    got = ratio(cols["tx"], walls[key])
                    ok = got >= 3.0
                    if not ok:
                        bad += 1
                    worst.append((got, 3.0, ok, "tx on wall.%s" % key))
            if quiet:
                continue
            print("%-8s %-5s  %s" % (name, mode, "  ".join(
                ("%.1f%s" % (g, "" if o else "!!")) for g, _f, o, _w in worst)))
            for g, f, o, w in worst:
                if not o:
                    print("        FAIL %.2f < %.1f  %s" % (g, f, w))
    if bad:
        print("\n%d contrast pairs are under their floor. A palette that cannot be read is "
              "not shipped: fix the colours or take the palette out." % bad)
        return 1
    print("\nall %d palettes legible in dark and light" % len(doc["palettes"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
