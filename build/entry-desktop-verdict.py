#!/usr/bin/env python3
"""Did this boot entry draw a desktop, or only a console?

A MARKER IS NOT A DESKTOP. The fail-safe entry announces itself on the serial console, and the row
that waits for that announce passed on run 51758972651 while the screen showed 720x400 text at 11% of
its pixels lit for all 540 seconds of the window. The row was measuring the instrument: the gate had
spoken, and nothing had drawn. A green that means "the announce arrived" is the exact green this
fleet keeps getting burned by, so the entry that promises graphics is judged on its pixels too, and
this verdict cannot pass on a marker.

The input is the line entry-frame-verdict.py already prints:
  frames=108 first_drawn=t005 peak_lit=0.11 peak_px=32484 mode=720x400 after_clear=no left_menu=yes

The rule, and why it is drawn where it is:
  - text mode (720x400, or any mode with no width x height) is a console, whatever is lit;
  - under half the screen lit is not a desktop: the entries that do reach one measure 0.92, the console
    measures 0.11, and nothing measured in between;
  - everything else is a desktop as far as pixels can say. Pixels cannot name a dialog and this does
    not try to: it separates a screen with a desktop on it from a screen with text on it.

Usage: entry-desktop-verdict.py "<verdict line>"   exit 0 desktop, 1 console, 3 could not read a line
       entry-desktop-verdict.py --self-test        both directions, on lines built for the test
"""
import re
import sys

TEXT_MODES = {"720x400", "640x400", "80x25"}


def parse(line):
    lit = re.search(r"peak_lit=([0-9.]+)", line)
    mode = re.search(r"mode=(\S+)", line)
    return (float(lit.group(1)) if lit else None), (mode.group(1) if mode else None)


def verdict(line):
    lit, mode = parse(line)
    if lit is None:
        return 3, "COULD-NOT-RUN: no peak_lit in %r, so no pixel was judged" % line.strip()[:120]
    if mode in TEXT_MODES:
        return 1, "ENTRY_DESKTOP result=fail reason=text-mode peak_lit=%.2f mode=%s - a console, not a desktop" % (lit, mode)
    if lit < 0.5:
        return 1, "ENTRY_DESKTOP result=fail reason=dark peak_lit=%.2f mode=%s - under half the screen lit is not a desktop" % (lit, mode)
    return 0, "ENTRY_DESKTOP result=pass peak_lit=%.2f mode=%s" % (lit, mode)


def self_test():
    cases = [
        ("frames=108 first_drawn=t005 peak_lit=0.11 peak_px=32484 mode=720x400 after_clear=no left_menu=yes", 1,
         "the console this exists for"),
        ("frames=72 first_drawn=t015 peak_lit=0.92 peak_px=263547 mode=720x400 after_clear=yes left_menu=unknown", 1,
         "a lit text screen is still text mode"),
        ("frames=72 first_drawn=t005 peak_lit=0.92 peak_px=283959 mode=640x480 after_clear=no left_menu=yes", 0,
         "a desktop"),
        ("frames=12 first_drawn=none peak_lit=0.00 peak_px=0 mode=- after_clear=no left_menu=no", 1,
         "a black screen"),
        ("nothing measured here", 3, "no line at all"),
    ]
    bad = 0
    for line, want, why in cases:
        rc, out = verdict(line)
        ok = rc == want
        print("%s: %-34s exit %d (wanted %d)" % ("ok  " if ok else "FAIL", why, rc, want))
        if not ok:
            bad += 1
            print("      %s" % out)
    if bad:
        print("FAIL: %d of %d cases" % (bad, len(cases)))
        return 1
    print("PASS: a console, a lit text screen and a black screen are refused; a desktop passes; a line with no "
          "measurement is unmeasured")
    return 0


def main(argv):
    if len(argv) > 1 and argv[1] == "--self-test":
        return self_test()
    if len(argv) < 2:
        print("usage: entry-desktop-verdict.py \"<verdict line>\" | --self-test", file=sys.stderr)
        return 2
    rc, out = verdict(argv[1])
    print(out)
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv))
