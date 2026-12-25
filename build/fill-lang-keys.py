#!/usr/bin/env python3
"""Name the keys the site's packs are short of. Never write English into a pack.

A pack the site serves short of a key is a label that falls back to English at runtime.
The shell already falls back, so the image behaves the same either way - but this step
used to close the gap by writing the English string into the pack, and that is a
different thing: the pack then claims a translation nobody wrote, the count looks
complete, and the person who reads the English is the user who picked Burmese.

Measured 2026-12-22: a re-fetch filled 2,112 cells across 96 packs - a_sec, sixteen
sec_*, three ab_* and two qs_* keys that had just landed in the shell. The only thing
between that and an image was a count (FILL_LIMIT), which is a count, not a judgement:
twenty-two keys would have gone in without a word. So the writing is gone from the build
path, and the gap is named instead, with the keys, the packs and the English each one is
missing. What stops the build now is not the size of the gap but a gap that cannot be
accounted for: a pack that will not parse, a locale the picker offers that has no file,
a key the shell asks for that English does not define.

  python3 build/fill-lang-keys.py            # report the gap, change nothing
  python3 build/fill-lang-keys.py --json     # the same, machine-readable
  python3 build/fill-lang-keys.py --gate --gap-out build/shell-lang-gap.json
                                             # report, write the gap file, exit 4 only
                                             # for a gap this cannot account for
  python3 build/fill-lang-keys.py --write-english   # the old behaviour, by hand only,
                                                    # never from fetch-shell.py

The frozen list in build/lang-keys-baseline.json holds the gaps measured before the gate
existed. They are counted separately and never repaired: a key that was already missing
is not a new defect, and a key that has just landed is.
"""
import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BASELINE = os.path.join(HERE, "lang-keys-baseline.json")
DEFAULT_GAP_OUT = os.path.join(HERE, "shell-lang-gap.json")
REFUSED = 4
UNMEASURED = 3


def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell"))
    ap.add_argument("--json", action="store_true", help="emit the gap as JSON on stdout")
    ap.add_argument("--gate", action="store_true",
                    help="report, write the gap file, and exit 4 only for a gap that cannot be accounted for")
    ap.add_argument("--gap-out", default=DEFAULT_GAP_OUT, help="where --gate writes the named gap")
    ap.add_argument("--write-english", action="store_true",
                    help="write the English string into each short pack (by hand only; the build never does this)")
    ap.add_argument("--check", action="store_true", help="kept for callers that pass it: report, change nothing")
    args = ap.parse_args()
    lang = os.path.join(args.dir, "lang")
    en_path = os.path.join(lang, "en.json")
    if not os.path.isfile(en_path):
        print("UNMEASURED: no lang/en.json under %s" % args.dir)
        return UNMEASURED
    try:
        en = load_json(en_path)
    except Exception as exc:  # noqa: BLE001
        print("UNMEASURED: lang/en.json will not parse (%s)" % exc)
        return UNMEASURED
    # The same reference the build gate reads. This step used to iterate every key lang/en.json
    # defines, which is 1,097 while the shell asks for 685: the two readers disagreed by 412 keys,
    # so a fetch that was healthy reported thousands of gaps and the fill wrote English into them.
    # One list, one answer, and the same behaviour when the list is not there: UNMEASURED, exit 3,
    # never a silent fall back to the whole dictionary.
    drawn_path = os.path.join(args.dir, "tools", "asked-for-keys.json")
    try:
        drawn = set(load_json(drawn_path)["keys"])
    except Exception as exc:  # noqa: BLE001
        print("UNMEASURED: cannot read the drawn-key list at %s (%s)" % (drawn_path, exc))
        print("not a pass: without it this step would measure against every key the dictionary holds")
        return UNMEASURED

    unaccounted = []
    unheld = sorted(drawn - set(en))
    if unheld:
        unaccounted.append({
            "what": "drawn-key-without-english",
            "detail": "%d key(s) the shell asks for are not in lang/en.json: %s"
                      % (len(unheld), ", ".join(unheld[:12]) + ("" if len(unheld) <= 12 else " ...")),
        })

    # The picker's own list is what says which packs must exist. A locale it offers with no file
    # is a language the image cannot render, and that is a gap nothing here can name.
    index_path = os.path.join(lang, "index.json")
    offered = []
    if os.path.isfile(index_path):
        try:
            idx = load_json(index_path)
            offered = [c for c in idx if c not in ("en", "index")] if isinstance(idx, dict) else []
        except Exception as exc:  # noqa: BLE001
            unaccounted.append({"what": "picker-index-unreadable",
                                "detail": "lang/index.json will not parse (%s)" % exc})

    frozen = set()
    if os.path.isfile(BASELINE):
        try:
            frozen = {(r["locale"], r["key"]) for r in load_json(BASELINE)["rows"]}
        except Exception as exc:  # noqa: BLE001
            unaccounted.append({"what": "frozen-list-unreadable",
                                "detail": "lang-keys-baseline.json will not parse (%s)" % exc})

    gap = {}          # key -> {"english": str, "packs": [codes]}
    frozen_cells = 0
    packs_seen = 0
    for path in sorted(glob.glob(os.path.join(lang, "*.json"))):
        code = os.path.basename(path)[:-5]
        if code in ("index", "en"):
            continue
        packs_seen += 1
        try:
            pack = load_json(path)
        except Exception as exc:  # noqa: BLE001
            unaccounted.append({"what": "pack-unreadable", "detail": "%s.json will not parse (%s)" % (code, exc)})
            continue
        if not isinstance(pack, dict):
            unaccounted.append({"what": "pack-not-a-map", "detail": "%s.json holds %s, not an object of keys"
                                % (code, type(pack).__name__)})
            continue
        for k in drawn:
            if k in pack or k not in en:
                continue
            if (code, k) in frozen:
                frozen_cells += 1
                continue
            entry = gap.setdefault(k, {"english": en.get(k, ""), "packs": []})
            entry["packs"].append(code)

    for code in offered:
        if not os.path.isfile(os.path.join(lang, "%s.json" % code)):
            unaccounted.append({"what": "offered-pack-absent",
                                "detail": "the picker offers %s and lang/%s.json is not here" % (code, code)})

    keys = [{"key": k, "english": v["english"], "packs": sorted(v["packs"])} for k, v in sorted(gap.items())]
    cells = sum(len(k["packs"]) for k in keys)
    families = {}
    for k in keys:
        fam = k["key"].split("_")[0]
        f = families.setdefault(fam, {"keys": 0, "cells": 0})
        f["keys"] += 1
        f["cells"] += len(k["packs"])
    report = {
        "dir": args.dir,
        "drawn": len(drawn),
        "english_keys": len(en),
        "packs": packs_seen,
        "gap_keys": len(keys),
        "gap_cells": cells,
        "frozen_cells": frozen_cells,
        "families": dict(sorted(families.items(), key=lambda kv: -kv[1]["cells"])),
        "keys": keys,
        "unaccounted": unaccounted,
    }

    if args.write_english:
        # The old behaviour, kept for a person doing it on purpose and for nothing else. The build
        # calls --gate, and --gate never writes a value into a pack.
        for k in keys:
            for code in k["packs"]:
                p = os.path.join(lang, "%s.json" % code)
                pack = load_json(p)
                pack[k["key"]] = k["english"]
                with open(p, "w", encoding="utf-8") as fh:
                    json.dump(pack, fh, ensure_ascii=False, separators=(",", ":"))
        print("lang: wrote the English string into %d cell(s) across %d key(s) by hand" % (cells, len(keys)))

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=1))
        return REFUSED if (args.gate and unaccounted) else 0

    if cells:
        top = ", ".join("%s %d key(s)/%d cell(s)" % (f, v["keys"], v["cells"]) for f, v in report["families"].items())
        named = ", ".join(k["key"] for k in keys[:12]) + ("" if len(keys) <= 12 else ", ... and %d more" % (len(keys) - 12))
        print("lang: the site's packs are short of %d key(s) the shell asks for - %d cell(s) across %d pack(s)"
              % (len(keys), cells, packs_seen))
        print("  by family: %s" % top)
        print("  named: %s" % named)
        print("  already frozen, not counted above: %d cell(s) in build/lang-keys-baseline.json" % frozen_cells)
        print("  what would make it whole: those keys translated in the site's own packs, or the shell no")
        print("  longer asking for them. Not a fill: an English cell is a translation nobody wrote.")
    else:
        print("lang: every pack the site serves carries every key the shell asks for that English defines")

    if unaccounted:
        print("REFUSED: the packs cannot be accounted for - this is not a key gap, it is a pack this")
        print("  build cannot read or a key with no English to name:")
        for row in unaccounted[:12]:
            print("  %s: %s" % (row["what"], row["detail"]))
        if len(unaccounted) > 12:
            print("  ... and %d more" % (len(unaccounted) - 12))
        return REFUSED

    if args.gate:
        out = {"dir": args.dir, "gap_keys": len(keys), "gap_cells": cells,
               "frozen_cells": frozen_cells, "families": report["families"], "keys": keys}
        with open(args.gap_out, "w", encoding="utf-8") as fh:
            json.dump(out, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        print("  written: %s - every key with its packs and the English string each pack is missing" % args.gap_out)
        if cells:
            print("KNOWN GAP: %d key(s) in %d pack(s). The build continues; the language gate counts these" % (len(keys), packs_seen))
            print("  as new defects and says so by name, which is the honest red. Nothing was written into a pack.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
