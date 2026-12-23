#!/usr/bin/env python3
"""No file in this tree carries a conflict marker.

On 2026-12-23 the merge of android-shell-and-link into main (89145a3c) was pushed with its
conflicts unresolved: nine blocks in four files, and one of them was
build/live/includes.chroot/usr/local/bin/orion-android - a Python program that goes onto the
disc. Nothing between the merge and the proof looked at the tree as text, so the disc was built,
booted, and measured: run 51229702987 failed eight rows with the same "SyntaxError: invalid
syntax" at line 46 and left six unmeasured, and every one of those was a statement about one
file rather than about ORBIT's Android. Forty minutes of a machine to say nothing.

The middle line of a conflict is a bare "=======", which is also how Markdown underlines a
heading, so it is not a marker on its own. A block counts when a start line is followed by a
middle and an end; a start with no end is reported too, because that is a conflict somebody
began to resolve and did not finish.

usage: check-conflict-markers.py [tree-root] [--self-test]
"""
import pathlib
import sys

START = "<<<<<<< "
MIDDLE = "======="
END = ">>>>>>> "
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv"}
MAX_BYTES = 8 * 1024 * 1024


def findings(root):
    root = pathlib.Path(root)
    out = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.relative_to(root).parts):
            continue
        try:
            if path.stat().st_size > MAX_BYTES:
                continue
            text = path.read_bytes().decode("utf-8", "replace")
        except OSError:
            continue
        state = None
        start_line = 0
        for number, line in enumerate(text.split("\n"), 1):
            if state is None and line.startswith(START):
                state, start_line = "start", number
            elif state == "start" and line.rstrip() == MIDDLE:
                state = "middle"
            elif state == "middle" and line.startswith(END):
                out.append((str(path.relative_to(root)), start_line,
                            "conflict block, start line %d to end line %d" % (start_line, number)))
                state = None
        if state is not None:
            out.append((str(path.relative_to(root)), start_line,
                        "conflict block with no end: the marker at line %d was never closed" % start_line))
    return out


def self_test():
    import tempfile
    bad = 0
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        (root / "sub").mkdir()
        (root / "sub" / "tool.py").write_text(
            "a = 1\n<<<<<<< HEAD\nb = 2\n=======\nc = 3\n>>>>>>> branch\n", encoding="utf-8")
        (root / "doc.md").write_text("Title\n=======\n\nbody\n", encoding="utf-8")
        (root / "clean.py").write_text("a = 1\n", encoding="utf-8")
        (root / "open.py").write_text("<<<<<<< HEAD\nb = 2\n", encoding="utf-8")
        got = findings(root)
        names = sorted(f[0] for f in got)
        if names != ["open.py", "sub/tool.py"]:
            print("self-test: expected open.py and sub/tool.py, got %s" % names)
            bad += 1
        for name, line, why in got:
            if name == "sub/tool.py" and line != 2:
                print("self-test: sub/tool.py reported at line %d, expected 2" % line)
                bad += 1
        # a Markdown heading underline is not a marker: nothing may be reported for doc.md
        if "doc.md" in names:
            print("self-test: a Markdown heading underline was reported as a conflict")
            bad += 1
        print("self-test: 3 checks, %d failed" % bad)
    return 1 if bad else 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    root = pathlib.Path(argv[1] if len(argv) > 1 else pathlib.Path(__file__).resolve().parent.parent)
    got = findings(root)
    for name, line, why in got:
        print("%s:%d: %s" % (name, line, why))
    if got:
        print("%d conflict marker(s) in %d file(s): a committed file must never carry one"
              % (len(got), len({g[0] for g in got})))
        return 1
    print("no conflict marker in any file under %s" % root)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
