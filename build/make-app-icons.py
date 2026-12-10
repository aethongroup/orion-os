#!/usr/bin/env python3
"""Draw one symbol per program, so no tile on the desktop is a letter.

The shell draws a program's icon when the program has one (index.html: progIco -> appIcon, and
the registry entry's "icon" resolves beside it), and falls back to the program's first letter when
it does not. The registry carried no icon field at all, so every tile on the shipped desktop was a
letter, and ليبر أوفيس and كريتا - both starting with ل - were indistinguishable.

These are drawn here, from primitives, with no download and no other program's logo: a globe for
the browser, a photo for the image editor, a brush, a nib with a curve, a page with a table, a
cube, a waveform, angle brackets, a prism, an anvil, a hexagon and a red stroke.

Each file is the whole tile, not a glyph floating on one: the shell's .lapp .ico is a 58px rounded
box that the image fills, so an icon without its own background would leave the tile transparent,
and the letter fallback it replaces paints its own colour. Every tile therefore carries a
saturated two-stop gradient of its own, which is also why the light theme cannot turn it cream:
the colour travels with the file. The glyph is white on that colour, drawn at four times the final
size and reduced, so the edges are clean at 58px.

  python3 build/make-app-icons.py [--out DIR]
"""
import argparse
import os
import sys

from PIL import Image, ImageDraw

SS = 4              # supersample factor
SIZE = 256          # final edge in px
W = SIZE * SS
INK = (255, 255, 255, 255)
# Two stops per program. Saturated on purpose: the glyph is white, so the tile behind it is the
# thing that has to hold contrast, in the dark theme and in the light one alike.
TINT = {
    "chromium":    ((46, 107, 230), (27, 75, 184)),
    "gimp":        ((47, 163, 122), (30, 122, 88)),
    "krita":       ((139, 92, 246), (109, 63, 214)),
    "inkscape":    ((79, 107, 237), (51, 72, 196)),
    "libreoffice": ((59, 111, 212), (42, 78, 158)),
    "blender":     ((240, 140, 46), (201, 102, 26)),
    "audacity":    ((47, 158, 99), (31, 122, 73)),
    "vscodium":    ((42, 168, 196), (27, 124, 147)),
    "prism":       ((168, 85, 247), (126, 34, 206)),
    "forge":       ((217, 119, 6), (162, 87, 10)),
    "eon":         ((76, 58, 140), (46, 34, 96)),
    # dark slate, so the red stroke is the only red in the tile
    "redline":     ((51, 65, 85), (30, 41, 59)),
}
INK_SOFT = (255, 255, 255, 190)
RED = (255, 74, 92, 255)
TEAL = (120, 240, 220, 255)


def canvas():
    img = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def tile(name, glyph):
    """Put the glyph on its own rounded tile: a two-stop gradient, the glyph white on top."""
    top, bottom = TINT[name]
    grad = Image.new("RGBA", (W, W))
    gd = ImageDraw.Draw(grad)
    for y in range(W):
        t = y / float(W - 1)
        gd.line([(0, y), (W, y)], fill=(
            int(top[0] + (bottom[0] - top[0]) * t),
            int(top[1] + (bottom[1] - top[1]) * t),
            int(top[2] + (bottom[2] - top[2]) * t), 255))
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.22), fill=255)
    out = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    out.alpha_composite(glyph)
    # keep the glyph inside the rounding
    rounded = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    rounded.paste(out, (0, 0), mask)
    return rounded


def finish(img, out, name):
    img = img.resize((SIZE, SIZE), Image.LANCZOS)
    path = os.path.join(out, name + ".png")
    img.save(path, optimize=True)
    return path


def rrect(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def chromium(d):
    # a globe: the ring, two meridians and the equator
    c, r = W // 2, int(W * 0.30)
    d.ellipse([c - r, c - r, c + r, c + r], outline=INK, width=int(W * 0.055))
    d.ellipse([c - r // 2, c - r, c + r // 2, c + r], outline=INK_SOFT, width=int(W * 0.035))
    d.line([c - r, c, c + r, c], fill=INK_SOFT, width=int(W * 0.035))
    d.ellipse([c - int(W * 0.055), c - int(W * 0.055), c + int(W * 0.055), c + int(W * 0.055)], fill=INK)


def gimp(d):
    # a photograph: frame, sun, two hills
    x0, y0, x1, y1 = int(W * 0.17), int(W * 0.24), int(W * 0.83), int(W * 0.76)
    rrect(d, [x0, y0, x1, y1], int(W * 0.06), outline=INK, width=int(W * 0.05))
    d.ellipse([x0 + int(W * 0.10), y0 + int(W * 0.08), x0 + int(W * 0.22), y0 + int(W * 0.20)], fill=INK)
    d.polygon([(x0 + int(W * 0.03), y1 - int(W * 0.05)), (x0 + int(W * 0.24), y0 + int(W * 0.30)),
               (x0 + int(W * 0.42), y1 - int(W * 0.05))], fill=INK_SOFT)
    d.polygon([(x0 + int(W * 0.28), y1 - int(W * 0.05)), (x0 + int(W * 0.48), y0 + int(W * 0.38)),
               (x1 - int(W * 0.04), y1 - int(W * 0.05))], fill=INK)


def krita(d):
    # a brush: handle, ferrule, a fan of bristles, and the paint it leaves
    d.line([int(W * 0.26), int(W * 0.18), int(W * 0.56), int(W * 0.48)], fill=INK, width=int(W * 0.085))
    d.polygon([(int(W * 0.52), int(W * 0.44)), (int(W * 0.66), int(W * 0.58)),
               (int(W * 0.56), int(W * 0.62)), (int(W * 0.46), int(W * 0.54))], fill=INK_SOFT)
    for dx in (-0.06, 0.0, 0.06):
        d.polygon([(int(W * (0.56 + dx)), int(W * 0.56)), (int(W * (0.60 + dx)), int(W * 0.60)),
                   (int(W * (0.52 + dx * 1.6)), int(W * 0.82))], fill=INK)
    d.arc([int(W * 0.10), int(W * 0.62), int(W * 0.62), int(W * 0.94)], 0, 120, fill=TEAL, width=int(W * 0.05))


def inkscape(d):
    # a pen nib over a bezier with two anchors
    d.polygon([(int(W * 0.28), int(W * 0.16)), (int(W * 0.50), int(W * 0.58)),
               (int(W * 0.16), int(W * 0.52))], outline=INK, width=int(W * 0.05))
    d.line([int(W * 0.33), int(W * 0.36), int(W * 0.30), int(W * 0.50)], fill=INK, width=int(W * 0.035))
    d.arc([int(W * 0.30), int(W * 0.56), int(W * 0.94), int(W * 0.94)], 180, 320, fill=INK_SOFT, width=int(W * 0.04))
    for cx, cy in ((int(W * 0.32), int(W * 0.74)), (int(W * 0.86), int(W * 0.70))):
        d.rectangle([cx - int(W * 0.035), cy - int(W * 0.035), cx + int(W * 0.035), cy + int(W * 0.035)],
                    outline=INK, width=int(W * 0.03))


def libreoffice(d):
    # a page with a folded corner, text lines and a small table
    x0, y0, x1, y1 = int(W * 0.24), int(W * 0.14), int(W * 0.76), int(W * 0.86)
    fold = int(W * 0.16)
    d.polygon([(x0, y0), (x1 - fold, y0), (x1, y0 + fold), (x1, y1), (x0, y1)], outline=INK, width=int(W * 0.05))
    d.line([x1 - fold, y0, x1 - fold, y0 + fold, x1, y0 + fold], fill=INK, width=int(W * 0.04))
    for i, yy in enumerate((0.32, 0.42)):
        d.line([x0 + int(W * 0.07), int(W * yy), x1 - int(W * 0.07), int(W * yy)], fill=INK_SOFT, width=int(W * 0.035))
    gx0, gy0 = x0 + int(W * 0.07), int(W * 0.52)
    gx1, gy1 = x1 - int(W * 0.07), int(W * 0.76)
    d.rectangle([gx0, gy0, gx1, gy1], outline=INK, width=int(W * 0.035))
    d.line([gx0, (gy0 + gy1) // 2, gx1, (gy0 + gy1) // 2], fill=INK, width=int(W * 0.03))
    d.line([(gx0 + gx1) // 2, gy0, (gx0 + gx1) // 2, gy1], fill=INK, width=int(W * 0.03))


def blender(d):
    # an isometric cube: three faces, three shades
    top = [(W // 2, int(W * 0.16)), (int(W * 0.84), int(W * 0.34)), (W // 2, int(W * 0.52)), (int(W * 0.16), int(W * 0.34))]
    left = [(int(W * 0.16), int(W * 0.34)), (W // 2, int(W * 0.52)), (W // 2, int(W * 0.86)), (int(W * 0.16), int(W * 0.68))]
    right = [(int(W * 0.84), int(W * 0.34)), (W // 2, int(W * 0.52)), (W // 2, int(W * 0.86)), (int(W * 0.84), int(W * 0.68))]
    d.polygon(top, fill=INK)
    d.polygon(left, fill=INK_SOFT)
    d.polygon(right, outline=INK, width=int(W * 0.04))


def audacity(d):
    # a waveform: bars of different heights, symmetric about the middle
    mid = W // 2
    heights = (0.18, 0.34, 0.52, 0.30, 0.62, 0.40, 0.24)
    n = len(heights)
    slot = int(W * 0.72 / n)
    x = int(W * 0.14)
    for h in heights:
        half = int(W * h / 2)
        rrect(d, [x, mid - half, x + int(slot * 0.55), mid + half], int(W * 0.02), fill=INK)
        x += slot


def vscodium(d):
    # angle brackets and a slash
    d.line([int(W * 0.34), int(W * 0.30), int(W * 0.14), int(W * 0.50), int(W * 0.34), int(W * 0.70)],
           fill=INK, width=int(W * 0.055), joint="curve")
    d.line([int(W * 0.66), int(W * 0.30), int(W * 0.86), int(W * 0.50), int(W * 0.66), int(W * 0.70)],
           fill=INK, width=int(W * 0.055), joint="curve")
    d.line([int(W * 0.56), int(W * 0.22), int(W * 0.44), int(W * 0.78)], fill=INK_SOFT, width=int(W * 0.045))


def prism(d):
    # a triangle with a beam entering white and leaving in three colours
    tri = [(W // 2, int(W * 0.26)), (int(W * 0.66), int(W * 0.72)), (int(W * 0.34), int(W * 0.72))]
    d.polygon(tri, outline=INK, width=int(W * 0.045))
    d.line([int(W * 0.08), int(W * 0.40), int(W * 0.44), int(W * 0.56)], fill=INK, width=int(W * 0.04))
    for i, col in enumerate((RED, INK, TEAL)):
        d.line([int(W * 0.60), int(W * 0.60), int(W * 0.94), int(W * 0.44 + i * int(W * 0.10))],
               fill=col, width=int(W * 0.035))


def forge(d):
    # an anvil: a working face with a horn, a waist, and a foot, plus two sparks
    face_y = int(W * 0.46)
    d.polygon([(int(W * 0.16), face_y), (int(W * 0.74), face_y), (int(W * 0.90), face_y + int(W * 0.02)),
               (int(W * 0.74), face_y + int(W * 0.12)), (int(W * 0.62), face_y + int(W * 0.12)),
               (int(W * 0.62), face_y + int(W * 0.12))], fill=INK)
    d.polygon([(int(W * 0.38), face_y + int(W * 0.12)), (int(W * 0.62), face_y + int(W * 0.12)),
               (int(W * 0.56), face_y + int(W * 0.26)), (int(W * 0.60), face_y + int(W * 0.30)),
               (int(W * 0.38), face_y + int(W * 0.30)), (int(W * 0.42), face_y + int(W * 0.26))], fill=INK_SOFT)
    d.polygon([(int(W * 0.30), face_y + int(W * 0.30)), (int(W * 0.70), face_y + int(W * 0.30)),
               (int(W * 0.66), face_y + int(W * 0.38)), (int(W * 0.34), face_y + int(W * 0.38))], fill=INK)
    d.ellipse([int(W * 0.56), int(W * 0.16), int(W * 0.62), int(W * 0.22)], fill=TEAL)
    d.ellipse([int(W * 0.68), int(W * 0.24), int(W * 0.73), int(W * 0.29)], fill=TEAL)
    d.line([int(W * 0.32), int(W * 0.20), int(W * 0.44), int(W * 0.34)], fill=INK_SOFT, width=int(W * 0.035))


def eon(d):
    # a layered hexagon with a lit core
    import math
    for scale, ink in ((0.34, INK), (0.20, INK_SOFT)):
        pts = []
        for k in range(6):
            a = math.radians(60 * k - 30)
            pts.append((W // 2 + int(W * scale * math.cos(a)), W // 2 + int(W * scale * math.sin(a))))
        d.polygon(pts, outline=ink, width=int(W * 0.045))
    r = int(W * 0.075)
    d.ellipse([W // 2 - r, W // 2 - r, W // 2 + r, W // 2 + r], fill=TEAL)


def redline(d):
    # a red correction stroke with two tick marks
    d.line([int(W * 0.16), int(W * 0.68), int(W * 0.84), int(W * 0.40)], fill=(255, 92, 108, 255), width=int(W * 0.09))
    for x, y in ((0.30, 0.50), (0.52, 0.42)):
        d.line([int(W * x), int(W * (y - 0.10)), int(W * x), int(W * (y + 0.10))], fill=INK_SOFT, width=int(W * 0.04))


DRAW = {
    "chromium": chromium, "gimp": gimp, "krita": krita, "inkscape": inkscape,
    "libreoffice": libreoffice, "blender": blender, "audacity": audacity,
    "vscodium": vscodium, "prism": prism, "forge": forge, "eon": eon, "redline": redline,
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "app-icons"))
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    written = []
    for name in sorted(DRAW):
        glyph, d = canvas()
        DRAW[name](d)
        written.append(finish(tile(name, glyph), args.out, name))
    total = sum(os.path.getsize(p) for p in written)
    print("wrote %d icons to %s (%d bytes)" % (len(written), args.out, total))
    for p in written:
        print("  %-28s %6d" % (os.path.basename(p), os.path.getsize(p)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
