#!/usr/bin/env python3
"""Build a PSF2 console font for the boot menu, and prove what it draws.

Why this exists: the menu's entry labels are drawn by isolinux/vesamenu with its built-in VGA font,
which carries no Arabic at all. The only way to put Arabic in the entry labels is to ship a font,
and before spending a build on Arabic glyphs there is one question that decides the whole approach:
does this bootloader accept a font whose cells are wider than the 8 pixels the VGA font uses? Arabic
set in 8-pixel cells is not readable - the letters need width to join.

So this builds a PSF2 font at a chosen cell size and can render a label with the exact bitmaps it
wrote, so a person can look at what the console would draw instead of trusting the code that writes
it.

  python3 make-menu-font.py --width 16 --height 32 --out live/includes.binary/isolinux/orion-16.psf
  python3 make-menu-font.py --preview "Run ORION" --width 16 --height 32 --out /tmp/preview.png
"""
import argparse
import os
import struct
import sys

from PIL import Image, ImageDraw, ImageFont

LATIN = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
LATIN_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
ARABIC_CANDIDATES = (
    "/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf",
)

PSF2_MAGIC = 0x72B54A86


def font_for(ch):
    """Arabic goes to the Arabic font, everything else to DejaVu, which carries Latin and digits."""
    if "\u0600" <= ch <= "\u06FF" or "\uFE70" <= ch <= "\uFEFF":
        for path in ARABIC_CANDIDATES:
            if os.path.exists(path):
                return path
        raise SystemExit("no Arabic font on this machine; cannot build an Arabic-capable menu font")
    return LATIN


def glyph_bitmap(ch, width, height, size=None):
    """One character, drawn to a 1-bit cell of the requested size and centred in it.

    The point size is derived from the cell unless one is given: a glyph wider than its cell is
    clipped, and the first preview proved that by cutting the round letters in half. A Latin glyph
    needs about 0.6 of the cell height, an Arabic letter rather more of it.
    """
    img = Image.new("L", (width, height), 0)
    d = ImageDraw.Draw(img)
    if size is None:
        size = int(height * (0.72 if font_for(ch) != LATIN else 0.58))
    f = ImageFont.truetype(font_for(ch), size)
    box = d.textbbox((0, 0), ch, font=f, anchor="ls")
    x = max(0, (width - (box[2] - box[0])) // 2 - box[0])
    d.text((x, height - 2), ch, font=f, fill=255, anchor="ls")
    return img


def pack_glyph(img, width, height):
    """PSF2 stores each row left to right, most significant bit first, padded to whole bytes."""
    row_bytes = (width + 7) // 8
    out = bytearray()
    px = img.load()
    for y in range(height):
        bits = 0
        for x in range(width):
            if px[x, y] > 127:
                bits |= 1 << (7 - (x % 8))
            if x % 8 == 7:
                out.append(bits)
                bits = 0
        if width % 8:
            out.append(bits)
        # a row shorter than row_bytes would corrupt every glyph after it
        while len(out) % row_bytes:
            out.append(0)
    return bytes(out)


def build(chars, width, height, size):
    glyphs = [pack_glyph(glyph_bitmap(c, width, height, size), width, height) for c in chars]
    charsize = len(glyphs[0])
    header = struct.pack(">IIIIIIII", PSF2_MAGIC, 0, 32, 0, len(glyphs), charsize, height, width)
    return header + b"".join(glyphs)


def preview(text, width, height, size, out):
    """Draw the text with the exact bitmaps this font would write, at the console's cell size."""
    cells = [glyph_bitmap(c, width, height, size) for c in text]
    pad = 4
    img = Image.new("RGB", (len(cells) * width + pad * 2, height + pad * 2), (16, 16, 60))
    for i, cell in enumerate(cells):
        img.paste(Image.merge("RGB", (cell, cell, cell)), (pad + i * width, pad))
    img = img.resize((img.width * 3, img.height * 3), Image.NEAREST)
    img.save(out)
    print("preview written to %s (%dx%d cells of %dx%d, scaled 3x so it can be read)"
          % (out, len(cells), 1, width, height))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=16)
    ap.add_argument("--height", type=int, default=32)
    ap.add_argument("--size", type=int, default=0, help="point size inside the cell; 0 derives it from the cell")
    ap.add_argument("--out", required=True)
    ap.add_argument("--preview", default="")
    a = ap.parse_args()
    a.size = a.size or None
    if a.preview:
        preview(a.preview, a.width, a.height, a.size, a.out)
        return 0
    # The printable ASCII range first, so byte value == character for everything the menu already
    # says in English, then the Arabic letters the labels need. A glyph the font does not carry
    # draws as an empty cell, which is exactly what the preview is for.
    chars = [chr(c) for c in range(0x20, 0x7F)]
    chars += [chr(c) for c in range(0x0600, 0x06FF) if chr(c).isalpha()]
    data = build(chars, a.width, a.height, a.size)
    with open(a.out, "wb") as fh:
        fh.write(data)
    print("wrote %s: %d glyphs, %dx%d cells, %d bytes" % (a.out, len(chars), a.width, a.height, len(data)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
