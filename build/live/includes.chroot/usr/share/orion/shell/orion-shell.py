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
VERSION = "1.0 (Aurora)"
READY_MARK = "ORION_DESKTOP_READY"

CHROMIUM = [
    "chromium", "--no-first-run", "--no-default-browser-check",
    "--disable-features=Translate,MediaRouter",
    "--user-data-dir=/home/orion/.config/orion-chromium",
]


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
        return CHROMIUM + ["--app=" + app[4:]]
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

    # -- bridge -----------------------------------------------------------
    def on_message(self, _manager, js_value):
        try:
            data = json.loads(js_value.to_string())
        except Exception:
            return
        cmd = data.get("cmd")
        if cmd == "launch":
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
