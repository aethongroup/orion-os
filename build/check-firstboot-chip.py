#!/usr/bin/env python3
"""check-firstboot-chip.py - does the bar show what the first boot has left, and stop when it is done?

The setup card can be closed while the programs install, so the count of what is left has
to live somewhere else. It lives in the bar, as FIRSTBOOT_CHIP_JS in orion-shell.py, which
the shell host injects into the page the same way it injects the seed.

This check lifts that exact text out of orion-shell.py - not a copy of it - and injects it
into the shell page the same way WebKit does, at document start. It then reads the chip off
the page with a real state file behind it, moves the state, and reads it again.

Two planted defects must make it fail, per GATES.md: a chip that never hides when the
machine is complete, and a chip that never appears at all.

Exit 0 measured and behaved, 1 measured and wrong, 3 could not measure.
"""
import base64, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
SHELL_DIR = os.path.join(REPO, "build/live/includes.chroot/usr/share/orion/shell")
HOST_PY = os.path.join(REPO, "build/live/includes.chroot/usr/lib/orion/orion_host.py")
sys.path.insert(0, HERE)
import cdp  # noqa: E402


def lift(js_source):
    """The chip script, as written in orion-shell.py."""
    m = re.search(r'FIRSTBOOT_CHIP_JS = """(.*?)"""', js_source, re.S)
    if not m:
        print("COULD-NOT-MEASURE: orion-shell.py has no FIRSTBOOT_CHIP_JS")
        sys.exit(3)
    return m.group(1)


def make_root(tmp, state):
    """A filesystem root with the one file the chip reads."""
    d = os.path.join(tmp, "root/var/lib/orion")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "firstboot.json"), "w") as fh:
        json.dump(state, fh)
    return os.path.join(tmp, "root")


def write_state(root, state):
    with open(os.path.join(root, "var/lib/orion/firstboot.json"), "w") as fh:
        json.dump(state, fh)


def state_installing(pct):
    return {"phase": "installing", "net": "up", "wine": "unset",
            "apps": {"adobe": {"state": "done"}, "capcut": {"state": "done"},
                     "flutter": {"state": "downloading %s" % pct},
                     "steam": {"state": "waiting"}, "vlc": {"state": "waiting"}}}


def serve(tmp, root):
    src = open(HOST_PY).read()
    src = src.replace('FS_ROOT = "/"', 'FS_ROOT = %r' % root)
    src = src.replace('WWW = "/opt/orion/www"', 'WWW = %r' % SHELL_DIR)
    src = src.replace('APPS_D = "/usr/share/orion/apps.d"', 'APPS_D = %r' % os.path.join(tmp, "no-apps"))
    src = src.replace('TOOLS_D = "/usr/share/orion/tools.d"', 'TOOLS_D = %r' % os.path.join(tmp, "no-tools"))
    path = os.path.join(tmp, "host.py")
    open(path, "w").write(src)
    port = 8813
    log = open(os.path.join(tmp, "host.log"), "wb")
    p = subprocess.Popen([sys.executable, path, "--www", SHELL_DIR, "--port", str(port)],
                         stdout=log, stderr=log, cwd=tmp)
    for _ in range(40):
        try:
            urllib.request.urlopen("http://127.0.0.1:%d/api/health" % port, timeout=1).read()
            return p, port
        except Exception:
            time.sleep(0.15)
    p.terminate()
    print("COULD-NOT-MEASURE: the host did not come up")
    sys.exit(3)


def read_chip(c, port, settle=6.0):
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:%d/index.html" % port})
    time.sleep(settle)
    c.js("(()=>{const b=document.querySelector('#os .skip');if(b){b.click();return 1}return 0})()")
    time.sleep(1.5)
    return chip_now(c)


def chip_now(c):
    return c.js("""(()=>{const e=document.getElementById('fbc');
      if(!e) return {there:false};
      const st=getComputedStyle(e);
      return {there:true, visible:(st.display!=='none'&&e.offsetWidth>0), text:(e.textContent||'').trim(),
              bar:!!document.querySelector('#tbar .r')}})()""")


def shot(c, path):
    r = c.cmd("Page.captureScreenshot", {"format": "png"})
    open(path, "wb").write(base64.b64decode(r["data"]))


def run(js, root, outdir, tag):
    """One pass: install state, then a moved percentage, then complete."""
    p, port = serve(tempfile.mkdtemp(dir=tempfile.gettempdir()), root)
    c = cdp.Chrome(1440, 900, port=9741)
    got = {}
    try:
        c.setup()
        c.cmd("Page.addScriptToEvaluateOnNewDocument", {"source": js})
        write_state(root, state_installing("41%"))
        got["first"] = read_chip(c, port)
        shot(c, os.path.join(outdir, "%s-1-installing.png" % tag))
        write_state(root, state_installing("67%"))
        time.sleep(5.5)
        got["moved"] = chip_now(c)
        shot(c, os.path.join(outdir, "%s-2-moved.png" % tag))
        # Arabic is what he reads first: the chip must speak it when the shell is RTL.
        c.js("(()=>{const d=document.documentElement;d.setAttribute('dir','rtl');d.lang='ar';return 1})()")
        time.sleep(5.5)
        got["arabic"] = chip_now(c)
        shot(c, os.path.join(outdir, "%s-2b-arabic.png" % tag))
        write_state(root, {"phase": "complete", "net": "up", "wine": "skipped",
                           "apps": {"adobe": {"state": "done"}, "flutter": {"state": "done"}}})
        time.sleep(5.5)
        got["done"] = chip_now(c)
        shot(c, os.path.join(outdir, "%s-3-complete.png" % tag))
    finally:
        try:
            c.close()
        except Exception:
            pass
        p.terminate()
    return got


def judge(got, outdir):
    """Every claim, measured. Returns the list of failures."""
    bad = []
    f, m, d = got["first"], got["moved"], got["done"]
    a = got.get("arabic") or {}
    print("  installing: %s" % json.dumps(f, ensure_ascii=False))
    print("  moved:      %s" % json.dumps(m, ensure_ascii=False))
    print("  arabic:     %s" % json.dumps(a, ensure_ascii=False))
    print("  complete:   %s" % json.dumps(d, ensure_ascii=False))
    if a and a.get("visible") and not any('\u0600' <= ch <= '\u06ff' for ch in a.get("text", "")):
        bad.append("the chip stayed in English with the shell in Arabic: %r" % a.get("text"))
    if not f.get("there") or not f.get("visible"):
        bad.append("no chip on the bar while the first boot was installing")
    elif "41%" not in f.get("text", ""):
        bad.append("the chip did not carry the percentage: %r" % f.get("text"))
    if m.get("text") == f.get("text"):
        bad.append("the chip did not move when the download did: %r then %r"
                   % (f.get("text"), m.get("text")))
    if not d.get("there"):
        bad.append("the chip was removed from the page instead of hidden")
    elif d.get("visible"):
        bad.append("the chip was still showing after the first boot said complete: %r" % d.get("text"))
    return bad


def main():
    outdir = os.environ.get("ORION_CHIP_OUT") or tempfile.mkdtemp(prefix="chip-")
    os.makedirs(outdir, exist_ok=True)
    js = lift(open(os.path.join(SHELL_DIR, "orion-shell.py")).read())

    # 1. the shipped text
    root = make_root(tempfile.mkdtemp(prefix="chiproot-"), state_installing("41%"))
    print("shipped text:")
    bad = judge(run(js, root, outdir, "shipped"), outdir)

    # 2. planted defect: never hides when the machine is complete
    never_hides = js.replace("function hide(){var c=place();if(c){c.style.display='none';c.textContent=''}}",
                             "function hide(){return}")
    if never_hides == js:
        print("COULD-NOT-MEASURE: could not plant the never-hides defect (the line moved)")
        return 3
    root2 = make_root(tempfile.mkdtemp(prefix="chiproot-"), state_installing("41%"))
    print("planted defect, never hides:")
    bad2 = judge(run(never_hides, root2, outdir, "never-hides"), outdir)

    # 3. planted defect: never appears
    never_shows = js.replace("function show(t){var c=place();if(!c)return;",
                             "function show(t){var c=place();if(!c)return;if(1)return;")
    if never_shows == js:
        print("COULD-NOT-MEASURE: could not plant the never-shows defect")
        return 3
    root3 = make_root(tempfile.mkdtemp(prefix="chiproot-"), state_installing("41%"))
    print("planted defect, never shows:")
    bad3 = judge(run(never_shows, root3, outdir, "never-shows"), outdir)

    ok = True
    if bad:
        ok = False
        for b in bad:
            print("FAIL  " + b)
    if not bad2:
        ok = False
        print("FAIL  the never-hides copy passed: the check cannot trip")
    else:
        print("ok    the never-hides copy tripped it: %s" % bad2[0])
    if not bad3:
        ok = False
        print("FAIL  the never-shows copy passed: the check cannot trip")
    else:
        print("ok    the never-shows copy tripped it: %s" % bad3[0])
    print("frames in %s" % outdir)
    if ok:
        print("ok    the chip shows the count and the percentage, moves with it, and hides when the machine is complete")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
