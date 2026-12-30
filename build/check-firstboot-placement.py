#!/usr/bin/env python3
"""check-firstboot-placement.py - does the card's clamp read the screen or its own memory?

Run 52775210203 measured the no-network card at 254,252 780x640 on a 1280x800 screen - 92 px
past the bottom edge - while the clamp was connected and logging "card inside the screen
(after-growth): 780x640 at 250,100". The clamp read win.get_position(), GTK's cached idea of
where the window is, and the window manager had placed the window elsewhere. Both numbers
were true at once, and the one the person sees was the one nothing read.

This check lifts `_client_geometry()` and `place_card()` out of orion-firstboot - the shipped
text, not a copy - and runs them against fake windows:

  server-elsewhere   GTK says 250,100 and the server says 254,252   -> the server's numbers win
  agree-inside       both say 300,100 and it fits                  -> nothing is moved
  server-silent      the server cannot be asked                    -> falls back, and says so
  planted-old-path   a reader that only asks the window            -> must FAIL by name

Exit 0 measured and behaved, 1 measured and wrong, 3 could not measure.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "live/includes.chroot/usr/local/bin/orion-firstboot")

FAILS = []


def fail(name, why):
    FAILS.append("%s: %s" % (name, why))
    print("FAIL  %s - %s" % (name, why))


def ok(name):
    print("ok    %s" % name)


def lift():
    """The shipped text of the two functions this check is about."""
    text = open(SRC, encoding="utf-8").read()
    out = []
    m = re.search(r"^def place_card\(.*?(?=^def |^class )", text, re.S | re.M)
    if not m:
        print("COULD-NOT-MEASURE: orion-firstboot has no place_card()")
        sys.exit(3)
    out.append(m.group(0))
    m = re.search(r"^    def _client_geometry\(.*?(?=^    def )", text, re.S | re.M)
    if not m:
        print("COULD-NOT-MEASURE: orion-firstboot has no _client_geometry(), so the clamp has no "
              "reading of its own to check")
        sys.exit(3)
    body = "\n".join(line[4:] if line.startswith("    ") else line
                     for line in m.group(0).rstrip().split("\n"))
    out.append(body)
    return "\n\n".join(out)


class Geo:
    def __init__(self, w, h):
        self.width = w
        self.height = h


class FakeGdkWin:
    def __init__(self, w, h, x, y, raises=False):
        self._geo = Geo(w, h)
        self._xy = (x, y)
        self._raises = raises

    def get_geometry(self):
        if self._raises:
            raise RuntimeError("no geometry from this window")
        return self._geo

    def get_root_coords(self, x, y):
        if self._raises:
            raise RuntimeError("no root coordinates from this window")
        return self._xy


class FakeWin:
    def __init__(self, size, pos, gdkwin):
        self._size = size
        self._pos = pos
        self._gdkwin = gdkwin

    def get_size(self):
        return self._size

    def get_position(self):
        return self._pos

    def get_window(self):
        return self._gdkwin


def namespace(src, win, logs):
    ns = {"log": logs.append, "win": win}
    exec(compile(src, "orion-firstboot:lifted", "exec"), ns)
    return ns


OLD_READER = '''def _client_geometry():
    w, h = win.get_size()
    x, y = win.get_position()
    return w, h, x, y
'''


def main():
    src = lift()

    # 1. the run's own numbers: GTK cached 250,100; the server had 254,252.
    logs = []
    win = FakeWin((780, 640), (250, 100), FakeGdkWin(780, 640, 254, 252))
    ns = namespace(src, win, logs)
    w, h, x, y = ns["_client_geometry"]()
    if (w, h, x, y) != (780, 640, 254, 252):
        fail("server-elsewhere", "the reader returned %r and the server says 254,252" % ((w, h, x, y),))
    elif not any("from the X server" in line and "250,100" in line for line in logs):
        fail("server-elsewhere", "the two readings disagree and nothing in the log says so: %r" % (logs,))
    else:
        nx, ny = ns["place_card"](1280, 800, w, h, x, y, 0, 0, 0)
        if (nx, ny) != (254, 152):
            fail("server-elsewhere", "the clamp put the card at %r; 254,152 is the corner that fits"
                 % ((nx, ny),))
        else:
            ok("server-elsewhere")

    # 2. a card both instruments agree is inside is left alone.
    logs = []
    win = FakeWin((780, 600), (300, 100), FakeGdkWin(780, 600, 300, 100))
    ns = namespace(src, win, logs)
    w, h, x, y = ns["_client_geometry"]()
    nx, ny = ns["place_card"](1280, 800, w, h, x, y, 0, 0, 0)
    if (nx, ny) != (300, 100):
        fail("agree-inside", "a card that fits was moved to %r" % ((nx, ny),))
    elif any("disagree" in line or "from the X server" in line for line in logs):
        fail("agree-inside", "the two readings agree and the log still claims a disagreement")
    else:
        ok("agree-inside")

    # 3. no server to ask: the window's own numbers, and the log says which it used.
    logs = []
    win = FakeWin((780, 640), (250, 100), FakeGdkWin(0, 0, 0, 0, raises=True))
    ns = namespace(src, win, logs)
    got = ns["_client_geometry"]()
    if got != (780, 640, 250, 100):
        fail("server-silent", "the fallback returned %r instead of the window's own numbers" % (got,))
    elif not any("could not be read from the X server" in line for line in logs):
        fail("server-silent", "the server could not be asked and the log does not say so")
    else:
        ok("server-silent")

    # 4. the planted defect: the reader this change replaces must fail case 1 by name.
    logs = []
    win = FakeWin((780, 640), (250, 100), FakeGdkWin(780, 640, 254, 252))
    old = namespace(src + "\n\n" + OLD_READER, win, logs)
    w, h, x, y = old["_client_geometry"]()
    nx, ny = old["place_card"](1280, 800, w, h, x, y, 0, 0, 0)
    if (nx, ny) != (254, 152):
        ok("planted-old-path fails as it should: it clamps to %r, the card stays 92 px past the "
           "bottom" % ((nx, ny),))
    else:
        fail("planted-old-path", "the old reader passed this check, so this check proves nothing")

    if FAILS:
        print("\n%d check(s) are red:" % len(FAILS))
        for line in FAILS:
            print("  %s" % line)
        return 1
    print("\nall four cases measured and behaved")
    return 0


if __name__ == "__main__":
    sys.exit(main())
