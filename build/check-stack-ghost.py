#!/usr/bin/env python3
"""A window in front must not let the window behind it be read through its pane.

Why this exists. A frame of the Capsule direction at 1440 wide looked as if Store row text was
showing inside the Settings pane, and a defect report went out on that reading. It was wrong.
The Store window was 760 wide and the Settings window 640, both cascaded from the same origin,
so a 32px strip of the Store sat beside the Settings edge and the downscale to 1356 cut its
Open buttons into fragments that read as ghosts. Withdrawn after measuring.

Measuring it is now this check's job, so the reading is a number instead of an eye:

  - paint magenta (255,0,255) inside the lower window's own body
  - open the upper window over that spot
  - read the pixel there

A pane that keeps its fill answers with its own colour. A pane that lets the lower window through
answers with the magenta. The fill is owned by the glass material rule (html[data-glass] .win
paints rgba(14,18,28,var(--gwin))!important), which is why a direction that wants a matte pane
sets --gwin there instead of appending a competing background.

--self-test makes the upper window's fill transparent with a test rule and REQUIRES the check to
fail. A check that cannot fail proves nothing, so the harness runs the self-test first.

Exit codes, the three this repository uses (build/GATES.md):
  0  measured, and it passed
  1  measured, and it failed: the pane let the lower window through
  3  could not measure: no browser, no shell, no window to plant in, no pixel to read, or --self-test
     did not trip - a self-test that cannot fail is not a failure of the product, and must never be
     read as one

  python3 build/check-stack-ghost.py                    # the gate
  python3 build/check-stack-ghost.py --self-test        # must exit 1
  ORION_CHROME=/usr/bin/chromium python3 build/check-stack-ghost.py
"""
import argparse, base64, functools, os, subprocess, sys, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cdp

MAGENTA = (255, 0, 255)
DEFAULT_SHELL = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell")


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a, **k):
        pass


def serve(root, port):
    handler = functools.partial(Quiet, directory=root)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def pixel(buf, x, y, w=1440):
    i = (y * w + x) * 3
    return tuple(buf[i:i + 3])


def shot(c):
    d = c.cmd("Page.captureScreenshot", {"format": "png"})
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        input=base64.b64decode(d["data"]), capture_output=True).stdout


def run(args):
    if not os.path.isdir(args.serve):
        return 3, "the shell tree is not at %s, so nothing was measured" % args.serve
    httpd = serve(args.serve, args.http_port)
    try:
        c = cdp.Chrome(port=args.port)
    except SystemExit as e:
        httpd.shutdown()
        return 3, "no browser: %s (not a pass)" % e
    try:
        c.cmd("Emulation.setDeviceMetricsOverride",
              {"width": 1440, "height": 900, "deviceScaleFactor": 1, "mobile": False})
        url = "http://127.0.0.1:%d/%s?theme=dark&cb=%d" % (args.http_port, args.shell, int(time.time() * 1000))
        c.cmd("Page.navigate", {"url": url})
        time.sleep(args.boot)
        js = c.js
        if js("(()=>{const b=document.querySelector('#os .skip');if(b){b.click();return 1}return 0})()") != 1:
            return 3, "the welcome card was not on the page, so the shell did not boot (not a pass)"
        time.sleep(2.0)
        if js("(function(){try{setLook('%s');return 1}catch(e){return 0}})()" % args.look) != 1:
            return 3, "setLook('%s') is not available in this tree (not a pass)" % args.look
        time.sleep(1.3)
        if js("(function(){try{openApp('%s');return 1}catch(e){return 0}})()" % args.lower_app) != 1:
            return 3, "the lower window (%s) did not open (not a pass)" % args.lower_app
        time.sleep(2.2)
        planted = js("""(()=>{const w=[...document.querySelectorAll('.win')]
            .find(x=>new RegExp(%r,'i').test(((x.querySelector('.tt')||{}).textContent||'')));
          if(!w)return '';
          const d=document.createElement('div');d.id='ghostplant';
          d.style.cssText='position:absolute;left:400px;top:300px;width:220px;height:140px;background:#ff00ff;z-index:9999';
          w.querySelector('.wb').appendChild(d);
          const r=d.getBoundingClientRect();return JSON.stringify([r.x,r.y,r.width,r.height].map(Math.round))})()"""
                     % args.lower_title)
        if not planted:
            return 3, "no window titled %r to plant in (not a pass)" % args.lower_title
        time.sleep(0.4)
        if js("(function(){try{openApp('%s');return 1}catch(e){return 0}})()" % args.upper_app) != 1:
            return 3, "the upper window (%s) did not open (not a pass)" % args.upper_app
        time.sleep(2.4)
        if args.self_test:
            js("""(()=>{const s=document.createElement('style');
              /* The pane's fill is not the only thing painted over the lower window: the app's own
                 surfaces inside it have fills too, and clearing only .win left the ghost hidden behind
                 them - the self-test read the pane's own colour and could not trip. Clear the subtree,
                 and out-specify html[data-glass] .win ...!important while doing it. */
              s.textContent='html[data-look="%s"] .win.ghosttest,html[data-look="%s"] .win.ghosttest *'
                +'{background:transparent!important;background-image:none!important;box-shadow:none!important}';
              document.head.appendChild(s);
              const w=[...document.querySelectorAll('.win')].find(x=>/%s/i.test(((x.querySelector('.tt')||{}).textContent||'')));
              if(w)w.classList.add('ghosttest');return 1})()""" % (args.look, args.look, args.upper_title))
            time.sleep(0.5)
        px = pixel(shot(c), args.x, args.y)
        if args.self_test:
            if px == MAGENTA:
                return 0, ("self-test: with the upper pane's fill forced transparent the planted ghost reached it %s, "
                           "so the check can fail" % (px,))
            return 3, ("could not measure: the self-test did not trip - the pane read %s with its fill forced "
                       "transparent, so this check has not been shown able to fail (not a pass)" % (px,))
        if px == MAGENTA:
            return 1, ("the pane read the planted magenta %s at (%d,%d): the window in front is letting the window "
                       "behind it through" % (px, args.x, args.y))
        return 0, "pass: the pane over the planted ghost read %s" % (px,)
    finally:
        try: c.close()
        except Exception: pass
        httpd.shutdown()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--serve", default=DEFAULT_SHELL, help="directory holding the shell's index.html")
    ap.add_argument("--shell", default="index.html")
    ap.add_argument("--look", default="caps")
    ap.add_argument("--lower-app", default="store")
    ap.add_argument("--lower-title", default="Store")
    ap.add_argument("--upper-app", default="set")
    ap.add_argument("--upper-title", default="Settings")
    ap.add_argument("--x", type=int, default=740)
    ap.add_argument("--y", type=int, default=374)
    ap.add_argument("--boot", type=float, default=8.6)
    ap.add_argument("--port", type=int, default=10101)
    ap.add_argument("--http-port", type=int, default=8098)
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()
    code, msg = run(a)
    print("check-stack-ghost: %s" % msg)
    sys.exit(code)


if __name__ == "__main__":
    main()
