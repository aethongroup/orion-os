#!/usr/bin/env python3
"""Boot probe for the permission prompt: does a page that asks actually get asked?

This runs on the built image, where real WebKit2 and a display exist, and it exercises the
shell's own handler rather than a copy of it: it imports orion-shell.py, binds
Shell.on_permission_request to a real WebKitWebView, and makes a real page call
getUserMedia. The window that appears is the window the shell draws; the probe clicks its
buttons the way a person would and reads what the page got back.

What it proves, in order:
  1. a page's request raises the window (ORION_PERM asking)
  2. refusing it makes the page's own call fail, so a refusal blocks
  3. the same page asking again is refused from the record, with no window (deny-remembered)
  4. the record holds the refusal, so a screen reading it would show refused rather than asked

Exit codes follow the fleet rule: 0 measured and passed, 1 measured and failed, 3 could not
measure (no WebKit2, no display, no GTK) with the reason printed. A 3 is not a pass.

Usage on the image:
    xvfb-run -a python3 /usr/lib/orion/orion-perm-probe.py --out /tmp/orion-perm-probe
It prints one line per ORION_PERM event, then "orion-perm-probe: ok|FAIL|could-not-measure",
and writes <out>/prompt.png (the window) and <out>/after-deny.png (the page after a refusal).
"""
import argparse
import importlib.util
import json
import os
import sys
import time

SHELL = "/usr/share/orion/shell/orion-shell.py"

PAGE = """<!doctype html><meta charset=utf-8><title>permission probe</title>
<body style="font:16px system-ui;background:#0b0e16;color:#e8ecf4;padding:24px">
<p id=out>not asked yet</p>
<script>
window.__err=null;
async function tryGet(c){
  try{
    const s=await navigator.mediaDevices.getUserMedia(c);
    s.getTracks().forEach(t=>t.stop());
    return 'granted';
  }catch(e){
    window.__err=e.name+': '+e.message;
    return 'refused:'+e.name;
  }
}
async function ask(){
  document.getElementById('out').textContent='asking';
  const r=await tryGet({video:true});
  document.getElementById('out').textContent = (r==='granted') ? 'granted' : ('refused: '+window.__err);
  return r;
}
async function tryDevice(){
  const d=await navigator.mediaDevices.enumerateDevices();
  const v=d.find(x=>x.kind==='videoinput');
  if(!v) return 'nodevice';
  return await tryGet({video:{deviceId:{exact:v.deviceId}}});
}
async function caps(){
  const out={};
  try{
    const d=await navigator.mediaDevices.enumerateDevices();
    out.devices=d.map(x=>x.kind+'|'+(x.label||'nolabel'));
  }catch(e){ out.devices=['ERR '+e.name]; }
  try{ out.supported=Object.keys(navigator.mediaDevices.getSupportedConstraints()).length; }
  catch(e){ out.supported='ERR'; }
  return JSON.stringify(out);
}
</script>"""


def could_not_measure(why):
    print("orion-perm-probe: could-not-measure - " + why)
    sys.exit(3)


def load_shell():
    if not os.path.exists(SHELL):
        could_not_measure("%s is not on this machine" % SHELL)
    spec = importlib.util.spec_from_file_location("orion_shell_probe", SHELL)
    mod = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(mod)
    except Exception as exc:  # noqa: BLE001 - the reason is the answer
        could_not_measure("the shell would not import: %s: %s" % (exc.__class__.__name__, exc))
    return mod


def save_window_png(win, path):
    """A picture of the window itself, through GTK, so no screenshot tool is needed."""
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


def click_button(win, labels):
    """Press the button whose label is one of these, the way a person would."""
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
    ap.add_argument("--out", default="/tmp/orion-perm-probe")
    ap.add_argument("--answer", choices=("deny", "allow"), default="deny")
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
    # a record of its own, so a decision left on the machine cannot answer this run
    rec = os.path.join(a.out, "permissions.json")
    if os.path.exists(rec):
        os.remove(rec)
    perms.path = lambda: rec

    events = []

    class Probe:
        """The shell's handler, with its own logging and its own window bookkeeping."""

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
    windows = []

    # the window the shell draws is created inside permission_ask; this catches it so the
    # probe can photograph it and press its buttons, without changing the shell's code
    real_ask = probe.permission_ask
    ask_calls = []

    def watching_ask(origin, kind):
        ask_calls.append((origin, kind))
        from gi.repository import GLib

        def look():
            for w in Gtk.Window.list_toplevels():
                if w.get_visible() and w not in windows and w.get_title():
                    windows.append(w)
                    save_window_png(w, os.path.join(a.out, "prompt.png"))
                    labels = [shell.lang_words("perm_allow", Probe.lang),
                              shell.lang_words("perm_deny", Probe.lang)]
                    click_button(w, [labels[1] if a.answer == "deny" else labels[0]])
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
    # the probe serves its own page: it is the HTML above, loaded into this view, and it does
    # not call the shell's API or anything on 127.0.0.1:8770. The base URL is a localhost origin
    # only because getUserMedia needs a secure context, and the port is not the shell's, so the
    # record this run writes can never be mistaken for the shell's own.
    view.load_html(PAGE, "http://127.0.0.1:18770/probe.html")

    deadline = time.time() + 30
    while time.time() < deadline:
        Gtk.main_iteration_do(False)
        time.sleep(0.02)

    def js(script):
        """Run a script in the page and return its answer as a string."""
        out = {}

        # The callback run_javascript hands back takes three arguments - the view, the result,
        # and the user data passed to the call. This was written with two, so every page-side
        # answer arrived as a TypeError inside the callback and run_js returned an empty string.
        # On 2026-12-15 that read as "the page said nothing", five checks failed for the wrong
        # reason, and the probe's own verdict was right about the failure and wrong about why.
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
        """Start an async expression in the page and read its answer back.

        run_javascript cannot return a Promise - WebKit refuses it with "Unsupported result type
        (601)" - so the call returns a marker and the answer is read from a global once it lands.
        Before this, the first call came back as that error and the second as nothing at all,
        which read as the page having no opinion.
        """
        js("window.__last=null; (" + expr + ").then(function(v){window.__last=String(v);},"
           "function(e){window.__last='ERR '+e;}); 'started'")
        for _ in range(300):
            v = js("String(window.__last===null?'':window.__last)")
            if v:
                return v
            for _ in range(3):
                Gtk.main_iteration_do(False)
                time.sleep(0.02)
        return ""

    def ask_page():
        return call_page("ask()")

    fails = []

    # What the machine says it has, before anything is asked of it. On 2026-12-15 a mock capture
    # device was switched on and WebKit still reported no device at all, so the request died on
    # hardware with OverconstrainedError - and "refused" in that answer was not the shell
    # refusing anything. The list is printed so the next reader can tell the two apart.
    print("page devices:", call_page("caps()"))

    first = ask_page()
    print("first call:", first)
    if first.startswith("refused:") and first != "refused:NotAllowedError":
        # Not a permission answer: the request never reached a permission handler. Ask for the
        # other kinds and with no constraints at all, so the log says which shape this machine
        # could satisfy, and says plainly that the refusal above is a device problem.
        print("device diagnosis (the refusal above is hardware, not permission):")
        for label, expr in (("the device it lists", "tryDevice()"),
                            ("video:true", "tryGet({video:true})"),
                            ("audio:true", "tryGet({audio:true})"),
                            ("video+audio", "tryGet({video:true,audio:true})"),
                            ("no constraints", "tryGet({})")):
            print("  %-14s -> %s" % (label, call_page(expr)))
    if a.answer == "deny" and first != "refused:NotAllowedError":
        # Exactly NotAllowedError: OverconstrainedError and NotFoundError mean the request died on
        # the device, and a page that fails because there is no camera has not been refused by
        # anyone. This check used to accept any "refused", which would have scored a missing
        # camera as a working refusal.
        fails.append("a refusal did not make the page's own call fail with NotAllowedError: %r"
                     % (first,))
    if a.answer == "allow" and "granted" not in (first or ""):
        fails.append("an allowance did not give the page a stream: %r" % (first,))
    if not any("asking" in e for e in events):
        fails.append("the window never reported itself as asking")

    before = len(events)
    second = ask_page()
    print("second call:", second)
    if a.answer == "deny":
        if not any("deny-remembered" in e for e in events[before:]):
            fails.append("the second request was not refused from the record")
        if len(ask_calls) != 1:
            fails.append("the second request asked again instead of using the record")
        row = perms.lookup("http://127.0.0.1:18770/probe.html", "user-media-video")
        if row != perms.DENY:
            fails.append("the record does not hold the refusal (it says %r)" % (row,))
    save_window_png(win, os.path.join(a.out, "after-deny.png"))
    print("page said:", js("String(window.__err||'')"))

    for f in fails:
        print("orion-perm-probe: FAIL - " + f)
    print("orion-perm-probe: " + ("FAIL" if fails else "ok") + " (%d checks, %d ORION_PERM lines)"
          % (4 + len(fails), len(events)))
    print("pictures: %s/prompt.png %s/after-deny.png" % (a.out, a.out))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
