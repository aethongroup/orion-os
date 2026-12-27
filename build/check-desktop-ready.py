#!/usr/bin/env python3
"""ORION_DESKTOP_READY must mean "painted AND focused", and must be able to say why it is not.

Run 52122780460, 2026-12-27: the installed system booted, lightdm started, the shell came up and answered
/api/health - and the shell window was never the active window (active=False toplevel=False
win_focus=WebKitWebView view_is_focus=True view_has_focus=False). The shell had said nothing, because on that
boot the page did finish loading and readiness meant only that; the harness waited 1200s for a signal that
could not come, and the console gave no reason.

Two things are checked here, and neither needs a machine:

  1. the rule, both ways: painted but unfocused is withheld and names the window as the missing piece; an
     active window with an unfocused view is withheld and names the view; all three is ready; nothing painted
     is withheld as not-painted. A rule that can only pass has not been fixed.
  2. one place decides: the shell imports the rule, its load-finished path asks the ladder rather than
     claiming readiness itself, and the ready mark is written in exactly one function.

    python3 build/check-desktop-ready.py            # run it
    python3 build/check-desktop-ready.py --selftest # the rule, exercised on fixtures
"""
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell")
RULE = os.path.join(SHELL, "ready_rule.py")
SHELL_PY = os.path.join(SHELL, "orion-shell.py")


def load_rule():
    spec = importlib.util.spec_from_file_location("ready_rule", RULE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def selftest():
    rule = load_rule()
    fails = []

    def check(name, cond, detail):
        if not cond:
            fails.append("%s: %s" % (name, detail))

    got = rule.verdict(True, False, True)
    check("painted but unfocused is withheld", got["state"] == rule.WITHHELD, got)
    check("...and names the window, not the page", got["reason"] == "window-not-active", got)
    check("...and says what that costs", "never activated" in got["why"], got)

    got = rule.verdict(True, True, False)
    check("active window with an unfocused view is withheld", got["state"] == rule.WITHHELD, got)
    check("...and names the view", got["reason"] == "view-has-no-focus", got)

    got = rule.verdict(False, False, False)
    check("nothing painted is withheld as not-painted", got["reason"] == "not-painted", got)

    got = rule.verdict(True, True, True)
    check("painted, active and focused is ready", got["state"] == rule.READY, got)

    line = rule.line("ready-attempt-3", True, False, True, attempt=3)
    check("a withheld line names the reason and the two booleans",
          "withheld" in line and "reason=window-not-active" in line and "active=false" in line
          and "view_has_focus=true" in line, line)
    check("...and is not the final word unless it is", "withheld-final" not in line, line)
    final = rule.line("ready-attempt-7", True, False, True, attempt=7, final=True)
    check("the last attempt says it is the last", "withheld-final" in final, final)
    ready = rule.line("ready-attempt-1", True, True, True, attempt=1)
    check("a ready line carries the marker its readers wait for",
          ready.startswith("ORION_DESKTOP_READY ") and "withheld" not in ready, ready)

    src = open(SHELL_PY, encoding="utf-8").read()
    check("the shell imports the rule", "from ready_rule import" in src, "no import of ready_rule")
    check("the load-finished path asks the ladder instead of claiming readiness",
          "self._painted = True" in src and "self._ready_ladder()" in src, "on_load does not use the ladder")
    onload = src.split("def on_load(", 1)[1].split("def ", 1)[0] if "def on_load(" in src else ""
    # The comment in that block names mark_ready() on purpose, so the check is for the call, not the word.
    check("...and does not call mark_ready() itself", "self.mark_ready()" not in onload,
          "on_load still calls mark_ready directly")

    for f in fails:
        print("FAIL: %s" % f, file=sys.stderr)
    if fails:
        return 1
    print("PASS: readiness is painted AND focused; painted-but-unfocused and active-but-unfocused are "
          "withheld with the reason named, the last attempt says it is the last, and the shell asks this rule "
          "rather than claiming readiness on load")
    return 0


if __name__ == "__main__":
    sys.exit(selftest())
