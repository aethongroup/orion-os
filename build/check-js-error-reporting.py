#!/usr/bin/env python3
"""A page error must reach the console, or a working keyboard reads as a broken one.

Run 52194079668, 2026-12-28: the keyboard reached the page (two keydowns recorded, and
ORION_DESKTOP_READY focused on the first ladder attempt) and ctrl+k still opened nothing - 0.009 of the
screen changed at boot, nothing at all at 1440x900. openCmd() is the whole body of that binding, so an
exception inside it is the likeliest reason, and an exception there left no trace anywhere: the page fails
silently and the row reads as a product that ignored the key.

This checks the three things that make the trace certain, and it cannot run WebKit, so it checks the
source rather than the behaviour:

  1. the hook is installed BEFORE any page script - it is the first string the injected start script
     concatenates, because a script that throws while the page is starting is the one nothing else reports;
  2. it listens for both shapes: an error event (capture, so resource failures too) and an
     unhandledrejection;
  3. the host answers it: cmd 'jserror' prints ORION_SHELL js-error= with the message, the line and the
     stack, and repeats are counted rather than repeated.

    python3 build/check-js-error-reporting.py
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell", "orion-shell.py")


def main():
    src = open(SHELL, encoding="utf-8").read()
    fails = []

    def check(name, cond, detail=""):
        if not cond:
            fails.append("%s%s" % (name, (": " + detail) if detail else ""))

    hook = re.search(r'JS_ERROR_JS = """(.*?)"""', src, re.S)
    check("the hook exists", hook is not None)
    body = hook.group(1) if hook else ""
    check("it listens for page errors", "addEventListener('error'" in body)
    check("it listens for unhandled rejections", "addEventListener('unhandledrejection'" in body)
    check("it reports the line and the stack",
          "e.lineno" in body and "e.colno" in body and "e.error&&e.error.stack" in body)
    check("it posts to the host's bridge", "messageHandlers.orion.postMessage" in body)
    check("it cannot throw while reporting", "catch(e){}" in body.replace(" ", ""))
    check("it keeps a bounded record", "st.first.length<40" in body)

    order = re.search(r"return (.*?)\n\n", src[src.index("def start_script"):], re.S)
    ret = order.group(1) if order else ""
    check("the hook is installed before every other injected script",
          ret.strip().startswith("self.JS_ERROR_JS +"), ret.strip()[:80])

    handler = re.search(r'if cmd == "jserror":(.*?)\n        if cmd == "sysinfo":', src, re.S)
    check("the host handles the report", handler is not None)
    h = handler.group(1) if handler else ""
    check("...and prints it as a js-error line", 'ORION_SHELL js-error=' in h)
    check("...with the message, the line and the stack",
          "data.get(\"msg\")" in h and "data.get(\"line\")" in h and "data.get(\"stack\")" in h)
    check("...counting repeats instead of repeating them", "seen[key] == 1" in h)

    for f in fails:
        print("FAIL: %s" % f, file=sys.stderr)
    if fails:
        return 1
    print("PASS: a page error or an unhandled rejection is reported to the host before any page script runs, "
          "and the host prints ORION_SHELL js-error= with the message, the line and the stack, once per "
          "distinct error with a count")
    return 0


if __name__ == "__main__":
    sys.exit(main())
