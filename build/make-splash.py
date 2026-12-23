#!/usr/bin/env python3
"""Draw the boot-menu title image (640x480).

Run by build/build.sh, every build, so the header cannot go stale: the version and the status
word come from brand.env, the same file the ISO's file name and the installer's welcome screen
come from. Paths are resolved from this file, so it runs from anywhere.
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
CHROOT = os.path.join(HERE, 'live', 'includes.chroot')
BINARY = os.path.join(HERE, 'live', 'includes.binary')
# The name is read from brand.env, the same file every other surface reads. It used to be
# typed into this file, which is how the boot menu kept saying ORION after the rename.
ENV = os.path.join(CHROOT, 'usr/share/orion/brand/brand.env')
BRAND = {}
for _line in open(ENV):
    _line = _line.strip()
    if '=' in _line and not _line.startswith('#'):
        _k, _v = _line.split('=', 1)
        BRAND[_k] = _v.strip().strip('"\'')
NAME = BRAND.get('PRODUCT_NAME', 'ORBIT')
ARABIC = BRAND.get('ARABIC_NAME', '')
HOUSE = BRAND.get('HOUSE_NAME', 'DATUM')
VERSION = BRAND.get('VERSION', '')
STATUS_EN = BRAND.get('STATUS_EN', '')
STATUS_AR = BRAND.get('STATUS_AR', '')
if not VERSION:
    sys.exit('make-splash: brand.env has no VERSION; the header would have to guess one')
STATUS = ('%s %s' % (STATUS_EN, VERSION)).strip()
STATUS_ARABIC = ('%s %s' % (STATUS_AR, VERSION)).strip()

W, H = 640, 480
bg = Image.new('RGB', (W, H), (7, 9, 22)); d = ImageDraw.Draw(bg)
for y in range(H):
    t = y / H
    d.line([(0, y), (W, y)], fill=(int(10 + 30 * t * t), int(12 + 10 * t), int(30 + 70 * t)))
glow = Image.new('RGB', (W, H), (0, 0, 0)); g = ImageDraw.Draw(glow)
g.ellipse((-80, -100, 300, 200), fill=(70, 60, 200)); g.ellipse((380, 300, 760, 560), fill=(140, 40, 170))
bg = ImageChops.add(bg, glow.filter(ImageFilter.GaussianBlur(70)).point(lambda v: int(v * 0.55)))
# The tile is his mark, taken from the product's own asset and scaled DOWN to fit
# the menu. It is never drawn, traced or rebuilt from geometry: what was here
# before was a recreation of his image, and he could see the difference.
# The 1024 tile, once it is in the tree, wins; until then the 256 of his image.
TILE_CANDIDATES = (
    os.path.join(CHROOT, 'usr/share/orion/brand/orbit-tile-512.png'),
)
tile_path = next((t for t in TILE_CANDIDATES if os.path.exists(t)), None)
if not tile_path:
    raise SystemExit('make-splash: no ORION tile in the tree; refusing to draw one')
tile = Image.open(tile_path).convert('RGBA')
if tile.width < 120 or tile.height < 120:
    raise SystemExit('make-splash: %s is smaller than the 120px the menu needs; '
                     'refusing to scale it up' % tile_path)
tile = tile.resize((120, 120), Image.LANCZOS)
# his tile is a square with its own dark ground; the menu shows it with the same
# rounded corners the rest of the product gives it. This is a mask on the paste,
# not a change to the image itself.
mask = Image.new('L', (120, 120), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, 119, 119), radius=26, fill=255)
bg.paste(tile, (40, 32), mask)
F = lambda n, s: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/' + n, s)
d = ImageDraw.Draw(bg)
d.text((190, 34), NAME, font=F('DejaVuSans-Bold.ttf', 46), fill=(255, 255, 255))
d.text((192, 92), 'by ' + HOUSE, font=F('DejaVuSans.ttf', 20), fill=(190, 185, 255))
# A stamp, not sentences. This one image is the header for every language the menu offers, so
# anything written here in words is English above a menu that is not: the French menu (run
# 50953350886) had four English lines over it, which is the "not finished" feeling the product
# is not supposed to give. What is left is proper nouns and numbers - nothing to translate, in
# any of the 98 languages the stick's page offers.
#
# What the three sentences carried is not lost. "Runs from this disk, offline" is said in the
# person's own language by the entry label ("opens the system, nothing is written"), which is
# the line a person actually chooses. The base and the kernel are here. "Preview build" is
# gone on purpose: the disc carries two version identities today - the file is orbit-os-0.9 and
# brand.env says "Version 1.0 · Aurora" - and a first screen is the wrong place to pick one.
# A date is gone for a duller reason: this image is committed, not generated at build time, so a
# date in it would be the day someone ran this script rather than the day of the build.
STAMP = 'Debian 12  ·  Linux 6.1'
d.text((192, 128), STATUS, font=F('DejaVuSans.ttf', 15), fill=(215, 218, 235))
d.text((192, 150), STAMP, font=F('DejaVuSans.ttf', 13), fill=(150, 155, 185))

# ---------- the same header in Arabic, on the right ----------
# The stick greets in English and then boots an Arabic desktop, which is the seam a person notices.
# DejaVu, the font the English is drawn with, carries no Arabic at all, so this needs a font that
# does - and the shaping, or the letters come out unjoined and the Arabic reads as broken rather
# than as Arabic. PIL only shapes when libraqm is there, so both are checked and the line says which
# one was missing instead of quietly drawing English and calling the header bilingual.
ARABIC_FONTS = (
    '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansArabic-Medium.ttf',
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf',
)
arabic_font = next((f for f in ARABIC_FONTS if os.path.exists(f)), None)
if not arabic_font:
    sys.exit('make-splash: no Arabic font on this machine (looked for %s). The header greets in '
             'both languages; install fonts-noto-core rather than ship half of it.'
             % ', '.join(os.path.basename(f) for f in ARABIC_FONTS))
elif not (ImageFont.core.HAVE_RAQM if hasattr(ImageFont.core, 'HAVE_RAQM') else False):
    sys.exit('make-splash: this PIL has no libraqm, so Arabic would be drawn unjoined. Install '
             'libraqm0 (python3-pil uses it when it is there) rather than ship half a header.')
else:
    A = lambda s: ImageFont.truetype(arabic_font, s)
    # right-aligned against the same margin the English starts from on the left
    d.text((600, 40), ARABIC, font=A(30), fill=(255, 255, 255), anchor='ra')
    d.text((600, 82), 'بقلم ' + ('داتوم' if HOUSE == 'DATUM' else HOUSE), font=A(15), fill=(190, 185, 255), anchor='ra')
    # the status and the stamp, in the Latin font: the Arabic font has no Latin letters and
    # draws every one of them as an empty box (first attempt, seen in the render), so the words
    # and numbers that are not Arabic are drawn with the font that has them. The status word
    # itself is Arabic, so it is drawn with the Arabic font and the version with the Latin one.
    d.text((600, 106), STATUS_ARABIC, font=A(14), fill=(215, 218, 235), anchor='ra')
    d.text((600, 132), STAMP, font=F('DejaVuSans.ttf', 13), fill=(150, 155, 185), anchor='ra')
    print('make-splash: the header carries both languages (%s)' % os.path.basename(arabic_font))
OUT = os.path.join(BINARY, 'isolinux', 'splash.png')
bg.save(OUT)
print('make-splash: wrote %s (%s / %s)' % (OUT, STATUS, STAMP))
