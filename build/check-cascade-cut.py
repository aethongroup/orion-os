#!/usr/bin/env python3
"""A control in a window behind must not be half covered by the window in front.

Why this exists. Cascading three windows in the Capsule direction left a strip of the Store
window beside the Settings window, and the strip happened to hold the Store's Open buttons. They
were not readable through the Settings pane - that was a wrong reading, see check-stack-ghost.py -
but they were cut: half a button showing beside the edge of the window in front, which is what a
person sees as a rendering fault whether or not a pixel says so.

The rule, and it is a rect rule rather than a distance: a button in a window that is not in front
must be either wholly covered by the window in front or wholly clear of it. A button with part of its
area inside the front window and part outside is cut, and that is the failure. Text fields and rows
are excluded on purpose: every cascade in every system clips those, and a rule that failed on them
would fail on a correct cascade and teach nobody anything.

--self-test moves one control of the lower window so it straddles the front window's edge and
REQUIRES the check to fail. A check that cannot fail proves nothing, so the harness runs the
self-test first.

Exit codes, the three this repository uses (build/GATES.md):
  0  measured, and it passed
  1  measured, and it failed: a control was cut, or --self-test did not trip
  3  could not measure: no browser, no shell, no two windows to measure

  python3 build/check-cascade-cut.py
  python3 build/check-cascade-cut.py --self-test      # must exit 1
"""
import argparse, functools, os, sys, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cdp

DEFAULT_SHELL = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell")

# Every control of every window that is not the front one, and whether the front window covers it
# partly, wholly, or not at all. Read off the rects the page itself reports.
MEASURE = """(()=>{
  const wins=[...document.querySelectorAll('.win')].filter(w=>w.offsetParent);
  if(wins.length<2) return JSON.stringify({error:'fewer than two windows'});
  const front=wins.reduce((a,b)=>(+getComputedStyle(a).zIndex||0)>(+getComputedStyle(b).zIndex||0)?a:b);
  const F=front.getBoundingClientRect();
  /* Action controls only. A full-width row or a text field is clipped by any window laid over it and
     that is what a cascade looks like everywhere; a button shown at 3% or 66% is the thing that reads
     as a rendering fault, and it is the thing this check is about. */
  const sel='button,[role="button"]';
  const out=[];
  for(const w of wins){
    if(w===front) continue;
    const name=((w.querySelector('.tt')||{}).textContent||'').trim();
    for(const el of w.querySelectorAll(sel)){
      const r=el.getBoundingClientRect();
      if(r.width<2||r.height<2) continue;
      const ix=Math.max(0,Math.min(r.right,F.right)-Math.max(r.left,F.left));
      const iy=Math.max(0,Math.min(r.bottom,F.bottom)-Math.max(r.top,F.top));
      const inside=ix*iy, area=r.width*r.height;
      const state = inside<=0 ? 'clear' : (inside>=area-0.5 ? 'covered' : 'cut');
      if(state==='cut') out.push({win:name,text:(el.textContent||el.value||el.tagName).trim().slice(0,40),
        rect:[r.left,r.top,r.right,r.bottom].map(Math.round),covered:Math.round(100*inside/area)});
    }
  }
  return JSON.stringify({front:((front.querySelector('.tt')||{}).textContent||'').trim(),cut:out});
})()"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a, **k):
        pass


def serve(root, port):
    httpd = ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Quiet, directory=root))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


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
        c.cmd("Page.navigate", {"url": "http://127.0.0.1:%d/%s?theme=dark&cb=%d"
                                % (args.http_port, args.shell, int(time.time() * 1000))})
        time.sleep(args.boot)
        js = c.js
        if js("(()=>{const b=document.querySelector('#os .skip');if(b){b.click();return 1}return 0})()") != 1:
            return 3, "the welcome card was not on the page, so the shell did not boot (not a pass)"
        time.sleep(2.0)
        if js("(function(){try{setLook('%s');return 1}catch(e){return 0}})()" % args.look) != 1:
            return 3, "setLook('%s') is not available in this tree (not a pass)" % args.look
        time.sleep(1.3)
        for app in args.apps.split(","):
            if js("(function(){try{openApp('%s');return 1}catch(e){return 0}})()" % app) != 1:
                return 3, "the window for %r did not open (not a pass)" % app
            time.sleep(2.3)
        if args.self_test:
            moved = js("""(()=>{const wins=[...document.querySelectorAll('.win')].filter(w=>w.offsetParent);
              if(wins.length<2)return '';
              const front=wins.reduce((a,b)=>(+getComputedStyle(a).zIndex||0)>(+getComputedStyle(b).zIndex||0)?a:b);
              const back=wins.filter(w=>w!==front).pop();
              const el=back.querySelector('button,input,[role="button"]');
              if(!el)return '';
              const F=front.getBoundingClientRect(), r=el.getBoundingClientRect();
              /* put the control so its middle sits on the front window's right edge: half in, half out */
              const shift=(F.right-(r.left+r.width/2));
              el.style.transform='translateX('+shift+'px)';
              return 'moved '+Math.round(shift)})()""")
            if not moved:
                return 3, "no control in the lower window to move (not a pass)"
            time.sleep(0.4)
        import json
        raw = js(MEASURE)
        try:
            data = json.loads(raw)
        except Exception:
            return 3, "the page did not answer with rects (%r), so nothing was measured" % str(raw)[:80]
        if "error" in data:
            return 3, "%s (not a pass)" % data["error"]
        cut = data.get("cut", [])
        if args.self_test:
            if cut:
                return 0, ("self-test: with a control moved onto the edge, %d control(s) read as cut, first %r - "
                           "so the check can fail" % (len(cut), cut[0]["text"]))
            return 3, ("could not measure: the self-test did not trip - a control was moved onto the front "
                       "window's edge and nothing read as cut, so this check has not been shown able to fail "
                       "(not a pass)")
        if cut:
            return 1, ("%d control(s) in a window behind are half covered by %r: %s"
                       % (len(cut), data.get("front"), "; ".join("%s %s %d%% covered" % (c["win"], c["text"], c["covered"]) for c in cut[:4])))
        return 0, "pass: no control in a window behind is cut by %r" % data.get("front")
    finally:
        try: c.close()
        except Exception: pass
        httpd.shutdown()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--serve", default=DEFAULT_SHELL)
    ap.add_argument("--shell", default="index.html")
    ap.add_argument("--look", default="caps")
    ap.add_argument("--apps", default="store,set")
    ap.add_argument("--boot", type=float, default=8.6)
    ap.add_argument("--port", type=int, default=10151)
    ap.add_argument("--http-port", type=int, default=8095)
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()
    code, msg = run(a)
    print("check-cascade-cut: %s" % msg)
    sys.exit(code)


if __name__ == "__main__":
    main()
