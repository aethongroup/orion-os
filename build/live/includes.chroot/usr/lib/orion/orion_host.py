#!/usr/bin/env python3
"""ORION host bridge: serves the shell from disk and gives it the real filesystem.

Run on the installed system (or in the live session):
    python3 orion-host.py --www /opt/orion/www --port 8770

The shell talks to it over 127.0.0.1 only:
    GET  /api/health              -> {"orion_host":1,"root":"/"}
    GET  /api/power              -> {"orion_host":1,"present":true,"level":37,"charging":false}
    GET  /api/net                -> {"orion_host":1,"online":true,"kind":"wifi","iface":"wlan0"}
    GET  /api/fs/list?path=/home  -> {"path":..,"entries":[{name,type,size,mtime,ext}]}
    GET  /api/fs/read?path=..     -> file bytes (text, capped)
    POST /api/open  {"path":..}   -> {"ok":true,"handler":"gdebi"}  (xdg-open, so mimeapps.list decides)
Anything else is served as a static file from --www (the ORION shell tree).
"""
import argparse, json, mimetypes, os, shutil, subprocess, sys, urllib.parse
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

WWW = "/opt/orion/www"
FS_ROOT = "/"
MAX_READ = 4 * 1024 * 1024
APPS_D = "/usr/share/orion/apps.d"
TOOLS_D = "/usr/share/orion/tools.d"


def safe(path):
    """Resolve a client path inside FS_ROOT, or None."""
    if not path:
        path = FS_ROOT
    p = os.path.realpath(os.path.join(FS_ROOT, path.lstrip("/")))
    root = os.path.realpath(FS_ROOT)
    if p != root and not p.startswith(root.rstrip("/") + "/"):
        return None
    return p


def registry():
    """Every program the image ships: the desktop ones, then the tools.

    apps.d is what the launcher reads; tools.d is the command-line half, kept so the
    machine can say what it ships without the launcher growing a tile that runs a bare
    command and shows nothing.
    """
    out = []
    for folder in (APPS_D, TOOLS_D):
        try:
            names = sorted(os.listdir(folder))
        except OSError:
            continue
        for name in names:
            if not name.endswith(".json"):
                continue
            try:
                with open(os.path.join(folder, name), encoding="utf-8") as fh:
                    row = json.load(fh)
            except (OSError, ValueError):
                continue
            if isinstance(row, dict) and row.get("id") and row.get("exec"):
                row["where"] = "apps.d" if folder == APPS_D else "tools.d"
                out.append(row)
    return out


def resolved(row):
    """The path this entry will actually run, or "" when there is nothing there."""
    exe = (row.get("exec") or "").strip()
    if not exe:
        return ""
    if not exe.startswith("/"):
        exe = shutil.which(exe) or ""
    return exe if exe and os.path.exists(exe) else ""


def issues():
    """Every entry the launcher was told about that it cannot show, and why.

    The launcher skips an entry whose exec is not a file, and a skip with no sentence is
    indistinguishable to a person from a program that was never installed. So the reason
    is collected here, in one place, and served at /api/programs/issues: the shell says
    it on screen, and anything else that wants to list what is broken can read the same
    answer instead of guessing from an empty tile.
    """
    out = []
    for folder in (APPS_D, TOOLS_D):
        try:
            names = sorted(os.listdir(folder))
        except OSError:
            continue
        for name in names:
            if not name.endswith(".json"):
                continue
            path = os.path.join(folder, name)
            try:
                with open(path, encoding="utf-8") as fh:
                    row = json.load(fh)
            except OSError as exc:
                out.append({"id": name[:-5], "file": path, "exec": "",
                            "why": "the entry cannot be read (%s)" % exc.__class__.__name__})
                continue
            except ValueError:
                out.append({"id": name[:-5], "file": path, "exec": "",
                            "why": "the entry is not valid JSON"})
                continue
            if not isinstance(row, dict) or not row.get("id"):
                out.append({"id": name[:-5], "file": path, "exec": "",
                            "why": "the entry has no id"})
                continue
            if not resolved(row):
                out.append({"id": row["id"],
                            "name_en": row.get("name_en") or row["id"],
                            "name_ar": row.get("name_ar") or row.get("name_en") or row["id"],
                            "file": path, "exec": (row.get("exec") or ""),
                            "why": "runs from %s, which is not on disk" % ((row.get("exec") or "(nothing)"),)})
    return out


def start_program(argv):
    """Start a program the image ships, detached from this server."""
    env = dict(os.environ)
    env.setdefault("DISPLAY", ":0")
    try:
        subprocess.Popen(argv, env=env, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as exc:
        return str(exc)
    return ""


POWER_DIR = "/sys/class/power_supply"
NET_DIR = "/sys/class/net"


def _read(path):
    try:
        with open(path) as fh:
            return fh.read().strip()
    except OSError:
        return ""


def power_state():
    """What this machine's own battery says, or that it has none.

    Read from /sys/class/power_supply, which is the source upower reads. A desktop has no
    BAT* entry, and that is `present: false` - not a level of 100 and not an error: the bar
    says the platform did not report a level rather than drawing a full battery.

    `level` is capacity in percent, an integer, because that is what the kernel reports and
    rounding it here would invent a digit. `status` is the kernel's own word.
    """
    out = {"orion_host": 1, "present": False, "level": None, "charging": None,
           "status": "", "name": ""}
    try:
        names = sorted(os.listdir(POWER_DIR))
    except OSError:
        return out
    for name in names:
        base = os.path.join(POWER_DIR, name)
        if _read(os.path.join(base, "type")) != "Battery":
            continue
        cap = _read(os.path.join(base, "capacity"))
        try:
            level = int(cap)
        except ValueError:
            continue
        status = _read(os.path.join(base, "status"))
        out.update(present=True, level=level, charging=(status == "Charging"),
                   status=status, name=name)
        break
    return out


def net_state():
    """Whether this machine has a link, and which kind, from /sys/class/net.

    `kind` is only ever what the kernel's own layout says: a wireless directory means
    wireless, a wwan/ppp/rmnet name means a modem. Anything else is ethernet. When no
    interface is up the answer is `online: false` with the state of the first real
    interface kept in `operstate`, so the bar can say offline rather than guess.
    """
    out = {"orion_host": 1, "online": False, "kind": "unknown", "iface": "", "operstate": ""}
    try:
        names = sorted(os.listdir(NET_DIR))
    except OSError:
        return out
    first = ""
    for name in names:
        if name == "lo":
            continue
        # /sys/class/net holds a plain file named bonding_masters beside the interfaces, and a
        # file is not a link: reading its operstate gives nothing and naming it in `iface` would
        # put a name on screen that no interface has.
        if not os.path.isdir(os.path.join(NET_DIR, name)):
            continue
        state = _read(os.path.join(NET_DIR, name, "operstate"))
        if not first:
            first = name
            out.update(iface=name, operstate=state)
        if state != "up":
            continue
        if name.startswith(("wwan", "ppp", "rmnet")):
            kind = "cellular"
        elif os.path.isdir(os.path.join(NET_DIR, name, "wireless")) or \
                os.path.exists(os.path.join(NET_DIR, name, "phy80211")):
            kind = "wifi"
        else:
            kind = "ethernet"
        out.update(online=True, kind=kind, iface=name, operstate=state)
        return out
    return out


def listing(path):
    real = safe(path)
    if real is None or not os.path.isdir(real):
        return None
    out = []
    try:
        with os.scandir(real) as it:
            for e in it:
                try:
                    st = e.stat(follow_symlinks=False)
                except OSError:
                    continue
                name = e.name
                if name.startswith("."):
                    continue
                out.append({
                    "name": name,
                    "type": "dir" if e.is_dir(follow_symlinks=False) else "file",
                    "size": 0 if e.is_dir(follow_symlinks=False) else st.st_size,
                    "mtime": int(st.st_mtime),
                    "ext": os.path.splitext(name)[1].lower().lstrip("."),
                })
    except OSError:
        return None
    out.sort(key=lambda r: (r["type"] != "dir", r["name"].lower()))
    return {"path": path, "entries": out}


class H(BaseHTTPRequestHandler):
    server_version = "orion-host/1"

    def log_message(self, fmt, *a):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % a))

    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def _launch(self):
        """Run a program this image ships, asked for by its registry id.

        The page sends the id it is showing and nothing else: no path, no arguments.
        The id is resolved here against the registry the build wrote, so a page cannot
        name a program of its own or a file of its own. An entry that names a document
        gets that document, and only when it is a file that exists.
        """
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self._json(400, {"error": "bad json"})
        if str(body.get("cmd") or "") != "launch":
            return self._json(400, {"error": "unknown command"})
        aid = str(body.get("app") or "").strip()
        if not aid or "/" in aid or aid.startswith("."):
            return self._json(400, {"error": "bad id"})
        row = None
        for r in registry():
            if r.get("id") == aid:
                row = r
                break
        if row is None:
            return self._json(404, {"error": "not a program this image ships"})
        exe = resolved(row)
        if not exe:
            return self._json(404, {"error": "not on disk"})
        argv = [exe]
        doc = str(row.get("opens") or "").strip()
        if doc:
            real = safe(doc)
            if real and os.path.isfile(real):
                argv.append(real)
        err = start_program(argv)
        if err:
            return self._json(500, {"error": err})
        return self._json(200, {"ok": True, "app": aid})

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/api/health":
            return self._json(200, {"orion_host": 1, "root": FS_ROOT})
        if u.path == "/api/power":
            # The bar's battery. The page cannot read a battery in WebKit, and a number the
            # page made up would be the one thing a battery indicator must never be.
            return self._json(200, power_state())
        if u.path == "/api/net":
            # The bar's link. Same rule: what this machine says, or that it says nothing.
            return self._json(200, net_state())
        if u.path == "/api/apps":
            # What this image ships, one small file per program, written by the build.
            # The desktop asks here rather than reading the disk from the page, so a
            # tile, a launcher search and a host launch all read the same list, and a
            # program that is installed but unlisted becomes a bug with a name.
            return self._json(200, {"apps": registry()})
        if u.path == "/api/programs/issues":
            # What the launcher was told about and cannot show, with the reason for each.
            # A program that is listed but missing is the one failure a person cannot see
            # for themselves, so the machine answers it in words rather than a gap.
            rows = issues()
            return self._json(200, {"count": len(rows), "issues": rows})
        if u.path == "/api/fs/list":
            r = listing(q.get("path", [FS_ROOT])[0])
            return self._json(200, r) if r else self._json(404, {"error": "not a directory"})
        if u.path == "/api/fs/read":
            real = safe(q.get("path", [""])[0])
            if not real or not os.path.isfile(real):
                return self._json(404, {"error": "not a file"})
            if os.path.getsize(real) > MAX_READ:
                return self._json(413, {"error": "too large"})
            with open(real, "rb") as f:
                data = f.read()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(real)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        # static shell
        rel = u.path.lstrip("/") or "index.html"
        target = os.path.realpath(os.path.join(WWW, rel))
        if not target.startswith(os.path.realpath(WWW)):
            return self._json(403, {"error": "outside www"})
        if os.path.isdir(target):
            target = os.path.join(target, "index.html")
        if not os.path.isfile(target):
            return self._json(404, {"error": "not found"})
        ctype = mimetypes.guess_type(target)[0] or "application/octet-stream"
        with open(target, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        if path == "/api/apps":
            return self._launch()
        if path != "/api/open":
            return self._json(404, {"error": "not found"})
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self._json(400, {"error": "bad json"})
        real = safe(body.get("path", ""))
        if not real or not os.path.exists(real):
            return self._json(404, {"error": "no such file"})
        # xdg-open honours mimeapps.list, so .deb -> gdebi and .exe -> wine come from the system config
        opener = shutil.which("xdg-open")
        if not opener:
            return self._json(500, {"error": "xdg-open missing"})
        env = dict(os.environ)
        env.setdefault("DISPLAY", ":0")
        try:
            p = subprocess.Popen([opener, real], env=env, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, start_new_session=True)
        except OSError as e:
            return self._json(500, {"error": str(e)})
        handler = os.path.basename(opener)
        try:
            q = subprocess.run(["xdg-mime", "query", "default", mimetypes.guess_type(real)[0] or "application/octet-stream"],
                               capture_output=True, text=True, timeout=5)
            if q.stdout.strip():
                handler = q.stdout.strip()
        except Exception:
            pass
        return self._json(200, {"ok": True, "handler": handler, "pid": p.pid})


def main():
    global WWW, FS_ROOT
    ap = argparse.ArgumentParser()
    ap.add_argument("--www", default=WWW)
    ap.add_argument("--fs-root", default=FS_ROOT)
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--host", default="127.0.0.1")
    a = ap.parse_args()
    WWW, FS_ROOT = os.path.realpath(a.www), os.path.realpath(a.fs_root)
    srv = ThreadingHTTPServer((a.host, a.port), H)
    print("orion-host on http://%s:%d www=%s root=%s" % (a.host, a.port, WWW, FS_ROOT), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
