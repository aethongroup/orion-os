#!/usr/bin/env python3
"""Say whether the boot that wrote an ORION_FALLBACK_REPORT block got a session up.

The frame verdict answers "was anything drawn", and on run 51423168975 that was the wrong question
for the entry named fail-safe graphics: 12,665 lit pixels on a 1280x800 screen - one per cent, a
text console - read as a pass while the same boot's own report said "lightdm.service active:
failed" and lightdm's log said "Failed to start seat: seat0". Pixels can say something is drawn;
only the report can say a session is up. So the block decides, and the frames stay as the record of
what was on screen.

Exit 0 when the display manager is active, 1 when it is not, 2 when the serial carries no report
block at all - a boot that never wrote one has nothing to say here and the frame verdict stands
alone.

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
    if dm == "active":
        print("session=up (the display manager is active)")
        return 0
    print("session=down (the display manager is %s, so no session came up on that screen)" % dm)
    return 1


if __name__ == "__main__":
    sys.exit(main())
