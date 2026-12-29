#!/usr/bin/env python3
"""A FILL MUST NOT MOVE BYTES IT DID NOT WRITE, AND THE PACKS DO NOT SHARE A FORMAT.

Measured 2026-12-29, orion-web 38027923d. lang/ar.json is 95,331 bytes, sha256 55ce3144..., and it is
pretty-printed: json.dumps(doc, ensure_ascii=False, indent=1) + "\n" reproduces it byte for byte. lang/de.json,
fr, ja and sw are one compact line with no trailing newline, and only separators=(",", ":") reproduces them.

build/shell-fills.py wrote every pack compact. So a fill of six cells in ar.json re-serialised all 1,329 of
them, and revert() then restored every cell to the upstream value and still produced 5c9ad933 instead of
55ce3144. The provenance gate said "lang/ar.json with the fills reverted is 5c9ad933, not the upstream
55ce3144" - true, and it named the wrong thing: the cells were right and the bytes were not.

This drives the writer itself, in both formats, and refuses a third one it has not been taught:

  1. a pretty pack stays pretty through a write, byte for byte, and a compact pack stays compact;
  2. a fill on a pretty pack and the revert of that fill land back on the exact bytes they started from;
  3. a file in a serialisation the writer cannot reproduce is REFUSED, not rewritten in its favourite shape.

Exit codes: 0 the writer keeps each pack's own serialisation, 1 it does not (named), 3 nothing was measured.
"""
import hashlib
import importlib.util
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODULE = os.path.join(ROOT, "build", "shell-fills.py")


def load_module():
    spec = importlib.util.spec_from_file_location("shell_fills", MODULE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


DOC = {"_meta": {"date": "2026-12-29", "hand": ["a_about"]}, "a_about": "حول", "a_arc": "قوس"}


def main():
    fills = load_module()
    problems = []
    pretty = json.dumps(DOC, ensure_ascii=False, indent=1) + "\n"
    compact = json.dumps(DOC, ensure_ascii=False, separators=(",", ":"))

    work = tempfile.mkdtemp()
    for label, original in (("pretty", pretty), ("compact", compact)):
        path = os.path.join(work, label + ".json")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(original)
        if fills.serialisation_of(original.encode("utf-8")) is None:
            problems.append("the writer cannot reproduce a %s pack it was handed, so it would refuse a file "
                            "the site serves" % label)
            continue
        doc = json.loads(original)
        doc["a_new"] = "جديد"
        fills._write(path, doc)
        written = open(path, encoding="utf-8").read()
        if label == "pretty" and not written.endswith("\n"):
            problems.append("a pretty pack lost its trailing newline when a fill wrote it")
        if label == "pretty" and written.count("\n") < 3:
            problems.append("a pretty pack was written on one line: %r" % written[:80])
        if label == "compact" and "\n" in written:
            problems.append("a compact pack was written across lines: %r" % written[:80])
        # the round trip: write the original cells back and require the exact bytes we started with
        fills._write(path, json.loads(original))
        back = open(path, encoding="utf-8").read()
        if digest(back) != digest(original):
            problems.append("a %s pack did not come back byte-identical after a write of its own cells "
                            "(%s -> %s)" % (label, digest(original)[:12], digest(back)[:12]))

    unknown = json.dumps(DOC, ensure_ascii=False, indent=4) + "\n"
    path = os.path.join(work, "unknown.json")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(unknown)
    try:
        fills._write(path, json.loads(unknown))
    except SystemExit as exc:
        if "REFUSED" not in str(exc):
            problems.append("a file in an unknown serialisation was refused without saying so: %s" % exc)
        if open(path, encoding="utf-8").read() != unknown:
            problems.append("a file in an unknown serialisation was rewritten anyway")
    else:
        problems.append("a file in an unknown serialisation was rewritten in the writer's favourite shape "
                        "instead of being refused - a new format upstream would be flattened in silence")

    for problem in problems:
        print("FAIL: %s" % problem, file=sys.stderr)
    if problems:
        return 1
    print("PASS: a pretty pack stays pretty and a compact pack stays compact through a write; each comes back "
          "byte-identical when its own cells are written back; and a serialisation the writer was not taught "
          "is refused rather than flattened")
    return 0


if __name__ == "__main__":
    sys.exit(main())
