#!/usr/bin/env python3
"""Record a tour of one shell direction, after the stack gate has passed.

Two jobs, in this order, because the second is worthless if the first failed:

  1. The gate. build/check-stack-ghost.py runs with --self-test, which must FAIL, and then for
     real, which must pass. A recording made while a window lets the one behind it through is a
     recording of a defect, and it is what got sent once already.
  2. The tour: desk, launcher, Files, Store, Settings, the island open and closed, a window
     maximise, and everything closed - capturing frames through the page's own screencast, with
     the step boundaries and the frame rate written to a sidecar.

The frames are JPEG at whatever rate the page can paint. That rate is printed and stored: motion
between frames is sampled, not continuous, and a recording that claims otherwise is lying.

  python3 build/tour-capsule.py --out /tmp/cast --look caps
  ffmpeg -f concat -safe 0 -i /tmp/cast/concat.txt -vf 'fps=30,scale=1440:-2' \\
         -c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p out.mp4

Exit codes, the three this repository uses (build/GATES.md):
  0  recorded
  1  the gate failed, so nothing was recorded
  3  could not measure: no browser, or the shell did not boot
"""
import argparse, functools, json, os, subprocess, sys, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cdp

DEFAULT_SHELL = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell")
GATE = os.path.join(HERE, "check-stack-ghost.py")

STEPS = [
    ("desk", "1", 1.6),
    ("launcher", "(function(){try{openLauncher(true);return 'ok'}catch(e){return 'ERR '+e.message}})()", 2.6),
    ("launcher-closed", "(function(){try{closeLauncher();return document.getElementById('launcher')?'STILL OPEN':'closed'}catch(e){return 'ERR '+e.message}})()", 1.2),
    ("files", "(function(){try{openApp('files');return 'ok'}catch(e){return 'ERR '+e.message}})()", 2.6),
    ("store", "(function(){try{openApp('store');return 'ok'}catch(e){return 'ERR '+e.message}})()", 2.8),
    ("settings", "(function(){try{openApp('set');return 'ok'}catch(e){return 'ERR '+e.message}})()", 2.8),
    ("island-open", "(function(){var i=document.getElementById('island-min');if(!i)return 'MISSING';i.click();return 'ok'})()", 2.8),
    ("island-closed", "(function(){var i=document.getElementById('island-min');if(i)i.click();return 'ok'})()", 1.4),
    ("maximize", "(function(){var b=document.querySelector('#instcluster #twsi');if(!b)return 'MISSING';b.click();return 'ok'})()", 2.4),
    ("closed", "(function(){try{closePanels&&closePanels();return 'ok'}catch(e){return 'ERR'}})()", 1.8),
]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a, **k):
        pass


def serve(root, port):
    httpd = ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=root))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def gate(args):
    for mode in ("--self-test", ""):
        cmd = [sys.executable, GATE, "--serve", args.serve, "--look", args.look,
               "--port", str(args.port + 2), "--http-port", str(args.http_port + 2)]
        if mode:
            cmd.append(mode)
        r = subprocess.run(cmd, capture_output=True, text=True)
        line = (r.stdout.strip() or r.stderr.strip().splitlines()[-1:] or [""])[-1]
        print(line)
        if r.returncode != 0:
            print("tour-capsule: the stack gate did not hold, so nothing was recorded")
            sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--serve", default=DEFAULT_SHELL)
    ap.add_argument("--shell", default="index.html")
    ap.add_argument("--look", default="caps")
    ap.add_argument("--out", default="/tmp/cast")
    ap.add_argument("--port", type=int, default=10131)
    ap.add_argument("--http-port", type=int, default=8091)
    ap.add_argument("--boot", type=float, default=8.6)
    a = ap.parse_args()
    if not os.path.isdir(a.serve):
        print("tour-capsule: the shell tree is not at %s, so nothing was measured (not a pass)" % a.serve)
        sys.exit(3)
    gate(a)
    out = os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(out):
        if f.endswith(".jpg"):
            os.unlink(os.path.join(out, f))
    httpd = serve(a.serve, a.http_port)
    try:
        c = cdp.Chrome(port=a.port)
    except SystemExit as e:
        httpd.shutdown()
        print("tour-capsule: no browser: %s (not a pass)" % e)
        sys.exit(3)
    try:
        c.cmd("Emulation.setDeviceMetricsOverride",
              {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False})
        url = "http://127.0.0.1:%d/%s?theme=dark&cb=%d" % (a.http_port, a.shell, int(time.time() * 1000))
        c.cmd("Page.navigate", {"url": url})
        time.sleep(a.boot)
        js = c.js
        if js("(()=>{const b=document.querySelector('#os .skip');if(!b)return 'MISSING';b.click();return 1})()") != 1:
            print("tour-capsule: the welcome card was not on the page, so the shell did not boot (not a pass)")
            sys.exit(3)
        time.sleep(2.6)
        if js("(function(){try{setLook('%s');return 'ok'}catch(e){return 'ERR '+e.message}})()" % a.look) != "ok":
            print("tour-capsule: setLook('%s') is not available in this tree (not a pass)" % a.look)
            sys.exit(3)
        time.sleep(2.0)
        c.startcast(out, quality=82)
        steps = []
        for name, expr, hold in STEPS:
            b = len(c.frames)
            r = js(expr)
            time.sleep(hold)
            steps.append({"name": name, "f0": b, "f1": len(c.frames), "js": str(r)})
            print(name, r, "frames", b, "->", len(c.frames))
        c.stopcast()
        fr = c.frames
        print("FRAMES", len(fr), "files", len([f for f in os.listdir(out) if f.endswith('.jpg')]))
        if len(fr) > 1:
            span = fr[-1]["t"] - fr[0]["t"]
            print("span %.2fs fps %.1f" % (span, (len(fr) - 1) / span))
        lines = []
        for i, f in enumerate(fr):
            nxt = fr[i + 1]["t"] if i + 1 < len(fr) else f["t"] + 0.07
            d = max(0.03, min(2.0, nxt - f["t"]))
            lines.append("file '%s/%05d.jpg'" % (out, i))
            lines.append("duration %.3f" % d)
        if fr:
            lines.append("file '%s/%05d.jpg'" % (out, len(fr) - 1))
        with open(os.path.join(out, "concat.txt"), "w") as fh:
            fh.write("\n".join(lines) + "\n")
        with open(os.path.join(out, "index.json"), "w") as fh:
            json.dump({"steps": steps, "frames": len(fr), "t0": fr[0]["t"] if fr else 0}, fh, indent=1)
        print("index+concat written")
    finally:
        try: c.close()
        except Exception: pass
        httpd.shutdown()


if __name__ == "__main__":
    main()
