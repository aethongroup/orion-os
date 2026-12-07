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
    # A whole 800-byte command line written in one call overruns the guest's
    # emulated UART: run 447c5a9 arrived at the installed system with bytes
    # changed inside a base64 payload ("sys\u00b3temctl" where "systemctl"
    # belonged), so the script that ran was not the script that was sent.
    # Send it in small pieces with a pause, the way a person types.
    ap.add_argument('--pace', type=int, default=32, help='bytes per write when sending')
    ap.add_argument('--pace-delay', type=float, default=0.01,
                    help='seconds between writes when sending')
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
