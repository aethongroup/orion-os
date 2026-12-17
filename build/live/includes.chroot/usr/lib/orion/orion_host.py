#!/usr/bin/env python3
"""ORION host bridge: serves the shell from disk and gives it the real filesystem.

Run on the installed system (or in the live session):
    python3 orion-host.py --www /opt/orion/www --port 8770

The shell talks to it over 127.0.0.1 only:
    GET  /api/health              -> {"orion_host":1,"root":"/"}
    GET  /api/power              -> {"orion_host":1,"present":true,"level":37,"charging":false}
    GET  /api/net                -> {"orion_host":1,"online":true,"kind":"wifi","iface":"wlan0"}
    GET  /api/perm               -> {"orion_host":1,"decisions":[{origin,kind,decision,at}]}
    GET  /api/apps               -> {"apps":[{id,exec,...}]}   the registry this image ships
    GET  /api/programs/issues    -> programs the launcher was told about and cannot show
    POST /api/apps  {"cmd":"launch","app":"<id>"}   -> {"ok":true,"app":"<id>"}
    POST /api/browse {"url":"https://..."}          -> {"ok":true,"url":"...","pid":N}
Anything else is served as a static file from --www (the ORION shell tree).

/api/browse is the one route that exists for the browser window. A page inside the shell
cannot start a program, so when the browser wants a URL in the image's own Chromium it asks
here and this host starts it. The URL is the only thing accepted: no path, no program id, no
arguments, and only http and https, so this route cannot be turned into a way to open a file
or to run something of the caller's choosing. A caller that gets anything but {"ok":true}
opens the URL as a tab instead, which is why a refusal is a plain answer and never a crash.

The filesystem API is here and it is scoped, and both halves of that were once wrong.
/api/fs/list, /api/fs/read and /api/open used to answer for any path under / with no token
and no limit: a whole-filesystem read, and through xdg-open a whole-filesystem open, that
any page or any local process could use. They are still needed - the image claims that a
file opened from Files lands in gdebi, and the boot test proves it through these routes -
so they answer only for a token from /api/session, and only inside the roots that token
carries (the person's home, the samples the image ships, removable media). Nothing outside
those roots is listed, read or opened, with or without a token.

What this does not do yet: tell one app on this machine from another. Every token carries
the same roots because the shell is the only caller, and a local process can mint one for
itself. The scope is the protection today; per-app roots arrive with the app that needs
them, and the launcher below is the shape to copy, because it already refuses anything
that is not a program this image ships.
"""
import argparse, json, mimetypes, os, secrets, shutil, subprocess, sys, time, urllib.parse

try:
    import orion_permissions
except Exception:  # the record is the shell's; a host without it still serves the tree
    orion_permissions = None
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


# What a token from /api/session may reach. The shell's Files app opens a document and
# hands it to the system, so it needs the person's home and the samples the image ships;
# removable media is there because a photograph on a card is a file a person expects to
# open. Everything else on the machine is outside this list and stays outside it.
SCOPE_ROOTS = ("~/", "/usr/share/orion/samples", "/media", "/run/media")
SESSIONS = {}
SESSION_TTL = 12 * 3600


def scope_roots():
    out = []
    for r in SCOPE_ROOTS:
        p = os.path.realpath(os.path.expanduser(r))
        if p not in out:
            out.append(p)
    return out


def mint_session():
    """A token for this shell, and the roots it carries. Not per app yet: see the docstring."""
    tok = secrets.token_hex(16)
    SESSIONS[tok] = {"roots": scope_roots(), "at": time.time()}
    return tok


def in_scope(token, path):
    """The real path, when the token covers it. None when it does not, and None is a refusal."""
    row = SESSIONS.get(token or "")
    if not row:
        return None
    if time.time() - row["at"] > SESSION_TTL:
        SESSIONS.pop(token, None)
        return None
    real = os.path.realpath(path or "")
    for root in row["roots"]:
        if real == root or real.startswith(root.rstrip("/") + "/"):
            return real
    return None


def listing(path):
    """One directory, as the Files app draws it. Only ever called for a scoped path."""
    real = path
    if not real or not os.path.isdir(real):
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
    """Start a program the image ships, detached from this server.

    Returns (pid, "") when it started, or (0, why) when it did not. The pid is the
    one the caller asked for, so a check can name that exact process instead of
    looking for it by name afterwards.
    """
    env = dict(os.environ)
    env.setdefault("DISPLAY", ":0")
    try:
        p = subprocess.Popen(argv, env=env, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as exc:
        return 0, str(exc)
    return p.pid, ""


# What /api/browse will hand to a browser. Only the web: a scheme that opens a local file
# (file:), runs script in this page's origin (javascript:), or asks the desktop to do
# something else (mailto:, x-scheme-handler/...) is not what a browser window means by a URL,
# and /api/open already exists for a file with a token and a scope in front of it.
BROWSE_SCHEMES = ("http://", "https://")
BROWSE_MAX = 2048
# The browser this image ships, by registry id first and by the binary's own name second, so a
# renamed entry still opens in Chromium instead of falling back to whatever PATH finds first.
BROWSER_IDS = ("chromium", "browser", "orion-browser")
BROWSER_BINS = ("chromium", "chromium-browser")


def browse_target(url):
    """The URL to hand the browser, or (None, why). Never a path, never a shell string."""
    if not isinstance(url, str):
        return None, "url must be a string"
    u = url.strip()
    if not u:
        return None, "url is empty"
    if len(u) > BROWSE_MAX:
        return None, "url is longer than %d characters" % BROWSE_MAX
    if not u.lower().startswith(BROWSE_SCHEMES):
        return None, "only http and https"
    if any(c.isspace() or ord(c) < 0x20 or ord(c) == 0x7f for c in u):
        return None, "url has whitespace or control characters"
    # argv is a list, so there is no shell to inject into; this is about the browser, which
    # reads a leading dash as an option of its own.
    if u.startswith("-"):
        return None, "url starts with a dash"
    return u, ""


def browser_exec():
    """The browser binary this image ships, or "" when there is none."""
    for row in registry():
        if str(row.get("id") or "") in BROWSER_IDS:
            exe = resolved(row)
            if exe:
                return exe
    for name in BROWSER_BINS:
        exe = shutil.which(name)
        if exe:
            return exe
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

        What each code means, so nobody has to derive it again:
          400  the body was not json, cmd was not "launch", or the id was empty,
               had a slash in it, or began with a dot
          404  no registry entry has that id ("not a program this image ships"),
               or the entry is there but its exec is not on disk ("not on disk")
          500  the program resolved but would not start
          200  it started; the body carries the pid of that process

        Both missing cases are 404 on purpose. The page reads only r.ok and r.status,
        nothing branches on which code came back, and this file already shipped that
        way. The 15 Dec /api/apps patch answers 409 for the not-on-disk case; that is
        the shape of a test harness, not this image's answer, so do not apply it over
        this file.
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
        pid, err = start_program(argv)
        if err:
            return self._json(500, {"error": err})
        return self._json(200, {"ok": True, "app": aid, "pid": pid})

    def _browse(self):
        """Open one URL in the image's own browser.

        The browser window asks here because a page cannot start a program. Answers are the
        browser's own contract: 200 with ok:true when a process started, and a plain refusal
        with ok:false otherwise, because the page falls back to a tab on anything but ok:true
        and a refusal that threw would lose the reason it fell back.

          400  the body was not json, or the url is not a http/https URL (see browse_target)
          503  this image has no browser on disk
          500  the browser resolved but would not start
        """
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self._json(400, {"ok": False, "error": "bad json"})
        target, why = browse_target(body.get("url"))
        if target is None:
            return self._json(400, {"ok": False, "error": why})
        exe = browser_exec()
        if not exe:
            return self._json(503, {"ok": False, "error": "no browser on this image"})
        pid, err = start_program([exe, target])
        if err:
            return self._json(500, {"ok": False, "error": err})
        return self._json(200, {"ok": True, "url": target, "pid": pid})

    def _token(self, q=None):
        tok = self.headers.get("X-Orion-Token") or ""
        if not tok and q:
            tok = (q.get("t") or [""])[0]
        return tok

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/api/health":
            # orion_host is what both callers test for: the launcher reads Number(orion_host)
            # === 1 and the browser window reads orion_host || present. `ok` is carried beside
            # them because the browser's own browse answer is read as j.ok, and one shape for
            # both answers is one thing to get wrong instead of two.
            return self._json(200, {"ok": True, "orion_host": 1, "root": FS_ROOT})
        if u.path == "/api/firstboot":
            # The bar's half of the first boot reads this: how many programs are left and
            # what the installer is doing, so the count stays visible after the card is
            # closed. It takes no path, so it cannot be pointed at anything else, and it
            # answers with the installer's own state file - the same numbers the setup card
            # shows, nothing more. The filesystem routes need a token because they answer
            # for any path inside a granted root; this answers for one file the machine
            # wrote itself, and /var/lib/orion is deliberately outside every token's scope.
            # Nothing in progress is not an error. A live session has no state file at all,
            # and answering 404 there made the bar's poll indistinguishable in the log from a
            # route that is missing - which is the one thing this line has to be able to say.
            # So: no file means an empty state and 200. A bug in here must not be swallowed
            # into a quiet answer either, which is why the read and the parse are caught
            # separately and neither catches everything.
            try:
                with open("/var/lib/orion/firstboot.json", "rb") as f:
                    raw = f.read(MAX_READ)
            except OSError:
                return self._json(200, {})
            try:
                return self._json(200, json.loads(raw.decode("utf-8", "replace") or "{}"))
            except ValueError:
                return self._json(200, {"phase": "", "unreadable": True})
        if u.path == "/api/power":
            # The bar's battery. The page cannot read a battery in WebKit, and a number the
            # page made up would be the one thing a battery indicator must never be.
            return self._json(200, power_state())
        if u.path == "/api/session":
            # The token the filesystem routes need. It carries its own roots, so a caller
            # cannot widen it by asking, and the answer says what it covers rather than
            # leaving the caller to assume the whole disk.
            return self._json(200, {"orion_host": 1, "token": mint_session(), "roots": scope_roots()})
        if u.path == "/api/fs/list":
            tok = self._token(q)
            real = in_scope(tok, q.get("path", ["~"])[0])
            if real is None:
                return self._json(403, {"error": "outside this token's scope"})
            r = listing(real)
            return self._json(200, r) if r else self._json(404, {"error": "not a directory"})
        if u.path == "/api/fs/read":
            tok = self._token(q)
            real = in_scope(tok, q.get("path", [""])[0])
            if real is None:
                return self._json(403, {"error": "outside this token's scope"})
            if not os.path.isfile(real):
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
        if u.path == "/api/perm":
            # What the shell has been told it may do, from the record the shell itself writes:
            # granted, refused, and - by being absent - never asked. A screen that reads this
            # shows the answer the person gave rather than what the page remembers asking.
            rows = orion_permissions.state() if orion_permissions else []
            kinds = sorted(orion_permissions.KINDS) if orion_permissions else []
            return self._json(200, {"orion_host": 1, "decisions": rows, "kinds": kinds})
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
        if path == "/api/browse":
            return self._browse()
        if path == "/api/open":
            return self._open()
        return self._json(404, {"error": "not found"})

    def _open(self):
        """Hand one file to whatever the system says opens it.

        Only a file inside the token's roots, and the token is read from the header or the
        body: this is the route that starts gdebi or Wine on a path, so a path outside the
        scope is refused before anything is started.
        """
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return self._json(400, {"error": "bad json"})
        tok = self._token() or str(body.get("t") or "")
        real = in_scope(tok, body.get("path", ""))
        if real is None:
            return self._json(403, {"error": "outside this token's scope"})
        if not os.path.exists(real):
            return self._json(404, {"error": "no such file"})
        # xdg-open honours mimeapps.list, so .deb -> gdebi and .exe -> wine come from the system config
        opener = shutil.which("xdg-open")
        if not opener:
            return self._json(500, {"error": "xdg-open missing"})
        env = dict(os.environ)
        env.setdefault("DISPLAY", ":0")
        try:
            proc = subprocess.Popen([opener, real], env=env, stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL, start_new_session=True)
        except OSError as exc:
            return self._json(500, {"error": str(exc)})
        handler = os.path.basename(opener)
        try:
            q = subprocess.run(["xdg-mime", "query", "default",
                                mimetypes.guess_type(real)[0] or "application/octet-stream"],
                               capture_output=True, text=True, timeout=5)
            if q.stdout.strip():
                handler = q.stdout.strip()
        except Exception:
            pass
        return self._json(200, {"ok": True, "handler": handler, "pid": proc.pid})


def selftest():
    """Prove the surface: the routes that should answer do, and the filesystem ones are gone.

    A check that cannot fail proves nothing, so this one is run against the file before the
    routes were removed as well; there it reports the three filesystem answers as failures.
    """
    import tempfile, threading
    import urllib.error
    import urllib.request

    global WWW, FS_ROOT
    www = tempfile.mkdtemp(prefix="orion-host-selftest-")
    with open(os.path.join(www, "index.html"), "w") as fh:
        fh.write("<html>orion</html>")
    was = (WWW, FS_ROOT)
    WWW, FS_ROOT = www, "/"
    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d" % port

    def ask(path, method="GET", body=None):
        req = urllib.request.Request(base + path, method=method, data=body)
        if body:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.getcode(), r.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()
        except Exception as exc:  # noqa: BLE001 - a connection failure is a failure to report
            return 0, str(exc).encode()

    fails = []
    checks = [0]
    try:
        code, body = ask("/api/health")
        checks[0] += 1
        if code != 200 or b'"ok": true' not in body or b"orion_host" not in body:
            fails.append("/api/health does not answer ok:true with orion_host: %s %r" % (code, body[:90]))
        for path, want in (("/api/health", b"orion_host"), ("/api/power", b"orion_host"),
                           ("/api/net", b"orion_host"), ("/api/perm", b"decisions"),
                           ("/api/apps", b"apps")):
            code, body = ask(path)
            checks[0] += 1
            if code != 200 or want not in body:
                fails.append("%s answered %s without %s" % (path, code, want.decode()))
        # the filesystem routes exist for the feature the image claims, and only for a token,
        # and only inside that token's roots
        for path in ("/api/fs/list?path=/etc", "/api/fs/read?path=/etc/hostname"):
            code, body = ask(path)
            checks[0] += 1
            if code != 403:
                fails.append("a filesystem route answered %s without a token: %s" % (code, path))
        code, body = ask("/api/open", "POST", b'{"path":"/etc/hostname"}')
        checks[0] += 1
        if code != 403:
            fails.append("the open route answered %s without a token" % code)

        code, body = ask("/api/session")
        checks[0] += 1
        try:
            tok = json.loads(body.decode())["token"]
        except Exception:
            tok = ""
        if code != 200 or not tok:
            fails.append("/api/session gave no token (%s)" % code)

        home = os.path.expanduser("~")
        code, body = ask("/api/fs/list?path=%s&t=%s" % (urllib.parse.quote(home), tok))
        checks[0] += 1
        if code != 200:
            fails.append("a token could not list the person's own home: %s" % code)
        code, body = ask("/api/fs/list?path=/etc&t=%s" % tok)
        checks[0] += 1
        if code != 403:
            fails.append("a token listed /etc: %s" % code)
        code, body = ask("/api/fs/read?path=/etc/hostname&t=%s" % tok)
        checks[0] += 1
        if code != 403:
            fails.append("a token read /etc/hostname: %s" % code)
        code, body = ask("/api/open", "POST",
                         ('{"path":"/etc/hostname","t":"%s"}' % tok).encode())
        checks[0] += 1
        if code != 403:
            fails.append("a token opened /etc/hostname: %s" % code)
        code, body = ask("/api/fs/list?path=/etc&t=not-a-token")
        checks[0] += 1
        if code != 403:
            fails.append("a made-up token listed /etc: %s" % code)
        code, body = ask("/api/nothing-here")
        checks[0] += 1
        if code != 404 or b"orion_host" in body:
            fails.append("a route that does not exist answered %s: %r" % (code, body[:80]))
        # /api/browse is the browser window's route: the URL must arrive at the browser as one
        # argument, and the route must refuse everything that is not a web URL. A stub browser on
        # PATH is what makes the first half checkable on a machine that has no Chromium.
        stubdir = tempfile.mkdtemp(prefix="orion-host-browser-")
        seen = os.path.join(stubdir, "argv.txt")
        stub = os.path.join(stubdir, "chromium")
        with open(stub, "w") as fh:
            fh.write("#!/bin/sh\nprintf '%s\\n' \"$@\" > " + seen + "\n")
        os.chmod(stub, 0o755)
        was_path = os.environ.get("PATH", "")
        os.environ["PATH"] = stubdir + os.pathsep + was_path
        try:
            code, body = ask("/api/browse", "POST", b'{"url":"https://example.com/a?b=1&c=2"}')
            checks[0] += 1
            if code != 200 or b'"ok": true' not in body:
                fails.append("/api/browse did not open a web url: %s %r" % (code, body[:120]))
            got = ""
            for _ in range(40):
                try:
                    with open(seen) as fh:
                        got = fh.read().strip()
                except OSError:
                    got = ""
                if got:
                    break
                time.sleep(0.05)
            checks[0] += 1
            if got != "https://example.com/a?b=1&c=2":
                fails.append("/api/browse handed the browser %r, not the one url" % got)
            for bad in ('{"url":"file:///etc/passwd"}', '{"url":"javascript:alert(1)"}',
                        '{"url":"mailto:a@b.c"}', '{"url":""}', '{"url":"-new-tab"}', '{}'):
                code, body = ask("/api/browse", "POST", bad.encode())
                checks[0] += 1
                if code != 400 or b'"ok": false' not in body:
                    fails.append("/api/browse accepted %s: %s %r" % (bad, code, body[:90]))
        finally:
            os.environ["PATH"] = was_path
        # and a machine with no browser refuses in words instead of crashing the answer
        os.environ["PATH"] = os.path.join(stubdir, "empty-path")
        try:
            code, body = ask("/api/browse", "POST", b'{"url":"https://example.com/"}')
            checks[0] += 1
            if code != 503 or b'"ok": false' not in body:
                fails.append("/api/browse with no browser answered %s %r" % (code, body[:90]))
        finally:
            os.environ["PATH"] = was_path
        code, body = ask("/")
        checks[0] += 1
        if code != 200 or b"orion" not in body:
            fails.append("the shell itself did not serve: %s" % code)
    finally:
        srv.shutdown()
        WWW, FS_ROOT = was
    for f in fails:
        print("orion_host --selftest: FAIL - " + f)
    print("orion_host --selftest: " + ("FAIL" if fails else "ok") + " (%d checks)" % checks[0])
    return 1 if fails else 0


def main():
    global WWW, FS_ROOT
    ap = argparse.ArgumentParser()
    ap.add_argument("--www", default=WWW)
    ap.add_argument("--fs-root", default=FS_ROOT)
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--selftest", action="store_true",
                    help="prove the route surface in a temporary server and exit")
    a = ap.parse_args()
    if a.selftest:
        sys.exit(selftest())
    WWW, FS_ROOT = os.path.realpath(a.www), os.path.realpath(a.fs_root)
    srv = ThreadingHTTPServer((a.host, a.port), H)
    print("orion-host on http://%s:%d www=%s root=%s" % (a.host, a.port, WWW, FS_ROOT), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
