#!/usr/bin/env python3
"""Talk to a QEMU serial console over a unix socket: send lines, wait for a marker.

Stateless on purpose: each call connects, sends its commands, waits for the marker
it asked for, and hangs up.

One writer, one log. The chardev that owns the console writes the log (-chardev
socket,...,logfile=FILE, or -serial file:FILE); this script used to append to the
same file from its own offset, so the two writers clobbered each other. Run
48417774327's serial.log had the echo of a command with no result line under it,
and lines that arrived out of order, which made every reading of that file
uncertain rather than just one. The log argument stays because every caller passes
it, and it is what the timeout message points at, but this process no longer
writes to it.
"""
import argparse
import re
import socket
import sys
import time


def connect(path, timeout):
    end = time.time() + timeout
    while time.time() < end:
        try:
            s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            s.connect(path)
            return s
        except OSError:
            time.sleep(0.5)
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sock')
    ap.add_argument('log')
    ap.add_argument('--send', action='append', default=[])
    ap.add_argument('--wait', default=None)
    ap.add_argument('--until', default=None,
                    help='wait for this text before sending anything')
    ap.add_argument('--timeout', type=int, default=180)
    ap.add_argument('--connect-timeout', type=int, default=60)
    ap.add_argument('--settle', type=float, default=0.4)
    # A whole 800-byte command line written in one call overruns the guest's
    # emulated UART: run 447c5a9 arrived at the installed system with bytes
    # changed inside a base64 payload ("sys\u00b3temctl" where "systemctl"
    # belonged), so the script that ran was not the script that was sent.
    # Send it in small pieces with a pause, the way a person types.
    ap.add_argument('--pace', type=int, default=32, help='bytes per write when sending')
    ap.add_argument('--pace-delay', type=float, default=0.01,
                    help='seconds between writes when sending')
    a = ap.parse_args()

    # A wait that the command text itself contains is satisfied by the echo of that
    # command, whether or not anything ran. Run 48417774327's live() waited for
    # "ORIONLIVE_selftest=", which is inside the string it sent, so it returned
    # success two seconds later with the command never executed, and the step then
    # reported a switch as dropped when nothing had been dropped. Refuse the shape
    # outright so no future call site can write it: build the marker in the guest
    # from a nonce, e.g.  N=n42; cmd; echo MARK_${N}=$?  and wait for MARK_n42=.
    if a.wait:
        for line in a.send:
            if a.wait in line:
                print("REFUSED: the wait string %r appears in the command that is sent, "
                      "so the echo of the command would satisfy it and the wait would "
                      "prove nothing. Build the marker in the guest from a nonce: "
                      "N=n42; <command>; echo MARK_${N}=$?   then wait for MARK_n42="
                      % a.wait, file=sys.stderr)
                return 4

    s = connect(a.sock, a.connect_timeout)
    if s is None:
        print('cannot connect to %s' % a.sock, file=sys.stderr)
        return 2
    s.setblocking(False)
    buf = b''
    sent = False
    deadline = time.time() + a.timeout
    while time.time() < deadline:
        try:
            chunk = s.recv(65536)
            if chunk:
                buf += chunk
        except BlockingIOError:
            pass
        except OSError:
            break
        if not sent and a.until and a.until.encode() not in buf:
            time.sleep(0.2)
            continue
        if not sent:
            time.sleep(a.settle)
            try:
                s.setblocking(True)
                for line in a.send:
                    data = line.encode() + b'\n'
                    for i in range(0, len(data), max(1, a.pace)):
                        s.sendall(data[i:i + max(1, a.pace)])
                        if a.pace_delay:
                            time.sleep(a.pace_delay)
            except OSError as exc:
                print('send failed: %s' % exc, file=sys.stderr)
            finally:
                s.setblocking(False)
            sent = True
            if not a.wait:
                time.sleep(2)
                s.close()
                return 0
        if a.wait and a.wait.encode() in buf:
            time.sleep(0.6)
            try:
                while True:
                    c = s.recv(65536)
                    if not c:
                        break
                    buf += c
            except Exception:
                pass
            s.close()
            # The marker's value travels with the OK line. QEMU owns the log file and writes
            # to it on its own schedule, so a caller that greps the file the instant this
            # returns can read nothing: run 50346410570's update test read eight ok markers
            # as eight failures while the finished log held all eight. Only a wait that ends
            # in '=' is extended, so the other call sites keep the line they parse.
            if a.wait.endswith('='):
                m = re.search(re.escape(a.wait) + r'[A-Za-z0-9_-]+',
                              buf.decode('utf-8', 'replace'))
                print('OK: %s' % (m.group(0) if m else a.wait))
            else:
                print('OK: %s' % a.wait)
            return 0
        time.sleep(0.2)

    tail = buf.decode('utf-8', 'replace')[-1200:]
    print('TIMEOUT after %ss waiting for %r\n--- serial tail ---\n%s' % (a.timeout, a.wait, tail),
          file=sys.stderr)
    s.close()
    return 1


if __name__ == '__main__':
    sys.exit(main())
