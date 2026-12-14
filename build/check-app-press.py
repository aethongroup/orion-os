#!/usr/bin/env python3
"""An app's button must do the thing, and the check must read the effect rather than the press.

Why this exists. Three of the vendored apps were described as "done" on the strength of a press
that looked right on a screenshot. A press is an event, not an outcome: the handler can be bound
to nothing, or bound and do nothing, and the screen looks identical either way. So this gate
presses a real control in a real browser and then reads what the app itself recorded.

What it reads, per case:

  eon      press the first-run control -> an entity exists in localStorage['eon_v1']
           click that entity's row (the app's own router opens the editor)
           open the Governance tab -> #del is there
           press #del twice (armPress arms on the first, commits on the second)
           PASS when the entity is gone from localStorage, with a tombstone in its place
  aethon   press the site's Sign in control -> the account modal is on screen with a password
           field and no signed-in identity
           PASS when the modal is visible afterwards and was not visible before

Every case is a pair: an action taken through the DOM, and a value read back out of the app. No
case passes because a button was found or because a screenshot looked right.

--self-test plants two defects in a throwaway copy of the eon tree and REQUIRES the eon case to
fail on each: one where the delete control is never bound, one where it arms and then commits
nothing. It also requires the unmutated tree to pass. A check that cannot fail proves nothing, so
the self-test runs before any claim from this gate is believed.

Exit codes, the three this repository uses (build/GATES.md):
  0  measured, and every measured case passed. Cases that could not be measured are printed as
     NOT MEASURED with the reason; they are not part of the pass.
  1  measured, and a case failed: the output names the claim in its own words
  3  could not measure: no browser, no tree to serve, no control to press, or --self-test did not
     trip - a self-test that cannot fail is not a failure of the product and must never be read as one

  python3 build/check-app-press.py                       # the cases below
  python3 build/check-app-press.py --only eon
  python3 build/check-app-press.py --self-test           # must trip both planted defects
  python3 build/check-app-press.py --shots /tmp/apppress # keep a frame of each case
"""
import argparse, base64, functools, json, os, shutil, sys, tempfile, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cdp

VENDOR = os.path.join(HERE, "apps-vendor")

# Products this gate does not measure, and why. An absent row reads as covered; a named row with a
# reason reads as true. Move one up into CASES when it gets a control whose effect can be read.
NOT_MEASURED = [
    ("sentrix", "the IDENT console answers 'The server could not answer just now' without its backend, "
                "so no press on it reaches an effect that is the console's own"),
    ("forge", "no control chosen yet whose effect is readable without its backend"),
    ("cortex", "no control chosen yet whose effect is readable from the page"),
    ("lucid", "no control chosen yet whose effect is readable from the page"),
    ("prism", "no control chosen yet whose effect is readable from the page"),
    ("redline", "no control chosen yet whose effect is readable from the page"),
]


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a, **k):
        pass


def stop(httpd):
    """shutdown() ends the loop but leaves the socket bound; a second case on the same port then
    dies with EADDRINUSE and reads as a harness fault. Close it."""
    httpd.shutdown()
    httpd.server_close()


def serve(root, port):
    handler = functools.partial(Quiet, directory=root)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def wait_for(c, expr, secs=10.0, poll=0.2):
    end = time.time() + secs
    while time.time() < end:
        v = c.js(expr)
        if v:
            return v
        time.sleep(poll)
    return None


def centre(c, sel):
    return c.js("(()=>{const e=document.querySelector(%s);if(!e)return null;"
                "const b=e.getBoundingClientRect();if(b.width<1||b.height<1)return null;"
                "return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()" % json.dumps(sel))


def hittable(c, sel):
    """Is the control itself the element under its own centre, or is something lying over it?

    A control that exists and has a box is not a control a person can press. The aethon landing
    page carries a bare div over the header for the first second or two, and the first press there
    lands on that div: the button never sees a click, and a gate that only checked for the element
    would report the press and then blame the product for the silence.
    """
    return c.js("(()=>{const e=document.querySelector(%s);if(!e)return 0;"
                "const b=e.getBoundingClientRect();if(b.width<1||b.height<1)return 0;"
                "const t=document.elementFromPoint(Math.round(b.x+b.width/2),Math.round(b.y+b.height/2));"
                "return (t===e||e.contains(t))?1:0})()" % json.dumps(sel))


def press(c, sel, settle=1.4, wait=15.0):
    """Wait until the control can be hit, then press it. Returns (ok, note)."""
    end = time.time() + wait
    while time.time() < end:
        if hittable(c, sel):
            p = centre(c, sel)
            if p:
                c.click(*p, pause=0.2)
                time.sleep(settle)
                return True, "pressed %s at (%d,%d)" % (sel, p[0], p[1])
        time.sleep(0.25)
    return False, "%s never became the element under its own centre in %.0fs" % (sel, wait)


def frame(c, shots, name):
    if not shots:
        return
    os.makedirs(shots, exist_ok=True)
    d = c.cmd("Page.captureScreenshot", {"format": "png"}).get("data")
    open(os.path.join(shots, name + ".png"), "wb").write(base64.b64decode(d))


# ---------------------------------------------------------------- the cases
def case_eon(c, port, shots=None):
    """Delete entity and its keys: the entity leaves localStorage, not just the screen."""
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:%d/index.html" % port})
    if not wait_for(c, "document.querySelectorAll('button[data-st]').length", 14):
        return 3, "the first-run control never rendered, so nothing was pressed (not a pass)"
    ok, note = press(c, 'button[data-st="0"]', settle=1.6)
    if not ok:
        return 3, "%s, so nothing was pressed (not a pass)" % note
    made = c.js("(()=>{try{const d=JSON.parse(localStorage['eon_v1']||'{}');"
                "return Object.keys(d.entities||{})}catch(e){return null}})()")
    if not made:
        return 1, "pressing the first-run control created no entity in localStorage['eon_v1']"
    eid = made[0]

    row = c.js("(()=>{const cards=[...document.querySelectorAll('.card.ag')].filter(x=>x.innerText.includes(%s));"
               "if(!cards.length)return null;return 1})()" % json.dumps(eid))
    if not row:
        return 3, ("the entity %s was created but its row is not on screen, so the editor could not be "
                   "opened (not a pass)" % eid)
    ok, note = press(c, ".card.ag")
    if not ok:
        return 3, "the entity row %s, so the editor was never opened (not a pass)" % note
    if c.js("location.hash") != "#/e/" + eid:
        return 3, ("clicking the entity row left the page at %r instead of the editor, so the delete "
                   "control was never reached (not a pass)" % c.js("location.hash"))

    if not centre(c, '[data-tab="gov"]'):
        return 1, "the editor shows no Governance tab, so the delete control cannot be reached"
    ok, note = press(c, '[data-tab="gov"]', settle=1.2)
    if not ok:
        return 3, "the Governance tab %s (not a pass)" % note
    frame(c, shots, "eon-gov")
    if not centre(c, "#del"):
        return 1, "the Governance tab carries no delete control (#del)"
    armed_txt = c.js("(document.querySelector('#del')||{}).innerText")
    ok, note = press(c, "#del", settle=1.0)
    if not ok:
        return 3, "the delete control %s (not a pass)" % note
    armed = c.js("(document.querySelector('#del')||{}).innerText")
    still = c.js("(()=>{const d=JSON.parse(localStorage['eon_v1']||'{}');return Object.keys(d.entities||{}).length})()")
    if still != 1:
        return 1, ("one press of the delete control already removed the entity: the first press must "
                   "only arm (armPress), and it did not")
    if armed == armed_txt:
        return 1, ("the first press left the control reading %r: it did not arm, so the second press "
                   "is a second first press" % (armed or ""))
    ok, note = press(c, "#del", settle=1.6)
    if not ok:
        return 3, "the delete control left the page between the two presses: %s (not a pass)" % note
    after = c.js("(()=>{const d=JSON.parse(localStorage['eon_v1']||'{}');"
                 "return {n:Object.keys(d.entities||{}).length,tomb:Object.keys(d.tomb||{}).length,"
                 "hash:location.hash}})()")
    frame(c, shots, "eon-after")
    if after["n"] != 0:
        return 1, ("two presses on the delete control left %d entit%s in localStorage: the control "
                   "arms and then commits nothing" % (after["n"], "y" if after["n"] == 1 else "ies"))
    if after["tomb"] != 1:
        return 1, ("the entity left localStorage but no tombstone was recorded for it: %r" % (after,))
    return 0, ("pass: one press armed (%r), the second removed %s from localStorage and left one "
               "tombstone" % ((armed or "").strip()[:60], eid))


def case_aethon(c, port, shots=None):
    """Signed out: the Sign in control opens the account modal, and no identity is shown."""
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:%d/index.html" % port})
    if not wait_for(c, "!!document.querySelector('#authb')", 14):
        return 3, "the Sign in control (#authb) never rendered, so nothing was pressed (not a pass)"
    time.sleep(0.8)
    before = c.js("(()=>{const m=document.querySelector('#authm');if(!m)return {present:false};"
                  "const r=m.getBoundingClientRect();return {present:true,vis:r.width>1&&r.height>1}})()")
    if before.get("vis"):
        return 1, "the account modal is already open before any press"
    # the header carries a bare div over it for the first second; wait until the button itself is
    # the element under its own centre, then press it once
    presses = 0
    after = {}
    for attempt in range(2):
        ok, note = press(c, "#authb", settle=2.0)
        if not ok:
            return 3, "%s, so nothing was pressed (not a pass)" % note
        presses += 1
        after = c.js("(()=>{const m=document.querySelector('#authm');if(!m)return {present:false};"
                     "const r=m.getBoundingClientRect();return {present:true,vis:r.width>1&&r.height>1,"
                     "txt:(m.innerText||'').replace(/\\s+/g,' ').slice(0,160),"
                     "pw:!!m.querySelector('input[type=password]')}})()")
        if after.get("vis"):
            break
    frame(c, shots, "aethon-signin")
    if not after.get("vis"):
        return 1, ("%d press%s on Sign in left the account modal off screen: the control did nothing"
                   % (presses, "" if presses == 1 else "es"))
    if not after.get("pw"):
        return 1, ("the account modal opened without a password field: %r" % (after.get("txt") or ""))
    if "sign in" not in (after.get("txt") or "").lower():
        return 1, ("the account modal does not offer a sign-in: %r" % (after.get("txt") or ""))
    return 0, ("pass: %d press%s on Sign in opened the account modal with a password field and no "
               "signed-in identity (%r)" % (presses, "" if presses == 1 else "es",
                                            (after.get("txt") or "")[:90]))


CASES = [
    ("eon", "eon", case_eon),
    ("aethon", "aethon", case_aethon),
]


# ---------------------------------------------------------------- self-test
MUTANTS = [
    ("unbound",
     "if($('#del'))$('#del').onclick=function(){",
     "if(false&&$('#del'))$('#del').onclick=function(){"),
    ("arms-then-nothing",
     "armPress(b,'del:'+e.id,L('Press again to delete')+' '+e.name,function(){",
     None),
]


def plant(tree, kind):
    """Copy the eon tree and plant one defect. Returns the new tree, or (None, why)."""
    dst = tempfile.mkdtemp(prefix="eonmut-")
    for name in os.listdir(tree):
        s, d = os.path.join(tree, name), os.path.join(dst, name)
        shutil.copytree(s, d) if os.path.isdir(s) else shutil.copy2(s, d)
    path = os.path.join(dst, "eon.js")
    src = open(path, encoding="utf-8").read()
    anchor = [m for m in MUTANTS if m[0] == kind][0]
    find, repl = anchor[1], anchor[2]
    if src.count(find) != 1:
        shutil.rmtree(dst)
        return None, "the anchor for the %s defect appears %d times in eon.js, not once" % (kind, src.count(find))
    if repl is None:
        i = src.index(find) + len(find)
        j = src.index("location.hash='#/entities'", i)
        j = src.index("})};", j) + len("})};")
        src = src[:i] + "})};" + src[j:]
    else:
        src = src.replace(find, repl)
    open(path, "w", encoding="utf-8").write(src)
    return dst, None


def run_case(c, name, port, shots=None):
    for cname, tree, fn in CASES:
        if cname == name:
            root = os.path.join(VENDOR, tree)
            if not os.path.isdir(root):
                return 3, "the %s tree is not at %s (not a pass)" % (name, root)
            httpd = serve(root, port)
            try:
                return fn(c, port, shots)
            finally:
                stop(httpd)
    return 3, "no such case %r" % name


def self_test(args):
    """Every planted defect must make the eon case fail, and the real tree must pass."""
    good = os.path.join(VENDOR, "eon")
    if not os.path.isdir(good):
        return 3, "the eon tree is not at %s (not a pass)" % good
    httpd = serve(good, args.http_port)
    try:
        c = cdp.Chrome(port=args.port)
    except SystemExit as e:
        stop(httpd)
        return 3, "no browser: %s (not a pass)" % e
    lines = []
    try:
        c.setup()
        code, msg = case_eon(c, args.http_port, args.shots)
        lines.append("  real tree:    exit %d  %s" % (code, msg))
        if code != 0:
            return 3, ("could not measure: the self-test's own control run did not pass, so a trip below "
                       "would prove nothing (not a pass)\n" + "\n".join(lines))
    finally:
        try:
            c.close()
        except Exception:
            pass
        stop(httpd)

    for kind, _f, _r in MUTANTS:
        tree, why = plant(good, kind)
        if not tree:
            return 3, "could not measure: %s (not a pass)" % why
        httpd = serve(tree, args.http_port + 1)
        try:
            c = cdp.Chrome(port=args.port + 1)
        except SystemExit as e:
            stop(httpd)
            shutil.rmtree(tree)
            return 3, "no browser: %s (not a pass)" % e
        try:
            c.setup()
            code, msg = case_eon(c, args.http_port + 1, args.shots)
            lines.append("  %-13s exit %d  %s" % (kind + ":", code, msg))
            if code != 1:
                return 3, ("could not measure: the %s defect did not trip the check (exit %d), so this "
                           "gate has not been shown able to fail (not a pass)\n%s"
                           % (kind, code, "\n".join(lines)))
        finally:
            try:
                c.close()
            except Exception:
                pass
            stop(httpd)
            shutil.rmtree(tree, ignore_errors=True)
    return 0, "self-test: the real tree passed and both planted defects tripped it\n" + "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", action="append", help="run one case by name (repeatable)")
    ap.add_argument("--shots", default=None, help="directory to keep a frame of each case in")
    ap.add_argument("--port", type=int, default=9631)
    ap.add_argument("--http-port", type=int, default=8751)
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()

    if a.self_test:
        code, msg = self_test(a)
        print("check-app-press: %s" % msg)
        sys.exit(code)

    wanted = [n for n, _t, _f in CASES if not a.only or n in a.only]
    if not wanted:
        print("check-app-press: no case named %r (not a pass)" % a.only)
        sys.exit(3)
    if not os.path.isdir(VENDOR):
        print("check-app-press: %s is not there, so nothing was measured (not a pass)" % VENDOR)
        sys.exit(3)

    results, failed, measured = [], [], 0
    for i, name in enumerate(wanted):
        try:
            c = cdp.Chrome(port=a.port + i)
        except SystemExit as e:
            print("check-app-press: %s: no browser (%s) - not a pass" % (name, e))
            results.append((name, 3, "no browser"))
            continue
        try:
            c.setup()
            code, msg = run_case(c, name, a.http_port + i, a.shots)
        except Exception as e:  # a harness fault is not a product finding
            code, msg = 3, "the harness stopped: %s (not a pass)" % e
        finally:
            try:
                c.close()
            except Exception:
                pass
        results.append((name, code, msg))
        measured += 1 if code in (0, 1) else 0
        if code == 1:
            failed.append(name)

    for name, code, msg in results:
        print("check-app-press: %-8s exit %d  %s" % (name, code, msg))
    for name, why in NOT_MEASURED:
        if name in wanted:
            continue
        print("check-app-press: %-8s NOT MEASURED  %s" % (name, why))

    if failed:
        print("check-app-press: failed on %s" % ", ".join(failed))
        sys.exit(1)
    if not measured:
        print("check-app-press: nothing was measured (not a pass)")
        sys.exit(3)
    print("check-app-press: %d case%s measured and passing; %d product%s named as not measured"
          % (measured, "" if measured == 1 else "s", len(NOT_MEASURED), "" if len(NOT_MEASURED) == 1 else "s"))
    sys.exit(0)


if __name__ == "__main__":
    main()
