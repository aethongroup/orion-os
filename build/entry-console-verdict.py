#!/usr/bin/env python3
"""An entry whose console said nothing has not been measured, whatever its frames show.

Run 52194079668, 2026-12-28: the step "Boot menu entry - install, the one that asks" reported SUCCESS
with a 0-byte serial log. The frames were lit, so something drew; nothing on the record said which entry
ran, whether the kernel booted, or whether the Return that selects the entry ever took. Lit pixels are
produced equally by a booted installer, by the menu photographed after a keypress that did nothing, and
by a screen left over from the previous selection.

So the console is the half that names the boot, and this is the rule for it: a console with no bytes is
NOT MEASURED, and says so by name rather than passing on the pictures.

    python3 build/entry-console-verdict.py <serial-log> [entry-name]
    python3 build/entry-console-verdict.py --self-test

Exit 0 the console carries at least one byte, 3 it carries none (not a failure of the entry: a fact
about what this harness could read).
"""
import os
import sys
import tempfile

FLOOR = 1


def verdict(path):
    try:
        size = os.path.getsize(path)
    except OSError as exc:
        return (3, "NOT MEASURED: the console log %s could not be read (%s), so what the machine said is "
                   "unknown - that is not a pass" % (path, exc))
    if size < FLOOR:
        # WHICH ENTRY, AND WHICH PORT. An empty log is a fact about the wiring until the wiring is ruled
        # out: the harness boots QEMU with `-serial file:<path>`, which is the machine's FIRST serial port
        # (ttyS0 at 115200), so an entry whose kernel command line names no console=ttyS0 writes nothing
        # here however well it boots. Measured 2026-12-28, run 52279375900: three entries went red on empty
        # logs, and the guided installer's append line was the cause - console=tty0 and no serial port.
        # Saying only "nothing on the record" sends the reader to the boot when the fault is the command
        # line, so the row names the port and the word the entry has to carry.
        return (3, "NOT MEASURED: the console log %s is %d bytes - nothing the machine said is on the "
                   "record, so this row cannot say the entry booted; the frames prove a screen was drawn "
                   "and not which entry drew it. This harness reads the entry's console from the machine's "
                   "first serial port (ttyS0, 115200) into that file, so an entry whose kernel command line "
                   "carries no console=ttyS0,115200 writes nothing here however well it boots - check the "
                   "entry's append line before blaming the boot" % (path, size))
    return (0, "console %d bytes" % size)


def selftest():
    fails = 0
    def case(label, content, want):
        nonlocal fails
        with tempfile.NamedTemporaryFile("w", suffix=".log", delete=False) as fh:
            fh.write(content)
            path = fh.name
        try:
            code, line = verdict(path)
        finally:
            os.unlink(path)
        ok = code == want
        if not ok:
            fails += 1
        print("%s %s (want exit %d, got %d: %s)" % ("PASS" if ok else "FAIL", label, want, code, line))
    case("an empty console is not measured", "", 3)
    case("a single byte is measured", "x", 0)
    case("a real boot log is measured", "Linux version 6.1.0\n[  OK  ] Started lightdm\n", 0)
    code, line = verdict("/nonexistent/serial.log")
    if code == 3:
        print("PASS a console that cannot be read is not a pass")
    else:
        fails += 1
        print("FAIL an unreadable console read as exit %d" % code)
    print("self-test: %d/%d case(s)" % (4 - fails, 4))
    return 1 if fails else 0


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    if argv[0] == "--self-test":
        return selftest()
    code, line = verdict(argv[0])
    print("%s: %s" % (argv[1] if len(argv) > 1 else "entry", line))
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
