#!/usr/bin/env python3
"""Re-fetch the deployed ORION shell into the image tree, byte for byte.

The shell shipped in the ISO is a copy of the deployed site. This serves the
tree over http on loopback, loads it in headless Chrome, and treats every 404
the browser asks for as a file the tree is missing: each one is fetched from the
site, written in, and the tree is loaded again until the browser stops asking for
anything. Only then are the hashes recorded in SHELL-PROVENANCE.json.

Why every existing file is re-fetched as well: a 404-only crawl refreshes nothing
that is already here, so a redeploy of one sibling (wallmotion.js, orion-icons.js)
went unnoticed while index.html moved - the recorded tree then described itself as
the deployed tree while carrying an old file. Every file already in the tree is
compared against the site and rewritten when it differs.

Why a browser and not a parse of the page: the shell loads sibling scripts and

Before you decide a deploy did not happen, check whether you are reading a cache. On 2026-12-17 the ORION
site deploy succeeded at 14:31Z and a fetch of a file from it at 14:41Z still returned the previous body,
cache-buster and all, because a query string does not defeat every cache in the chain. The conclusion drawn
was "the deploy has not landed" and it was wrong by ten minutes. Two different claims live here and only one
of them is checkable from a single fetch:

  "what I fetched was stale"          - true of a cache, a CDN edge, a proxy, or a deploy that really has not run
  "the deploy did not happen"         - a claim about the deploy, which the deploy's own run says, not a fetch

Read the deploy run's result for the second claim. Use a fetch only for the first.
assets at runtime (orion-icons.js carries the app tile images), so a file list
read out of index.html is always incomplete. The browser asks for exactly what
the shell needs, which is the only list that matters.

Why the 404 test and not "did it return 200": the site answers unknown paths with
the entry page, so a 200 proves nothing. A body identical to index.html is that
fallback and is never written as a file.

  python3 build/fetch-shell.py                      # re-fetch and re-record
  python3 build/fetch-shell.py --expect-index HASH  # also assert index.html
"""
import argparse
import datetime
import concurrent.futures
import functools
import glob
import hashlib
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
PROV = os.path.join(SHELL, "SHELL-PROVENANCE.json")
LOG = "/tmp/fetch-shell-http.log"
SOURCE = "https://orion-2t5.pages.dev/"
NOTE = ("byte for byte copy of the deployed public tree. Do not hand-edit: a change "
        "here must come from the site source, then re-fetch and update this file.")
PORT = 0  # set at bind time, never a fixed number
ROUNDS = 5


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *a):
        with open(LOG, "a") as fh:
            fh.write(fmt % a + "\n")


# The site answers a .html path with a 308 to the extensionless one (Pages pretty URLs).
# urllib on this interpreter follows 301/302/303/307 and not 308, so every .html file came
# back as a zero-byte redirect body and was recorded as "not served" - motion.html among
# them, which is the one file sw.js CORE names that the crawl could never see. A redirect
# that is not followed reads exactly like a file the site does not have.
class _Redirect308(urllib.request.HTTPRedirectHandler):
    """Follow a 308. Not the built-in 307 method: that one re-raises for any code outside
    (301, 302, 303, 307), so handing it a 308 turns the redirect into an HTTPError. It
    also drops the query string, which is exactly what defeats the cache-buster, so the
    new URL is opened as given and the hop count is kept on the request."""

    def http_error_308(self, req, fp, code, msg, headers):
        loc = headers.get_all("location")[0] if "location" in headers else None
        if not loc:
            return None
        hops = getattr(req, "_hops308", 0)
        if hops >= 3:
            return None
        new = urllib.request.Request(urllib.parse.urljoin(req.full_url, loc),
                                     headers=dict(req.header_items()),
                                     origin_req_host=req.origin_req_host,
                                     unverifiable=True)
        new._hops308 = hops + 1
        return self.parent.open(new, timeout=req.timeout)


OPENER = urllib.request.build_opener(_Redirect308)


def site_get(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": "orion-os-build/fetch-shell",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
    })
    try:
        with OPENER.open(req, timeout=90) as r:
            return r.read()
    except Exception:  # noqa: BLE001
        return None


def render():
    open(LOG, "w").close()
    subprocess.run([
        "timeout", "60", "google-chrome", "--headless=new", "--disable-gpu",
        "--no-sandbox", "--hide-scrollbars", "--window-size=1280,800",
        "--virtual-time-budget=9000", "--screenshot=/tmp/fetch-shell.png",
        "http://127.0.0.1:%d/index.html" % PORT,
    ], capture_output=True)
    missing = set()
    for line in open(LOG):
        m = re.search(r'"GET (/[^ ]+) HTTP', line)
        if m and " 404 " in line:
            name = m.group(1).split("?")[0].lstrip("/")
            if name and ".." not in name:
                missing.add(name)
    return missing


EXT = (".png", ".svg", ".ico", ".jpg", ".jpeg", ".webp", ".json",
       ".js", ".css", ".html", ".webmanifest", ".woff2", ".txt")

# Paths the deployment lists that are not payload, with the reason. One place, because the same rule
# is already written on the desktop side (aethon-desktop tools/release/fetch_rules.py) and a rule kept
# in two fetchers is a rule that will be true in one of them.
#
# probe.html: the site's clean URLs map /probe.html to /probe, which is a Pages Function route
# answering 14 bytes of its own, so this path can never be fetched or compared as the file the
# deployment names. Measured 2026-12-19 on the desktop side, where it stopped ORION 0.6.2 on both
# legs with "probe.html (served df6948704f8b, the manifest says 79eb05a34620)". Here it was a
# 1,754,228-byte copy of an older generation of the page sitting in the served tree, reported as a
# placeholder FINDING on every run - a finding nobody reads, on 1.75 MB that every image carried.
# Nothing in the image loads it: the permission probe passes this path to load_html as a base URI,
# never as a file to read.
NOT_PAYLOAD = {
    "probe.html": ("the site's clean URLs map /probe.html to /probe, a Pages Function route "
                   "answering 14 bytes of its own, so this path cannot be fetched or compared as "
                   "the file the deployment names (measured 2026-12-19; the same rule is in "
                   "aethon-desktop tools/release/fetch_rules.py)"),
}


def tree_files():
    """Every file this script manages, as a path relative to SHELL."""
    out = []
    for root, _dirs, names in os.walk(SHELL):
        for name in names:
            if name == "SHELL-PROVENANCE.json":
                continue
            full = os.path.join(root, name)
            rel = os.path.relpath(full, SHELL)
            if rel in NOT_PAYLOAD:
                continue
            if rel.split(os.sep)[0] in ("assets", "lang", "wall") or name.endswith(EXT):
                out.append(rel)
    return sorted(out)


def drop_not_payload():
    """Take the not-payload files out of the tree, and say where they went.

    Removing bytes a build used to carry has to be a line in the log, not a diff nobody opens: the
    reason, the size, the digest, and the fact that the bytes are still in this repository's history.
    Leaving the file here is what made every run print a FINDING about it, and a permanent finding is
    a finding nobody reads.
    """
    for rel, reason in sorted(NOT_PAYLOAD.items()):
        dest = os.path.join(SHELL, rel)
        if not os.path.isfile(dest):
            continue
        size = os.path.getsize(dest)
        digest = hashlib.sha256(open(dest, "rb").read()).hexdigest()
        os.remove(dest)
        print("left out: %-40s not payload - removed %d bytes (sha256 %s) from the tree"
              % (rel, size, digest[:16]))
        print("          %s" % reason)
        print("          the bytes are still in this repository's history, and nothing in the image "
              "loads this path")


def refresh(args, page):
    """Re-fetch every file already in the tree and rewrite the ones that moved.

    A sibling that was redeployed looks exactly like one that was not: the crawl
    only ever hears about 404s. Comparing bodies is the only way to know.
    """
    drop_not_payload()
    changed, kept, gone, placeholders = [], [], [], []
    gained = lost = kept_bytes = 0
    total = tree_files()
    for rel in total:
        body = site_get("%s%s?v=%d" % (args.source, rel, int(time.time())))
        if not body:
            gone.append(rel)
            print("refresh: %-40s not served, kept the copy in the tree" % rel)
            continue
        if body == page:
            kept.append(rel)
            print("refresh: %-40s the site's fallback page, kept the copy in the tree" % rel)
            continue
        dest = os.path.join(SHELL, rel)
        old = open(dest, "rb").read()
        # A served body is not automatically this file. Measured 2026-12-22: the site answered 200 with a
        # 338-byte generic icon at 196 asset paths where the tree holds the real artwork - arc-l.svg went
        # from 826,625 bytes to 338 - and one sha256 (d5b95be6869fa63d) came back for dozens of unrelated
        # names. A 404 is not the shape here; the site really serves that placeholder, so "is it the
        # fallback page" cannot catch it. A shrink of this size is a placeholder, and writing it would ship
        # one grey glyph for every app in the image while the count still balanced. The tree's copy is kept
        # and the file is named, so the change is visible rather than merged.
        if len(body) < 2048 and len(old) > 20480:
            placeholders.append(rel)
            kept_bytes += len(old)
            print("refresh: %-40s the site serves %d bytes where the tree holds %d - a placeholder, kept "
                  "the copy in the tree" % (rel, len(body), len(old)))
            continue
        if old != body:
            open(dest, "wb").write(body)
            changed.append(rel)
            if len(body) > len(old):
                gained += len(body) - len(old)
            else:
                lost += len(old) - len(body)
            print("refresh: %-40s %s %d bytes (was %d)"
                  % (rel, hashlib.sha256(body).hexdigest()[:16], len(body), len(old)))
    # The count alone reads like work done. Measured 2026-12-22: a run printed "196 refreshed" while losing
    # about a megabyte of artwork to the site's placeholders, and the number looked like progress. Bytes are
    # printed beside the count, in both directions, so a shrink is a loss a reader can see.
    print("refresh: %d of %d file(s) changed (+%d bytes, -%d bytes), %d not served, %d placeholder(s) kept"
          % (len(changed), len(total), gained, lost, len(gone), len(placeholders)))
    if placeholders:
        print("FINDING: %d file(s) the site serves as a placeholder - %d bytes of artwork this tree keeps "
              "because the site no longer serves it" % (len(placeholders), kept_bytes))
        for rel in placeholders[:12]:
            print("  %s" % rel)
        if len(placeholders) > 12:
            print("  ... and %d more" % (len(placeholders) - 12))
    return changed


def fetch_walls(args, page):
    """Every wallpaper the deployment's own list names, not only the ones already here.

    `refresh` re-fetches what the tree already holds, and the render pass only hears about
    files the page itself asked for, so a wallpaper generation the page never opens is
    invisible to both. That is how the tree came to hold 43 of the 87 wallpapers the
    deployment serves: 401, 402 and 403 were named by wall/walls.gen.js - byte-identical to
    the site's - and their images were never fetched, so the re-vendor's manifest line could
    not balance and nobody could see why from the count alone.

    The list comes from walls.gen.js rather than from any ids written down here, because that
    file is generated from the site's own wall/ directory by the site's build: the next
    generation appears in it without this file changing.
    """
    js = site_get("%swall/walls.gen.js" % args.source)
    if not js:
        print("walls: the site serves no walls.gen.js, so no wallpaper list could be read")
        return []
    try:
        text = js.decode("utf-8", "replace")
    except Exception:
        text = ""
    m = re.search(r"WALLFILES\s*=\s*(\{.*?\})\s*;", text, re.S)
    if not m:
        print("walls: walls.gen.js carries no WALLFILES list, so no wallpaper could be named")
        return []
    try:
        table = json.loads(m.group(1))
    except ValueError as exc:
        print("walls: walls.gen.js WALLFILES would not parse (%s)" % exc)
        return []
    wanted = []
    for wid, variants in sorted(table.items()):
        if not isinstance(variants, dict):
            continue
        for variant, name in sorted(variants.items()):
            if isinstance(name, str) and name and "/" not in name and ".." not in name:
                wanted.append("wall/" + name)
    added, same, gone = [], 0, []
    for rel in wanted:
        dest = os.path.join(SHELL, rel)
        if os.path.exists(dest):
            same += 1
            continue
        body = site_get("%s%s" % (args.source, rel))
        if not body or body == page:
            gone.append(rel)
            continue
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        open(dest, "wb").write(body)
        added.append(rel)
        print("walls: %-40s added %d bytes" % (rel, len(body)))
    print("walls: walls.gen.js names %d file(s); %d already here, %d added, %d not served"
          % (len(wanted), same, len(added), len(gone)))
    for rel in gone:
        print("walls: %-40s NOT SERVED, so it is not in the tree" % rel)
    return added


def api_get(path, token):
    """One read of the GitHub API. None on any failure: a tag that cannot be resolved
    is recorded as unresolved, never guessed."""
    if not token:
        return None
    req = urllib.request.Request("https://api.github.com/repos/%s" % path, headers={
        "Authorization": "Bearer %s" % token,
        "Accept": "application/vnd.github+json",
        "User-Agent": "orion-os-build/fetch-shell",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except Exception:  # noqa: BLE001
        return None


def site_file(path):
    """One file from the deployed tree, or None. Same rule as the crawl: a body that is
    the site's own fallback page is not a file."""
    return site_get("%s%s?v=%d" % (SOURCE, path, int(time.time())))


# What the site served for each pack, so the fill below can be measured rather than assumed.
SERVED_PACK_KEYS = {}
# What each pack carried in the tree before this fetch wrote the site's body over it. Read by
# report_pack_vintages(), which must compare the site against the tree and not against itself.
TREE_PACK_KEYS = {}

# The key gap is named here, never repaired here. This build used to write the English string into
# every pack the site served short, with a count (twenty keys) as the only thing standing between a
# handful and 2,612 cells of English in 96 packs - and on 2026-12-22 it was 2,112 cells of a_sec,
# sec_*, ab_* and qs_* keys, which the count caught only because it happened to be large. A count is
# not a judgement: twenty-two keys would have gone in without a word. fill-lang-keys.py now writes
# nothing unless a person asks for it with --write-english, and the gap it names goes to
# build/shell-lang-gap.json for whoever fixes the packs. What stops this build is a gap that cannot
# be accounted for - a pack that will not parse, a locale the picker offers with no file, a key with
# no English to name - and that is the only thing exit 4 means here.
FILL_REFUSED = 4
GATE = os.path.join(HERE, "check-lang-keys.py")


def pack_key_gate(shell):
    """The ISO build's key gate, run on the tree this fetch just wrote.

    The gap step above names what the packs are short of; naming is not refusing. On 2026-12-25
    the re-vendor took the shell to v866, 96 packs did not carry two keys the page draws
    (s3_nobatt, s3_nonet), the run's own build/shell-lang-gap.json recorded "s3": {"keys": 2,
    "cells": 192} - and the run exited 0, so commit 28f2acc1 landed that tree and the disc
    stopped on the same 192 cells one build later. The gate that refuses exactly that tree
    already exists and is what build.sh runs; it was never run here. It is run here now, on the
    bytes this fetch wrote and before any of them are recorded, so a shell that draws keys its
    own packs do not carry does not leave this script. Frozen cells (build/lang-keys-baseline.json)
    are excused by name exactly as they are in the build: a gap measured before the gate does not
    stop the re-vendor, and a new one does.
    """
    r = subprocess.run([sys.executable, GATE, "--require-index", "--dir", shell],
                       capture_output=True, text=True)
    return r.returncode, ((r.stdout or "") + (r.stderr or "")).strip()


def self_test():
    """The gate refuses a shell whose packs do not carry its drawn keys, and passes one that does.

    The fixture is 25 December in miniature: a shell that draws two keys, an English pack that
    carries both, and one pack that carries one. The second direction is what makes this a test
    rather than a refusal - the same tree with the key added passes. The last assertion is the
    one that would have caught the defect: the fetch path must call the gate on the tree it
    wrote, because a gate that exists and is never called is the state v866 landed in.
    """
    import tempfile
    ok = True
    with tempfile.TemporaryDirectory(prefix="fetch-shell-gate-") as td:
        os.makedirs(os.path.join(td, "lang"))
        os.makedirs(os.path.join(td, "tools"))
        json.dump({"en": 2, "fr": 2}, open(os.path.join(td, "lang", "index.json"), "w"))
        json.dump({"drawn_a": "A label", "drawn_b": "Another label"},
                  open(os.path.join(td, "lang", "en.json"), "w"))
        json.dump({"drawn_a": "Une etiquette"}, open(os.path.join(td, "lang", "fr.json"), "w"))
        json.dump({"keys": ["drawn_a", "drawn_b"]},
                  open(os.path.join(td, "tools", "asked-for-keys.json"), "w"))
        rc, out = pack_key_gate(td)
        if rc == 0:
            print("FAIL: a pack short of a drawn key passed the gate")
            ok = False
        elif "1 missing entr" not in out:
            print("FAIL: the gate refused, but not over the key this fixture removed:\n%s" % out)
            ok = False
        else:
            # The gate counts the gap whether or not it prints the key; this tree has one, and it
            # is the one the fixture took out.
            print("PASS: a drawn key missing from a pack is refused (the gate's count is 1)"
                  + ("" if "drawn_b" in out else "; this gate names it in its own summary"))
        json.dump({"drawn_a": "Une etiquette", "drawn_b": "Une autre etiquette"},
                  open(os.path.join(td, "lang", "fr.json"), "w"))
        rc, out = pack_key_gate(td)
        # What this direction asserts is the fixture's own question - no key of this tree is
        # missing from its packs - and not the gate's whole verdict: the gate also carries the
        # repository's waiver and its staleness, which are measured against the real tree and are
        # not this fixture's business. The count is the line the gate prints either way.
        if "0 missing entr" not in out:
            print("FAIL: a covered tree was still reported short of a key:\n%s" % out)
            ok = False
        else:
            print("PASS: the same tree with the key in the pack passes (the gate's own count is 0)"
                  + ("" if rc == 0 else "; its exit %d is another finding, named above" % rc))
    src = open(os.path.abspath(__file__), encoding="utf-8").read()
    if "pack_key_gate(SHELL)" not in src:
        print("FAIL: the fetch path does not gate the tree it wrote - that is the state that "
              "landed v866 with 96 packs short of two keys")
        ok = False
    else:
        print("PASS: the fetch gates the tree it wrote before recording it")
    return 0 if ok else 1


def report_pack_vintages():
    """What each pack carries here, against what the site served.

    Nothing in this build writes into a pack any more, so a vendored file that carries keys the site
    does not serve was written by something else - a hand run of --write-english, or a tree carried
    from a build that did - and "the tree's French" then means
    something nobody can name. It showed up as a count that did not add up: the vendored fr.json
    carried 962 keys, the site served 939, English carries 1090. This prints the merge instead of
    leaving it to be discovered: every pack whose vendored file holds keys the served one does not
    is named, with how many and which, so a vendored copy cannot quietly become a third source.
    """
    lang = os.path.join(SHELL, "lang")
    merged = []
    for code in sorted(SERVED_PACK_KEYS):
        path = os.path.join(lang, "%s.json" % code)
        # THE TREE'S OWN ANSWER, TAKEN BEFORE fetch_packs() WROTE THE SITE'S BODY OVER THE FILE. Re-reading the
        # file here was the defect: by this point it is the site's copy, so every pack matched the site and this
        # reported a clean result over the fills a re-fetch had just deleted.
        have = TREE_PACK_KEYS.get(code)
        if have is None:
            try:
                have = set(json.load(open(path, encoding="utf-8")))
            except Exception:  # noqa: BLE001
                continue
        extra = have - SERVED_PACK_KEYS[code]
        if extra:
            merged.append((code, len(SERVED_PACK_KEYS[code]), len(have), sorted(extra)))
    if not merged:
        print("pack vintage: every pack carries exactly the keys the site served")
        return
    print("pack vintage: %d pack(s) carry keys the site does not serve - something wrote them"
          % len(merged))
    for code, served_n, here_n, extra in merged[:12]:
        print("  %-6s served %4d, here %4d, +%d not served: %s"
              % (code, served_n, here_n, len(extra),
                 ", ".join(extra[:6]) + ("" if len(extra) <= 6 else ", ...")))
    if len(merged) > 12:
        print("  ... and %d more pack(s)" % (len(merged) - 12))


def fetch_packs(args, page):
    """The language packs the crawl never asks for.

    The shell embeds English and Arabic and fetches every other language at runtime from
    lang/<code>.json. A crawl only sees the files the page it rendered asked for, so the
    98 packs the Settings picker offers were never downloaded, and an ISO in French drew
    an English desktop. They are named in lang/index.json, so they are fetched by name
    here instead of waiting for a page to ask.
    """
    index_path = os.path.join(SHELL, "lang", "index.json")
    if not os.path.isfile(index_path):
        print("packs: no lang/index.json in the tree, so nothing names a pack")
        return 0, 0
    try:
        codes = sorted(json.load(open(index_path, encoding="utf-8")))
    except Exception as exc:  # noqa: BLE001
        print("packs: lang/index.json is not readable (%s)" % exc)
        return 0, 0
    have, missing, shorter = 0, [], []
    for code in codes:
        body = site_get("%s/lang/%s.json?v=%d" % (args.source, code, int(time.time())))
        if not body or body == page:
            missing.append(code)
            continue
        try:
            SERVED_PACK_KEYS[code] = set(json.loads(body.decode("utf-8")))
        except Exception:  # noqa: BLE001
            missing.append(code)
            continue
        dest = os.path.join(SHELL, "lang", "%s.json" % code)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        # A PACK THE TREE ALREADY HAS IS NEVER REPLACED BY A SHORTER ONE. This wrote the site's body over the
        # tree's unconditionally, so every re-fetch put back a pack the site had not caught up with and deleted
        # the fills the tree had already received - measured 2026-12-28: cy in the tree carried 1,263 keys and
        # the site served 1,175, and the 88 that went were all 84 plf_ keys plus two s3_ and two seed_, real
        # Welsh translations, not English written into a pack. The fill record (i18n-fill-record.json) shows
        # they were machine fills, route instruct, model llama, dated 2026-12-23: they were made, and this
        # line deleted them. A silent overwrite is how that happened, so it is a refusal now, and it names the
        # pack, the counts and the keys, so the next reader does not have to measure it to find out.
        tree_keys = None
        if os.path.isfile(dest):
            try:
                tree_keys = set(json.load(open(dest, encoding="utf-8")))
            except Exception:  # noqa: BLE001
                tree_keys = None
            if tree_keys is not None:
                # KEPT, BECAUSE THE FILE IS ABOUT TO BECOME THE SITE'S COPY. report_pack_vintages() runs after
                # this function and used to re-read these files from disk, which by then held the bodies just
                # written here - so it compared the site with itself and printed "every pack carries exactly
                # the keys the site served" over 907 keys the tree had and the site did not. A check that
                # cannot fire, reported as a clean result. This is the tree's answer, taken before the write.
                TREE_PACK_KEYS[code] = tree_keys
            if tree_keys is not None and len(SERVED_PACK_KEYS[code]) < len(tree_keys):
                lost = sorted(tree_keys - SERVED_PACK_KEYS[code])
                shorter.append((code, len(SERVED_PACK_KEYS[code]), len(tree_keys), lost))
                continue
        open(dest, "wb").write(body)
        have += 1
    print("packs: %d of %d language packs in the tree%s"
          % (have, len(codes), "" if not missing else "; not served: " + ", ".join(missing[:12]) +
             ("" if len(missing) <= 12 else " and %d more" % (len(missing) - 12))))
    if shorter:
        # REFUSED, NOT WARNED. A warning here is a run that carries on and publishes an image whose packs are
        # older than the tree's, which is the state this refusal exists to end. The code is 4, the same one
        # build/fill-lang-keys.py uses for a gap the build will not account for, and the tree's copy is left
        # exactly as it was so nothing is lost while the site catches up.
        total = sum(len(lost) for _c, _s, _t, lost in shorter)
        print("REFUSED: %d language pack(s) would lose %d key(s) the tree already carries, because the site "
              "serves an older copy. Nothing was written over them." % (len(shorter), total))
        for code, served_n, here_n, lost in shorter:
            print("  %-6s site serves %4d key(s), the tree carries %4d, %d would be lost: %s"
                  % (code, served_n, here_n, len(lost),
                     ", ".join(lost[:8]) + ("" if len(lost) <= 8 else ", ... and %d more" % (len(lost) - 8))))
        print("  what makes this whole: publish the tree's packs to the site, so a fetch brings them back "
              "instead of deleting them.")
        raise SystemExit(4)
    return have, missing


def fetch_core(args, page):
    """The files only the service worker asks for.

    A crawl fetches what the page requests. The service worker's precache list is not
    the page's request list: sw.js names ./motion.html and 56 assets/1/*.svg that a page
    load never asks for. The bundle was therefore missing 34 of the 70 files its own
    service worker declares, and the install failed atomically on the first 404 with the
    error swallowed, so the cache stayed empty while every other check passed. They are
    named in sw.js's CORE array, so they are fetched by name here, the same way the
    language packs are, instead of waiting for a page to ask.
    """
    sw_path = os.path.join(SHELL, "sw.js")
    if not os.path.isfile(sw_path):
        print("core: no sw.js in the tree, so nothing names a precache list")
        return 0, 0, []
    src = open(sw_path, encoding="utf-8").read()
    m = re.search(r"CORE\s*=\s*\[(.*?)\]", src, re.S)
    if not m:
        print("core: sw.js has no CORE array this script can read")
        return 0, 0, []
    names = re.findall(r"'([^']+)'|\"([^\"]+)\"", m.group(1))
    names = [a or b for a, b in names]
    have, added, missing = 0, 0, []
    for name in names:
        rel = name[2:] if name.startswith("./") else name
        rel = rel.lstrip("/")
        if not rel or rel in (".", "index.html"):
            have += 1
            continue
        dest = os.path.join(SHELL, rel)
        if os.path.isfile(dest):
            have += 1
            continue
        body = site_get("%s%s?v=%d" % (args.source, rel, int(time.time())))
        if not body or body == page:
            missing.append(name)
            continue
        os.makedirs(os.path.dirname(dest) or SHELL, exist_ok=True)
        open(dest, "wb").write(body)
        have += 1
        added += 1
    print("core: %d of %d precache entries in the tree (%d added)%s"
          % (have, len(names), added,
             "" if not missing else "; not served: " + ", ".join(missing[:12]) +
             ("" if len(missing) <= 12 else " and %d more" % (len(missing) - 12))))
    return have, len(names), missing


def _js_concat_parts(expr, svg_ext):
    """Split a JS string concatenation into typed parts, or None if it is not that shape."""
    parts = []
    for raw in expr.split("+"):
        tok = raw.strip()
        if not tok:
            return None
        if len(tok) > 1 and tok[0] == tok[-1] and tok[0] in "'\"":
            parts.append(("lit", tok[1:-1]))
        elif tok in ("base", "BASE"):
            parts.append(("base", ""))
        elif tok == "id":
            parts.append(("id", ""))
        elif tok in ("theme", "th", "api.theme()"):
            parts.append(("theme", ""))
        elif tok in ("f.key", "key"):
            parts.append(("key", ""))
        elif tok == "SVGEXT":
            parts.append(("lit", svg_ext))
        else:
            return None
    return parts


def _family_rows(mod_src):
    """Every row of the picker's FAMILIES list, and how that row resolves a file.

    The row is the authority, not its key. 'ink' borrows assets/orion, and 'orion' draws
    icons5/svg/<id>-idle, which carries no theme at all; reading the key as a directory
    asked for 56 files nothing writes (run 50345145159) and would have counted the default
    family under the wrong name. A row with no src resolves by the module's own fallback
    expression, taken from the module rather than assumed here. A row whose resolution
    cannot be read comes back with why, so the caller can refuse instead of guessing.
    """
    m = re.search(r"var\s+SVGEXT\s*=\s*'([^']*)'", mod_src)
    svg_ext = m.group(1) if m else ".svg"
    mf = re.search(r"FAMILIES\s*=\s*\[(.*?)\n\s*\];", mod_src, re.S)
    mi = re.search(r"IDS\s*=\s*\[(.*?)\];", mod_src, re.S)
    if not mf or not mi:
        return None, None, "orion-icons.js has no FAMILIES/IDS list this script can read"
    global_ids = re.findall(r"'([^']+)'", mi.group(1))
    fb = re.search(r"BASE\s*\+\s*f\.key[^;]*?\.svg'", mod_src)
    fb_parts = _js_concat_parts(fb.group(0), svg_ext) if fb else None
    rows = []
    for chunk in re.split(r"(?m)^\s*\{\s*key:", mf.group(1))[1:]:
        key_m = re.match(r"\s*'([^']+)'", chunk)
        if not key_m:
            return None, None, "a FAMILIES row carries no key this script can read"
        key = key_m.group(1)
        ids_m = re.search(r"\bids:\s*\[(.*?)\]", chunk, re.S)
        # A row that declares no ids carries the global list - that is how the picker reads it, and a pack
        # measured against its own directory can never be repaired, because what it lacks is exactly what the
        # measurement refuses to ask for. Measured 2026-12-22: thirteen numbered packs carry no mark for
        # 'sec', the site 404s assets/1/sec-l.svg, and the tree never held it, while the four face packs DO
        # have it and the site serves it (face-mac/sec-l.svg, 343 bytes). So the fetch still asks for every
        # id in every pack; a file the site does not serve is named as a FINDING and the build continues.
        ids = re.findall(r"'([^']+)'", ids_m.group(1)) if ids_m else global_ids
        src_m = re.search(r"\bsrc:\s*function\s*\(([^)]*)\)\s*\{\s*return\s+([^;]+);",
                          chunk, re.S)
        if src_m:
            parts = _js_concat_parts(src_m.group(2), svg_ext)
            if parts is None:
                return None, None, ("family %r has a src this script cannot read (%s)"
                                    % (key, src_m.group(2).strip()[:80]))
            how = "src"
        elif fb_parts is not None:
            parts = fb_parts
            how = "fallback"
        else:
            return None, None, ("family %r carries no src and the module has no fallback "
                                "expression to resolve it by" % key)
        rows.append({"key": key, "ids": ids, "parts": parts,
                     "themed": any(p[0] == "theme" for p in parts), "how": how})
    return rows, svg_ext, None


def _family_rel(parts, key, app, theme):
    out = []
    for kind, val in parts:
        if kind == "base":
            out.append("assets/")
        elif kind == "lit":
            out.append(val)
        elif kind == "id":
            out.append(app)
        elif kind == "key":
            out.append(key)
        elif kind == "theme":
            out.append(theme)
    return "".join(out)


def _family_pattern(parts):
    shown = []
    for kind, val in parts:
        if kind == "base":
            continue
        shown.append({"lit": val, "id": "<id>", "key": "<key>",
                      "theme": "<theme>"}[kind])
    return "".join(shown)


def fetch_families(args, page):
    """Every icon file the picker can ask for, at the path its own row resolves to.

    A page load only ever asks for the one family it is showing, so a crawl sees one
    family and the ISO carries one - pick another in Settings and every tile in the image
    is blank. The same shape as the service worker's CORE list: a file the product can ask
    for that nothing enumerated. Enumerated here from the module's own FAMILIES rows, and
    resolved by the row itself, because a key is a name and not a path: 'ink' borrows
    assets/orion and 'orion' draws icons5/svg/<id>-idle with no theme in it.
    """
    mod = os.path.join(SHELL, "orion-icons.js")
    if not os.path.isfile(mod):
        print("families: no orion-icons.js in the tree, so nothing names a family")
        return 0, 0, []
    rows, _svg_ext, why = _family_rows(open(mod, encoding="utf-8").read())
    if rows is None:
        print("families: %s" % why)
        return 0, 0, []
    global_ids = []
    mi = re.search(r"IDS\s*=\s*\[(.*?)\];", open(mod, encoding="utf-8").read(), re.S)
    if mi:
        global_ids = re.findall(r"'([^']+)'", mi.group(1))
    gaps = []
    want, seen = [], set()
    for row in rows:
        themes = ("l", "d") if row["themed"] else (None,)
        for app in row["ids"]:
            for theme in themes:
                rel = _family_rel(row["parts"], row["key"], app, theme)
                if rel not in seen:
                    seen.add(rel)
                    want.append(rel)
    have, added, missing = 0, 0, []
    todo = []
    for rel in want:
        if os.path.isfile(os.path.join(SHELL, rel)):
            have += 1
        else:
            todo.append(rel)
    if todo:
        def one(rel):
            return rel, site_get("%s%s?v=%d" % (args.source, rel, int(time.time())))
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            for rel, body in pool.map(one, todo):
                if not body or body == page:
                    missing.append(rel)
                    continue
                dest = os.path.join(SHELL, rel)
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                open(dest, "wb").write(body)
                have += 1
                added += 1
    pats = {}
    for row in rows:
        pats.setdefault((_family_pattern(row["parts"]), row["themed"]), []).append(row["key"])
    print("families: %d row(s) resolve %d file(s) (%s)"
          % (len(rows), len(want),
             "; ".join("%s -> %s%s (%s)" % (", ".join(keys[:3]) + ("..." if len(keys) > 3 else ""),
                                            pat, " x2" if themed else "", how)
                       for (pat, themed), keys in sorted(pats.items())
                       for how in [next(r["how"] for r in rows if r["key"] == keys[0])])))
    if gaps:
        # Not a refusal: the module says a family with no mark for an app falls back to the default pack, so
        # the image draws the default's mark rather than a blank tile. It is still a pack that is short, and a
        # short pack nobody is told about is how it stays short.
        print("FINDING: %d pack(s) carry no mark for %d app id(s) the face packs carry - a person who picks "
              "one of them sees the default pack's mark for those apps" % (len(gaps), len(gaps[0][1])))
        for key, lacking in gaps[:6]:
            print("  %-6s no mark for: %s" % (key, ", ".join(lacking[:8]) + ("" if len(lacking) <= 8 else ", ...")))
        if len(gaps) > 6:
            print("  ... and %d more pack(s)" % (len(gaps) - 6))
    print("families: %d of %d in the tree, %d added%s"
          % (have, len(want), added,
             "" if not missing else "; not served: " + ", ".join(missing[:12]) +
             ("" if len(missing) <= 12 else " and %d more" % (len(missing) - 12))))
    return have, len(want), missing


def fetch_progs(args, page, manifest):
    """The third-party program marks the shell asks for by name.

    index.html builds assets/progs/<id>-<l|d>.svg from each program id in
    apps.d/registry.json, and falls back to a letter tile when the file is not there - so
    a missing mark is silent by design. The registry names 12 ids and the site carries
    marks for some of them; which ones is a fact about the site, so it is fetched and
    recorded here instead of assumed, and the gate requires exactly what was recorded.
    """
    reg = os.path.join(SHELL, "apps.d", "registry.json")
    if not os.path.isfile(reg):
        print("progs: no apps.d/registry.json in the tree, so nothing names a program id")
        return []
    try:
        ids = [str(p.get("id")) for p in json.load(open(reg, encoding="utf-8"))["programs"]
               if p.get("id")]
    except Exception as exc:  # noqa: BLE001
        print("progs: registry.json is not readable (%s)" % exc)
        return []
    served, added = [], 0
    for pid in ids:
        got = 0
        for theme in ("l", "d"):
            rel = "assets/progs/%s-%s.svg" % (pid, theme)
            dest = os.path.join(SHELL, rel)
            if os.path.isfile(dest):
                got += 1
                continue
            body = site_get("%s%s?v=%d" % (args.source, rel, int(time.time())))
            if not body or body == page:
                continue
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            open(dest, "wb").write(body)
            got += 1
            added += 1
        if got == 2:
            served.append(pid)
        elif got == 1:
            print("progs: %s has only one theme served; recorded as not served" % pid)
    notice = "assets/progs/NOTICE.md"
    if not os.path.isfile(os.path.join(SHELL, notice)):
        body = site_get("%s%s?v=%d" % (args.source, notice, int(time.time())))
        if body and body != page:
            open(os.path.join(SHELL, notice), "wb").write(body)
            added += 1
    print("progs: %d of %d program id(s) have both marks on the site (%s); %d file(s) added"
          % (len(served), len(ids), ", ".join(served), added))
    manifest["progs_served"] = served
    return served


def tag_commit(repo, tag, token):
    """The commit a tag resolves to. An annotated tag points at a tag object first."""
    ref = api_get("%s/git/ref/tags/%s" % (repo, tag), token)
    obj = (ref or {}).get("object") or {}
    if obj.get("type") == "tag" and obj.get("url"):
        try:
            req = urllib.request.Request(obj["url"], headers={
                "Authorization": "Bearer %s" % token,
                "Accept": "application/vnd.github+json",
                "User-Agent": "orion-os-build/fetch-shell"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return (json.load(r).get("object") or {}).get("sha")
        except Exception:  # noqa: BLE001
            return None
    return obj.get("sha")


def source_index_matches(repo, commit, index_sha, token):
    """A tag is a candidate, not evidence that its commit supplied this page."""
    if not re.fullmatch(r"[0-9a-f]{40}", commit or ""):
        return False
    headers = {"Accept": "application/vnd.github.raw+json", "User-Agent": "orion-os-build/fetch-shell"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(
        "https://api.github.com/repos/%s/contents/index.html?ref=%s" % (repo, commit), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return hashlib.sha256(r.read()).hexdigest() == index_sha
    except (OSError, ValueError):
        return False


PATCH_DIR = os.path.join(os.path.dirname(HERE), "build/shell-patches")


def declared_patches(old_prov):
    """Every patch this tree declares, in order, from the directory that holds them.

    This used to read the list back out of SHELL-PROVENANCE.json, which meant a new patch could
    not be added by anyone following the rules: the record it had to be added to is the record
    the re-vendor writes, and hand-editing it is forbidden for the same reason a hand-written
    provenance is. A patch mechanism nobody can add a patch to is a hand-edit with extra steps -
    and that is why a language fill landed on 2026-12-24 lasted twenty-four minutes, until the
    scheduled re-vendor reverted it.

    The directory is the declaration. Numbered files apply in order; the "why" is the comment
    block at the top of the patch itself, so the reason travels with the change.
    """
    old = {r.get("path"): r for r in ((old_prov or {}).get("patches") or [])}
    out = []
    for name in sorted(os.listdir(PATCH_DIR)) if os.path.isdir(PATCH_DIR) else []:
        if not name.endswith(".patch"):
            continue
        path = os.path.join(PATCH_DIR, name)
        rel = os.path.relpath(path, os.path.dirname(HERE))
        rec = dict(old.get(rel) or {})
        rec["path"] = rel
        # Which files the patch changes, read from the patch itself rather than assumed. A patch
        # may change more than one file - 0002 fills four packs - and a record that named only the
        # first would have the re-vendor read the wrong path. Measured 2026-12-24: run 51586817583
        # crashed with FileNotFoundError on "ga.json" because the record kept the basename of the
        # first +++ line instead of the path inside the tree.
        targets = []
        for line in open(path, encoding="utf-8", errors="replace"):
            if line.startswith("+++ "):
                t = line[4:].strip().split("\t")[0]
                if t.startswith("b/"):
                    t = t[2:]
                targets.append(t)
        if targets:
            rec["files"] = targets
            # "file" stays a real path for the readers that expect one (verify-shell.py reverses
            # the patch on a copy of it); "files" is the full list a multi-file patch needs.
            rec["file"] = targets[0]
        if not rec.get("why"):
            why = []
            for line in open(path, encoding="utf-8", errors="replace"):
                if line.startswith("--- "):
                    break
                why.append(line.rstrip())
            rec["why"] = " ".join(w for w in why if w).strip() or "no reason written in the patch header"
        out.append(rec)
    return out


def guard_tree_matches_record(shell, old_prov):
    """Stop before overwriting a tree that carries a change no re-vendor made.

    The packs live INSIDE the vendored tree and the waiver lives OUTSIDE it, so anything landed
    into the tree without being a declared patch is erased by the next re-vendor while its waiver
    entry stays deleted - measured on 2026-12-24, when a fill landed at 12:16 and was gone at
    12:24 with the waiver still pruned. Every change to the vendored tree is a patch, or it is
    temporary.

    So: every file the last re-vendor recorded must still be the bytes it recorded. A file that
    differs was changed by something other than a re-vendor, and this stops and names it instead
    of quietly writing over it.
    """
    recorded = ((old_prov or {}).get("files") or {})
    if not recorded:
        return
    # A DERIVED FILE IS A CACHE, NOT CONTENT, AND A CACHE THAT NAMES ITS WRITER IS NOT A HAND-EDIT.
    # lang/index.json is written from the packs by tools/lang_index.py, and the re-vendor regenerates it
    # before this guard looks so the tree it compares is current. Comparing its bytes to the last
    # re-vendor's instead made every pack change a refusal: measured 2026-12-25, the language lane filled
    # 74 packs and the regenerated index no longer matched the recorded sha, so the re-vendor stopped with
    # "the vendored tree carries 1 file(s) no re-vendor wrote" over a file a declared generator had just
    # written. A hand-edited PACK is still refused, because a pack is not in this record.
    # The skip is earned by the declaration: the derived entry has to name the generator that writes the
    # file. An entry with no generator gets no skip, so an undeclared cache is still a refusal rather than
    # a silence, and the file is named in the log whether it is skipped or refused.
    derived = {r.get("file"): r for r in ((old_prov or {}).get("derived") or [])
               if isinstance(r, dict) and r.get("file")}
    moved = []
    skipped = []
    for rel, rec in recorded.items():
        want = (rec or {}).get("sha256")
        path = os.path.join(shell, rel)
        if not want or not os.path.isfile(path):
            continue
        got = hashlib.sha256(open(path, "rb").read()).hexdigest()
        if got == want:
            continue
        if rel in derived and derived[rel].get("generator"):
            skipped.append(rel)
            continue
        moved.append(rel)
    for rel in sorted(skipped):
        d = derived[rel]
        sys.stderr.write("  %s is derived, not hand-edited: %s wrote these bytes (%s), so a moved cache is "
                         "not a moved pack\n" % (rel, d.get("generator"), d.get("why") or "no reason recorded"))
    if moved:
        sys.stderr.write("the vendored tree carries %d file(s) no re-vendor wrote:\n" % len(moved))
        for rel in sorted(moved)[:40]:
            sys.stderr.write("  %s\n" % rel)
        if len(moved) > 40:
            sys.stderr.write("  ... and %d more\n" % (len(moved) - 40))
        sys.exit("refusing to re-vendor over a hand-edited tree. The packs live inside the vendored "
                 "tree and the waiver lives outside it, so anything landed into the tree without "
                 "being a declared patch is erased here while its waiver entry stays deleted. Land "
                 "the change as build/shell-patches/NNNN-*.patch and run this again, or restore the "
                 "recorded bytes.")


def carried_retired(live, old_prov):
    """The retired rows this pass must keep. A retirement is a statement about the tree, not a deletion."""
    live_paths = {r.get("path") for r in live}
    out = []
    for rel, rec in sorted(({r.get("path"): r for r in ((old_prov or {}).get("patches") or [])}).items()):
        if not rec or not rec.get("retired") or rel in live_paths:
            continue
        if os.path.isfile(os.path.join(os.path.dirname(HERE), rel)):
            raise SystemExit("fetch: %s is recorded as retired but the file is back in the tree. Remove it, "
                             "or drop the retired row deliberately - this will not guess which you meant." % rel)
        out.append(rec)
    return out


def apply_fill_cells(shell, files):
    """Write the pack fills, which are cells and not a diff, and record the digests they moved.

    A fill used to be a declared patch: a diff whose "-" side is the bytes of one shell generation. Every
    deploy of the site moved that base and the re-vendor refused - 0003 at 02:24, 0010 twice in one day
    (declared base orion-web-v855, site on v857). Regenerating answers the failure and keeps the cause.
    build/shell-fill-cells.json names a pack and a key and nothing else, so it has no base to move: the
    cells go in by key, whatever the site served, and build/shell-fills.py refuses an empty value, an
    English copy, and a cell whose pack is not in the tree.
    """
    lang = os.path.join(shell, "lang")
    before = {}
    if os.path.isdir(lang):
        for name in sorted(os.listdir(lang)):
            if name.endswith(".json"):
                with open(os.path.join(lang, name), "rb") as fh:
                    before["lang/" + name] = hashlib.sha256(fh.read()).hexdigest()
    # THE PICKER'S NUMBERS COME FROM THE SAME PLACE THE FILLS DO. A fill that writes the packs and carries the
    # index forward leaves rows describing numbers no pack holds - measured 2026-12-25, 47 rows, and the disc run
    # died at build/check-lang-index.py. The rule lives in orion-web's tools/lang_index.py; this passes whichever
    # copy the run has (the re-vendor workflow fetches it and exports ORION_LANG_INDEX) and says which one it used.
    # A FILL CELL IS AN OVERRIDE, AND THE FETCH ASKS THE FILL BEFORE IT OVERWRITES. Without this the fills are
    # only applied where the pack carries nothing or carries the English, so a fetch that brings upstream's own
    # wording for a cell this lane wrote replaces it and nothing says so - measured 2026-12-26: e49202ce (the v874
    # re-vendor) replaced eight Russian cells, and the next fill counted all eight as "carried". With the flag the
    # fill wins and the wording it beat is recorded beside the cell as a candidate for a native reader.
    # ONE GENERATION, ONE RECORD. What the fill did is a statement about THESE bytes, so the record starts empty
    # for every fetch; carrying it across generations is how a revert ends up restoring a value that was true two
    # re-vendors ago - measured 2026-12-26, when 30 ru cells came back as English over a pack the site had
    # translated and two keys vanished.
    actions = os.path.join(HERE, "shell-fill-actions.json")
    if os.path.isfile(actions):
        os.remove(actions)
        print("fills: the action record is cleared for this generation (%s)" % os.path.basename(actions))
    fills_cmd = [sys.executable, os.path.join(HERE, "shell-fills.py"), "--tree", shell, "--enforce-fill"]
    index_tool = os.environ.get("ORION_LANG_INDEX") or os.path.join(HERE, "lang_index.py")
    if os.path.isfile(index_tool):
        fills_cmd += ["--index-tool", index_tool]
        print("fills: the picker index will be recomputed by %s" % index_tool)
    else:
        print("fills: no index generator on this run (ORION_LANG_INDEX unset and build/lang_index.py absent), so "
              "cells landing in a tree with a lang/index.json will be refused rather than leave the picker stale")
    r = subprocess.run(fills_cmd, capture_output=True, text=True)
    if r.returncode != 0:
        # EVERY LINE, NOT THE FIRST 800 CHARACTERS. The same cut that hid five fill refusals in verify-shell.py
        # would have hidden them here: a refusal list is the point, and a slice of it is a different claim.
        sys.exit("the pack fills did not apply (exit %d). Nothing was recorded.\n%s"
                 % (r.returncode, (r.stdout + r.stderr).strip()))
    print(r.stdout.strip())
    moved = 0
    for rel, was in sorted(before.items()):
        path = os.path.join(shell, rel)
        with open(path, "rb") as fh:
            now = hashlib.sha256(fh.read()).hexdigest()
        if now == was:
            continue
        rec = files.get(rel) or {}
        files[rel] = {"sha256": now, "bytes": os.path.getsize(path),
                      "upstream_sha256": rec.get("upstream_sha256") or was}
        moved += 1
    print("fills: %d pack file(s) carry cells the site did not" % moved)
    return moved


def apply_declared_patches(shell, files, old_prov):
    """Apply the patches this tree declares, and hand back the record of them.

    The pin is the deployed shell plus these patches and nothing else. A patch that no longer
    applies is an upstream page that changed under it, which is a thing to see rather than to
    merge by hand, so this stops the re-vendor and says which patch and where.
    """
    out = []
    for rec in declared_patches(old_prov):
        rel = rec.get("path") or ""
        names = rec.get("files") or ([rec["file"]] if rec.get("file") else [])
        if not names:
            sys.exit("declared patch %s names no file to patch; the shell cannot be re-vendored "
                     "without knowing what it changes" % rel)
        name = names[0]
        path = os.path.join(os.path.dirname(HERE), rel)
        if not os.path.isfile(path):
            sys.exit("declared patch %s is missing from the tree; the shell cannot be re-vendored "
                     "without it" % rel)
        upstream = (files.get(name) or {}).get("sha256", "")
        # THE BYTES THIS PATCH IS CUT AGAINST, hashed before it runs. Two patches that touch the same
        # file are ordinary here - 0004 fills German plurals, 0005 fills German strings, both in
        # lang/de.json - and this used to carry the FIRST patch's upstream forward to the second, so
        # 0005 was recorded as being cut against the site's file when it was cut against 0004's output.
        # Measured 2026-12-24: reversing the chain gave f5a4e7c736d2db19 for de.json where the record
        # claimed 399b46ce30587643, and verify-shell reported a patch that is perfectly good as broken.
        before = {}
        for target in names:
            target_path = os.path.join(shell, target)
            if os.path.isfile(target_path):
                with open(target_path, "rb") as fh:
                    before[target] = hashlib.sha256(fh.read()).hexdigest()
        # A PATCH THAT LANDS ONE LINE OFF MUST REFUSE, NOT HALF-APPLY. `patch` writes the hunks it
        # can place and exits non-zero for the one it cannot, so one failed re-vendor left a
        # half-patched page in the tree - harmless only because the next re-vendor re-fetches over it.
        # The dry run is the same patch, the same tree and the same fuzz, with no write: if it does not
        # apply whole, nothing is written and the reason is the same one as before.
        dry = subprocess.run(["patch", "-p1", "--dry-run", "-i", os.path.abspath(path)], cwd=shell,
                             capture_output=True, text=True)
        if dry.returncode != 0:
            sys.exit("declared patch %s does not apply whole to the fetched %s, and nothing was "
                     "written:\n%s\nThe upstream page changed under it. Re-cut the patch against the "
                     "page this fetch brought."
                     % (rel, name, (dry.stdout + dry.stderr).strip()[:800]))
        # A BACKUP FILE IS NOT A FILE A PERSON RECEIVES. Every re-vendor since v849 committed
        # usr/share/orion/shell/index.html.orig into the image: `patch` writes it when a hunk does
        # not match byte for byte, the re-vendor commits the whole tree, and the squashfs carries
        # it to every install - 1.9 MB of the page as it was before the patch, on a disc people
        # download. Measured 2026-12-28 on run 52247389390: the installed system is 14,270,558,208
        # bytes and 1,968,326 of them are that leftover. Two changes, because either alone leaves a
        # path open: no backup is made, and any backup already in the tree is removed below.
        r = subprocess.run(["patch", "-p1", "--no-backup-if-mismatch", "-i", os.path.abspath(path)],
                           cwd=shell,
                           capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit("declared patch %s no longer applies to the fetched %s:\n%s\n"
                     "The upstream page changed under it. Nothing was recorded."
                     % (rel, name, (r.stdout + r.stderr).strip()[:800]))
        for stray in sorted(glob.glob(os.path.join(shell, "*.orig"))):
            os.remove(stray)
            print("removed %s: a patch backup is not a file a person receives"
                  % os.path.basename(stray))
        shipped = {}
        for target in names:
            # What the fetch wrote for this file IS the upstream bytes, so its digest is the
            # upstream digest until the patch replaces it. Record it per file: a multi-file patch
            # needs one upstream per file, and verify-shell.py proves each one separately.
            prev = files.get(target) or {}
            upstream_of = before.get(target) or prev.get("upstream_sha256") or prev.get("sha256") or ""
            body = open(os.path.join(shell, target), "rb").read()
            shipped[target] = hashlib.sha256(body).hexdigest()
            files[target] = {"sha256": shipped[target], "bytes": len(body),
                             "upstream_sha256": upstream_of}
        body = open(os.path.join(shell, name), "rb").read()
        # build.json carries the page's digest, and the ISO check compares the packed page against
        # both. A patch that changes the page has to move this with it, or the image ships a page
        # and a record that disagree.
        bj_path = os.path.join(shell, "build.json")
        if "index.html" in names and os.path.isfile(bj_path):
            try:
                with open(bj_path, encoding="utf-8") as fh:
                    bj = json.load(fh)
                bj["digest"] = shipped["index.html"]
                bj["bytes"] = len(body)
                with open(bj_path, "w", encoding="utf-8") as fh:
                    json.dump(bj, fh, indent=1)
                    fh.write("\n")
                files["build.json"] = {"sha256": hashlib.sha256(open(bj_path, "rb").read()).hexdigest(),
                                       "bytes": os.path.getsize(bj_path)}
                print("patched: build.json digest follows the page (%s)" % shipped["index.html"][:16])
            except (OSError, ValueError) as exc:
                sys.exit("cannot update build.json after patching %s: %s" % (name, exc))
        rec = dict(rec)
        rec["upstream_sha256"] = upstream
        rec["sha256"] = hashlib.sha256(open(path, "rb").read()).hexdigest()
        out.append(rec)
        print("patched: %s applied to %s (upstream %s -> shipped %s)"
              % (rel, ", ".join(names), (upstream or "")[:16], shipped[name][:16]))
    return out


def main():
    # Before anything is fetched or written: the tree on disk must still be the tree the last
    # re-vendor recorded. This has to run FIRST - the fetch writes files as it walks, so a guard
    # that ran after it would compare the fresh deployment against the old record and refuse every
    # run. Measured 2026-12-24 on run 51586345217: placed after the fetch, it named build.json and
    # index.html as hand-edited when they were simply the new deployment's own bytes.
    try:
        guard_tree_matches_record(SHELL, json.load(open(PROV)))
    except (OSError, ValueError):
        pass
    ap = argparse.ArgumentParser()
    ap.add_argument("--expect-index", help="expected sha256 of index.html")
    ap.add_argument("--source", default=SOURCE)
    # The tree is a deployment, not a git ref: two deployments can serve the same
    # commit and a commit can be deployed twice with different files. Record the
    # deployment the bytes actually came from, and the build id the tree itself
    # carries, so "which shell is in this ISO" is answerable without guessing.
    ap.add_argument("--deployment", help="Cloudflare Pages deployment id this tree was fetched from")
    # The shell has a source repository now, and it is the authority: a deployment is
    # what the bytes came from, the commit is what the deployment was built from. Both
    # are recorded, so "which shell is in this ISO, and which commit is that" has one
    # answer in one file.
    ap.add_argument("--repo", default="aethongroup/orion-web",
                    help="the shell's source repository")
    ap.add_argument("--commit", help="the commit this deployment was built from")
    # A tag a person can resolve. The build id in version.json is the deployment's own
    # name for itself; a tag is what the repository says that build was, and the commit
    # behind it is looked up rather than typed in, so the pin names something that
    # exists outside this machine. When there is no tag, the pin says so instead.
    ap.add_argument("--tag", help="release tag this build was cut from (default: from the build id)")
    ap.add_argument("--token", default=os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "")
    # The Settings picker offers every language in lang/index.json. A pack the site does
    # not serve is a language the image cannot render, which is the defect this fetches
    # to fix, so it fails the build instead of being counted quietly.
    ap.add_argument("--allow-missing-packs", action="store_true",
                    help="build even though the picker offers languages this image cannot render")
    # The bundle must be complete against the deployment's own manifest, not against
    # whatever one page load happened to ask for. build.json says how many files the
    # deployment holds; a tree with fewer is a tree whose service worker install can
    # 404, and that failure is silent in the browser.
    ap.add_argument("--expect-build", help="the build id version.json must carry, e.g. orion-web-v472")
    # The generation this build intends to carry. A build that fetches the live host and hopes
    # carries whatever the host happens to serve - on 2026-12-13 build 181 did exactly that,
    # fetched index.html 124787fb (the generation before the one that had just been pushed) and
    # spent forty minutes booting and installing an image that was already obsolete. The stamp
    # in the page is the host's own name for what it served, so it is the thing to assert: the
    # mismatch is known in the first seconds, from the page itself, before a single asset.
    ap.add_argument("--expect-stamp", help="the generation the page must carry, e.g. orion-web-v544")
    # The gate and the gap step are two halves of one rule, so the fixture that proves the gate
    # refuses runs from this script instead of from a copy of it that can drift.
    ap.add_argument("--self-test", action="store_true",
                    help="prove the pack gate refuses a shell whose packs lack its drawn keys")
    ap.add_argument("--allow-missing-core", action="store_true",
                    help="build even though sw.js names precache entries this image does not have")
    args = ap.parse_args()
    if args.self_test:
        sys.exit(self_test())

    page = site_get("%s?v=%d" % (args.source, int(time.time())))
    if not page:
        sys.exit("the site root returned an empty body")
    index_sha = hashlib.sha256(page).hexdigest()
    if args.expect_index and index_sha != args.expect_index:
        sys.exit("index.html is %s, expected %s" % (index_sha, args.expect_index))
    open(os.path.join(SHELL, "index.html"), "wb").write(page)
    print("%-32s %s  %d bytes" % ("index.html", index_sha, len(page)))

    # What generation is this? The page says so itself, in its own stamp. Read it before anything
    # else is fetched, so a build carrying the wrong shell stops in its first seconds.
    m = re.search(rb'<meta name="stamp" content="([^"]+)"', page)
    stamp = m.group(1).decode("utf-8", "replace") if m else ""
    print("shell generation: %s" % (stamp or "unstated - the page carries no stamp"))
    if args.expect_stamp:
        if not stamp:
            sys.exit("this build must carry %s, but the page it fetched carries no stamp at all"
                     % args.expect_stamp)
        if stamp != args.expect_stamp:
            sys.exit("this build must carry %s; the host served %s. The shell moved on the host "
                     "(a deploy that has not finished, or a stale edge copy). Nothing was built "
                     "from it - re-run once the deployment carries the generation this build "
                     "intends." % (args.expect_stamp, stamp))

    changed = refresh(args, page)
    wall_added = fetch_walls(args, page)

    handler = functools.partial(Quiet, directory=SHELL)
    global PORT
    # Bind whatever the OS gives us instead of a fixed 8096. A runner that already has
    # something on that port either fails the bind, which is at least loud, or answers
    # the browser with a page that is not this tree, which is silent and wrong.
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    PORT = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    added = []
    try:
        for round_no in range(1, ROUNDS + 1):
            missing = render()
            if not missing:
                print("round %d: the shell asks for nothing that is missing" % round_no)
                break
            new = 0
            for name in sorted(missing):
                body = site_get("%s%s?v=%d" % (args.source, name, int(time.time())))
                if not body:
                    print("round %d: %-32s not served, left out" % (round_no, name))
                    continue
                if body == page:
                    print("round %d: %-32s the site's fallback page, not a file" % (round_no, name))
                    continue
                dest = os.path.join(SHELL, name)
                os.makedirs(os.path.dirname(dest) or SHELL, exist_ok=True)
                open(dest, "wb").write(body)
                added.append((name, hashlib.sha256(body).hexdigest(), len(body)))
                new += 1
                print("round %d: %-32s %s %d bytes"
                      % (round_no, name, added[-1][1][:16], len(body)))
            if not new:
                print("round %d: nothing more could be fetched" % round_no)
                break
    finally:
        srv.shutdown()

    pack_have, pack_missing = fetch_packs(args, page)
    # Generate from the fetched page and English pack before using the list for
    # any pack repair. A genuine missing English key must not fall back to old bytes.
    scan = subprocess.run(["bash", os.path.join(HERE, "generate-shell-keys.sh"), SHELL])
    if scan.returncode:
        sys.exit(4)
    # A re-fetch puts the site's packs back, and the site is short of keys English carries. This
    # names that gap - the keys, the packs, the English each pack is missing - and writes nothing
    # into a pack. Exit 4 only for a gap it cannot account for: a pack that will not parse, a locale
    # the picker offers with no file, a key with no English to name. build.sh treats 4 as a verdict
    # on the packs and does not fall back to the pinned tree, which is the point: the tree is fine.
    gap_out = os.path.join(HERE, "shell-lang-gap.json")
    r = subprocess.run([sys.executable, os.path.join(HERE, "fill-lang-keys.py"),
                        "--gate", "--gap-out", gap_out],
                       capture_output=True, text=True)
    print((r.stdout or r.stderr).strip())
    report_pack_vintages()
    if r.returncode == FILL_REFUSED:
        sys.exit(FILL_REFUSED)
    if r.returncode:
        sys.exit(r.returncode)

    # THE SHELL DOES NOT LAND WITHOUT THE PACKS THAT CARRY ITS KEYS. The step above names the
    # gap; naming is not refusing, and naming is what let the 25 December re-vendor commit v866
    # with 96 packs short of s3_nobatt and s3_nonet and exit 0. The gate the ISO build runs is
    # run here, on the tree this fetch wrote, before any of it is recorded.
    gate_rc, gate_out = pack_key_gate(SHELL)
    print(gate_out)
    if gate_rc:
        print("REFUSED: the shell this fetch brought draws keys its own packs do not carry.")
        print("  Nothing was recorded. The tree on disk is the fetched one and the next run")
        print("  fetches the same shell, so this is a verdict on the packs and not a race: the")
        print("  fix is a cell in build/shell-fill-cells.json (or a frozen row in")
        print("  build/lang-keys-baseline.json for a gap measured before the gate). Landing it")
        print("  here instead would only move the same stop to the disc, where it costs a build")
        print("  to learn.")
        sys.exit(FILL_REFUSED)

    core_have, core_total, core_missing = fetch_core(args, page)
    fam_have, fam_total, fam_missing = fetch_families(args, page)
    shell_manifest = {"source": args.source}
    fetch_progs(args, page, shell_manifest)
    try:
        mod = open(os.path.join(SHELL, "orion-icons.js"), encoding="utf-8").read()
        shell_manifest["families"] = re.findall(
            r"key:\s*'([^']+)'", re.search(r"FAMILIES\s*=\s*\[(.*?)\];", mod, re.S).group(1))
        shell_manifest["ids"] = re.findall(
            r"'([^']+)'", re.search(r"IDS\s*=\s*\[(.*?)\];", mod, re.S).group(1))
    except Exception:  # noqa: BLE001
        shell_manifest["families"] = shell_manifest["ids"] = []
    shell_manifest["core"] = core_total
    shell_manifest["packs"] = pack_have
    json.dump(shell_manifest, open(os.path.join(HERE, "shell-manifest.json"), "w"), indent=2)
    open(os.path.join(HERE, "shell-manifest.json"), "a").write("\n")

    # The deployment's manifest is the independent count: it does not depend on the
    # crawl, on the CORE list, or on what this script thinks it fetched.
    manifest = None
    body = site_get("%sbuild.json?v=%d" % (args.source, int(time.time())))
    if body:
        try:
            manifest = json.loads(body.decode("utf-8"))
        except Exception:  # noqa: BLE001
            manifest = None
    tree_count = 0
    for root, _dirs, names in os.walk(SHELL):
        tree_count += sum(1 for n in names if n != "SHELL-PROVENANCE.json")
    if manifest:
        print("manifest: deployment %s says %d files; the tree holds %d"
              % (manifest.get("stamp"), manifest.get("files", -1), tree_count))
        # The page and the deployment's own manifest are two answers from the same host about the
        # same generation. When they disagree the host served two generations inside one fetch,
        # which is a stale edge copy, and an image built from it would be a mixture.
        digest = manifest.get("digest")
        if digest and digest != index_sha:
            # A disagreement here is first a question about this read, not a finding about
            # the deployment. The page was read from the runner's edge, which serves a
            # cached copy of a plain path even when the request says no-cache, while
            # build.json is read with a cache-buster and is current - on 2026-12-17 the
            # fetch was handed the page from an hour earlier and refused a deployment that
            # was, by then, consistent. So ask again by a path the edge cannot have cached
            # and let that answer decide.
            # On "/" and not on "/index.html": that path answers 308 with an empty body and
            # redirects to the root, so a cache-buster on it reads nothing at all - a client
            # that follows hashes the page at "/" and proves nothing, and one that does not
            # hashes the empty string. Measured 2026-12-17: /index.html 308 0 bytes,
            # /index.html?cb=7 308 0 bytes, /?cb=7 200 1708621 bytes.
            fresh = site_get("%s?cb=%d" % (args.source, int(time.time())))
            fresh_sha = hashlib.sha256(fresh).hexdigest() if fresh else ""
            print("index.html: the page read was %s, a cache-busted re-read is %s, build.json lists %s"
                  % (index_sha[:16], (fresh_sha or "unreadable")[:16], digest[:16]))
            for attempt in range(1, 4):
                if fresh and fresh_sha == digest:
                    break
                # An edge that served one stale copy can serve another: ask again, a moment
                # later and by a different path, before calling the deployment inconsistent.
                time.sleep(5)
                fresh = site_get("%s?cb=%d.%d" % (args.source, int(time.time()), attempt))
                fresh_sha = hashlib.sha256(fresh).hexdigest() if fresh else ""
                print("index.html: re-read %d: %s" % (attempt, (fresh_sha or "unreadable")[:16]))
            if fresh and fresh_sha == digest:
                open(os.path.join(SHELL, "index.html"), "wb").write(fresh)
                index_sha = fresh_sha
                print("index.html: took the cache-busted copy; the page and build.json now agree")
        if digest and digest != index_sha:
            sys.exit("the page this build fetched is not the page the deployment lists: the tree "
                     "holds index.html %s, build.json lists %s. That is a stale edge copy or a "
                     "deploy landing mid-fetch; nothing was built from it." % (index_sha, digest))
        if stamp and manifest.get("stamp") and stamp != manifest.get("stamp"):
            sys.exit("the host served two generations in one fetch: the page says %s, build.json "
                     "says %s. That is a stale edge copy, not a shell to build on."
                     % (stamp, manifest.get("stamp")))

    # The deployment's own count is not enough to act on: 1019 against a tree of 925 says
    # something is missing and nothing about what. The repository that publishes the site
    # lists every file it builds from, so the gap can be named - and then closed, file by
    # file, from the same host. A gap that is named is a fix; a gap that is counted is a
    # mystery that survives a night, which is exactly what happened on 16 December.
    #
    # What the tree holds and the deployment does not is not a gap: this directory is the
    # vendored site plus the shell's own Python and the program marks the crawler fetches
    # from the products' sites. Those are reported and left alone.
    def close_the_gap(tree_files_now, source_commit):
        repo = args.repo
        if not source_commit:
            print("manifest: cannot name the gap without the deployment's source commit")
            return None
        data = api_get("%s/git/trees/%s?recursive=1" % (repo, source_commit), args.token)
        if not data or "tree" not in data:
            print("manifest: cannot name the gap (no token, or the tree of %s could not be read)"
                  % repo)
            return None
        # What the deployment is built from is not all served. tools/, tests/, .github/,
        # functions/ and preview/ are development material; _headers and _redirects are
        # Cloudflare Pages configuration, consumed by the host at deploy time and answered
        # 404 by the site itself (measured: both return 404 from orion-2t5.pages.dev). A file
        # in this list is one the tree is not supposed to hold, so its absence is not a gap.
        # A path in NOT_PAYLOAD belongs here too: the deployment lists probe.html, and the site
        # answers that path with a 14-byte Pages Function of its own, so without this the gap pass
        # would "close" the file we just took out by writing those 14 bytes in as the page.
        skip = {"tools", "tests", ".github", "functions", "preview"}
        skip_files = {"_headers", "_redirects"} | set(NOT_PAYLOAD)
        served = set()
        for row in data["tree"]:
            if row.get("type") != "blob":
                continue
            path = row.get("path") or ""
            if not path or path.split("/")[0] in skip or path in skip_files:
                continue
            served.add(path)
        missing = sorted(served - set(tree_files_now))
        extra = sorted(set(tree_files_now) - served)
        print("manifest: %s lists %d file(s); the tree holds %d"
              % (repo, len(served), len(tree_files_now)))
        added, refused = [], []
        for path in missing:
            dest = os.path.join(SHELL, path)
            body = site_get("%s%s" % (args.source, path))
            if not body or body == page:
                refused.append(path)
                print("manifest: MISSING and the site would not serve it: %s" % path)
                continue
            os.makedirs(os.path.dirname(dest) or SHELL, exist_ok=True)
            open(dest, "wb").write(body)
            added.append(path)
            print("manifest: added %-44s %d bytes (the deployment lists it, the tree lacked it)"
                  % (path, len(body)))
        for path in extra:
            print("manifest: in the tree, not in %s (ours, kept): %s" % (repo, path))
        if added:
            print("manifest: closed the gap by name: %d file(s) added" % len(added))
        return refused


    files = {}
    for name in sorted(os.listdir(SHELL)):
        path = os.path.join(SHELL, name)
        if name == "SHELL-PROVENANCE.json":
            continue
        if os.path.isfile(path) and name.endswith((
                ".png", ".svg", ".ico", ".jpg", ".jpeg", ".webp", ".json",
                ".js", ".css", ".html", ".webmanifest", ".woff2")):
            files[name] = {
                "sha256": hashlib.sha256(open(path, "rb").read()).hexdigest(),
                "bytes": os.path.getsize(path),
            }
    for sub in ("assets", "lang", "wall"):
        base = os.path.join(SHELL, sub)
        for root, _dirs, names in os.walk(base):
            for name in names:
                full = os.path.join(root, name)
                rel = os.path.relpath(full, SHELL)
                files[rel] = {
                    "sha256": hashlib.sha256(open(full, "rb").read()).hexdigest(),
                    "bytes": os.path.getsize(full),
                }
    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=2)))
    build = version = None
    try:
        with open(os.path.join(SHELL, "version.json")) as vh:
            v = json.load(vh)
        build, version = v.get("build"), v.get("version")
    except Exception:
        pass
    tag = args.tag
    if not tag and build and re.fullmatch(r"[0-9a-f]{12}", build):
        tag = "v" + build  # current deploy tags use the content ID, not the sequence number
    elif not tag and build and build.startswith("orion-web-"):
        tag = build.split("orion-web-", 1)[1]
    candidate = args.commit or (tag_commit(args.repo, tag, args.token) if tag else None)
    commit = candidate if source_index_matches(args.repo, candidate, index_sha, args.token) else None
    if commit:
        print("pin: tag %s -> verified source commit %s" % (tag or "unrecorded", commit))
    else:
        print("pin: source commit unrecoverable for build %s and index %s; do not publish the ISO"
              % (build or "unrecorded", index_sha))
    # The pin has to be the build the host is serving at the moment it is written. A fetch takes
    # minutes and a deploy takes seconds, so the page and build.json can agree and both be one
    # generation behind what a visitor gets a second later: that is how the tree came to pin
    # 97b62dcc5871 while the site served two newer builds, and how two re-vendors in a row were
    # overtaken mid-flight. The host is asked once more at the end, and a build it has already
    # replaced is not written at all.
    late = site_get("%sbuild.json?cb=%d" % (args.source, int(time.time())))
    if late:
        try:
            late_doc = json.loads(late.decode("utf-8", "replace"))
        except ValueError:
            late_doc = {}
        late_build = late_doc.get("build")
        late_stamp = late_doc.get("stamp")
        if late_build and build and late_build != build:
            sys.exit("the host moved during this fetch: this run read %s (%s) and the host now "
                     "serves %s (%s). Nothing was written: a pin to a build nobody can open is "
                     "worse than a pin one deploy behind, and the next run will take the new one."
                     % (build, stamp or "no stamp", late_build, late_stamp or "no stamp"))
        print("pin: the host still serves %s (%s) at the end of this fetch"
              % (late_build or build, late_stamp or stamp or "no stamp"))

    refused = close_the_gap(files, commit)
    if refused:
        sys.exit("the tree is short %d file(s) the deployment serves and this host would not "
                 "serve either, named above. Nothing was committed: a re-vendor that leaves "
                 "files out is how the tree stayed 94 files behind while every count-based "
                 "line looked plausible." % len(refused))
    try:
        old_prov = json.load(open(PROV))
    except Exception:
        old_prov = {}
    patches = apply_declared_patches(SHELL, files, old_prov)
    apply_fill_cells(SHELL, files)
    # A patch that applies cleanly is not a patch that produces a working page. `patch`
    # asks whether the context lines match - a question about text; the browser asks
    # whether the result parses - a question about the page. On 2026-12-22 the patch below
    # applied cleanly and left one brace too many in the shell's app table, the whole
    # inline script died at parse time, and the first thing that noticed was a palette
    # check inside a 96-minute ISO build. Ask the second question here, where the page is
    # written, and record nothing if the answer is no.
    if patches:
        parsed = subprocess.run([sys.executable, os.path.join(HERE, "check-shell-parses.py"),
                                 "--file", os.path.join(SHELL, "index.html")],
                                capture_output=True, text=True)
        sys.stdout.write(parsed.stdout)
        if parsed.returncode != 0:
            sys.stderr.write(parsed.stderr)
            sys.exit("the patched shell page does not parse; nothing was recorded. A patch "
                     "that applies cleanly is not a patch that produces a working page.")
        print("verified: the patched page parses")
    with open(PROV, "w") as fh:
        json.dump({
            "source": args.source,
            "repo": args.repo,
            "tag": tag,
            "commit": commit,
            "deployment": args.deployment,
            "build": build,
            "version": version,
            # The page's own name for its generation, recorded here because nothing compared it
            # to anything. Build 181 shipped a page stamped orion-web-v527 while this record
            # said orion-web-v473, and every check passed: version.json was compared with the
            # record, the page's hash with the record, and the page's stamp with neither. Three
            # artifacts from different generations with no check between them is the shape of
            # every defect pulled out of this pipeline, and it was sitting in the ISO.
            "page_stamp": stamp,
            "fetched_at": now.isoformat(timespec="seconds"),
            "note": NOTE,
            # A RETIRED PATCH IS STILL PART OF THE RECORD, AND THIS PASS MUST NOT ERASE IT. Measured
            # 2026-12-24: a re-vendor ran after six patches had been retired and the provenance came back
            # carrying only the live ones. The directory declares what is APPLIED; the record also holds what
            # WAS, so retired rows are carried forward verbatim, after the live ones. A row whose file is back
            # in the tree is a contradiction that stops the run rather than being silently resolved.
            "patches": patches + carried_retired(patches, old_prov),
            "files": dict(sorted(files.items())),
        }, fh, indent=2)
        fh.write("\n")
    # The rename guard diffs the shell against a recorded baseline, and that baseline
    # was recorded by hand once (commit 2cf3274) and never again: by run 48257988233 it
    # named four storage keys this shell never had and seven asset paths that do not
    # exist, so it reported drift that was not there. Re-recording it here means every
    # re-vendor carries a baseline that matches the tree it just wrote.
    r = subprocess.run([sys.executable, os.path.join(HERE, "guard.py"), "--record"],
                       capture_output=True, text=True)
    print((r.stdout or r.stderr).strip())
    print("index.html %s (%d files recorded, %d added, %d refreshed)"
          % (index_sha, len(files), len(added), len(changed)))
    if args.expect_build and build != args.expect_build:
        sys.exit("the tree carries build %r, expected %r" % (build, args.expect_build))
    if fam_missing:
        # Named, not fatal, and grouped rather than listed. The module's rule is that a family with no mark for
        # an app falls back to the default pack, so the tile is drawn - and this message used to say "a user who
        # picks that family sees blank tiles", a cause nobody measured attached to a real count. What is
        # measured here is that these files are absent and the site serves none of them.
        #
        # One line per pack, with the ids it lacks, because 26 file paths printed on every run is a wall
        # nobody reads and a fact nobody can watch change. This is a declared, dated gap that belongs to the
        # icon-set work: when the marks are drawn the line disappears on its own.
        by_pack = {}
        for rel in fam_missing:
            parts = rel.split("/")
            pack = parts[1] if len(parts) > 2 and parts[0] == "assets" else rel
            m2 = re.match(r"(.+?)-(l|d)\.svg$", parts[-1])
            by_pack.setdefault(pack, set()).add(m2.group(1) if m2 else parts[-1])
        print("FINDING: %d icon file(s) absent from %d pack(s), and the site serves none of them. Declared "
              "2026-12-22 against the icon-set work: those packs carry their own set and have no mark for every "
              "app id the shell carries. A pack without a mark falls back to the default pack's mark."
              % (len(fam_missing), len(by_pack)))
        for pack, ids in sorted(by_pack.items()):
            print("  pack %-8s no mark for %d id(s): %s"
                  % (pack, len(ids), ", ".join(sorted(ids))))
    if core_missing and not args.allow_missing_core:
        sys.exit("core: %d of %d precache entries named by sw.js are not in the image (%s); "
                 "the service worker install 404s and the cache stays empty. Rerun with "
                 "--allow-missing-core only to measure the gap"
                 % (len(core_missing), core_total, ", ".join(core_missing[:12])))
    if pack_missing and not args.allow_missing_packs:
        sys.exit("packs: %d language(s) the picker offers are not in the image (%s); "
                 "rerun with --allow-missing-packs to build anyway"
                 % (len(pack_missing), ", ".join(pack_missing[:12])))


if __name__ == "__main__":
    # Run 51046156736 exited 1 with nothing printed after its last line: the step's output stopped at the
    # index.html summary and the runner reported "Process completed with exit code 1" eleven milliseconds
    # later, with no message and no traceback anywhere in the log. A message on stderr can land above the
    # buffered stdout lines that explain it, and a bare code lands nowhere at all. So the code is printed,
    # on stdout, flushed, before anything else happens - the next run says which exit it was instead of
    # leaving a reader to infer it from silence.
    try:
        main()
    except SystemExit as e:
        print("fetch: exiting with %r%s" % (e.code, (": " + str(e.code)) if isinstance(e.code, str) else ""),
              flush=True)
        raise
    print("fetch: done", flush=True)
