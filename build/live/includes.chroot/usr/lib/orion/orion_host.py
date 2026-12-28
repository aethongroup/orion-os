#!/usr/bin/env python3
"""ORION host bridge: serves the shell from disk and gives it the real filesystem.

Run on the installed system (or in the live session):
    python3 orion-host.py --www /opt/orion/www --port 8770

The shell talks to it over 127.0.0.1 only:
    GET  /api/health              -> {"orion_host":1,"root":"/"}
    GET  /api/power              -> {"orion_host":1,"present":true,"level":37,"charging":false}
    GET  /api/net                -> {"orion_host":1,"online":true,"kind":"wifi","iface":"wlan0"}
    GET  /api/perf               -> {"orion_host":1,"present":true,"data":{...}}
                                    the performance profile as orion-perf last wrote it,
                                    or present:false with the reason it could not be read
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

A token is minted on a unix socket, not on the HTTP port, and the host answers only a process
it started itself for that app (or root, which can read the disk anyway). The kernel supplies
the peer's pid, so a caller cannot claim another app's identity, and the pid has to match the
start time recorded at launch, so a reused pid does not inherit a dead app's credential. Each
token carries the roots that app was granted, and the grant is the person's answer, recorded in
/var/lib/orion/grants.json: until they answer, an app reaches only the samples the image ships
for it to open. Nothing outside a token's roots is listed, read or opened, with or without one.

What this still does not do: tell one *process of the same app* from another. A program the host
started for Files can mint Files' token as many times as it likes, and anything it hands that
token to can use it until it expires. That is the same trust a person gives a program they
opened, and the next step past it - a token bound to a single file and a single action - is not
built.
"""
import argparse, json, mimetypes, os, re, secrets, shutil, socket, struct, subprocess, sys, threading, time, urllib.parse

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


# ---------------------------------------------------------------- who is asking --
# A token that any local process can mint for itself is a scope in name only: the scope says what
# a token may reach, not who is holding it. So a token is minted on a unix socket, not on the HTTP
# port, and the host answers only a process it started itself (or root, which can do anything
# anyway). The kernel supplies the peer's pid - the caller cannot claim it - and the pid has to be
# one this host launched for that app, with the start time it had then, so a reused pid does not
# inherit a dead app's credential.
SOCK_ENV = "ORION_HOST_SOCK"
# where a launched program's own output goes, so a window that never appears has a reason on disk
APP_LOG_DIR = os.environ.get("ORION_APP_LOG_DIR") or os.path.join(
    os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "orion", "apps")
LAUNCHED = {}          # pid -> (app id, process start time, when it was launched)
GRANT_FILE = os.environ.get("ORION_GRANTS", "/var/lib/orion/grants.json")

# What each app may reach, before the person has said anything about it. The Files program asks
# once, shows what it is asking for, and the answer is written where this host reads it: the
# grant is the person's, and the host is what enforces it.
APP_ROOTS = {
    "files": ("~/", "/usr/share/orion/samples", "/media", "/run/media"),
}
# Until the person answers, an app reaches only what the image ships for it to open. A program
# that asks and is refused can say so; a program that is quietly given the home directory because
# nobody was asked yet is the failure this whole section exists to stop.
APP_ROOTS_UNASKED = {
    "files": ("/usr/share/orion/samples",),
}


def socket_path():
    return os.environ.get(SOCK_ENV) or os.path.join(
        os.environ.get("XDG_RUNTIME_DIR") or ("/run/user/%d" % os.getuid()),
        "orion-host.sock")


def grants():
    try:
        with open(GRANT_FILE, encoding="utf-8") as fh:
            rows = json.load(fh)
        return rows if isinstance(rows, dict) else {}
    except (OSError, ValueError):
        return {}


def granted_roots(app):
    """(roots, asked) for an app: what the person granted, or what it gets until they do."""
    row = grants().get(app) or {}
    if row.get("answer") == "yes" and row.get("roots"):
        out = []
        for r in row["roots"]:
            p = os.path.realpath(os.path.expanduser(r))
            if p not in out:
                out.append(p)
        return out, True
    return [os.path.realpath(os.path.expanduser(r)) for r in APP_ROOTS_UNASKED.get(app, ())], False


def record_grant(app, answer, roots):
    rows = grants()
    rows[app] = {"answer": "yes" if answer == "yes" else "no",
                 "roots": [r for r in (roots or [])] if answer == "yes" else [],
                 "at": time.time()}
    try:
        os.makedirs(os.path.dirname(GRANT_FILE), exist_ok=True)
        tmp = GRANT_FILE + ".new"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(rows, fh, indent=1, sort_keys=True)
        os.replace(tmp, GRANT_FILE)
    except OSError:
        return False
    return True


def proc_start(pid):
    """When this pid started, from the kernel. Used so a reused pid is not a credential."""
    try:
        with open("/proc/%d/stat" % pid) as fh:
            return int(fh.read().rsplit(")", 1)[1].split()[19])
    except (OSError, ValueError, IndexError):
        return None


def remember_launch(pid, app):
    LAUNCHED[pid] = (app, proc_start(pid), time.time())


def launched_for(pid, app):
    """True when this host started pid for app, and it is still that process."""
    row = LAUNCHED.get(pid)
    if not row or row[0] != app:
        return False
    return row[1] is not None and proc_start(pid) == row[1]


def mint_session(app="shell"):
    """A token for one app, carrying only the roots that app was granted."""
    roots, asked = granted_roots(app)
    tok = secrets.token_hex(16)
    SESSIONS[tok] = {"roots": roots, "at": time.time(), "app": app, "asked": asked}
    return tok, roots, asked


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


def start_program(argv, app=""):
    """Start a program the image ships, detached from this server.

    Returns (pid, "") when it started, or (0, why) when it did not. The pid is the
    one the caller asked for, so a check can name that exact process instead of
    looking for it by name afterwards.

    The pid is also recorded here, with the app id, because this is the only moment the host
    knows which process is which app: it is the launch. The minting socket checks against this
    table, so a program started any other way has no claim on the app's files and says so.
    """
    env = dict(os.environ)
    env.setdefault("DISPLAY", ":0")
    # The app's own name in its environment, so a program can ask for the right token without
    # guessing what it is; the credential itself is never in the environment, where any process
    # running as this user could read it out of /proc.
    if app:
        env["ORION_APP_ID"] = app
        env["ORION_HOST_SOCK"] = socket_path()
    # The program's own words go to a file rather than to /dev/null. A program that starts and never
    # draws a window is the case this is for: run 50655420689 launched Files (pid 2467) and wmctrl
    # never listed it, and there was nowhere to read why, because this line threw its output away.
    log = None
    if app:
        name = "%s.log" % re.sub(r"[^A-Za-z0-9_.-]", "_", app)
        for where in (APP_LOG_DIR, "/tmp/orion-apps"):
            try:
                os.makedirs(where, exist_ok=True)
                log = open(os.path.join(where, name), "ab")
                break
            except OSError:
                log = None
        # Never /dev/null for an app: run 50668150371 launched Files (pid 2484, still running), it drew
        # no window, and there was no file to read because the first choice of directory did not exist
        # and the fallback did not exist either. A program that fails has to leave its reason on disk.
    try:
        p = subprocess.Popen(argv, env=env, stdout=log or subprocess.DEVNULL,
                             stderr=log or subprocess.DEVNULL, start_new_session=True)
    except OSError as exc:
        return 0, str(exc)
    finally:
        if log is not None:
            log.close()
    if app:
        remember_launch(p.pid, app)
    return p.pid, ""


def _socket_answer(conn):
    """One request, one answer, then hang up. The peer is the kernel's word, not the caller's."""
    try:
        conn.settimeout(10)
        raw = b""
        while b"\n" not in raw and len(raw) < 8192:
            chunk = conn.recv(4096)
            if not chunk:
                break
            raw += chunk
        try:
            msg = json.loads(raw.split(b"\n", 1)[0].decode("utf-8", "replace") or "{}")
        except ValueError:
            return {"ok": False, "error": "bad json"}
        try:
            pid, uid, _gid = struct.unpack("3i", conn.getsockopt(
                socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i")))
        except OSError as exc:
            return {"ok": False, "error": "cannot read the peer: %s" % exc}
        app = str(msg.get("app") or "")
        if not app:
            return {"ok": False, "error": "no app named"}
        # root may ask for any app: root can read the disk directly, so refusing it would be
        # theatre. Everyone else has to be a process this host started for that app.
        if uid != 0 and not launched_for(pid, app):
            return {"ok": False, "app": app, "pid": pid, "uid": uid,
                    "error": "this process was not started by the host for %r, so it has no claim "
                             "on that app's files" % app}
        if msg.get("cmd") == "grant":
            ok = record_grant(app, str(msg.get("answer") or "no"), msg.get("roots") or [])
            roots, asked = granted_roots(app)
            return {"ok": ok, "app": app, "roots": roots, "asked": asked}
        tok, roots, asked = mint_session(app)
        return {"ok": True, "app": app, "token": tok, "roots": roots, "asked": asked}
    except Exception as exc:  # noqa: BLE001 - an answer, never a traceback into the caller
        return {"ok": False, "error": str(exc)}


def start_socket():
    """Listen on the minting socket. Called by the shell and by a standalone host."""
    path = socket_path()
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        try:
            os.unlink(path)
        except OSError:
            pass
        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.bind(path)
        # the person's own session only: this is the socket that hands out credentials
        os.chmod(path, 0o600)
        srv.listen(8)
    except OSError as exc:
        print("orion-host: cannot listen on %s: %s" % (path, exc), file=sys.stderr, flush=True)
        return ""

    def loop():
        while True:
            try:
                conn, _ = srv.accept()
            except OSError:
                return
            def answer(c=conn):
                # one request, one answer, then the connection goes: the answer is written before
                # the close, or the caller sees an empty reply and cannot tell a refusal from a
                # host that never spoke
                try:
                    c.sendall((json.dumps(_socket_answer(c)) + "\n").encode())
                except OSError:
                    pass
                finally:
                    try:
                        c.close()
                    except OSError:
                        pass

            threading.Thread(target=answer, daemon=True).start()

    threading.Thread(target=loop, daemon=True).start()
    return path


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
# What orion-performance.service writes at boot: orion-perf's own report, the same JSON it
# prints. The shell's Settings > Performance panel reads it through this route. The path is a
# variable so a gate can point it at a fixture instead of the machine.
PERF_JSON = os.environ.get("ORION_PERF_JSON") or "/run/orion/performance.json"


def _read(path):
    try:
        with open(path) as fh:
            return fh.read().strip()
    except OSError:
        return ""


BACKLIGHT_DIR = "/sys/class/backlight"


def _run(argv, timeout=2):
    """Run one of the tools below and say what it said.

    Every caller names its argv, so nothing here ever goes through a shell: the page cannot
    put a string into a command, because there is no string to put it into.
    """
    try:
        p = subprocess.run(argv, capture_output=True, timeout=timeout, text=True)
    except (OSError, subprocess.SubprocessError) as exc:
        return 127, "", str(exc)
    return p.returncode, (p.stdout or "").strip(), (p.stderr or "").strip()


def parse_level(value, low=0, high=100):
    """A number a page sent, as an integer inside a range, or None.

    The panel sends a slider value. A float, a string, a negative number and 1000 all arrive
    here, and every one of them that is not an integer in range is refused rather than clamped:
    a clamped 1000 would look like the page had asked for 100, which it did not.
    """
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, float):
        if value != int(value):
            return None
        value = int(value)
    if not isinstance(value, int):
        if isinstance(value, str) and re.fullmatch(r"-?\d+", value.strip()):
            value = int(value.strip())
        else:
            return None
    if value < low or value > high:
        return None
    return value


def set_sound_level(percent):
    """Set the default sink's volume with whichever mixer answered the read."""
    if shutil.which("wpctl"):
        rc, so, se = _run(["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", "%d%%" % percent])
        if rc == 0:
            return "wpctl", ""
        err = se
    else:
        err = ""
    if shutil.which("pactl"):
        rc, so, se = _run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", "%d%%" % percent])
        if rc == 0:
            return "pactl", ""
        err = err or se
    if shutil.which("amixer"):
        rc, so, se = _run(["amixer", "-q", "sset", "Master", "%d%%" % percent])
        if rc == 0:
            return "amixer", ""
        err = err or se
    return "", (err or "no mixer tool answered (looked for wpctl, pactl, amixer)")


def set_brightness_level(percent):
    """Set the backlight, if this machine has one this process may write."""
    try:
        names = sorted(os.listdir(BACKLIGHT_DIR))
    except OSError:
        return "", "this machine has no backlight"
    for name in names:
        base = os.path.join(BACKLIGHT_DIR, name)
        top = _read(os.path.join(base, "max_brightness"))
        try:
            top = int(top)
        except (TypeError, ValueError):
            continue
        if top <= 0:
            continue
        raw = int(round(percent * top / 100.0))
        try:
            with open(os.path.join(base, "brightness"), "w") as fh:
                fh.write(str(raw))
            return name, ""
        except OSError as exc:
            return "", "the backlight is not writable by this user (%s)" % exc.strerror
    return "", "no backlight device answered"


def parse_amixer_percent(text):
    """`amixer sget Master` -> (percent, muted) or (None, None).

    The line looks like `Front Left: Playback 42 [65%] [-16.00dB] [on]`. The percent is the
    only number in brackets with a % in it, and the switch is the last bracketed word.
    """
    m = re.search(r"\[(\d+)%\]", text or "")
    if not m:
        return None, None
    muted = "[off]" in (text or "")
    return int(m.group(1)), muted


def parse_pactl_volume(text):
    """`pactl get-sink-volume @DEFAULT_SINK@` -> percent or None.

    `Volume: front-left: 32768 /  50% / -18.06 dB,   front-right: ...` - the first `NN%`.
    """
    m = re.search(r"(\d+)%", text or "")
    return int(m.group(1)) if m else None


def parse_wpctl_volume(text):
    """`wpctl get-volume @DEFAULT_AUDIO_SINK@` -> (percent, muted).

    `Volume: 0.42` and `Volume: 0.42 [MUTED]` - a fraction, so the percent is rounded here
    and the answer says it was rounded rather than pretending the tool gave an integer.
    """
    m = re.search(r"Volume:\s*([0-9.]+)", text or "")
    if not m:
        return None, None
    try:
        return int(round(float(m.group(1)) * 100)), "[MUTED]" in (text or "")
    except ValueError:
        return None, None


def sound_state():
    """What the machine's mixer says, and which tool said it.

    The page's volume slider wrote a number in the page's own storage and called it volume.
    This reads the mixer instead, and names the tool in the answer so a row can say which one
    answered - and says `none` when no mixer tool is installed, which is a fact about the
    machine, not a volume of zero.
    """
    out = {"orion_host": 1, "source": "none", "volume": None, "muted": None,
           "sink": "", "sinks": [], "error": ""}
    if shutil.which("wpctl"):
        rc, so, se = _run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"])
        vol, muted = parse_wpctl_volume(so)
        if rc == 0 and vol is not None:
            out.update(source="wpctl", volume=vol, muted=bool(muted))
    if out["volume"] is None and shutil.which("pactl"):
        rc, so, se = _run(["pactl", "get-sink-volume", "@DEFAULT_SINK@"])
        vol = parse_pactl_volume(so)
        if rc == 0 and vol is not None:
            out.update(source="pactl", volume=vol, muted=("[MUTED]" in so))
        rc, so, se = _run(["pactl", "get-default-sink"])
        if rc == 0 and so:
            out["sink"] = so.splitlines()[0].strip()
        rc, so, se = _run(["pactl", "-f", "json", "list", "sinks"])
        if rc == 0 and so:
            try:
                out["sinks"] = [{"name": s.get("name", ""), "description": s.get("description", ""),
                                 "muted": bool(s.get("mute")), "state": s.get("state", "")}
                                for s in (json.loads(so) or [])][:16]
            except ValueError:
                pass
    if out["volume"] is None and shutil.which("amixer"):
        rc, so, se = _run(["amixer", "sget", "Master"])
        vol, muted = parse_amixer_percent(so)
        if rc == 0 and vol is not None:
            out.update(source="amixer", volume=vol, muted=bool(muted))
    if out["volume"] is None:
        out["error"] = "no mixer tool answered (looked for wpctl, pactl, amixer)"
    return out


def parse_brightness(raw, top):
    """raw/max as a percent, or None. Kept separate so the arithmetic can be tested."""
    try:
        raw, top = int(raw), int(top)
    except (TypeError, ValueError):
        return None
    if top <= 0:
        return None
    return int(round(raw * 100.0 / top))


def brightness_state():
    """The backlight the kernel reports, or that this machine has none.

    A desktop VM has no /sys/class/backlight entry, and that is `present: false` rather than a
    brightness of zero - the same rule as the battery.
    """
    out = {"orion_host": 1, "present": False, "percent": None, "device": ""}
    try:
        names = sorted(os.listdir(BACKLIGHT_DIR))
    except OSError:
        return out
    for name in names:
        base = os.path.join(BACKLIGHT_DIR, name)
        pct = parse_brightness(_read(os.path.join(base, "brightness")),
                               _read(os.path.join(base, "max_brightness")))
        if pct is None:
            continue
        out.update(present=True, percent=pct, device=name)
        break
    return out


def parse_lsblk(text):
    """`lsblk -J` -> a list of the disks and partitions a person would recognise."""
    try:
        data = json.loads(text or "{}")
    except ValueError:
        return []
    rows = []
    for dev in (data.get("blockdevices") or [])[:24]:
        rows.append({"name": dev.get("name", ""), "size": dev.get("size", ""),
                     "type": dev.get("type", ""), "fstype": dev.get("fstype") or "",
                     "mountpoint": dev.get("mountpoint") or ""})
    return rows


def disks_state():
    """What the machine has mounted, from the system's own listing tool."""
    out = {"orion_host": 1, "source": "none", "devices": [], "error": ""}
    if shutil.which("lsblk"):
        rc, so, se = _run(["lsblk", "-J", "-o", "NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT"], timeout=3)
        if rc == 0:
            out.update(source="lsblk", devices=parse_lsblk(so))
    if not out["devices"]:
        out["error"] = "no listing tool answered (looked for lsblk)"
    return out


def network_state():
    """The interfaces and, when NetworkManager is there, the networks it can see."""
    out = {"orion_host": 1, "source": "none", "interfaces": [], "wifi": [], "error": ""}
    try:
        for name in sorted(os.listdir("/sys/class/net")):
            base = os.path.join("/sys/class/net", name)
            # loopback and the kernel's own pseudo-interfaces are not things a person picks
            # from: `bonding_masters` is a control file and `erspan0` exists on every kernel.
            # A device entry is what a real card has, and it is the same test the desktop uses.
            if name == "lo" or not os.path.exists(os.path.join(base, "device")):
                continue
            out["interfaces"].append({"name": name,
                                      "up": _read(os.path.join(base, "operstate")) == "up",
                                      "mac": _read(os.path.join(base, "address"))})
        out["source"] = "sysfs"
    except OSError:
        pass
    if shutil.which("nmcli"):
        rc, so, se = _run(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL", "dev", "wifi"], timeout=6)
        if rc == 0:
            for line in so.splitlines()[:24]:
                parts = line.split(":")
                if len(parts) >= 3:
                    out["wifi"].append({"active": parts[0] == "yes", "ssid": parts[1],
                                        "signal": parts[2]})
            out["source"] = "sysfs+nmcli"
    return out


def firmware_mode(efi_present):
    """`uefi` or `legacy`, from whether the firmware's filesystem is there."""
    return "uefi" if efi_present else "legacy"


def parse_secure_boot(raw):
    """The SecureBoot EFI variable -> True/False/None.

    The file is four attribute bytes then one value byte: 1 is on, 0 is off. Anything shorter
    than five bytes is not a SecureBoot variable and answers None rather than a guess.
    """
    try:
        raw = bytes(raw)
    except TypeError:
        return None
    return bool(raw[4]) if len(raw) >= 5 else None


def firmware_state():
    """How this machine booted, from the firmware's own filesystem.

    The About panel's boot requirement had no figure beside it in a browser, and it said so:
    a page cannot read the firmware. The host can. UEFI is /sys/firmware/efi existing, and
    Secure Boot is SecureBoot-1 in the EFI variables; a machine that booted Legacy BIOS has
    neither, which is a fact rather than an unreadable one.
    """
    out = {"orion_host": 1, "mode": "", "secure_boot": None, "readable": True, "error": ""}
    efi = os.path.isdir("/sys/firmware/efi")
    out["mode"] = firmware_mode(efi)
    if not efi:
        # Secure Boot does not exist without EFI, so on a Legacy boot the honest answer is
        # "not applicable", which is null, not false.
        return out
    var = "/sys/firmware/efi/efivars/SecureBoot-8be4df61-93ca-11d2-aa0d-00e098032b8c"
    try:
        with open(var, "rb") as fh:
            raw = fh.read(8)
        out["secure_boot"] = parse_secure_boot(raw)
    except OSError as exc:
        out["readable"] = False
        out["error"] = "the EFI variables are not readable here (%s)" % (exc.strerror or exc)
    return out



SECURITY_FILE = "/run/orion/security.json"


def _first_line(text):
    """The first non-empty line of a tool's output, cut to a length a row can show."""
    for line in (text or "").splitlines():
        if line.strip():
            return line.strip()[:160]
    return ""


def parse_ufw_status(text):
    """`ufw status` -> True, False, or None when the text does not say which.

    ufw prints "Status: active" or "Status: inactive". Anything else - its root-privilege refusal,
    an empty answer, a version banner - is None: a firewall row that reads an unparseable answer as
    "off" is the same lie as one that reads it as "on", and the page has a third verdict for
    "cannot be read here" that this keeps available.
    """
    for line in (text or "").splitlines():
        low = line.strip().lower()
        if low.startswith("status:"):
            rest = low.split(":", 1)[1].strip()
            if rest.startswith("active"):
                return True
            if rest.startswith("inactive"):
                return False
    return None


def parse_iptables_rules(text):
    """`iptables -S` -> how many rules it lists beyond the default policies.

    A machine whose tables are loaded and empty prints one `-P <chain> <policy>` line per chain and
    nothing else. That is "no rules", which is neither "no firewall" nor "could not read".
    """
    return len([ln for ln in (text or "").splitlines() if ln.strip().startswith("-A ")])


def firewall_state():
    """Whether a firewall is running, from the tool that owns the answer, and which tool it was.

    The Security page has a Firewall row and the host had no route behind it, so on the installed
    system that row could only ever say the host did not answer. This asks the machine in the order
    the image is built for it - ufw, then nft, then iptables - and names the tool, because "active"
    with no source is a claim with no owner. A tool that refuses for want of privilege answers
    "unknown" with its own sentence rather than "inactive": from the page the two look identical and
    only one of them is true.
    """
    out = {"orion_host": 1, "state": "unknown", "source": "none", "detail": "", "error": ""}
    tried = []
    if shutil.which("ufw"):
        tried.append("ufw")
        rc, so, se = _run(["ufw", "status"])
        verdict = parse_ufw_status(so)
        if rc == 0 and verdict is not None:
            return dict(out, source="ufw", state="active" if verdict else "inactive")
        out["detail"] = _first_line(se or so)
    if shutil.which("nft"):
        tried.append("nft")
        rc, so, se = _run(["nft", "list", "ruleset"])
        if rc == 0:
            tables = [ln for ln in so.splitlines() if ln.strip().startswith("table ")]
            return dict(out, source="nft", state="active" if tables else "inactive",
                        detail="%d table(s)" % len(tables) if tables else "")
        out["detail"] = _first_line(se or so)
    if shutil.which("iptables"):
        tried.append("iptables")
        rc, so, se = _run(["iptables", "-S"])
        if rc == 0:
            count = parse_iptables_rules(so)
            return dict(out, source="iptables", state="active" if count else "inactive",
                        detail="%d rule(s)" % count if count else "")
        out["error"] = "iptables could not list the rules here (%s)" % (_first_line(se or so) or "no answer")
    if not out["error"]:
        out["error"] = ("no firewall tool answered (looked for %s)" % ", ".join(tried)) if tried else \
                       "no firewall tool answered (looked for ufw, nft, iptables)"
    return out


def security_state():
    """The Security page's two host rows, in the shape the page reads: `firewall` and `secure_boot`.

    Each is a sentence, because a sentence is what the page prints, and each of the three verdicts
    it can carry is one this can honestly produce: a state with the tool that said it, "not
    applicable" where the machine has no such thing (Secure Boot on a legacy boot), and "cannot be
    read here" with the reason when the machine would not answer.
    """
    rec = None
    try:
        with open(SECURITY_FILE, encoding="utf-8") as fh:
            rec = json.load(fh)
    except (OSError, ValueError):
        rec = None
    if isinstance(rec, dict) and isinstance(rec.get("firewall_state"), dict) \
            and isinstance(rec.get("firmware"), dict):
        # The root oneshot's reading, taken at boot by the only process that can take it. The host
        # runs as the session user, where `iptables -S` answers "Permission denied", so without this
        # the row could only ever say it cannot be read.
        fw, fwinfo = rec["firewall_state"], rec["firmware"]
        taken = "read at boot by orion-security.service"
    else:
        fw, fwinfo = firewall_state(), firmware_state()
        taken = "asked now"
    if fw["state"] in ("active", "inactive"):
        text = "%s (%s%s)" % (fw["state"], fw["source"], ", " + fw["detail"] if fw["detail"] else "")
    else:
        text = "cannot be read here: " + (fw["error"] or "the machine did not answer")
    if fwinfo.get("mode") == "legacy":
        sb = "not applicable (this machine booted legacy BIOS)"
    elif fwinfo.get("secure_boot") is True:
        sb = "on (UEFI)"
    elif fwinfo.get("secure_boot") is False:
        sb = "off (UEFI)"
    else:
        sb = "cannot be read here: " + (fwinfo.get("error") or "the firmware did not answer")
    return {"ok": True, "orion_host": 1, "firewall": text, "secure_boot": sb,
            "firewall_state": fw, "firmware": fwinfo, "taken": taken}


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


PERF_STALE_S = 120


def _perf_age(data):
    """Seconds since the reading says it was taken, or None when it does not say.

    The payload carries the machine's own read_at, written by the machine that took the reading and
    read back on the same machine, so the naive local time in it is this machine's local time. An age
    the reading does not state is None, never 0: a service that stopped rewriting an hour ago and one
    that wrote this second would otherwise look the same, and this panel's whole rule is that it shows
    no number whose origin it cannot state.
    """
    raw = data.get("read_at")
    if not isinstance(raw, str) or len(raw.strip()) < 19:
        return None
    try:
        when = time.mktime(time.strptime(raw.strip()[:19], "%Y-%m-%dT%H:%M:%S"))
    except (ValueError, OverflowError):
        return None
    return max(0, int(time.time() - when))


def perf_state():
    """The performance profile the machine wrote, read fresh on every call.

    The file is read here, per request, and never kept: a cached copy would keep showing a
    governor the machine no longer has, and the panel's whole value is that it says what the
    machine says now. When the file is not there the answer is `present: false` with the reason
    and no numbers - not a zero and not the last reading. `orion-perf report` writes it with
    --write-js for a host that injects the value into the page; this route is for the shell that
    asks over HTTP.
    """
    try:
        with open(PERF_JSON) as fh:
            raw = fh.read(MAX_READ)
    except OSError as exc:
        return {"orion_host": 1, "present": False, "path": PERF_JSON,
                "why": "no %s (%s)" % (PERF_JSON, exc.strerror or exc.__class__.__name__)}
    try:
        data = json.loads(raw)
    except ValueError as exc:
        return {"orion_host": 1, "present": False, "path": PERF_JSON,
                "why": "%s is not JSON (%s)" % (PERF_JSON, exc)}
    if not isinstance(data, dict):
        return {"orion_host": 1, "present": False, "path": PERF_JSON,
                "why": "%s is JSON but not an object" % PERF_JSON}
    age = _perf_age(data)
    return {"orion_host": 1, "present": True, "path": PERF_JSON, "data": data,
            "read_at": data.get("read_at"), "age_s": age,
            "stale": bool(age is not None and age > PERF_STALE_S)}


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
        # A document the caller names, for an "open this file with this program" action - the
        # same thing double-clicking a file does. The path has to be inside what that app may
        # reach, checked here with the app's own grant, because this route starts a program on a
        # path and must not become the unscoped open that was removed. A refused document is a
        # sentence, not a launch that quietly opens the app on nothing.
        asked = str(body.get("doc") or "").strip()
        if asked:
            roots = granted_roots(aid)[0]
            real = os.path.realpath(os.path.expanduser(asked))
            inside = any(real == r or real.startswith(r.rstrip("/") + "/") for r in roots)
            if not inside:
                return self._json(403, {"error": "%s is outside what %s may reach" % (asked, aid),
                                        "roots": roots})
            if not os.path.exists(real):
                return self._json(404, {"error": "no such file: %s" % asked})
            argv += ["--open", real]
        # The app id travels with the launch: it is what makes the pid a credential the minting
        # socket can check, so a program started from the launcher can ask for its own files and a
        # program started some other way cannot ask for its neighbour's.
        pid, err = start_program(argv, aid)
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
        if u.path == "/api/sound":
            # The Settings panel's volume row wrote a number in the page's storage and called
            # it volume. This answers with the mixer's own reading and names the tool that
            # gave it, so a row can show what the system says or say that nothing answered.
            return self._json(200, sound_state())
        if u.path == "/api/firmware":
            # The About panel's boot row: the firmware's own answer instead of "not readable
            # from a page", which was true only of the page.
            return self._json(200, firmware_state())
        if u.path == "/api/security":
            # The Security page's Firewall and Secure Boot rows, which the page has asked for since it
            # shipped and no route answered: on the installed system both rows could only say the host
            # did not answer. The page prints each value as a sentence, so each one names the tool that
            # said it, or says "cannot be read here" with the reason - which is the page's own third
            # verdict, not a failure of the row.
            return self._json(200, security_state())
        if u.path == "/api/brightness":
            return self._json(200, brightness_state())
        if u.path == "/api/disks":
            return self._json(200, disks_state())
        if u.path == "/api/network":
            return self._json(200, network_state())
        if u.path == "/api/power":
            # The bar's battery. The page cannot read a battery in WebKit, and a number the
            # page made up would be the one thing a battery indicator must never be.
            return self._json(200, power_state())
        if u.path == "/api/perf":
            # The Settings > Performance panel. The page cannot read /sys, so the panel used to
            # show "this app build does not report the processor" on the machine that had the
            # numbers all along. This answers with orion-perf's own report, read now.
            return self._json(200, perf_state())
        if u.path == "/api/session":
            # Tokens are minted on the unix socket, not here. Over HTTP this route answered any
            # local process that asked, which made the scope a scope in name only: it said what a
            # token may reach, never who was holding it. A request that arrives here now gets a
            # refusal that names the socket, so an old caller learns where to go instead of
            # silently going quiet.
            return self._json(403, {
                "error": "tokens are minted on the host's unix socket, for the process the host "
                         "started for that app",
                "socket": socket_path()})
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
        if path in ("/api/sound", "/api/brightness"):
            return self._set_level(path)
        return self._json(404, {"error": "not found"})

    def _set_level(self, path):
        """Set the mixer or the backlight from a number the page sent, and answer with the read.

        The answer is the same shape a GET returns, read back after the write, so a row can show
        what the system says now rather than what it asked for. A number out of range is a 400
        with the reason: a slider that sends 1000 and is silently clamped to 100 teaches the page
        the wrong thing about its own range.
        """
        n = int(self.headers.get("Content-Length") or 0)
        if n > 4096:
            return self._json(413, {"error": "too large"})
        try:
            body = json.loads(self.rfile.read(n).decode("utf-8", "replace") or "{}")
        except ValueError:
            return self._json(400, {"error": "not json"})
        if path == "/api/sound":
            want = parse_level(body.get("volume"))
            if want is None:
                return self._json(400, {"error": "volume must be an integer 0-100",
                                        "sent": body.get("volume")})
            tool, err = set_sound_level(want)
            out = sound_state()
            out["wrote"] = tool
            out["error"] = err or out.get("error", "")
            return self._json(200 if tool else 503, out)
        want = parse_level(body.get("percent"))
        if want is None:
            return self._json(400, {"error": "percent must be an integer 0-100",
                                    "sent": body.get("percent")})
        dev, err = set_brightness_level(want)
        out = brightness_state()
        out["wrote"] = dev
        out["error"] = err or ""
        return self._json(200 if dev else 503, out)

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
                           ("/api/apps", b"apps"),
                           # The Security page's two rows. It asked for this route from the day it
                           # shipped and no route answered, so both rows could only say the host did
                           # not answer - on the installed system, permanently. This is the check that
                           # would have said so.
                           ("/api/security", b"\"firewall\"")):
            code, body = ask(path)
            checks[0] += 1
            if code != 200 or want not in body:
                fails.append("%s answered %s without %s" % (path, code, want.decode()))
        code, body = ask("/api/security")
        checks[0] += 1
        if code != 200 or b"\"secure_boot\"" not in body:
            fails.append("/api/security answered %s without a secure_boot row: %r" % (code, body[:120]))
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

        # Over HTTP there is no token any more: any local process could ask for one, which made the
        # scope a scope in name only. The refusal has to name where to go instead.
        code, body = ask("/api/session")
        checks[0] += 1
        if code != 403 or b"socket" not in body:
            fails.append("/api/session minted a token over HTTP: %s %r" % (code, body[:120]))

        # And the socket itself: this process was not started by the host for any app, so it has
        # no claim on one. That refusal is the whole point of the socket, so it is the first check
        # against it - a minting route that answers any caller is the defect this replaced.
        import socket as _sock
        sockpath = os.path.join(tempfile.mkdtemp(prefix="orion-host-sock-"), "host.sock")
        was_env = os.environ.get(SOCK_ENV)
        os.environ[SOCK_ENV] = sockpath
        try:
            got = start_socket()
            checks[0] += 1
            if not got:
                fails.append("the minting socket did not listen at %s" % sockpath)

            def mint(payload):
                c = _sock.socket(_sock.AF_UNIX, _sock.SOCK_STREAM)
                c.settimeout(5)
                try:
                    c.connect(sockpath)
                    c.sendall((json.dumps(payload) + "\n").encode())
                    raw = b""
                    while b"\n" not in raw:
                        chunk = c.recv(4096)
                        if not chunk:
                            break
                        raw += chunk
                    return json.loads(raw.split(b"\n", 1)[0].decode() or "{}")
                except Exception as exc:  # noqa: BLE001 - reported, not raised
                    return {"error": str(exc)}
                finally:
                    c.close()

            ans = mint({"cmd": "session", "app": "files"})
            checks[0] += 1
            if ans.get("ok") or not ans.get("error"):
                fails.append("the socket minted a token for a process the host never started: %r"
                             % (ans,))
            # root is allowed to ask, and the test runner is root: that is how a boot test gets a
            # token without pretending to be the Files program
            tok = ""
            if os.getuid() != 0:
                # not root: the socket refused this process on purpose (that is the check above),
                # so the rest of the surface is measured with a token minted in-process, which is
                # what the host hands a program it launched
                tok = mint_session("files")[0]
            if os.getuid() == 0:
                ans = mint({"cmd": "session", "app": "files"})
                checks[0] += 1
                if not ans.get("ok") or not ans.get("token"):
                    fails.append("root could not mint a token on the socket: %r" % (ans,))
                else:
                    tok = ans["token"]
                    if ans.get("asked") is not False and ans.get("roots") is None:
                        fails.append("a token arrived with no roots and no word about asking: %r" % (ans,))
            # a launch makes the pid a credential: the host starts a sleep for the app "files", and
            # then a *different* process (this one) still cannot claim it
            pid, err = start_program(["/bin/sleep", "5"], "files")
            checks[0] += 1
            if not pid or err:
                fails.append("the host could not start a process to test the launch table: %s" % err)
            checks[0] += 1
            if pid and not launched_for(pid, "files"):
                fails.append("a process the host started for an app was not recognised as that app")
            checks[0] += 1
            if pid and launched_for(pid, "browser"):
                fails.append("a process started for one app was accepted as another")
        finally:
            if was_env is None:
                os.environ.pop(SOCK_ENV, None)
            else:
                os.environ[SOCK_ENV] = was_env

        home = os.path.expanduser("~")
        # Before the person has answered, an app reaches only what the image ships for it to open.
        # The home directory is the thing a grant is for, so it is refused until there is one.
        code, body = ask("/api/fs/list?path=%s&t=%s" % (urllib.parse.quote(home), tok))
        checks[0] += 1
        if code != 403:
            fails.append("a token listed the home directory before the person granted it: %s" % code)
        # and with the grant recorded, the same path answers
        global GRANT_FILE
        was_grants = GRANT_FILE
        GRANT_FILE = os.path.join(tempfile.mkdtemp(prefix="orion-host-grants-"), "grants.json")
        try:
            record_grant("files", "yes", ["~/", "/usr/share/orion/samples"])
            tok2, roots2, asked2 = mint_session("files")
            checks[0] += 1
            if not asked2 or os.path.realpath(home) not in roots2:
                fails.append("a grant was recorded and the token did not carry it: %r" % (roots2,))
            code, body = ask("/api/fs/list?path=%s&t=%s" % (urllib.parse.quote(home), tok2))
            checks[0] += 1
            if code != 200:
                fails.append("a granted home directory could not be listed: %s" % code)
            code, body = ask("/api/fs/list?path=/etc&t=%s" % tok2)
            checks[0] += 1
            if code != 403:
                fails.append("a granted token reached /etc: %s" % code)
        finally:
            GRANT_FILE = was_grants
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
    sock = start_socket()
    if sock:
        print("orion-host minting socket: %s" % sock, flush=True)
    srv = ThreadingHTTPServer((a.host, a.port), H)
    print("orion-host on http://%s:%d www=%s root=%s" % (a.host, a.port, WWW, FS_ROOT), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
