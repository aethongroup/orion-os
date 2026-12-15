#!/usr/bin/env python3
"""check-firstboot-bounds.py - can a first-boot step wait forever, and does it say why when it stops?

Run 207 and run 212 both sat at "23 of 28" with "جارٍ تثبيت Flutter SDK" on the card. The
machine was either fetching 1.5 GB or waiting on a dead link, and nothing on it said which.
The rule now is that every step that can wait has a bound, and when it gives up the state
carries a reason the card can turn into Arabic.

This check lifts `download()` and `fetch_budget()` out of orion-firstboot - the shipped
text, not a copy - and runs them against local servers that behave badly on purpose:

  stall      sends one chunk, then nothing          -> needs-internet, "nothing arrived"
  trickle    sends a byte every so often, forever    -> needs-internet, "had not finished"
  refused    nothing listening                       -> needs-internet, "could not reach"
  good       sends the bytes and closes              -> returns the file, sha256 checked

Two planted defects must make it fail: a download with no stall bound, and one whose
timeout raises without the words. Exit 0 measured and behaved, 1 measured and wrong,
3 could not measure.
"""
import hashlib, http.server, os, re, socket, socketserver, sys, tempfile, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "live/includes.chroot/usr/local/bin/orion-firstboot")


def lift():
    text = open(SRC, encoding="utf-8").read()
    out = []
    for name in ("fetch_budget", "download"):
        m = re.search(r"^def %s\(.*?(?=^def |^class )" % name, text, re.S | re.M)
        if not m:
            print("COULD-NOT-MEASURE: orion-firstboot has no %s()" % name)
            sys.exit(3)
        out.append(m.group(0))
    consts = re.search(r"^NEEDS_NET = .*?^FLOOR_BYTES_PER_S = .*?^CEIL_SECONDS = .*?$", text, re.S | re.M)
    if not consts:
        print("COULD-NOT-MEASURE: orion-firstboot has no NEEDS_NET/fetch_budget constants")
        sys.exit(3)
    return consts.group(0) + "\n\n" + "\n\n".join(out)


def namespace(src):
    import urllib.error, urllib.parse, urllib.request
    ns = {"hashlib": hashlib, "os": os, "socket": socket, "time": time,
          "urllib": urllib, "RuntimeError": RuntimeError}
    exec(compile(src, "orion-firstboot:lifted", "exec"), ns)
    return ns


class Stall(http.server.BaseHTTPRequestHandler):
    """Sends headers and one chunk, then holds the connection open saying nothing."""
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", "10485760")
        self.end_headers()
        self.wfile.write(b"x" * 4096)
        self.wfile.flush()
        time.sleep(30)
    def log_message(self, *a):
        pass


class Trickle(http.server.BaseHTTPRequestHandler):
    """Sends a byte every 0.2s and never finishes: the case a socket timeout never catches."""
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", "10485760")
        self.end_headers()
        for _ in range(30):
            try:
                self.wfile.write(b"y")
                self.wfile.flush()
            except Exception:
                return
            time.sleep(0.2)
    def log_message(self, *a):
        pass


class Good(http.server.BaseHTTPRequestHandler):
    PAYLOAD = b"orion-bounds-check" * 1000
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Length", str(len(self.PAYLOAD)))
        self.end_headers()
        self.wfile.write(self.PAYLOAD)
    def log_message(self, *a):
        pass


def serve(handler):
    srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv, "http://127.0.0.1:%d/x" % srv.server_address[1]


def dead_url():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return "http://127.0.0.1:%d/x" % port


def attempt(ns, url, within=20, **kw):
    """Run the shipped download() and report what it did, or that it is still running."""
    dest = os.path.join(tempfile.mkdtemp(prefix="bounds-"), "file.bin")
    box = {}

    def run():
        try:
            ns["download"](url, dest, kw.pop("want_sha", ""), lambda got, total: None, **kw)
            box["r"] = ("ok", "")
        except Exception as exc:
            box["r"] = ("raised", str(exc))

    t = threading.Thread(target=run, daemon=True)
    t.start()
    t.join(within)
    if t.is_alive():
        return "still-running", "nothing gave up within %ss" % within
    return box.get("r", ("no-result", ""))


def main():
    ns = namespace(lift())
    fails = []

    # fetch_budget: a link at the floor rate, plus five minutes of overhead, capped.
    fb = ns["fetch_budget"]
    for size, want in ((1521211048, 5400), (100 * 1024 * 1024, 700), (0, 300)):
        got = fb({"size": size})
        print("  budget %12d bytes -> %ss (want %ss)" % (size, got, want))
        if got != want:
            fails.append("fetch_budget(%d) = %d, wanted %d" % (size, got, want))

    # stall: one chunk then silence
    srv, url = serve(Stall)
    t0 = time.time()
    kind, why = attempt(ns, url, within=8, stall=2, total_limit=20)
    dt = time.time() - t0
    srv.shutdown()
    print("  stall    -> %s after %.1fs: %s" % (kind, dt, why[:110]))
    if kind != "raised" or "needs-internet:" not in why or "nothing arrived" not in why:
        fails.append("a stalled transfer did not raise the needs-internet reason: %r" % why[:160])
    if dt > 15:
        fails.append("the stall bound took %.1fs, not the 2s it was given" % dt)

    # trickle: bytes keep arriving, the transfer never ends
    srv, url = serve(Trickle)
    t0 = time.time()
    kind, why = attempt(ns, url, within=12, stall=30, total_limit=3)
    dt = time.time() - t0
    srv.shutdown()
    print("  trickle  -> %s after %.1fs: %s" % (kind, dt, why[:110]))
    if kind != "raised" or "had not finished" not in why:
        fails.append("a trickling transfer did not raise the total bound: %r" % why[:160])

    # refused: nothing listening
    kind, why = attempt(ns, dead_url(), within=10, stall=2, total_limit=10)
    print("  refused  -> %s: %s" % (kind, why[:110]))
    if kind != "raised" or "could not reach" not in why:
        fails.append("a refused connection did not say could-not-reach: %r" % why[:160])

    # good: the bytes arrive and the sha256 is checked
    srv, url = serve(Good)
    want = hashlib.sha256(Good.PAYLOAD).hexdigest()
    kind, why = attempt(ns, url, within=10, want_sha=want)
    print("  good     -> %s %s" % (kind, why[:60]))
    if kind != "ok":
        fails.append("a good transfer failed: %r" % why[:160])
    kind, why = attempt(ns, url, within=10, want_sha="0" * 64)
    print("  bad pin  -> %s: %s" % (kind, why[:80]))
    if kind != "raised" or "mismatch" not in why:
        fails.append("a wrong sha256 did not raise a mismatch: %r" % why[:160])
    srv.shutdown()

    # planted defect 1: no stall bound (the loop no longer checks the clock)
    broken = lift().replace("timeout=stall)", "timeout=60)").replace(
        "            if got and time.time() - last > stall:", "            if False:")
    srv, url = serve(Stall)
    kind, why = attempt(namespace(broken), url, within=6, stall=2, total_limit=20)
    srv.shutdown()
    print("  PLANTED no-stall-bound -> %s after 6s: %s" % (kind, why[:90]))
    if kind != "still-running":
        fails.append("the no-stall-bound copy gave up anyway (%s): the check cannot trip" % kind)

    # planted defect 2: a bound that gives up without the words
    broken2 = lift().replace('NEEDS_NET = "needs-internet:"', 'NEEDS_NET = ""')
    srv, url = serve(Trickle)
    kind, why = attempt(namespace(broken2), url, within=12, stall=30, total_limit=3)
    srv.shutdown()
    print("  PLANTED wordless-bound  -> %s: %s" % (kind, why[:90]))
    if kind == "raised" and "needs-internet:" in why:
        fails.append("the wordless copy still carried needs-internet: the check cannot trip")
    if kind != "raised":
        fails.append("the wordless copy did not give up at all (%s)" % kind)

    if fails:
        for f in fails:
            print("FAIL  " + f)
        return 1
    print("ok    every wait has a bound, and every bound says what it was waiting for")
    return 0


if __name__ == "__main__":
    sys.exit(main())
