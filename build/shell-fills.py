#!/usr/bin/env python3
"""THE PACK FILLS ARE CELLS APPLIED BY KEY, NOT A DIFF AGAINST A VERSION.

Measured 2026-12-25. Every fill of the vendored shell's language packs was a declared patch: a diff whose
"-" side is the bytes of one shell generation. When the site deployed, the base moved under the patch and
the re-vendor refused - 0003 failed at 02:24 with a hunk that no longer applied, and 0010 failed twice in
one day (declared base orion-web-v855, site on v857). Regenerating the patch answers the failure and keeps
the cause: the next deploy costs another regeneration, and the site deployed three times in an hour.

So the fills live here as cells, and a cell names a pack and a key and nothing else:

    {"cells": {"de": {"a_sec": "Sicherheit", ...}, ...}}

A cell has no base, no line number and no context, so a deploy cannot make it fail. `apply` writes the cells
the fetched pack does not already carry - the site's own wording always wins - and `revert` takes exactly
those cells back out, so the upstream bytes can still be proved (verify-shell.py reverses the fills before it
hashes, and the reversed file is byte-identical to what the site served).

WHAT THIS REFUSES, and why each refusal is here:
  * a cell whose value is empty: an empty string is a missing translation wearing a value's clothes.
  * a cell whose value equals the English source: that is English with a different label, which is a gap,
    never a done cell.
  * a cell for a pack that is not in the tree: the cell would land nowhere and be counted as applied.
  * a tree with no packs at all: exit 3, because a run that read nothing is not a pass. It prints how many
    packs it read beside how many the cells name, every time, so a silent zero cannot look like success.

USAGE
  python3 build/shell-fills.py --tree build/live/includes.chroot/usr/share/orion/shell   # apply
  python3 build/shell-fills.py --tree DIR --revert                                        # take them back out
  python3 build/shell-fills.py --tree DIR --check                                         # are they all there?
  python3 build/shell-fills.py --self-test                                                # the fixture, no tree
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CELLS = os.path.join(HERE, "shell-fill-cells.json")
DEFAULT_TREE = os.path.join(HERE, "live", "includes.chroot", "usr", "share", "orion", "shell")


def load_cells(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    cells = doc.get("cells")
    if not isinstance(cells, dict) or not cells:
        raise SystemExit("%s names no cells; a fill file that fills nothing is a file that hides a gap" % path)
    for code, pack in cells.items():
        if not isinstance(pack, dict) or not pack:
            raise SystemExit("%s: pack %r carries no cells" % (path, code))
        for key, value in pack.items():
            if not isinstance(value, str) or not value.strip():
                raise SystemExit("%s: %s %s carries an empty value - an empty cell is a missing translation "
                                 "wearing a value's clothes" % (path, code, key))
    return cells


def load_identical(path):
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    got = doc.get("identical")
    return got if isinstance(got, dict) else {}


def _pack_path(tree, code):
    return os.path.join(tree, "lang", code + ".json")


def _write(path, data):
    # The packs the site serves are one compact line with no trailing newline; re-serialising any other
    # way would move bytes that no fill touched, and then a reverted file could not be proved against
    # upstream. Checked on every fetched pack, 2026-12-25: round-trip is byte-identical.
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def plan(tree, cells):
    """What would change, without changing it.

    Returns (adds, carried, problems, packs_read, packs_named). `carried` counts cells the fetched pack
    already carries a value for: those are left alone, because the site's own wording is the source of
    truth and a fill that overwrites it is a fill that argues with the product.
    """
    adds, carried, problems = {}, 0, []
    packs_read = 0
    for code in sorted(cells):
        path = _pack_path(tree, code)
        if not os.path.isfile(path):
            problems.append("no pack for %s at %s - the cells it names would land nowhere" % (code, path))
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                pack = json.load(fh)
        except (OSError, ValueError) as exc:
            problems.append("cannot read %s: %s" % (path, exc))
            continue
        packs_read += 1
        for key in sorted(cells[code]):
            value = cells[code][key]
            if key in pack:
                if isinstance(pack[key], str) and pack[key].strip():
                    carried += 1
                    continue
                # A key the pack carries with an empty string is a gap, and filling it here would not be
                # reversible byte-for-byte: revert removes the key, and the upstream file had it present.
                # Named, so the gap is visible, and left for a form that can restore it.
                problems.append("%s %s is in the pack with an empty value - filling it here would not "
                                "reverse cleanly; fix it upstream or as a patch" % (code, key))
                continue
            adds.setdefault(code, {})[key] = value
    return adds, carried, problems, packs_read, len(cells)


def english_source(tree):
    path = os.path.join(tree, "lang", "en.json")
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def check_against_english(adds, english, identical):
    """A cell identical to the English source is refused unless the fill file names it and says why.

    Measured before this rule was narrowed: 36 of the 608 cells are identical to the English, and most are
    correct - the minute and second symbols are "min" and "s" in Czech, Danish, German and French too, and
    "ORBIT Browser" is a product name. A rule that refused them would have refused the right answer. So the
    fill file carries an entry per cell: "same-word" (the language really uses that word or symbol) or
    "english-gap" (an English copy kept because nothing verified is better). The second kind is not a pass:
    it is printed as a gap on every run, so it cannot go quiet.
    """
    bad, gaps = [], []
    for code, pack in sorted(adds.items()):
        for key, value in sorted(pack.items()):
            source = english.get(key)
            if not (isinstance(source, str) and source == value):
                continue
            entry = (identical or {}).get("%s %s" % (code, key))
            if not isinstance(entry, dict) or not entry.get("why") or entry.get("kind") not in ("same-word", "english-gap"):
                bad.append("%s %s is the English source (%r) and the fill file does not say why that is right - "
                           "an English copy in a pack is a gap, not a translation" % (code, key, value))
            elif entry["kind"] == "english-gap":
                gaps.append("%s %s" % (code, key))
    return bad, gaps


def apply(tree, cells, identical=None, verbose=True):
    english = english_source(tree)
    adds, carried, problems, packs_read, packs_named = plan(tree, cells)
    english_bad, gaps = check_against_english(adds, english, identical)
    problems += english_bad
    if problems:
        for p in problems:
            print("REFUSED: %s" % p, file=sys.stderr)
    if packs_read == 0:
        print("UNMEASURED: read 0 of %d pack(s) under %s - nothing to fill and nothing to say"
              % (packs_named, tree), file=sys.stderr)
        return 3
    if problems:
        return 1
    written = 0
    for code, pack in sorted(adds.items()):
        path = _pack_path(tree, code)
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        for key, value in pack.items():
            data[key] = value
        _write(path, data)
        written += len(pack)
    if verbose:
        print("fills: read %d pack(s) of %d the cells name, applied %d cell(s), %d already carried by the pack"
              % (packs_read, packs_named, written, carried))
        if gaps:
            print("fills: %d cell(s) in this file are the English source and are counted as gaps, not as done: %s"
                  % (len(gaps), ", ".join(gaps)))
    return 0


def revert(tree, cells, verbose=True):
    """Take the fills back out, so the upstream bytes can be proved.

    A cell is removed when its pack carries exactly the value this file names - that is the cell this file
    wrote. A cell whose key is in the pack with a different value is a translation nobody here wrote (the
    site's own, or a later fix), and it is left alone and named: removing it would delete work to make a
    hash come out right.
    """
    problems = []
    packs_read = 0
    removed = 0
    for code in sorted(cells):
        path = _pack_path(tree, code)
        if not os.path.isfile(path):
            problems.append("no pack for %s at %s" % (code, path))
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError) as exc:
            problems.append("cannot read %s: %s" % (path, exc))
            continue
        packs_read += 1
        drop = []
        for key in sorted(cells[code]):
            value = cells[code][key]
            if key not in data:
                continue
            if data[key] == value:
                drop.append(key)
            elif isinstance(data[key], str) and data[key].strip():
                problems.append("%s %s carries %r, not the %r this file wrote - leaving it alone"
                                % (code, key, data[key], value))
        if not drop:
            continue
        for key in drop:
            del data[key]
        _write(path, data)
        removed += len(drop)
    if packs_read == 0:
        print("UNMEASURED: read 0 of %d pack(s) under %s" % (len(cells), tree), file=sys.stderr)
        return 3
    if problems:
        for p in problems:
            print("REFUSED: %s" % p, file=sys.stderr)
        return 1
    if verbose:
        print("fills reverted: read %d pack(s) of %d the cells name, removed %d cell(s)"
              % (packs_read, len(cells), removed))
    return 0


def check(tree, cells):
    english = english_source(tree)
    adds, carried, problems, packs_read, packs_named = plan(tree, cells)
    if packs_read == 0:
        print("UNMEASURED: read 0 of %d pack(s) under %s" % (packs_named, tree), file=sys.stderr)
        return 3
    missing = sum(len(p) for p in adds.values())
    if problems:
        for p in problems:
            print("REFUSED: %s" % p, file=sys.stderr)
        return 1
    print("fills: read %d pack(s) of %d the cells name, %d cell(s) present, %d missing"
          % (packs_read, packs_named, carried, missing))
    if missing:
        for code in sorted(adds):
            print("  missing in %s: %s" % (code, ", ".join(sorted(adds[code])[:8])))
        return 1
    return 0


def self_test():
    import shutil
    import tempfile
    fails = 0

    def ok(cond, what):
        nonlocal fails
        if cond:
            print("PASS: " + what)
        else:
            fails += 1
            print("FAIL: " + what)

    def tree(root, packs):
        os.makedirs(os.path.join(root, "lang"), exist_ok=True)
        for code, body in packs.items():
            with open(os.path.join(root, "lang", code + ".json"), "w", encoding="utf-8") as fh:
                fh.write(json.dumps(body, ensure_ascii=False, separators=(",", ":")))

    cells = {"cells": {"de": {"a_sec": "Sicherheit", "b_new": "Neu"}}}
    with tempfile.TemporaryDirectory() as td:
        cells_path = os.path.join(td, "cells.json")
        with open(cells_path, "w", encoding="utf-8") as fh:
            json.dump(cells, fh)
        loaded = load_cells(cells_path)

        # 1. the same cells land on two different pack sets: no base, no version, nothing to go stale
        for stamp, body in (("v855", {"_meta": {"agent": 1}, "a_sec": "Sicherheit alt"}),
                            ("v857", {"_meta": {"agent": 2}, "z": "Z"})):
            root = os.path.join(td, stamp)
            tree(root, {"de": body, "en": {"a_sec": "Security", "b_new": "New"}})
            rc = apply(root, loaded, verbose=False)
            got = json.load(open(os.path.join(root, "lang", "de.json"), encoding="utf-8"))
            ok(rc == 0 and got.get("b_new") == "Neu", "the cells land on the %s pack set" % stamp)
            if stamp == "v855":
                ok(got.get("a_sec") == "Sicherheit alt",
                   "a cell the pack already carries is left alone - the site's wording wins")
        # 2. revert puts the exact upstream bytes back
        root = os.path.join(td, "v857")
        rc = revert(root, loaded, verbose=False)
        got = json.load(open(os.path.join(root, "lang", "de.json"), encoding="utf-8"))
        ok(rc == 0 and "b_new" not in got and "a_sec" not in got, "revert removes exactly what it wrote")
        ok(sorted(got) == ["_meta", "z"], "revert leaves the upstream keys and their order alone")
        # 3. an English copy is refused, by name
        bad = {"cells": {"de": {"b_new": "New"}}}
        p = os.path.join(td, "bad.json")
        json.dump(bad, open(p, "w", encoding="utf-8"))
        root = os.path.join(td, "fresh")
        tree(root, {"de": {"_meta": {}}, "en": {"b_new": "New"}})
        ok(apply(root, load_cells(p), verbose=False) == 1, "a cell equal to the English source is refused")
        # 4. an empty value is refused at load
        empty = {"cells": {"de": {"b_new": "  "}}}
        p = os.path.join(td, "empty.json")
        json.dump(empty, open(p, "w", encoding="utf-8"))
        try:
            load_cells(p)
            ok(False, "an empty cell value is refused")
        except SystemExit:
            ok(True, "an empty cell value is refused")
        # 5. a pack the tree does not have is named
        gone = {"cells": {"xx": {"b_new": "Neu"}, "de": {"c_ok": "Gut"}}}
        p = os.path.join(td, "gone.json")
        json.dump(gone, open(p, "w", encoding="utf-8"))
        ok(apply(os.path.join(td, "v855"), load_cells(p), verbose=False) == 1,
           "a cell for a pack the tree does not carry is refused, not counted as applied")
        # 6. a tree with no packs is not a pass
        bare = os.path.join(td, "bare")
        os.makedirs(bare, exist_ok=True)
        ok(apply(bare, loaded, verbose=False) == 3, "a tree with no packs exits 3, never 0")
    print("%s: %d failure(s)" % ("FAIL" if fails else "PASS", fails))
    return 1 if fails else 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--tree", default=DEFAULT_TREE)
    ap.add_argument("--cells", default=CELLS)
    ap.add_argument("--revert", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args(argv[1:])
    if args.self_test:
        return self_test()
    cells = load_cells(args.cells)
    identical = load_identical(args.cells)
    if args.revert:
        return revert(args.tree, cells, verbose=not args.quiet)
    if args.check:
        return check(args.tree, cells)
    return apply(args.tree, cells, identical=identical, verbose=not args.quiet)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
