#!/usr/bin/env python3
"""Send a key to the guest through the QEMU monitor socket."""
import os, socket, sys, time

sock_path, key = sys.argv[1], sys.argv[2]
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
count = int(sys.argv[3]) if len(sys.argv) > 3 else 2
for _ in range(count):
    s.sendall(("sendkey %s\n" % key).encode())
    time.sleep(0.4)
try:
    print(s.recv(65536).decode(errors="ignore").strip()[:120])
except Exception:
    pass
s.close()
