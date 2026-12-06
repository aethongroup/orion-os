#!/usr/bin/env python3
"""Talk to a QEMU serial console over a unix socket: send lines, wait for a marker, keep a log.

Stateless on purpose: each call connects, sends its commands, waits for the marker
it asked for, appends everything it saw to the log, and hangs up.
"""
import argparse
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
    a = ap.parse_args()

    s = connect(a.sock, a.connect_timeout)
    if s is None:
        print('cannot connect to %s' % a.sock, file=sys.stderr)
        return 2
    s.setblocking(False)
    fh = open(a.log, 'ab', buffering=0)
    buf = b''
    sent = False
    deadline = time.time() + a.timeout
    while time.time() < deadline:
        try:
            chunk = s.recv(65536)
            if chunk:
                fh.write(chunk)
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
                for line in a.send:
                    s.sendall(line.encode() + b'\n')
            except OSError as exc:
                print('send failed: %s' % exc, file=sys.stderr)
            sent = True
            if not a.wait:
                time.sleep(2)
                fh.close()
                s.close()
                return 0
        if a.wait and a.wait.encode() in buf:
            time.sleep(0.6)
            try:
                while True:
                    c = s.recv(65536)
                    if not c:
                        break
                    fh.write(c)
                    buf += c
            except Exception:
                pass
            fh.close()
            s.close()
            print('OK: %s' % a.wait)
            return 0
        time.sleep(0.2)

    tail = buf.decode('utf-8', 'replace')[-1200:]
    print('TIMEOUT after %ss waiting for %r\n--- serial tail ---\n%s' % (a.timeout, a.wait, tail),
          file=sys.stderr)
    fh.close()
    s.close()
    return 1


if __name__ == '__main__':
    sys.exit(main())
