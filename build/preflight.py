#!/usr/bin/env python3
"""Everything the build checks before it spends four hours, run in seconds.

This exists because of a day of builds that never reached a boot test. Two died on the shell pin and
two on a seed that did not carry a setting the shell had started defaulting - each one found by
reading the log of a build that had already run. The checks were all there. Nothing ran them until
the build did.

So they run here first, in the order the build meets them, and dispatch-build.sh refuses to ask for
a build unless this exits 0. What it does NOT cover is the checks that need the network (the app
pin crawl, the shell tip against the site): those belong to the build, which has a token and a
fresh crawl, and a preflight that reimplemented them would be checking its own copy.

Exit 0 everything passed, 1 something did not and the line above says which.
  preflight.py [--allow-behind]
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

CHECKS = [
    # what a person reads, and what the image ships
    ("no signing keys in the tree", ["bash", "tools/ci/no-keystores.sh"]),
    ("every file a person reads carries the product name", ["python3", "build/check-brand.py"]),
    ("every asset the shell names is in the tree", ["python3", "build/check-shell-assets.py"]),
    ("the palette seed carries the shell's defaults", ["python3", "build/check-shell-seed.py"]),
    ("the palettes are legible in both themes", ["python3", "build/check-palettes.py", "--quiet"]),
    ("the shell's commands are implemented", ["python3", "build/check-shell-commands.py"]),
    ("the credits name what the image ships", ["python3", "build/check-credit.py"]),
    ("the Android runtime's tree half", ["python3", "build/check-android-runtime.py"]),
    # A step that runs a proof may not throw its exit code away without saying why.
    ("a workflow does not discard a step's verdict", ["python3", "build/check-workflow-hygiene.py"]),
    # And the reason has to say what decides, not merely be a comment: the rule's own cases, so a
    # relaxation of it is caught here rather than by the next person reading the file.
    ("the || true rule refuses a reason that says nothing",
     ["python3", "build/check-workflow-hygiene.py", "--self-test"]),
    # The menu's label and the installer's answers are two statements of intent.
    ("every boot entry names its own preseed", ["python3", "build/check-boot-entries.py"]),
]


def run(name, cmd):
    try:
        r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=180)
    except subprocess.TimeoutExpired:
        print("FAIL %-52s timed out after 180s" % name)
        return False
    tail = (r.stdout + r.stderr).strip().splitlines()
    if r.returncode == 0:
        print("PASS %-52s %s" % (name, tail[-1][:90] if tail else ""))
        return True
    print("FAIL %-52s exit %d" % (name, r.returncode))
    for line in tail[-6:]:
        print("       %s" % line[:150])
    return False


def syntax():
    """A shell script with a syntax error is a build that dies at minute three."""
    bad = []
    for base in ("build", "build/live/hooks/live"):
        for f in sorted(os.listdir(os.path.join(ROOT, base))):
            path = os.path.join(ROOT, base, f)
            if not os.path.isfile(path):
                continue
            if f.endswith(".sh") or ".hook." in f:
                r = subprocess.run(["bash", "-n", path], capture_output=True, text=True)
                if r.returncode != 0:
                    bad.append((path, r.stderr.strip().splitlines()[:2]))
            elif f.endswith(".py"):
                # compile() rather than py_compile: py_compile writes a __pycache__ next to the
                # file, and the Android gate refuses a tree carrying one - so a syntax check that
                # used it would fail the next check for having run.
                try:
                    compile(open(path, encoding="utf-8", errors="replace").read(), path, "exec")
                except SyntaxError as exc:
                    bad.append((path, [str(exc)]))
    if bad:
        print("FAIL %-52s %d file(s) do not parse" % ("every build script parses", len(bad)))
        for path, err in bad[:4]:
            print("       %s: %s" % (os.path.relpath(path, ROOT), " ".join(err)[:120]))
        return False
    print("PASS %-52s" % "every build script parses")
    return True


def main():
    behind = "--allow-behind" in sys.argv
    ok = all([run(name, cmd) for name, cmd in CHECKS]) and syntax()
    if not ok:
        print("REFUSED: the tree does not pass its own checks, so no build was asked for")
        return 1
    if behind:
        print("NOTE  --allow-behind: the shell pin may be behind the site, which the build will say")
    print("READY: every check that runs in seconds passed; the build can be asked for")
    return 0


if __name__ == "__main__":
    sys.exit(main())
