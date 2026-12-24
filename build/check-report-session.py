#!/usr/bin/env python3
"""Known-answer exercise for report-session.py.

The row it feeds read green on a lit console once (run 51423168975), so the case that must be red
is the one where the report says the display manager failed, and the case that must be green is a
real session on the fallback driver. A row that can only go green has not been fixed, it has been
reworded.
"""
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
TOOL = HERE / "report-session.py"

BLOCK_DOWN = """[    9.0] systemd[1]: Starting lightdm.service - Light Display Manager...
ORION_FALLBACK_REPORT begin
default target: graphical.target
display-manager.service enabled: alias
display-manager.service active: failed
lightdm.service active: failed
ORION_FALLBACK_REPORT end
"""

BLOCK_UP = """ORION_FALLBACK_REPORT begin
default target: graphical.target
display-manager.service enabled: alias
display-manager.service active: active
lightdm.service active: active
ORION_FALLBACK_REPORT end
"""


def run(path):
    r = subprocess.run([sys.executable, str(TOOL), str(path)], capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def write(directory, name, body):
    p = pathlib.Path(directory) / name
    p.write_text(body)
    return p


with tempfile.TemporaryDirectory(prefix="orion-report-session-") as tmp:
    # the exact shape of run 51423168975: a lit console, and a report that says no session
    code, out = run(write(tmp, "down.log", BLOCK_DOWN))
    assert code == 1, ("a failed display manager must not read as a session", code, out)
    assert "display-manager=failed" in out, out
    assert "session=down" in out, out

    # a real session on the fallback driver
    code, out = run(write(tmp, "up.log", BLOCK_UP))
    assert code == 0, ("an active display manager is a session", code, out)
    assert "session=up" in out, out

    # an entry that writes no report has nothing to say here, and the frames decide alone
    code, out = run(write(tmp, "none.log", "[    1.0] kernel: booting\n"))
    assert code == 2, ("a boot with no report is not a verdict about a session", code, out)

    # a missing file is unread, not a pass
    code, out = run(pathlib.Path(tmp) / "absent.log")
    assert code == 2, ("an unreadable serial is not a pass", code, out)

    # the console route: lightdm inactive BY DESIGN, and X running on tty1 - a session
    code, out = run(write(tmp, "console-up.log", """ORION_FALLBACK_REPORT begin
display-manager.service enabled: alias
display-manager.service active: inactive
lightdm.service active: inactive
--- the session route ---
console-startx: yes
Xorg: 1234 /usr/lib/xorg/Xorg :0 -keeptty vt1|
x11 sockets: X0
session procs: 1250 orion-session|
ORION_FALLBACK_REPORT end
"""))
    assert code == 0, ("the console route with X running is a session", code, out)
    assert "session=up" in out, out

    # the console route with nothing running: the display manager is inactive by design, so the
    # row must say that the route itself produced nothing - which is what run 51479857001 was
    code, out = run(write(tmp, "console-dead.log", """ORION_FALLBACK_REPORT begin
display-manager.service active: inactive
lightdm.service active: inactive
console-startx: yes
Xorg:
x11 sockets:
session procs:
ORION_FALLBACK_REPORT end
"""))
    assert code == 1, ("the console route with nothing running is not a session", code, out)
    assert "inactive by design" in out, out

    # the last block wins: a report that appears twice must be read from the last one
    code, out = run(write(tmp, "twice.log", BLOCK_DOWN + BLOCK_UP))
    assert code == 0, ("the newest block is the one that counts", code, out)

print("PASS: a failed display manager reads as no session, an active one reads as a session, "
      "a boot with no report is not a verdict, and an unreadable serial is not a pass")
