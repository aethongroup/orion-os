#!/usr/bin/env python3
"""Location probe: does a page that asks for its location actually get asked?

The camera probe cannot run on this image. Run 49681291279 settled that: this WebKit is built
without the mock capture device centre, enumerateDevices returns nothing, and WebKit stops with
"no device was found amongst 0 devices" before any permission handler is consulted. A location
request needs no hardware, so it reaches the same handler with nothing in the way, and the
question this lane exists to answer - does a page get asked before it gets a device permission -
can be answered with it.

What it prints, in the two halves the report needs:
  1. whether a page asking for location draws the shell's prompt at all, and what that prompt says
  2. what the page gets back when the answer is refuse, and when it is accept

Exit codes, the fleet rule: 0 measured and both answers behaved, 1 measured and something did
not, 3 could not measure with the reason printed. A page that asks and gets no prompt is 1: that
is the defect, not a missing measurement.
"""
import argparse
import importlib.util
import os
import sys
import time

SHELL = "/usr/share/orion/shell/orion-shell.py"
ORIGIN = "http://127.0.0.1:18770/geo.html"

PAGE = """<!doctype html><meta charset=utf-8><title>location probe</title>
<body style="font:16px system-ui;background:#0b0e16;color:#e8ecf4;padding:24px">
<p id=out>not asked yet</p>
<script>
window.__err=null;
async function ask(){
  document.getElementById('out').textContent='asking';
  return await new Promise(function(res){
    navigator.geolocation.getCurrentPosition(
      function(p){
        document.getElementById('out').textContent='granted';
        res('granted:'+p.coords.latitude.toFixed(3)+','+p.coords.longitude.toFixed(3));
      },
      function(e){
        window.__err=e.code+': '+e.message;
        document.getElementById('out').textContent='refused: '+window.__err;
        res('refused:'+(e.code===1?'PermissionDenied':'code'+e.code));
      },
      {timeout:8000, maximumAge:0});
  });
}
</script>"""


def could_not_measure(why):
    print("orion-geo-probe: could-not-measure - " + why)
    sys.exit(3)


def load_shell():
    if not os.path.exists(SHELL):
        could_not_measure("%s is not on this machine" % SHELL)
    spec = importlib.util.spec_from_file_location("orion_shell_geo", SHELL)
    mod = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(mod)
    except Exception as exc:  # noqa: BLE001 - the reason is the answer
        could_not_measure("the shell would not import: %s: %s" % (exc.__class__.__name__, exc))
    return mod


def save_window_png(win, path):
    from gi.repository import Gdk
    try:
        gwin = win.get_window()
        if not gwin:
            return False
        w, h = gwin.get_width(), gwin.get_height()
        pb = Gdk.pixbuf_get_from_window(gwin, 0, 0, w, h)
        if pb is None:
            return False
        pb.savev(path, "png", [], [])
        return True
    except Exception:
        return False


def texts_of(win):
    """Every word the window is showing, so the report can say what the prompt said."""
    from gi.repository import Gtk
    out = []

    def walk(widget):
        if isinstance(widget, Gtk.Label):
            t = (widget.get_text() or "").strip()
            if t:
                out.append(t)
        if isinstance(widget, Gtk.Button):
            t = (widget.get_label() or "").strip()
            if t and t not in out:
                out.append(t)
        if isinstance(widget, Gtk.Container):
            for child in widget.get_children():
                walk(child)

    walk(win)
    return out


def click_button(win, labels):
    from gi.repository import Gtk
    found = []

    def walk(widget):
        if isinstance(widget, Gtk.Button):
            text = (widget.get_label() or "").strip()
            if text in labels:
                found.append(widget)
                return
        if isinstance(widget, Gtk.Container):
            for child in widget.get_children():
                walk(child)

    walk(win)
    if not found:
        return False
    found[0].clicked()
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/orion-geo-probe")
    ap.add_argument("--click-after", type=float, default=1.5)
    a = ap.parse_args()

    try:
        import gi
        gi.require_version("Gtk", "3.0")
        gi.require_version("WebKit2", "4.1")
        from gi.repository import GLib, Gtk, WebKit2  # noqa: F401
    except Exception as exc:  # noqa: BLE001
        could_not_measure("no GTK3/WebKit2 4.1 here: %s" % exc)
    if not os.environ.get("DISPLAY"):
        could_not_measure("no DISPLAY: this probe needs a display, even a virtual one")

    shell = load_shell()
    try:
        perms = shell.orion_permissions
    except Exception:  # noqa: BLE001
        could_not_measure("orion_permissions did not come with the shell")

    os.makedirs(a.out, exist_ok=True)
    rec = os.path.join(a.out, "permissions.json")
    if os.path.exists(rec):
        os.remove(rec)
    perms.path = lambda: rec

    events = []

    class Probe:
        lang = "ar"
        on_permission_request = shell.Shell.on_permission_request
        permission_kind = shell.Shell.permission_kind
        permission_origin = shell.Shell.permission_origin
        permission_label = shell.Shell.permission_label
        permission_ask = shell.Shell.permission_ask

        def emit(self, line):
            events.append(line)
            print(line, flush=True)

    probe = Probe()
    state = {"answer": "deny", "windows": [], "words": [], "shot": None}

    real_ask = probe.permission_ask
    ask_calls = []

    def watching_ask(origin, kind):
        ask_calls.append((origin, kind))
        from gi.repository import GLib

        def look():
            for w in Gtk.Window.list_toplevels():
                if w.get_visible() and w.get_title() and w not in state["windows"]:
                    state["windows"].append(w)
                    state["words"] = texts_of(w)
                    if state["shot"]:
                        save_window_png(w, state["shot"])
                    labels = [shell.lang_words("perm_allow", Probe.lang),
                              shell.lang_words("perm_deny", Probe.lang)]
                    click_button(w, [labels[1] if state["answer"] == "deny" else labels[0]])
                    return False
            return True

        GLib.timeout_add(int(a.click_after * 1000), look)
        return real_ask(origin, kind)

    probe.permission_ask = watching_ask

    view = WebKit2.WebView()
    view.connect("permission-request", lambda v, req: probe.on_permission_request(v, req))
    win = Gtk.Window()
    win.set_default_size(900, 500)
    win.add(view)
    win.show_all()
    view.load_html(PAGE, ORIGIN)

    deadline = time.time() + 30
    while time.time() < deadline:
        Gtk.main_iteration_do(False)
        time.sleep(0.02)

    def js(script):
        out = {}

        def done(v, res, _user_data=None):
            try:
                out["v"] = v.run_javascript_finish(res).get_js_value().to_string()
            except Exception as exc:  # noqa: BLE001
                out["v"] = "ERR " + str(exc)

        view.run_javascript(script, None, done, None)
        for _ in range(400):
            Gtk.main_iteration_do(False)
            if "v" in out:
                break
            time.sleep(0.02)
        return out.get("v", "")

    def call_page(expr):
        js("window.__last=null; (" + expr + ").then(function(v){window.__last=String(v);},"
           "function(e){window.__last='ERR '+e;}); 'started'")
        for _ in range(400):
            v = js("String(window.__last===null?'':window.__last)")
            if v:
                return v
            for _ in range(3):
                Gtk.main_iteration_do(False)
                time.sleep(0.02)
        return ""

    fails = []
    results = {}

    for answer in ("deny", "allow"):
        state["answer"] = answer
        state["windows"] = []
        state["words"] = []
        state["shot"] = os.path.join(a.out, "prompt-%s.png" % answer)
        perms.forget(ORIGIN, "geolocation")   # each pass starts with no record
        before = len(events)
        got = call_page("ask()")
        asked = [e for e in events[before:] if "asking" in e]
        row = perms.lookup(ORIGIN, "geolocation")
        results[answer] = {"page": got, "asked": bool(asked), "words": list(state["words"]),
                           "record": row}
        print("")
        print("== the page asked, and the answer was %s ==" % answer)
        print("  prompt drawn      %s" % ("yes" if asked else "NO"))
        if state["words"]:
            print("  the prompt said   %s" % " | ".join(state["words"]))
        else:
            print("  the prompt said   (nothing captured)")
        print("  the page got back %s" % (got or "(nothing)"))
        print("  the record holds  %s" % (row,))

        if not asked:
            fails.append("a page asking for location drew no prompt (answer %s)" % answer)
        if answer == "deny" and not got.startswith("refused:PermissionDenied"):
            fails.append("a refusal did not stop the page (answer deny, page got %r)" % (got,))
        if answer == "allow" and got.startswith("refused:PermissionDenied"):
            fails.append("an allowance was refused anyway (page got %r)" % (got,))
        if answer == "deny" and row != perms.DENY:
            fails.append("the record does not hold the refusal (it says %r)" % (row,))
        if answer == "allow" and row != perms.ALLOW:
            fails.append("the record does not hold the allowance (it says %r)" % (row,))

    print("")
    if not any(r["asked"] for r in results.values()):
        print("orion-geo-probe: FAIL - the shell never asked: a page asking for location drew no "
              "prompt on either answer, so the permission layer covers no location request")
    for f in fails:
        print("orion-geo-probe: FAIL - " + f)
    print("orion-geo-probe: " + ("FAIL" if fails else "ok")
          + " (%d checks, %d ORION_PERM lines)" % (4 + len(fails), len(events)))
    print("pictures: %s/prompt-deny.png %s/prompt-allow.png" % (a.out, a.out))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
