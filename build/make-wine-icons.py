#!/usr/bin/env python3
"""The icon each Windows program gets in the launcher.

A Windows program installed under Wine used to land in the launcher with Icon=wine, so four
different programs were four identical wine glasses - a list where every row looks the same
is a list you cannot find anything in. There is no brand artwork in this repo, so each
program gets its own tile: its own colour, its own initial. The tile is a picture of nothing
but the program's name, which is the one thing about it that is certainly true.

Run it to rewrite the PNGs in build/live/includes.chroot/usr/share/icons/hicolor/.
"""
import os
from PIL import Image, ImageDraw, ImageFont

OUT = "build/live/includes.chroot/usr/share/icons/hicolor"
# id -> (letter, background, foreground)
PROGRAMS = {
    "whatsapp": ("W", (37, 211, 102), (7, 20, 12)),
    "teams": ("T", (70, 92, 190), (255, 255, 255)),
    "steam": ("S", (23, 42, 66), (198, 214, 236)),
    "winrar": ("R", (90, 40, 130), (255, 255, 255)),
}
SIZES = (48, 128, 256)


def tile(letter, bg, fg, size):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = max(1, size // 16)
    d.rounded_rectangle([pad, pad, size - pad, size - pad], radius=size // 5, fill=bg + (255,))
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                                  int(size * 0.58))
    except Exception:
        font = ImageFont.load_default()
    box = d.textbbox((0, 0), letter, font=font)
    d.text(((size - (box[2] - box[0])) / 2 - box[0], (size - (box[3] - box[1])) / 2 - box[1]),
           letter, font=font, fill=fg + (255,))
    return img


for pid, (letter, bg, fg) in PROGRAMS.items():
    for size in SIZES:
        d = os.path.join(OUT, "%dx%d" % (size, size), "apps")
        os.makedirs(d, exist_ok=True)
        p = os.path.join(d, "orion-wine-%s.png" % pid)
        tile(letter, bg, fg, size).save(p)
        print("wrote %s (%d bytes)" % (p, os.path.getsize(p)))
