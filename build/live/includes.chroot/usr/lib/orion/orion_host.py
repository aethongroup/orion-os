#!/usr/bin/env python3
"""ORION host bridge: serves the shell from disk and gives it the real filesystem.

Run on the installed system (or in the live session):
    python3 orion-host.py --www /opt/orion/www --port 8770

The shell talks to it over 127.0.0.1 only:
    GET  /api/health              -> {"orion_host":1,"root":"/"}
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


def safe(path):
    """Resolve a client path inside FS_ROOT, or None."""
    if not path:
        path = FS_ROOT
    p = os.path.realpath(os.path.join(FS_ROOT, path.lstrip("/")))
    root = os.path.realpath(FS_ROOT)
    if p != root and not p.startswith(root.rstrip("/") + "/"):
        return None
    return p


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

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/api/health":
            return self._json(200, {"orion_host": 1, "root": FS_ROOT})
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
        if urllib.parse.urlparse(self.path).path != "/api/open":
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
