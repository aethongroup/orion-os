#!/usr/bin/env python3
"""Render ORION's own wallpaper set: ten designs, each in dark, light and phone form.

These are ours - drawn here, by arithmetic, from the shell's own palette. Nothing is
downloaded, so there is no licence to argue about and no third party to credit.

The names are the ones index.html already asks for, so the picker that ships finds a real
picture behind every tile instead of a 404. Every file is rendered at the size the shell
runs at: 2560x1440 for the desktop, 1080x1920 for the phone. Nothing is a stretched
thumbnail.

  make-wallpapers.py <out-dir>
"""
import math
import os
import sys

import numpy as np
from PIL import Image

DESKTOP = (2560, 1440)
PHONE = (1080, 1920)

# The shell's own grounds. Dark is the default; light is the same composition lifted.
GROUND = {"dark": (7, 10, 18), "light": (244, 246, 250)}
ACCENTS = {
    "dark": [(64, 132, 255), (120, 92, 255), (46, 196, 182), (255, 122, 89)],
    "light": [(38, 92, 210), (96, 64, 200), (20, 150, 140), (214, 88, 56)],
}


def canvas(size):
    w, h = size
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return x / max(w - 1, 1), y / max(h - 1, 1), w, h


TONE = "dark"


def blend(base, layer, amount):
    # Light grounds swallow colour, so the same layer has to be laid on thicker there.
    if TONE == "light":
        amount = np.clip(amount * 1.8, 0.0, 0.88)
    return base * (1.0 - amount[..., None]) + layer * amount[..., None]


def soft(edge, feather):
    """A 0..1 ramp that turns on around `edge` with a soft width."""
    return 1.0 / (1.0 + np.exp(-(edge) / max(feather, 1e-6)))


def grad_ground(x, y, tone):
    g = np.array(GROUND[tone], dtype=np.float32)
    top = g * (1.12 if tone == "dark" else 1.03)
    bottom = g * (0.72 if tone == "dark" else 0.94)
    t = (0.35 * y + 0.15 * (1 - x))[..., None]
    return top * (1 - t) + bottom * t


def ridge(x, y, freq, phase, amp, base, width):
    """A band following a sine of x, softened into a wide ribbon."""
    line = base + amp * np.sin(freq * x * 2 * math.pi + phase)
    d = np.abs(y - line)
    return np.clip(1.0 - d / width, 0, 1) ** 2


def render(name, tone, size):
    global TONE
    TONE = tone
    x, y, w, h = canvas(size)
    acc = ACCENTS[tone]
    img = grad_ground(x, y, tone)
    a0 = np.array(acc[0], dtype=np.float32)
    a1 = np.array(acc[1], dtype=np.float32)
    a2 = np.array(acc[2], dtype=np.float32)

    if name == "fold-sweep":
        bands = sum(ridge(x, y, 1.1, 0.6 * i, 0.20, 0.28 + 0.14 * i, 0.20) for i in range(4))
        img = blend(img, a0, np.clip(bands, 0, 1) * (0.55 if tone == "dark" else 0.35))
        img = blend(img, a1, np.clip(ridge(x, y, 0.7, 2.1, 0.26, 0.62, 0.26), 0, 1) * 0.45)

    elif name == "layer-waves":
        for i in range(6):
            r = ridge(x, y, 0.8 + 0.12 * i, 1.7 * i, 0.05 + 0.012 * i, 0.16 + 0.14 * i, 0.11)
            img = blend(img, a0 if i % 2 else a2, r * (0.30 if tone == "dark" else 0.22))

    elif name == "twist-loop":
        cx, cy = 0.5, 0.52
        ang = np.arctan2(y - cy, x - cx)
        rad = np.hypot((x - cx) * (w / h), y - cy)
        loop = np.abs(np.sin(3.0 * ang + 5.0 * rad - 1.2))
        band = np.clip(1.0 - loop / 0.22, 0, 1) ** 2 * np.clip(1.6 - rad * 2.2, 0, 1)
        img = blend(img, a1, band * (0.75 if tone == "dark" else 0.5))
        img = blend(img, a0, np.clip(1.0 - np.hypot(x - 0.28, y - 0.3) * 2.6, 0, 1) * 0.28)

    elif name == "silk-folds":
        f = np.sin(6.0 * x + 2.2 * np.sin(3.1 * y)) * 0.5 + 0.5
        f = f ** 1.6
        img = blend(img, a0, f * (0.42 if tone == "dark" else 0.26))
        img = blend(img, a2, np.clip(ridge(x, y, 0.35, 0.4, 0.3, 0.74, 0.3), 0, 1) * 0.3)

    elif name == "bloom":
        cx, cy = 0.62, 0.42
        d = np.hypot((x - cx) * (w / h), (y - cy))
        glow = np.clip(1.0 - d / 0.55, 0, 1) ** 2.2
        img = blend(img, a1, glow * (0.85 if tone == "dark" else 0.55))
        img = blend(img, a0, np.clip(1.0 - d / 0.22, 0, 1) ** 2 * 0.7)
        petals = np.abs(np.sin(7.0 * np.arctan2(y - cy, x - cx))) ** 3
        img = blend(img, a2, petals * np.clip(1.0 - d / 0.5, 0, 1) * 0.18)

    elif name == "night-glow":
        sig = 0.055 if tone == "dark" else 0.115
        horizon = np.exp(-((y - 0.72) ** 2) / (2 * sig ** 2))
        img = blend(img, a2, horizon * (0.55 if tone == "dark" else 0.40))
        core = 0.02 if tone == "dark" else 0.055
        img = blend(img, a0, np.exp(-((y - 0.70) ** 2) / (2 * core ** 2))
                    * (0.45 if tone == "dark" else 0.22))
        stars = np.zeros_like(x)
        rng = np.random.default_rng(20260808)
        for _ in range(220):
            sx, sy = rng.random(), rng.random() * 0.66
            stars += np.exp(-(((x - sx) ** 2) + ((y - sy) ** 2)) / (2 * 0.0016 ** 2))
        img = blend(img, np.full_like(img, 255.0 if tone == "light" else 230.0),
                    np.clip(stars, 0, 1) * (0.55 if tone == "dark" else 0.18))

    elif name == "cascade":
        for i in range(9):
            off = i / 9.0
            period = 0.30 + 0.05 * ((i * 7) % 5) / 4.0
            width = 0.045 + 0.030 * ((i * 3) % 4) / 3.0
            slope = 0.55 + 0.10 * ((i * 5) % 3) / 2.0
            band = np.clip(1.0 - np.abs(((y - (x * slope + off)) % period) - period / 2) / width,
                           0, 1) ** 1.3
            img = blend(img, a0 if i % 3 else a1, band * (0.26 if tone == "dark" else 0.10))

    elif name == "orbit-arcs":
        cx, cy = 0.5, 0.55
        d = np.hypot((x - cx) * (w / h), y - cy)
        for i, r in enumerate((0.18, 0.28, 0.40, 0.55, 0.72)):
            ring = np.clip(1.0 - np.abs(d - r) / 0.006, 0, 1) ** 1.5
            img = blend(img, a0 if i % 2 else a1, ring * (0.55 if tone == "dark" else 0.35))
        img = blend(img, a2, np.clip(1.0 - d / 0.12, 0, 1) ** 2 * 0.6)

    elif name == "drape":
        v = np.sin(4.2 * x + 0.6) * np.cos(2.6 * y - 0.4)
        shade = (v * 0.5 + 0.5) ** 1.8
        img = blend(img, a1, shade * (0.30 if tone == "dark" else 0.20))
        img = blend(img, a0, np.clip(ridge(x, y, 0.5, 1.1, 0.22, 0.4, 0.34), 0, 1) * 0.26)

    elif name == "quiet":
        cx, cy = 0.32, 0.28
        d = np.hypot(x - cx, y - cy)
        if tone == "dark":
            img = blend(img, a0, np.clip(1.0 - d / 0.9, 0, 1) ** 2.6 * 0.30)
        else:
            img = blend(img, a0, np.clip(1.0 - d / 0.62, 0, 1) ** 1.7 * 0.30)
            img = blend(img, a2, np.clip(1.0 - np.hypot(x - 0.78, y - 0.80) / 0.55, 0, 1) ** 2 * 0.16)
        img = img * (0.94 if tone == "dark" else 1.0)

    # A vignette keeps the corners quiet under the dock and the top bar. On a light ground
    # the corners settle to a soft grey rather than going muddy, so it lifts instead.
    r2 = np.hypot((x - 0.5) * 1.05, (y - 0.5) * 1.15) ** 2
    if tone == "dark":
        img = img * np.clip(1.0 - 0.35 * r2, 0.55, 1.0)[..., None]
    else:
        img = img * np.clip(1.0 - 0.10 * r2, 0.90, 1.0)[..., None]

    arr = np.clip(img, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB")


NAMES = ["fold-sweep", "layer-waves", "twist-loop", "silk-folds", "bloom",
         "night-glow", "cascade", "orbit-arcs", "drape", "quiet"]


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "build/live/includes.chroot/usr/share/orion/shell/wall"
    os.makedirs(out, exist_ok=True)
    total = 0
    for i, name in enumerate(NAMES, start=201):
        for tone in ("dark", "light"):
            for suffix, size in (("", DESKTOP), ("-phone", PHONE)):
                fname = "%d-%s%s-%s.jpg" % (i, name, suffix, tone)
                path = os.path.join(out, fname)
                img = render(name, tone, size)
                img.save(path, "JPEG", quality=88, optimize=True, progressive=True)
                total += os.path.getsize(path)
    print("%d wallpapers, %d bytes total (%.1f MB)"
          % (len(NAMES) * 4, total, total / 1e6))


if __name__ == "__main__":
    main()
