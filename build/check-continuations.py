#!/usr/bin/env python3
"""A comment inside a backslash-continued command is a comment that runs.

WHY THIS EXISTS. On 2026-12-17 a five-line explanation was inserted between two lines of the
`lb config` invocation in build/build.sh, each line of the command ending in a backslash. A comment
in the middle of a continued command is not a comment: bash joined the text into the argument list,
the chain broke, and the build died four minutes in with

    build/build.sh: line 132: --memtest: command not found

which names an argument, not the file the comment was written in, so it reads as a broken option
rather than as a misplaced paragraph. Nothing about the edit looked wrong in review, because the
comment was true and in the right place to read - just not in the right place to run.

This finds every line that ends in a backslash whose next line begins with a comment, in every shell
script this repository runs. It is a text check on purpose: the defect is textual, it is invisible to
`bash -n`, and it costs nothing to look.

Exit codes: 0 clean, 1 a comment inside a continued command, 3 nothing was measured.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = {".git", "node_modules", "output", "lang-fill"}


def scripts():
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP]
        for name in files:
            if not name.endswith((".sh", ".hook", ".hook.binary", ".chroot", ".binary")):
                continue
            path = os.path.join(base, name)
            try:
                with open(path, encoding="utf-8", errors="replace") as fh:
                    first = fh.readline()
            except OSError:
                continue
            if not (first.startswith("#!") and "sh" in first):
                continue
            yield path


def main():
    found = []
    looked = 0
    for path in scripts():
        looked += 1
        try:
            lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
        except OSError:
            continue
        for i, line in enumerate(lines[:-1]):
            stripped = line.strip()
            # A backslash at the end of a COMMENT continues nothing: both lines are comments and bash
            # never sees either. Only a backslash at the end of a command line joins the next one.
            if stripped.startswith("#") or not line.rstrip().endswith("\\"):
                continue
            nxt = lines[i + 1].strip()
            if nxt.startswith("#"):
                found.append((os.path.relpath(path, ROOT), i + 2, nxt[:70]))
    if looked == 0:
        print("COULD-NOT-RUN: no shell script was found to check, so nothing was measured")
        return 3
    if found:
        print("FAIL: %d comment(s) sit inside a backslash-continued command, where they are arguments:" % len(found))
        for path, line, text in found:
            print("  %s:%d  %s" % (path, line, text))
        print("  Move the comment above the command. A comment inside a continued command is a comment that runs.")
        return 1
    print("PASS: %d shell script(s), no comment sits inside a continued command" % looked)
    return 0


if __name__ == "__main__":
    sys.exit(main())
