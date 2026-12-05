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
    time.sleep(0.4)
    try:
        s.recv(65536)
    except Exception:
        pass
    s.sendall(("screendump %s\n" % out_path).encode())
    time.sleep(1.5)
    try:
        resp = s.recv(65536).decode(errors="ignore")
    except Exception:
        resp = ""
    s.close()
    for _ in range(10):
        if os.path.exists(out_path) and os.path.getsize(out_path) > 1000:
            print("shot -> %s (%d bytes) %s" % (out_path, os.path.getsize(out_path), resp.strip()[:120]))
            return
        time.sleep(0.5)
    raise SystemExit("screendump produced no file: %s" % resp.strip()[:200])


if __name__ == "__main__":
    shot(sys.argv[1], sys.argv[2])
