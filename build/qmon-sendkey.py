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
time.sleep(0.15)
try:
    s.recv(65536)
except Exception:
    pass
KEYS = {' ': 'spc', '.': 'dot', '-': 'minus', '=': 'equal', '/': 'slash',
        '_': 'shift-minus', ':': 'shift-semicolon', ',': 'comma'}

def keys_for(text):
    out = []
    for ch in text:
        if ch in KEYS:
            out.append(KEYS[ch])
        elif ch.isupper():
            out.append('shift-' + ch.lower())
        else:
            out.append(ch)
    return out

if key == 'type':
    seq = keys_for(sys.argv[3])
elif key == 'burst':
    # burst down 4 ret 1 : every key in one connection with no gaps, so a menu
    # with a short auto-boot countdown cannot expire between two of them
    seq = []
    args = sys.argv[3:]
    for i in range(0, len(args) - 1, 2):
        seq.extend([args[i]] * int(args[i + 1]))
else:
    seq = [key] * (int(sys.argv[3]) if len(sys.argv) > 3 else 2)
for k in seq:
    s.sendall(("sendkey %s\n" % k).encode())
    time.sleep(0.12)
try:
    print(s.recv(65536).decode(errors="ignore").strip()[:120])
except Exception:
    pass
s.close()
