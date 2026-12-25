#!/usr/bin/env python3
"""The shell page's inline scripts must parse.

A patch that applies cleanly is not a patch that produces a working page. `patch` asks
whether the context lines match, which is a question about text; the browser asks whether
the result parses, which is a question about the page. On 2026-12-22 the re-vendor applied
build/shell-patches/0001-drop-the-builtin-files-app.patch, the patch applied cleanly, and
the line it added was

    term:{{k:'a_term',w:600,h:420,r:renderTerm,notif:1},notes:{...

one brace too many. The whole inline script died at parse time, so the shell never built a
desktop, and the first thing that noticed was a palette check inside a 96-minute ISO build.
This asks the second question at the moment the page is written.

    python3 build/check-shell-parses.py                 # the vendored shell page
    python3 build/check-shell-parses.py --file PAGE     # any page

Exit: 0 the page parses, 1 it does not (naming the line in the page), 3 could not run
(no node on this machine, so nothing was parsed and nothing may be claimed).
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell/index.html")

# An inline script: no src attribute, so the browser parses it as part of the page.
SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.I | re.S)


def blocks(page):
    """(start line in the page, is a module, body) for every inline script."""
    out = []
    for m in SCRIPT.finditer(page):
        attrs, body = m.group(1), m.group(2)
        if re.search(r"\bsrc\s*=", attrs, re.I):
            continue
        if not body.strip():
            continue
        line = page.count("\n", 0, m.start(2)) + 1
        is_module = re.search(r'type\s*=\s*["\']?module', attrs, re.I) is not None
        out.append((line, is_module, body))
    return out


def node():
    for name in ("node", "nodejs"):
        path = shutil.which(name)
        if path:
            return path
    return None


def check(page_text, node_bin, label):
    """[] when every inline script parses, else one sentence per script that does not."""
    bad = []
    for line, is_module, body in blocks(page_text):
        suffix = ".mjs" if is_module else ".js"
        fd, path = tempfile.mkstemp(suffix=suffix)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(body)
            r = subprocess.run([node_bin, "--check", path], capture_output=True, text=True)
        finally:
            try:
                os.unlink(path)
            except OSError:
                pass
        if r.returncode != 0:
            # node counts lines inside the block; the page's own line is what a person opens.
            err = (r.stderr or "").splitlines()
            inside, why = 0, ""
            for i, ln in enumerate(err):
                m = re.search(r"\.m?js:(\d+)$", ln.strip())
                if m:
                    inside = int(m.group(1))
                if "SyntaxError" in ln or "Error:" in ln:
                    why = ln.strip()
                    break
            where = (line + inside - 1) if inside else line
            bad.append("%s: the inline script starting at line %d does not parse, at page line %d: %s"
                       % (label, line, where, (why or (err[0] if err else ""))[:300]))
    return bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default=DEFAULT)
    a = ap.parse_args()
    try:
        with open(a.file, encoding="utf-8") as fh:
            page = fh.read()
    except OSError as exc:
        print("COULD-NOT-RUN: cannot read %s: %s" % (a.file, exc), file=sys.stderr)
        return 3
    node_bin = node()
    if not node_bin:
        # Nothing was parsed, so nothing may be claimed. A re-vendor that cannot parse the
        # page it just wrote must not record it as good.
        print("COULD-NOT-RUN: no node on this machine, so %s was not parsed" % a.file,
              file=sys.stderr)
        return 3
    bad = check(page, node_bin, os.path.basename(a.file))
    if bad:
        for line in bad:
            print(line, file=sys.stderr)
        print("\nA patch that applies cleanly is not a patch that produces a working page.",
              file=sys.stderr)
        return 1
    n = len(blocks(page))
    print("ok: %d inline script(s) in %s parse" % (n, a.file))
    return 0


if __name__ == "__main__":
    sys.exit(main())
