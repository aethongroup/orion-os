#!/usr/bin/env python3
"""No file may define the same function twice.

Python does not complain: the second definition wins, silently, and every call that was
written against the first one keeps compiling and then fails at run time or, worse,
calls something that means a different thing.

That is not hypothetical. Commit 886f7ee added a helper called why_of to
orion-firstboot, where a why_of already existed with a different signature. The file
still parsed, the diff still read correctly, and the damage only appeared in the first
boot's window: build_ui called why_of(app), got the new three-argument function, raised
TypeError, and the machine never wrote its state file at all - so a whole run reported
"the first boot had not written its state yet" and every stage behind it went unproven.

The check reads every Python file this repo ships, including the ones under
includes.chroot that have no .py suffix, and fails on a repeated top-level name.

  check-duplicate-defs.py [paths...]     exit 0 pass, 1 a file defines a name twice
"""
import ast
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def python_files(paths):
    for base in paths:
        if os.path.isfile(base):
            yield base
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if d not in ("__pycache__", ".git")]
            for name in filenames:
                full = os.path.join(dirpath, name)
                if name.endswith(".py"):
                    yield full
                    continue
                # The chroot's programs are Python with no suffix; read the shebang.
                try:
                    with open(full, "rb") as fh:
                        head = fh.readline(120)
                except OSError:
                    continue
                if b"python" in head and head.startswith(b"#!"):
                    yield full


def duplicates(path):
    try:
        with open(path, "rb") as fh:
            tree = ast.parse(fh.read(), filename=path)
    except (OSError, SyntaxError) as exc:
        return [("(does not parse)", 0, 0, str(exc))]
    seen, bad = {}, []
    for node in tree.body:
        names = []
        # Only definitions. A module-level name assigned twice is ordinary code - a
        # default that is computed, then replaced - and flagging it would make this
        # check noise, which is how a check stops being read.
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.append(node.name)
        for name in names:
            if name in seen:
                bad.append((name, seen[name], node.lineno, ""))
            else:
                seen[name] = node.lineno
    return bad


def main(argv):
    paths = argv[1:] or [os.path.join(ROOT, "build")]
    checked = 0
    failed = 0
    for path in python_files(paths):
        checked += 1
        rel = os.path.relpath(path, ROOT)
        for name, first, again, note in duplicates(path):
            failed += 1
            if note:
                print("FAIL: %s: %s" % (rel, note))
            else:
                print("FAIL: %s defines %s twice (line %d and line %d): the second one "
                      "wins, and every call written against the first keeps compiling"
                      % (rel, name, first, again))
    if failed:
        print("\nFAIL: %d name(s) defined more than once. A file that defines a function "
              "twice has one function and two meanings." % failed)
        return 1
    print("PASS: %d Python files checked, no file defines a top-level name twice" % checked)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
