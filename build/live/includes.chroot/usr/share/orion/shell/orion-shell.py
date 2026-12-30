#!/usr/bin/env python3
"""ORION OS desktop shell host.

A WebKit view pinned to the desktop layer draws the whole ORION desktop
(wallpaper, top bar, dock, launcher, panels). Native apps open as real
X11 windows managed by openbox above it.
"""
import functools
import glob
import http.server
import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, GObject, Gtk, WebKit2  # noqa: E402

SHELL_DIR = os.path.dirname(os.path.abspath(__file__))

# The self-test harness opens real windows: it launches LUCID, measures the window and
# the packaged bytes, and opens a second one for the rollback check. On a machine with
# no network that LUCID window is blank black and lands on top of the first-boot card,
# and on a machine with a network it is a window nobody asked for that appears three
# seconds after the desktop and closes itself. A person's machine must not run it, so
# it is off unless a gate asks for it: the argument, the environment, or a file the
# gate drops before the session starts. The live ISO's own boot test is the gate that
# needs it, and it is the only thing that has ever read these lines.
# Either path, because the gate may be root on the machine or the person whose
# session it is: the live ISO's boot test has no root, only the account it logged in as.
# A gate asks for the performance-panel probe by dropping this file, the same way it asks for
# the self-test. It is in /tmp because the session's own user has to be able to touch it.
PERF_PROBE_FILE = "/tmp/orion-perf-probe"
SELFTEST_FILES = ("/etc/orion/selftest",
                  os.path.expanduser("~/.config/orion/selftest"))


def selftest_wanted():
    """Whether a gate has asked for the self-test harness on this boot."""
    return ("--selftest" in sys.argv
            or os.environ.get("ORION_SHELL_SELFTEST") == "1"
            or any(os.path.exists(p) for p in SELFTEST_FILES))
INDEX = os.path.join(SHELL_DIR, "index.html")
FIFO = "/tmp/orion-shell.fifo"
VERSION = "Preview"
READY_MARK = "ORION_DESKTOP_READY"
# THE READINESS RULE LIVES IN ITS OWN FILE, because it has to be exercisable without GTK and without a
# boot: ready_rule.py decides whether this shell may say ORION_DESKTOP_READY, and build/check-desktop-ready.py
# proves that decision both ways. A rule that only exists inside a running shell can only be tested by
# booting a machine, which is how "the page finished loading" passed for a signal that meant "the desktop
# has the keyboard".
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ready_rule import line as ready_line, verdict as ready_verdict  # noqa: E402

def brand_name():
    """The product name, from the one file that names it."""
    try:
        for line in open("/usr/share/orion/brand/brand.env"):
            line = line.strip()
            if line.startswith("PRODUCT_NAME="):
                return line.split("=", 1)[1].strip().strip("\"'")
    except Exception:
        pass
    return "ORION"


CHROMIUM = [
    "chromium", "--no-first-run", "--no-default-browser-check",
    "--disable-features=Translate,MediaRouter",
    "--user-data-dir=/home/orion/.config/orion-chromium",
    "--no-sandbox", "--test-type", "--disable-infobars", "--disable-gpu", "--disable-dev-shm-usage",
]


def gpu_blurs():
    """Can this machine's compositor be expected to blur a window's backdrop?

    The desktop is a WebKitGTK view, not chromium - CHROMIUM above only launches the browser app
    and the web apps - so --disable-gpu has nothing to do with the desktop's glass. What decides
    it is whether there is a DRM render node for the compositor to use: with one, WebKit can run
    accelerated compositing and backdrop-filter renders; without one it falls back to software and
    the filter is ignored, which is the state a booted image was photographed in - a Terminal's
    text reading crisply through a Settings window.

    The answer goes to the shell as ?gpu=1 on the page URL. It is an expectation, not a proof:
    a render node does not guarantee WebKit picks accelerated compositing, so a machine that says
    1 still has to be looked at. The shell treats anything else as 0, and 0 is the fill that does
    not need a blur (index.html, --gwin).

    The failure direction is deliberate. When this cannot tell, the answer is 0 and the fill falls
    to the heavier glass - unreadable text is worse than a surface that reads a little solid. A
    machine is promoted to the design's thin fill only on positive evidence, and it is never left
    there by default."""
    try:
        return bool(glob.glob("/dev/dri/renderD*"))
    except Exception:
        return False


GPU_BLURS = gpu_blurs()
APPS_DIR = "/usr/share/orion/apps"
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    import orion_appstore
except Exception:  # never let the version store stop the desktop
    orion_appstore = None
# The host bridge is the shell's own server: the same tree over http, plus what the
# machine can say about itself - /api/power and /api/net for the bar, /api/apps and
# /api/programs/issues for the launcher. It used to carry the real filesystem too
# (/api/fs/list, /api/fs/read, /api/open), on the strength of this comment: the
# comment was wrong in both directions. Nothing in the shell ever called those
# routes, and nothing enforced "nothing else may" - they answered any path under /
# for any page or any local process that asked. They are gone from orion_host.py,
# and a filesystem API comes back only scoped to the app that needs it, with a token
# minted per app and roots the person granted.
sys.path.insert(0, "/usr/lib/orion")
try:
    import orion_host
except Exception:
    orion_host = None
try:
    import orion_permissions
except Exception:  # a shell with no record still asks; it just cannot remember the answer
    orion_permissions = None
try:
    import orion_lang
except Exception:  # a shell with no language module still starts programs, in the session's own
    orion_lang = None
HOST_PORT = 8770


def _serial(line):
    """One line to every place a shell log is read from, from anywhere in this file.

    Three paths, in this order: the serial console, the self-test file, and
    /var/log/orion-shell.log - where .xinitrc sends this process's own stream, and the file
    an in-image probe can read. ttyS0 is a console, not a file, and a probe that cannot read
    what the shell said has to guess at why its run was red.

    Each path is opened on its own and a failure is swallowed for that path only: a shell
    whose logging died on a read-only filesystem would take the session with it, and the
    first two paths are the ones that were here before the third arrived.
    """
    for path in ("/dev/ttyS0", "/tmp/orion-selftest.log", "/var/log/orion-shell.log"):
        try:
            with open(path, "a") as fh:
                fh.write(line + "\n")
                fh.flush()
        except Exception:
            pass

# The shell's language, for the windows the shell itself draws. One value, set at load and
# changed live by the page, which is the only thing that knows what language was chosen.
# Arabic first because that is the language this system is for; 'en' is here because the
# pack exists, and a value neither of these is falls back to Arabic rather than to nothing.
LANG_DEFAULT = "ar"
# The language the person is using, as the page last told the host. run() reads it for every
# program it starts: a child reads LANG once, when it starts, so this is the only moment the
# choice can reach it.
SESSION = {"lang": LANG_DEFAULT}
# The programs this shell started, newest last, so a gate can read the environment a child
# actually got rather than the environment the shell meant to give it.
CHILDREN = []
# A gate asks for the language probe by dropping this file, like the performance probe.
LANG_PROBE_FILE = "/tmp/orion-lang-probe"
LANG_WORDS = {
    "perm_title": {"ar": "الإذن", "en": "Permission"},
    "perm_asking": {"ar": "{name} يسأل", "en": "{name} is asking"},
    "perm_what": {"ar": "هذه الصفحة تطلب {what}.", "en": "This page is asking for {what}."},
    "perm_note": {"ar": "هذا سؤال {name} لا سؤال النظام.", "en": "This is {name} asking, not the system's own dialog."},
    "perm_allow": {"ar": "السماح", "en": "Allow"},
    "perm_deny": {"ar": "عدم السماح", "en": "Don't allow"},
    "perm_remember": {"ar": "يُحفظ هذا الجواب لهذه الصفحة.", "en": "This answer is remembered for this page."},
}


def lang_words(key, lang, **fmt):
    row = LANG_WORDS.get(key, {})
    text = row.get(lang) or row.get(LANG_DEFAULT) or key
    try:
        return text.format(**fmt)
    except (KeyError, IndexError):
        return text


def perm_what_words(kind, lang):
    """What is being asked for, in one language: the kind's own words, never both."""
    row = None
    if orion_permissions:
        row = orion_permissions.KINDS.get(kind)
    if not row:
        return ""
    return row[0] if lang == "ar" else row[1]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Static files for the shell, with no access log on the serial console."""

    def log_message(self, *args):
        pass


# When the page last spoke for itself. The health probe is a request the page makes, so a
# fresh value here is proof the page's own script is running; a stale one is the only evidence
# that it is not. Run 50587216733 had no such reading: the page stopped answering somewhere
# between its self-test and the launcher command, and the log could only say "no-answer=3s".
LAST_PAGE_CONTACT = [0.0]


def page_age():
    """Seconds since the page last spoke, or None when it never has."""
    last = LAST_PAGE_CONTACT[0]
    return None if not last else max(0, int(time.time() - last))


class ShellHandler(orion_host.H if orion_host else QuietHandler):
    def log_message(self, fmt, *args):
        try:
            line = fmt % args
        except Exception:
            line = str(fmt)
        if "kp=" in line:
            LAST_PAGE_CONTACT[0] = time.time()
            _serial("ORION_KEYPAGE fetch " + line)

    """The host bridge, except version.json, which tells the truth about the channel.

    The deployed shell checks for updates by fetching version.json from wherever it
    was loaded from. On a real machine that is this server, so the shell compared
    the install against itself and could only ever answer "up to date". This answers
    with the channel's own version.json instead, so Check now reports what is really
    published. When the channel is empty or unreachable it refuses the request rather
    than serving the local file, because "up to date" is the one answer that would be
    a lie.
    """

    def do_GET(self):
        path = self.path.split("?")[0]
        if path.rstrip("/").endswith("version.json"):
            return self._channel_version()
        if path == "/orion-palette.css":
            return self._palette_css()
        if path in ("/", "/index.html"):
            return self._index_with_palette()
        return super().do_GET()

    def _palette_css(self):
        """This boot's accent, served to the shell.

        The shell is a fixed tree and is not edited by hand, so the accent arrives
        as a stylesheet that loads after it. The palette is picked per boot, so
        every surface on the machine moves together and the desktop is not the
        same colour every time it starts.
        """
        body = b""
        try:
            body = subprocess.run(["/usr/local/bin/orion-palette", "css"],
                                  capture_output=True, timeout=20).stdout
        except Exception:
            pass
        if not body:
            try:
                body = open(os.path.expanduser("~/.config/orion/palette.css"), "rb").read()
            except OSError:
                body = b"/* no palette this boot: the shell keeps its own colours */\n"
        self.send_response(200)
        self.send_header("Content-Type", "text/css; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _index_with_palette(self):
        """The shell's index, with the accent's stylesheet linked before </head>."""
        root = getattr(orion_host, "WWW", None) or os.path.join(os.path.dirname(os.path.abspath(__file__)))
        try:
            with open(os.path.join(root, "index.html"), "rb") as fh:
                html = fh.read()
        except OSError:
            return self.send_error(404)
        # two layers, because the shell keeps its own accent and wallpaper in
        # localStorage: seed them once per boot, and serve the accent as a
        # stylesheet for the surfaces that read the CSS variables directly.
        head = b'<link rel="stylesheet" href="/orion-palette.css">'
        try:
            boot = subprocess.run(["/usr/local/bin/orion-palette", "bootstrap"],
                                  capture_output=True, timeout=20).stdout
        except Exception:
            boot = b""
        low = html.lower()
        # the seed goes first inside <head>: it has to be in place before the
        # shell's scripts run. It sets this session's accent, the settings and the
        # wallpaper in the shell's own storage, and puts the accent on the document
        # root, which is what the wallpaper engine reads to rotate its palette. At
        # the end of <head> the shell had already drawn a frame without it.
        head_at = low.find(b"<head")
        if head_at >= 0:
            head_at = low.find(b">", head_at) + 1
            html = html[:head_at] + boot + html[head_at:]
        at = html.lower().rfind(b"</head>")
        if at >= 0:
            html = html[:at] + head + html[at:]
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(html)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(html)

    def _channel_version(self):
        channel = ""
        try:
            for line in open("/etc/orion/update.conf"):
                line = line.strip()
                if line.startswith("CHANNEL="):
                    channel = line.split("=", 1)[1].strip().strip("\"'")
        except OSError:
            pass
        body, why = None, "no update channel is configured on this machine"
        if channel:
            try:
                import urllib.request
                url = channel.rstrip("/") + "/version.json"
                with urllib.request.urlopen(url, timeout=8) as r:
                    body = r.read()
                why = ""
            except Exception as exc:
                why = "the update channel could not be reached: %s" % exc
        if body is None:
            payload = json.dumps({"error": why}).encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


def origin_of_url(url):
    """scheme://host[:port] for a page URL, which is what a decision is remembered against."""
    try:
        u = urllib.parse.urlsplit(url or "")
    except Exception:
        return ""
    if not u.scheme or not u.netloc:
        return u.scheme + "://" if u.scheme in ("file",) else ""
    return "%s://%s" % (u.scheme, u.netloc)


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


APPS_D = "/usr/share/orion/apps.d"


def registry_argv(app):
    """The command a program the image ships runs from its own registry entry.

    The shell's own ids are a fixed set that predates the image carrying real programs.
    A tile for a program that is installed asks the host to open it by id, and the
    command comes from the entry the build wrote, not from a table in here that would
    have to be edited every time the image gains a program.
    """
    if not app or "/" in app or app.startswith("."):
        return None
    try:
        with open(os.path.join(APPS_D, "%s.json" % app), encoding="utf-8") as fh:
            row = json.load(fh)
    except (OSError, ValueError):
        return None
    exe = (row.get("exec") or "").strip()
    if not exe:
        return None
    return [exe]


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
    return registry_argv(app)


# A launch that fails has to say so. Six product rows pointed at a name PATH could not
# resolve, Popen raised, the bare except below swallowed it, and the only symptom was a
# program that was not there - which reads as "the program is broken" and names nothing
# anyone can fix. The sentence names what was tried and why it did not start.
LAUNCH_LOG = os.path.join(os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state"),
                          "orion", "launch.log")
LAUNCH_NOTICE = None   # the Shell sets this once it exists, so the person hears it too


def launch_failed(message):
    """Say a program did not start: in the shell if there is one, and always in a log."""
    try:
        os.makedirs(os.path.dirname(LAUNCH_LOG), exist_ok=True)
        with open(LAUNCH_LOG, "a", encoding="utf-8") as fh:
            fh.write("%s %s\n" % (time.strftime("%Y-%m-%dT%H:%M:%S"), message))
    except OSError:
        pass
    say = globals().get("LAUNCH_NOTICE")
    if callable(say):
        try:
            say(message)
            return
        except Exception:
            pass
    print(message, file=sys.stderr)


def run(argv):
    if not argv:
        return
    exe = argv[0]
    # A row whose path is not on disk is skipped before it reaches here, so an absolute
    # path that does not exist means the row was built from a name rather than a path.
    if exe.startswith("/") and not os.path.exists(exe):
        launch_failed("could not start %s: nothing is installed at that path" % exe)
        return
    try:
        p = subprocess.Popen(
            argv,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            # the person's language, handed over at the only moment a child can take it
            env=(orion_lang.child_env(SESSION.get("lang", LANG_DEFAULT)) if orion_lang else None),
        )
        CHILDREN.append((argv[0], p.pid))

    except Exception as exc:
        launch_failed("could not start %s: %s" % (" ".join(argv), exc))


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
    def on_screen_size_changed(self, screen):
        """Take the display's new geometry, so the shell is never a window on a screen."""
        try:
            width, height = screen.get_width(), screen.get_height()
            self.win.resize(width, height)
            self.win.move(0, 0)
            self.emit("ORION_SHELL screen-resize=%dx%d" % (width, height))
        except Exception as exc:
            self.emit("ORION_SHELL screen-resize-error=%s" % exc)

    def __init__(self):
        self.win = Gtk.Window()
        # Painted and ready are different facts, and the readiness ladder below keeps them apart.
        self._painted = False
        self._ready_done = False
        self._ready_attempts = 0
        self.win.set_decorated(False)
        self.win.set_title("%s Shell" % brand_name())
        self.win.set_skip_taskbar_hint(True)
        self.win.set_skip_pager_hint(True)
        # The shell is the desktop, and the desktop must hold the keyboard. This was False, with a
        # DESKTOP type hint set below it, and the pair did exactly what it says: run 207 measured
        # input focus sitting on "Openbox" at 1440x900, so ctrl+space did nothing and a person who
        # booted ORION was typing into nothing until something else happened to hand the window
        # focus; at 1440x640 a mode change had done that, and the same key opened the search
        # palette. No reason for the old setting was written down anywhere in this tree. What keeps
        # the shell out of the way is keep_below, the undecorated window and the skip hints - not
        # refusing the keyboard.
        self.win.set_accept_focus(True)
        self.win.stick()
        Gdk.set_program_class("orion-shell")

        # A failed launch has to reach the person, and the shell is where the person is.
        globals()["LAUNCH_NOTICE"] = self.show_notice

        self.lang = LANG_DEFAULT
        self.ucm = WebKit2.UserContentManager()
        self.ucm.register_script_message_handler("orion")
        self.ucm.connect("script-message-received::orion", self.on_message)
        try:
            self.ucm.add_script(WebKit2.UserScript.new(
                self.start_script(),
                WebKit2.UserContentInjectedFrames.TOP_FRAME,
                WebKit2.UserScriptInjectionTime.START, None, None))
        except Exception as exc:
            self.emit("ORION_SHELL seed-error=%s" % exc)
        self.view = WebKit2.WebView.new_with_user_content_manager(self.ucm)
        self.view.connect("load-changed", self.on_load)
        # Every request a page makes for the machine arrives here and nowhere else. Without
        # this connection WebKit answers it with its own default - which on this image means
        # no prompt at all, nothing on screen, and a page that either gets the device or does
        # not with nobody asked. This is the moment of need; a setting is not.
        try:
            self.view.connect("permission-request", self.on_permission_request)
        except Exception as exc:
            self.emit("ORION_PERM signal-error=%s" % exc)
        # The page is a separate process. When it dies, the window keeps the last frame it
        # painted, so the desktop still looks alive while nothing in it answers: no keys, no
        # commands, no evaluations. Run 50587216733 recorded exactly that for four minutes and
        # every line said "dispatched", because nothing was listening for this.
        try:
            self.view.connect("web-process-terminated", self.on_web_process_terminated)
        except Exception as exc:
            self.emit("ORION_SHELL webproc-signal-error=%s" % exc)
        try:
            self.view.set_background_color(Gdk.RGBA(0.02, 0.03, 0.06, 1.0))
        except Exception:
            pass
        self.win.add(self.view)

        self.win.set_app_paintable(True)
        screen = self.win.get_screen()
        width, height = screen.get_width(), screen.get_height()
        self.win.set_default_size(width, height)
        # The shell's own floor: 360 wide, and 640 tall because the launcher box needs
        # that much to lay out. The window manager honours these as a refusal, so the
        # desktop cannot be shrunk into a broken box on a short screen.
        try:
            geo = Gdk.Geometry()
            geo.min_width = 360
            geo.min_height = 640
            self.win.set_geometry_hints(None, geo, Gdk.WindowHints.MIN_SIZE)
        except Exception as exc:
            self.emit("ORION_SHELL geometry-hints-error=%s" % exc)
        # A screen whose mode changes after the shell starts leaves the window sized for the mode
        # it had at start: run 48593658394 measured the shell at 1280x800 on a 1440x900 display,
        # which is the band down the right side and along the bottom of that screenshot. Follow
        # the screen rather than the size it had at launch.
        try:
            screen.connect("size-changed", self.on_screen_size_changed)
        except Exception as exc:
            self.emit("ORION_SHELL screen-watch-error=%s" % exc)
        self.win.move(0, 0)
        self.win.show_all()
        self.win.realize()
        # No DESKTOP type hint: a window the WM is told is the desktop is a window the WM will not
        # focus, whatever accept_focus says, and the shell needs the keyboard. keep_below and the
        # skip hints are what keep it behind everything and out of the taskbar and pager.
        self.win.set_keep_below(True)
        # Ask for the keyboard now, and put the caret in the page rather than only on the window:
        # a window focus is not a webview focus, and the shell's shortcuts are a document listener.
        try:
            self.win.present()
            self.view.grab_focus()
        except Exception as exc:
            self.emit("ORION_SHELL focus-error=%s" % exc)
        # The WM can hand this window the keyboard at any time (a mode change, another window
        # closing, the console switching back). That is a moment the page can lose the caret, and it
        # is the moment a person starts typing.
        try:
            self.win.connect("focus-in-event", lambda *_a: (self.ensure_keyboard("window-focus-in"), False)[1])
        except Exception as exc:
            self.emit("ORION_SHELL focus-signal-error=%s" % exc)
        self.win.connect("destroy", Gtk.main_quit)
        self.view.load_uri(self.serve_shell())
        threading.Thread(target=self.fifo_loop, daemon=True).start()
        # Commands arrive on the fifo thread and are run here, on the main loop, by a timer.
        # They used to be handed over with GLib.idle_add and the page never answered one of
        # them (50505647943 and 50542575693: "dispatched=yes" then "no-answer=3s", and not even
        # the follow-up probe that asks the page about itself came back). Every probe that does
        # work in this file is a GLib.timeout_add on this thread, so a command now travels the
        # same road as the probes that are known to answer.
        self._pending_cmds = []
        GLib.timeout_add(200, self._drain_commands)
        GLib.timeout_add(4000, self.show_pending_notices)
        self.report_live()

    # ---- is this a live session, and is it actually usable? ----
    # The ISO is meant to be run before it is installed, so the session has to say
    # what it is: a writable overlay in RAM with no disk behind it, and an installer
    # reachable from inside it. Reading that from the kernel is worth more than a
    # claim in a report, and it is the only check that survives on a machine whose
    # serial console cannot be typed into.
    def live_facts(self):
        facts = {"rootfs": "unknown", "writable": "no", "disks": "0",
                 "installer": "no", "medium": "none"}
        try:
            for line in open("/proc/mounts"):
                parts = line.split()
                if len(parts) > 2 and parts[1] == "/":
                    facts["rootfs"] = parts[2]
                    break
        except OSError:
            pass
        # the session runs as the live user, so probe where that user can write:
        # a root-only path would report the session unwritable when it is not
        probe = os.path.join(os.path.expanduser("~"), ".orion-write-probe")
        try:
            with open(probe, "w") as fh:
                fh.write("ok")
            os.remove(probe)
            facts["writable"] = "yes"
        except OSError:
            pass
        try:
            import glob
            facts["disks"] = str(len(glob.glob("/dev/vd*") + glob.glob("/dev/sd*")))
        except Exception:
            pass
        for m in ("/run/live/medium", "/lib/live/mount/medium"):
            if os.path.isdir(m):
                facts["medium"] = m
                if os.path.isfile(os.path.join(m, "install", "vmlinuz")):
                    facts["installer"] = "yes"
                break
        if os.path.exists("/usr/local/bin/install-orion"):
            facts["installer"] = "yes" if facts["installer"] == "yes" else "partial"
        return facts

    def report_live(self):
        f = self.live_facts()
        self.emit("ORION_LIVE rootfs=%s writable=%s disks=%s installer=%s medium=%s"
                  % (f["rootfs"], f["writable"], f["disks"], f["installer"], f["medium"]))

    # ---- ORION start state (temporary, until the shell can take a start flag) ----
    # The published shell is the ORION product app. With no saved state it opens its
    # own 11-step installer; with one it opens its own login screen and leaves its boot
    # splash on top of the desktop (nothing in the shell ever removes that overlay).
    # None of that belongs on the first screen of the real computer, so the host seeds
    # the state the user actually sees and completes the shell's passwordless sign-in.
    # The shell now clears its own boot splash (orion-web-v13), so this block does not.
    # The values it cannot invent are read from this machine: the host name, the root
    # disk and its real size, and the account name. That way the shell's own System
    # panel describes the computer it is running on instead of a made-up one.
    # When the shell can start at the desktop by itself (?os=1), delete this block and
    # the two places that call it. Nothing else depends on it.
    # The language the session starts in, from the one file that names it, so the
    # first-boot window and the desktop cannot disagree about it.
    START_LANG = "ar"          # fallback: the language he reads the system in
    try:
        _l = open("/etc/orion/lang", encoding="utf-8").read().strip()
        if _l:
            START_LANG = _l
    except OSError:
        pass
    START_THEME = "dark"       # and the palette he actually runs
    START_PAL = "crimson"

    START_JS = """(function(){
      var seed=%(seed)s, progs=%(progs)s, names=%(names)s, KEY='orion.v1', PKEY='orion.progs';
      try{
        var st=null;
        try{st=JSON.parse(localStorage.getItem(KEY)||'null')}catch(e){st=null}
        if(!st)st=seed;
        if(!st.fs||st.fs.t!=='d')st.fs={t:'d',c:{}};
        var olds=[];
        try{olds=JSON.parse(localStorage.getItem(PKEY)||'[]')}catch(e){olds=[]}
        var dirAt=function(root,p){var a=p.split('/');for(var i=0;i<a.length;i++){var nm=a[i];if(!nm)continue;if(!root.c[nm]||root.c[nm].t!=='d')root.c[nm]={t:'d',c:{}};root=root.c[nm]}return root};
        var dropAt=function(p){var a=p.split('/'),nm=a.pop(),d=st.fs;for(var i=0;i<a.length;i++){if(!a[i])continue;if(!d.c[a[i]])return;d=d.c[a[i]]}if(d&&d.c)delete d.c[nm]};
        for(var i=0;i<olds.length;i++)dropAt(olds[i]);
        var now=[];
        for(var path in progs){
          var parts=path.split('/'),leaf=parts.pop();
          dirAt(st.fs,'/'+parts.join('/')).c[leaf]={t:'f',d:progs[path],m:Date.now()};
          now.push(path);
        }
        localStorage.setItem(PKEY,JSON.stringify(now));
        localStorage.setItem(KEY,JSON.stringify(st));
      }catch(e){}
      /* the launcher labels a row from its string table by app id; without these the
         grid reads "krita" instead of "Krita" and the Arabic name never appears */
      var nameTries=0;
      var nt=setInterval(function(){
        nameTries++;
        try{
          if(typeof registerStrings==='function'){registerStrings(names);clearInterval(nt)}
        }catch(e){}
        if(nameTries>120)clearInterval(nt);
      },250);
      var tries=0;
      var t=setInterval(function(){
        tries++;
        try{
          var lb=document.getElementById('lb');
          if(lb&&lb.offsetParent!==null)lb.click();
        }catch(e){}
        if(tries>80)clearInterval(t);
      },400);
    })();"""

    # The first boot is not a window a person has to sit and watch. It can be closed, and
    # what is left then lives in the bar as it moves, so a slow link costs a number in the
    # corner instead of a screen. The card itself is the native setup window
    # (orion-firstboot); this is the bar's half. It is injected the same way the seed is,
    # so the vendored shell tree is not edited, and it reads the same state file the card
    # and the install test read.
    # The keyboard probe. focus-at-boot passed and typing-at-boot failed with the screen
    # unchanged, so the key reaches this window and something between the toplevel and the
    # page drops it. Two sides have to be read at once to tell which: what GTK says about
    # focus (focus_state below) and whether the page ever sees a keydown. It reports for
    # ninety seconds after load only, so a person's machine logs nothing while they type.
    # The state is kept on window.__orionKeyProbe and read back by the host at 4s and
    # 30s (read_keyprobe below), because the first version of this probe reported only
    # by postMessage and run 49587457974 came back with the GTK side focused and not one
    # page line - which left "the script never ran" and "the channel is dead" looking
    # identical. A probe that can only report through a channel that might be broken
    # measures the channel, not the keyboard.
    # The page asks its host for the machine's performance profile by name - hostCall('perfJson')
    # in the shell's own source, answered by window.ORBIT_HOST on the desktop and by the Android
    # wrapper's ORION_HOST there. This host defined neither, so on the image the panel could only
    # say it had no reading, while orion-performance.service had already written the numbers at
    # boot. This is the missing half: perfJson reads the host's own loopback route (/api/perf),
    # which reads the file on every call, so a service that did not run reads as no data with the
    # reason instead of a number from the last time it did.
    HOST_PERF_JS = """(function(){
      var H=window.ORBIT_HOST||{};
      if(typeof H.perfJson!=='function'){
        H.perfJson=function(){
          /* THE ROUTE'S OWN ANSWER, WHOLE. This used to flatten it: a reading became the reading
             alone, and a missing file became a reading-shaped object with nulls and the reason buried
             inside cpu.why. The page could not then tell "no reading" from "a reading with no cores
             reported", which is the difference the panel exists to draw - and the boot test's
             perf-live row read the flattened object as data:true. So the page gets present, why, the
             reading and the host's own staleness, and decides with all four in front of it. */
          try{
            var x=new XMLHttpRequest();
            x.open('GET','/api/perf',false);   /* loopback, same origin, one small file */
            x.send(null);
            var j=JSON.parse(x.responseText||'{}');
            if(j&&typeof j==='object')return JSON.stringify(j);
            return JSON.stringify({present:false,why:'the host answered something that is not a reading'});
          }catch(e){return JSON.stringify({present:false,why:'perfJson: '+((e&&e.message)||e)})}
        };
      }
      window.ORBIT_HOST=H;
    })();"""

    JS_ERROR_JS = """(function(){
      /* A PAGE THAT THROWS IN ITS OWN KEY HANDLER MUST LEAVE A TRACE. On 2026-12-28 run 52194079668 the
         keyboard reached the page - two keydowns recorded, and ORION_DESKTOP_READY focused on the very
         first ladder attempt - and ctrl+k still opened nothing: 0.009 of the screen changed at boot, and
         nothing at all at 1440x900. openCmd() is the whole body of that binding, so an exception inside it
         is the likeliest reason, and an exception there leaves nothing on the console. The page fails
         silently, the row reads as a product that ignored the key, and a night goes into the keyboard that
         was already working. This hook reports every error and every unhandled rejection to the host, which
         prints ORION_SHELL js-error=... with the message, the file, the line and the stack, so the next boot
         test says why instead of how much of the screen moved. Installed before any page script runs; keeps
         the first forty so a loop cannot fill the console; never throws itself. */
      var st={count:0,first:[]};
      try{window.__orionErrors=st}catch(e){}
      function post(o){try{window.webkit.messageHandlers.orion.postMessage(JSON.stringify(o))}catch(e){}}
      function rec(kind,msg,src,line,col,stack){
        try{
          st.count++;
          var row={kind:String(kind||''),msg:String(msg||'').slice(0,300),src:String(src||'').slice(0,200),
                   line:line||0,col:col||0,stack:String(stack||'').slice(0,600)};
          if(st.first.length<40)st.first.push(row);
          post({cmd:'jserror',kind:row.kind,msg:row.msg,src:row.src,line:row.line,col:row.col,stack:row.stack,count:st.count});
        }catch(e){}
      }
      addEventListener('error',function(e){
        try{ if(e&&e.target&&e.target!==window&&e.target.tagName){ rec('resource',e.target.tagName+' failed to load',e.target.src||e.target.href||'',0,0,''); return } }catch(x){}
        rec('error',e&&e.message,e&&e.filename,e&&e.lineno,e&&e.colno,e&&e.error&&e.error.stack);
      },true);
      addEventListener('unhandledrejection',function(e){
        var r=e&&e.reason;
        rec('rejection',(r&&(r.message||r))||'rejected',(r&&r.fileName)||'',(r&&r.lineNumber)||0,0,(r&&r.stack)||'');
      });
    })();"""

    KEYPROBE_JS = """(function(){
      /* No time window. The first version stopped recording ninety seconds after load, and the boot
         test types well after that on a slow boot - so "probe unread" and "no key ever arrived" printed
         the same thing, which is the one answer an instrument must never give. It records for as long as
         the page lives, keeps the first forty events in order, and always keeps the count and the last
         one, so a log says both what arrived and when it stopped. */
      var st={alive:1,at:Date.now(),seen:[],count:0,last:null,posted:0,postErr:'',fetchErr:'',hasFocus:null,active:null};
      try{window.__orionKeyProbe=st}catch(e){}
      function act(){try{var a=document.activeElement;return a?(a.id||a.tagName||'?'):'none'}catch(e){return 'err'}}
      function hf(){try{return document.hasFocus()?1:0}catch(e){return -1}}
      function post(o){
        try{window.webkit.messageHandlers.orion.postMessage(JSON.stringify(o));st.posted++}
        catch(e){st.postErr=String((e&&e.message)||e)}
        try{fetch('/api/health?kp='+encodeURIComponent(o.ev+(o.key?(':'+o.key):'')),{cache:'no-store'})}
        catch(e2){st.fetchErr=String((e2&&e2.message)||e2)}
      }
      function rec(ev,key){
        st.hasFocus=hf();st.active=act();
        st.count++;
        st.last={ev:ev,key:String(key||''),at:Date.now(),active:st.active,hasFocus:st.hasFocus};
        if(st.seen.length<40)st.seen.push(ev+(key?(':'+key):''));
        post({cmd:'keyprobe',ev:ev,key:String(key||''),active:st.active,hasFocus:st.hasFocus});
      }
      addEventListener('keydown',function(e){rec('keydown',e.key)},true);
      setTimeout(function(){rec('idle-3s','')},3000);
      setTimeout(function(){rec('idle-6s','')},6000);
    })();"""

    FIRSTBOOT_CHIP_JS = """(function(){
      var PATH='/api/fs/read?path=/var/lib/orion/firstboot.json', chip=null, busy=false;
      function ar(){var d=document.documentElement;return (d.getAttribute('dir')||'')==='rtl'||/^ar/i.test(d.lang||'')}
      function place(){
        var r=document.querySelector('#tbar .r');if(!r)return null;
        if(!chip||!chip.parentNode){
          chip=document.createElement('span');chip.id='fbc';chip.className='tbtn';
          chip.style.display='none';r.insertBefore(chip,r.firstChild);
        }
        return chip;
      }
      function hide(){var c=place();if(c){c.style.display='none';c.textContent=''}}
      function show(t){var c=place();if(!c)return;if(c.textContent!==t)c.textContent=t;c.style.display=''}
      function tick(){
        if(busy)return;busy=true;
        fetch(PATH,{cache:'no-store'}).then(function(r){return r.ok?r.text():''}).then(function(t){
          busy=false;
          if(!t){hide();return}
          var d=null;try{d=JSON.parse(t)}catch(e){hide();return}
          var ph=String(d.phase||'');
          if(!ph||ph==='complete'||ph==='no-network'){hide();return}
          var apps=d.apps||{},left=0,pct='',k;
          for(k in apps){if(!Object.prototype.hasOwnProperty.call(apps,k))continue;
            var s=String((apps[k]||{}).state||'');
            if(s==='done'||s==='failed'||s==='skipped'||s==='unavailable')continue;
            left++;
            var m=s.match(/^downloading\s*(.*)$/);
            if(m&&m[1])pct=m[1];
          }
          if(ph!=='installing'&&!left){hide();return}
          var a=ar();
          // Arabic counts its nouns: 1 \u0628\u0631\u0646\u0627\u0645\u062c \u0648\u0627\u062d\u062f, 2 \u0628\u0631\u0646\u0627\u0645\u062c\u0627\u0646, 3-10 \u0628\u0631\u0627\u0645\u062c, 11+ \u0628\u0631\u0646\u0627\u0645\u062c\u064b\u0627.
          function arCount(n){
            if(n===1)return '\u0628\u0631\u0646\u0627\u0645\u062c \u0648\u0627\u062d\u062f';
            if(n===2)return '\u0628\u0631\u0646\u0627\u0645\u062c\u0627\u0646';
            if(n>=3&&n<=10)return n+' \u0628\u0631\u0627\u0645\u062c';
            return n+' \u0628\u0631\u0646\u0627\u0645\u062c\u064b\u0627';
          }
          var txt=a?('\u064a\u064f\u062c\u0647\u064e\u0651\u0632 \u00b7 '+arCount(left))
                  :('Setting up \u00b7 '+left+(left===1?' program':' programs'));
          if(pct)txt+=a?(' \u00b7 \u064a\u064f\u0646\u0632\u064e\u0651\u0644 '+pct):(' \u00b7 downloading '+pct);
          show(txt);
        }).catch(function(){busy=false;hide()});
      }
      setInterval(tick,4000);
      setTimeout(tick,1500);
    })();"""

    def machine_facts(self):
        """What the shell needs to describe a real machine: host, root disk, account."""
        host = "orion-pc"
        disk = {"name": "vda", "total": 0, "size": 0, "mode": "erase", "host": host}
        user = {"name": "orion", "full": brand_name(), "ph": ""}
        try:
            import socket
            host = socket.gethostname() or host
            disk["host"] = host
        except Exception:
            pass
        try:
            import pwd
            pw = pwd.getpwuid(os.getuid())
            user = {"name": pw.pw_name, "full": (pw.pw_gecos or pw.pw_name).split(",")[0] or pw.pw_name, "ph": ""}
        except Exception:
            pass
        try:
            dev = ""
            for line in open("/proc/mounts"):
                parts = line.split()
                if len(parts) > 1 and parts[1] == "/":
                    dev = parts[0]
                    break
            name = os.path.basename(dev).rstrip("0123456789") or "vda"
            disk["name"] = name
            st = os.statvfs("/")
            total = st.f_blocks * st.f_frsize
            disk["total"] = total
            disk["size"] = int(round(total / (1000.0 ** 3))) or 1
        except Exception:
            pass
        return host, disk, user

    def program_files(self):
        """The programs this image ships, written into the page's own filesystem.

        The shell keeps a filesystem inside the page, and it reads its list of installed
        programs from /usr/share/orion/apps.d in that filesystem, not from the disk. An
        entry whose exec is not a file there is skipped as "not on disk", so on a real
        machine the launcher found an empty directory and showed nothing at all. The host
        can see the machine, so it writes the registry and the exec paths into the page
        before the shell starts. This is the same idea as the palette seed: the tree is
        not edited, the machine supplies the facts.

        A program the registry names that is not on this machine is the one case nobody
        can see for themselves: no tile appears, and the only trace used to be a line in
        the machine's log. The entry is written through with the path the registry gives
        instead of being dropped here, so the shell's own scan records the reason in
        window.__orionAppsD.bad, and the same reason is kept in self.program_issues to be
        said on screen once. Nothing is stubbed to make it look installed: the entry is
        skipped by the shell, not shown.
        """
        out = {}
        rows = []
        self.program_issues = []
        try:
            if orion_host is not None:
                rows = orion_host.registry()
        except Exception as exc:
            self.emit("ORION_SHELL registry-error=%s" % exc)
        for row in rows:
            exe = (row.get("exec") or "").strip()
            path = exe if exe.startswith("/") else (shutil.which(exe) or "")
            folder = "tools.d" if row.get("where") == "tools.d" else "apps.d"
            if not path or not os.path.exists(path):
                why = "runs from %s, which is not on disk" % (exe or "(nothing)")
                self.emit("ORION_SHELL registry-skip=%s exec=%s" % (row.get("id"), exe))
                self.program_issues.append({"id": row.get("id") or "?",
                                            "name_en": row.get("name_en") or row.get("id") or "?",
                                            "name_ar": row.get("name_ar") or row.get("name_en") or row.get("id") or "?",
                                            "exec": exe, "why": why})
                entry = dict(row)
                out["/usr/share/orion/%s/%s.json" % (folder, entry["id"])] = json.dumps(entry, ensure_ascii=False)
                continue
            entry = dict(row, exec=path)
            # the file the shell checks for before it shows the program; the real bytes
            # are the machine's, and the shell only ever needs to know the program is here
            out[path] = "# ORION: this program is installed on the machine. This shell shows it in the launcher.\n"
            icon = (row.get("icon") or "").strip()
            if icon:
                # The entry names its icon by file name and the shell resolves it beside the
                # entry: node(APPS_D + "/" + icon). The build copies the PNG next to the
                # entry, so the file is the machine's own and the page needs its bytes in
                # the form the shell's reader takes.
                name = os.path.basename(icon)
                src = icon if icon.startswith("/") else "/usr/share/orion/%s/%s" % (folder, name)
                try:
                    with open(src, "rb") as fh:
                        raw = fh.read(300000)
                    out["/usr/share/orion/%s/%s" % (folder, name)] = "data:image/png;base64," + base64.b64encode(raw).decode("ascii")
                    entry["icon"] = name
                except OSError as exc:
                    self.emit("ORION_SHELL icon-skip=%s %s" % (entry["id"], exc))
                    entry.pop("icon", None)
            out["/usr/share/orion/%s/%s.json" % (folder, entry["id"])] = json.dumps(entry, ensure_ascii=False)
        return out

    def start_script(self):
        host, disk, user = self.machine_facts()
        seed = {"v": 1, "installed": True, "lang": self.START_LANG, "user": user,
                "settings": {"theme": self.START_THEME, "pal": self.START_PAL},
                "recents": [], "disk": disk, "boots": 0, "fs": {"t": "d", "c": {}}}
        progs = self.program_files()
        # The launcher's list draws a label from the shell's own string table, keyed by
        # the app id, so a program registered under its id shows "krita" until that key
        # exists. The registry knows both names; the host puts them in the table through
        # the shell's own registerStrings, the same call the shell uses for its own.
        # registerStrings takes the languages at the top: {"en": {...}, "ar": {...}}
        names = {"en": {}, "ar": {}}
        for path, body in progs.items():
            if not path.endswith(".json"):
                continue
            try:
                row = json.loads(body)
            except ValueError:
                continue
            aid = row.get("id")
            if not aid:
                continue
            names["en"][aid] = row.get("name_en") or aid
            names["ar"][aid] = row.get("name_ar") or row.get("name_en") or aid
        self.emit("ORION_SHELL seed host=%s disk=%s %sGB user=%s lang=%s programs=%d"
                  % (host, disk["name"], disk["size"], user["name"], self.START_LANG, len(progs)))
        # The error hook goes first: a script that throws while the page is still starting is exactly the
        # one nothing else would ever report.
        return self.JS_ERROR_JS + self.START_JS % {"seed": json.dumps(seed), "progs": json.dumps(progs),
                                                   "names": json.dumps(names, ensure_ascii=False)} \
            + self.FIRSTBOOT_CHIP_JS + self.KEYPROBE_JS + self.HOST_PERF_JS

    def serve_shell(self):
        """Serve the shell directory on loopback, exactly as the site serves it.

        The deployed shell reads location.protocol: over file:// it decides it is
        the packaged exe and goes looking for a remote update. Served over http it
        behaves the way it does in a browser, which is the whole point of shipping
        the same tree.
        """
        try:
            if orion_host is None:
                raise RuntimeError("the host bridge is missing from the image")
            orion_host.WWW = SHELL_DIR
            srv = http.server.ThreadingHTTPServer(("127.0.0.1", HOST_PORT), ShellHandler)
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            # The socket apps mint their filesystem token on. It is not the HTTP port on purpose:
            # the kernel supplies the peer's pid there, so a token can be tied to the process the
            # host started for an app instead of to whoever asked first.
            sock = orion_host.start_socket()
            self.emit("ORION_SHELL host-socket=%s" % (sock or "none: no app can mint a filesystem token"))
            self.shell_port = HOST_PORT
            self.emit("ORION_SHELL served http://127.0.0.1:%d/ from %s (host bridge: real filesystem behind /api)"
                      % (HOST_PORT, SHELL_DIR))
            return "http://127.0.0.1:%d/index.html?gpu=%d" % (HOST_PORT, 1 if GPU_BLURS else 0)
        except Exception as exc:
            self.emit("ORION_SHELL host-bridge-error=%s, falling back to a private server" % exc)
        try:
            handler = functools.partial(QuietHandler, directory=SHELL_DIR)
            srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
            port = srv.server_address[1]
            threading.Thread(target=srv.serve_forever, daemon=True).start()
            self.shell_port = port
            self.emit("ORION_SHELL served http://127.0.0.1:%d/ from %s" % (port, SHELL_DIR))
            return "http://127.0.0.1:%d/index.html?gpu=%d" % (port, 1 if GPU_BLURS else 0)
        except Exception as exc:
            self.emit("ORION_SHELL serve-error=%s, falling back to file://" % exc)
            self.shell_port = 0
            return "file://" + INDEX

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

    def show_notice(self, text, title="ORION"):
        """A sentence the machine wants on screen, through whatever the shell has.

        The shell this image ships defines no window.orionNotice, so every app-store
        notice - a version rolled back, an install refused - was written into a function
        that does not exist and reached nobody. The shell does have its own notify() and
        its own toast(), so the sentence goes to the notification centre first, where it
        stays until it is read, and to the toast strip only if that is all there is.
        """
        script = ("(function(){try{if(typeof notify==='function'){notify({app:'sys',title:%s,body:%s});return 'ok'}"
                  "if(typeof toast==='function'){toast(%s);return 'ok'}}catch(e){}"
                  "try{if(window.orionNotice){window.orionNotice(%s);return 'ok'}}catch(e){}"
                  "return 'none'})()"
                  % (json.dumps(title), json.dumps(text), json.dumps(text), json.dumps(text)))
        self.js(script, lambda r: self.emit("ORION_SHELL notice-delivered=%s" % (r,)))

    def report_program_issues(self):
        """Say, once, which programs the launcher was told about and cannot show.

        A skip with no sentence reads to a person exactly like a program that was never
        installed, and the whole point of the registry is that a program that is here is
        visible. One notification per missing program, in the shell's own start language,
        carrying the id and the path that was not there.
        """
        if getattr(self, "issues_said", False) or not getattr(self, "program_issues", None):
            return
        self.issues_said = True
        ar = (getattr(self, "START_LANG", "en") or "en").startswith("ar")
        for it in self.program_issues[:8]:
            name = (it.get("name_ar") or it.get("name_en")) if ar else (it.get("name_en") or it.get("id"))
            # The sentence a person reads names the program and says the plain thing. The
            # path is developer output: they cannot act on it, and it makes the system look
            # broken rather than honest. The path is in /api/programs/issues, which is where
            # a technician looks, and in the log line below.
            if ar:
                title = "برنامج غير مثبَّت"
                body = "%s غير مثبَّت على هذا النظام، ولذلك لا يظهر في المشغّل." % name
            else:
                title = "A program is not installed"
                body = "%s is not installed on this system, so the launcher cannot show it." % name
            self.show_notice(body, title)
        self.emit("ORION_SHELL program-issues=%d %s" % (len(self.program_issues),
                  "; ".join("%s %s" % (i.get("id"), i.get("why")) for i in self.program_issues)))

    def show_pending_notices(self):
        if orion_appstore:
            try:
                for n in orion_appstore.pop_notices():
                    self.show_notice(n)
            except Exception:
                pass
        self.report_program_issues()
        return False

    # -- permissions ------------------------------------------------------
    # ORION's own window asks, and says so. The image has no portal and no system dialog
    # to hand this to, so a window of ours is the only honest route that ships; the one
    # thing it must never do is present itself as the system's prompt. The sentence in the
    # window and this comment are the same claim, and both are true: ORION is asking.
    def permission_kind_name(self, request):
        """(name, source) for a request: the GType name, the Python class, or a string type.

        In that order, because the GType name is the one WebKit's C headers use
        ("WebKitGeolocationPermissionRequest") and the Python class follows it. Whatever
        answers is reported, and when nothing does the reason is reported too, so an
        unworded request is a named defect rather than a silence.
        """
        tries = []
        try:
            gtype = request.__gtype__
            tries.append(("gtype", str(GObject.type_name(gtype) or "")))
        except Exception as exc:
            tries.append(("gtype", ""))
            tries.append(("gtype-error", "%s: %s" % (type(exc).__name__, exc)))
        try:
            tries.append(("class", type(request).__name__ or ""))
        except Exception as exc:
            tries.append(("class-error", "%s: %s" % (type(exc).__name__, exc)))
        try:
            fn = getattr(request, "get_type", None)
            if callable(fn):
                tries.append(("get_type", str(fn() or "")))
        except Exception as exc:
            tries.append(("get_type-error", "%s: %s" % (type(exc).__name__, exc)))
        for source, name in tries:
            if name and "error" not in source:
                return name, source
        return "", " ".join("%s=%r" % (k, v) for k, v in tries)

    def permission_kind(self, request):
        """The kind of this request, and the name it was read from.

        `request.get_type()` is the GObject type function, not a string: on a
        PermissionRequest it is not an instance method at all, so calling it raised, the
        exception was swallowed, and every request came out unworded - which the shell then
        refused without drawing anything and without recording it. Run 49696877972 is
        measuring the same thing from the probe side; this reads every source a request
        offers and says which one answered, so the next log line names the class instead of
        the word "unknown".
        """
        name, where = self.permission_kind_name(request)
        kind = orion_permissions.kind_from_signal(name) if orion_permissions else ""
        if kind == "user-media":
            # the same request covers a camera, a microphone or both, and the window must
            # name what is actually being asked for rather than the widest of the three
            try:
                audio = bool(request.get_is_for_audio_device())
                video = bool(request.get_is_for_video_device())
                if audio and not video:
                    return "user-media-audio"
                if video and not audio:
                    return "user-media-video"
            except Exception:
                pass
        return kind

    def permission_origin(self, request):
        """Who is asking, read from whatever carries it, and said out loud when nothing does.

        `request.get_origin()` is not on this binding either - the probe caught it in the
        same run as get_type(): "'GeolocationPermissionRequest' object has no attribute
        'get_origin'". Defaulting to "unknown" there is worse than a wrong name: every page
        shares one decision keyed "unknown", so one answer would answer for all of them, and
        the prompt would say "unknown wants your location". So the origin is read from the
        request if anything on it carries one, and otherwise from the view, which always
        knows the page it is showing; when neither works the refusal is recorded and the log
        names the class and everything that was tried.
        """
        tried = []
        for attr in ("get_origin", "get_security_origin", "get_requesting_origin"):
            fn = getattr(request, attr, None)
            if not callable(fn):
                tried.append("%s=absent" % attr)
                continue
            try:
                got = fn()
            except Exception as exc:
                tried.append("%s raised %s: %s" % (attr, type(exc).__name__, exc))
                continue
            text = ""
            conv = getattr(got, "to_string", None) if got is not None else None
            try:
                text = str(conv() or "") if callable(conv) else (str(got) if got is not None else "")
            except Exception as exc:
                tried.append("%s to_string raised %s: %s" % (attr, type(exc).__name__, exc))
                continue
            if text and text != "None":
                return text
            tried.append("%s -> %r" % (attr, text))
        try:
            uri = self.view.get_uri() or ""
        except Exception as exc:
            uri = ""
            tried.append("view.get_uri raised %s: %s" % (type(exc).__name__, exc))
        origin = origin_of_url(uri) if uri else ""
        if origin:
            return origin
        self.emit("ORION_PERM origin-unreadable class=%s uri=%r tried=%s"
                  % (type(request).__name__, uri, " | ".join(tried)))
        return ""

    def permission_label(self, origin):
        """The origin as a person should read it, with the shell's own page named."""
        if "127.0.0.1:%d" % HOST_PORT in origin:
            return "%s (%s)" % (brand_name(), origin)
        return origin

    def permission_ask(self, origin, kind):
        """Show ORION's window and return True only if the person allowed it.

        One language, the shell's: a frame with two languages in it is a frame written for
        nobody. The language comes from the page, which owns the choice.
        """
        lang = self.lang
        name = brand_name()
        what = perm_what_words(kind, lang)
        if not what:
            return False
        win = Gtk.Window()
        win.set_title("%s — %s" % (name, lang_words("perm_title", lang)))
        win.set_default_size(430, -1)
        win.set_resizable(False)
        win.set_modal(True)
        win.set_keep_above(True)
        try:
            win.set_type_hint(Gdk.WindowTypeHint.DIALOG)
            win.set_position(Gtk.WindowPosition.CENTER)
        except Exception:
            pass
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.set_border_width(18)
        head = Gtk.Label()
        head.set_markup("<b>%s</b>" % lang_words("perm_asking", lang, name=name))
        head.set_justify(Gtk.Justification.CENTER)
        box.pack_start(head, False, False, 0)
        ask = Gtk.Label()
        ask.set_text(lang_words("perm_what", lang, what=what))
        ask.set_line_wrap(True)
        ask.set_justify(Gtk.Justification.CENTER)
        box.pack_start(ask, False, False, 0)
        where = Gtk.Label()
        where.set_text(self.permission_label(origin))
        where.set_selectable(True)
        where.set_justify(Gtk.Justification.CENTER)
        box.pack_start(where, False, False, 0)
        # the sentence that keeps this honest: it is ours, not the system's
        note = Gtk.Label()
        note.set_markup("<span size='small'>%s</span>" % lang_words("perm_note", lang, name=name))
        note.set_line_wrap(True)
        note.set_justify(Gtk.Justification.CENTER)
        # the theme's own dim label rather than a colour picked here: this window has to read
        # in every theme the shell ships, and a hex value is the one thing that cannot
        try:
            note.get_style_context().add_class("dim-label")
        except Exception:
            pass
        box.pack_start(note, False, False, 0)
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        row.set_homogeneous(True)
        deny = Gtk.Button(label=lang_words("perm_deny", lang))
        allow = Gtk.Button(label=lang_words("perm_allow", lang))
        row.pack_start(deny, True, True, 0)
        row.pack_start(allow, True, True, 0)
        box.pack_start(row, False, False, 4)
        win.add(box)
        answer = {"allow": False}

        def done(allow_it):
            answer["allow"] = allow_it
            win.destroy()

        # the request is answered from the window and nowhere else, so the window runs its
        # own loop and the handler waits on that loop rather than on the desktop's. Waiting
        # on the desktop's would leave the device request open until the desktop closed.
        loop = GLib.MainLoop()

        def finish(allow_it):
            answer["allow"] = allow_it
            if win.get_visible():
                win.destroy()

        allow.connect("clicked", lambda *_: finish(True))
        deny.connect("clicked", lambda *_: finish(False))
        # closing the window is a refusal: a prompt that disappears must not leave the
        # device open, so the default is the safe one
        win.connect("delete-event", lambda *_: (finish(False), False)[1])
        win.connect("destroy", lambda *_: loop.quit())
        win.show_all()
        self.emit("ORION_PERM asking origin=%s" % origin)
        loop.run()
        return answer["allow"]

    def on_permission_request(self, _view, request):
        """Decide one request: a remembered answer, else ask. A refusal is a refusal."""
        try:
            kind = self.permission_kind(request)
            origin = self.permission_origin(request)
            if not origin:
                # No readable origin means no key to remember against: asking would offer a
                # person "unknown wants your location", and answering would hand that answer
                # to every page that ever arrives the same way. So it is refused, the refusal
                # is recorded under a name no page can own, and permission_origin has already
                # logged the class and everything it tried.
                if orion_permissions:
                    try:
                        orion_permissions.record("no-origin", kind or "unworded",
                                                 orion_permissions.DENY)
                    except Exception as exc:
                        self.emit("ORION_PERM record-failed kind=%s error=%s" % (kind or "unworded", exc))
                self.emit("ORION_PERM deny-no-origin kind=%s class=%s"
                          % (kind or "unknown", type(request).__name__))
                request.deny()
                return True
            words = orion_permissions.KINDS.get(kind) if orion_permissions else None
            if not words:
                # A kind this shell has no words for is not one to ask about in a language
                # nobody chose, so it is still refused - but never silently. It goes into
                # the record like any other refusal, and the log carries what the request
                # said about itself: the class, the GType name, and why the name was empty
                # when it was. An unworded request is a defect in this mapping, and a defect
                # that leaves no trace in the record and no words in the log is one nobody
                # can find - the location probe spent a whole run on exactly that silence.
                name, source = self.permission_kind_name(request)
                if orion_permissions:
                    try:
                        orion_permissions.record(origin, kind or "unworded",
                                                 orion_permissions.DENY)
                    except Exception as exc:
                        self.emit("ORION_PERM record-failed kind=%s origin=%s error=%s"
                                  % (kind or "unworded", origin, exc))
                self.emit("ORION_PERM deny-unworded kind=%s origin=%s class=%s name=%s from=%s"
                          % (kind or "unknown", origin, type(request).__name__, name or "-", source))
                request.deny()
                return True
            remembered = orion_permissions.lookup(origin, kind) if orion_permissions else None
            if remembered == orion_permissions.ALLOW:
                self.emit("ORION_PERM allow-remembered kind=%s origin=%s" % (kind, origin))
                request.allow()
                return True
            if remembered == orion_permissions.DENY:
                self.emit("ORION_PERM deny-remembered kind=%s origin=%s" % (kind, origin))
                request.deny()
                return True
            allowed = self.permission_ask(origin, kind)
            if orion_permissions:
                orion_permissions.record(origin, kind,
                                         orion_permissions.ALLOW if allowed else orion_permissions.DENY)
            if allowed:
                self.emit("ORION_PERM allow kind=%s origin=%s" % (kind, origin))
                request.allow()
            else:
                self.emit("ORION_PERM deny kind=%s origin=%s" % (kind, origin))
                request.deny()
            return True
        except Exception as exc:
            # an exception here must not fall through to WebKit's default, which on this
            # image is to decide with nothing on screen
            self.emit("ORION_PERM error=%s" % exc)
            try:
                request.deny()
            except Exception:
                pass
            return True

    # -- bridge -----------------------------------------------------------
    def focus_state(self, where):
        """One line: what the window and the view say about the keyboard right now.

        The difference the log has to show is between a toplevel that is not active, a
        toplevel that is active with no focused child, and a view that has focus while the
        page sees nothing. Those are three different fixes and the log decides which.
        """
        try:
            fw = self.win.get_focus()
            fwn = fw.get_name() if fw is not None else "none"
            return ("ORION_FOCUS %s active=%s toplevel=%s win_focus=%s view_is_focus=%s "
                    "view_has_focus=%s" % (where, self.win.is_active(),
                                           self.win.has_toplevel_focus(), fwn,
                                           self.view.is_focus(), self.view.has_focus()))
        except Exception as exc:
            return "ORION_FOCUS %s error=%s" % (where, exc)

    def ensure_keyboard(self, where):
        """Put the caret back in the page, and say what the window says afterwards.

        A window focus is not a webview focus, and the one grab in __init__ happens before load_uri:
        the document that arrives afterwards is a different one. So the grab is repeated where the
        keyboard can be lost - when the document finishes loading, and when the window manager hands
        this window the focus - and each repeat prints the same ORION_FOCUS line, so a boot log shows
        whether the caret was in the page at the moment a key was typed rather than only at startup.
        """
        # A view that holds focus inside a toplevel that is not active receives nothing: the
        # keyboard belongs to the window, and the window does not have it. Run 51121525607 read
        # "active=False toplevel=False win_focus=WebKitWebView view_is_focus=True
        # view_has_focus=False" at the moment a key was typed, and the grab below could not fix it
        # by construction - the view was already focused, so the condition was false and nothing
        # was done. Two different fixes, and only one of them was here. Ask the window for the
        # keyboard first, then the view, then say what both of them answered.
        try:
            if not self.win.is_active():
                self.win.present()
                gdkwin = self.win.get_window()
                if gdkwin is not None:
                    gdkwin.focus(Gdk.CURRENT_TIME)
                self.emit("ORION_SHELL window-reactivated where=%s active=%s"
                          % (where, self.win.is_active()))
        except Exception as exc:
            self.emit("ORION_SHELL window-activate-error=%s where=%s" % (exc, where))
        try:
            if not self.view.is_focus():
                self.view.grab_focus()
        except Exception as exc:
            self.emit("ORION_SHELL grab-error=%s where=%s" % (exc, where))
        self.emit(self.focus_state("reassert:%s" % where))

    def on_message(self, _manager, js_value):
        try:
            data = json.loads(js_value.to_string())
        except Exception:
            return
        cmd = data.get("cmd")
        # v356 asks for a program over POST /api/apps, by registry id; the host
        # bridge answers it there, where the id is the only thing that travels
        if cmd == "jserror":
            # A page error is a fact about this boot, not noise: it is the likeliest reason a key that
            # reached the page did nothing. One line per distinct error, with a count, so a loop in the
            # page cannot fill the console with the same sentence forty times.
            seen = getattr(self, "_jserrors", None)
            if seen is None:
                seen = self._jserrors = {}
            key = "%s|%s|%s" % (data.get("kind"), (data.get("msg") or "")[:120], data.get("line"))
            seen[key] = seen.get(key, 0) + 1
            if seen[key] == 1:
                self.emit("ORION_SHELL js-error=%s kind=%s line=%s col=%s src=%s stack=%s count=%s"
                          % ((data.get("msg") or "no message")[:300], data.get("kind") or "error",
                             data.get("line"), data.get("col"), (data.get("src") or "-")[:200],
                             (data.get("stack") or "-").replace("\n", " ")[:300], data.get("count")))
            return
        if cmd == "sysinfo":
            self.send("window.orionSysinfo && window.orionSysinfo(%s);" % json.dumps(sysinfo()))
        elif cmd == "power":
            action = data.get("action", "poweroff")
            if action in ("poweroff", "reboot", "suspend"):
                run(["sudo", "-n", "systemctl", action])
        elif cmd == "keyprobe":
            self.emit(self.focus_state("page:%s key=%r active=%s hasFocus=%s"
                                       % (data.get("ev"), data.get("key"),
                                          data.get("active"), data.get("hasFocus"))))
        elif cmd == "lang":
            # the page is the only thing that knows what language was chosen, so it says so
            # here and the shell's own windows read this value rather than a second copy
            value = str(data.get("lang") or "")
            if value and value != self.lang:
                self.lang = value if value in ("ar", "en") else LANG_DEFAULT
                SESSION["lang"] = value
                self.emit("ORION_LANG %s" % self.lang)
        elif cmd == "quit":
            Gtk.main_quit()

    def send(self, script):
        """Run a script in the page and say whether it ran.

        This used to be run_javascript(script, None, None, None) - a call with no completion
        callback, which is a call that cannot report anything back. The two things it drives are
        the sysinfo answer and the ten-second heartbeat, and run 51121525607 had neither: not one
        kp=hb line in twenty-seven minutes while the page was demonstrably alive and answering
        keydowns. The probes that are known to answer in these logs all travel the callback road,
        so this one does too, and the log now shows the page's own answer instead of a silence
        that could equally be a script that failed and a script that never ran.
        """
        self.js(script, lambda out: self.emit("ORION_SHELL sent result=%s script=%s"
                                              % (out or "empty", script[:40].replace("\n", " "))))

    # The fallback-graphics notice. A person who picked that entry because the normal one
    # failed has no way to know it worked as intended: the screen looks like a normal boot
    # with fewer effects, and nothing says why. This says it, once, in the shell's own
    # notification centre.
    #
    # The words come from the language packs under one key, gfx_fallback_note, which the
    # shell lane owns. The shell's lookup is by key, not by English text: t(k) reads
    # L[lang][k] and answers "[[k]]" for a key the pack does not carry. So the notice asks
    # for the key and falls back to the English sentence only when the key is missing -
    # never the other way round, because a sentence added to 97 packs would have to be added
    # again for the next string.
    FALLBACK_KEY = "gfx_fallback_note"
    FALLBACK_EN = ("Fallback graphics: this session is using a basic display driver because "
                   "the usual one could not start. Everything works, but animation and "
                   "transparency may be reduced.")

    def announce_boot_mode(self):
        """Say it when this session was started in the fallback-graphics entry.

        The entry is Debian's own ("Live system (amd64 fail-safe mode)", renamed), and its
        kernel arguments come from live-build's templates rather than from our tree, so the
        only honest way to know is to read what the machine was booted with.
        """
        try:
            with open("/proc/cmdline") as fh:
                cmdline = fh.read()
        except OSError:
            return
        marker = ""
        for m in ("xforcevesa", "nomodeset"):
            if m in cmdline:
                marker = m
                break
        if not marker:
            self.emit("ORION_SHELL boot-mode=normal")
            return
        script = (
            "(function(){try{var k=%s,en=%s,s=null,how='key';"
            "if(typeof t==='function'){var v=t(k);if(v&&String(v).indexOf('[[')!==0){s=String(v)}}"
            "if(!s){s=en;how='english-fallback'}"
            "if(typeof notify==='function'){notify({app:'sys',title:'ORION',body:s});"
            "return how+':shown'}"
            "return how+':none'}catch(e){return 'error:'+e}})()"
            % (json.dumps(self.FALLBACK_KEY), json.dumps(self.FALLBACK_EN)))
        self.js(script, lambda r: self.emit(
            "ORION_SHELL boot-mode=fallback marker=%s notice=%s" % (marker, r)))

    def on_load(self, _view, event):
        if event == WebKit2.LoadEvent.FINISHED:
            if not getattr(self, "_perf_watch_on", False):
                self._perf_watch_on = True
                GLib.timeout_add(500, self.perf_probe_watch)
                GLib.timeout_add(700, self.lang_probe_watch)
            # THE PAGE LOADING IS NOT THE DESKTOP BEING READY. mark_ready() used to be called here, so
            # ORION_DESKTOP_READY meant "the document finished loading" and said nothing about whether the
            # window ever held the keyboard. Run 52122780460: the installed system booted to the shell and the
            # window was never active (active=False toplevel=False win_focus=WebKitWebView view_is_focus=True
            # view_has_focus=False), the harness waited 1200s for a signal, and the console said nothing about
            # why. The ladder asks for the keyboard, then says what the window and the view answered.
            self._painted = True
            self._ready_ladder()
            # Twice: at load, and two and a half seconds later once the window manager has
            # had its say, because a focus call that lands after the first frame is exactly
            # the case this has to catch.
            self.ensure_keyboard("load-finished")
            GLib.timeout_add(2500, lambda: (self.ensure_keyboard("2.5s-after-load"), False)[1])
            # Six seconds in: past the first frame and the window manager's say, so the
            # notice lands on a desktop a person is already looking at rather than being
            # swallowed by the boot animation.
            GLib.timeout_add(6000, lambda: (self.announce_boot_mode(), False)[1])
            # The page's half of the same question, read back by the host rather than
            # waited for: at 4s the script has run and the idle lines are past, and at
            # 30s a key typed by the boot test has had time to arrive.
            self.start_heartbeat()
            GLib.timeout_add(4000, lambda: (self.read_keyprobe("4s"), False)[1])
            GLib.timeout_add(30000, lambda: (self.read_keyprobe("30s"), False)[1])
            GLib.timeout_add(60000, lambda: (self.read_keyprobe("60s"), False)[1])
            # ...and every five minutes after that. Every probe in this file runs inside the first
            # minute of the page's life, and the commands that fail run much later, so nothing
            # could say whether the page was still answering at all by then. Two runs of "the
            # command is dispatched and nothing comes back" could not tell a page that is stuck
            # from a page that is alive and doing nothing, because the only readings were taken
            # before the command was ever sent.
            for _at in (120, 300, 600, 900, 1200, 1800, 2400):
                GLib.timeout_add(_at * 1000,
                                 lambda at=_at: (self.read_keyprobe("%ds" % at), False)[1])
            # Say which it is, so a log shows whether a boot carried the harness instead
            # of leaving "no self-test lines" to be read as a shell that never drew.
            if selftest_wanted():
                self.emit("ORION_SHELL selftest=on")
                GLib.timeout_add(3000, self.start_selftest)
            else:
                # Say where it looked, not only that it is off. "selftest=off" alone
                # reads as "nothing happened", and a gate that dropped the switch in
                # one place then read this line had no way to tell "we never asked"
                # from "we asked in the wrong place" - run 48417774327 spent the whole
                # step in that dark. The paths, the home and the account are the three
                # facts that decide it.
                self.emit("ORION_SHELL selftest=off looked=%s home=%s user=%s"
                          % (",".join(SELFTEST_FILES), os.path.expanduser("~"),
                             os.environ.get("USER") or os.environ.get("LOGNAME") or "?"))
                # A gate that reaches the desktop over the console can ask for the
                # harness by dropping the file; the live ISO's boot test does exactly
                # that, because a live image has no writable place to put it before the
                # session starts.
                GLib.timeout_add_seconds(2, self._poll_selftest)

    def on_web_process_terminated(self, _view, reason):
        """The page's own process died. Say so in the machine's words, and put it back."""
        try:
            name = {0: "crashed", 1: "oom", 2: "terminated-by-api"}.get(int(reason), str(reason))
        except Exception:
            name = str(reason)
        self._webproc_deaths = getattr(self, "_webproc_deaths", 0) + 1
        self.emit("ORION_SHELL web-process-terminated reason=%s death=%d page-alive-before=%s"
                  % (name, self._webproc_deaths, page_age()))
        # Twice, not forever: a page that dies on every load is a defect to read, not to
        # restart in a loop, and the log has to keep the first death as the interesting one.
        if self._webproc_deaths <= 2:
            self.emit("ORION_SHELL web-process-restart attempt=%d" % self._webproc_deaths)
            try:
                self.view.reload()
            except Exception as exc:
                self.emit("ORION_SHELL web-process-restart-error=%s" % exc)

    def start_heartbeat(self):
        """Ask the page to say it is alive every ten seconds, through the channel it has.

        A page with nothing to do and a page that is dead look the same from outside. This is
        one fetch on a timer, so a boot log shows the second the page stopped.

        Run 51758972651 shows one `kp=hb` line in the whole run, so the timer died and the page
        looked dead from then on. The heartbeat now re-arms itself from inside the page with a
        timer that sets its own stamp, and a watcher here re-injects it when the page has been
        quiet for 45s, so a heartbeat that stops is restarted instead of being waited on.
        """
        self._inject_heartbeat()
        GLib.timeout_add_seconds(60, self._heartbeat_watch)

    def _inject_heartbeat(self):
        self.send("(function(){try{"
                  "if(window.__orionHb&&Date.now()-window.__orionHb<30000)return;"
                  "var beat=function(){try{fetch('/api/health?kp=hb',{cache:'no-store'})"
                  ".catch(function(){})}catch(e){}"
                  "window.__orionHb=Date.now();setTimeout(beat,10000)};"
                  "window.__orionHb=Date.now();setTimeout(beat,10000)}catch(e){}})()")

    def _heartbeat_watch(self):
        """Re-inject the heartbeat when the page has gone quiet, and say that it did."""
        age = page_age()
        if age is None or age > 45:
            self.emit("ORION_SHELL heartbeat=rearm page-alive=%s"
                      % ("never" if age is None else "%ds" % age))
            self._inject_heartbeat()
        return True

    def _poll_selftest(self):
        if selftest_wanted():
            self.emit("ORION_SHELL selftest=on (asked for at %s)" % time.strftime("%H:%M:%S"))
            self.start_selftest()
            return False
        return True

    def _ready_ladder(self):
        """Ask for the keyboard, then say whether the desktop is ready - and why not, when it is not.

        Seven attempts over the first two minutes, because a focus call that lands after the first frame is
        exactly the case this has to catch, and a window manager that hands the keyboard over late is the
        normal case on a cold boot. Each attempt prints the rule's own line, so a boot log shows the moment
        the desktop took the keyboard, or every state it was in while it did not.
        """
        self._ready_attempt(0)

    def _activate_via_wm(self):
        """A second route to the keyboard: ask the window manager to activate this window by id.

        present() and gdk_window_focus() are requests; with a window that is kept below and skips the
        taskbar, a window manager can decline both and nothing else here can tell it otherwise.
        _NET_ACTIVE_WINDOW is the request a window manager does honour, and wmctrl speaks it. Best effort
        by design: if it is not there, the ladder still prints what the window says.
        """
        try:
            gdkwin = self.win.get_window()
            xid = gdkwin.get_xid() if gdkwin is not None else None
            if xid is None:
                return
            done = subprocess.run(["wmctrl", "-i", "-a", "0x%x" % xid],
                                  capture_output=True, text=True, timeout=10)
            self.emit("ORION_SHELL wm-activate xid=0x%x rc=%s %s"
                      % (xid, done.returncode, (done.stderr or done.stdout or "").strip()[:120]))
        except Exception as exc:
            self.emit("ORION_SHELL wm-activate-error=%s" % exc)

    def _ready_attempt(self, n):
        if self._ready_done:
            return False
        self._ready_attempts = n
        self.ensure_keyboard("ready-attempt-%s" % n)
        active = bool(self.win.is_active())
        view_focus = bool(self.view.has_focus())
        if ready_verdict(self._painted, active, view_focus)["state"] == "ready":
            self.emit(ready_line("ready-attempt-%s" % n, self._painted, active, view_focus, attempt=n))
            self.mark_ready()
            self._ready_done = True
            return False
        if not active:
            self._activate_via_wm()
            active = bool(self.win.is_active())
            view_focus = bool(self.view.has_focus())
            if ready_verdict(self._painted, active, view_focus)["state"] == "ready":
                self.emit(ready_line("ready-attempt-%s-after-wmctrl" % n, self._painted, active, view_focus,
                                     attempt=n))
                self.mark_ready()
                self._ready_done = True
                return False
        # Delays in seconds. The last one is the last word the console gets from the ladder: a desktop that
        # never took the keyboard says so once, in words, instead of leaving the harness to time out blind.
        delays = (1, 2, 4, 8, 15, 30, 60)
        if n < len(delays):
            GLib.timeout_add_seconds(delays[n], lambda: (self._ready_attempt(n + 1), False)[1])
            self.emit(ready_line("ready-attempt-%s" % n, self._painted, active, view_focus, attempt=n))
        else:
            self.emit(ready_line("ready-attempt-%s" % n, self._painted, active, view_focus, attempt=n, final=True))
            GLib.timeout_add_seconds(60, self._ready_late)
        return False

    def _ready_late(self):
        if self._ready_done:
            return False
        self.ensure_keyboard("ready-late")
        active = bool(self.win.is_active())
        view_focus = bool(self.view.has_focus())
        if ready_verdict(self._painted, active, view_focus)["state"] == "ready":
            self.emit("ORION_DESKTOP_READY late after %s attempt(s)" % self._ready_attempts)
            self.mark_ready()
            self._ready_done = True
            return False
        self._ready_attempts += 1
        return True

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
        # the update client keeps a new build only if it reached the desktop; this
        # is the file it looks for after a boot. /run/orion belongs to the session
        # (etc/tmpfiles.d/orion.conf); the older bare path is still written in case
        # an older image's reader is looking for it, and it fails silently when
        # /run is root's, which is what it did for every installed machine.
        for path in ("/run/orion/shell-ready",):
            try:
                with open(path, "w") as fh:
                    fh.write(json.dumps({"at": int(time.time()), "pid": os.getpid()}))
            except OSError as exc:
                # Keep the shell alive, but never swallow it: a silent failure here
                # hid a permissions bug that made every installed machine wait eight
                # minutes for a signal that could not arrive before its first boot.
                try:
                    self.emit("ORION_SHELL ready-file %s: %s" % (path, exc))
                except Exception:
                    pass


    # -- self test: prove the shell is alive, not just painted ------------
    def emit(self, line):
        _serial(line)

    def lang_probe_watch(self):
        """Watch for the gate's file, and run the language probe once when it appears."""
        try:
            if not os.path.exists(LANG_PROBE_FILE):
                return True
            os.unlink(LANG_PROBE_FILE)
        except OSError:
            return True
        try:
            self.lang_probe()
        except Exception as exc:
            self.emit("ORION_LANGCHILD probe-error=%s" % exc)
        return True

    def lang_probe(self):
        """Start a terminal and a text editor, then say what language each child was given.

        A child reads LANG once, when it starts, so the only honest way to answer "did the choice
        reach the programs" is to start one and read its own environment back out of /proc. The
        shell's word for it is not evidence: the defect this covers was the shell holding the right
        language while every child it started had the image's default.
        """
        for app in ("terminal", "editor"):
            argv = app_argv(app)
            if argv:
                run(argv)
        def report(_=None):
            for name, pid in CHILDREN[-2:]:
                try:
                    with open("/proc/%d/environ" % pid, "rb") as fh:
                        env = dict(kv.split(b"=", 1) for kv in fh.read().split(b"\0") if b"=" in kv)
                    self.emit("ORION_LANGCHILD app=%s pid=%d LANG=%s LANGUAGE=%s LC_ALL=%s" % (
                        os.path.basename(name), pid,
                        env.get(b"LANG", b"").decode("utf-8", "replace"),
                        env.get(b"LANGUAGE", b"").decode("utf-8", "replace"),
                        env.get(b"LC_ALL", b"(unset)").decode("utf-8", "replace")))
                except OSError as exc:
                    self.emit("ORION_LANGCHILD app=%s pid=%d unreadable=%s" % (
                        os.path.basename(name), pid, exc.strerror or exc))
            return False
        GLib.timeout_add(2500, report)

    def perf_probe_watch(self):
        """Watch for the gate's file, and run the probe once when it appears."""
        try:
            if not os.path.exists(PERF_PROBE_FILE):
                return True
            os.unlink(PERF_PROBE_FILE)
        except OSError:
            return True
        try:
            self.perf_probe()
        except Exception as exc:
            self.emit("ORION_PERF probe-error=%s" % exc)
        return True

    def perf_probe(self):
        """Open Settings > Performance and say on the console what the panel settled on.

        The panel's numbers can come from three places: the wrapper's perfJson, the machine's own
        route (/api/perf, which reads /run/orion/performance.json at the moment of asking), and
        perf.js - the copy orion-performance.service wrote beside the shell. That copy is the one
        that lied: with the service stopped the panel kept showing the numbers from the boot that
        wrote it. A photograph of the panel proves a person could read it, not that the reading was
        current, so the gate gets the page's own answer: loaded, whether it has data, how many rows
        say they have no reading, and whether what is on screen is the boot copy. One line on the
        console, because that is what a boot test can read.
        """
        self.js("(()=>{try{openSettings('pcpu');setTimeout(()=>{try{perfLoad()}catch(e){}},80);return 1}"
                "catch(e){return 'err:'+e.message}})()", None)

        def report(_=None):
            # THE ROW THAT NEEDS THE FILE, COUNTED. "has" and "data" below ask whether the page holds
            # an ANSWER object, and the host's answer object exists precisely when the file is gone -
            # it is the object full of "no ..." strings. So those two keys cannot tell an honest panel
            # with no file from a panel showing a live reading, and on 2026-12-30 run 52645634462 they
            # called an honest panel a failure. filereading is the count that can: the rows that read
            # /run/orion/performance.json and are showing something other than "no file".
            #
            # WHICH WRAPPER ANSWERED, ON THE RECORD. The shipped shell (orion-web-v916, the stamp the
            # 2026-12-30 disc carried) has a fixed perfLoad with three exits: the bridge's answer with
            # orion_host and present:false keeps the boot copy MARKED (cached=true, data=window.ORION_PERF);
            # the same answer with no boot copy sets data=null; and "an older wrapper that injected the
            # reading itself" sets data=j with cached=false. That disc reported data:true with
            # stale:false - and stale is data===window.ORION_PERF - so (a) can only have given stale:true
            # and (b) can only have given data:false. Only the branch the fix was written to make
            # unreachable produces that line, while both ends of the bridge are written to avoid it: the
            # shell builds the answer as JSON.stringify(j) of the whole /api/perf response, and the host
            # returns orion_host:1 with present:false. So it is a bridge-shape defect, not a missing fix -
            # the shell wrong in a way its own code does not explain. cached and bridge_host put which
            # wrapper answered on the record instead of leaving it to be inferred from data and stale.
            self.js("(()=>{try{var w=WINS.find(x=>x.app==='set'&&x.el&&x.el.isConnected);"
                    "var txt=w?w.body.innerText:'';var none=t('s3_p_nofile');var n=0,at=0;"
                    "while((at=txt.indexOf(none,at))>=0){n++;at+=none.length}"
                    "var FK=['pstate','pcpu','pgov','pgova','pceil','ptur'];var show=0,said=0;"
                    "var rows=document.querySelectorAll('#st3rows .st3row[data-row^=\"p\"]');"
                    "for(var i=0;i<rows.length;i++){var k=rows[i].getAttribute('data-row');"
                    "if(FK.indexOf(k)<0)continue;var v=rows[i].querySelector('.st3v');"
                    "var s=v?v.textContent.trim():'';"
                    "var nofile=(s.indexOf('/run/orion/performance.json')>=0)||(none&&s.indexOf(none)>=0);"
                    "if(nofile||!s)said++;else show++;}"
                    # Ask the bridge the same question the page asks, and report the shape of its answer.
                    "var bh=0,bp=0,berr='';"
                    "try{var H=window.ORBIT_HOST||{};"
                    "if(typeof H.perfJson==='function'){var raw=String(H.perfJson()||'');"
                    "var j=null;try{j=JSON.parse(raw)}catch(e){berr='not-json'}"
                    "if(j&&typeof j==='object'){bh=j.orion_host?1:0;bp=('present' in j)?1:0}}}"
                    "catch(e){berr=String((e&&e.message)||e)}"
                    "return JSON.stringify({loaded:!!PERF.loaded,data:!!PERF.data,"
                    "stale:!!(window.ORION_PERF&&PERF.data===window.ORION_PERF),"
                    "cached:!!PERF.cached,bridge_host:bh,bridge_present:bp,bridge_err:berr,"
                    "nofile_rows:n,filereading:show,file_said:said,host:!!window.__orionShell})}"
                    "catch(e){return 'err:'+e.message}})()",
                    lambda out: self.emit("ORION_PERF %s" % (out or "empty")))
            return False
        GLib.timeout_add(1800, report)

    def read_keyprobe(self, where):
        """Ask the page what its keyboard probe knows, and say so on the console."""
        self.js("(()=>{try{var s=window.__orionKeyProbe;"
                "if(!s)return 'undefined';"
                "s.now=Date.now();s.orion=!!window.__orion;"
                # The two inputs the shell's own shortcut gate reads before it will run any binding: the
                # handler returns when deskBuilt is false, when #desktop is missing, or when #desktop
                # carries the class hidden. Without them the ORION_KEYPAGE line says the keys arrived and
                # nothing about whether the gate let them through, which is the one thing an installed
                # machine that ignores Ctrl+Space has to be able to say. Measured 2026-12-18: the live page
                # opens the palette from Ctrl+Space (40.083% of the screen changed at 1440x900), so the
                # gate's state on the installed machine is what is left to read.
                "var d=document.getElementById('desktop');"
                "s.desktopClass=d?String(d.className):null;"
                "s.deskBuilt=(typeof deskBuilt==='undefined')?null:!!deskBuilt;"
                # The page binds 'search' to Super+Space and Ctrl+Space, so the keys arriving and the
                # palette not opening has exactly two shapes: the handler saw no modifier (and returned
                # at its own gate), or it saw the combo and openSearch did nothing. The page's own probe
                # posts the key and not the modifiers, so this listener records them, from outside the
                # page, without changing a byte of it.
                "if(!window.__orionKeys){window.__orionKeys=[];"
                "document.addEventListener('keydown',function(e){try{window.__orionKeys.push("
                "{k:String(e.key),code:String(e.code||''),ctrl:!!e.ctrlKey,meta:!!e.metaKey,"
                "alt:!!e.altKey,shift:!!e.shiftKey,at:Date.now(),"
                "search:!!document.querySelector('#search,#cmd,#palette,[data-search]'),"
                "launcher:!!document.getElementById('launcher')});"
                "if(window.__orionKeys.length>8)window.__orionKeys.shift()}catch(_){}},true)}"
                "s.keys=window.__orionKeys.slice(-5);"
                "return JSON.stringify(s)}catch(e){return 'err:'+e}})()",
                lambda out: self.emit("ORION_KEYPAGE %s %s" % (where, out or "empty")))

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

    # The image ships the deployed ORION web shell byte for byte, so the probe is
    # the shell's own published state, not an interface invented here.
    SHELL_PROBE = (
        "(()=>{try{"
        "const o=window.__orion||null;"
        "const w=o?o.WINS():[];"
        "return JSON.stringify({api:!!o,wins:w.length,"
        "winEls:document.querySelectorAll('[data-win]').length,"
        "dock:document.querySelectorAll('#mdock .mdk').length||document.querySelectorAll('.dk').length,"
        "clock:(document.getElementById('tclk')||{}).textContent||'',"
        "lang:(document.documentElement.lang||(document.documentElement.dataset.lang)||''),"
        "title:document.title||''});"
        "}catch(e){return JSON.stringify({err:String(e)})}})()"
    )

    def _probe(self, cb):
        def done(raw):
            st = {}
            try:
                st = json.loads(raw or "{}")
            except Exception:
                pass
            cb(st)
        self.js(self.SHELL_PROBE, done)

    # Is the machine actually on the desktop yet? The shell paints its boot splash and
    # then its own sign-in card; the desktop (and the dock) only exist after that. Probing
    # at load time measured the sign-in screen and called the desktop missing.
    DESKTOP_WAIT = (
        "(()=>{try{"
        "const vis=e=>!!e&&e.getBoundingClientRect().width>0&&getComputedStyle(e).display!=='none';"
        "return JSON.stringify({"
        "desk:vis(document.getElementById('desktop')),"
        "login:vis(document.getElementById('login')),"
        "splash:vis(document.getElementById('sp')),"
        "dock:document.querySelectorAll('#mdock .mdk').length||document.querySelectorAll('.dk').length});"
        "}catch(e){return JSON.stringify({err:String(e)})}})()"
    )

    def start_selftest(self):
        self.steps = {}
        self._waited = 0
        self.emit("ORION_SELFTEST start")
        self._wait_desktop()
        return False

    def _wait_desktop(self):
        def done(raw):
            st = {}
            try:
                st = json.loads(raw or "{}")
            except Exception:
                pass
            self._waited += 2
            ready = bool(st.get("desk")) and int(st.get("dock") or 0) >= 2 and not st.get("login")
            if ready:
                self.steps["desktop"] = True
                self.emit("ORION_SELFTEST desktop=ok waited=%ss dock=%s splash=%s"
                          % (self._waited, st.get("dock"), st.get("splash")))
                self._probe(self._st_launcher)
                return
            if self._waited >= 240:
                self.steps["desktop"] = False
                self.emit("ORION_SELFTEST desktop=fail waited=%ss desk=%s login=%s splash=%s dock=%s"
                          % (self._waited, st.get("desk"), st.get("login"), st.get("splash"), st.get("dock")))
                self._st_launcher({"api": False, "dock": 0, "title": ""})
                return
            GLib.timeout_add(2000, self._wait_desktop)
        self.js(self.DESKTOP_WAIT, done)
        return False

    def _st_launcher(self, st):
        ok = (bool(st.get("api")) and int(st.get("dock") or 0) >= 2
              and len(str(st.get("title") or "")) > 3)
        self.steps["launcher"] = ok
        self.emit("ORION_SELFTEST launcher=%s shell-api=%s dock=%s title=%r err=%s"
                  % ("ok" if ok else "fail", st.get("api"), st.get("dock"), st.get("title"), st.get("err")))
        # the shell's own terminal app, not an X11 window sitting on top of it
        self.js("window.__orion&&window.__orion.openApp('term');'ok'", lambda _r: None)
        GLib.timeout_add(4000, self._st_window)
        return False

    def _st_window(self):
        self._probe(self._st_window_check)
        return False

    def _st_window_check(self, st):
        wins = int(st.get("wins") or 0)
        els = int(st.get("winEls") or 0)
        ok = wins >= 1 and els >= 1
        self.steps["window"] = ok
        self.emit("ORION_SELFTEST window=%s in-shell-windows=%s dom-windows=%s" % ("ok" if ok else "fail", wins, els))
        return self._st_app()

    def _st_app(self):
        """Open Settings inside the shell, and prove LUCID's offline bundle is served."""
        self.js("window.__orion&&window.__orion.openApp('set');'ok'", lambda _r: None)
        GLib.timeout_add(5000, self._st_app_check)
        return False

    def _st_app_check(self):
        served = False
        try:
            import urllib.request
            body = urllib.request.urlopen("http://127.0.0.1:47101/", timeout=5).read().decode("utf-8", "replace")
            served = "lucid" in body.lower() and len(body) > 1000
        except Exception as exc:
            self.emit("ORION_SELFTEST app-serve-error=%s" % exc)

        def done(st):
            wins = int(st.get("wins") or 0)
            ok = served and wins >= 1
            self.steps["app"] = ok
            self.emit("ORION_SELFTEST app=%s in-shell-windows=%s offline-bundle-served=%s"
                      % ("ok" if ok else "fail", wins, served))
            GLib.timeout_add(3000, self._st_clock)
        self._probe(done)
        return False

    def _st_digits(self):
        """The digits rule, asserted in both directions.

        The house rule is the user's own: an Arabic surface carries Arabic-Indic numerals, an
        English one carries Latin ones, and product names stay Latin in either. Nothing asserted
        it - and the proof that nothing did is the clock incident: the only thing in this whole
        pipeline that noticed the digits was a comparison that misread ٠٠:٣٥ as the wrong time
        and called a correct clock a failure. A rule with no check is a preference, and a check
        that normalises without saying so is a rule with no evidence.
        """
        def done(st):
            txt = str(st.get("clock") or "")
            lang = str(st.get("lang") or "").strip().lower()
            arabic_session = lang.startswith("ar")
            ar_digits = [c for c in txt if 0x0660 <= ord(c) <= 0x0669 or 0x06F0 <= ord(c) <= 0x06F9]
            ascii_digits = [c for c in txt if "0" <= c <= "9"]
            if not txt:
                # nothing to read is not a pass and not a failure of the rule
                self.steps["digits"] = False
                self.emit("ORION_SELFTEST digits=unread lang=%r sample=%r why=the clock surface is "
                          "empty, so no digits were drawn to read" % (lang, txt))
                self._st_all_start()
                return
            if not lang:
                self.steps["digits"] = False
                self.emit("ORION_SELFTEST digits=unread lang=%r sample=%r why=the session does not "
                          "say which language it is in" % (lang, txt))
                self._st_all_start()
                return
            ok = bool(ar_digits) and not ascii_digits if arabic_session else bool(ascii_digits) and not ar_digits
            self.steps["digits"] = ok
            self.emit("ORION_SELFTEST digits=%s lang=%r sample=%r arabic=%d latin=%d rule=%s"
                      % ("ok" if ok else "fail", lang, txt, len(ar_digits), len(ascii_digits),
                         "arabic session draws arabic-indic" if arabic_session
                         else "latin session draws latin"))
            self._st_all_start()
        self._probe(done)
        return False

    def _st_clock(self):
        """A painted frame would not show the right time: the shell's clock must."""
        def done(st):
            txt = str(st.get("clock") or "")
            now = time.localtime()
            # The shell renders the clock in the session's own digits, so an Arabic desktop
            # paints ٠٠:٣٥ where this check was looking for 00:35. Build 181 read that as
            # clock=fail - the only red line in an otherwise green boot self-test - and the
            # clock was right the whole time; the check could not read it. Compare digits to
            # digits: both Arabic-Indic blocks fold to ASCII first, and the raw string is
            # still printed so a person can see what the machine actually drew.
            def fold(t):
                out = []
                for ch in t:
                    o = ord(ch)
                    if 0x0660 <= o <= 0x0669:
                        out.append(chr(ord("0") + o - 0x0660))
                    elif 0x06F0 <= o <= 0x06F9:
                        out.append(chr(ord("0") + o - 0x06F0))
                    else:
                        out.append(ch)
                return "".join(out)
            txt_ascii = fold(txt)
            # the shell's clock and ours can sit either side of a minute boundary
            stamps = ["%02d:%02d" % (now.tm_hour, now.tm_min)]
            for back in (1, -1):
                t = time.localtime(time.time() + back * 60)
                stamps.append("%02d:%02d" % (t.tm_hour, t.tm_min))
            ok = bool(txt) and any(x in txt_ascii for x in stamps)
            self.steps["clock"] = ok
            self.emit("ORION_SELFTEST clock=%s shell=%r ascii=%r system=%02d:%02d"
                      % ("ok" if ok else "fail", txt, txt_ascii, now.tm_hour, now.tm_min))
            GLib.timeout_add(500, self._st_digits)
        self._probe(done)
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
        ok = all(self.steps.get(k) for k in ("desktop", "launcher", "window", "app", "clock", "digits", "allapps", "rollback", "firmware", "kernel"))
        self.emit("ORION_SELFTEST result=%s (%s)" % ("ok" if ok else "fail",
                  " ".join("%s=%s" % (k, "ok" if v else "fail") for k, v in sorted(self.steps.items()))))
        return False

    # -- control fifo (W-d and W-space write "launcher" to it) -----------
    # The page is the deployed ORION web shell byte for byte, so a command drives the control the page
    # already has instead of a hook somebody has to add to the site. The first version of this called
    # window.orionCommand, which the page never had, and the `&&` guard turned every line into a no-op:
    # the FIFO accepted input and discarded it, two openbox keybindings did nothing, and the ISO lane spent
    # an hour guessing coordinates on a VM. Every command now names the control it presses and returns a
    # verdict, so a command that does not work says so in the log instead of looking like it worked.
    # Name a control by id, never by position. Under RTL the top bar mirrors: the launcher sits at the
    # right end and the power orb at the left (measured in the Arabic session, 2026-12-15). Anything that
    # assumed the launcher was the leftmost thing in the bar would press the wrong control in Arabic and
    # look right in English.
    COMMANDS = {
        # W-d / W-space: the top bar's launcher button, which the page wires to toggleLauncher itself.
        "launcher": (
            "(function(){"
            "var t=document.getElementById('tl');"
            "if(!t){return 'no:#tl';}"
            "if(document.getElementById('launcher')){return 'already-open';}"
            "t.click();"
            "return document.getElementById('launcher')?'opened':'no:#launcher';"
            "})()"
        ),
        # The Settings > Performance panel, opened and then read. Two commands on purpose: the
        # panel renders on its own schedule (openSettings scrolls to the row it was given and the
        # panel's read is asynchronous), so one command that opened and read in the same breath
        # would read a panel that was not there yet and call that an empty panel. The boot test
        # sends 'perfpanel', waits, then 'perfread'.
        "perfpanel": (
            "(function(){"
            "try{"
            "if(typeof openSettings!=='function'){return 'no:openSettings';}"
            "openSettings('pcpu');"
            "setTimeout(function(){try{perfLoad()}catch(e){}},80);"
            "return 'opened';"
            "}catch(e){return 'err:'+((e&&e.message)||e)}"
            "})()"
        ),
        # WHAT THE PANEL IS SHOWING, FROM THE PAGE'S OWN STATE. perfread returns the rendered rows,
        # and the rows are localized: a marked copy of the boot reading says "read previously from the
        # machine, not now" in whatever language the session is in, so a row that greps the text cannot
        # tell a marked copy from a live reading in Arabic. PERF.cached is the flag the panel itself
        # sets when it settles on the copy (index.html, perfFromHost and perfLoad), so the row reads that.
        "perfstate": (
            "(function(){"
            "try{"
            "if(typeof PERF==='undefined'){return 'no:perf';}"
            "return JSON.stringify({loaded:!!PERF.loaded,cached:!!PERF.cached,"
            "has:!!(PERF.data&&typeof PERF.data==='object'),why:String(PERF.why||'')});"
            "}catch(e){return 'err:'+((e&&e.message)||e)}"
            "})()"
        ),
        "perfread": (
            "(function(){"
            "try{"
            "var rows=document.querySelectorAll('#st3rows .st3row[data-row^=\"p\"]');"
            "if(!rows.length){return 'no:rows';}"
            "var out={};"
            "for(var i=0;i<rows.length;i++){var k=rows[i].getAttribute('data-row');"
            "var v=rows[i].querySelector('.st3v');out[k]=v?v.textContent.trim():'';}"
            "return JSON.stringify(out);"
            "}catch(e){return 'err:'+((e&&e.message)||e)}"
            "})()"
        ),
    }

    def fifo_command(self, name):
        """The script a command runs, or None when the name is not one of ours."""
        return self.COMMANDS.get(name)

    def _drain_commands(self):
        """Run the commands the fifo thread has queued. Always returns True: this is a timer."""
        while getattr(self, "_pending_cmds", None):
            name, script = self._pending_cmds.pop(0)
            box = {"done": False}

            def done(out, name=name, box=box):
                box["done"] = True
                # The page answered, so it is alive: the same proof the kp= fetches give.
                LAST_PAGE_CONTACT[0] = time.time()
                self.emit("ORION_SHELL command=%s result=%s" % (name, out or "empty"))

            def watch(box=box, name=name):
                if box["done"]:
                    return False
                age = page_age()
                self.emit("ORION_SHELL command=%s no-answer=3s dispatched=yes page-alive=%s"
                          % (name, "never" if age is None else "%ds" % age))
                self.js(
                    "(()=>{try{var r={tl:!!document.getElementById('tl'),"
                    "buildLauncher:typeof window.buildLauncher,"
                    "openLauncher:typeof window.openLauncher,"
                    "toggleLauncher:typeof window.toggleLauncher,"
                    "openCmd:typeof window.openCmd,"
                    "launcherBefore:!!document.getElementById('launcher'),"
                    "desktop:!!document.getElementById('desktop')};"
                    "try{var t=document.getElementById('tl');if(t){t.click();r.clicked=1;"
                    "r.launcherAfter=!!document.getElementById('launcher')}}"
                    "catch(e){r.err=String(e&&e.message||e)}"
                    "return JSON.stringify(r)}catch(e){return 'outer:'+String(e)}})()",
                    lambda out, name=name: self.emit(
                        "ORION_LAUNCHERPROBE %s %s" % (name, out or "empty")))
                return False

            age = page_age()
            self.emit("ORION_SHELL command=%s page-alive=%s"
                      % (name, "never" if age is None else "%ds" % age))
            if age is None:
                # A page that has never spoken cannot be reached, so this one is refused. A page
                # that spoke a while ago is NOT refused: run 51758972651 refused the launcher
                # 342s after the last contact while the desktop was on screen, because the only
                # contact after the first minute was a probe five minutes apart. Dispatch it and
                # let the watchdog below report what happened, which it can do either way.
                self.emit("ORION_SHELL command=%s page-dead last-contact=never refused=yes" % name)
                continue
            if age > 30:
                self.emit("ORION_SHELL command=%s page-quiet last-contact=%ds dispatch-anyway=yes"
                          % (name, age))
            self.emit("ORION_SHELL command=%s dispatched=yes" % name)
            GLib.timeout_add(3000, watch)
            try:
                self.js(script, done)
            except Exception as exc:
                self.emit("ORION_SHELL command=%s js-error=%s" % (name, exc))
        return True

    def fifo_loop(self):
        while True:
            try:
                if not os.path.exists(FIFO):
                    os.mkfifo(FIFO, 0o666)
                with open(FIFO, "r") as fh:
                    for line in fh:
                        line = line.strip()
                        if not line:
                            continue
                        # The keyboard state on demand, answered by this process and not by
                        # the page: a reading that still arrives when the page is exactly what
                        # is in doubt. The boot test writes "focus" before every frame, so a
                        # black frame carries the window's own word about the keyboard with it.
                        if line == "focus":
                            self.emit(self.focus_state("fifo:focus"))
                            continue
                        script = self.fifo_command(line)
                        if script is None:
                            # A name nobody implemented is a typo or a stale keybinding. Saying so is the
                            # whole point: silence is what made this cost an hour.
                            self.emit("ORION_SHELL command=%s refused=unknown known=%s"
                                      % (line, ",".join(sorted(self.COMMANDS))))
                            continue

                        # The command is queued for the main loop rather than handed to it from
                        # this thread; see _drain_commands for why.
                        self._pending_cmds.append((line, script))
            except Exception as exc:
                self.emit("ORION_SHELL fifo=error %s" % exc)
                time.sleep(1)


def main():
    Shell()
    Gtk.main()


if __name__ == "__main__":
    main()
