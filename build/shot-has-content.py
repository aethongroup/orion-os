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

# A text console is a real picture with five colours in it. GRUB's menu is blue, white,
# black and two greys; the SeaBIOS line is white on black. Counting colours called every
# one of those "one flat colour", so run 145 threw away five frames that showed exactly
# what the stage was about, and the summary blamed the capture path for it. What makes a
# frame empty is not a small palette, it is a frame where nothing is drawn: one colour,
# every pixel the same, or a handful of pixels against a field.
#
# So the test is the share of pixels that differ from the dominant colour. A blank frame
# is 0. A text screen draws glyphs - install-32b-no-network.png, mostly black with four
# lines of SeaBIOS text, has 0.3% of its pixels off the background. 0.05% sits between
# them with room on both sides.
MIN_CONTENT_FRACTION = 0.0005


def main():
    if len(sys.argv) != 2:
        print("usage: shot-has-content.py FRAME.png", file=sys.stderr)
        return 2
    path = sys.argv[1]
    try:
        from PIL import Image
    except ImportError:
        print("%s: no PIL to read it with" % path, file=sys.stderr)
        return 2
    try:
        im = Image.open(path).convert("RGB")
    except Exception as exc:                     # noqa: BLE001 - any read failure is a non-answer
        print("%s: cannot be read (%s)" % (path, exc), file=sys.stderr)
        return 2
    total = im.width * im.height
    colours = im.getcolors(maxcolors=1 << 22)
    if colours is None:
        # More distinct colours than we are willing to count is content by any measure.
        print("%s: more than %d distinct colours" % (path, 1 << 22))
        return 0
    colours.sort(reverse=True)
    dominant = colours[0][0]
    differing = total - dominant
    fraction = differing / float(total)
    if differing == 0:
        print("%s: every one of %d pixels is the same colour - an empty frame"
              % (path, total), file=sys.stderr)
        return 1
    if fraction < MIN_CONTENT_FRACTION:
        print("%s: %d of %d pixels (%.4f%%) differ from the dominant colour - too few to be a picture"
              % (path, differing, total, fraction * 100), file=sys.stderr)
        return 1
    print("%s: %d of %d pixels (%.3f%%) differ from the dominant colour, %d distinct colours"
          % (path, differing, total, fraction * 100, len(colours)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
