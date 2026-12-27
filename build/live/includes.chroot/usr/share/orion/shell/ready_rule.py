"""When the desktop may say it is ready, in one place, with no GTK in the way.

ORION_DESKTOP_READY used to mean "the page finished loading". On 2026-12-27 run 52122780460 the
installed system booted, lightdm started, the shell came up and answered /api/health - and the shell
window never became the active window, so the desktop never took the keyboard. The shell wrote nothing
about readiness, because on that boot the load did finish; the harness then waited twenty minutes for a
signal that was never going to be sent, and stopped with no reason on the console. Two defects in one
word: a signal that did not mean what its readers thought, and a signal that could not say why it was
not being sent.

So the rule is here, and it is three facts, not one:

  painted     the document finished loading and the window has been shown
  active      the toplevel holds the global input focus (win.is_active())
  view        the webview holds focus inside that toplevel (view.has_focus())

All three: ready. Anything else: withheld, and the reason names which one is missing, because
"the desktop is up but not focused" and "the desktop never drew" are different faults with different
fixes, and a reader must not have to guess which one they are looking at.

    python3 build/check-desktop-ready.py --selftest     # exercises this file
"""
import json

READY = "ready"
WITHHELD = "withheld"


def verdict(painted, active, view_has_focus):
    """The state of the readiness claim, and the reason when it is withheld."""
    if not painted:
        return {"state": WITHHELD, "reason": "not-painted",
                "why": "the document has not finished loading, so there is no desktop to be ready"}
    if not active:
        return {"state": WITHHELD, "reason": "window-not-active",
                "why": ("the page is up and the toplevel does not hold the input focus, so keys typed at "
                        "this desktop go to whatever does - the shell window was never activated")}
    if not view_has_focus:
        return {"state": WITHHELD, "reason": "view-has-no-focus",
                "why": ("the toplevel is active and the webview inside it does not hold focus, so the page "
                        "receives nothing and the caret is not in it")}
    return {"state": READY, "reason": "painted-and-focused",
            "why": "the page is up, the window holds the input focus and the view holds focus inside it"}


def line(where, painted, active, view_has_focus, attempt=None, final=False):
    """The console line for that verdict, in the shell's own vocabulary."""
    got = verdict(painted, active, view_has_focus)
    if got["state"] == READY:
        return "ORION_DESKTOP_READY focused where=%s attempt=%s" % (where, attempt if attempt is not None else "-")
    head = "ORION_DESKTOP_READY withheld-final" if final else "ORION_DESKTOP_READY withheld"
    return "%s where=%s attempt=%s reason=%s active=%s view_has_focus=%s painted=%s why=%s" % (
        head, where, attempt if attempt is not None else "-", got["reason"],
        json.dumps(bool(active)), json.dumps(bool(view_has_focus)), json.dumps(bool(painted)), got["why"])
