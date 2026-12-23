#!/usr/bin/env python3
"""Every place the product name is read by a person, generated from one file.

The name lives in live/includes.chroot/usr/share/orion/brand/brand.env and nowhere
else. This writes the boot splash, the installer's branding and welcome banner, the
desktop entry and the plymouth theme name from it. A rename is: edit brand.env, run
this, build. Nothing else.

Internal ids, paths, package names, the live user and /usr/share/orion are plumbing,
not the product name, and stay as they are on purpose.

    python3 build/make-brand.py           write the artifacts
    python3 build/make-brand.py --check   fail if any artifact is out of date
"""
import os
import shutil
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
CHROOT = os.path.join(HERE, "live/includes.chroot")
ENV = os.path.join(CHROOT, "usr/share/orion/brand/brand.env")
MARK_DIR = os.path.join(CHROOT, "usr/share/orion/brand")
CAL = os.path.join(CHROOT, "etc/calamares/branding/orion")
PLY = os.path.join(CHROOT, "usr/share/plymouth/themes/orion")
# The approved mark, as he sent it: the tile, edge to edge, 512. Every size below is
# derived from this one file, and it is never redrawn.
MARK_MASTER = os.path.join(MARK_DIR, "orbit-tile-512.png")
MARK_SIZES = (16, 24, 32, 48, 64, 128, 256, 512)


def verify_marks():
    """The mark is his file, not a drawing. Refuse to build brand art unless the two
    masters on disk match the hashes recorded in BRAND-MANIFEST.json, and refuse if a
    size in the tree is not the one generated from them."""
    import hashlib
    import json

    man = os.path.join(MARK_DIR, "BRAND-MANIFEST.json")
    if not os.path.isfile(man):
        sys.exit("brand/BRAND-MANIFEST.json is missing: the masters have no recorded hashes")
    rec = json.load(open(man))
    for name, want in rec["masters"].items():
        path = os.path.join(MARK_DIR, name)
        if not os.path.isfile(path):
            sys.exit("brand/%s is missing: it is a master and cannot be regenerated" % name)
        got = hashlib.sha256(open(path, "rb").read()).hexdigest()
        if got != want:
            sys.exit("brand/%s does not match its recorded hash\n  want %s\n  got  %s"
                     % (name, want, got))
    for name, want in rec["files"].items():
        path = os.path.join(MARK_DIR, name)
        if not os.path.isfile(path):
            sys.exit("brand/%s is missing: every size is generated from the tile" % name)
        got = hashlib.sha256(open(path, "rb").read()).hexdigest()
        if got != want:
            sys.exit("brand/%s is not the file derived from the tile\n  want %s\n  got  %s"
                     % (name, want, got))


def read_env():
    vals = {}
    for line in open(ENV):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        vals[k.strip()] = v
    for need in ("PRODUCT_NAME", "HOUSE_NAME", "VERSION"):
        if not vals.get(need):
            sys.exit("brand.env is missing %s" % need)
    # The version line is composed, not stored: a second copy of the number is how the file
    # name and the install screen came to disagree (0.9 on the disc, 1.0 on the banner).
    vals["VERSION_LINE"] = "Version %s%s" % (
        vals["VERSION"], " \u00b7 " + vals["CODENAME"] if vals.get("CODENAME") else "")
    return vals


def branding_desc(v):
    return ("""---
componentName: orion

strings:
    productName:         {name}
    shortProductName:    {name}
    version:             {version}
    shortVersion:        {version}
    versionedName:       {name} {version}
    shortVersionedName:  {name} {version}
    bootloaderEntryName: {name}
    productUrl:          https://aethongroup.pages.dev
    supportUrl:          https://aethongroup.pages.dev
    releaseNotesUrl:     https://aethongroup.pages.dev

images:
    productLogo:         "logo.png"
    productIcon:         "icon.png"
    productWelcome:      "welcome.png"

slideshow:               "show.qml"
slideshowAPI:            2
""").format(name=v["PRODUCT_NAME"], version=v["VERSION"])


def desktop_entry(v):
    name = v["PRODUCT_NAME"]
    return """[Desktop Entry]
Type=Application
Name=Install {name} OS
Name[ar]=تسطيب {name} OS
Comment=Install {name} OS on this computer
Comment[ar]=سطّب {name} OS على الجهاز دا
Exec=sudo -n /usr/bin/calamares
Icon=orion
Terminal=false
Categories=System;
StartupNotify=true
""".format(name=name)


def plymouth_theme(v):
    name = v["PRODUCT_NAME"]
    return """[Plymouth Theme]
Name={name}
Description={name} OS boot splash
ModuleName=script

[script]
ImageDir=/usr/share/plymouth/themes/orion
ScriptFile=/usr/share/plymouth/themes/orion/orion.script
""".format(name=name)


def welcome_banner(v, out):
    """The installer's welcome image: the approved mark, the name, the house, the version.

    The background is sampled from the current banner so the palette does not drift
    when only the name changes.
    """
    W, H = 1000, 600
    bg = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(bg)
    old = os.path.join(CAL, "welcome.png")
    if os.path.isfile(old):
        src = Image.open(old).convert("RGB")
        for y in range(H):
            d.line([(0, y), (W, y)], fill=src.getpixel((3, min(y, src.size[1] - 1))))
    else:
        for y in range(H):
            t = y / float(H - 1)
            d.line([(0, y), (W, y)], fill=(int(10 + 12 * t), int(13 + 14 * t), int(22 + 20 * t)))
    mark = Image.open(MARK_MASTER).convert("RGBA")
    mw = 232
    mark = mark.resize((mw, mw), Image.LANCZOS)
    bg.paste(mark, ((W - mw) // 2, 78), mark)

    white = (245, 247, 252)
    slate = (150, 162, 190)
    grey = (120, 132, 158)
    bold = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    plain = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    f_name = ImageFont.truetype(bold, 58)
    f_by = ImageFont.truetype(bold, 25)
    f_ver = ImageFont.truetype(plain, 21)

    def centre(y, text, font, fill, tracking):
        width = sum(d.textlength(c, font=font) + tracking for c in text) - tracking
        x = (W - width) / 2
        for ch in text:
            d.text((x, y), ch, font=font, fill=fill)
            x += d.textlength(ch, font=font) + tracking

    centre(350, v["PRODUCT_NAME"], f_name, white, 13)
    centre(436, "by " + v["HOUSE_NAME"], f_by, slate, 2)
    centre(480, v["VERSION_LINE"], f_ver, grey, 1)
    bg.save(out)
    return out


def marks():
    """Every size of the mark, and the two copies the splash and the installer read.

    One master, downscaled: the old tree carried a 1024 tile and a 1024 mark and drew the
    plymouth and calamares copies by hand, which is how a 256 four-orb logo stayed on the
    boot splash after the mark changed.
    """
    def sized(size):
        def write(path):
            im = Image.open(MARK_MASTER).convert("RGBA")
            im.resize((size, size), Image.LANCZOS).save(path)
        return write

    out = {}
    for size in MARK_SIZES:
        out[os.path.join(MARK_DIR, "orion-mark-%d.png" % size)] = sized(size)
    for path in (os.path.join(PLY, "orion-mark.png"), os.path.join(PLY, "logo.png"),
                 os.path.join(CAL, "logo.png"), os.path.join(CAL, "icon.png")):
        out[path] = sized(256)
    return out


def artifacts(v):
    """path -> writer, so --check can render without touching the tree."""
    return marks() | {
        os.path.join(CAL, "branding.desc"): lambda p: open(p, "w").write(branding_desc(v)),
        os.path.join(CHROOT, "usr/share/applications/orion-install.desktop"): lambda p: open(p, "w").write(desktop_entry(v)),
        os.path.join(PLY, "orion.plymouth"): lambda p: open(p, "w").write(plymouth_theme(v)),
        os.path.join(CAL, "welcome.png"): lambda p: welcome_banner(v, p),
    }


def main():
    verify_marks()
    check = "--check" in sys.argv
    v = read_env()
    if not check:
        for path, write in artifacts(v).items():
            write(path)
            print("wrote", path)
        return 0
    # Render each artifact into a private temp directory and compare. A fixed path in
    # /tmp is shared with every other process on the machine: the guard runs this
    # check as one user and the build runs it again as root, and the second run hit
    # a file it could not open. One directory per run, removed afterwards.
    stale = []
    tmpdir = tempfile.mkdtemp(prefix="orion-brand-check-")
    try:
        for path, write in artifacts(v).items():
            current = open(path, "rb").read() if os.path.isfile(path) else b""
            tmp = os.path.join(tmpdir, os.path.basename(path))
            write(tmp)
            if open(tmp, "rb").read() != current:
                stale.append(path)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
    if stale:
        print("BRAND OUT OF DATE (run python3 build/make-brand.py):")
        for p in stale:
            print("  " + p)
        return 1
    print("brand artifacts match brand.env: %s" % v["PRODUCT_NAME"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
