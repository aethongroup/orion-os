#!/usr/bin/env python3
"""Write the stick page's sentences in every language ORION ships into the page.

The picker on the stick's page offers only the languages the page can actually speak,
because a list of ninety languages that falls back to English is the same lie as a
button that does nothing. The page carried English and Arabic by hand; the rest of the
set lives in build/stick-lang.json, and this writes it into the page.

It is injected rather than fetched, because a file:// page cannot fetch a sibling file.
English and Arabic stay the hand-written dictionaries in the page (T), and are checked
against this file rather than replaced by it.

usage: python3 build/stick-lang.py [--check]
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = os.path.join(HERE, "live/includes.binary/ORION.html")
DATA = os.path.join(HERE, "stick-lang.json")
NAMES = os.path.join(HERE, "stick-names.json")
KLINE = "var TXK = "
DLINE = "var TX = "
ELINE = "var ENDO = "
HAND = ("en", "ar")


def load():
    doc = json.load(open(DATA, encoding="utf-8"))
    keys, codes, strings = doc["keys"], doc["codes"], doc["strings"]
    bad = [(k, c) for k in keys for c in codes if not strings.get(k, {}).get(c)]
    if bad:
        raise SystemExit("ERROR: %d cells are empty, first %s" % (len(bad), bad[0]))
    return keys, codes, strings


def names(codes):
    doc = json.load(open(NAMES, encoding="utf-8"))["names"]
    missing = [c for c in codes if not doc.get(c)]
    if missing:
        raise SystemExit("ERROR: no name for %s in %s" % (missing, NAMES))
    return {c: doc[c] for c in codes}


def rows(keys, codes, strings):
    """Every language except the hand-written ones, as arrays in keys order."""
    out = {}
    for c in codes:
        if c in HAND:
            continue
        out[c] = [strings[k][c] for k in keys]
    return out


def js(keys, codes, strings):
    tx = rows(keys, codes, strings)
    kline = KLINE + json.dumps(keys, ensure_ascii=False) + ";"
    dline = DLINE + json.dumps(tx, ensure_ascii=False, sort_keys=True) + ";"
    eline = ELINE + json.dumps(names(codes), ensure_ascii=False, sort_keys=True) + ";"
    return kline, dline, eline


def page_lines(text):
    out = []
    for line in text.splitlines(True):
        if line.startswith(KLINE) or line.startswith(DLINE) or line.startswith(ELINE):
            continue
        out.append(line)
    return "".join(out)


def inject(text, kline, dline, eline):
    anchor = "// The picker offers only the languages this page actually speaks."
    if anchor not in text:
        raise SystemExit("ERROR: %s has no picker comment to inject under" % PAGE)
    text = page_lines(text)
    return text.replace(anchor, kline + "\n" + dline + "\n" + eline + "\n" + anchor, 1)


def check(text, keys, codes, strings):
    """Every language the picker offers must be one the page can speak, in full."""
    kline, dline, eline = js(keys, codes, strings)
    errs = []
    if kline not in text or dline not in text or eline not in text:
        errs.append("the page does not carry the current stick-lang.json (run build/stick-lang.py)")
    if "var T = {" not in text or "  en: {" not in text or "  ar: {" not in text:
        errs.append("the hand-written English and Arabic dictionaries are gone")
    if "SPEAKS = Object.keys(T).concat(" not in text:
        errs.append("the picker is not built from both dictionaries, so it can offer a language the page cannot speak")
    if "var ENDO = " not in text:
        errs.append("the page has no var ENDO = ... line, so the picker falls back to the browser's names")
    if "var TXK = " not in text:
        errs.append("the page has no var TXK = ... line for the injected languages")
    return errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="report problems instead of writing")
    a = ap.parse_args()
    keys, codes, strings = load()
    text = open(PAGE, encoding="utf-8").read()
    if a.check:
        errs = check(text, keys, codes, strings)
        for e in errs:
            print("stick-lang: " + e)
        if errs:
            return 1
        print("stick-lang: ok, %d languages, %d strings each" % (len(codes), len(keys)))
        return 0
    kline, dline, eline = js(keys, codes, strings)
    new = inject(text, kline, dline, eline)
    open(PAGE, "w", encoding="utf-8").write(new)
    print("wrote %d languages into the stick page (%d hand-written, %d injected), %d strings each"
          % (len(codes), len(HAND), len(codes) - len(HAND), len(keys)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
