#!/usr/bin/env python3
"""Known-answer exercise for the boot-entry frame verdict.

Three steps on every run used to end "unmeasured" whatever their frames showed, so nobody
read them. The verdict is now a real one - drawn against not-drawn - and this is what
keeps it honest. The cases below are the ones that have actually gone wrong or that would
let a screen pass without a person seeing anything:

  * every frame black: nothing was drawn, and that is not a pass
  * an empty directory: not a pass either
  * the boot splash alone, then black: the splash is not the entry's paint. On 18 Dec a
    run reported first_drawn=t010 for a 90-minute window and t010 was the ORION logo
  * a cursor on a black screen: a cursor is not a screen
  * a text console after the splash: this is what a real fail-safe or shell session looks
    like - five short lines, 4500 lit pixels, 0.4% of the screen - and a percentage floor
    used to call it blank
  * a static screen that is not the menu: the Utilities submenu on run 50933423318 drew
    "Back...", "Hardware Detection Tool (HDT)" and "Memory Diagnostic Tool (memtest86+)",
    waited for a key, and never changed. All 72 frames were identical, the old fallback
    skipped them all as "the menu", and the verdict said nothing had been drawn on a screen
    that was 92% lit. A screen that does not move is still a screen
  * every frame still the menu: the Return never took. That is not the entry drawing, and it
    is not "nothing drawn" either - the menu is a lit screen the entry never replaced
"""
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
VERDICT = HERE / "entry-frame-verdict.py"

W, H = 1280, 800


def run(directory):
    r = subprocess.run([sys.executable, str(VERDICT), str(directory), "fixture"],
                       capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def black(directory, name):
    Image.new("RGB", (W, H), (0, 0, 0)).save(pathlib.Path(directory) / (name + ".ppm"))


def splash(directory, name):
    """The boot logo: a large bright block, the biggest lit screen in these frames."""
    im = Image.new("RGB", (W, H), (0, 0, 0))
    for y in range(200, 600):
        for x in range(400, 880):
            im.putpixel((x, y), (120, 160, 230))
    im.save(pathlib.Path(directory) / (name + ".ppm"))


def console(directory, name):
    """Five lines of text: what a login prompt and a shell prompt look like."""
    im = Image.new("RGB", (W, H), (0, 0, 0))
    for line in range(5):
        y0 = 20 + line * 24
        for y in range(y0, y0 + 14):
            for x in range(8, 640):
                if (x // 4) % 3:  # broken into glyphs rather than a solid bar
                    im.putpixel((x, y), (200, 200, 200))
    im.save(pathlib.Path(directory) / (name + ".ppm"))


def cursor(directory, name):
    im = Image.new("RGB", (W, H), (0, 0, 0))
    for y in range(40, 56):
        for x in range(8, 10):
            im.putpixel((x, y), (255, 255, 255))
    im.save(pathlib.Path(directory) / (name + ".ppm"))


def rows(directory, name, top, count, bar):
    """A menu-like screen: a list of text rows with a selection bar on one of them."""
    im = Image.new("RGB", (W, H), (10, 10, 40))
    for line in range(count):
        y0 = top + line * 30
        if line == bar:
            for y in range(y0 - 4, y0 + 20):
                for x in range(80, 1000):
                    im.putpixel((x, y), (60, 60, 160))
        for y in range(y0, y0 + 16):
            for x in range(100, 900):
                if (x // 5) % 3:
                    im.putpixel((x, y), (210, 210, 210))
    im.save(pathlib.Path(directory) / (name + ".ppm"))


def menu(directory, name):
    rows(directory, name, 100, 12, 11)


def submenu(directory, name):
    rows(directory, name, 220, 3, 0)


with tempfile.TemporaryDirectory(prefix="orion-entry-frames-") as tmp:
    root = pathlib.Path(tmp)

    # every frame black: nothing was drawn, and that is not a pass
    d1 = root / "black"
    d1.mkdir()
    black(d1, "t005"); black(d1, "t010"); black(d1, "t015")
    code, out = run(d1)
    assert code == 3, ("a black screen must not read as a rendered entry", code, out)
    assert "first_drawn=none" in out, out

    # the splash, then black for the rest of the window: the logo is not the entry's paint
    d2 = root / "splash-only"
    d2.mkdir()
    splash(d2, "t010"); splash(d2, "t020")
    black(d2, "t030"); black(d2, "t040"); black(d2, "t050")
    code, out = run(d2)
    assert code == 3, ("the boot splash must not read as the entry drawing", code, out)
    assert "first_drawn=none" in out, out
    assert "after_clear=yes" in out, out

    # a cursor on a black screen is not a screen
    d3 = root / "cursor"
    d3.mkdir()
    splash(d3, "t010"); black(d3, "t020"); cursor(d3, "t030"); cursor(d3, "t040")
    code, out = run(d3)
    assert code == 3, ("a cursor must not read as a drawn screen", code, out)
    assert "first_drawn=none" in out, out

    # a text console after the splash: five short lines is a session a person can use
    d4 = root / "console"
    d4.mkdir()
    splash(d4, "t010"); black(d4, "t020"); console(d4, "t030"); console(d4, "t040")
    code, out = run(d4)
    assert code == 0, ("a text console is a drawn screen", code, out)
    assert "first_drawn=t030" in out, out
    assert "frames=4" in out, out

    # an empty directory is not a pass either
    empty = root / "empty"
    empty.mkdir()
    code, out = run(empty)
    assert code == 3, ("no frames is not a rendered entry", code, out)

    # a submenu that draws once and then waits for a key: identical frames, none of them the menu
    d5 = root / "static-screen"
    d5.mkdir()
    menu(d5, "menu-after")
    for t in ("t005", "t010", "t015", "t020"):
        submenu(d5, t)
    code, out = run(d5)
    assert code == 0, ("a static submenu is a drawn screen", code, out)
    assert "first_drawn=t005" in out, out
    assert "left_menu=yes" in out, out

    # the Return never took: every frame is still the menu, which is not the entry's paint
    d6 = root / "never-left"
    d6.mkdir()
    menu(d6, "menu-after")
    for t in ("t005", "t010", "t015", "t020"):
        menu(d6, t)
    code, out = run(d6)
    assert code == 3, ("the menu still on screen is not the entry drawing", code, out)
    assert "first_drawn=none" in out, out
    assert "left_menu=no" in out, out

    # drawn, then lost: a console on screen and the screen going black at the end of the
    # window. Run 51291555658's fail-safe entry did exactly this - it drew its boot log from
    # t035 to t155 and went black when the display manager took the screen and died - and the
    # verdict reported first_drawn=none peak_lit=0.00 because the first frame below the floor
    # was the black-out at the end. The paint that came before it must not be thrown away.
    d7 = root / "drawn-then-lost"
    d7.mkdir()
    menu(d7, "menu-after")
    console(d7, "t005"); console(d7, "t010")
    # a minute or more of darkness after the last lit frame, which is what a lost screen looks
    # like; a few seconds of dark at the end is console blanking, not a lost screen
    black(d7, "t080"); black(d7, "t100")
    code, out = run(d7)
    assert code == 4, ("a screen that is drawn and then lost is measured, and it is not a pass", code, out)
    assert "first_drawn=t005" in out, out
    assert "last_lit=t010" in out, out
    assert "drawn_then_lost=yes" in out, out
    assert "after_clear=yes" in out, out

    # the same frames with nothing drawn before the black-out: still nothing drawn
    d8 = root / "black-tail-only"
    d8.mkdir()
    menu(d8, "menu-after")
    menu(d8, "t005")
    black(d8, "t010"); black(d8, "t015")
    code, out = run(d8)
    assert code == 3, ("a menu that went black is not the entry drawing", code, out)
    assert "first_drawn=none" in out, out

print("PASS: the splash and a cursor are not an entry's paint, a text console is, a static "
      "submenu is, the menu still on screen is not, a screen that is drawn and then lost is "
      "measured as lost rather than as nothing, and an empty directory is not a pass")
