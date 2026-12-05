#!/usr/bin/env python3
"""Serve the bundled DATUM apps on localhost, one port per app (so absolute paths work)."""
import functools, http.server, json, os, threading

BASE = "/usr/share/orion/apps"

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
        d = os.path.join(BASE, a["id"])
        if not a.get("ok") or not os.path.isdir(d):
            continue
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
