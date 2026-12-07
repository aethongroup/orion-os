#!/usr/bin/env python3
"""A deliberately slow HTTP/HTTPS proxy, so a test can boot a machine onto a slow link.

Used by the install test only. The guest is pointed at it through
/etc/orion/firstboot.conf and an apt proxy line, and every byte it moves is paced
out at --rate bytes per second, which is what a phone tether or a bad hotel wifi
looks like to the first-boot window.

usage: slow-proxy.py [--port 8899] [--rate 150000]
"""
import argparse
import socket
import socketserver
import threading
import time

RATE = 150000.0
CHUNK = 8192


def paced(sock_in, sock_out, budget):
    """Copy sock_in to sock_out at the configured rate."""
    start = time.time()
    moved = 0
    while True:
        try:
            data = sock_in.recv(CHUNK)
        except OSError:
            return
        if not data:
            return
        try:
            sock_out.sendall(data)
        except OSError:
            return
        moved += len(data)
        due = moved / RATE
        spent = time.time() - start
        if due > spent:
            time.sleep(due - spent)


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.connection.recv(4096)
            if not chunk:
                return
            head += chunk
            if len(head) > 65536:
                return
        line = head.split(b"\r\n", 1)[0].decode("latin-1")
        parts = line.split()
        if len(parts) < 2:
            return
        method, target = parts[0], parts[1]
        if method.upper() == "CONNECT":
            host, _, port = target.partition(":")
            try:
                up = socket.create_connection((host, int(port or 443)), timeout=30)
            except OSError:
                self.connection.sendall(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
                return
            self.connection.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            t1 = threading.Thread(target=paced, args=(self.connection, up, RATE), daemon=True)
            t1.start()
            paced(up, self.connection, RATE)
            try:
                up.close()
            except OSError:
                pass
            return
        # plain http: absolute-URI request
        if not target.lower().startswith("http://"):
            self.connection.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
            return
        rest = target[7:]
        hostport, _, path = rest.partition("/")
        host, _, port = hostport.partition(":")
        try:
            up = socket.create_connection((host, int(port or 80)), timeout=30)
        except OSError:
            self.connection.sendall(b"HTTP/1.1 502 Bad Gateway\r\n\r\n")
            return
        req = head.split(b"\r\n")
        req[0] = ("%s /%s HTTP/1.1" % (method, path)).encode()
        keep = [l for l in req[1:] if not l.lower().startswith(b"proxy-connection")]
        up.sendall(b"\r\n".join(keep))
        paced(up, self.connection, RATE)
        try:
            up.close()
        except OSError:
            pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    global RATE
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8899)
    ap.add_argument("--rate", type=float, default=RATE)
    a = ap.parse_args()
    RATE = a.rate
    srv = Server(("0.0.0.0", a.port), Handler)
    print("slow proxy on 0.0.0.0:%d at %.0f bytes/s" % (a.port, RATE), flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
