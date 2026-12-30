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


def verdict(path, reason=None):
    try:
        size = os.path.getsize(path)
    except OSError as exc:
        return (3, "NOT MEASURED: the console log %s could not be read (%s), so what the machine said is "
                   "unknown - that is not a pass" % (path, exc))
    if size < FLOOR:
        if reason:
            # AN ENTRY WITH NO CONSOLE IS NOT AN ENTRY THAT SAID NOTHING. Run 52645634462,
            # 2026-12-30: the Utilities entry chainloads a tool that draws on the VGA screen and
            # carries no serial driver, and the installer entry's own boot line has no
            # console=ttyS0 - both came back as reds on a rule neither of them can satisfy. The
            # rule still holds for every entry that does have a console; this branch says which
            # ones do not, in the harness's own words, and names the reason rather than excusing it.
            return (6, "NOT APPLICABLE: this entry's own machinery never writes to this port (%s), so "
                       "an empty console says nothing about it - the frames are the whole record" % reason)
        return (3, "NOT MEASURED: the console log %s is %d bytes - nothing the machine said is on the "
                   "record, so this row cannot say the entry booted; the frames prove a screen was drawn "
                   "and not which entry drew it" % (path, size))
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
    # An entry whose own machinery has no console is not applicable, and it is still not a pass.
    with tempfile.NamedTemporaryFile("w", suffix=".log", delete=False) as fh:
        path = fh.name
    try:
        code, line = verdict(path, "chainloads a tool with no serial driver")
        if code == 6 and "NOT APPLICABLE" in line and "no serial driver" in line:
            print("PASS an entry with no console of its own is not applicable, with the reason in it")
        else:
            fails += 1
            print("FAIL an entry with no console read as exit %d: %s" % (code, line))
        code, line = verdict(path, None)
        if code == 3:
            print("PASS the same empty console without a reason is still not measured, not excused")
        else:
            fails += 1
            print("FAIL an undeclared empty console read as exit %d" % code)
    finally:
        os.unlink(path)
    case_count = 6
    code, line = verdict("/nonexistent/serial.log")
    if code == 3:
        print("PASS a console that cannot be read is not a pass")
    else:
        fails += 1
        print("FAIL an unreadable console read as exit %d" % code)
    print("self-test: %d/%d case(s)" % (case_count - fails, case_count))
    return 1 if fails else 0


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    if argv[0] == "--self-test":
        return selftest()
    reason = None
    if "--no-serial" in argv:
        i = argv.index("--no-serial")
        reason = argv[i + 1] if i + 1 < len(argv) else "no reason given"
        argv = argv[:i] + argv[i + 2:]
    code, line = verdict(argv[0], reason)
    print("%s: %s" % (argv[1] if len(argv) > 1 else "entry", line))
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
