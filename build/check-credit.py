#!/usr/bin/env python3
"""Every product's window title, and whether it carries the one credit line.

The ORION desktop's top bar shows the page title of whatever is in front, so a
product's <title> is the most repeated piece of branding the machine shows. Three
formats across nine products read as nine products from three companies, so the
rule is one form, Latin, never localised, in every language:

    <PRODUCT> by DATUM

This only reports. A product whose title is off-standard is somebody else's source
to change - the apps are fetched byte for byte from their own sites, and the shell
carries a provenance file that says a change must come from the site, not from a
patch applied here. Until every site serves the standard form, the build says so in
one line per product and carries on; it does not fail, because a red build for a
string nobody here owns would stop the work that does belong here.

Usage: python3 build/check-credit.py [--strict]
  --strict   exit 1 when any product is off-standard (for when every site complies)
"""
import json
import os
import re
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ORION = os.path.join(HERE, "live/includes.chroot/usr/share/orion")

# product name, the local file that carries its <title>, and the site it is fetched from
SHELL = ("ORION", os.path.join(ORION, "shell/index.html"), "https://orion-2t5.pages.dev/")
APPS = [
    ("LUCID", "lucid"),
    ("EON", "eon"),
    ("FORGE", "forge"),
    ("CORTEX", "cortex"),
    ("PRISM", "prism"),
    ("REDLINE", "redline"),
    ("SENTRIX", "sentrix"),
]
TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)


def local(apps):
    """id -> (title, where it came from), from the fetched trees on disk."""
    out = {}
    try:
        meta = json.load(open(os.path.join(ORION, "apps/apps.json"), encoding="utf-8"))
    except OSError:
        meta = []
    live = {a["id"]: a.get("live", "") for a in meta}
    for _name, aid in APPS:
        p = os.path.join(ORION, "apps", aid, "index.html")
        try:
            html = open(p, encoding="utf-8", errors="replace").read(400000)
        except OSError:
            continue
        m = TITLE.search(html)
        out[aid] = ((m.group(1).strip() if m else ""), live.get(aid, "on disk"))
    return out


def remote(url):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "orion-credit/1"})
        with urllib.request.urlopen(req, timeout=30) as r:
            html = r.read(400000).decode("utf-8", "replace")
        m = TITLE.search(html)
        return m.group(1).strip() if m else ""
    except Exception as exc:  # a site that will not answer is not a title
        return "unreachable: %s" % str(exc)[:60]


def main():
    strict = "--strict" in sys.argv
    have = local(APPS)
    rows = []
    name, path, site = SHELL
    try:
        html = open(path, encoding="utf-8", errors="replace").read(400000)
        m = TITLE.search(html)
        rows.append((name, (m.group(1).strip() if m else ""), site))
    except OSError:
        rows.append((name, remote(site), site))
    for pname, aid in APPS:
        title, where = have.get(aid, ("", ""))
        rows.append((pname, title or remote(where or ""), where))

    bad = 0
    for pname, title, where in rows:
        want = "%s by DATUM" % pname
        ok = title == want
        if not ok:
            bad += 1
        print("CREDIT %-9s %-11s %r%s"
              % ("ok" if ok else "off-standard", pname, title,
                 "" if ok else "   (want %r, from %s)" % (want, where)))
    print("CREDIT %d of %d products carry the one credit line" % (len(rows) - bad, len(rows)))
    return 1 if (strict and bad) else 0


if __name__ == "__main__":
    sys.exit(main())
