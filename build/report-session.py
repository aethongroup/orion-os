#!/usr/bin/env python3
"""Say whether the boot that wrote an ORION_FALLBACK_REPORT block got a session up.

The frame verdict answers "was anything drawn", and on run 51423168975 that was the wrong question
for the entry named fail-safe graphics: 12,665 lit pixels on a 1280x800 screen - one per cent, a
text console - read as a pass while the same boot's own report said "lightdm.service active:
failed" and lightdm's log said "Failed to start seat: seat0". Pixels can say something is drawn;
only the report can say a session is up. So the block decides, and the frames stay as the record of
what was on screen.

The display manager is only one route to a session. The entry that carries orion.console-startx=1
skips lightdm on purpose and starts X from tty1, so run 51479857001's row said "the display manager
is inactive, so no session came up" about the entry working exactly as designed. A session is up
when ANY of these is true, and the reason names which one said so: the display manager is active;
Xorg is running; an X11 socket exists; or the console-startx route is on the command line and a
session process (orion-session, orion-shell, openbox, startx, xinit) is running.

Exit 0 when a session is up, 1 when none of them is, 2 when the serial carries no report block at
all - a boot that never wrote one has nothing to say here and the frame verdict stands alone.

usage: report-session.py <serial-log>
"""
import re
import sys

KEYS = ("display-manager.service active", "lightdm.service active")


def main():
    if len(sys.argv) < 2:
        print("usage: report-session.py <serial-log>", file=sys.stderr)
        return 2
    try:
        with open(sys.argv[1], "r", errors="replace") as fh:
            text = fh.read()
    except OSError as exc:
        print("session=unread (%s)" % exc)
        return 2
    if "ORION_FALLBACK_REPORT begin" not in text:
        print("session=unknown (this boot wrote no ORION_FALLBACK_REPORT block)")
        return 2
    found = {}
    for key in KEYS:
        hits = re.findall(r"^%s:[ \t]*(\S+)[ \t]*$" % re.escape(key), text, re.M)
        if hits:
            found[key] = hits[-1]
    dm = found.get(KEYS[0], "unread")
    ldm = found.get(KEYS[1], "unread")
    print("display-manager=%s lightdm=%s" % (dm, ldm))
    # The other routes, from the session section the report prints.
    def field(name):
        hits = re.findall(r"^%s:[ \t]*(.*)$" % re.escape(name), text, re.M)
        return hits[-1].strip() if hits else ""

    xorg = field("Xorg")
    sockets = field("x11 sockets")
    procs = field("session procs")
    startx = field("console-startx")
    print("xorg=%s sockets=%s console-startx=%s procs=%s"
          % (xorg or "none", sockets or "none", startx or "unread", procs or "none"))
    if dm == "active":
        print("session=up (the display manager is active)")
        return 0
    if xorg:
        print("session=up (Xorg is running: %s)" % xorg.split("|")[0][:80])
        return 0
    if sockets:
        print("session=up (an X11 socket exists: %s)" % sockets[:60])
        return 0
    if startx == "yes" and procs:
        print("session=up (the console route is on the command line and a session process is running: %s)"
              % procs.split("|")[0][:80])
        return 0
    if startx == "yes":
        print("session=down (orion.console-startx=1 is on the command line, so the display manager is "
              "inactive by design, and no X server, X11 socket or session process is running either)")
        return 1
    print("session=down (the display manager is %s, and no X server, X11 socket or session process "
          "is running)" % dm)
    return 1


if __name__ == "__main__":
    sys.exit(main())
