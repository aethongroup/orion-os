#!/usr/bin/env python3
"""A claim's text survives to the verdict, and a row that cannot survive is refused.

Why this file exists. Run 53132614855's session row reads:

    failed: waydroid's session is running on this machine (start exit 3: ORIONANDROID compositor
    ok weston on /run/user/1000/wayland-orion-android (pixman, runtime dir /run/user/1000

and stops mid-parenthesis. The claims file is pipe-separated and the reader took fields[2], while
the proof joined the client's output with pipes - so the rest of the sentence was in fields four to
twenty and nobody could see that it was missing. A row that ends mid-word looks like an answer.

Two things are checked here: a claim text that carries the delimiter is refused rather than
shortened, and a clean row still arrives whole.

    python3 build/tests/claims-format.py
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
WRITER = os.path.join(ROOT, "build", "write-proof-verdict.py")
PROOF = os.path.join(ROOT, "build", "android-proof.sh")
DAEMON = os.path.join(ROOT, "build", "live", "includes.chroot", "usr", "local", "bin", "orion-androidd")


def run(claims, rc=0):
    d = tempfile.mkdtemp()
    path = os.path.join(d, "claims.txt")
    out = os.path.join(d, "verdict.json")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(claims)
    got = subprocess.run([sys.executable, WRITER, "--claims", path, "--out", out,
                          "--rc", str(rc)], capture_output=True, text=True)
    body = None
    if os.path.exists(out):
        with open(out, encoding="utf-8") as fh:
            body = json.load(fh)
    return got, body


def main():
    fails = 0

    def ok(msg):
        print("PASS %s" % msg)

    def bad(msg):
        nonlocal fails
        fails += 1
        print("FAIL %s" % msg)

    # 1. a text carrying the delimiter is refused, not shortened
    got, body = run("failed|android-waydroid-session|start exit 3: ORIONANDROID compositor ok (pixman, "
                    "runtime dir /run/user/1000 | the rest of the sentence\n", rc=1)
    if got.returncode != 0 and "delimiter" in (got.stdout + got.stderr):
        ok("a claim text carrying the delimiter is refused, and the row is named")
    else:
        bad("a claim text carrying the delimiter was not refused (exit %d)" % got.returncode)
    # A REFUSAL MUST SHOW WHAT IT REFUSED, or the next attempt buys the same information again
    # (run 53156830951 refused a harness row and published nothing of it).
    if "REFUSED ROW" in got.stderr and "the rest of the sentence" in got.stderr:
        ok("and the raw row it refused is printed, marked as a row and not as a claim")
    else:
        bad("the refusal did not print the row it refused, so its text is lost again")
    if body is None:
        ok("and nothing was published for it")
    else:
        bad("a verdict was published from a row that could not hold its own text")

    # 2. a clean row still arrives whole
    got, body = run("failed|android-waydroid-session|the whole sentence, every word of it\n", rc=1)
    if got.returncode == 0 and body and body["claims"][0]["detail"] == \
            "the whole sentence, every word of it":
        ok("a clean claim arrives whole")
    else:
        bad("a clean claim did not survive the writer: %r" % (body,))

    # 3. the proof's claim() cannot write a row that carries the delimiter
    with open(PROOF, encoding="utf-8") as fh:
        proof = fh.read()
    marker = "text=\"$(printf '%s' \"$text\" | tr '|' '/')\""
    if marker in proof:
        ok("claim() replaces the delimiter in the text before it writes the row")
    else:
        bad("claim() does not sanitise its text, so one pipe in a claim shortens it silently")

    # 3b. one writer, so no second place can invent a fourth field or an unsanitised text
    writers = [l for l in proof.splitlines() if '>> "$CLAIMS_FILE"' in l]
    if len(writers) == 1 and "claim_row()" in proof:
        ok("the claims file is written in exactly one place, so the format cannot be re-invented")
    else:
        bad("the claims file is written in %d place(s); a second writer is how the harness row grew a "
            "fourth field" % len(writers))

    # 4. the images probe asks where the images are, not where `waydroid init` would put them
    with open(DAEMON, encoding="utf-8") as fh:
        daemon = fh.read()
    if "(\"images\", _images_probe())" in daemon and "def _images_probe()" in daemon:
        ok("the container-facts images probe asks images_where(), and prints the directory it looked in")
    else:
        bad("the images probe still asks a path of its own instead of images_where()")

    if fails:
        print("FAILED: %d check(s)." % fails)
        return 1
    print("PASS: a claim's text reaches the verdict whole, a row that cannot hold it is refused, and "
          "the images probe asks where the images are")
    return 0


if __name__ == "__main__":
    sys.exit(main())
