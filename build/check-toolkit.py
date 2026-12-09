#!/usr/bin/env python3
"""Refuse a toolkit catalogue that breaks its own rules.

build/toolkit.json is the list of programs Abdelrhman asked to have in ORION, and it
is also what the build reads to decide what to install. That makes it a file where a
typo is not a typo: a licensed program marked as allowed to ship, or a row that says
"install" with no route behind it, becomes a first boot that either breaks the law or
tells the person a program installed when nothing did.

So this checks the catalogue itself, not the network: verdicts, routes, the fields
each route needs, and the one rule that must never bend - nothing licensed ships
inside the image. --online additionally asks every address in the file whether it
still answers, which is a different question (a page that moved) and is kept separate
so a check in CI does not fail because a vendor's site was slow.

  python3 build/check-toolkit.py                  # the file's own rules
  python3 build/check-toolkit.py --online          # and every address answers
  python3 build/check-toolkit.py --apps apps.json  # and the resolver kept every row
"""
import argparse
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CATALOGUE = os.path.join(HERE, "toolkit.json")
UA = {"User-Agent": "orion-os-build/1.0 (+https://github.com/aethongroup/orion-os)"}

VERDICTS = {"install", "web", "wine-local", "unavailable", "vendor-script", "not-an-app"}
# app: a person opens a window. tool: a person runs it. infrastructure: nobody opens it,
# it only makes other programs work. The launcher needs this and it is not derivable
# from the licence or the route, so it is written down per row.
OPENS = {"app", "tool", "infrastructure"}
ROUTES = {"apt", "url", "deb", "github", "tar"}
# A licence that permits shipping the program inside the image. Everything else is
# installed from its owner at first boot, or not at all. This list is short on
# purpose: adding a name to it is the only way a program gets to be bundled, and it
# should take an argument, not a convenience.
FREE = ("lgpl", "gpl", "mit", "apache-2.0", "bsd", "psf", "mpl", "isc", "zlib", "unlicense")

problems = []


def bad(row, msg):
    problems.append("%s: %s" % (row.get("id") or "(no id)", msg))


def check_row(row, seen):
    rid = row.get("id")
    if not rid:
        return bad(row, "no id")
    if rid in seen:
        bad(row, "id used twice")
    seen.add(rid)
    if any(c not in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in rid):
        bad(row, "id must be lowercase letters, digits and dashes")
    name = row.get("name") or {}
    if not name.get("en") or not name.get("ar"):
        bad(row, "needs a name in both languages (the system starts in Arabic)")
    if not row.get("from"):
        bad(row, "does not say which file in his folder it is")
    verdict = row.get("verdict")
    if verdict not in VERDICTS:
        return bad(row, "unknown verdict %r" % verdict)
    if not row.get("license"):
        bad(row, "does not say what its licence is")
    if not isinstance(row.get("bundle"), bool):
        bad(row, "bundle must be true or false, not %r" % row.get("bundle"))

    # The rule that matters: what may be shipped is what is free to ship.
    if row.get("bundle"):
        lic = (row.get("license") or "").lower()
        if not any(lic.startswith(f) or (" " + f) in lic for f in FREE):
            bad(row, "marked bundle=true with licence %r - a licensed program never ships inside the image"
                % row.get("license"))

    if verdict == "install":
        route = row.get("route") or {}
        kind = route.get("kind")
        if kind not in ROUTES:
            return bad(row, "verdict install with route %r" % kind)
        if kind == "apt" and not (route.get("pkg") and route.get("bin")):
            bad(row, "apt route needs pkg and bin")
        if kind in ("url", "deb") and not str(route.get("url", "")).startswith("https://"):
            bad(row, "%s route needs an https url" % kind)
        if kind == "github" and not (route.get("repo") and route.get("pattern")):
            bad(row, "github route needs repo and pattern")
        if kind == "tar":
            if not str(route.get("url", "")).startswith("https://"):
                bad(row, "tar route needs an https url")
            if not route.get("bin"):
                bad(row, "tar route needs the path of the program inside the archive")
            if not route.get("size"):
                bad(row, "tar route needs the archive size, so first boot can refuse a download that will not fit")
        if not row.get("evidence"):
            bad(row, "installs, but cites no page where the claim comes from")
    if verdict == "web":
        if not str(row.get("site", "")).startswith("https://"):
            bad(row, "web row needs an https site")
        why = row.get("why") or {}
        if not (why.get("en") and why.get("ar")):
            bad(row, "web row needs a reason in both languages")
    if verdict in ("unavailable", "vendor-script", "wine-local", "not-an-app"):
        why = row.get("why") or {}
        if not (why.get("en") and why.get("ar")):
            bad(row, "%s row needs a reason in both languages" % verdict)
    if verdict == "wine-local" and row.get("bundle"):
        bad(row, "a program that needs the person's own installer cannot be bundled")
    if row.get("role") not in OPENS:
        bad(row, "role must be app, tool or infrastructure, not %r" % row.get("role"))
    route_cli = (row.get("route") or {}).get("cli")
    if route_cli is True and row.get("role") != "tool":
        bad(row, "route says cli but the row says a person opens %r" % row.get("role"))
    if route_cli is False and row.get("role") == "tool":
        bad(row, "row says tool but its route opens a window")
    if not row.get("needs"):
        bad(row, "does not say what it needs, which is the line the report and the window both use")


def reachable(url):
    try:
        req = urllib.request.Request(url, headers=UA, method="HEAD")
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status < 400
    except Exception:
        # HEAD is refused by a fair number of vendor servers; ask for a byte instead.
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                r.read(1)
                return r.status < 400
        except Exception as exc:
            return "no answer: %s" % str(exc)[:80]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--online", action="store_true")
    ap.add_argument("--apps", default="", help="the apps.json the resolver wrote, to cross-check")
    a = ap.parse_args()

    with open(CATALOGUE, encoding="utf-8") as fh:
        cat = json.load(fh)
    rows = cat.get("apps") or []
    if not rows:
        print("FAIL: the catalogue is empty")
        return 1
    seen = set()
    for row in rows:
        check_row(row, seen)

    if a.online:
        for row in rows:
            urls = list(row.get("evidence") or [])
            route = row.get("route") or {}
            for key in ("url", "sha_url"):
                if route.get(key):
                    urls.append(route[key])
            if row.get("site"):
                urls.append(row["site"])
            for u in urls:
                got = reachable(u)
                if got is not True:
                    bad(row, "%s does not answer (%s)" % (u, got))

    if a.apps:
        with open(a.apps, encoding="utf-8") as fh:
            doc = json.load(fh)
        got = {x.get("id"): x for x in doc.get("apps") or []}
        for row in rows:
            if row.get("verdict") != "install":
                continue
            app = got.get(row["id"])
            if app is None:
                bad(row, "the resolver left this row out of apps.json")
            elif app.get("kind") == "unavailable":
                bad(row, "the resolver could not pin it: %s" % app.get("why"))

    counts = {}
    for row in rows:
        counts[row.get("verdict")] = counts.get(row.get("verdict"), 0) + 1
    shapes = {}
    for row in rows:
        shapes[row.get("role")] = shapes.get(row.get("role"), 0) + 1
    print("%d rows: %s" % (len(rows), ", ".join("%s %d" % (k, v) for k, v in sorted(counts.items()))))
    print("            %s" % ", ".join("%s %d" % (k, v) for k, v in sorted(shapes.items())))
    if problems:
        print("\nFAIL: %d problem(s)" % len(problems))
        for p in problems:
            print("  " + p)
        return 1
    print("PASS: every row has a verdict, a route where it installs, a reason where it does not, "
          "and nothing licensed is marked for bundling")
    return 0


if __name__ == "__main__":
    sys.exit(main())
