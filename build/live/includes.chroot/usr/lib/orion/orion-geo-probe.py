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
import importlib
import importlib.util
import json
import os
import sys
import time

SHELL = "/usr/share/orion/shell/orion-shell.py"
LIB = "/usr/lib/orion"
ORIGIN = "http://127.0.0.1:18770/geo.html"
ORIGIN_KEY = "http://127.0.0.1:18770"

PAGE = """<!doctype html><meta charset=utf-8><title>location probe</title>
<body style="font:16px system-ui;background:#0b0e16;color:#e8ecf4;padding:24px">
<p id=out>not asked yet</p>
<script>
window.__err=null; window.__asked=0; window.__last=null;
async function ask(){
  window.__asked=1;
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
    # The shell does `import orion_permissions` behind a try/except and carries None when that
    # import fails, and every one of its permission paths is a no-op when it is None. Put the
    # library on the path first so the shell comes up with its own record, and fall back to
    # importing the module here and putting it back on the shell if it still came up empty.
    if LIB not in sys.path:
        sys.path.insert(0, LIB)
    spec = importlib.util.spec_from_file_location("orion_shell_geo", SHELL)
    mod = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(mod)
    except Exception as exc:  # noqa: BLE001 - the reason is the answer
        could_not_measure("the shell would not import: %s: %s" % (exc.__class__.__name__, exc))
    return mod


def permissions_module(shell):
    perms = getattr(shell, "orion_permissions", None)
    if perms is not None:
        print("probe: record module came up with the shell")
        return perms
    try:
        perms = importlib.import_module("orion_permissions")
    except Exception as exc:  # noqa: BLE001
        could_not_measure("orion_permissions would not import: %s: %s" % (exc.__class__.__name__, exc))
    shell.orion_permissions = perms
    print("probe: the shell came up without its record; imported orion_permissions and put it back")
    return perms


def save_prompt_png(win, path):
    """The prompt window itself: the words and the window that shows them, in one picture.

    The screen grab in run 49719283374 was a real 1280x800 picture of the desktop with my own
    window over the dialog, so it was evidence of my window and not of the prompt. This takes the
    dialog, and falls back to the screen only when the dialog gives nothing usable.
    """
    from gi.repository import Gdk
    try:
        gwin = win.get_window()
        if not gwin:
            return (False, "the prompt has no Gdk window")
        w, h = gwin.get_width(), gwin.get_height()
        if w < 50 or h < 50:
            return (False, "the prompt's window is %dx%d" % (w, h))
        pb = Gdk.pixbuf_get_from_window(gwin, 0, 0, w, h)
        if pb is None:
            return (False, "the prompt's window gave no pixbuf")
        pb.savev(path, "png", [], [])
        size = os.path.getsize(path) if os.path.exists(path) else 0
        if size < 5000:
            # a blank or half-painted window: keep nothing and let the caller take the screen
            try:
                os.remove(path)
            except OSError:
                pass
            return (False, "%dx%d but only %d bytes" % (w, h, size))
        return (True, "the prompt window, %dx%d, %d bytes" % (w, h, size))
    except Exception as exc:  # noqa: BLE001
        return (False, "%s: %s" % (exc.__class__.__name__, exc))


def save_screen_png(path):
    """The whole screen, because the prompt is on it and the window alone is not enough.

    Grabbing the dialog's own Gdk window produced a 331-byte PNG in run 49714171962: a blank
    picture that still counted as saved. The root window always has the desktop composited onto
    it, so the prompt is in the frame with the screen it was drawn over, and the size and colour
    count are printed so a blank frame cannot pass as a picture.
    """
    from gi.repository import Gdk
    try:
        root = Gdk.get_default_root_window()
        if root is None:
            return (False, "no root window")
        w, h = root.get_width(), root.get_height()
        pb = Gdk.pixbuf_get_from_window(root, 0, 0, w, h)
        if pb is None:
            return (False, "the root window gave no pixbuf")
        pb.savev(path, "png", [], [])
        try:
            small = list(pb.resize(200, 120).get_pixels())
            colours = len(set(tuple(small[i:i + 3]) for i in range(0, len(small), 3)))
        except Exception:
            colours = -1
        size = os.path.getsize(path) if os.path.exists(path) else 0
        return (True, "%dx%d, %d bytes, %d colours" % (w, h, size, colours))
    except Exception as exc:  # noqa: BLE001
        return (False, "%s: %s" % (exc.__class__.__name__, exc))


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
        return ""
    found[0].clicked()
    return (found[0].get_label() or "").strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/orion-geo-probe")
    ap.add_argument("--click-after", type=float, default=1.0)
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
    perms = permissions_module(shell)

    os.makedirs(a.out, exist_ok=True)
    rec = os.path.join(a.out, "permissions.json")
    perms.path = lambda: rec

    events = []

    # Subclass the shell rather than copying a hand-picked list of its methods. The first version
    # of this probe copied four, and the shell lane's very next commit added permission_kind_name
    # and called it from permission_kind - which this probe did not have, so the shell's own
    # handler died on "'Probe' object has no attribute 'permission_kind_name'" and the run measured
    # the probe instead of the shell. A subclass follows every helper the shell grows. The
    # constructor is skipped on purpose: Shell.__init__ builds the desktop's window.
    class Probe(shell.Shell):
        lang = "ar"

        def __init__(self):
            pass

        def emit(self, line):
            events.append(line)
            print(line, flush=True)

    probe = Probe()
    state = {"answer": "deny", "windows": [], "words": [], "shot": None, "note": ""}
    tries = {"n": 0}

    # The prompt's own title is the one thing on screen that says this window is the permission
    # question and not the desktop. Pick it by that, and only fall back to the newest window.
    prompt_title = shell.lang_words("perm_title", Probe.lang)
    allow_words = [shell.lang_words("perm_allow", l) for l in ("ar", "en")]
    deny_words = [shell.lang_words("perm_deny", l) for l in ("ar", "en")]

    real_ask = probe.permission_ask
    ask_calls = []

    def watching_ask(origin, kind):
        ask_calls.append((origin, kind))
        state["origin"] = origin
        state["kind"] = kind
        tries["n"] = 0

        def look():
            if state["windows"]:
                return False
            tries["n"] += 1
            tops = [w for w in Gtk.Window.list_toplevels() if w.get_visible() and w.get_title()]
            named = [w for w in tops if prompt_title and prompt_title in (w.get_title() or "")]
            pick = named[-1] if named else (tops[-1] if tops else None)
            if pick is None:
                return tries["n"] < 20
            state["windows"].append(pick)
            state["words"] = texts_of(pick)

            def shoot_and_answer():
                # 1200 ms, not 300: the window has been shown, but a capture taken the instant the
                # title exists catches it half-painted, and 300 ms was not enough on the deny pass
                # of run 49719706937 - that frame is a titled window with nothing in it while this
                # report reads its words. A picture and a reading of the same window that disagree
                # are not the same object, so the wait is long enough for a paint, and the words are
                # read again after the frame to say whether the window still had them.
                if state["shot"]:
                    try:
                        pick.present()   # raise it: my own window is kept below, and this is sure
                    except Exception:
                        pass
                    ok, how = save_prompt_png(pick, state["shot"])
                    if not ok:
                        screen_ok, screen_how = save_screen_png(state["shot"])
                        how = "prompt window gave nothing (%s); screen: %s" % (how, screen_how)
                        ok = screen_ok
                    state["shot_ok"] = ok
                    state["shot_how"] = how
                    try:
                        state["words_after"] = texts_of(pick)
                    except Exception as exc:  # noqa: BLE001
                        state["words_after"] = ["(could not be read again: %s)" % exc]
                want = deny_words if state["answer"] == "deny" else allow_words
                got = click_button(pick, want)
                if got:
                    state["clicked"] = got
                else:
                    state["note"] = ("the prompt was drawn but no %s button was in it; closed it"
                                     % ("refuse" if state["answer"] == "deny" else "allow"))
                    try:
                        pick.destroy()
                    except Exception:
                        pass
                return False

            GLib.timeout_add(1200, shoot_and_answer)
            return False

        GLib.timeout_add(int(a.click_after * 1000), look)
        return real_ask(origin, kind)

    probe.permission_ask = watching_ask

    view = WebKit2.WebView()
    # The shell reads what it can off the request and the rest off its view. Give it the view this
    # probe is driving, so a method that asks the view for the page's address has an answer
    # instead of raising into its own except and reporting "unknown".
    probe.view = view
    # Three ways to reach the same property, because this binding names it differently from one
    # release to the next and a settings-level refusal would look exactly like a prompt that
    # was never drawn. Whichever route answers is the one reported.
    try:
        s = view.get_settings()
        was = None
        for route in (lambda: s.get_property("enable-geolocation"),
                      lambda: s.props.enable_geolocation,
                      lambda: s.get_enable_geolocation()):
            try:
                was = route()
                break
            except Exception:
                continue
        s.set_property("enable-geolocation", True)
        print("probe: webkit enable-geolocation was %s, now %s"
              % (was, s.get_property("enable-geolocation")))
    except Exception as exc:  # noqa: BLE001
        print("probe: could not read or set enable-geolocation: %s: %s"
              % (exc.__class__.__name__, exc))

    # The request itself, in the shell's own terms. "deny-unworded kind=unknown" is the shell
    # saying it could not name what the page asked for, and the difference between a binding that
    # hands over a base PermissionRequest and a shell whose mapping is missing a name is the whole
    # answer the shell lane needs. So print what the request is, not what it should have been.
    raw = {}
    real_on_request = probe.on_permission_request

    def watching_on_request(view_, request):
        raw.clear()
        raw["class"] = type(request).__name__
        raw["repr"] = repr(request)[:160]
        try:
            gt = request.get_type()
            raw["gtype"] = str(gt)
            raw["gtype_name"] = getattr(gt, "name", "?")
        except Exception as exc:  # noqa: BLE001
            raw["gtype"] = "RAISED %s: %s" % (exc.__class__.__name__, exc)
        try:
            raw["origin_repr"] = repr(request.get_origin())[:120]
        except Exception as exc:  # noqa: BLE001
            raw["origin_repr"] = "RAISED %s: %s" % (exc.__class__.__name__, exc)
        try:
            raw["kind_from_signal"] = perms.kind_from_signal(raw.get("gtype") or "")
        except Exception as exc:  # noqa: BLE001
            raw["kind_from_signal"] = "RAISED %s: %s" % (exc.__class__.__name__, exc)
        print("probe: request class=%s gtype=%s gtype_name=%s"
              % (raw["class"], raw.get("gtype"), raw.get("gtype_name")))
        print("probe: kind_from_signal(gtype)=%r  origin=%s"
              % (raw.get("kind_from_signal"), raw.get("origin_repr")))
        return real_on_request(view_, request)

    view.connect("permission-request", lambda v, req: watching_on_request(v, req))
    win = Gtk.Window()
    win.set_default_size(900, 500)
    # Behind the prompt, always. In run 49719283374 this window was shown first and stayed on top,
    # so the frame that was supposed to be of the prompt was a picture of this window instead.
    try:
        win.set_keep_below(True)
    except Exception:
        pass
    win.add(view)
    win.show_all()
    view.load_html(PAGE, ORIGIN)

    def fresh_view():
        """A new WebView for each pass, because the second pass was refused from a cached answer.

        Run 49714171962: the deny pass drew the prompt and was refused; the allow pass then called
        getCurrentPosition in the same document and WebKit answered from the decision it already
        held, so the shell was never consulted and there was no prompt to accept. A new view, a new
        document and a new permission context is the only way to ask the same question twice and
        get two independent answers.
        """
        v = WebKit2.WebView()
        try:
            v.get_settings().set_property("enable-geolocation", True)
        except Exception:
            pass
        v.connect("permission-request", lambda vv, req: watching_on_request(vv, req))
        return v

    def pump(seconds):
        end = time.time() + seconds
        while time.time() < end:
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
        for _ in range(600):
            v = js("String(window.__last==null?'':window.__last)")
            if v:
                return v
            for _ in range(3):
                Gtk.main_iteration_do(False)
                time.sleep(0.02)
        return ""

    pump(1.0)
    ready = ""
    for _ in range(400):
        ready = js("String(document.readyState)+'|'+String(typeof window.ask)")
        if ready == "complete|function":
            break
        pump(0.1)
    print("probe: document %s" % (ready or "(no answer)"))
    if ready != "complete|function":
        could_not_measure("the probe's own page never finished loading (readyState=%r), so nothing "
                          "it asked would be a measurement of the shell" % ready)
    # A WebKit built without geolocation would refuse the page before any handler is consulted,
    # and that would look exactly like the defect. It is not the defect; it is a different
    # machine than the one this probe is for.
    has_geo = js("String(typeof navigator.geolocation)")
    print("probe: navigator.geolocation is %s" % (has_geo or "(no answer)"))
    if "undefined" in (has_geo or "") or not has_geo:
        could_not_measure("this WebKit has no navigator.geolocation, so no page here can ask for "
                          "location and no handler can be reached")

    fails = []
    results = {}

    for answer in ("deny", "allow"):
        state["answer"] = answer
        state["windows"] = []
        state["words"] = []
        state["note"] = ""
        state["clicked"] = ""
        state["shot"] = os.path.join(a.out, "prompt-%s.png" % answer)
        state["shot_ok"] = False
        if os.path.exists(rec):
            os.remove(rec)          # each pass starts with no record, whatever key the shell uses
        # A fresh view for each pass: see fresh_view() above for why a reload was not enough.
        try:
            win.remove(view)
        except Exception:
            pass
        view = fresh_view()
        win.add(view)
        view.show_all()
        probe.view = view
        view.load_html(PAGE, ORIGIN)
        for _ in range(200):
            if js("String(document.readyState)+'|'+String(typeof window.ask)") == "complete|function":
                break
            pump(0.05)
        before = len(events)
        got = call_page("ask()")
        asked = [e for e in events[before:] if "asking" in e]
        page_asked = js("String(window.__asked)") == "1"
        out_text = js("String(document.getElementById('out')?document.getElementById('out')"
                      ".textContent:'(no #out)')")
        try:
            with open(rec, encoding="utf-8") as fh:
                record = json.load(fh).get("decisions", {})
        except (OSError, ValueError):
            record = {}
        results[answer] = {"page": got, "asked": bool(asked), "page_asked": page_asked,
                           "words": list(state["words"]),
                           "record": record, "clicked": state.get("clicked", ""),
                           "note": state["note"], "shot": state["shot_ok"],
                           "origin": state.get("origin", ""), "kind": state.get("kind", "")}
        print("")
        print("== the page asked, and the answer was %s ==" % answer)
        print("  request seen      kind=%s origin=%s" % (state.get("kind", ""), state.get("origin", "")))
        print("  request type      class=%s gtype=%s -> kind_from_signal=%r"
              % (raw.get("class", "(never delivered)"), raw.get("gtype", "-"),
                 raw.get("kind_from_signal", "-")))
        print("  origin on request %s" % raw.get("origin_repr", "-"))
        print("  prompt drawn      %s" % ("yes" if asked else "NO"))
        if state["words"]:
            print("  the prompt said   %s" % " | ".join(state["words"]))
        else:
            print("  the prompt said   (nothing captured)")
        after = state.get("words_after")
        print("  after the frame   %s" % (" | ".join(after) if after else
                                          "(the window was gone or could not be read again)"))
        print("  the button        %s" % (state.get("clicked") or "(none pressed)"))
        print("  frame saved       %s (%s)" % ("yes" if state["shot_ok"] else "NO",
                                              state.get("shot_how", "not attempted")))
        if state["note"]:
            print("  note              %s" % state["note"])
        print("  the page itself   asked=%s, its own line reads %r" % (page_asked, out_text))
        print("  the page got back %s" % (got or "(nothing)"))
        print("  the record holds  %s" % (json.dumps(record) if record else "(nothing)"))

        if not page_asked:
            fails.append("the probe's page never ran its own ask() (answer %s), so this pass "
                         "measured nothing - the probe, not the shell" % answer)
        elif not asked:
            fails.append("a page asking for location drew no prompt (answer %s)" % answer)
        if asked and not state.get("clicked"):
            fails.append("the prompt was drawn but carried no answer button (answer %s)" % answer)
        if answer == "deny" and not got.startswith("refused:PermissionDenied"):
            fails.append("a refusal did not stop the page (answer deny, page got %r)" % (got,))
        if answer == "allow" and got.startswith("refused:PermissionDenied"):
            fails.append("an allowance was refused anyway (page got %r)" % (got,))
        # origin -> kind -> {decision, at}: run 49714171962 held a refusal and this check called it
        # missing, because it read "decision" one level too high.
        decisions = []
        for kindmap in record.values():
            if isinstance(kindmap, dict):
                for row in kindmap.values():
                    if isinstance(row, dict) and "decision" in row:
                        decisions.append(row["decision"])
        if answer == "deny" and perms.DENY not in decisions:
            fails.append("the record holds no refusal (it says %r)" % (record,))
        if answer == "allow" and perms.ALLOW not in decisions:
            fails.append("the record holds no allowance (it says %r)" % (record,))

    print("")
    if not any(r["asked"] for r in results.values()):
        print("orion-geo-probe: FAIL - the shell never asked: a page asking for location drew no "
              "prompt on either answer, so the permission layer covers no location request")
    for f in fails:
        print("orion-geo-probe: FAIL - " + f)
    print("orion-geo-probe: " + ("FAIL" if fails else "ok")
          + " (%d ORION_PERM lines)" % len(events))
    print("pictures: %s/prompt-deny.png %s/prompt-allow.png" % (a.out, a.out))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
