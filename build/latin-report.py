#!/usr/bin/env python3
"""Turn the Latin-text findings into a list somebody can work from.

build/check-latin-chrome.mjs reads what actually reaches the screen in a non-English
session; it knows the text and the surface, not the file the text came from. This walks
the shell tree and finds each string, so a row says where to fix it, and writes two
things:

  build/latin-baseline.json  the frozen list the gate reads: every string that is
                             English today, with its file and line. The gate is red for
                             anything not on it, and rows are deleted from it as they are
                             fixed, never added.
  the report file            one row per string: locale, surface, text, file, line.

    python3 build/latin-report.py /tmp/latin.json --csv /tmp/latin-findings.csv
    python3 build/latin-report.py /tmp/latin.json --write-baseline
"""
import argparse
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CHROOT = os.path.join(HERE, "live/includes.chroot")
SHELL = os.path.join(CHROOT, "usr/share/orion/shell")
EXTRA = [os.path.join(CHROOT, "usr/local/bin"), os.path.join(CHROOT, "usr/share/orion/apps")]


def tree_files():
    out = []
    for root in [SHELL] + EXTRA:
        for dirpath, _dirs, names in os.walk(root):
            for name in sorted(names):
                if name.endswith((".html", ".js", ".mjs", ".py", ".json")):
                    out.append(os.path.join(dirpath, name))
    return out


def locate(text, files):
    """The file and line a visible string comes from.

    Exact match first. Then the longest leading run of words, because a rendered string
    can carry a value in it ("Welcome, Abdelrhman Kotb" is a template with a name). When
    neither is found the string is built at runtime and no source line owns it, which is
    itself worth knowing.
    """
    words = text.split()
    for attempt in (text, " ".join(words[:5]), " ".join(words[:3])):
        if len(attempt) < 4:
            continue
        for path in files:
            try:
                with open(path, encoding="utf-8", errors="replace") as fh:
                    for n, line in enumerate(fh, 1):
                        if attempt in line:
                            return os.path.relpath(path, CHROOT), n
            except OSError:
                continue
    return "(built at runtime)", 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("findings", help="the JSON build/check-latin-chrome.mjs --json=... wrote")
    ap.add_argument("--csv", help="where to write the report for whoever fixes the shell")
    ap.add_argument("--write-baseline", action="store_true",
                    help="rewrite build/latin-baseline.json from these findings")
    args = ap.parse_args(argv[1:])

    try:
        rows = json.load(open(args.findings, encoding="utf-8")).get("rows") or []
    except Exception as exc:  # noqa: BLE001
        # The gate writes its findings only when it got as far as reading the shell. No file
        # means it could not look, and the gate's own exit code already says so; a stack trace
        # from the report would bury that under a second failure.
        print("report: no findings at %s (%s) - the gate did not get far enough to write them" % (args.findings, exc))
        return 0
    files = tree_files()
    cache = {}
    merged = {}
    for row in rows:
        text = row["text"]
        if text not in cache:
            cache[text] = locate(text, files)
        key = (row["locale"], text)
        entry = merged.setdefault(key, {"locales": set(), "surfaces": set(), "file": cache[text][0],
                                        "line": cache[text][1], "text": text})
        entry["surfaces"].add(row.get("surface") or "?")
        entry["locales"].add(row["locale"])

    out = []
    for (_locale, text), entry in sorted(merged.items(), key=lambda kv: (kv[1]["file"], kv[1]["line"], kv[0][1])):
        out.append({
            "locale": ",".join(sorted(entry["locales"])),
            "surface": ",".join(sorted(entry["surfaces"])),
            "text": text,
            "file": entry["file"],
            "line": entry["line"],
        })

    print("%d finding(s): %d distinct string(s)" % (len(rows), len(out)))
    by_file = {}
    for row in out:
        by_file[row["file"]] = by_file.get(row["file"], 0) + 1
    for name, n in sorted(by_file.items(), key=lambda kv: -kv[1]):
        print("  %-52s %3d" % (name, n))

    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["locale", "surface", "text", "file", "line"])
            for row in out:
                w.writerow([row["locale"], row["surface"], row["text"], row["file"], row["line"]])
        print("report: %s" % args.csv)

    if args.write_baseline:
        # one row per (locale, text): that is what the gate compares against
        rows_out = []
        for row in out:
            for locale in row["locale"].split(","):
                rows_out.append({"locale": locale, "text": row["text"],
                                 "file": row["file"], "line": row["line"]})
        rows_out.sort(key=lambda r: (r["locale"], r["file"], r["line"], r["text"]))
        path = os.path.join(HERE, "latin-baseline.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({
                "_note": ("Strings that reach a non-English ORION screen in English, as measured by "
                          "build/check-latin-chrome.mjs on 2026-12-09. This list only shrinks: fix a "
                          "string, delete its row. Adding a row hides a new defect."),
                "rows": rows_out,
            }, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        print("baseline: %s (%d rows)" % (path, len(rows_out)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
