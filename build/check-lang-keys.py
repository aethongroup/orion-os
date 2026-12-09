#!/usr/bin/env python3
"""Every key the shell declares has to exist in every language pack.

This is the cheap half of the language gate. build/check-latin-chrome.mjs runs the shell
in a browser and reads the screen, which is the only way to know what a person sees - but
it costs a session to discover something this can name in a second: French was missing 86
of the shell's keys, German 40, Arabic 12, and that is why the launcher's group names
(Work, Tools, Media, System) stayed English in French while Arabic had them all along.

What counts as "declared": the shell's own English table, wherever it is written -
the inline L={en:{...}} literal, every Object.assign(L.en,{...}), every
registerStrings({en:{...}}), and L.en.key = ... assignments. The objects are read with a
brace matcher that understands quotes, not a regex, because a string containing a brace
would otherwise end the object early and silently drop keys.

The frozen list, build/lang-keys-baseline.json, holds the keys missing today, so the gate
is green while the packs are being refreshed and red for anything new. It only shrinks.

    python3 build/check-lang-keys.py                  # check
    python3 build/check-lang-keys.py --write-baseline # record what is missing now
    python3 build/check-lang-keys.py --dir PATH       # check another copy of the shell
"""
import argparse
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
BASELINE = os.path.join(HERE, "lang-keys-baseline.json")


def object_at(text, start):
    """The balanced {...} that starts at or after `start`, quote aware."""
    i = text.find("{", start)
    if i < 0:
        return None
    depth, k, quote = 0, i, None
    while k < len(text):
        c = text[k]
        if quote:
            if c == "\\":
                k += 2
                continue
            if c == quote:
                quote = None
        elif c in "'\"`":
            quote = c
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return text[i:k + 1]
        k += 1
    return None


def top_keys(obj):
    """The property names at depth 1 of a JS object literal."""
    keys, depth, k, quote = [], 0, 0, None
    while k < len(obj):
        c = obj[k]
        if quote:
            if c == "\\":
                k += 2
                continue
            if c == quote:
                quote = None
            k += 1
            continue
        if c in "'\"`":
            quote = c
            k += 1
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        elif depth == 1 and (c.isalpha() or c == "_"):
            m = re.match(r"([A-Za-z_][A-Za-z0-9_]*)\s*:", obj[k:])
            if m and (k == 0 or obj[k - 1] in "{,\n\r\t "):
                keys.append(m.group(1))
                k += m.end()
                continue
        k += 1
    return keys


def declared(html):
    keys = set()
    for m in re.finditer(r"Object\.assign\(\s*L\.en\s*,", html):
        obj = object_at(html, m.end())
        if obj:
            keys |= set(top_keys(obj))
    for m in re.finditer(r"registerStrings\(\s*\{\s*en\s*:", html):
        obj = object_at(html, m.end() - 1)
        if obj:
            keys |= set(top_keys(obj))
    for m in re.finditer(r"L\s*=\s*\{\s*en\s*:", html):
        obj = object_at(html, m.end() - 1)
        if obj:
            keys |= set(top_keys(obj))
    for m in re.finditer(r"L\.en\.([A-Za-z_][A-Za-z0-9_]*)\s*=", html):
        keys.add(m.group(1))
    return keys


def packs(shell):
    out = {}
    for path in sorted(glob.glob(os.path.join(shell, "lang", "*.json"))):
        name = os.path.basename(path)
        if name == "index.json":
            continue
        try:
            out[name[:-5]] = set(json.load(open(path, encoding="utf-8")))
        except Exception as exc:  # noqa: BLE001
            print("  %-8s unreadable: %s" % (name, exc))
    return out


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.environ.get("ORION_SHELL_DIR") or DEFAULT_SHELL)
    ap.add_argument("--write-baseline", action="store_true")
    args = ap.parse_args(argv[1:])

    index = os.path.join(args.dir, "index.html")
    if not os.path.isfile(index):
        print("cannot look: no %s" % index)
        return 2
    html = open(index, encoding="utf-8", errors="replace").read(4_000_000)
    keys = declared(html)
    table = packs(args.dir)
    if not keys or not table:
        print("cannot look: %d declared keys, %d packs - a check that cannot look is not a pass"
              % (len(keys), len(table)))
        return 2

    missing = {}
    for code, have in table.items():
        gap = sorted(keys - have)
        if gap:
            missing[code] = gap
    total = sum(len(v) for v in missing.values())
    print("%d keys declared by the shell, %d packs, %d missing entr%s across %d pack(s)"
          % (len(keys), len(table), total, "y" if total == 1 else "ies", len(missing)))

    rows = [{"locale": code, "key": key} for code, gap in missing.items() for key in gap]

    if args.write_baseline:
        with open(BASELINE, "w", encoding="utf-8") as fh:
            json.dump({
                "_note": ("Keys the shell declares in its English table that a language pack does "
                          "not carry, measured by build/check-lang-keys.py on 2026-12-09. This list "
                          "only shrinks: when a pack is refreshed, delete the rows it covered."),
                "rows": sorted(rows, key=lambda r: (r["locale"], r["key"])),
            }, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        print("baseline: %s (%d rows)" % (BASELINE, len(rows)))
        return 0

    frozen = set()
    try:
        frozen = {(r["locale"], r["key"]) for r in json.load(open(BASELINE, encoding="utf-8"))["rows"]}
    except Exception:  # noqa: BLE001
        print("no frozen list at %s: every gap counts as new" % BASELINE)
    new = [r for r in rows if (r["locale"], r["key"]) not in frozen]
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
        print("FAIL: %d key(s) the shell can show are not in their pack" % len(new))
        return 1
    print("PASS: every key the shell declares is in every pack, or on the frozen list")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
