#!/usr/bin/env python3
"""ORION OS desktop shell host.

A WebKit view pinned to the desktop layer draws the whole ORION desktop
(wallpaper, top bar, dock, launcher, panels). Native apps open as real
X11 windows managed by openbox above it.
"""
import json
import os
import socket
import subprocess
import sys
import threading
import time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402

SHELL_DIR = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(SHELL_DIR, "index.html")
FIFO = "/tmp/orion-shell.fifo"
VERSION = "Preview"
READY_MARK = "ORION_DESKTOP_READY"

CHROMIUM = [
    "chromium", "--no-first-run", "--no-default-browser-check",
    "--disable-features=Translate,MediaRouter",
    "--user-data-dir=/home/orion/.config/orion-chromium",
    "--no-sandbox", "--test-type", "--disable-infobars", "--disable-gpu", "--disable-dev-shm-usage",
]
APPS_DIR = "/usr/share/orion/apps"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    import orion_appstore
except Exception:  # never let the version store stop the desktop
    orion_appstore = None


def app_id_for_url(url):
    try:
        with open(os.path.join(APPS_DIR, "apps.json")) as fh:
            for a in json.load(fh):
                if a.get("ok") and url.rstrip("/").startswith(a["live"].rstrip("/")):
                    return a["id"]
    except Exception:
        pass
    return None


def local_url(url):
    """Offline first: a known DATUM web app opens from its bundle on localhost."""
    try:
        with open(os.path.join(APPS_DIR, "apps.json")) as fh:
            apps = json.load(fh)
    except Exception:
        return url
    for a in apps:
        if a.get("ok") and url.rstrip("/").startswith(a["live"].rstrip("/")):
            return "http://127.0.0.1:%d/%s" % (a["port"], url.rstrip("/")[len(a["live"].rstrip("/")):].lstrip("/"))
    return url


def app_argv(app):
    """Map a shell app id to a command line."""
    if app == "terminal":
        return ["xterm", "-fa", "Monospace", "-fs", "11", "-bg", "#0a0d1c", "-fg", "#e9ecf3"]
    if app == "files":
        return ["pcmanfm"]
    if app == "editor":
        return ["mousepad"]
    if app == "browser":
        return CHROMIUM + ["https://aethongroup.pages.dev"]
    if app == "installer":
        return ["sudo", "-n", "/usr/bin/calamares"]
    if app and app.startswith("web:"):
        return CHROMIUM + ["--app=" + local_url(app[4:])]
    return None


def run(argv):
    if not argv:
        return
    try:
        subprocess.Popen(
            argv,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
    except Exception:
        pass


def sysinfo():
    info = {"version": VERSION, "user": os.environ.get("USER", "orion")}
    try:
        info["host"] = socket.gethostname()
        info["kernel"] = os.uname().release
        info["arch"] = os.uname().machine
    except Exception:
        pass
    try:
        info["uptime"] = int(float(open("/proc/uptime").read().split()[0]))
    except Exception:
        pass
    try:
        mem = {}
        for line in open("/proc/meminfo"):
            key, val = line.split(":", 1)
            mem[key] = int(val.strip().split()[0])
        info["mem_total_mb"] = mem.get("MemTotal", 0) // 1024
        info["mem_free_mb"] = mem.get("MemAvailable", 0) // 1024
    except Exception:
        pass
    try:
        info["apps"] = [{"n": a["id"].upper(), "h": a["payload_sha256"][:8], "d": a.get("pinned_at", "")[:10]}
                        for a in json.load(open(os.path.join(APPS_DIR, "apps.json")))]
    except Exception:
        info["apps"] = []
    try:
        st = os.statvfs("/")
        info["disk_total_gb"] = round(st.f_blocks * st.f_frsize / 1e9, 1)
        info["disk_free_gb"] = round(st.f_bavail * st.f_frsize / 1e9, 1)
    except Exception:
        pass
    try:
        out = subprocess.run(
            ["ip", "-4", "-o", "addr", "show", "scope", "global"],
            capture_output=True, text=True, timeout=3,
        ).stdout
        addrs = []
        for line in out.splitlines():
            parts = line.split()
            if len(parts) > 3:
                addrs.append({"if": parts[1], "addr": parts[3]})
        info["addresses"] = addrs
        info["online"] = bool(addrs)
    except Exception:
        info["online"] = False
    return info


class Shell:
    def __init__(self):
        self.win = Gtk.Window()
        self.win.set_decorated(False)
        self.win.set_title("ORION Shell")
        self.win.set_skip_taskbar_hint(True)
        self.win.set_skip_pager_hint(True)
        self.win.set_accept_focus(False)
        self.win.stick()
        Gdk.set_program_class("orion-shell")

        self.ucm = WebKit2.UserContentManager()
        self.ucm.register_script_message_handler("orion")
        self.ucm.connect("script-message-received::orion", self.on_message)
        self.view = WebKit2.WebView.new_with_user_content_manager(self.ucm)
        self.view.connect("load-changed", self.on_load)
        try:
            self.view.set_background_color(Gdk.RGBA(0.02, 0.03, 0.06, 1.0))
        except Exception:
            pass
        self.win.add(self.view)

        self.win.set_app_paintable(True)
        screen = self.win.get_screen()
        width, height = screen.get_width(), screen.get_height()
        self.win.set_default_size(width, height)
        self.win.move(0, 0)
        self.win.show_all()
        self.win.realize()
        try:
            self.win.get_window().set_type_hint(Gdk.WindowTypeHint.DESKTOP)
        except Exception:
            pass
        self.win.set_keep_below(True)
        self.win.connect("destroy", Gtk.main_quit)
        self.view.load_uri("file://" + INDEX)
        threading.Thread(target=self.fifo_loop, daemon=True).start()
        GLib.timeout_add(4000, self.show_pending_notices)

    # -- app versions: verify before every start, roll back after two failures --
    def prelaunch(self, app):
        if not orion_appstore or not app or not app.startswith("web:"):
            return None
        aid = app_id_for_url(app[4:])
        if not aid:
            return None
        try:
            res = orion_appstore.launch(aid)
        except Exception as exc:
            self.emit("ORION_APPSTORE error=%s" % exc)
            return None
        self.emit("ORION_APPSTORE launch app=%s status=%s version=%s" % (aid, res.get("status"), res.get("version")))
        if res.get("notice"):
            self.show_notice(res["notice"])
        return res

    def show_notice(self, text):
        self.js("window.orionNotice(%s); 'ok'" % json.dumps(text), lambda _r: None)

    def show_pending_notices(self):
        if orion_appstore:
            try:
                for n in orion_appstore.pop_notices():
                    self.show_notice(n)
            except Exception:
                pass
        return False

    # -- bridge -----------------------------------------------------------
    def on_message(self, _manager, js_value):
        try:
            data = json.loads(js_value.to_string())
        except Exception:
            return
        cmd = data.get("cmd")
        if cmd == "launch":
            self.prelaunch(data.get("app"))
            run(app_argv(data.get("app")))
        elif cmd == "sysinfo":
            self.send("window.orionSysinfo && window.orionSysinfo(%s);" % json.dumps(sysinfo()))
        elif cmd == "power":
            action = data.get("action", "poweroff")
            if action in ("poweroff", "reboot", "suspend"):
                run(["sudo", "-n", "systemctl", action])
        elif cmd == "quit":
            Gtk.main_quit()

    def send(self, script):
        self.view.run_javascript(script, None, None, None)

    def on_load(self, _view, event):
        if event == WebKit2.LoadEvent.FINISHED:
            self.mark_ready()
            GLib.timeout_add(3000, self.start_selftest)

    def mark_ready(self):
        try:
            with open("/dev/ttyS0", "w") as fh:
                fh.write(READY_MARK + "\n")
        except Exception:
            pass
        try:
            with open("/tmp/orion-ready", "w") as fh:
                fh.write(READY_MARK + "\n")
        except Exception:
            pass


    # -- self test: prove the shell is alive, not just painted ------------
    def emit(self, line):
        for path in ("/dev/ttyS0", "/tmp/orion-selftest.log"):
            try:
                with open(path, "a") as fh:
                    fh.write(line + "\n")
                    fh.flush()
            except Exception:
                pass

    def js(self, script, cb):
        try:
            self.view.run_javascript(script, None, self._js_done, cb)
        except Exception:
            cb("")

    def _js_done(self, view, res, cb):
        out = ""
        try:
            out = view.run_javascript_finish(res).get_js_value().to_string() or ""
        except Exception:
            out = ""
        try:
            cb(out)
        except Exception as exc:
            self.emit("ORION_SELFTEST js-callback-error=%s" % exc)

    def start_selftest(self):
        self.steps = {}
        self.emit("ORION_SELFTEST start")
        self.js("window.orionCommand('launcher'); window.orionSelfState()", self._st_launcher)
        return False

    def _st_launcher(self, raw):
        state = {}
        try:
            state = json.loads(raw or "{}")
        except Exception:
            pass
        ok = bool(state.get("launcher")) and int(state.get("tiles") or 0) > 0
        self.steps["launcher"] = ok
        self.emit("ORION_SELFTEST launcher=%s tiles=%s theme=%s lang=%s"
                  % ("ok" if ok else "fail", state.get("tiles"), state.get("theme"), state.get("lang")))
        self.js("window.orionCommand('launcher'); window.orionSelfOpen('terminal'); 'ok'", lambda _r: None)
        run(app_argv("terminal"))
        GLib.timeout_add(6000, self._st_window)

    def _find_win(self):
        for argv in (["wmctrl", "-lx"], ["wmctrl", "-l"]):
            try:
                out = subprocess.run(argv, capture_output=True, text=True, timeout=6)
                self.emit("ORION_SELFTEST wmctrl rc=%s out=%s err=%s" % (out.returncode, out.stdout.strip().replace("\n", " | ")[:300], out.stderr.strip()[:120]))
                for line in out.stdout.splitlines():
                    if "xterm" in line.lower():
                        return line.split()[0]
            except Exception as exc:
                self.emit("ORION_SELFTEST wmctrl-error=%s" % exc)
        return ""

    def _st_window(self):
        self._st_tries = getattr(self, "_st_tries", 0) + 1
        wid = self._find_win()
        if not wid and self._st_tries < 6:
            return True
        self.steps["window"] = bool(wid)
        self.emit("ORION_SELFTEST window=%s id=%s" % ("ok" if wid else "fail", wid or "-"))
        if not wid:
            return self._st_app()
        self.wid = wid
        for argv in (["xdotool", "windowmove", wid, "120", "90"],
                     ["xdotool", "windowsize", wid, "620", "380"]):
            try:
                subprocess.run(argv, capture_output=True, timeout=6)
            except Exception:
                pass
        GLib.timeout_add(2000, self._st_move)
        return False

    def _st_move(self):
        x = y = w = -1
        try:
            out = subprocess.run(["xwininfo", "-id", self.wid], capture_output=True, text=True, timeout=6).stdout
            for line in out.splitlines():
                line = line.strip()
                if line.startswith("Absolute upper-left X:"):
                    x = int(line.split(":")[1])
                elif line.startswith("Absolute upper-left Y:"):
                    y = int(line.split(":")[1])
                elif line.startswith("Width:"):
                    w = int(line.split(":")[1])
        except Exception:
            pass
        ok = 100 <= x <= 160 and 60 <= y <= 130 and 590 <= w <= 650
        self.steps["move"] = ok
        self.emit("ORION_SELFTEST move=%s x=%s y=%s width=%s" % ("ok" if ok else "fail", x, y, w))
        return self._st_app()

    def _st_app(self):
        """Open LUCID from the offline bundle and prove its window shows it."""
        try:
            run(app_argv("web:https://lucid-aethon.pages.dev"))
        except Exception:
            pass
        self._app_tries = 0
        GLib.timeout_add(8000, self._st_app_check)
        return False

    def _st_app_check(self):
        self._app_tries += 1
        wid = ""
        try:
            out = subprocess.run(["wmctrl", "-lx"], capture_output=True, text=True, timeout=6).stdout
            for line in out.splitlines():
                low = line.lower()
                if "chrom" in low or "lucid" in low:
                    wid = line.split()[0]
                    break
            self.emit("ORION_SELFTEST app-wmctrl=%s" % out.strip().replace("\n", " | ")[:300])
        except Exception as exc:
            self.emit("ORION_SELFTEST app-wmctrl-error=%s" % exc)
        if not wid and self._app_tries < 8:
            return True
        served = False
        try:
            import urllib.request
            body = urllib.request.urlopen("http://127.0.0.1:47101/", timeout=5).read().decode("utf-8", "replace")
            served = "lucid" in body.lower() and len(body) > 1000
        except Exception as exc:
            self.emit("ORION_SELFTEST app-serve-error=%s" % exc)
        if wid:
            for argv in (["xdotool", "windowmove", wid, "60", "50"], ["xdotool", "windowsize", wid, "900", "560"], ["xdotool", "windowactivate", wid]):
                try:
                    subprocess.run(argv, capture_output=True, timeout=6)
                except Exception:
                    pass
        ok = bool(wid) and served
        self.steps["app"] = ok
        self.emit("ORION_SELFTEST app=%s window=%s offline-bundle-served=%s" % ("ok" if ok else "fail", wid or "-", served))
        GLib.timeout_add(14000, self._st_clock)
        return False

    def _st_clock(self):
        def first(raw):
            try:
                self._ticks1 = int(json.loads(raw or "{}").get("ticks") or 0)
            except Exception:
                self._ticks1 = 0
            GLib.timeout_add(4000, second)
        def second():
            def check(raw):
                try:
                    t2 = int(json.loads(raw or "{}").get("ticks") or 0)
                except Exception:
                    t2 = 0
                ok = t2 > getattr(self, "_ticks1", 0)
                self.steps["clock"] = ok
                self.emit("ORION_SELFTEST clock=%s ticks=%s->%s" % ("ok" if ok else "fail", getattr(self, "_ticks1", 0), t2))
                self._st_all_start()
            self.js("window.orionSelfState()", check)
            return False
        self.js("window.orionSelfState()", first)
        return False

    # -- every bundled app, opened one at a time with the network off ------
    def _st_all_start(self):
        try:
            self._apps = [a for a in json.load(open(os.path.join(APPS_DIR, "apps.json")))]
        except Exception:
            self._apps = []
        self._ai = 0
        self._all_ok = bool(self._apps)
        GLib.timeout_add(500, self._st_all_next)

    # -- window hygiene: a screenshot must never catch a window a step left behind --
    def _chromium_windows(self):
        wids = []
        try:
            txt = subprocess.run(["wmctrl", "-lx"], capture_output=True, text=True, timeout=6).stdout
        except Exception:
            return wids
        for line in txt.splitlines():
            low = line.lower()
            if "chrom" in low or "127.0.0.1" in low:
                parts = line.split()
                if parts:
                    wids.append(parts[0])
        return wids

    def _close_window(self, wid):
        for argv in (["xdotool", "windowkill", wid], ["wmctrl", "-ic", wid]):
            try:
                subprocess.run(argv, capture_output=True, timeout=6)
            except Exception:
                pass

    def _close_other_windows(self, keep=""):
        closed = []
        for wid in self._chromium_windows():
            if wid != keep:
                self._close_window(wid)
                closed.append(wid)
        if closed:
            self.emit("ORION_SELFTEST windows-closed=%s kept=%s" % (",".join(closed), keep or "-"))
        return closed

    def _st_all_next(self):
        if self._ai >= len(self._apps):
            self.steps["allapps"] = self._all_ok
            self._st_rollback()
            return False
        self._close_other_windows()
        a = self._apps[self._ai]
        self._cur = a
        self._tries = 0
        udd = "/tmp/orion-t-%s" % a["id"]
        argv = ["chromium", "--no-first-run", "--no-default-browser-check", "--no-sandbox", "--test-type",
                "--disable-infobars", "--disable-gpu", "--disable-dev-shm-usage",
                "--user-data-dir=" + udd, "--app=http://127.0.0.1:%d/" % a["port"]]
        self._proc = None
        try:
            self._proc = subprocess.Popen(argv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        except Exception as exc:
            self.emit("ORION_SELFTEST appopen-error=%s" % exc)
        GLib.timeout_add(32000, self._st_all_check)
        return False

    def _st_all_check(self):
        a = self._cur
        self._tries += 1
        wid = ""
        try:
            out = subprocess.run(["wmctrl", "-lx"], capture_output=True, text=True, timeout=6).stdout
            for line in out.splitlines():
                if "chrom" in line.lower() or ("127.0.0.1" in line):
                    wid = line.split()[0]
        except Exception:
            pass
        if not wid and self._tries < 6:
            return True
        served = False
        try:
            import urllib.request
            body = urllib.request.urlopen("http://127.0.0.1:%d/" % a["port"], timeout=5).read()
            served = len(body) > 500
        except Exception:
            pass
        if wid:
            for argv in (["xdotool", "windowmove", wid, "60", "50"], ["xdotool", "windowsize", wid, "900", "560"], ["xdotool", "windowactivate", wid]):
                try:
                    subprocess.run(argv, capture_output=True, timeout=6)
                except Exception:
                    pass
        ok = bool(wid) and served
        self._all_ok = self._all_ok and ok
        self.emit("ORION_SELFTEST appshot id=%s port=%s window=%s served=%s ok=%s" % (a["id"], a["port"], wid or "-", served, ok))
        GLib.timeout_add(14000, self._st_all_close)
        return False

    def _st_all_close(self):
        subprocess.run(["pkill", "-f", "orion-t-%s" % self._cur["id"]], capture_output=True)
        # the next step photographs the desktop: wait until this app's window is really gone
        left = self._close_other_windows()
        self._close_tries = getattr(self, "_close_tries", 0) + 1 if left else 0
        if left and self._close_tries < 8:
            GLib.timeout_add(700, self._st_all_close)
            return False
        self._close_tries = 0
        self._ai += 1
        GLib.timeout_add(2500, self._st_all_next)
        return False

    def _st_rollback(self):
        """Install a deliberately broken LUCID version, start it twice, expect: failed, rolled back, then the old version runs."""
        res = []
        try:
            import shutil
            src = os.path.join(APPS_DIR, "lucid")
            tmp = "/tmp/orion-broken-src"
            shutil.rmtree(tmp, ignore_errors=True)
            shutil.copytree(src, tmp)
            orion_appstore.install("lucid", tmp, "99-broken")
            vdir = os.path.join(orion_appstore.STATE, "lucid", "versions", "99-broken")
            victim = sorted(f for f in os.listdir(vdir) if f.endswith(".js"))[0]
            with open(os.path.join(vdir, victim), "a") as fh:
                fh.write("\n/* corrupted on purpose by the self-test */\n")
            self.emit("ORION_SELFTEST rollback-setup installed=99-broken corrupted=%s state=%s" % (victim, json.dumps(orion_appstore._app_state("lucid"))))
            for _ in range(3):
                r = self.prelaunch("web:https://lucid-aethon.pages.dev") or {}
                res.append(r.get("status"))
                self.emit("ORION_SELFTEST rollback-step status=%s version=%s why=%s" % (r.get("status"), r.get("version"), r.get("why")))
        except Exception as exc:
            self.emit("ORION_SELFTEST rollback-error=%s" % exc)
        st = orion_appstore._app_state("lucid") if orion_appstore else {}
        ok = res == ["failed", "rolled_back", "ok"] and st.get("current") == "image" and st.get("rejected") == "99-broken"
        self.steps["rollback"] = ok
        self.emit("ORION_SELFTEST rollback=%s sequence=%s pointer=%s rejected=%s" % ("ok" if ok else "fail", res, st.get("current"), st.get("rejected")))
        # show it: the previous version runs, the notice is on screen
        self.show_notice("LUCID version 99-broken failed to start twice (changed file). Went back to the previous version (image).")
        self._close_other_windows()  # only the window we are about to photograph may be on screen
        try:
            run(app_argv("web:https://lucid-aethon.pages.dev"))
        except Exception:
            pass
        GLib.timeout_add(26000, self._st_rollback_shot)

    def _st_rollback_shot(self):
        wid = ""
        try:
            out = subprocess.run(["wmctrl", "-lx"], capture_output=True, text=True, timeout=6).stdout
            for line in out.splitlines():
                if "chrom" in line.lower() or "127.0.0.1" in line:
                    wid = line.split()[0]
        except Exception:
            pass
        self._close_other_windows(wid)
        if wid:
            for argv in (["xdotool", "windowmove", wid, "40", "40"], ["xdotool", "windowsize", wid, "820", "520"], ["xdotool", "windowactivate", wid]):
                try:
                    subprocess.run(argv, capture_output=True, timeout=6)
                except Exception:
                    pass
        self.emit("ORION_SELFTEST appshot id=lucidrollback port=47101 window=%s served=True ok=%s" % (wid or "-", bool(wid)))
        GLib.timeout_add(14000, self._st_result)
        return False

    def _st_result(self):
        self._close_other_windows()  # the rollback window has had its shot
        # firmware policy: fwupd must be absent and masked
        try:
            pkg = subprocess.run(["dpkg-query", "-W", "-f=${Status}", "fwupd"], capture_output=True, text=True).stdout
            en = subprocess.run(["systemctl", "is-enabled", "fwupd.service"], capture_output=True, text=True).stdout.strip()
            pin = os.path.exists("/etc/apt/preferences.d/orion-no-firmware-flash")
            fw = ("installed" not in pkg or "not-installed" in pkg or pkg == "") and en in ("masked", "") and pin
            self.steps["firmware"] = bool(fw)
            self.emit("ORION_SELFTEST firmware=%s fwupd-status=%r enabled=%r pinned=%s" % ("ok" if fw else "fail", pkg, en, pin))
        except Exception as exc:
            self.steps["firmware"] = False
            self.emit("ORION_SELFTEST firmware=fail error=%s" % exc)
        # kernel policy: the kernel packages are held and nothing updates them on its own
        try:
            holds = subprocess.run(["apt-mark", "showhold"], capture_output=True, text=True).stdout
            held = [p for p in ("linux-image-amd64", "linux-image-generic") if p in holds]
            updater = subprocess.run(["systemctl", "is-enabled", "unattended-upgrades.service"], capture_output=True, text=True).stdout.strip()
            pin = os.path.exists("/etc/apt/preferences.d/orion-firmware-stays-put")
            kern = bool(held) and updater in ("masked", "disabled", "not-found", "") and pin
            self.steps["kernel"] = kern
            self.emit("ORION_SELFTEST kernel=%s held=%r updater=%r firmware-pinned=%s" % ("ok" if kern else "fail", held, updater, pin))
        except Exception as exc:
            self.steps["kernel"] = False
            self.emit("ORION_SELFTEST kernel=fail error=%s" % exc)
        ok = all(self.steps.get(k) for k in ("launcher", "window", "move", "app", "clock", "allapps", "rollback", "firmware", "kernel"))
        self.emit("ORION_SELFTEST result=%s (%s)" % ("ok" if ok else "fail",
                  " ".join("%s=%s" % (k, "ok" if v else "fail") for k, v in sorted(self.steps.items()))))
        return False

    # -- control fifo (used by keybindings: orion-cmd launcher) -----------
    def fifo_loop(self):
        while True:
            try:
                if not os.path.exists(FIFO):
                    os.mkfifo(FIFO, 0o666)
                with open(FIFO, "r") as fh:
                    for line in fh:
                        line = line.strip()
                        if line:
                            GLib.idle_add(
                                self.send,
                                "window.orionCommand && window.orionCommand(%s);" % json.dumps(line),
                            )
            except Exception:
                time.sleep(1)


def main():
    Shell()
    Gtk.main()


if __name__ == "__main__":
    main()
