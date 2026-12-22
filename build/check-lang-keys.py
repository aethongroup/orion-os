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
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
BASELINE = os.path.join(HERE, "lang-keys-baseline.json")
WAIVER = os.path.join(HERE, "lang-keys-waiver.json")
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


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.environ.get("ORION_SHELL_DIR") or DEFAULT_SHELL)
    ap.add_argument("--write-baseline", action="store_true")
    ap.add_argument("--waiver", default=WAIVER, help="waiver file, or 'none' to measure without one")
    ap.add_argument("--today", default=None, help="override today's date (YYYY-MM-DD) for the waiver's expiry")
    ap.add_argument("--require-index", action="store_true", help="require every offered locale to have a readable pack")
    args = ap.parse_args(argv[1:])

    try:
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
    unheld = sorted(drawn - reference)
    if unheld:
        print("FAIL: %d drawn key(s) are not in lang/%s.json: %s"
              % (len(unheld), REFERENCE, ", ".join(unheld[:12]) + ("" if len(unheld) <= 12 else " ...")))
        return 1
    reference = drawn
    print("reference: %d drawn keys of the %d lang/%s.json holds" % (len(reference), len(table.get(REFERENCE) or ()), REFERENCE))

    missing = {}
    for code, have in table.items():
        if code == REFERENCE:
            continue
        gap = sorted(reference - have)
        if gap:
            missing[code] = gap
    total = sum(len(v) for v in missing.values())
    print("the drawn reference carries %d keys, %d other packs, %d missing entr%s across %d pack(s)"
          % (len(reference), len(table) - 1, total, "y" if total == 1 else "ies",
             len(missing)))

    rows = [{"locale": code, "key": key} for code, gap in missing.items() for key in gap]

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

    waived = set()
    if args.waiver and args.waiver != "none" and os.path.exists(args.waiver):
        try:
            with open(args.waiver, encoding="utf-8") as handle:
                waiver = json.load(handle)
            if not isinstance(waiver, dict):
                raise ValueError("not a JSON object")
            for field in WAIVER_FIELDS:
                if not waiver.get(field):
                    raise ValueError("field %r is missing or empty" % field)
            keys = [str(k) for k in waiver["keys"]]
            locales = [str(p) for p in waiver["packs"]]
            if len(set(keys)) != len(keys) or len(set(locales)) != len(locales):
                raise ValueError("it names a key or a pack twice")
            for field in ("date", "expires"):
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(waiver[field])):
                    raise ValueError("%s is not a YYYY-MM-DD date" % field)
        except Exception as exc:  # noqa: BLE001
            print("FAIL: the waiver at %s cannot be read: %s" % (args.waiver, exc), file=sys.stderr)
            print("a waiver that cannot be read is not a pass: fix it, or delete it and let the gate speak",
                  file=sys.stderr)
            return 1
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
        if today > str(waiver["expires"]):
            print("FAIL: the waiver expired on %s and today is %s - the gap it names is still here, so the gate"
                  " is red again" % (waiver["expires"], today))
            return 1
        covered = sorted(waived - {(r["locale"], r["key"]) for r in rows})
        if covered:
            print("%d cell(s) the waiver names are in their pack now: %s"
                  % (len(covered), ", ".join("%s %s" % cell for cell in covered[:12])))
            print("FAIL: the waiver is stale - the translation landed, so delete %s and let the gate measure"
                  " the gap it names" % args.waiver)
            return 1

    frozen = set()
    try:
        frozen = {(r["locale"], r["key"]) for r in json.load(open(BASELINE, encoding="utf-8"))["rows"]}
    except Exception:  # noqa: BLE001
        print("no frozen list at %s: every gap counts as new" % BASELINE)
    new = [r for r in rows
           if (r["locale"], r["key"]) not in frozen and (r["locale"], r["key"]) not in waived]
    stale = sorted(frozen - {(r["locale"], r["key"]) for r in rows})
    for code in sorted({r["locale"] for r in new}):
        keys_here = [r["key"] for r in new if r["locale"] == code]
        print("  %-8s %3d new missing key(s): %s" % (code, len(keys_here), ", ".join(keys_here[:12])
                                                     + ("" if len(keys_here) <= 12 else " ...")))
    if stale:
        print("%d row(s) in the frozen list are covered now; delete them:" % len(stale))
        for locale, key in stale[:15]:
            print("   %s %s" % (locale, key))
    if new:
        unwaived = sorted({r["key"] for r in new})
        print("FAIL: %d drawn key(s) are not in their pack%s: %s"
              % (len(new), " and not on the waiver" if waived else "",
                 ", ".join(unwaived[:12]) + ("" if len(unwaived) <= 12 else " ...")))
        return 1
    if waived:
        print("PASS: every drawn key is in every pack, on the frozen list, or on the dated waiver above")
    else:
        print("PASS: every drawn key is in every pack, or on the frozen list")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
