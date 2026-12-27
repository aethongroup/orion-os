#!/usr/bin/env python3
"""Every key the English pack carries has to exist in every other pack.

This is the cheap half of the language gate, and it runs before the browser one.
The authority is the dictionary the runtime merges packs over, and the file that
dictionary is published as: lang/en.json. The first version of this check tried to
recover the key list by scanning index.html for key:'literal' pairs, and it was
wrong in both directions - it collected SVG paths and identifiers that are not
strings at all, and it missed keys that are real. A gate built on a list it guessed
is worse than no gate, so the reference is a file the shell owner ships.

The reference is not every key en.json holds: it is the keys the shell actually draws, from
tools/asked-for-keys.json, which keys-audit.mjs writes from the shell's own t('literal') calls and
registration helpers. A key in the dictionary that nothing draws is not a string anybody can see, and
requiring it in 97 packs is a gate asking for work that no reader would notice. The shell tree carries
the list, so the reference travels with the thing it describes; a shell without it is UNMEASURED, not
a pass - falling back to the whole dictionary would silently widen the gate back out.

What this cannot see: keys the shell registers at boot that en.json does not carry.
That drift is reported by build/check-latin-chrome.mjs, which reads the runtime
dictionary itself, and it is one key today (ap_wallpaper).

The frozen list, build/lang-keys-baseline.json, holds the gaps measured today, so the
gate is green while the packs are being regenerated and red for anything new.
This list only shrinks: green means no new defect, never that the work is finished.

The waiver, build/lang-keys-waiver.json, is the other way a known gap gets past this gate,
and it is deliberately narrow: it names the exact keys and the exact packs, carries a date,
a reason and a condition that retires it, and is printed in full on every run that uses it.
It goes red on its own when it expires, when a cell it names is covered (so a partial
translation retires it), and when anything it does not name is missing. A waiver is a
record of a gap, never a loosening of the check: the measurement is the same, the verdict
is the same, and the difference is that the gap is written down in the log with its date.

    python3 build/check-lang-keys.py                  # check
    python3 build/check-lang-keys.py --write-baseline # record what is missing now
    python3 build/check-lang-keys.py --dir PATH       # check another copy of the shell
"""
import argparse
import datetime
import glob
import json
import os
import subprocess
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
BASELINE = os.path.join(HERE, "lang-keys-baseline.json")
WAIVER = os.path.join(HERE, "lang-keys-waiver.json")
GROWTH = os.path.join(HERE, "lang-keys-new-drawn.json")
# The named fallbacks, recorded so the count is a number that has to fall rather than a line in a log.
FALLBACKS = os.path.join(HERE, "lang-fallbacks.json")
REFERENCE = "en"
WAIVER_FIELDS = ("date", "expires", "reason", "retires_when", "packs", "keys")


def packs(shell):
    out = {}
    for path in sorted(glob.glob(os.path.join(shell, "lang", "*.json"))):
        name = os.path.basename(path)
        if name == "index.json":
            continue
        try:
            with open(path, encoding="utf-8") as handle:
                pack = json.load(handle)
            if not isinstance(pack, dict):
                raise ValueError("pack is not a JSON object")
            out[name[:-5]] = set(pack)
        except (OSError, ValueError) as exc:
            raise ValueError("pack %s unreadable: %s" % (name, exc)) from exc
    return out



def pack_values(shell):
    """The packs with their values, for the one rule that has to read a value rather than a key."""
    out = {}
    for path in sorted(glob.glob(os.path.join(shell, "lang", "*.json"))):
        name = os.path.basename(path)
        if name == "index.json":
            continue
        try:
            with open(path, encoding="utf-8") as handle:
                pack = json.load(handle)
            if isinstance(pack, dict):
                out[name[:-5]] = pack
        except (OSError, ValueError):
            continue
    return out


def nonempty_string(value):
    return isinstance(value, str) and bool(value.strip())


def with_shell_patches(shell_dir):
    """Return a directory holding the shell as the image will build it: the tree with every declared patch applied.

    No patches, or no git in the tree, means the directory is returned unchanged. A patch that will not apply is a
    refusal rather than a silent skip: a gate that quietly measured a tree the build never produces would be worse
    than no gate, because it would pass on a state nobody ships.
    """
    import shutil
    import subprocess
    import tempfile

    # A TREE THAT IS NOT THE VENDORED ONE IS A FIXTURE, NOT THE IMAGE. Applying the repo's declared patches to a
    # synthetic tree fails on the first hunk (0001 expects the real index.html at its own line), and the failure
    # arrived as UNMEASURED in the gate's own self-test, which then exited 3 before any waiver question was asked -
    # so the CI sequence stopped at step one. Measured 2026-12-25 on main 92bdc1d: sh build/check-selected-shell-keys.sh
    # --self-test exited 3 with "the declared patch 0001 ... does not apply". The patches and the fills describe the
    # vendored tree; a fixture measures its own.
    if os.path.realpath(shell_dir) != os.path.realpath(DEFAULT_SHELL):
        print("measured: %s is not the vendored shell, so no declared patch and no fill was applied - this run "
              "measures that tree as it stands" % shell_dir)
        return shell_dir
    repo = os.path.dirname(HERE)
    patches_dir = os.path.join(repo, "build", "shell-patches")
    patches = sorted(f for f in os.listdir(patches_dir) if f.endswith(".patch")) if os.path.isdir(patches_dir) else []
    # No early return on an empty patch list: the pack fills are not patches, and a gate that skipped them
    # because no patch was declared would measure a tree with no fills in it and call it the image's tree.
    tmp = tempfile.mkdtemp(prefix="shell-patched-")
    dest = os.path.join(tmp, "shell")
    shutil.copytree(shell_dir, dest)
    for name in patches:
        path = os.path.join(patches_dir, name)
        # A patch already in the tree is skipped, not failed: the vendored tree may already carry it, and the point
        # of this copy is the result, not a replay of history. Decided by a dry run, because patch creates .rej files
        # even when it is only skipping a hunk it has seen before.
        dry = subprocess.run(["patch", "-p1", "-N", "--dry-run", "-s", "-i", path], cwd=dest,
                             capture_output=True, text=True)
        blob = dry.stdout + dry.stderr
        if "previously applied" in blob or "Reversed" in blob:
            continue
        r = subprocess.run(["patch", "-p1", "-N", "-s", "-i", path], cwd=dest, capture_output=True, text=True)
        rejects = []
        for root, _dirs, files in os.walk(dest):
            rejects += [f for f in files if f.endswith(".rej")]
        if r.returncode != 0 or rejects:
            print("UNMEASURED: the declared patch %s does not apply (%s), so this run did not measure the tree the"
                  " image builds" % (name, ((r.stdout + r.stderr).strip() + " rejects: " + ", ".join(rejects))[:300]),
                  file=sys.stderr)
            sys.exit(3)
    # THE FILLS ARE CELLS APPLIED BY KEY, not a diff against a shell generation, so the gate applies them
    # the same way the re-vendor does. A gate that measured the patches and not the fills would measure a
    # tree nobody builds - which is the defect this whole function exists to prevent.
    # The fills are applied to a COPY of the tree, so the record of what they replaced belongs beside that
    # copy: writing the tree's record from a measurement leaves entries naming a tree that no longer exists,
    # and the next revert restores an English copy that the real pack never carried.
    fills_cmd = [sys.executable, os.path.join(HERE, "shell-fills.py"), "--tree", dest,
                 "--record", os.path.join(os.path.dirname(dest) or ".", "shell-fill-over-english.measure.json")]
    _tool = os.environ.get("ORION_LANG_INDEX") or os.path.join(HERE, "lang_index.py")
    if os.path.isfile(_tool):
        fills_cmd += ["--index-tool", _tool]
    fills = subprocess.run(fills_cmd, capture_output=True, text=True)
    if fills.returncode != 0:
        print("UNMEASURED: the pack fills did not apply (exit %d): %s, so this run did not measure the tree "
              "the image builds" % (fills.returncode, (fills.stdout + fills.stderr).strip()[:300]),
              file=sys.stderr)
        sys.exit(3)
    print("measured: the tree with %d declared shell patch(es) applied (%s)" % (len(patches), ", ".join(patches)))
    print(fills.stdout.strip())
    return dest


def fallback_issue(record, *, require_history=False):
    """Validate the issuance chain; a reason travels with each increase, including after later reductions."""
    if not isinstance(record, dict):
        raise ValueError("record is not an object")
    issued = record.get("issued")
    if type(issued) is not int or issued < 0:
        raise ValueError("issued must be a nonnegative whole number")
    rows = record.get("cells")
    if not isinstance(rows, list) or any(not isinstance(row, list) or len(row) != 2 or
                                         any(not isinstance(x, str) or not x for x in row) for row in rows):
        raise ValueError("cells must be a list of [locale, key] pairs")
    if len(rows) != issued or len({tuple(row) for row in rows}) != issued:
        raise ValueError("issued must match the number of distinct named fallback cells")
    has_history = "initial_issued" in record or "issuance_history" in record
    if require_history and not has_history:
        raise ValueError("the canonical record must preserve its initial count and issuance history")
    opening = record.get("initial_issued", issued)
    history = record.get("issuance_history", [])
    if type(opening) is not int or opening < 0 or not isinstance(history, list):
        raise ValueError("opening count or issuance history has the wrong shape")
    count = opening
    last_date = ""
    for event in history:
        if (not isinstance(event, dict) or type(event.get("from")) is not int or event["from"] != count
                or type(event.get("to")) is not int or event["to"] < 0 or event["to"] == count):
            raise ValueError("issuance history must link each distinct count to the one before it")
        date = event.get("date")
        if not isinstance(date, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or date < last_date:
            raise ValueError("issuance history dates must be in chronological YYYY-MM-DD order")
        datetime.date.fromisoformat(date)
        if event["to"] > count and not nonempty_string(event.get("reason")):
            raise ValueError("fallback re-issue raises %d to %d without a written reason" % (count, event["to"]))
        last_date, count = date, event["to"]
    if issued != count:
        raise ValueError("fallback count changed from %d to %d without an issuance history entry" % (count, issued))
    return opening, history, issued


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.environ.get("ORION_SHELL_DIR") or DEFAULT_SHELL)
    ap.add_argument("--write-baseline", action="store_true")
    ap.add_argument("--write-new-drawn", action="store_true",
                    help="write the keys the shell asks for that the frozen list and the waiver do not cover, as a dated record")
    ap.add_argument("--baseline", default=BASELINE, help="the frozen list of known gaps; the fixture passes its own")
    ap.add_argument("--fill-cells", default=os.path.join(HERE, "shell-fill-cells.json"),
                    help="the fill file whose same-word declarations excuse an English copy; the fixture passes its own")
    ap.add_argument("--waiver", default=WAIVER, help="waiver file, or 'none' to measure without one")
    ap.add_argument("--fallbacks", default=FALLBACKS,
                    help="the record of named fallbacks: the count it was issued at, and the date it is due to fall")
    ap.add_argument("--write-fallbacks", action="store_true",
                    help="write the fallback record at the count this run measured")
    ap.add_argument("--fallback-reissue-reason",
                    help="written reason required if --write-fallbacks increases the recorded count")
    ap.add_argument("--today", default=None, help="override today's date (YYYY-MM-DD) for the waiver's expiry")
    ap.add_argument("--require-index", action="store_true", help="require every offered locale to have a readable pack")
    ap.add_argument("--head-dir", default=None,
                    help="read the packs the previous commit carried from this directory instead of git HEAD, so the "
                         "vanish guard can be proved against a tree built for the test rather than against whatever "
                         "main happens to hold")
    args = ap.parse_args(argv[1:])

    try:
        # MEASURE WHAT THE IMAGE WILL CONTAIN, NOT WHAT THE CHECKOUT HAPPENS TO HOLD. The shell the image ships is
        # the vendored tree with build/shell-patches/*.patch applied by fetch-shell.py. So a pack fill lives in a
        # patch, and a waiver cut to match it describes the PATCHED tree. Reading the unpatched checkout made the two
        # disagree for the length of one commit: the waiver covered the patched result, the gate measured the raw
        # tree, and 52 drawn keys went red on a tree where nothing was wrong except the moment of reading.
        orig_dir = args.dir  # the tree as committed: the growth guard compares this with HEAD, and
                             # args.dir becomes a temp copy the moment the patches are applied
        args.dir = with_shell_patches(args.dir)
        table = packs(args.dir)
        if args.require_index:
            with open(os.path.join(args.dir, "lang", "index.json"), encoding="utf-8") as handle:
                index = json.load(handle)
            if not isinstance(index, dict) or not index:
                raise ValueError("pack index is not a nonempty JSON object")
            missing_packs = sorted(set(index) - set(table))
            if missing_packs:
                print("FAIL: offered packs missing: %s" % ", ".join(missing_packs), file=sys.stderr)
                return 1
    except (OSError, ValueError) as exc:
        print("UNMEASURED: could not read all selected packs: %s" % exc, file=sys.stderr)
        return 3
    reference = table.get(REFERENCE)
    if not reference:
        print("UNMEASURED: cannot look - there is no lang/%s.json in %s" % (REFERENCE, args.dir),
              file=sys.stderr)
        print("not a pass: nothing is known about the packs from this run", file=sys.stderr)
        return 3
    drawn_path = os.path.join(args.dir, "tools", "asked-for-keys.json")
    drawn = None
    try:
        drawn = set(json.load(open(drawn_path, encoding="utf-8"))["keys"])
    except Exception as exc:  # noqa: BLE001
        print("UNMEASURED: cannot read the drawn-key list at %s (%s)" % (drawn_path, exc), file=sys.stderr)
        print("not a pass: the reference would silently fall back to every key the dictionary holds", file=sys.stderr)
        return 3
    vals = pack_values(args.dir)
    en_vals = vals.get(REFERENCE) or {}
    unheld = sorted(k for k in drawn if not nonempty_string(en_vals.get(k)))
    if unheld:
        print("FAIL: %d drawn key(s) are not in lang/%s.json: %s"
              % (len(unheld), REFERENCE, ", ".join(unheld[:12]) + ("" if len(unheld) <= 12 else " ...")))
        return 1
    reference = drawn
    print("reference: %d drawn keys of the %d lang/%s.json holds" % (len(reference), len(table.get(REFERENCE) or ()), REFERENCE))

    # A LANGUAGE OWES ONLY THE PLURAL CATEGORIES IT DISTINGUISHES. Measured 2026-12-24 on the ISO tree: this gate
    # asked every pack for all six plf_*_<category> keys and reported 8,256 cells. 3,216 of them are cells a
    # language actually owes; the other 5,040 are forms no reader of that language can ever be shown - a Japanese
    # pack charged for a `few`, a French pack for a `two`. The rule is the one orion-web's check-tree already
    # applies, and the table is the fleet's own, carried here so this gate reads the same authority.
    plural = {}
    cats_path = os.path.join(HERE, "plural-categories.json")
    try:
        plural = json.load(open(cats_path, encoding="utf-8"))["locales"]
    except Exception as exc:  # noqa: BLE001
        print("UNMEASURED: no plural-category table at %s (%s), so every pack is charged for every form"
              % (cats_path, exc), file=sys.stderr)

    def not_owed(code, key):
        if not key.startswith("plf_"):
            return False
        need = plural.get(code)
        return bool(need) and key.rsplit("_", 1)[-1] not in need

    missing = {}
    for code in table:
        if code == REFERENCE:
            continue
        got = vals.get(code) or {}
        gap = sorted(k for k in reference if not not_owed(code, k) and not nonempty_string(got.get(k)))
        if gap:
            missing[code] = gap
    total = sum(len(v) for v in missing.values())
    print("the drawn reference carries %d keys, %d other packs, %d missing entr%s across %d pack(s)"
          % (len(reference), len(table) - 1, total, "y" if total == 1 else "ies",
             len(missing)))

    rows = [{"locale": code, "key": key} for code, gap in missing.items() for key in gap]

    # A BLOCKED PACK IS A NUMBER ON SCREEN, NOT A SILENCE. Some packs cannot be filled honestly without a native
    # reader - Latin has no grounded modern-UI vocabulary, Shona has no word for a clock ceiling. Those are recorded
    # in build/lang-native-review-needed.json with the reason and the count of cells still English, and this gate
    # prints them every run so "pending" and "stopped" can never look the same in a log.
    try:
        blocked = json.load(open(os.path.join(HERE, "lang-native-review-needed.json"), encoding="utf-8")).get("packs") or {}
        if blocked:
            print("blocked on a native reader: %s" % ", ".join(
                "%s %s cell(s) (%s)" % (code, info.get("cells_left_english", "?"), info.get("blocked_on", "a reader"))
                for code, info in sorted(blocked.items())))
    except (OSError, ValueError):
        pass

    # A PACK THAT ANSWERS A KEY IN ENGLISH IS NOT DONE, AND UNTIL 2026-12-25 THIS GATE COULD NOT SEE ONE. The charge
    # above is built from keys a pack does not carry, so a pack that carries every key and answers 29 of them in
    # English was called complete: measured on the deployed shell that day, 7,071 cells across 97 packs were the
    # English standing in a cell the pack "had". An English copy is a gap, not a translation - unless the language
    # genuinely uses that word, which the fill file already has to say, cell by cell, to be allowed to write it
    # (build/shell-fill-cells.json, "identical": kind "same-word"). Those are excused by name here, and only those:
    # a rule that charged "ORBIT Browser" or the minute symbol would be a rule that refuses the right answer.
    english_copies, same_word = {}, set()
    try:
        fill = json.load(open(args.fill_cells, encoding="utf-8"))
        for name, entry in (fill.get("identical") or {}).items():
            if isinstance(entry, dict) and entry.get("kind") == "same-word":
                loc, _, key = str(name).partition(" ")
                if loc and key:
                    same_word.add((loc, key))
    except (OSError, ValueError) as exc:  # noqa: BLE001
        print("UNMEASURED: cannot read the fill file at build/shell-fill-cells.json (%s), so no English copy can be"
              " excused as a same-word cell and every one of them is charged" % exc, file=sys.stderr)
    # The English-copy check uses the same drawn population as the missing-value check.
    excused_same_word = 0
    for code, have in table.items():
        if code == REFERENCE:
            continue
        got = vals.get(code) or {}
        for key in sorted(have & reference):
            value, source = got.get(key), en_vals[key]
            if not nonempty_string(value) or value != source or not_owed(code, key):
                continue
            if (code, key) in same_word:
                excused_same_word += 1
                continue
            english_copies.setdefault(code, []).append(key)
    english_total = sum(len(v) for v in english_copies.values())
    print("English copies: %d cell(s) across %d pack(s) match the English source of a drawn key;"
          " %d matching drawn cell(s) are excused by name as same-word"
          % (english_total, len(english_copies), excused_same_word))
    if english_copies:
        worst = sorted(english_copies.items(), key=lambda kv: -len(kv[1]))[:6]
        print("  worst: %s" % ", ".join("%s %d" % (c, len(k)) for c, k in worst))
    rows += [{"locale": code, "key": key} for code, keys in english_copies.items() for key in keys]
    english_cell_set = {(code, key) for code, keys in english_copies.items() for key in keys}

    if args.write_baseline:
        with open(BASELINE, "w", encoding="utf-8") as fh:
            json.dump({
                "_note": ("This list only shrinks: green means no new defect, never that the work is finished. Keys the English pack (lang/en.json) carries "
                          "that a language pack does not, measured by build/check-lang-keys.py. "
                          "When a pack is regenerated, delete the rows it covered."),
                "rows": sorted(rows, key=lambda r: (r["locale"], r["key"])),
            }, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        print("baseline: %s (%d rows)" % (BASELINE, len(rows)))
        return 0

    # A WAIVER PER CAUSE, ONE FILE EACH. Two gaps can carry two dates and two reasons, and folding them into one
    # file loses which cause expires when. A comma-separated --waiver names several; they are unioned into one
    # temporary file here so every check below reads exactly one waiver, as it always has. The merged expiry is the
    # EARLIEST of them, because a union of waivers must not outlive the shortest one it contains.
    # WHAT A MESSAGE NAMES. The merged file below is a temporary the caller never wrote, so a message that
    # points at it sends the next person to a path that will not exist by the time they look. Keep the
    # sources as the name every message uses, and let the merge stay an implementation detail.
    waiver_name = args.waiver or ""
    if args.waiver and "," in args.waiver:
        waiver_name = " + ".join(x.strip() for x in args.waiver.split(",") if x.strip())
        merged = {"date": None, "expires": None, "reason": "", "retires_when": "", "cells": []}
        for path in [x for x in args.waiver.split(",") if x.strip()]:
            with open(path, encoding="utf-8") as fh:
                w = json.load(fh)
            merged["cells"].extend(w.get("cells") or [[q, k] for q in w.get("packs", []) for k in w.get("keys", [])])
            if merged["date"] is None or str(w.get("date")) < str(merged["date"]):
                merged["date"] = w.get("date")
            if merged["expires"] is None or str(w.get("expires")) < str(merged["expires"]):
                merged["expires"] = w.get("expires")
            merged["reason"] = (merged["reason"] + " | " if merged["reason"] else "") + str(w.get("reason", ""))
            merged["retires_when"] = (merged["retires_when"] + " | " if merged["retires_when"] else "") + str(w.get("retires_when", ""))
        tmp = os.path.join(HERE, ".waiver-merged.json")
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(merged, fh)
        args.waiver = tmp
    waived = set()
    # A WAIVER PATH THAT DOES NOT EXIST IS NOT "NO WAIVER". The wrapper passes a filename, and when the waiver was
    # renamed the gate read the missing path as an empty waiver, reported 8,667 cells as new work and charged the debt
    # to nobody. An absent input read as an empty one is the same defect as the truncated list and the missing stamped
    # copy: it fails in the direction that looks like progress, so it is refused here and the path is named.
    if args.waiver and args.waiver != "none" and not os.path.exists(args.waiver):
        print("FAIL: the waiver path %s does not exist - a named waiver that is missing is not the same as no waiver,"
              " so this run measured nothing" % waiver_name, file=sys.stderr)
        return 3
    if args.waiver and args.waiver != "none" and os.path.exists(args.waiver):
        try:
            with open(args.waiver, encoding="utf-8") as handle:
                waiver = json.load(handle)
            if not isinstance(waiver, dict):
                raise ValueError("not a JSON object")
            for field in ("date", "expires", "reason", "retires_when"):
                if not waiver.get(field):
                    raise ValueError("field %r is missing or empty" % field)
            # A WAIVER MAY ONLY SHRINK. The last one went quiet because nothing refused a later, larger version of it, and a
            # date that moves to fit the work is not a date. A waiver that declares how many cells it was issued with cannot
            # grow without someone editing that number in the same diff, which is the point: the growth is then visible
            # rather than arithmetic nobody re-reads.
            if waiver.get("issued_cells") is not None:
                issued = int(waiver["issued_cells"])
                named = len(waiver.get("cells") or [])
                if named > issued:
                    raise ValueError("it names %d cells but was issued with %d: a waiver may only shrink"
                                     % (named, issued))
            if not waiver.get("cells") and not (waiver.get("packs") and waiver.get("keys")):
                raise ValueError("it names neither cells nor packs x keys")
            for field in ("date", "expires"):
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(waiver[field])):
                    raise ValueError("%s is not a YYYY-MM-DD date" % field)
        except Exception as exc:  # noqa: BLE001
            print("FAIL: the waiver at %s cannot be read: %s" % (waiver_name, exc), file=sys.stderr)
            print("a waiver that cannot be read is not a pass: fix it, or delete it and let the gate speak",
                  file=sys.stderr)
            return 1
        # TWO SHAPES, BECAUSE ONE OF THEM WOULD LIE. packs x keys describes a rectangle, and a plural gap is not one:
        # a language owes a `few` form only if it has a `few`, so the cells are ragged, and a rectangle waiver would
        # claim cells that are not gaps - and this gate fails a waiver that names a covered cell. So a waiver may
        # name its cells one by one, and the count it prints is the count it measured.
        if waiver.get("cells"):
            waived = set()
            for row in waiver["cells"]:
                if isinstance(row, dict):
                    loc, key = str(row.get("locale") or ""), str(row.get("key") or "")
                else:
                    loc, key = str(row[0]), str(row[1])
                if not loc or not key:
                    raise ValueError("a cell names no locale or no key")
                if (loc, key) in waived:
                    raise ValueError("it names the cell %s|%s twice" % (loc, key))
                waived.add((loc, key))
            print("waiver: %d cell(s) named one by one across %d pack(s) and %d key(s), dated %s, expires %s"
                  % (len(waived), len({c for c, _ in waived}), len({k for _, k in waived}),
                     waiver["date"], waiver["expires"]))
        else:
            keys = [str(k) for k in waiver["keys"]]
            locales = [str(p) for p in waiver["packs"]]
            if len(set(keys)) != len(keys) or len(set(locales)) != len(locales):
                raise ValueError("it names a key or a pack twice")
            waived = {(code, key) for code in locales for key in keys}
            print("waiver: %d key(s) x %d pack(s) = %d cell(s), dated %s, expires %s"
                  % (len(keys), len(locales), len(waived), waiver["date"], waiver["expires"]))
            print("  keys: %s" % ", ".join(sorted(keys)))
        print("  reason: %s" % waiver["reason"])
        print("  retires when: %s" % waiver["retires_when"])
        today = args.today or datetime.date.today().isoformat()
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", today):
            print("UNMEASURED: --today %r is not a YYYY-MM-DD date" % today, file=sys.stderr)
            return 3
        # THE EXPIRY DATE ITSELF IS THE DEADLINE, NOT THE DAY AFTER IT. A waiver that still passes on the day it
        # expires is a waiver with an extra day nobody wrote down.
        if today >= str(waiver["expires"]):
            print("FAIL: the waiver expired on %s and today is %s - the gap it names is still here, so the gate"
                  " is red again" % (waiver["expires"], today))
            return 1
        # A DEADLINE THAT ONLY ANNOUNCES ITSELF ON THE DAY IS HOW THE LAST WAIVER WENT STALE. From the halfway point
        # between the date it was issued and the date it expires, every run says how many cells are left and how long
        # there is, and still passes: the warning is for the person reading the log, not for the gate. On the expiry
        # date itself the gate refuses above.
        try:
            issued = datetime.date.fromisoformat(str(waiver["date"]))
            expiry = datetime.date.fromisoformat(str(waiver["expires"]))
            now = datetime.date.fromisoformat(today)
            halfway = issued + (expiry - issued) / 2
            if halfway < now <= expiry:
                print("WARNING: the waiver expires in %d day(s) on %s and is still carrying %d cell(s) across %d"
                      " pack(s) - fill them, or the gate goes red on the day"
                      % ((expiry - now).days, waiver["expires"], len(waived), len({c for c, _ in waived})))
        except ValueError:
            print("UNMEASURED: the waiver's date or expiry is not a YYYY-MM-DD date, so the halfway warning was"
                  " not evaluated", file=sys.stderr)
        # A WAIVER THAT SHRINKS MUST BE PAID FOR, OR "MAY ONLY SHRINK" IS SATISFIED BY DELETING COVERAGE. The check
        # below catches a waiver that still names a cell its pack now carries; this one catches the mirror image, a
        # cell dropped from the file while its pack still lacks the string. Deleting a line is the quietest way to
        # make a gate green: nothing is added, nothing is translated, and the charged count falls. The comparison is
        # against the waiver in HEAD, the version this commit replaces, and every removed cell is looked up in the
        # pack it names rather than counted.
        try:
            rel = os.path.relpath(os.path.abspath(args.waiver), os.path.dirname(HERE))
            prev = json.loads(subprocess.check_output(["git", "show", "HEAD:" + rel], cwd=HERE,
                                                      stderr=subprocess.DEVNULL))
        except Exception as exc:  # noqa: BLE001
            prev = None
            # MISSING HISTORY IS NOT EVIDENCE OF A SHRINK, and it is not evidence of a pass either. Outside a
            # git checkout, or on a shallow clone whose HEAD has no parent commit to compare against, this
            # gate cannot see what the waiver covered before, so it says so in its own words and carries the
            # line into the summary. A green that quietly skipped the comparison is the shape of every guard
            # this file has had to add: the answer has to name what it did not look at.
            why = "no git checkout at %s" % HERE if not os.path.isdir(os.path.join(HERE, ".git")) else str(exc).strip().splitlines()[-1][:120] if str(exc).strip() else "HEAD carries no %s" % rel
            print("waiver shrink: NOT CHECKED, %s - this run did not compare the waiver against HEAD, so a cell "
                  "dropped without being filled would not be caught here" % why)
        if prev and isinstance(prev.get("cells"), list):
            before = {(c[0], c[1]) for c in prev["cells"] if isinstance(c, list) and len(c) == 2}
            removed = sorted(before - waived)
            # A CELL FOR A KEY THE SHELL NO LONGER DRAWS IS NOT COVERAGE. The rule above exists so coverage
            # cannot be deleted to make the gate green, and it must not charge a cell for a string nobody can
            # see. ab_measuring left the page on 2026-12-26 while the waiver still named it in 90 packs, so the
            # file was a false statement in both directions at once: stale by the check above, and unremovable
            # by this one. A removed cell whose key is not in the drawn reference is excused here, by name, and
            # every removed cell whose key IS drawn is still looked up in its pack.
            unpaid = [(loc, key) for (loc, key) in removed
                      if key in reference and key not in (table.get(loc) or {})]
            if unpaid:
                print("FAIL: the waiver stopped covering %d cell(s) that their pack still does not carry: %s"
                      % (len(unpaid), ", ".join("%s %s" % cell for cell in unpaid[:12])))
                print("      a waiver may only shrink by filling the cells it stops naming, never by deleting them")
                return 1
            if removed:
                # The log says which reason each removed cell had, because "filled" and "the shell stopped
                # drawing it" are different facts and a shrink line that blurs them is the kind of record
                # that reads as a translation nobody wrote.
                gone = [c for c in removed if c[1] not in reference]
                print("waiver shrank by %d cell(s): %d filled in their pack, %d for keys the shell no longer draws"
                      % (len(removed), len(removed) - len(gone), len(gone)))
            # A WAIVER THAT GROWS ABSORBS NEW DEBT WITHOUT ANYBODY SAYING SO, and until 2026-12-25 only the
            # shrinking direction was enforced. Measured that night: two cells added back to the file, 8,002 ->
            # 8,004, and the gate printed PASS while the file's own text says it may only shrink. A cell may be
            # added only for a key the drawn reference gained in this commit - a new key the shell started asking
            # for arrives in every pack at once, so it legitimately adds a cell per pack, but a cell on a key the
            # reference already had is a quiet widening however few, and it is refused by name.
            added = sorted(waived - before)
            if added:
                newkeys = set()
                try:
                    rel_drawn = os.path.relpath(os.path.join(orig_dir, "tools", "asked-for-keys.json"),
                                                os.path.dirname(HERE))
                    prev_drawn = json.loads(subprocess.check_output(["git", "show", "HEAD:" + rel_drawn],
                                                                    cwd=HERE, stderr=subprocess.DEVNULL))
                    newkeys = drawn - set(prev_drawn.get("keys") or [])
                except Exception:  # noqa: BLE001
                    newkeys = set()
                offkey = [(loc, key) for (loc, key) in added if key not in newkeys]
                if offkey:
                    print("FAIL: the waiver grew by %d cell(s) on key(s) the drawn reference did not gain in this"
                          " commit: %s" % (len(offkey), ", ".join("%s %s" % cell for cell in offkey[:12])))
                    print("      a waiver may only shrink; a cell may be added only for a key the reference gained")
                    return 1
                print("waiver grew by %d cell(s), all on %d key(s) the drawn reference gained in this commit (%s)"
                      % (len(added), len(newkeys), ", ".join(sorted(newkeys)[:6])))
        # A FILL THAT VANISHES IS THE DEFECT THIS GATE COULD NOT SEE. On 2026-12-25 a re-vendor replaced the shell's
    # packs and took 217 translated cells out of de, fr and cy; every gate stayed green, because a cell that leaves
    # its pack and the waiver lands on the dated new-drawn record and nothing counted the loss. A pack may gain
    # cells; it may not lose a cell it carried as a translation in HEAD. A removal is a declared change, not a
    # side effect of re-vendoring, so it has to be made where somebody can see it.
    lost = []
    for locale in sorted(table):
        try:
            if args.head_dir:
                prev_pack = json.load(open(os.path.join(args.head_dir, "lang", locale + ".json"), encoding="utf-8"))
            else:
                rel_pack = os.path.relpath(os.path.join(orig_dir, "lang", locale + ".json"), os.path.dirname(HERE))
                prev_pack = json.loads(subprocess.check_output(["git", "show", "HEAD:" + rel_pack], cwd=HERE,
                                                               stderr=subprocess.DEVNULL))
        except Exception:  # noqa: BLE001
            continue
        now = table.get(locale) or set()
        for key, value in prev_pack.items():
            if key.startswith("_") or not isinstance(value, str) or not value.strip():
                continue
            if key not in now:
                lost.append((locale, key))
    if lost:
        print("FAIL: %d cell(s) that HEAD carried as a translation are gone from their pack: %s"
              % (len(lost), ", ".join("%s %s" % cell for cell in lost[:12]) + ("" if len(lost) <= 12 else " ...")))
        print("      a fill is a declared shell patch, so a re-vendor cannot remove it - restore the cells or declare")
        print("      the removal, and never let a pack lose a translation to a re-vendor again")
        return 1
    # THE STALE-WAIVER CHECK WAS DEAD CODE, and its own self-test is what said so: the case "a stale waiver did not
    # fail the gate" ran green on 2026-12-25 because this block sat after a `return 1` inside the lost-cell guard,
    # so it only ran when a pack had already lost a translation - the one case where the waiver is not the question.
    # Lifted out, it runs on every green path, which is what "the waiver names a cell its pack carries" needs.
    covered = sorted(waived - {(r["locale"], r["key"]) for r in rows})
    if covered:
        print("%d cell(s) the waiver names are in their pack now: %s"
              % (len(covered), ", ".join("%s %s" % cell for cell in covered[:12])))
        print("FAIL: the waiver is stale - the translation landed, so delete %s and let the gate measure"
              " the gap it names" % waiver_name)
        return 1

    # THE FROZEN LIST IS A RATCHET, AND A RATCHET THAT CAN BE TURNED BACKWARDS IS A BASELINE THAT HIDES. Until
    # 2026-12-25 this list could be extended in any commit: rows added for a gap nobody fixed, the gate green, and
    # the count that is supposed to fall quietly rising. So the file carries the number it was issued with, and:
    #   * more rows than issued_rows is refused by name - the count cannot go up without saying so in a number a
    #     reviewer sees in the diff;
    #   * a row added relative to HEAD while issued_rows stands still is refused too, so a quiet append fails even
    #     when the total still fits under the issued number;
    #   * rows whose cell is filled are printed every run, so pruning is the gate's job and not a reader's memory.
    frozen = set()
    frozen_meta = {}
    frozen_due = {}
    frozen_recorded = {}
    try:
        doc = json.load(open(args.baseline, encoding="utf-8"))
        frozen = {(r["locale"], r["key"]) for r in doc["rows"]}
        frozen_due = {(r["locale"], r["key"]): str(r.get("due") or "") for r in doc["rows"]}
        frozen_recorded = {(r["locale"], r["key"]): str(r.get("recorded") or "") for r in doc["rows"]}
        frozen_meta = doc
    except Exception:  # noqa: BLE001
        print("no frozen list at %s: every gap counts as new" % args.baseline)
    if frozen:
        issued = frozen_meta.get("issued_rows")
        print("frozen list: %d row(s) at %s, issued with %s" % (len(frozen), os.path.basename(args.baseline),
                                                                issued if issued is not None else "no number"))
        if issued is not None and len(frozen) > int(issued):
            print("FAIL: the frozen list carries %d row(s) and was issued with %d - a frozen list may only shrink,"
                  " so a new gap is charged, never absorbed" % (len(frozen), int(issued)))
            return 1
        try:
            rel_base = os.path.relpath(os.path.abspath(args.baseline), os.path.dirname(HERE))
            prev_base = json.loads(subprocess.check_output(["git", "show", "HEAD:" + rel_base], cwd=HERE,
                                                           stderr=subprocess.DEVNULL))
            prev_rows = {(r.get("locale"), r.get("key")) for r in (prev_base.get("rows") or [])
                         if isinstance(r, dict)}
            grown = sorted(frozen - prev_rows)
            if grown and prev_base.get("issued_rows") == frozen_meta.get("issued_rows"):
                print("FAIL: the frozen list grew by %d row(s) and the number it was issued with did not change: %s"
                      % (len(grown), ", ".join("%s %s" % cell for cell in grown[:12])))
                print("      raise issued_rows in the same commit if the growth is meant, or charge the cells")
                return 1
            if grown:
                print("frozen list grew by %d row(s), and issued_rows was raised from %s to %s in the same commit"
                      % (len(grown), prev_base.get("issued_rows"), frozen_meta.get("issued_rows")))
            gone = sorted(prev_rows - frozen)
            if gone:
                print("frozen list shrank by %d row(s) this commit" % len(gone))
        except Exception as exc:  # noqa: BLE001
            print("frozen-list growth: NOT CHECKED, %s - this run did not compare the list against HEAD, so a row"
                  " added without a word would not be caught here" % str(exc).strip().splitlines()[-1][:120])
    # A GAP THE SHELL GREW INTO NEEDS ITS OWN DATED LINE, NOT A WIDER WAIVER. The shell began asking for 186 keys the
    # waiver was never cut against; folding them into the waiver would make a waiver that grows, which is a waiver that
    # has stopped measuring. So they live in their own record with their own date, and this gate reads it as a third
    # bucket: named, counted, and only allowed to shrink. A record that names a cell its pack now carries is stale and
    # fails, so the number can be seen falling instead of being quietly carried.
    dated = set()
    dated_meta = {}
    # THE RECORD DESCRIBES THE VENDORED TREE, so a run over any other tree does not read it. Measured 2026-12-25:
    # the gate's own self-test builds a one-pack fixture, the record's four de cells were "in their pack now" because
    # that fixture has no de pack at all, and the self-test failed on a gap that does not exist. An absent pack read
    # as a covered one is the same defect shape as an absent input read as an empty one.
    vendored = os.path.realpath(orig_dir) == os.path.realpath(DEFAULT_SHELL)
    if not vendored:
        print("new-drawn record: not read - this run measures %s, and the record describes the vendored tree" % orig_dir)
    try:
        if not vendored:
            raise FileNotFoundError(GROWTH)
        rec = json.load(open(GROWTH, encoding="utf-8"))
        dated = {(c[0], c[1]) for c in rec.get("cells") or [] if isinstance(c, list) and len(c) == 2}
        dated_meta = rec
    except FileNotFoundError:
        pass
    except Exception as exc:  # noqa: BLE001
        print("FAIL: the new-drawn record at %s cannot be read: %s" % (GROWTH, exc), file=sys.stderr)
        return 3
    new = [r for r in rows
           if (r["locale"], r["key"]) not in frozen and (r["locale"], r["key"]) not in waived
           and (r["locale"], r["key"]) not in dated]
    if dated:
        shell = dated_meta.get("shell") or {}
        print("new-drawn gap: %d cell(s) across %d pack(s), %d distinct key(s), dated %s, from shell %s - keys the shell "
              "began asking for after the waiver's reference set. Not a waiver: it covers nothing, and a cell that lands "
              "in its pack is deleted from this record in the same commit."
              % (len(dated), len({c[0] for c in dated}), len({c[1] for c in dated}), dated_meta.get("date", "undated"),
                 shell.get("build", "unknown")))
        covered_dated = sorted(dated - {(r["locale"], r["key"]) for r in rows})
        if covered_dated:
            print("FAIL: %d cell(s) in the new-drawn record are in their pack now - delete them, the gap fell: %s"
                  % (len(covered_dated), ", ".join("%s %s" % c for c in covered_dated[:12])))
            return 1
    if args.write_new_drawn:
        shell_build = ""
        try:
            shell_build = json.load(open(os.path.join(args.dir or DEFAULT_SHELL, "build.json"), encoding="utf-8")).get("build", "")
        except Exception:  # noqa: BLE001
            shell_build = "unknown"
        json.dump({
            "_note": ("Keys the shell asks for that neither the frozen list nor the dated waiver covers. Written once, "
                      "dated, and only shrinks: a cell that lands in its pack is deleted from here in the same commit, "
                      "so the number falls where it can be seen falling. This is not a waiver - it covers nothing and "
                      "excuses nothing; it names a gap the shell grew into so the gate can count it rather than either "
                      "widening the waiver or going red on work nobody has done yet."),
            "date": __import__("datetime").date.today().isoformat(),
            "shell": {"build": shell_build, "drawn_keys": len(drawn or reference)},  # measured, never typed: a constant in a
            # generated record drifts the first time the reference set moves, which is a hand-edited index one step quieter
            "cells": sorted([[r["locale"], r["key"]] for r in new]),
        }, open(GROWTH, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
        open(GROWTH, "a", encoding="utf-8").write("\n")
        print("wrote %s with %d cell(s)" % (GROWTH, len(new)))
        return 0
    # A FROZEN ROW IS COVERED ONLY IF THIS RUN READ THE PACK THAT WOULD CARRY IT. `frozen - rows` called every row
    # covered whose locale had no pack in the tree being measured, so the gate's own one-pack self-test printed
    # "8813 row(s) in the frozen list are covered now; delete them" and listed the whole list - advice to delete the
    # record, produced by measuring a tree that carries none of the packs. That is the absent-pack-read-as-covered
    # shape the new-drawn record was already guarded against a few lines above; this is the same guard on the frozen
    # list, and the rows it cannot see are printed as unmeasured instead of passing for done.
    packs_read = set(table)
    measured = {(r["locale"], r["key"]) for r in rows}
    outside_drawn = {cell for cell in frozen if cell[1] not in reference}
    if outside_drawn:
        print("frozen list: %d row(s) are outside this drawn reference; not tested as translations" % len(outside_drawn))
    stale = sorted(cell for cell in frozen - outside_drawn if cell[0] in packs_read and cell not in measured)
    unmeasured = sorted(cell for cell in frozen if cell[0] not in packs_read)
    for code in sorted({r["locale"] for r in new}):
        keys_here = [r["key"] for r in new if r["locale"] == code]
        print("  %-8s %3d new missing key(s): %s" % (code, len(keys_here), ", ".join(keys_here[:12])
                                                     + ("" if len(keys_here) <= 12 else " ...")))
    # A RECORDED GAP THAT NOBODY COUNTS IS HOW A GAP BECOMES PERMANENT. Every row in the frozen list carries the
    # date it was recorded and the date it is due. The count and the soonest due are printed every run, so the
    # number of cells a language still owes is a figure on the screen rather than a line in a JSON file, and a
    # row whose date has passed fails: fill the cell, or re-date the row in a commit that says why the date
    # moved. Measured 2026-12-25: two strings the shell had started drawing sat in 25 packs with nothing that
    # would ever bring them down, because a row without a date is a row that will still be there in a year.
    today = datetime.date.today().isoformat()
    undated = sorted(cell for cell in frozen if not frozen_due.get(cell))
    overdue = sorted(cell for cell in frozen if frozen_due.get(cell) and frozen_due[cell] < today)
    due_dates = sorted({d for d in frozen_due.values() if d})
    owed = sorted(cell for cell in frozen - outside_drawn if cell[0] in packs_read)
    if owed:
        print("recorded but owed: %d cell(s) across %d pack(s)%s"
              % (len(owed), len({c[0] for c in owed}), (", soonest due " + due_dates[0]) if due_dates else ""))
    for cell in undated:
        print("FAIL: the frozen row %s %s carries no due date - a row with no date is a row that will still be"
              " there in a year, so give it one" % cell)
    for cell in overdue[:10]:
        print("FAIL: the frozen row %s %s was due %s and the cell is still short - fill it, or re-date the row"
              " in a commit that says why the date moved" % (cell[0], cell[1], frozen_due[cell]))
    if undated or overdue:
        return 1
    if stale:
        print("%d row(s) in the frozen list are covered now; delete them:" % len(stale))
        for locale, key in stale[:15]:
            print("   %s %s" % (locale, key))
    if unmeasured:
        print("%d row(s) in the frozen list name a language this tree does not carry, so this run measured nothing"
              " about them: %s%s"
              % (len(unmeasured), ", ".join(sorted({cell[0] for cell in unmeasured})[:12]),
                 "" if len({cell[0] for cell in unmeasured}) <= 12 else " ..."))
    # THREE SHAPES, THREE VERDICTS, AND ONE NUMBER THAT HAS TO FALL. Decided 2026-12-26: a key a pack does not
    # carry is served from the English string at runtime, so it is a named fallback and not a defect - counted,
    # printed, and held to a ratchet. What is still a defect is a cell the pack carries and does not answer (an
    # empty string, whitespace, a marker) and a cell that answers in English where the pack has the key. The
    # ratchet is what stops the fallback half becoming a quiet amnesty: the count is recorded with the date it is
    # due to fall, the gate fails if it rises, and it fails if the date passes with the count unchanged.
    fallback_cells, hollow_cells, english_gap = [], [], []
    for row in new:
        code, key = row["locale"], row["key"]
        got = vals.get(code) or {}
        if (code, key) in english_cell_set:
            english_gap.append(row)
        elif key in got and not nonempty_string(got.get(key)):
            hollow_cells.append(row)
        elif key in got:
            english_gap.append(row)
        else:
            fallback_cells.append(row)

    PLACEHOLDERS = {"???", "...", "%s", "{{}}"}
    marked = [(r["locale"], r["key"], (vals.get(r["locale"]) or {}).get(r["key"])) for r in hollow_cells
              if isinstance((vals.get(r["locale"]) or {}).get(r["key"]), str)
              and str((vals.get(r["locale"]) or {}).get(r["key"])).strip().lower().startswith(("todo:", "fixme:", "tbd:"))]
    if marked:
        hollow_cells = [r for r in hollow_cells if (r["locale"], r["key"], (vals.get(r["locale"]) or {}).get(r["key"])) not in marked]
        hollow_cells += [{"locale": c, "key": k} for c, k, _v in marked]

    fallback_cells.sort(key=lambda r: (r["locale"], r["key"]))
    today = args.today or today
    canonical_fallbacks = os.path.realpath(args.fallbacks) == os.path.realpath(FALLBACKS)
    record = None
    failed = False
    try:
        with open(args.fallbacks, encoding="utf-8") as fh:
            record = json.load(fh)
        opening, history, issued = fallback_issue(record, require_history=canonical_fallbacks)
    except FileNotFoundError:
        if fallback_cells and not args.write_fallbacks:
            print("FAIL: no fallback record at %s - a fallback nobody counts is a fallback that stays. Write one"
                  " with --write-fallbacks in the commit that introduces the gap." % args.fallbacks)
            failed = True
    except (OSError, ValueError) as exc:
        print("FAIL: invalid fallback record at %s: %s" % (args.fallbacks, exc), file=sys.stderr)
        return 1

    if args.write_fallbacks:
        measured = len(fallback_cells)
        if record is None:
            opening, history, issued = measured, [], measured
            record = {"_note": "Named English fallbacks for drawn keys. Increases must carry a reason in the issuance history."}
        history = list(history)
        if measured != issued:
            reason = (args.fallback_reissue_reason or "").strip()
            if measured > issued and not reason:
                print("FAIL: fallback re-issue raises %d to %d without a written reason; record unchanged"
                      % (issued, measured), file=sys.stderr)
                return 1
            history.append({"from": issued, "to": measured, "date": today, **({"reason": reason} if reason else {})})
        next_record = dict(record, date=today, initial_issued=opening, issuance_history=history, issued=measured,
                           due=record.get("due") or (datetime.date.fromisoformat(today) + datetime.timedelta(days=30)).isoformat(),
                           cells=[[r["locale"], r["key"]] for r in fallback_cells])
        try:
            fallback_issue(next_record, require_history=True)
        except ValueError as exc:
            print("FAIL: invalid fallback re-issue: %s" % exc, file=sys.stderr)
            return 1
        adjacent = args.fallbacks + ".tmp"
        with open(adjacent, "w", encoding="utf-8") as fh:
            json.dump(next_record, fh, indent=1, ensure_ascii=False)
            fh.write("\n")
        os.replace(adjacent, args.fallbacks)
        print("wrote %s at %d fallback cell(s)" % (args.fallbacks, measured))
        return 0

    if record is not None:
        for event in history:
            if event["to"] > event["from"]:
                print("fallback re-issued %s: %d -> %d. Reason: %s"
                      % (event["date"], event["from"], event["to"], event["reason"].strip()))

    # THE FALLBACK IS NAMED BEFORE ANY DEFECT IS NAMED, AND ON EVERY RUN. A fallback that is printed only on a
    # green run is a fallback nobody sees on the runs that matter - and the count is a ratchet, not a note: it
    # fails when it rises, and it fails when its due date passes with the count unchanged.
    if fallback_cells:
        per_key = {}
        for row in fallback_cells:
            per_key[row["key"]] = per_key.get(row["key"], 0) + 1
        packs_hit = sorted({r["locale"] for r in fallback_cells})
        print("fallback: %d cell(s) across %d pack(s), %d distinct key(s) - the pack does not carry them and the"
              " shell serves the English string instead" % (len(fallback_cells), len(packs_hit), len(per_key)))
        print("  keys: " + ", ".join("%s %d" % (k, n) for k, n in sorted(per_key.items())))
        print("  packs: " + ", ".join(packs_hit[:12]) + ("" if len(packs_hit) <= 12 else " ..."))
        if record is not None:
            due = str(record.get("due") or "")
            if len(fallback_cells) > issued:
                rising = sorted({r["key"] for r in fallback_cells})
                print("FAIL: the fallback count rose from %d to %d - a named fallback that grows is a translation"
                      " gap nobody is chasing, and this record is what makes it visible: %s"
                      % (issued, len(fallback_cells), ", ".join(rising[:12])))
                failed = True
            elif len(fallback_cells) == issued and due and today >= due:
                print("FAIL: the fallback count was %d when the record was issued and is %d on its due date %s -"
                      " it has not fallen, so the fallback has become permanent. Fill cells and re-issue the record"
                      " lower, or re-date it in a commit that says why." % (issued, len(fallback_cells), due))
                failed = True
            elif len(fallback_cells) < issued:
                print("  the count fell from %d to %d; re-issue %s at %d in the commit that filled them"
                      % (issued, len(fallback_cells), args.fallbacks, len(fallback_cells)))
            print("  recorded: %d cell(s) issued %s, due to fall by %s"
                  % (issued, record.get("date") or "undated", due or "no date"))

    if hollow_cells:
        print("FAIL: %d cell(s) are carried by their pack and answer nothing - an empty string, whitespace or a"
              " marker renders as a blank button, which is not a fallback to English" % len(hollow_cells))
        for row in hollow_cells[:12]:
            print("   %s %s = %r" % (row["locale"], row["key"], (vals.get(row["locale"]) or {}).get(row["key"])))
        failed = True

    if english_gap:
        unwaived = sorted({r["key"] for r in english_gap})
        qualifier = " and not on the waiver" if waived else ""
        print("FAIL: %d (pack, key) gap(s) for drawn keys, outside the existing gap records%s: %s"
              % (len(english_gap), qualifier, ", ".join(unwaived[:12]) + (" and %d more" % (len(unwaived) - 12) if len(unwaived) > 12 else "")))
        print("  these carry the English string in a pack that has the key: a gap, not a fallback."
              " %d distinct drawn key(s) across %d pack(s)." % (len(unwaived), len({r["locale"] for r in english_gap})))
        failed = True

    if failed:
        return 1
    if waived:
        print("PASS: every drawn key is in every pack, on the frozen list, or on the dated waiver above")
    else:
        print("PASS: every drawn key is in every pack, or on the frozen list")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
