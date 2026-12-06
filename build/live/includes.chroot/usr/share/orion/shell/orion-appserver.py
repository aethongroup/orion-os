#!/usr/bin/env python3
"""Serve the bundled DATUM apps on localhost, one port per app (so absolute paths work)."""
import functools, http.server, json, os, threading

BASE = "/usr/share/orion/apps"
SERVE = os.environ.get("ORION_SERVE", "/tmp/orion-apps")

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

def main():
    try:
        apps = json.load(open(os.path.join(BASE, "apps.json")))
    except Exception:
        return
    servers = []
    for a in apps:
        img = os.path.join(BASE, a["id"])
        if not a.get("ok") or not os.path.isdir(img):
            continue
        # each app is served through /tmp/orion-apps/<id>, a pointer the version store moves
        os.makedirs(SERVE, exist_ok=True)
        d = os.path.join(SERVE, a["id"])
        if not os.path.islink(d):
            try:
                os.symlink(img, d)
            except OSError:
                pass
        h = functools.partial(Quiet, directory=d)
        try:
            srv = http.server.ThreadingHTTPServer(("127.0.0.1", int(a["port"])), h)
        except OSError:
            continue
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        servers.append(srv)
    threading.Event().wait()

if __name__ == "__main__":
    main()
