#!/usr/bin/env python3
"""Say what a boot entry drew: the first lit frame after the screen clears, or nothing.

The question this answers is "did the entry draw its own screen", and the two frames that
used to answer it wrongly were the boot menu and the boot splash. On 18 Dec the guided
installer's 90-minute window reported first_drawn=t010, which was the ORION splash logo:
the harness had photographed a lit screen and called it the entry's paint. So the frames
before the screen first clears are the menu and the splash, not the entry, and they are
skipped. What the entry draws is what it puts on screen after that.

Lit is measured in pixels, not in colour and not as a fraction. A text console - a login
prompt and a shell prompt on a 1280x800 screen - is 4800 lit pixels, and the fraction it
makes (0.5%) is smaller than the 2% a previous version of this script demanded, so a
perfectly usable text session read as a blank screen. A blank screen with a cursor is
about 16 pixels, so the floor sits above a cursor and below a line of text.

Waiting for the screen to clear is how the menu and the splash are skipped, and it assumes
there is a clear. Run 50346410570 showed there need not be: the fail-safe entry goes from the
menu straight into a text console and never blanks, so 108 frames of visible boot log were
reported as "drew nothing" (peak_px=0 on a frame full of white text). When no frame goes
below the floor, the menu is skipped by identity with the first frame instead, and the entry's
own paint is measured from the first frame that differs from it.

Exit 0 when the entry drew something after the clear, 3 when it did not.

usage: entry-frame-verdict.py <frames-dir> <entry-name>
"""
import glob
import os
import sys

from PIL import Image

# About a short line of text on a 1280x800 console, and far above a cursor or a blank
# screen. See the module docstring for the two measurements this sits between.
FLOOR_PX = 400


def lit_of(path):
    with Image.open(path) as img:
        w, h = img.size
        sig = hash(img.convert("L").tobytes())
        # A histogram is the exact count at full resolution and it runs in C: resampling
        # first averages thin white text into grey and loses the very lines a text console
        # is made of, which is how a shell prompt came to read as a blank screen.
        hist = img.convert("L").histogram()
    # luminance above 15 is the same "not black" line the old r+g+b > 45 drew
    lit = sum(hist[16:])
    return lit, w, h, sig


def frame_number(path):
    digits = "".join(c for c in os.path.basename(path) if c.isdigit())
    return int(digits) if digits else 0


def measure(directory):
    # by number, not by name: sorted names put t1000 before t140, so a lexicographic walk
    # names the wrong frame as the first one drawn
    files = sorted(glob.glob(os.path.join(directory, "t*.ppm")), key=frame_number)
    frames = [(p,) + lit_of(p) for p in files]
    # The menu and the splash are lit screens that are not the entry's own paint, and the
    # screen clearing is what separates them from it. An entry that never clears has no such
    # separation, so the menu is skipped by identity with the first frame instead.
    start, cleared = len(frames), False
    for i, (_p, lit, _w, _h, _sig) in enumerate(frames):
        if lit < FLOOR_PX:
            start, cleared = i + 1, True
            break
    if not cleared and frames:
        menu = frames[0][4]
        start = next((i for i, f in enumerate(frames) if f[4] != menu), len(frames))
    first, best, best_px, best_mode = None, 0.0, 0, ""
    for path, lit, w, h, _sig in frames[start:]:
        frac = lit / float(w * h)
        if frac > best:
            best, best_px, best_mode = frac, lit, "%dx%d" % (w, h)
        if lit >= FLOOR_PX and first is None:
            first = os.path.basename(path)[:-4]
    return len(frames), first, best, best_px, best_mode, cleared


def main():
    directory, name = sys.argv[1], sys.argv[2]
    frames, first, best, best_px, best_mode, cleared = measure(directory)
    print("frames=%d first_drawn=%s peak_lit=%.2f peak_px=%d mode=%s after_clear=%s"
          % (frames, first or "none", best, best_px, best_mode or "-", "yes" if cleared else "no"))
    return 0 if first else 3


if __name__ == "__main__":
    sys.exit(main())
