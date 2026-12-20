#!/usr/bin/env python3
"""Every palette ORION may pick, checked for legibility before it can ship.

A palette is picked fresh on each boot, so nobody chooses it and nobody can look
away from a bad one: a colour set that reads badly in Arabic or English, on a
light or a dark surface, would be a defect that appears on its own. This checks
each palette in both surface sets against the WCAG contrast floors and fails the
build if any pair is under them, so "legible in every one it picks" is a property
of the shipped set rather than a hope.

    python3 build/check-palettes.py [--quiet]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PALETTES = os.path.join(HERE, "live/includes.chroot/usr/share/orion/palette/palettes.json")

# what must stay readable, and the floor for each pair
RULES = [
    ("tx", "bg", 7.0, "body text on the background"),
    ("tx", "bg2", 7.0, "body text on a raised surface"),
    ("tx2", "bg", 4.5, "secondary text on the background"),
    ("tx2", "bg2", 4.5, "secondary text on a raised surface"),
    ("ac", "bg", 4.5, "accent text and icons on the background"),
    ("ac", "bg2", 4.5, "accent text and icons on a raised surface"),
    # A label on an accent button is the background ink, not the paper colour: the
    # accent is a light surface, so "bg on ac" is the pair that has to hold. Asking
    # for the light text colour on the accent as well would demand a mid-grey accent
    # in every palette, which is how a palette set ends up looking like one palette.
    ("bg", "ac", 4.5, "a label on an accent button"),
    ("ac2", "bg", 3.0, "the second accent, used as decoration"),
]


def lum(hex_colour):
    h = hex_colour.lstrip("#")
    parts = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    f = [(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4) for c in parts]
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]


def ratio(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


THEMERC = os.path.join(HERE, "live/includes.chroot/usr/share/orion/palette/openbox-themerc.template")


def themerc_keys(text):
    """A themerc as a dict: the keys openbox reads, with the comments and blanks dropped."""
    out = {}
    for line in text.splitlines():
        if line.strip().startswith(("!", "#")) or ":" not in line:
            continue
        k, v = line.split(":", 1)
        out[k.strip()] = v.strip()
    return out


def themerc(cols):
    """The window decoration a booted desktop gets: the template, filled the way orion-palette fills it."""
    tpl = open(THEMERC).read()
    for key, name in (("ac", "@AC@"), ("ac2", "@AC2@"), ("ac3", "@AC3@"), ("bg", "@BG@"),
                      ("bg2", "@BG2@"), ("tx", "@TX@"), ("tx2", "@TX2@")):
        tpl = tpl.replace(name, cols[key])
    tpl = tpl.replace("@LINE@", cols.get("line") or cols["bg2"])
    # the band, the way the engine mixes it: the preview's rgba(0,0,0,.18) over --bg2, as one colour
    def mix(a, b, t):
        ra, ga, ba = [int(a.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]
        rb, gb, bb = [int(b.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]
        return "#%02x%02x%02x" % (round(ra + (rb - ra) * t), round(ga + (gb - ga) * t),
                                  round(ba + (bb - ba) * t))
    tpl = tpl.replace("@BAND@", mix(cols["bg2"], "#000000", 0.18))
    tpl = tpl.replace("@BAND2@", mix(cols["bg"], "#000000", 0.18))
    return themerc_keys(tpl)


ENGINE = os.path.join(HERE, "live/includes.chroot/usr/local/bin/orion-palette")
THEME = os.path.join(HERE, "live/includes.chroot/usr/share/themes/ORION")
MASKS = ("close.xbm", "iconify.xbm", "max.xbm", "max_toggled.xbm", "shade.xbm",
         "shade_toggled.xbm", "unshade.xbm", "desk.xbm")


def theme_loads(quiet):
    """Does a boot's decoration end up a theme openbox can actually load?

    Run the palette engine the way the session runs it - into a temporary HOME, from the shipped
    theme - and then require what openbox requires: an index.theme beside openbox-3, a themerc, and
    the xbm masks the buttons are drawn from. Run 50625542953's frame shows what is missing without
    this: a black title band and three empty rectangles, because openbox did not load the theme and
    fell back to its own.
    """
    import subprocess
    import tempfile
    home = tempfile.mkdtemp()
    env = dict(os.environ, HOME=home, ORION_THEME_SRC=THEME,
               XDG_CONFIG_HOME=os.path.join(home, ".config"),
               ORION_PALETTE_DIR=os.path.join(HERE, "live/includes.chroot/usr/share/orion/palette"),
               ORION_CALAMARES_DIR=os.path.join(home, "no-calamares-here"))
    p = subprocess.run([sys.executable, ENGINE, "apply"], capture_output=True, text=True,
                       env=env, timeout=120)
    theme = os.path.join(home, ".themes/ORION")
    problems = []
    if p.returncode != 0:
        problems.append("the palette engine exited %s: %s"
                        % (p.returncode, (p.stderr or p.stdout).strip()[:200]))
    if not os.path.isfile(os.path.join(theme, "index.theme")):
        problems.append("no index.theme, so openbox does not load it as a theme")
    if not os.path.isfile(os.path.join(theme, "openbox-3/themerc")):
        problems.append("no openbox-3/themerc")
    for mask in MASKS:
        if not os.path.isfile(os.path.join(theme, "openbox-3", mask)):
            problems.append("no %s, so that button has nothing to draw" % mask)
    # The shipped theme is what a session that never ran the engine falls back to, so it has to
    # have the same shape: a band the same height, the same hairline, the buttons named. Two
    # decorations that differ is how a screenshot and a booted machine stop agreeing.
    static = os.path.join(THEME, "openbox-3/themerc")
    try:
        shipped = themerc_keys(open(static).read())
    except OSError:
        shipped = {}
    try:
        generated = themerc_keys(open(os.path.join(theme, "openbox-3/themerc")).read())
    except OSError:
        generated = {}
    for key in ("padding.height", "border.width", "window.active.title.bg",
                "window.active.button.unpressed.image.color",
                "window.active.button.hover.bg.color",
                "window.inactive.button.unpressed.image.color"):
        if key not in shipped:
            problems.append("the shipped theme has no %s" % key)
        elif key in generated and shipped[key] != generated[key] and key == "padding.height":
            problems.append("the shipped theme's %s is %s and the boot's is %s"
                            % (key, shipped[key], generated[key]))
    if problems:
        if not quiet:
            for why in problems:
                print("        FAIL the decoration a boot gets: %s" % why)
        return len(problems)
    if not quiet:
        print("the decoration a boot gets is a theme openbox can load: index.theme, themerc, "
              "8 button masks")
    return 0


SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell/index.html")
PICOM = os.path.join(HERE, "live/includes.chroot/etc/xdg/picom.conf")
XINITRC = os.path.join(HERE, "live/includes.chroot/etc/skel/.xinitrc")
PKGS = os.path.join(HERE, "live/package-lists/orion.list.chroot")


def chrome_matches(quiet):
    """The preview and the booted desktop have to agree on the two numbers a compositor can match.

    He approves the look from the preview and then downloads the ISO, so a corner radius or a shadow
    that differs between the two is a defect he finds himself. openbox cannot draw either - it paints
    flat colours and a 1px frame - so the session runs a compositor for them, and this compares the
    compositor's numbers with the ones the page draws.
    """
    import re
    problems = []
    try:
        html = open(SHELL, encoding="utf-8").read()
    except OSError as exc:
        return ["no shell page to read the preview from: %s" % exc]
    radius = re.search(r"--rs-win-r:\s*([0-9.]+)px", html)
    shadow = re.search(r"--rs-win-shadow:\s*([0-9]+)px\s+([0-9]+)px\s+([0-9]+)px\s+([0-9]+)px\s+"
                       r"rgba\([0-9]+,\s*[0-9]+,\s*[0-9]+,\s*([0-9.]+)\)", html)
    if not radius:
        problems.append("the preview no longer states a window corner radius")
    if not shadow:
        problems.append("the preview no longer states a window shadow")
    try:
        conf = open(PICOM, encoding="utf-8").read()
    except OSError:
        conf = ""
    if not conf:
        problems.append("no compositor config at %s" % PICOM)
    def num(key, text):
        m = re.search(r"^\s*%s\s*=\s*([0-9.]+)" % key, text, re.M)
        return float(m.group(1)) if m else None
    if radius and conf:
        got = num("corner-radius", conf)
        if got is None or abs(got - float(radius.group(1))) > 0.01:
            problems.append("the preview rounds corners at %spx and the compositor at %s"
                            % (radius.group(1), got))
    if shadow and conf:
        want = (float(shadow.group(1)), float(shadow.group(3)), float(shadow.group(5)))
        got = (num("shadow-offset-x", conf), num("shadow-radius", conf), num("shadow-opacity", conf))
        if any(g is None for g in got) or abs(got[0] - want[0]) > 0.01 \
                or abs(got[1] - want[1]) > 0.01 or abs(got[2] - want[2]) > 0.011:
            problems.append("the preview's shadow is %s and the compositor's is %s" % (want, got))
    try:
        pkgs = open(PKGS, encoding="utf-8").read().split()
        session = open(XINITRC, encoding="utf-8").read()
    except OSError as exc:
        problems.append("cannot read the package list or the session: %s" % exc)
        pkgs, session = [], ""
    if "picom" not in pkgs:
        problems.append("picom is not in the package list, so nothing draws the corners")
    if "picom" not in session:
        problems.append("the session never starts a compositor")
    if problems:
        if not quiet:
            for why in problems:
                print("        FAIL the preview and the boot: %s" % why)
        return len(problems)
    if not quiet:
        print("the preview and the boot agree: %spx corners, the same shadow, and a compositor to draw "
              "them" % radius.group(1))
    return 0


def main():
    quiet = "--quiet" in sys.argv
    doc = json.load(open(PALETTES))
    bad = 0
    for pal in doc["palettes"]:
        name = pal["name"]
        for mode in ("dark", "light"):
            cols = pal[mode]
            worst = []
            for fg, bg, floor, what in RULES:
                got = ratio(cols[fg], cols[bg])
                ok = got >= floor
                if not ok:
                    bad += 1
                worst.append((got, floor, ok, "%s on %s: %s" % (fg, bg, what)))
            walls = pal.get("wall" if mode == "dark" else "wall_light") or {}
            for key in ("a", "b", "c"):
                if key in walls:
                    got = ratio(cols["tx"], walls[key])
                    ok = got >= 3.0
                    if not ok:
                        bad += 1
                    worst.append((got, 3.0, ok, "tx on wall.%s" % key))
            # The window buttons are xbm masks drawn in one colour. A booted desktop reads the
            # template above, not the static theme, and the template lost these lines: run
            # 50625542953's Files frame shows three empty rectangles where close, minimise and
            # maximise should be. So the generated decoration is checked here, per palette, in both
            # modes: the glyph has to be named, and it has to stand off the bar it is drawn on.
            theme = themerc(cols)
            for state, label in (("active", "a window's buttons"), ("inactive", "a background window's buttons")):
                img = theme.get("window.%s.button.unpressed.image.color" % state)
                bar = theme.get("window.%s.title.bg.color" % state)
                if not img or not bar:
                    bad += 1
                    if not quiet:
                        print("        FAIL %s: %s has no glyph colour in the decoration"
                              % (name, label))
                    continue
                got = ratio(img, bar)
                if got < 3.0:
                    bad += 1
                    if not quiet:
                        print("        FAIL %.2f < 3.0  %s: %s on the title bar" % (got, name, label))
            if not theme.get("window.active.button.hover.bg.color"):
                bad += 1
                if not quiet:
                    print("        FAIL %s: the window buttons have no hover colour" % name)
            if quiet:
                continue
            print("%-8s %-5s  %s" % (name, mode, "  ".join(
                ("%.1f%s" % (g, "" if o else "!!")) for g, _f, o, _w in worst)))
            for g, f, o, w in worst:
                if not o:
                    print("        FAIL %.2f < %.1f  %s" % (g, f, w))
    bad += theme_loads(quiet)
    bad += chrome_matches(quiet)
    if bad:
        print("\n%d thing(s) about the palette set are wrong. A palette that cannot be read, or a "
              "decoration that does not load, is not shipped: fix it or take it out." % bad)
        return 1
    print("\nall %d palettes legible in dark and light" % len(doc["palettes"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
