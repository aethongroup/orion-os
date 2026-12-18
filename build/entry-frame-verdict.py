#!/usr/bin/env python3
"""Say what a boot entry drew: the first lit frame, the fullest frame, or nothing.

Exit 0 when at least one captured frame has something lit on it, 3 when none does. The
distinction is the whole verdict: a screen with one colour is a screen with nothing on it,
and a captured frame is not a rendered screen.

usage: entry-frame-verdict.py <frames-dir> <entry-name>
"""
import glob
import os
import sys

from PIL import Image

# Lit, not colourful. A text screen is black with white and green on it - six colours and a
# third of the screen - so a colour count would call that blank while a white splash with
# nothing on it passes. What a person sees is whether anything is lit at all.
FLOOR = 0.02


def measure(directory):
    files = sorted(glob.glob(os.path.join(directory, "t*.ppm")))
    first, best = None, 0.0
    for path in files:
        with Image.open(path) as img:
            small = img.convert("RGB").resize((160, 100))
            px = list(small.getdata())
        lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
        if lit >= FLOOR and first is None:
            first = os.path.basename(path)[:-4]
        best = max(best, lit)
    return len(files), first, best


def main():
    directory, name = sys.argv[1], sys.argv[2]
    frames, first, best = measure(directory)
    print("frames=%d first_drawn=%s peak_lit=%.2f" % (frames, first or "none", best))
    return 0 if first else 3


if __name__ == "__main__":
    sys.exit(main())
