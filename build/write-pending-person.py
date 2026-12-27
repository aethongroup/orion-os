#!/usr/bin/env python3
"""Write the named exceptions for cells no machine route can honestly fill.

Why this file exists, in the words of the gate it feeds: a waiver "names the exact keys and the exact
packs, carries a date, a reason and a condition that retires it, and is printed in full on every run that
uses it. It goes red on its own when it expires, when a cell it names is covered, and when anything it does
not name is missing."

That is exactly what a language with no readable route needs, and nothing more: the four cells that stay
English are named one by one, with the language, the key, why the route refused, the date, and what closes
it. A language-wide exception would be a loosening - it would absorb the next missing string in that
language too - so this writes (locale, key) pairs and nothing else, in the same schema the gate already
validates (issued, cells as [locale, key] pairs, date, expires, may_only_shrink, reason, retires_when).

usage:
  python3 build/write-pending-person.py --from refusals.json --expires 2027-02-28 [--out FILE] [--today YYYY-MM-DD]
  refusals.json: [{"locale": "am", "key": "ab_sub", "why": "no route returns a usable answer"}, ...]

exit: 0 written, 1 refused input, 3 could not run.
"""
import argparse, datetime, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.join(HERE, "lang-keys-pending-person.json")


def build(rows, expires, today):
    if not isinstance(rows, list) or not rows:
        raise ValueError("no rows: a pending-person file with nothing in it is not a record of anything")
    seen = set()
    cells = []
    named = []
    for r in rows:
        if not isinstance(r, dict):
            raise ValueError("every row must be an object with locale, key and why")
        loc, key, why = r.get("locale"), r.get("key"), r.get("why")
        for name, v in (("locale", loc), ("key", key), ("why", why)):
            if not isinstance(v, str) or not v.strip():
                raise ValueError("row %r has no %s" % (r, name))
        if (loc, key) in seen:
            raise ValueError("%s|%s is named twice" % (loc, key))
        seen.add((loc, key))
        cells.append([loc, key])
        named.append("%s %s (%s)" % (loc, key, why.strip()))
    try:
        datetime.date.fromisoformat(today)
        exp = datetime.date.fromisoformat(expires)
    except ValueError as e:
        raise ValueError("dates must be YYYY-MM-DD: %s" % e)
    if exp <= datetime.date.fromisoformat(today):
        raise ValueError("expires %s is not after today %s: a waiver that is already expired is not a waiver" % (expires, today))
    return {
        "date": today,
        "expires": expires,
        "issued": len(cells),
        "may_only_shrink": True,
        "cells": cells,
        "reason": ("No machine route returns a usable answer for these cells and no person has written them yet, so they "
                   "stay English and are named here one by one rather than filled with a plausible sentence. Each one is "
                   "pending a speaker of its language: " + "; ".join(named) + "."),
        "retires_when": ("A person writes the cell, or the expiry passes - whichever comes first. THIS FILE MAY ONLY SHRINK: "
                         "a cell is removed as its translation lands, it is never re-issued with a later date and never "
                         "reshaped. The gate prints this list in full on every run that uses it, so a green disc that "
                         "still carries these English strings says so on its own face."),
    }


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="src", help="JSON list of {locale, key, why}")
    ap.add_argument("--expires")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--today", default=None)
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args(argv[1:])
    if a.self_test:
        fails = []
        good = [{"locale": "am", "key": "ab_sub", "why": "route returns the English"}]
        doc = build(good, "2027-02-28", "2026-12-28")
        if doc["issued"] != 1 or doc["cells"] != [["am", "ab_sub"]]: fails.append("a good row did not become a named cell")
        if "am ab_sub" not in doc["reason"]: fails.append("the reason does not name the cell it waives")
        for bad, why in [([], "an empty list"), ([{"locale": "am", "key": "ab_sub", "why": " "}], "a blank reason"),
                         ([{"locale": "am", "key": "ab_sub", "why": "x"}, {"locale": "am", "key": "ab_sub", "why": "y"}], "a duplicate pair")]:
            try:
                build(bad, "2027-02-28", "2026-12-28"); fails.append(why + " was accepted")
            except ValueError:
                pass
        try:
            build(good, "2026-12-01", "2026-12-28"); fails.append("an already-expired date was accepted")
        except ValueError:
            pass
        if fails:
            for f in fails: print("FAIL self-test: " + f)
            return 1
        print("self-test PASS: a row becomes a named cell, the reason names it, an empty list, a blank reason, a duplicate pair and an expired date are all refused")
        return 0
    if not a.src or not a.expires:
        ap.error("--from and --expires are required unless --self-test")
    today = a.today or datetime.date.today().isoformat()
    try:
        rows = json.load(open(a.src, encoding="utf-8"))
        doc = build(rows, a.expires, today)
    except (OSError, ValueError) as e:
        print("REFUSED: %s" % e); return 1
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print("wrote %s: %d named cell(s), expires %s" % (a.out, doc["issued"], a.expires))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
