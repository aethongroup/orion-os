#!/usr/bin/env python3
"""Print the top row of the boot menu's selection bar, or -1 if there is none.

The bar is the only large light-blue area on the boot screen. Reading its row is
how a test knows which entry is selected without trusting a keypress to have
arrived: send a key, look again, and see whether the bar moved.
"""
import sys
from PIL import Image

BAR = (115, 148, 190)
TOL = 26
MIN = 150


def main(path):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    # the boot menu is a VGA mode of at most 800 wide; a 1280 wide frame is the
    # desktop, whose light-blue window title bars look just like the selection bar
    if w > 800:
        print(-1)
        return
    px = im.load()
    for y in range(h):
        n = 0
        for x in range(0, w, 2):
            r, g, b = px[x, y]
            if abs(r - BAR[0]) <= TOL and abs(g - BAR[1]) <= TOL and abs(b - BAR[2]) <= TOL:
                n += 1
                if n >= MIN:
                    print(y)
                    return
    print(-1)


if __name__ == "__main__":
    main(sys.argv[1])
