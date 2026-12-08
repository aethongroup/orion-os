#!/usr/bin/env python3
"""Re-fetch the deployed ORION shell into the image tree, byte for byte.

The shell shipped in the ISO is a copy of the deployed site. This pulls the
entry page from the site root (the site serves index.html there; /index.html
308-redirects), discovers every static file that page references, fetches each
one that exists, writes them into the tree and re-records hash and size in
SHELL-PROVENANCE.json. Nothing is hand-edited: if a file on the site changed,
the tree changes with it. verify-shell.py then checks the tree against the record.

  python3 build/fetch-shell.py                      # re-fetch and re-record
  python3 build/fetch-shell.py --expect-index HASH  # also assert index.html
"""
import argparse
import datetime
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
PROV = os.path.join(SHELL, "SHELL-PROVENANCE.json")
SOURCE = "https://orion-2t5.pages.dev/"
NOTE = ("byte for byte copy of the deployed public tree. Do not hand-edit: a change "
        "here must come from the site source, then re-fetch and update this file.")
# entry page and the record/manifest files the shell has always shipped
ALWAYS = ["manifest.webmanifest", "version.json"]
EXT = r"(?:png|svg|ico|jpg|jpeg|webp|json|webmanifest|css|woff2?|ttf)"
# A real file name: one dot, an asset extension, and a name that looks like a
# shipped asset rather than a fragment of JavaScript such as "r.json" or "sp.ico".
REF = re.compile(r"(?<![\w/.-])([A-Za-z0-9][A-Za-z0-9_-]*\.%s)(?![\w])" % EXT)


def get(url, allow_404=False):
    req = urllib.request.Request(url, headers={
        "User-Agent": "orion-os-build/fetch-shell",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
    })
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()
    except urllib.error.HTTPError as exc:
        if allow_404 and exc.code in (403, 404, 410):
            return None
        raise


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--expect-index", help="expected sha256 of the fetched index.html")
    ap.add_argument("--source", default=SOURCE)
    args = ap.parse_args()
    stamp = int(time.time())

    page = get("%s?v=%d" % (args.source, stamp))
    if not page:
        sys.exit("the site root returned an empty body")
    index_sha = hashlib.sha256(page).hexdigest()
    text = page.decode("utf-8", "replace")

    wanted = [n for n in ALWAYS]
    refs = list(REF.finditer(text))
    # the web app manifest names the install icons; they are not in the page itself
    for m in REF.finditer(text):
        pass
    for m in re.finditer(r'"src"\s*:\s*"([^"]+)"', text):
        wanted.append(m.group(1).split("?")[0])
    for m in refs:
        name = m.group(1)
        if name.startswith(("http", "data:")) or name.startswith("/"):
            name = name.lstrip("/")
        if "/" in name and not name.startswith("assets/"):
            continue
        if name not in wanted:
            wanted.append(name)
    extra = []
    for name in wanted:
        if name.endswith("manifest.webmanifest"):
            continue
    # files named inside the manifest are fetched after the manifest itself
    try:
        man_body = get("%smanifest.webmanifest?v=%d" % (args.source, stamp), allow_404=True)
    except Exception:  # noqa: BLE001
        man_body = None
    if man_body and man_body != page:
        for m in re.finditer(r'"src"\s*:\s*"([^"]+)"', man_body.decode("utf-8", "replace")):
            name = m.group(1).split("?")[0].lstrip("/")
            if name and name not in wanted:
                wanted.append(name)

    files = {"index.html": {"sha256": index_sha, "bytes": len(page)}}
    with open(os.path.join(SHELL, "index.html"), "wb") as fh:
        fh.write(page)
    print("%-28s %s  %d bytes" % ("index.html", index_sha, len(page)))

    missing = []
    for name in sorted(wanted):
        body = get("%s%s?v=%d" % (args.source, name, stamp), allow_404=True)
        if body is None:
            missing.append(name)
            continue
        if body == page:
            # The site answers unknown paths with the entry page, so a 200 is not
            # proof a file exists. A "file" identical to index.html is that fallback.
            missing.append(name)
            continue
        dest = os.path.join(SHELL, name)
        os.makedirs(os.path.dirname(dest) or SHELL, exist_ok=True)
        with open(dest, "wb") as fh:
            fh.write(body)
        files[name] = {"sha256": hashlib.sha256(body).hexdigest(), "bytes": len(body)}
        print("%-28s %s  %d bytes" % (name, files[name]["sha256"], len(body)))
    if missing:
        print("not real files on the site (left out of the record): %s" % ", ".join(sorted(missing)))

    # Anything left in the shell root that is a copy of the entry page is the site's
    # fallback saved under a name that never existed. Remove it so nothing can point at it.
    page_len = len(page)
    for name in sorted(os.listdir(SHELL)):
        path = os.path.join(SHELL, name)
        if name == "index.html" or name in files or not os.path.isfile(path):
            continue
        if os.path.getsize(path) == page_len and open(path, "rb").read() == page:
            os.remove(path)
            print("removed fallback copy: %s" % name)

    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=2)))
    rec = {
        "source": args.source,
        "fetched_at": now.isoformat(timespec="seconds"),
        "note": NOTE,
        "files": dict(sorted(files.items())),
    }
    with open(PROV, "w") as fh:
        json.dump(rec, fh, indent=2)
        fh.write("\n")

    if args.expect_index and index_sha != args.expect_index:
        sys.exit("index.html is %s, expected %s" % (index_sha, args.expect_index))
    print("index.html %s (%d files recorded)" % (index_sha, len(files)))


if __name__ == "__main__":
    main()
