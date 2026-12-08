#!/usr/bin/env python3
"""Draw the ORION boot-menu title image (640x480). Run from build/: python3 make-splash.py"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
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
    'live/includes.chroot/usr/share/orion/brand/orion-tile-1024.png',
    'live/includes.chroot/usr/share/orion/shell/assets/orion-4-256.png',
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
d.text((190, 34), 'ORION', font=F('DejaVuSans-Bold.ttf', 46), fill=(255, 255, 255))
d.text((192, 92), 'by DATUM', font=F('DejaVuSans.ttf', 20), fill=(190, 185, 255))
d.text((192, 128), 'Preview build', font=F('DejaVuSans.ttf', 14), fill=(215, 218, 235))
d.text((192, 150), 'Built on Debian 12 (bookworm), Linux 6.1', font=F('DejaVuSans.ttf', 12), fill=(150, 155, 185))
d.text((192, 168), 'Live system: runs from this disk, offline', font=F('DejaVuSans.ttf', 12), fill=(150, 155, 185))
bg.save('live/includes.binary/isolinux/splash.png')
