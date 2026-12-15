#!/usr/bin/env python3
"""Does text behind a window stay behind it?

On 2026-12-12 a booted image showed a Terminal's text reading straight through the Settings
window: crisp, not smeared. A window is painted rgba(14,18,28,var(--gwin)) and carries a
backdrop-filter blur, and that blur is what was supposed to make whatever sits behind it
unreadable. The shell launches chromium with --disable-gpu (orion-shell.py, the desktop and the
app windows alike), and under software compositing the filter did not blur a sibling window
layer at all: the pane was a 70% dark sheet over legible text.

Looking at a frame cannot say that. This asks the question directly. It renders the same screen
twice - once with known text in the window behind, once with that text removed - and reads how
much of it survives where the front window covers it. Surviving text is reported as a WCAG
contrast ratio between the two renders at the same pixel, so the number does not depend on how
obvious the ghost looks to one person on one monitor.

The flags are the product's flags, not a convenient set: --disable-gpu is what the shell passes,
and the condition this gate measures is the one the machine is in.

Both rectangles come from the page, not from the constants below: the shell moves windows after
they open, and a gate that measured a rectangle it assumed would report a confident number about
whatever happened to be there.

Three verdicts, per build/GATES.md:
  0  measured, and every material keeps backdrop text under the limit
  1  measured, and a material lets text through above the limit
  3  could not measure - no browser, no screenshot, no overlap between the two windows, or no
     text readable where the front window is not covering it. Nothing is known about the shell
     from a 3, and a 3 is not a pass.

usage: python3 build/check-window-glass.py [--shell PATH] [--out DIR] [--chrome BIN]
"""

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

# A ghost at this ratio is a shape on a surface. Above it the eye starts resolving letters.
# Measured with this gate: the fill before it existed (.70 dark) put a terminal's white glyphs
# through at 2.4:1; the fill it now ships (.88) lands near 1.3:1.
CONTRAST_LIMIT = 1.5
# The other half of the proof: where the front window is NOT over the text, the same text has to
# be plainly readable. If it is not, the harness never set the scene, and the measurement below
# would be a confident zero about nothing.
BACKDROP_PROOF = 3.0

VIEWPORT = (1280, 800)
# Width of the band along the back window's left edge that the front window must not cover.
# The two windows are placed so that gap is 130 px; the band takes 90 of it.
STRIP_WIDTH = 90
# Where the harness asks for the two windows. It asks again on every tick, because the shell
# moves a window after it opens; the rectangles it reports at the end are what gets measured.
FRONT = (170, 110, 640, 520)   # Settings, in front
BACK = (40, 140, 900, 440)     # Terminal, behind, sticking out to the left

GLASS = [(1, "clear thin"), (2, "frosted"), (3, "tinted deep")]
THEMES = ["dark", "light"]

# Latin and Arabic: a ghost is made of glyph coverage, and Arabic's is different - thinner
# strokes, more of them per word.
BACKDROP_TEXT = (
    "orion@orion:~$ uptime && free -m && df -h / && uname -a\\n"
    " 02:06:01 up 8m 54s, 1 user, load average: 0.12, 0.09, 0.03\\n"
    "orion@orion:~$ free -m\\n"
    "              total        used        free      shared  buff/cache\\n"
    "Mem:           3948         291        3106          12         550\\n"
    "ORION. اكتب help للأوامر وشاهد ما يمكنك فعله هنا\\n"
    "orion@orion:~$ echo ORION-LEAK-TEST && sleep 1 && echo done\\n"
    "ORION-LEAK-TEST\\n"
    "orion@orion:~$ ls -la /home/orion/Documents | head -20\\n"
    "-rw-r--r-- 1 orion orion  291.2 KB  report-2026-12-12.pdf\\n"
    "orion@orion:~$ _\\n"
)

HARNESS = r"""
<script>
/* LOCAL HARNESS: put known text behind a Settings window and freeze there. Injected into a copy
   of the shell; the shipped file is never touched.

   Three things here are load-bearing, and the first two were wrong on the first passes:
   - the material is pinned on a timer, after the windows are up. The shell sets data-glass and
     the theme itself, at boot and again later, so a harness that set them once would have
     measured whichever material the shell happened to store, six times.
   - the text is written on a timer, into whatever element is the window body at that moment. The
     terminal app redraws its own body, so a reference held from the first render pointed at a
     detached node and the text was gone by the time the frame was taken - which read, further
     down, as "no text behind the window".
   - the positions are re-asserted on the same timer, and the rectangles reported at the end are
     read back from the page rather than assumed. */
(function(){
 var G=__GLASS__, T='__THEME__', TXT="__TEXT__";
 function pin(){try{document.documentElement.setAttribute('data-glass',String(G));
     if(T==='light')document.documentElement.classList.add('light');
     else document.documentElement.classList.remove('light');}catch(e){}}
 function say(m){var d=document.getElementById('gl');
   if(!d){d=document.createElement('div');d.id='gl';
     d.style.cssText='position:fixed;left:0;bottom:0;z-index:2147483647;font:11px monospace;background:#000;color:#0f0;padding:2px';
     document.body.appendChild(d);}
   d.setAttribute('data-msg',m);d.textContent=m;}
 function when(c,cb,n){n=n||100;if(c())return cb();if(n<=0)return say('could-not-set-up: no desktop');setTimeout(function(){when(c,cb,n-1)},150);}
 function rectOf(el){var r=el.getBoundingClientRect();return [r.left,r.top,r.width,r.height].map(Math.round).join(',');}
 when(function(){return !!document.querySelector('#wins')&&typeof openApp==='function'&&typeof place==='function'},function(){
   var t=openApp('term');
   if(!t)return say('could-not-set-up: no terminal window');
   function putT(){Object.assign(t,{x:__BX__,y:__BY__,w:__BW__,h:__BH__});place(t);}
   function paint(){
     putT();
     /* The backdrop is the terminal app's own content, untouched - that is what was on the screen
        in the frame this gate exists for. The empty render hides the body instead of replacing it,
        so the two frames differ by the app's content and by nothing else. Writing my own text in
        there was the earlier attempt and it kept losing to the app's own redraw; and an absolutely
        positioned overlay gave the window its own compositing layer, which made the backdrop filter
        blur - a screen that does not exist on the machine, and it passed the fill that fails there. */
     var b=t.el.querySelector('.wb');
     if(b) b.style.visibility = (__BLANK__ ? 'hidden' : 'visible');
   }
   paint();
   setTimeout(function(){
     var s=openApp('set');
     if(!s)return say('could-not-set-up: no settings window');
     function putS(){Object.assign(s,{x:__FX__,y:__FY__,w:__FW__,h:__FH__});place(s);}
     putS();focus(s);
     /* The report is written on the same timer as the pins, not once. --dump-dom and
        --screenshot are taken at the same moment, at the END of the virtual time budget, so a
        report written at 900 ms described a screen the frame no longer showed: the shell moved
        both windows after it, and the first version of this gate measured a rectangle 110 px
        away from the window it had asked for. */
     /* The two regions are DRAWN, not assumed. A rectangle from getBoundingClientRect and a
        rectangle in the screenshot are not the same kind of thing - the first gate here read a
        rect 110 px away from the window in its own frame - so the page paints a magenta frame
        around the part of the back window the front one covers and a cyan frame around the part
        it does not, and the gate measures inside those frames where it finds them. */
     /* The two regions are DRAWN by the windows themselves, not computed from getBoundingClientRect.
        A rect and a rectangle in a screenshot are not the same kind of thing: on this page gBCR
        and the rendered frame disagreed by 149x76 px, so the first version of this gate painted its
        frames in one coordinate space and measured them in another. A child of the window is in the
        window's own space by construction:
          - magenta, inset:0 inside the FRONT window - everything the front window covers;
          - cyan, a band along the BACK window's left edge - text that is not covered. */
     function markers(){
       var cov=s.el.querySelector('#glcov');
       if(!cov){cov=document.createElement('div');cov.id='glcov';
         cov.style.cssText='position:absolute;left:0;top:0;right:0;bottom:0;border:2px solid #ff00ff;'
           +'pointer-events:none;z-index:9999;box-sizing:border-box';
         s.el.appendChild(cov);}
       var st=t.el.querySelector('#glstrip');
       if(!st){st=document.createElement('div');st.id='glstrip';
         st.style.cssText='position:absolute;left:0;top:0;bottom:0;width:__STRIPW__px;border:2px solid #00ffff;'
           +'pointer-events:none;z-index:9999;box-sizing:border-box';
         t.el.appendChild(st);}
     }
     function report(){
       markers();
       var has=!!t.el.querySelector('.wb');
       var cov=s.el.querySelector('#glcov');
       var st=t.el.querySelector('#glstrip');
       say('ok glass='+document.documentElement.getAttribute('data-glass')
          +' theme='+(document.documentElement.classList.contains('light')?'light':'dark')
          +' wb='+(has?'1':'0')
          +' cov='+(cov?'1':'0')
          +' strip='+(st?'1':'0')
          +' rect='+rectOf(s.el)+' back='+rectOf(t.el));
     }
     setInterval(function(){pin();paint();putS();report();},80);
     setTimeout(report,900);
   },500);
 });
})();
</script>
</body>"""


def srgb_to_linear(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def luminance(px):
    r, g, b = px
    return 0.2126 * srgb_to_linear(r) + 0.7152 * srgb_to_linear(g) + 0.0722 * srgb_to_linear(b)


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    if la < lb:
        la, lb = lb, la
    return (la + 0.05) / (lb + 0.05)


def build_page(shell_html, workdir, glass, theme, text):
    body = (HARNESS
            .replace("__GLASS__", str(glass))
            .replace("__THEME__", theme)
            .replace("__TEXT__", text)
            .replace("__BX__", str(BACK[0])).replace("__BY__", str(BACK[1]))
            .replace("__BW__", str(BACK[2])).replace("__BH__", str(BACK[3]))
            .replace("__FX__", str(FRONT[0])).replace("__FY__", str(FRONT[1]))
            .replace("__FW__", str(FRONT[2])).replace("__FH__", str(FRONT[3]))
            .replace("__STRIPW__", str(STRIP_WIDTH))
            .replace("__BLANK__", "1" if not text else "0"))
    idx = shell_html.rfind("</body>")
    if idx < 0:
        return None
    html = shell_html[:idx] + body + shell_html[idx + len("</body>"):]
    path = os.path.join(workdir, "harness-%d-%s-%s.html" % (glass, theme, "text" if text else "blank"))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(html)
    return path


def render(chrome, page, out):
    """One screenshot, and the harness's own report of the scene, from the same run."""
    cmd = [chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars",
           "--no-sandbox", "--disable-dev-shm-usage",
           "--window-size=%dx%d" % VIEWPORT,
           "--virtual-time-budget=12000",
           "--screenshot=" + out, "--dump-dom", "file://" + page]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    except Exception as exc:                     # noqa: BLE001 - a browser that did not run is a non-answer
        return None, "browser did not run (%s)" % exc
    if not os.path.exists(out) or os.path.getsize(out) == 0:
        tail = (res.stderr or "")[-300:].replace("\n", " ")
        return None, "no screenshot (%s)" % (tail or "empty file")
    m = re.search(r'data-msg="([^"]*)"', res.stdout or "")
    return out, (m.group(1) if m else "")


def worst_contrast(a, b, box):
    """The strongest ghost in a rectangle, and where it is."""
    left, top, right, bottom = box
    width = right - left
    pa = list(a.crop(box).getdata())
    pb = list(b.crop(box).getdata())
    worst, worst_at, over = 0.0, None, 0
    for i, (x, y) in enumerate(zip(pa, pb)):
        if x == y:                     # the common case by far: nothing of the backdrop here
            continue
        c = contrast(x, y)
        if c > CONTRAST_LIMIT:
            over += 1
        if c > worst:
            worst, worst_at = c, (left + i % width, top + i // width)
    return worst, worst_at, over, len(pa)


MAGENTA = (255, 0, 255)
CYAN = (0, 255, 255)


def find_marker(im, colour):
    """The frame the harness painted, found by its colour. None when it is not on screen."""
    px = im.load()
    xs, ys, n = [], [], 0
    for y in range(im.height):
        for x in range(im.width):
            r, g, b = px[x, y]
            if abs(r - colour[0]) < 12 and abs(g - colour[1]) < 12 and abs(b - colour[2]) < 12:
                xs.append(x); ys.append(y); n += 1
    if n < 40 or not xs:
        return None, n
    return (min(xs), min(ys), max(xs) + 1, max(ys) + 1), n


def measure(text_png, blank_png):
    from PIL import Image
    a = Image.open(text_png).convert("RGB")
    b = Image.open(blank_png).convert("RGB")
    if a.size != b.size:
        return None, "the two renders are different sizes (%s vs %s)" % (a.size, b.size)

    covered, nc = find_marker(a, MAGENTA)
    strip, ns = find_marker(a, CYAN)
    if covered is None:
        return None, "the front window is not over the back one: no covered region was drawn (%d marker px)" % nc
    if strip is None:
        return None, ("the back window does not stick out past the front one, so the text cannot be "
                      "proven present (%d marker px)" % ns)
    # inside the frame, so the frame's own pixels are never measured
    if strip[2] >= covered[0]:
        return None, ("the band along the back window's left edge is under the front window "
                      "(band ends at %d, window starts at %d), so no uncovered text can be shown"
                      % (strip[2], covered[0]))
    cov = (covered[0] + 3, covered[1] + 3, covered[2] - 3, covered[3] - 3)
    stp = (strip[0] + 3, strip[1] + 3, strip[2] - 3, strip[3] - 3)
    if cov[2] - cov[0] < 40 or cov[3] - cov[1] < 40:
        return None, "the covered region is too small to measure (%dx%d)" % (cov[2] - cov[0], cov[3] - cov[1])

    worst, worst_at, over, total = worst_contrast(a, b, cov)
    readable, _, _, _ = worst_contrast(a, b, stp)
    return {"worst": worst, "worst_at": worst_at, "over": over, "total": total,
            "backdrop": readable, "covered": cov, "strip": stp}, None


def main():
    ap = argparse.ArgumentParser()
    here = os.path.dirname(os.path.abspath(__file__))
    ap.add_argument("--shell", default=os.path.join(
        here, "live/includes.chroot/usr/share/orion/shell/index.html"))
    ap.add_argument("--out", default="")
    ap.add_argument("--chrome", default=os.environ.get("ORION_CHROME", "google-chrome"))
    ap.add_argument("--only", default="", help="one material to measure, e.g. 2-dark")
    args = ap.parse_args()

    shell_path = args.shell
    if not os.path.exists(shell_path):
        print("%s: there is no shell at that path - not a pass" % shell_path, file=sys.stderr)
        return 3
    chrome = shutil.which(args.chrome) or (args.chrome if os.path.exists(args.chrome) else None)
    if not chrome:
        print("%s: no browser to render with - not a pass" % args.chrome, file=sys.stderr)
        return 3
    try:
        from PIL import Image  # noqa: F401 - named here so a missing PIL reads as a non-answer
    except ImportError:
        print("no PIL to read the frames with - not a pass", file=sys.stderr)
        return 3

    with open(shell_path, encoding="utf-8") as fh:
        shell_html = fh.read()
    if "data-glass" not in shell_html:
        print("%s: this shell has no glass material to measure - not a pass" % shell_path,
              file=sys.stderr)
        return 3

    workdir = args.out or tempfile.mkdtemp(prefix="orion-glass-")
    os.makedirs(workdir, exist_ok=True)
    print("shell  %s" % shell_path)
    print("frames %s" % workdir)
    print("limit  a backdrop pixel may reach %.2f:1 against the window it is behind" % CONTRAST_LIMIT)

    combos = [(g, n, t) for g, n in GLASS for t in THEMES]
    if args.only:
        combos = [c for c in combos if "%d-%s" % (c[0], c[2]) == args.only]

    failures, unknowns, rows = [], [], []
    for glass, name, theme in combos:
        tag = "glass%d-%s" % (glass, theme)
        text_page = build_page(shell_html, workdir, glass, theme, BACKDROP_TEXT)
        blank_page = build_page(shell_html, workdir, glass, theme, "")
        if not text_page or not blank_page:
            unknowns.append("%s: the harness page could not be written" % tag)
            continue
        text_png, msg = render(chrome, text_page, os.path.join(workdir, tag + "-text.png"))
        if not text_png:
            unknowns.append("%s: %s" % (tag, msg))
            continue
        blank_png, _ = render(chrome, blank_page, os.path.join(workdir, tag + "-blank.png"))
        if not blank_png:
            unknowns.append("%s: the empty-backdrop render produced no frame" % tag)
            continue
        if " wb=1" not in (msg or ""):
            unknowns.append("%s: the window behind never had a body to hide" % tag)
            continue
        if " cov=1" not in (msg or ""):
            unknowns.append("%s: the windows never overlapped (%s)" % (tag, msg or "no message"))
            continue
        res, err = measure(text_png, blank_png)
        if res is None:
            unknowns.append("%s: %s" % (tag, err))
            continue
        if res["backdrop"] < BACKDROP_PROOF:
            unknowns.append("%s: no readable text where the window is not covering it (%.2f:1)"
                            % (tag, res["backdrop"]))
            continue
        verdict = "pass" if res["worst"] <= CONTRAST_LIMIT else "FAIL"
        rows.append((tag, name, theme, res, verdict))
        print("%-14s %-12s worst %.2f:1 at %s  (%d of %d px over the limit)  uncovered %.1f:1  %s"
              % (tag, name, res["worst"], res["worst_at"], res["over"], res["total"],
                 res["backdrop"], verdict))
        if verdict == "FAIL":
            failures.append("%s (%s, %s): backdrop text reaches %.2f:1 through the window"
                            % (tag, name, theme, res["worst"]))

    for u in unknowns:
        print("NOT MEASURED %s" % u)
    if not args.out:
        shutil.rmtree(workdir, ignore_errors=True)

    if failures:
        print("")
        print("the window material lets the backdrop read through:")
        for f in failures:
            print("  - %s" % f)
        return 1
    if unknowns or len(rows) != len(combos):
        print("")
        print("not every material was measured, and an unmeasured row is not a pass: %d of %d"
              % (len(rows), len(combos)))
        return 3
    print("")
    print("every material holds: %d of %d measured, none above %.2f:1"
          % (len(rows), len(combos), CONTRAST_LIMIT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
