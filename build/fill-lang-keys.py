#!/usr/bin/env python3
"""Fill the gaps in the language packs that are not already frozen, with the English string.

A pack the site serves short of a key is a label that falls back to English at runtime.
The shell already falls back, so the image behaves the same either way - but
check-lang-keys.py is right to call a key that English carries and a pack does not a new
defect, and a re-fetch puts those gaps back every time because the gap is in the site.

This fills only the keys that are NOT on the frozen list in build/lang-keys-baseline.json.
The frozen list is the set of gaps that were measured before this check existed; filling
those would rewrite thousands of strings with English and hide the real work. Anything
new is filled with the English value and named in the output, so the pack renders a
readable label in the meantime and the gate stays green for the right reason.

  python3 build/fill-lang-keys.py            # fill, and say what was filled
  python3 build/fill-lang-keys.py --check    # say what would be filled, change nothing
"""
import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BASELINE = os.path.join(HERE, "lang-keys-baseline.json")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell"))
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    lang = os.path.join(args.dir, "lang")
    en_path = os.path.join(lang, "en.json")
    if not os.path.isfile(en_path):
        print("UNMEASURED: no lang/en.json under %s" % args.dir)
        return 3
    en = json.load(open(en_path, encoding="utf-8"))
    # The same reference the build gate reads. This step used to iterate every key lang/en.json
    # defines, which is 1,097 while the shell asks for 685: the two readers disagreed by 412 keys,
    # so a fetch that was healthy reported thousands of gaps and the fill wrote English into them.
    # One list, one answer, and the same behaviour when the list is not there: UNMEASURED, exit 3,
    # never a silent fall back to the whole dictionary.
    drawn_path = os.path.join(args.dir, "tools", "asked-for-keys.json")
    try:
        drawn = set(json.load(open(drawn_path, encoding="utf-8"))["keys"])
    except Exception as exc:  # noqa: BLE001
        print("UNMEASURED: cannot read the drawn-key list at %s (%s)" % (drawn_path, exc))
        print("not a pass: without it this step would measure against every key the dictionary holds")
        return 3
    unheld = sorted(drawn - set(en))
    if unheld:
        print("FAIL: %d drawn key(s) are not in lang/en.json: %s"
              % (len(unheld), ", ".join(unheld[:12]) + ("" if len(unheld) <= 12 else " ...")))
        return 1
    frozen = set()
    if os.path.isfile(BASELINE):
        frozen = {(r["locale"], r["key"]) for r in json.load(open(BASELINE, encoding="utf-8"))["rows"]}
    filled, packs, new_keys = 0, 0, set()
    for path in sorted(glob.glob(os.path.join(lang, "*.json"))):
        code = os.path.basename(path)[:-5]
        if code in ("index", "en"):
            continue
        try:
            pack = json.load(open(path, encoding="utf-8"))
        except Exception:  # noqa: BLE001
            continue
        if not isinstance(pack, dict):
            continue
        todo = [k for k in drawn if k not in pack and (code, k) not in frozen]
        if not todo:
            continue
        packs += 1
        for k in todo:
            pack[k] = en[k]
            new_keys.add(k)
            filled += 1
        if not args.check:
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(pack, fh, ensure_ascii=False, separators=(",", ":"))
    verb = "would fill" if args.check else "filled"
    print("lang: %s %d key(s) in %d pack(s) of the %d the shell asks for%s"
          % (verb, filled, packs, len(drawn),
             "" if not new_keys else ": " + ", ".join(sorted(new_keys)[:12]) +
             ("" if len(new_keys) <= 12 else " and %d more" % (len(new_keys) - 12))))
    return 0


if __name__ == "__main__":
    sys.exit(main())
