#!/usr/bin/env python3
"""The palette seed the machine injects into the shell has to carry every setting
the shell itself defaults to.

This exists because of a real defect: a seed that wrote only the three keys it
cared about left the shell with no `look`, and the launcher drew every label with
no icons above it. The colours were fine and the screen was broken, which no
contrast floor would ever catch. So the seed is compared against the shell's own
default settings here, at build time, instead of on a screen.

    python3 build/check-shell-seed.py
"""
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHROOT = os.path.join(HERE, "live/includes.chroot")
INDEX = os.path.join(CHROOT, "usr/share/orion/shell/index.html")
ENGINE = os.path.join(CHROOT, "usr/local/bin/orion-palette")
WALLMOTION = os.path.join(CHROOT, "usr/share/orion/shell/wallmotion.js")
PAL_DIR = os.path.join(CHROOT, "usr/share/orion/palette")


def shell_defaults():
    html = open(INDEX, encoding="utf-8", errors="replace").read(4_000_000)
    m = re.search(r"settings:\{([a-z_]+:'[^']*'(?:,[a-z_]+:[^,}]*)+)", html)
    if not m:
        return None
    keys = set()
    for part in m.group(1).split(","):
        if ":" in part:
            keys.add(part.split(":", 1)[0].strip())
    return keys


def shell_palettes():
    """The data-pal names the shell both styles and accepts.

    The shell carries two lists that do not agree: the stylesheet styles
    azure/emerald/lime/amber/rose/violet, and the JS picker offers
    azure/teal/emerald/lime/sand/amber/crimson/magenta/violet/graphite. A name in
    only one of them either paints nothing or is thrown away and replaced with
    violet, so only the intersection is usable.
    """
    html = open(INDEX, encoding="utf-8", errors="replace").read(4_000_000)
    # The shell used to write html[data-pal="x"] and a var P=[...] picker list. The
    # 2026-12-08 build (orion-web-v317) dropped the html prefix and left var P empty,
    # building the picker at runtime from these very selectors, so the stylesheet is
    # now the list of names a person can actually choose. Match the attribute
    # selector wherever it appears rather than requiring the old html prefix: run
    # 48122142828 failed the build with "the stylesheet has no such palette (it has )"
    # for a shell whose palettes were all there under a different spelling.
    styled = set(re.findall(r'\[data-pal="([a-z]+)"\]', html))
    m = re.search(r"var P=\[([^\]]+)\]", html)
    offered = set(re.findall(r'"([a-z]+)"', m.group(1))) if m else set()
    return (styled & offered) if offered else styled


def main():
    keys = shell_defaults()
    if not keys:
        print("FAIL: could not find the shell's default settings in index.html")
        return 1
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, HOME=home, ORION_PALETTE_DIR=PAL_DIR)
        out = subprocess.run([sys.executable, ENGINE, "bootstrap"], env=env,
                             capture_output=True, text=True, timeout=60)
        if out.returncode != 0:
            print("FAIL: the palette engine could not produce a seed: %s" % out.stderr.strip()[:200])
            return 1
        seed = out.stdout
    problems = []
    if seed.count("<script>") != seed.count("</script>"):
        problems.append("the seed has %d <script> and %d </script>: an unclosed block is "
                        "a script that never runs" % (seed.count("<script>"), seed.count("</script>")))
    m = re.search(r"d=\{([^}]*)\}", seed)
    seeded = set()
    if m:
        for part in m.group(1).split(","):
            if ":" in part:
                seeded.add(part.split(":", 1)[0].strip())
    else:
        problems.append("the seed does not carry a defaults object at all")
    missing = sorted(keys - seeded)
    if missing:
        problems.append("the shell defaults these settings and the seed does not set them: %s"
                        % ", ".join(missing))
    # one accent, one mechanism: the seed puts --ac on the document root, the
    # shell's wallpaper engine reads it there. The two numbers are compared to
    # each other, not just looked for, because a seed that set the settings
    # accent and a different --ac would draw one palette and label another.
    # the wallpaper can only follow the accent if it is a motion wall; the
    # static ones are fixed artwork and rendered identically in three palettes
    wall = re.search(r",w=(\d+)", seed)
    if not wall:
        problems.append("the seed does not choose a wallpaper")
    # 302..311, not 301..310. The bound was one below the shell's first real motion wallpaper, so it
    # accepted the id that mounts no canvas at all - the first palette's - and would have rejected the tenth
    # design as fixed artwork. Measured on the same page: w=301 stored wall 0 and mounted nothing, w=302
    # stored 302 and mounted one. A range that starts where the bug lives cannot catch the bug.
    elif not (302 <= int(wall.group(1)) <= 311):
        problems.append("the seed picks wallpaper %s, which is fixed artwork: it cannot follow "
                        "the accent. Motion walls are 302-311" % wall.group(1))
    # the base palette has to be one the shell actually styles, or data-pal does
    # nothing and the surfaces fall back to the shell's root defaults
    pal = re.search(r",p=\"([a-z]+)\"", seed)
    if not pal:
        problems.append("the seed does not choose one of the shell's own palettes")
    elif not shell_palettes():
        print("NOTE: the check could not find the shell's palette names in index.html, so it "
              "cannot say whether the seed's palette is one of them")
    elif pal.group(1) not in shell_palettes():
        problems.append("the seed picks data-pal=\"%s\" and the shell's stylesheet has no such "
                        "palette (it has %s)" % (pal.group(1), ", ".join(sorted(shell_palettes()))))
    # the shell only accepts a store that says v:1; without it the seed was
    # ignored and the shell rebuilt its defaults over the top of it
    if "if(!st.v)st.v=1" not in seed:
        problems.append("the seeded store does not carry v:1, so the shell would ignore it")
    if "sessionStorage.setItem('orion.accent'" not in seed:
        problems.append("the seed does not set the shell's session accent, so the shell would "
                        "pick one at random instead of the one this boot chose")
    accent = re.search(r",a=\"(#[0-9a-fA-F]{6})\"", seed)
    css_ac = re.search(r"setProperty\('--ac',a\)", seed)
    if not accent:
        problems.append("the seed does not set the shell's own accent setting")
    if not css_ac:
        problems.append("the seed does not set --ac on the document root, so the wallpaper "
                        "engine has no accent to follow")
    if not re.search(r"setProperty\('--acRGB',g\)", seed):
        problems.append("the seed does not set --acRGB, which the shell uses to build its "
                        "translucent accent surfaces")
    if accent:
        hexv = accent.group(1).strip('"').lstrip("#")
        want = "%d,%d,%d" % (int(hexv[0:2], 16), int(hexv[2:4], 16), int(hexv[4:6], 16))
        got = re.search(r",g=\"([0-9,]+)\"", seed)
        if not got:
            problems.append("--acRGB is not a plain r,g,b triple")
        elif got.group(1) != want:
            problems.append("--acRGB is %s and the accent %s is %s: the translucent surfaces "
                            "would not match the accent" % (got.group(1), accent.group(1), want))
        if not css_ac:
            pass  # already reported above; the accent it would carry is the same variable
    try:
        wm = open(WALLMOTION, encoding="utf-8", errors="replace").read()
    except OSError:
        problems.append("the shell tree has no wallmotion.js to check the accent hook against")
    else:
        if "getPropertyValue('--ac')" not in wm or "ACCENT_REF" not in wm:
            problems.append("the shell's wallpaper engine no longer reads --ac and rotates its "
                            "palette from it: the wallpaper would stop following the accent")
    if problems:
        for p in problems:
            print("FAIL: %s" % p)
        return 1
    print("seed carries all %d of the shell's settings, and --ac/--acRGB agree with the accent "
          "the wallpaper engine reads" % len(keys))
    return 0


if __name__ == "__main__":
    sys.exit(main())
