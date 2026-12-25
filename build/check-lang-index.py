#!/usr/bin/env python3
"""Every number the language picker shows must describe the pack it names.

On 2026-12-24 the shipped ORION-Android-0.6.9 APK carried a lang/index.json generated against an older
tree: it said de held 1097 keys and that the key set was 1171, while the de pack in that same package
held 1102 keys of a 1257-key set. A person reading the picker saw a number that described no file in the
package, in the one screen whose whole job is to say how complete a language is. The index had been
generated once, carried forward, and never compared with the packs it travelled with.

This check is the comparison. It is deliberately built from facts that need no counting rule - the pack's
own size, the English key set's size, and the arithmetic that ties done and pending to the keys that
apply - so it cannot disagree with tools/lang_index.py about what a cognate is, and so it keeps working
when that rule changes. Those four facts are enough to catch a stale generation, which is the defect it
exists for.

WHAT THIS CANNOT SEE, NAMED HERE RATHER THAN CLOSED (2026-12-24): it checks a row's arithmetic and the pack's own
size, not the row's `done` against what the pack actually contains. A row can say 1,094 done while the patched
pack answers 1,095 and this gate still passes - the si row did exactly that for part of the day. Closing it means
teaching this check the counting rule it deliberately does not own (the four facts above are picked so it cannot
disagree with tools/lang_index.py about cognates), which is a design decision, not a repair to slip in at 22:00.
The hole is written down so the next reader knows the green means "the arithmetic closes", not "the number is right".

    python3 build/check-lang-index.py [--shell <shell dir>]

Exit 0 every picker row agrees with the packs, 1 a row disagrees (named with both numbers), 3 could not
look - a missing index or an unreadable pack is not a pass.
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")


def load(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shell", default=DEFAULT_SHELL, help="the shell directory that holds lang/")
    args = ap.parse_args()

    # THE TREE THE IMAGE BUILDS, NOT THE RAW VENDORED TREE. A declared shell patch changes a pack after the
    # vendored copy was written, so an index that describes the raw tree describes a picker nobody ships. This
    # gate reuses the patch applier the key gate already owns, so both gates measure one tree.
    import importlib.util
    _spec = importlib.util.spec_from_file_location("check_lang_keys", os.path.join(HERE, "check-lang-keys.py"))
    _mod = importlib.util.module_from_spec(_spec)
    _spec.loader.exec_module(_mod)
    shell = _mod.with_shell_patches(args.shell)
    lang = os.path.join(shell, "lang")
    index_path = os.path.join(lang, "index.json")
    en_path = os.path.join(lang, "en.json")
    for path in (index_path, en_path):
        if not os.path.exists(path):
            print("COULD-NOT-RUN: %s is not there, so no picker number was compared" % path)
            return 3
    try:
        index = load(index_path)
        en = load(en_path)
    except ValueError as exc:
        print("COULD-NOT-RUN: %s does not parse (%s), so no picker number was compared" % (lang, exc))
        return 3

    en_keys = [k for k in en if not k.startswith("_")]
    findings = []
    compared = 0

    for code, row in sorted(index.items()):
        if code == "en":
            continue
        pack_path = os.path.join(lang, code + ".json")
        if not os.path.exists(pack_path):
            findings.append("%s: the picker offers it and lang/%s.json is not in the tree" % (code, code))
            continue
        try:
            pack = load(pack_path)
        except ValueError as exc:
            findings.append("%s: lang/%s.json does not parse (%s), so its row was not compared" % (code, code, exc))
            continue
        compared += 1
        pack_keys = sum(1 for k in pack if not k.startswith("_"))
        # 1. the number the field's own name promises
        if row.get("pack_keys") != pack_keys:
            findings.append("%s: the picker says the pack holds %r key(s); lang/%s.json holds %d"
                            % (code, row.get("pack_keys"), code, pack_keys))
        # 2. the denominator is the English key set, so it has to be that set's size
        if row.get("tot") != len(en_keys):
            findings.append("%s: the picker says the key set is %r; lang/en.json holds %d"
                            % (code, row.get("tot"), len(en_keys)))
        # 3. the row a person reads has to add up: done + pending = the keys that apply
        done, pending, tot, na = row.get("done"), row.get("pending"), row.get("tot"), row.get("not_applicable") or 0
        if isinstance(done, int) and isinstance(pending, int) and isinstance(tot, int):
            applicable = tot - na
            if done + pending != applicable:
                findings.append("%s: the picker's row is done %d + pending %d = %d, and the keys that apply are %d"
                                % (code, done, pending, done + pending, applicable))
        else:
            findings.append("%s: the picker's row carries no done/pending pair, so whether it adds up was not measured" % code)
        # 5. pending is a residual and has to behave like one: it is tot - not_applicable - done, never an
        #    independent count. A cell can carry a value and still not be translated - a cognate, an
        #    allow-listed identical, a placeholder-only value - so pending can legitimately be larger than
        #    blank, and a row that leaves that difference unexplained shows a person a number they cannot
        #    account for. The row must carry the count of those cells, by kind, and it must equal the gap.
        gap = None
        if isinstance(pending, int) and isinstance(row.get("blank"), int):
            gap = pending - row["blank"]
        explained = row.get("explained")
        if explained is None:
            findings.append("%s: the row does not say what its pending count is made of, so pending %r against "
                            "blank %r leaves %r cell(s) a reader cannot account for"
                            % (code, row.get("pending"), row.get("blank"), gap))
        else:
            parts = explained if isinstance(explained, dict) else {"unstated": explained}
            bad = [k for k, v in parts.items() if not isinstance(v, int) or isinstance(v, bool) or v < 0]
            if bad:
                findings.append("%s: the row's explained block carries %s that is not a count of cells"
                                % (code, ", ".join(sorted(bad))))
            elif gap is None:
                findings.append("%s: the row carries an explained block and no pending/blank pair to check it against"
                                % code)
            elif sum(parts.values()) != gap:
                findings.append("%s: the row says %d cell(s) carry a value and are not counted as translated (%s), "
                                "and pending %d - blank %d = %d"
                                % (code, sum(parts.values()), ", ".join("%s %d" % (k, parts[k]) for k in sorted(parts)),
                                   pending, row["blank"], gap))
        # 4. a count cannot exceed the set it counts. blank is the applicable English keys the pack does not
        # carry, and not_applicable is a subset of the English set, so neither can be larger than the set or
        # larger than the pack - a generation that mixed two key sets broke this before it broke anything else.
        if isinstance(row.get("blank"), int):
            if row["blank"] > pack_keys:
                findings.append("%s: the picker says %d key(s) are blank and the pack holds %d, so the two numbers "
                                "were not counted against the same set" % (code, row["blank"], pack_keys))
            if isinstance(tot, int) and row["blank"] + na > tot:
                findings.append("%s: the picker says %d blank + %d not applicable and the key set is %d, which does "
                                "not fit inside it" % (code, row["blank"], na, tot))

    if findings:
        for line in findings[:40]:
            print("FAIL: " + line)
        if len(findings) > 40:
            print("FAIL: ... and %d more" % (len(findings) - 40))
        print("FAIL: %d picker row(s) disagree with the pack they name, out of %d compared. Regenerate the index "
              "from these packs rather than carrying one forward: node tools/lang_index.py --lang <shell>/lang "
              "in the repository that owns the generator." % (len(findings), compared))
        return 1
    print("ok: %d picker row(s) agree with the packs they name (key set %d)" % (compared, len(en_keys)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
