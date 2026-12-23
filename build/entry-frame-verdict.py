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
below the floor, the menu is skipped by identity with the menu frame the harness saved
(menu-after.ppm) instead, and the entry's own paint is measured from the first frame that
differs from it.

The clear itself has a second failure: a screen that is drawn and then LOST. Run 51291555658's
fail-safe entry put a text console on the screen from t035 to t155 and then went black when the
display manager took the screen and died, so the only frames below the floor were the black-out
at the END - and "the first frame below the floor" was that black-out, which left the verdict
measuring the dead tail and reporting first_drawn=none peak_lit=0.00 on two minutes of visible
boot log. A blank is the screen clearing only when something is painted after it; otherwise the
menu is skipped by picture, as below. last_lit and drawn_then_lost say where a screen stopped.

That fallback used the FIRST frame as the menu, which fails the other way: on run 50933423318
the Utilities entry opened its submenu and drew it perfectly - "Back...", "Hardware Detection
Tool (HDT)", "Memory Diagnostic Tool (memtest86+)" - and every one of its 72 frames was
identical, because a submenu that is waiting for a key does not change. Comparing frame 1
with frame 1 skipped the lot and the verdict said nothing had been drawn (peak_px=0, mode=-)
on a screen that was 92% lit. A static screen is a screen. So the anchor is the menu frame the
harness already keeps, a frame counts as the entry's paint when it differs from that anchor by
more than a cursor, and frames that never differ from it are reported as what they are: the
entry never left the menu.

Exit 0 when the entry drew something after the clear, 3 when it did not, and 4 when it drew a
screen and then lost it: the last lit frame is at least a minute before the end of the window and
every frame after it is dark. That is not the same fact as "drew nothing" - run 51291555658's
fail-safe entry drew its boot log for two minutes and then went black when the display manager
took the screen and died - and it is not a pass either: an entry that promised a session left a
person looking at a dark screen. The minute is there so kernel console blanking, which would
only darken the very end of a ten-minute window, does not read as a lost screen.

usage: entry-frame-verdict.py <frames-dir> <entry-name>
"""
import glob
import os
import sys

from PIL import Image

# About a short line of text on a 1280x800 console, and far above a cursor or a blank
# screen. See the module docstring for the two measurements this sits between.
FLOOR_PX = 400

# How many pixels a frame has to differ from the menu frame by before it is the entry's own
# paint rather than the menu still on screen. Above a blinking cursor (about 100 px) and far
# below a drawn submenu (tens of thousands), because the two are not close.
MENU_DIFF_PX = 400

# The frames the harness saves around the keypress, newest last. menu-after.ppm is the menu
# with the selection bar on the chosen entry, which is what a frame still showing the menu
# would look like.
MENU_FRAMES = ("menu-after.ppm", "menu-ups.ppm", "menu.ppm")


def menu_anchor(directory):
    for name in MENU_FRAMES:
        path = os.path.join(directory, name)
        if os.path.exists(path):
            return path
    return None


def differs_from(path, anchor):
    """Pixels in which two frames differ by more than the 16 the lit test calls not-black."""
    with Image.open(path) as a, Image.open(anchor) as b:
        a, b = a.convert("L"), b.convert("L")
        if a.size != b.size:
            return a.size[0] * a.size[1]
        from PIL import ImageChops
        return sum(ImageChops.difference(a, b).histogram()[17:])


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
    start, left_menu = len(frames), "unknown"
    # a blank counts as the clear only when something is painted after it, so a screen that
    # is drawn and then lost does not become "the clear" and hide the paint that came before
    for i, (_p, lit, _w, _h, _sig) in enumerate(frames):
        if lit < FLOOR_PX and any(f[1] >= FLOOR_PX for f in frames[i + 1:]):
            start = i + 1
            break
    cleared = any(lit < FLOOR_PX for (_p, lit, _w, _h, _sig) in frames)
    if frames and start == len(frames):
        anchor = menu_anchor(directory)
        if anchor:
            # the menu itself, by picture rather than by position: a frame that differs from
            # it is the entry's paint, and a frame that never does is the menu still waiting
            start = next((i for i, f in enumerate(frames)
                          if differs_from(f[0], anchor) > MENU_DIFF_PX), len(frames))
        else:
            menu = frames[0][4]
            start = next((i for i, f in enumerate(frames) if f[4] != menu), len(frames))
        left_menu = "yes" if start < len(frames) else "no"
    first, best, best_px, best_mode, last = None, 0.0, 0, "", None
    for path, lit, w, h, _sig in frames[start:]:
        frac = lit / float(w * h)
        if frac > best:
            best, best_px, best_mode = frac, lit, "%dx%d" % (w, h)
        if lit >= FLOOR_PX:
            if first is None:
                first = os.path.basename(path)[:-4]
            last = os.path.basename(path)[:-4]
    # the screen was drawn and then lost: the last lit frame is a minute or more before the end
    # and every frame after it is dark. A minute, not one frame, because kernel console blanking
    # darkens the very end of a long idle window and that is not a lost screen.
    lost = "no"
    if last is not None:
        last_num = frame_number(last + ".ppm")
        if frames and frame_number(frames[-1][0]) - last_num >= 60:
            lost = "yes"
    return len(frames), first, best, best_px, best_mode, cleared, left_menu, last, lost


def main():
    directory, name = sys.argv[1], sys.argv[2]
    frames, first, best, best_px, best_mode, cleared, left_menu, last, lost = measure(directory)
    print("frames=%d first_drawn=%s peak_lit=%.2f peak_px=%d mode=%s after_clear=%s left_menu=%s "
          "last_lit=%s drawn_then_lost=%s"
          % (frames, first or "none", best, best_px, best_mode or "-", "yes" if cleared else "no",
             left_menu, last or "none", lost))
    if lost == "yes":
        return 4
    return 0 if first else 3


if __name__ == "__main__":
    sys.exit(main())
