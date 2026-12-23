#!/usr/bin/env python3
"""Save a running QEMU machine to a file, through the monitor socket this proof already holds.

The proof pays for the same boot on every run: twenty-two minutes to build the ISO, then the whole
of Debian's userspace and ORBIT's desktop again before Android is even started. Run 51247736168
spent 2700s inside that step and never reached the install. A saved machine turns the second job's
first minute into a measurement instead of a boot.

This is QEMU's own migration-to-a-file, which needs the same QEMU binary and the same device
arguments on the way back in; the restore side is `-incoming "exec:gunzip -c FILE"`, so nothing
here invents a format. It says what it wrote and how big it is, and a save that did not complete
is a failure with QEMU's own words, not an empty file that looks like a state.
"""
import os
import socket
import sys
import time


def hmp(sock_path, command, wait=0.2, read_for=1.0):
    """Send one monitor command and return what the monitor said."""
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    # A monitor that says nothing must not hold the proof for thirty seconds per question: the
    # read window is the one this call asked for, never longer.
    s.settimeout(max(0.5, min(2.0, read_for)))
    s.connect(sock_path)
    time.sleep(wait)
    try:
        s.recv(65536)
    except Exception:
        pass
    s.sendall((command + "\n").encode())
    out = b""
    deadline = time.time() + read_for
    while time.time() < deadline:
        try:
            chunk = s.recv(65536)
        except socket.timeout:
            break
        if not chunk:
            break
        out += chunk
        if b"(qemu)" in chunk:
            break
    s.close()
    return out.decode("utf-8", "replace")


def save(sock_path, out_path):
    if os.path.exists(out_path):
        os.unlink(out_path)
    said = hmp(sock_path, 'migrate "exec:gzip -1 > %s"' % out_path, read_for=1.0)
    # The monitor says "Migration failed: ..." as well as "error", and the first version of this
    # check only knew the second word - so a refusal went on to be read as a completed migration
    # that wrote no file. Every refusal word is named here, and the answer is the monitor's own.
    refused = [w for w in ("error", "failed", "not permitted", "invalid", "unknown") if w in said.lower()]
    if refused:
        return 1, "the monitor refused the migration (%s): %s" % (refused[0], " ".join(said.split())[:300])
    deadline = time.time() + 900
    last = ""
    while time.time() < deadline:
        status = hmp(sock_path, "info migrate", read_for=1.0)
        flat = " ".join(status.split())
        if flat:
            last = flat
        low = flat.lower()
        if "status: completed" in low or "completed" in low:
            size = os.path.getsize(out_path) if os.path.exists(out_path) else 0
            if size == 0:
                return 1, "the migration reported completed and wrote no file"
            return 0, "saved %s (%d bytes)" % (out_path, size)
        if "status: failed" in low or "status: cancelled" in low:
            return 1, "the migration did not complete: %s" % flat[:300]
        time.sleep(2)
    return 1, "the migration did not finish within 900s: %s" % (last[:300] or "the monitor said nothing")


def main(argv):
    if len(argv) != 4 or argv[1] != "save":
        sys.stderr.write("usage: vm-state.py save <monitor-socket> <out-file>\n")
        return 2
    rc, said = save(argv[2], argv[3])
    sys.stdout.write("%s\n" % said)
    return rc


if __name__ == "__main__":
    sys.exit(main(sys.argv))
