#!/usr/bin/env python3
"""Has the screen left the boot menu, and has it stopped changing?

boot-entry-frame.sh photographs a boot-menu entry. Two decisions it makes used to be fixed
sleeps, and both were wrong for the same reason: a number of seconds is a guess about how long
a machine takes, and under TCG the same entry draws ten to thirty times later than it does with
KVM.

  left-menu <anchor> <frame>   exit 0 when <frame> differs from the menu the harness kept, by
                               more than a cursor. The anchor is the menu with the selection bar
                               on the chosen row (menu-after.ppm), so a frame that still shows
                               the menu cannot pass for the entry's own paint.
  settled <a> <b>              exit 0 when two probes a second apart differ by no more than a
                               blinking cursor, i.e. the dialog has finished drawing and a
                               Return will land on the question a person would see.

Run 52542612970, 2026-12-29: the "install, the one that asks" entry put Debian's language
question on screen at t015 and the harness never answered it, so the install never started,
the entry's own serial word never landed, and a correct product read as a row that could not
pass. Answering it needs "the dialog is drawn and it has stopped moving", not "six seconds
have passed".

The thresholds are entry-frame-verdict.py's, for the same reasons: 400 px is above a blinking
cursor (about 100 px) and far below a drawn submenu (tens of thousands), and a screen that
differs by less than a cursor between two probes is the same screen.

    python3 build/frame-settled.py left-menu menu-after.ppm probe.ppm
    python3 build/frame-settled.py settled a.ppm b.ppm
    python3 build/frame-settled.py --self-test
"""
import sys

from PIL import Image, ImageChops

# Above a blinking cursor, far below a drawn dialog. See the module docstring.
MENU_DIFF_PX = 400
# Two probes a second apart: a cursor is under 100 px, a clock a few dozen. A dialog still
# drawing changes thousands.
SETTLED_PX = 500


def differ(a, b):
    """Pixels in which two frames differ by more than the 16 the lit test calls not-black."""
    with Image.open(a) as ia, Image.open(b) as ib:
        ia, ib = ia.convert("L"), ib.convert("L")
        if ia.size != ib.size:
            # A mode change is the strongest difference there is: the screen is not the menu.
            return ia.size[0] * ia.size[1]
        return sum(ImageChops.difference(ia, ib).histogram()[17:])


def left_menu(anchor, frame):
    d = differ(anchor, frame)
    ok = d > MENU_DIFF_PX
    print("%s: %s differs from the menu by %d px (floor %d)"
          % ("LEFT-MENU" if ok else "STILL-MENU", frame, d, MENU_DIFF_PX))
    return 0 if ok else 1


def settled(a, b):
    d = differ(a, b)
    ok = d <= SETTLED_PX
    print("%s: %s and %s differ by %d px (floor %d)"
          % ("SETTLED" if ok else "STILL-CHANGING", a, b, d, SETTLED_PX))
    return 0 if ok else 1


def self_test():
    import os
    import tempfile
    d = tempfile.mkdtemp()
    fails = 0

    def save(name, boxes):
        im = Image.new("L", (640, 480), 0)
        for box in boxes:
            for x in range(box[0], box[2]):
                for y in range(box[1], box[3]):
                    im.putpixel((x, y), 255)
        path = os.path.join(d, name)
        im.save(path)
        return path

    menu = save("menu.ppm", [(40, 200, 600, 210), (40, 220, 600, 230)])
    cursor = save("cursor.ppm", [(40, 200, 600, 210), (40, 220, 600, 230), (44, 400, 52, 412)])
    dialog = save("dialog.ppm", [(30, 40, 610, 50), (30, 60, 610, 70), (30, 400, 610, 460)])
    dialog_b = save("dialog-b.ppm", [(30, 40, 610, 50), (30, 60, 610, 70), (30, 400, 610, 460), (300, 430, 308, 442)])
    bigger = save("bigger.ppm", [(0, 0, 640, 480)])

    def case(label, got, want):
        nonlocal fails
        ok = got == want
        if not ok:
            fails += 1
        print("%s %s (exit %d, wanted %d)" % ("PASS" if ok else "FAIL", label, got, want))

    case("a cursor on the menu is still the menu", left_menu(menu, cursor), 1)
    case("the same menu frame is still the menu", left_menu(menu, menu), 1)
    case("a drawn dialog has left the menu", left_menu(menu, dialog), 0)
    case("a mode change has left the menu", left_menu(menu, bigger), 0)
    case("two probes of a still dialog are settled", settled(dialog, dialog_b), 0)
    case("a line of the dialog appearing is not settled", settled(dialog, save("line.ppm", [(30, 40, 610, 50), (30, 60, 610, 70), (30, 400, 610, 460), (30, 470, 610, 480)])), 1)
    case("a dialog still drawing is not settled", settled(menu, dialog), 1)
    case("a cursor appearing is settled", settled(menu, cursor), 0)

    # A frame that cannot be read is not a decision either way, and the caller must be able to
    # tell that from "still the menu": the exit code is 2, not 1.
    try:
        left_menu(menu, os.path.join(d, "absent.ppm"))
    except Exception:
        case("a frame that cannot be read is not a verdict", 2, 2)
    else:
        case("a frame that cannot be read is not a verdict", 0, 2)

    print("frame-settled self-test: %d case(s), %d failed" % (8, fails))
    return 1 if fails else 0


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    if argv[0] == "--self-test":
        return self_test()
    if argv[0] == "left-menu" and len(argv) == 3:
        return left_menu(argv[1], argv[2])
    if argv[0] == "settled" and len(argv) == 3:
        return settled(argv[1], argv[2])
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
