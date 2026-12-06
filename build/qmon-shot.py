#!/usr/bin/env python3
"""Take a framebuffer screenshot from a QEMU monitor socket."""
import os
import socket
import sys
import time


def shot(sock_path, out_path):
    deadline = time.time() + 20
    while not os.path.exists(sock_path):
        if time.time() > deadline:
            raise SystemExit("monitor socket never appeared")
        time.sleep(0.5)
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(15)
    s.connect(sock_path)
    time.sleep(0.15)
    try:
        s.recv(65536)
    except Exception:
        pass
    # The caller reuses one path for every probe. A leftover file from the last
    # shot would satisfy the size check below at once and hand back a stale
    # frame, which is how a test ends up "seeing" a menu that is already gone.
    try:
        os.unlink(out_path)
    except OSError:
        pass
    asked = time.time()
    s.sendall(("screendump %s\n" % out_path).encode())
    # Poll for the file instead of sleeping on it: a shot that costs two seconds
    # is a shot that loses a three-second boot-menu countdown, and the caller
    # needs to press a key the moment it has seen the menu.
    resp = ""
    for _ in range(100):
        if os.path.exists(out_path) and os.path.getsize(out_path) > 1000:
            # QEMU writes the file in one go, but wait until the size stops changing
            size1 = os.path.getsize(out_path)
            time.sleep(0.1)
            if os.path.getsize(out_path) != size1:
                continue
            try:
                s.settimeout(0.05)
                resp = s.recv(65536).decode(errors="ignore")
            except Exception:
                pass
            if os.path.getmtime(out_path) < asked - 1:
                s.close()
                raise SystemExit("stale frame: %s is older than the request" % out_path)
            print("shot -> %s (%d bytes) %s" % (out_path, os.path.getsize(out_path), resp.strip()[:120]))
            s.close()
            return
        time.sleep(0.05)
    try:
        s.settimeout(0.2)
        resp = s.recv(65536).decode(errors="ignore")
    except Exception:
        pass
    s.close()
    raise SystemExit("screendump produced no file: %s" % resp.strip()[:200])


if __name__ == "__main__":
    shot(sys.argv[1], sys.argv[2])
