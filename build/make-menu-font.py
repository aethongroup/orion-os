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


def runs_of(text):
    """Split a label into runs of Arabic and non-Arabic, so each can be drawn with a font that has it."""
    runs, cur, cur_is_ar = [], "", None
    for ch in text:
        is_ar = ("\u0600" <= ch <= "\u06FF") or ("\uFE70" <= ch <= "\uFEFF")
        if cur and is_ar != cur_is_ar:
            runs.append((cur_is_ar, cur))
            cur = ""
        cur += ch
        cur_is_ar = is_ar
    if cur:
        runs.append((cur_is_ar, cur))
    return runs


def draw_mixed(text, width_cells, height, size=None):
    """Draw an Arabic label with Latin, digits and punctuation from DejaVu, right to left.

    One font cannot do this: Noto has the Arabic and none of the ASCII, DejaVu has the ASCII and no
    Arabic. Drawing the label with one of them leaves .notdef boxes where the other's characters are
    - which is what the preview showed. So the label is split into runs, each run is measured with
    its own font, and the runs are placed from the right edge inwards, with the left-to-right ones
    drawn left to right inside their slot.
    """
    if size is None:
        size = int(height * 0.72)
    runs = runs_of(text)
    fonts = {True: ImageFont.truetype(font_for("\u0627"), size),
             False: ImageFont.truetype(LATIN, int(size * 0.86))}
    probe = Image.new("L", (8, 8), 0)
    dp = ImageDraw.Draw(probe)
    widths = []
    for is_ar, run in runs:
        if is_ar:
            box = dp.textbbox((0, 0), run, font=fonts[True], anchor="ls", direction="rtl", language="ar")
        else:
            box = dp.textbbox((0, 0), run, font=fonts[False], anchor="ls")
        widths.append(box[2] - box[0])
    total = max(1, sum(widths))
    img = Image.new("L", (total, height), 0)
    d = ImageDraw.Draw(img)
    x = total
    # In a right-to-left line a bracket is mirrored: the character that opens a phrase on the right
    # is the one that looks like ")" but is typed "(". Drawing it as typed put the closing bracket of
    # "(erases disk 1 ... orion)" on the wrong side of the word, which the preview showed.
    MIRROR = str.maketrans({"(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<"})
    for (is_ar, run), w in zip(runs, widths):
        x -= w
        if not is_ar:
            run = run.translate(MIRROR)
        if is_ar:
            d.text((x, height - 2), run, font=fonts[True], fill=255, anchor="ls",
                   direction="rtl", language="ar")
        else:
            d.text((x, height - 2), run, font=fonts[False], fill=255, anchor="ls")
    cells = [img.crop((cx, 0, cx + width_cells, height)) for cx in range(0, img.width, width_cells)]
    return cells


def shape_label(text, width, height, size=None):
    """Shape a whole label with raqm and cut it into fixed-width cells.

    This is the only way a console font can carry Arabic: the letters are joined by the shaper, not
    by the font, so one glyph per character produces isolated letters in the wrong order - which is
    exactly what the first preview showed. Here the shaper draws the label, right to left, and the
    result is cut into cells of the menu's own width; each cell becomes a glyph with its own code.
    """
    if size is None:
        size = int(height * 0.72)
    probe = Image.new("L", (8, 8), 0)
    dp = ImageDraw.Draw(probe)
    f = ImageFont.truetype(font_for(text[0]), size)
    box = dp.textbbox((0, 0), text, font=f, anchor="ls", direction="rtl", language="ar")
    w = max(1, box[2] - box[0])
    img = Image.new("L", (w, height), 0)
    d = ImageDraw.Draw(img)
    d.text((-box[0], height - 2), text, font=f, fill=255, anchor="ls", direction="rtl", language="ar")
    cells = []
    for x in range(0, img.width, width):
        cells.append(img.crop((x, 0, x + width, height)))
    return cells


def preview_cells(cells, width, height, out):
    img = Image.new("RGB", (len(cells) * width + 8, height + 8), (16, 16, 60))
    for i, cell in enumerate(cells):
        img.paste(Image.merge("RGB", (cell, cell, cell)), (4 + i * width, 4))
    img = img.resize((img.width * 3, img.height * 3), Image.NEAREST)
    img.save(out)
    print("preview written to %s (%d cells of %dx%d, scaled 3x)" % (out, len(cells), width, height))


def build_with_labels(labels, width, height, size=None):
    """A font whose first 96 glyphs are ASCII, plus one glyph per cell of every shaped label.

    Returns (font_bytes, {label: bytes}) where each label's bytes are the codes that draw it. The
    menu config carries those codes, so the Arabic text lives in this file - readable - and the
    config carries only what the console can draw.
    """
    glyphs = [pack_glyph(glyph_bitmap(chr(c), width, height, size), width, height)
              for c in range(0x20, 0x80)]
    codes = {}
    for label in labels:
        cells = draw_mixed(label, width, height, size)
        idx = []
        for cell in cells:
            if len(glyphs) >= 0xFF:
                raise SystemExit("font is full at 255 glyphs; %r needs more room" % label)
            glyphs.append(pack_glyph(cell, width, height))
            idx.append(len(glyphs) - 1)
        codes[label] = bytes(idx)
    charsize = len(glyphs[0])
    header = struct.pack(">IIIIIIII", PSF2_MAGIC, 0, 32, 0, len(glyphs), charsize, height, width)
    return header + b"".join(glyphs), codes


def roundtrip(font_path, codes, width, height, out):
    """Read the font back and draw a label from its codes - what the console would put on screen."""
    data = open(font_path, "rb").read()
    magic, _ver, hdr, _flags, length, charsize, fh, fw = struct.unpack(">IIIIIIII", data[:32])
    if magic != PSF2_MAGIC or fw != width or fh != height:
        raise SystemExit("font header does not match what was asked for: %dx%d, %d glyphs" % (fw, fh, length))
    body = data[hdr:]
    cells = []
    for code in codes:
        raw = body[code * charsize:(code + 1) * charsize]
        cell = Image.new("L", (width, height), 0)
        px = cell.load()
        row_bytes = (width + 7) // 8
        for y in range(height):
            for x in range(width):
                byte = raw[y * row_bytes + (x // 8)]
                if byte & (1 << (7 - (x % 8))):
                    px[x, y] = 255
        cells.append(cell)
    preview_cells(cells, width, height, out)
    print("round-trip: %d code(s) read back out of %s and drawn" % (len(cells), font_path))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=16)
    ap.add_argument("--height", type=int, default=32)
    ap.add_argument("--size", type=int, default=0, help="point size inside the cell; 0 derives it from the cell")
    ap.add_argument("--out", required=True)
    ap.add_argument("--preview", default="")
    ap.add_argument("--label", default="", help="an Arabic label to shape, slice and preview")
    ap.add_argument("--labels", default="", help="a file of Arabic labels, one per line, to build the font from")
    ap.add_argument("--codes", default="", help="where to write the label -> byte codes JSON")
    ap.add_argument("--roundtrip", default="", help="a label to draw back from the built font's own bytes")
    a = ap.parse_args()
    a.size = a.size or None
    if a.preview:
        preview(a.preview, a.width, a.height, a.size, a.out)
        return 0
    if a.labels:
        labels = [l.rstrip("\n") for l in open(a.labels, encoding="utf-8") if l.strip()]
        data, codes = build_with_labels(labels, a.width, a.height, a.size)
        open(a.out, "wb").write(data)
        import json
        if a.codes:
            json.dump({k: list(v) for k, v in codes.items()}, open(a.codes, "w"), ensure_ascii=False, indent=1)
        print("wrote %s: %d labels, %d bytes" % (a.out, len(labels), len(data)))
        if a.roundtrip:
            roundtrip(a.out, codes[a.roundtrip], a.width, a.height, "/tmp/roundtrip.png")
        return 0
    if a.label:
        cells = draw_mixed(a.label, a.width, a.height, a.size)
        preview_cells(cells, a.width, a.height, a.out)
        return 0
    # Byte value == character, for every letter the menu can say: printable ASCII first, then
    # Latin-1, then the Arabic letters. Latin-1 is in here because the menu now speaks French,
    # Spanish, German, Italian, Dutch and Portuguese, and a label written with the wrong encoding
    # draws as empty cells - "rien n'est ecrit" with no accents is a plain word, "Ã©" is a bug.
    # A glyph the font does not carry draws as an empty cell, which is what the preview is for.
    chars = [chr(c) for c in range(0x20, 0x100)]
    chars += [chr(c) for c in range(0x0600, 0x06FF) if chr(c).isalpha()]
    data = build(chars, a.width, a.height, a.size)
    with open(a.out, "wb") as fh:
        fh.write(data)
    print("wrote %s: %d glyphs, %dx%d cells, %d bytes" % (a.out, len(chars), a.width, a.height, len(data)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
