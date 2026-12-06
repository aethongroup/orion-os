#!/usr/bin/env python3
"""Draw the ORION boot-menu title image (640x480). Run from build/: python3 make-splash.py"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
W, H = 640, 480
bg = Image.new('RGB', (W, H), (7, 9, 22)); d = ImageDraw.Draw(bg)
for y in range(H):
    t = y / H
    d.line([(0, y), (W, y)], fill=(int(10 + 30 * t * t), int(12 + 10 * t), int(30 + 70 * t)))
glow = Image.new('RGB', (W, H), (0, 0, 0)); g = ImageDraw.Draw(glow)
g.ellipse((-80, -100, 300, 200), fill=(70, 60, 200)); g.ellipse((380, 300, 760, 560), fill=(140, 40, 170))
bg = ImageChops.add(bg, glow.filter(ImageFilter.GaussianBlur(70)).point(lambda v: int(v * 0.55)))
tile = Image.open('live/includes.chroot/usr/share/orion/shell/assets/orion.png').convert('RGBA').resize((120, 120), Image.LANCZOS)
bg.paste(tile, (40, 32), tile)
F = lambda n, s: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/' + n, s)
d = ImageDraw.Draw(bg)
d.text((190, 34), 'ORION', font=F('DejaVuSans-Bold.ttf', 46), fill=(255, 255, 255))
d.text((192, 92), 'by DATUM', font=F('DejaVuSans.ttf', 20), fill=(190, 185, 255))
d.text((192, 128), 'Preview build', font=F('DejaVuSans.ttf', 14), fill=(215, 218, 235))
d.text((192, 150), 'Built on Debian 12 (bookworm), Linux 6.1', font=F('DejaVuSans.ttf', 12), fill=(150, 155, 185))
d.text((192, 168), 'Live system: runs from this disk, offline', font=F('DejaVuSans.ttf', 12), fill=(150, 155, 185))
bg.save('live/includes.binary/isolinux/splash.png')
