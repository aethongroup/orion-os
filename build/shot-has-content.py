#!/usr/bin/env python3
"""Does this frame show anything, or is it one colour?

A file that exists is not a proof of anything. Run 48028503317 printed
"install-write ... install-28-install.png proven" and that frame was 3 KB of pure
black: the installer draws on a text console, so the framebuffer capture came back
empty. Existence and size were the whole check, and both passed on nothing.

Exit 0 when the frame has real content, 1 when it does not, 2 when it cannot be read.

usage: python3 build/shot-has-content.py FRAME.png
"""
import sys

MIN_COLOURS = 24
MIN_SPREAD = 3.0


def main():
    if len(sys.argv) != 2:
        print("usage: shot-has-content.py FRAME.png", file=sys.stderr)
        return 2
    path = sys.argv[1]
    try:
        from PIL import Image, ImageStat
    except ImportError:
        print("%s: no PIL to read it with" % path, file=sys.stderr)
        return 2
    try:
        im = Image.open(path).convert("RGB")
    except Exception as exc:                     # noqa: BLE001 - any read failure is a non-answer
        print("%s: cannot be read (%s)" % (path, exc), file=sys.stderr)
        return 2
    stat = ImageStat.Stat(im)
    spread = sum(stat.stddev) / 3.0
    colours = im.getcolors(maxcolors=1 << 20)
    distinct = len(colours) if colours else (1 << 20)
    if distinct < MIN_COLOURS or spread < MIN_SPREAD:
        print("%s: %d distinct colours, spread %.1f - one colour, not a picture"
              % (path, distinct, spread), file=sys.stderr)
        return 1
    print("%s: %d distinct colours, spread %.1f" % (path, distinct, spread))
    return 0


if __name__ == "__main__":
    sys.exit(main())
