#!/usr/bin/env python3
"""Resolve the newest Linux package for every program ORION installs on first boot.

Runs at build time in CI and writes the pinned list into the image at
/usr/share/orion/firstboot/apps.json. Nothing is rebuilt: each program comes from
its published release, its vendor's own download, or the Debian archive.

Two kinds of pin:
  * a file we download (a .deb or an AppImage) carries the sha256 we measured
    here, and the machine verifies those exact bytes before installing them;
  * a package apt installs is pinned by Debian's signed archive, and the version
    seen at build time is recorded in the list for the record, not enforced.

A program with no Linux build, or one that cannot run on this base, stays in the
list as "unavailable" with the reason. It is never dropped quietly: the first-boot
screen shows what was asked for, including what did not make it and why.

usage: python3 build/resolve-apps.py [--out PATH] [--token TOKEN]
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.github.com"
COMPANY_REPO = "aethongroup/aethon-desktop"
UA = "orion-os-build/1.0 (+https://github.com/aethongroup/orion-os)"

# The seven company programs: the prefix of the release tag that ships each, and the
# command the shell runs for it.
#
# The last field is an absolute path, not the product's name. Every one of these .debs
# installs its executable under /opt and puts nothing in /usr/bin, so a bare name is a
# command PATH cannot find. The shell checks the path is on disk before it shows a
# program and skips the row when it is not, so six products were missing from the
# launcher and the only sentence about it was "a program is not installed".
#
# Each path is the Exec= line of that package's own .desktop file, read out of the deb
# itself on 2026-12-24. Not copied from the row above: the three strings a package
# carries are three different strings. IDENT's package is sentrix-desktop, its directory
# is /opt/IDENT and its executable is sentrix-desktop; EON's package is eon and its path
# is /opt/EON/eon; REDLINE's package is redline and its path is /opt/REDLINE/redline.
#   prism    prism-desktop_1.0.156        Exec=/opt/PRISM/prism-desktop %U
#   lucid    lucid-desktop_1.10.156       Exec=/opt/LUCID/lucid-desktop %U
#   eon      EON-1.12.35-amd64            Exec=/opt/EON/eon %U
#   forge    FORGE-Linux-1.0.59-amd64     Exec=/opt/FORGE/forge-desktop %U
#   cortex   CORTEX-Linux-5.162.26-amd64  Exec=/opt/CORTEX/cortex-desktop %U
#   redline  REDLINE-0.8.59-linux         Exec=/opt/REDLINE/redline %U
#   ident    IDENT-Linux-x64-2.2.90       Exec=/opt/IDENT/sentrix-desktop %U
#
# The seventh row also answers a product question: it used to ask the feed for a product
# called "sentrix", and there is none. SENTRIX is the old name of IDENT, the feed carries
# it as ident, and the old name survives only in sentrix-v tag prefixes and in the
# console's host name - which is why the row looked right while the lookup missed.
COMPANY = [
    ("prism", "PRISM", "prism-", "/opt/PRISM/prism-desktop"),
    ("lucid", "LUCID", "lucid-desktop-", "/opt/LUCID/lucid-desktop"),
    ("eon", "EON", "eon-", "/opt/EON/eon"),
    ("forge", "FORGE", "forge-desktop-", "/opt/FORGE/forge-desktop"),
    ("cortex", "CORTEX", "cortex-desktop-", "/opt/CORTEX/cortex-desktop"),
    ("redline", "REDLINE", "redline-", "/opt/REDLINE/redline"),
    ("ident", "IDENT", "ident-v", "/opt/IDENT/sentrix-desktop"),
]

# Where a product's releases actually live. REDLINE publishes from its own downloads
# repository, under plain v0.8.41 tags, and this resolver only looked in
# aethon-desktop for tags starting "redline-". So REDLINE-0.8.41-linux.deb was
# published and on the download page while the first-boot list told the person
# "REDLINE has no desktop build". A missing build and a build in another repository
# look identical to a resolver that only asks one repository.
WHERE = {
    "redline": {"repo": "aethongroup/redline-downloads", "prefix": ""},
}

# What counts as this machine's package is decided by the platform it is built for,
# not by a word in the file name. EON publishes EON-1.12.7-amd64.deb, which carries no
# "linux" in its name, so a rule that asked for one reported a published product as
# "no Linux .deb" and the first-boot list told the person it did not exist.
LINUX_DEB = re.compile(r"\.deb$", re.I)
OTHER_ARCH = re.compile(r"(aarch64|arm64|armhf|armel|i386|ppc64|s390x)", re.I)
THIS_ARCH = re.compile(r"(amd64|x86_64|x64)", re.I)


def linux_deb(assets):
    """The .deb this machine can install, preferring one named for its architecture."""
    best = None
    for a in assets:
        nm = a.get("name") or ""
        if not LINUX_DEB.search(nm) or OTHER_ARCH.search(nm):
            continue
        score = 2 if THIS_ARCH.search(nm) else 1
        if best is None or score > best[0]:
            best = (score, a)
    return best[1] if best else None


# When a product has nothing this machine can install, say what is actually true, in
# words a person can use. A sentence about which repository lacks which file reads like
# a bug in the machine. What the owners report, kept here so the list is not guessing:
# LUCID and FORGE have Linux pipelines with nothing published, CORTEX has no Linux
# target, REDLINE has no desktop build at all.
NO_BUILD = {
    # LUCID: lucid-desktop-v1.10.5 publishes a Linux .deb, so the resolver finds it and this
    # line is only reached if that release is withdrawn. An earlier release in this channel
    # was Electron source only, which is what this note used to describe.
    "lucid": "no published Linux package for LUCID was found; LUCID opens from the menu as its web build",
    "forge": "no Linux release has been published yet",
    "cortex": "CORTEX has no Linux build",
    "redline": "REDLINE has no desktop build",
}

# everyday programs. kind "apt" installs from Debian's archive; kind "url" downloads
# a vendor file and pins its sha256; "unavailable" is a decision, with the reason.
EVERYDAY = [
    # Chrome, git, Python and 7-Zip are not here any more: they are in the person's own
    # toolkit catalogue (build/toolkit.json), which carries the same programs with the
    # package this base actually has. Two rows under one id install twice and report
    # one state, and the row that was here for 7-Zip named a package bookworm does not
    # have. The rest of this list is what he did not send.
    {"id": "firefox", "name": "Firefox", "kind": "apt", "pkg": ["firefox-esr"], "bin": "firefox-esr"},
    {"id": "libreoffice", "name": "LibreOffice", "kind": "apt",
     "pkg": ["libreoffice-writer", "libreoffice-calc", "libreoffice-impress", "libreoffice-gtk3"],
     "bin": "libreoffice"},
    {"id": "pdf", "name": "PDF reader", "kind": "apt", "pkg": ["evince"], "bin": "evince"},
    {"id": "whatsapp", "name": "WhatsApp", "kind": "unavailable",
     # One sentence, because the row it lands in shows two lines. The long version
     # ended mid sentence at the viewport edge ("...the installer answers"), which reads
     # as a broken window; the detail stays in this file's history for whoever needs it.
     "why": "WhatsApp ships only through the Microsoft Store now, as an MSIX Wine cannot "
            "install. WhatsApp Web is in the menu."},
    {"id": "telegram", "name": "Telegram", "kind": "apt", "pkg": ["telegram-desktop"], "bin": "telegram-desktop"},
    {"id": "zoom", "name": "Zoom", "kind": "url", "url": "https://zoom.us/client/latest/zoom_amd64.deb",
     "bin": "zoom"},
    {"id": "teams", "name": "Microsoft Teams", "kind": "unavailable",
     "why": "Microsoft ended the classic Teams client on 2025-07-01; the current one is a "
            "Store package Wine cannot install. Teams Web is in the menu."},
    {"id": "discord", "name": "Discord", "kind": "url",
     "url": "https://discord.com/api/download?platform=linux&format=deb", "bin": "discord"},
    {"id": "gimp", "name": "GIMP", "kind": "apt", "pkg": ["gimp"], "bin": "gimp"},
    {"id": "inkscape", "name": "Inkscape", "kind": "apt", "pkg": ["inkscape"], "bin": "inkscape"},
    {"id": "davinci", "name": "DaVinci Resolve", "kind": "unavailable",
     "why": "Blackmagic ships it only behind a licence form, and it needs an OpenCL GPU; it "
            "cannot be installed unattended."},
    {"id": "vlc", "name": "VLC", "kind": "apt", "pkg": ["vlc"], "bin": "vlc"},
    # Not the Microsoft build: its licence allows running it, not passing it on inside
    # an image. VSCodium is the same editor built from the same source without that
    # build's branding and telemetry, and it can be redistributed, so it is the one that
    # can arrive already installed.
    {"id": "vscodium", "name": "VSCodium", "kind": "github", "repo": "VSCodium/vscodium",
     "pattern": r"codium_.*_amd64\.deb$", "bin": "codium"},
    {"id": "steam", "name": "Steam", "kind": "wine",
     "url": "https://cdn.akamai.steamstatic.com/client/installer/SteamSetup.exe",
     "exe_hint": "Steam.exe", "bin": "orion-steam",
     "note": "the Windows program, run under Wine: the Linux client needs 32-bit multiarch and contrib"},
    {"id": "torrent", "name": "Transmission", "kind": "apt", "pkg": ["transmission-gtk"], "bin": "transmission-gtk"},
    {"id": "unar", "name": "Archive manager (.rar)", "kind": "apt", "pkg": ["unar"], "bin": "unar", "cli": True},
    {"id": "winrar", "name": "WinRAR", "kind": "wine", "scrape": "rarlab",
     "exe_hint": "WinRAR.exe", "bin": "orion-winrar",
     "note": "the Windows program under Wine: 40-day trial, then it asks to be bought. "
             "He knows, and wants it there. unar and 7-Zip stay because they open .rar freely"},
    {"id": "github-desktop", "name": "GitHub Desktop", "kind": "github", "repo": "shiftkey/desktop",
     "pattern": r"\.deb$", "bin": "github-desktop"},
]


# His own toolkit: the apps Abdelrhman keeps in his Windows Downloads folder, read from
# build/toolkit.json so that the catalogue a person reads and the packages the machine
# installs cannot drift apart. Only a row whose route this machine can actually carry
# out is resolved here; every other row keeps its reason and its site, and the
# first-boot window shows it rather than dropping it.
TOOLKIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "toolkit.json")


def toolkit_specs():
    """The toolkit catalogue, as resolver specs in the same shape as EVERYDAY."""
    try:
        with open(TOOLKIT) as fh:
            cat = json.load(fh)
    except Exception as exc:
        log("toolkit: cannot read %s: %s" % (TOOLKIT, exc))
        return []
    specs = []
    for row in cat.get("apps") or []:
        spec = {
            "id": row["id"],
            "name": (row.get("name") or {}).get("en") or row["id"],
            "name_ar": (row.get("name") or {}).get("ar") or "",
            "toolkit": True,
            "role": row.get("role") or "",
        }
        route = dict(row.get("route") or {})
        verdict = row.get("verdict")
        if verdict == "install" and route:
            spec.update(route)
            # A name-only dependency the vendor package declares and this release does
            # not ship. It travels with the app because it is a fact about that package,
            # not about the first boot: the ctl that builds the shim is told nothing
            # about parsec and the catalogue is told nothing about how a shim is made.
            if row.get("shims"):
                spec["shims"] = dict(row["shims"])
        elif verdict in ("web", "vendor-script"):
            # Nothing to install, but the row is not nothing: it opens the owner's own
            # page in a window, and the window says why there is no package.
            spec.update({"kind": "web", "site": row.get("site") or (row.get("evidence") or [""])[0],
                         "why": ((row.get("why") or {}).get("en") or "opens in a window")})
        elif verdict == "wine-local":
            spec.update({"kind": "local", "why": ((row.get("why") or {}).get("en") or
                                                    "needs your own installer")})
        else:
            spec.update({"kind": "unavailable",
                         "why": ((row.get("why") or {}).get("en") or "no route for this machine")})
        specs.append(spec)
    return specs


def sha_from_index(url, want_name):
    """The vendor's own checksum for one file, from the checksum file they publish.

    A vendor that publishes hashes is a better pin than bytes we measured ourselves:
    the same value can be checked by anyone, and a build that measures 1.5 GB of
    Flutter every time it runs is a build that will time out one day. The format is
    either `sha  name` per line (Node, Oracle) or a JSON document (Flutter's release
    index); both are read here, and the length of the hex says which algorithm it is.
    """
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    body = urllib.request.urlopen(req, timeout=120).read().decode("utf-8", "replace")
    hexes = []
    if url.endswith(".json"):
        doc = json.loads(body)
        for rel in doc.get("releases") or []:
            if (rel.get("archive") or "").rsplit("/", 1)[-1] == want_name:
                hexes.append(rel.get("sha256") or "")
    else:
        for line in body.splitlines():
            parts = line.replace("*", " ").split()
            if len(parts) >= 2 and parts[-1].rsplit("/", 1)[-1] == want_name:
                hexes.append(parts[0])
            elif len(parts) == 1 and re.fullmatch(r"[0-9a-f]{64,128}", parts[0]):
                hexes.append(parts[0])
    for h in hexes:
        if re.fullmatch(r"[0-9a-f]{64}", h):
            return "sha256:" + h
        if re.fullmatch(r"[0-9a-f]{128}", h):
            return "sha512:" + h
    raise RuntimeError("%s does not list a checksum for %s" % (url.rsplit("/", 1)[-1], want_name))


def log(*a):
    print(*a, flush=True)


class ApiRefused(RuntimeError):
    """The GitHub API refused this build, so nothing here is a fact about a program.

    A 403 from a spent allowance used to arrive as an ordinary exception, and every
    row that hit it was written into the list as "unavailable" - which reads as "this
    program has no Linux build" when the truth is "nobody asked". That is the one kind
    of wrong answer this file must never produce, so the refusal is its own type and it
    stops the run instead of being recorded as a fact.
    """


def api(url, token):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA, "Accept": "application/vnd.github+json"})
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", "replace")[:200]
        except Exception:
            pass
        if exc.code in (403, 429):
            reset = exc.headers.get("X-RateLimit-Reset") if exc.headers else None
            when = ""
            try:
                if reset:
                    when = " (the window resets at %s UTC)" % time.strftime(
                        "%H:%M", time.gmtime(int(reset)))
            except Exception:
                when = ""
            who = "with the build's token" if token else "without a token"
            raise ApiRefused("the GitHub API refused the request %s: HTTP %d%s %s"
                             % (who, exc.code, when, body.strip()))
        raise


def head_size(url, magic=None):
    """Follow redirects and report (final url, size, sha256) without keeping the file.

    `magic` is what the first bytes must be: b"MZ" for a Windows program, b"!<arch>"
    for a .deb. Without it a redirect to a web page is pinned as an installer, which
    is exactly what happened to WhatsApp: the URL answered 200 with an HTML page,
    the build recorded its hash, and the first boot would have handed Wine a web
    page to install. A wrong file type is now an error naming what arrived.
    """
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    h = hashlib.sha256()
    n = 0
    with urllib.request.urlopen(req, timeout=180) as r:
        final = r.geturl()
        ctype = r.headers.get("Content-Type", "")
        first = True
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            if first:
                first = False
                if magic and not chunk.startswith(magic):
                    raise RuntimeError("the URL served %s starting with %r, not %r (final URL %s)"
                                       % (ctype or "an unknown type", chunk[:16], magic, final))
            h.update(chunk)
            n += len(chunk)
    return final, n, h.hexdigest()


def rarlab_latest():
    """The newest stable WinRAR for 64-bit Windows, from rarlab.com's own page.

    The page lists the betas first and the stable release below them, and the
    installer name is the version with the dots taken out (7.23 -> winrar-x64-723.exe).
    If the name changes, the download fails and the program is reported unavailable
    instead of being installed from a guessed URL.
    """
    req = urllib.request.Request("https://www.rarlab.com/download.htm", headers={"User-Agent": UA})
    html = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
    vers = re.findall(r"WinRAR 64-bit (\d+(?:\.\d+)+)", html)
    if not vers:
        raise RuntimeError("no WinRAR version on the vendor's download page")
    v = vers[-1]
    name = "winrar-x64-%s.exe" % v.replace(".", "")
    return "https://www.rarlab.com/rar/" + name, name, v


# A URL that is replaced in place cannot be pinned by hash. The bytes at
# google-chrome-stable_current_amd64.deb are whatever Google shipped this hour, so an image
# built at 20:35 and installed at 23:29 downloads different bytes and the first boot refuses
# them: run 49640513933 lost Chrome exactly that way (got eba0cc859cf5, expected 5ab9d93f3a84,
# one program of twenty-six). Google's own repository index names the versioned file, which
# never changes again, so the pin holds for as long as the image exists.
GOOGLE_INDEX = "https://dl.google.com/linux/chrome/deb/dists/stable/main/binary-amd64/Packages"
GOOGLE_POOL = "https://dl.google.com/linux/chrome/deb/"


def google_chrome_latest():
    """The newest google-chrome-stable as an immutable pool URL, from Google's own index."""
    req = urllib.request.Request(GOOGLE_INDEX, headers={"User-Agent": UA})
    raw = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
    best = None
    for block in raw.split("\n\n"):
        if not block.strip().startswith("Package: google-chrome-stable"):
            continue
        ver = re.search(r"^Version:\s*(\S+)", block, re.M)
        fn = re.search(r"^Filename:\s*(\S+)", block, re.M)
        if ver and fn:
            best = (GOOGLE_POOL + fn.group(1), fn.group(1).rsplit("/", 1)[-1], ver.group(1))
    if not best:
        raise RuntimeError("no google-chrome-stable in Google's own repository index")
    return best


# keyed by netloc + path, the part of a URL that decides which file answers
MOVING_URLS = {
    "dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb": google_chrome_latest,
}


def moving_url_note(url):
    """True when this URL is served from a name a vendor replaces, so the pin cannot outlive it."""
    low = url.lower()
    return ("_current_" in low or "/latest/" in low or "?platform=" in low)


def newest_github_asset(repo, pattern, token):
    rels = api("%s/repos/%s/releases?per_page=30" % (API, repo), token)
    best = None
    for rel in rels:
        if rel.get("draft"):
            continue
        for a in rel.get("assets") or []:
            name = a.get("name") or ""
            if not re.search(pattern, name, re.I) or name.endswith(".sha256"):
                continue
            key = rel.get("published_at") or ""
            if best is None or key > best[0]:
                best = (key, rel.get("tag_name"), a)
    if not best:
        return None
    when, tag, a = best
    digest = a.get("digest") or ""
    return {
        "url": a["browser_download_url"],
        "size": a["size"],
        "sha256": digest.split("sha256:")[-1] if digest else "",
        "version": tag,
        "asset": a["name"],
    }


PREINSTALL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "preinstall.json")


def preinstall_ids():
    """The programs the image already ships, from the manifest the build also reads.

    One file decides what is baked in, what the launcher lists and what the first boot
    still has to fetch. Two lists would drift, and the way they drift is that a person
    is offered a download for a program that is already on their disk.
    """
    try:
        with open(PREINSTALL, encoding="utf-8") as fh:
            man = json.load(fh)
    except Exception as exc:
        log("preinstall: cannot read %s: %s" % (PREINSTALL, exc))
        return set()
    return {r["id"] for r in (man.get("apt") or []) + (man.get("deb") or [])}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="build/live/includes.chroot/usr/share/orion/firstboot/apps.json")
    ap.add_argument("--token", default=os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "")
    ap.add_argument("--require-token", action="store_true",
                    help="refuse to run without a token (the ISO build does this: 60 "
                         "unauthenticated requests an hour is a shared runner's whole "
                         "allowance)")
    # --only resolves a subset by id. The toolkit carries a 1.5 GB SDK and a 1.6 GB
    # IDE, and a build that measures every one of them on every push spends more time
    # downloading than building; a scheduled run resolves the whole catalogue.
    ap.add_argument("--only", default="", help="comma-separated ids to resolve")
    a = ap.parse_args()
    only = set(x.strip() for x in a.only.split(",") if x.strip())
    log("github api: %s" % ("with the build's own token" if a.token
                            else "WITHOUT A TOKEN (60 requests an hour for the whole runner)"))
    if a.require_token and not a.token:
        log("REFUSED: this build asked for a token and the environment has none "
            "(GITHUB_TOKEN or GH_TOKEN). Unauthenticated, the GitHub API allows 60 "
            "requests an hour per address, a shared runner has already spent that, and "
            "every program would be written down as having no Linux build.")
        sys.exit(4)

    apps = []
    for aid, name, prefix, binname in COMPANY:
        where = WHERE.get(aid) or {}
        repo = where.get("repo") or COMPANY_REPO
        pref = where["prefix"] if "prefix" in where else prefix
        try:
            rels = api("%s/repos/%s/releases?per_page=100" % (API, repo), a.token)
        except ApiRefused:
            raise
        except Exception as exc:
            log("company: cannot read releases from %s: %s" % (repo, exc))
            rels = []
        pick = None
        draft_has_one = False
        for rel in rels:
            tag = (rel.get("tag_name") or "")
            if not tag.lower().startswith(pref):
                continue
            asset = linux_deb(rel.get("assets") or [])
            if asset is None:
                continue
            if rel.get("draft"):
                draft_has_one = True
                continue
            key = rel.get("published_at") or ""
            if pick is None or key > pick[0]:
                pick = (key, tag, asset)
        if not pick:
            if draft_has_one:
                why = "the Linux build is a draft release, not published yet"
            else:
                why = NO_BUILD.get(aid, "no Linux build has been published for this machine")
            apps.append({"id": aid, "name": name, "kind": "unavailable", "why": why})
            log("%-14s UNAVAILABLE (%s)" % (aid, why))
            continue
        _, tag, asset = pick
        digest = (asset.get("digest") or "").split("sha256:")[-1]
        apps.append({"id": aid, "name": name, "kind": "deb", "bin": binname,
                     "url": asset["browser_download_url"], "size": asset["size"],
                     "sha256": digest, "version": tag, "asset": asset["name"]})
        log("%-14s %-28s %10d %s" % (aid, asset["name"], asset["size"], digest[:16]))

    seen_ids = set()
    for spec in EVERYDAY + toolkit_specs():
        app = dict(spec)
        if app["id"] in seen_ids:
            # The first-boot state is keyed by id: a second row under the same id
            # would install twice and report one of them. Refuse the build instead.
            raise SystemExit("two rows share the id %r; one program, one row" % app["id"])
        seen_ids.add(app["id"])
        if only and app["id"] not in only:
            continue
        kind = app.get("kind")
        if kind == "unavailable":
            apps.append(app)
            log("%-14s UNAVAILABLE (%s)" % (app["id"], app["why"][:60]))
            continue
        if kind == "apt":
            app["version"] = ""
            apps.append(app)
            log("%-14s apt %s" % (app["id"], ",".join(app["pkg"])))
            continue
        try:
            if kind == "wine":
                if app.get("scrape") == "rarlab":
                    app["url"], app["asset"], app["version"] = rarlab_latest()
                final, size, sha = head_size(app["url"], b"MZ")
                if not sha:
                    raise RuntimeError("no sha256 could be established")
                app.update({"url": final, "size": size, "sha256": sha,
                            "asset": final.rsplit("/", 1)[-1].split("?")[0]})
                apps.append(app)
                log("%-14s wine %-30s %10d %s" % (app["id"], app["asset"][:30], size, sha[:16]))
                continue
            if kind == "tar":
                # A vendor that ships only a tarball (a JDK, a language runtime, an IDE)
                # is still installable: the archive is pinned, unpacked under /opt and
                # given a menu entry. Pinning comes from the vendor's own checksum when
                # they publish one, and from the bytes we measured when they do not.
                asset = app["url"].rsplit("/", 1)[-1]
                if app.get("sha_url"):
                    pin = sha_from_index(app["sha_url"], app.get("sha_name") or asset)
                    # The size the catalogue carries was written by hand. Ask the server
                    # what it is now: first boot uses that number to decide whether the
                    # download fits, and a stale one fills the disk.
                    try:
                        req = urllib.request.Request(app["url"], headers={"User-Agent": UA}, method="HEAD")
                        with urllib.request.urlopen(req, timeout=60) as r:
                            app["size"] = int(r.headers.get("Content-Length") or app.get("size") or 0)
                    except Exception:
                        pass
                else:
                    _, size, sha = head_size(app["url"])
                    pin = "sha256:" + sha
                app.update({"kind": "tar", "size": app.get("size") or 0,
                            "sha256": pin, "asset": asset, "version": ""})
                apps.append(app)
                log("%-14s tar %-34s %10d %s" % (app["id"], asset[:34], app["size"], pin[:20]))
                continue
            if kind == "web" or kind == "local":
                # Nothing to download. The row keeps its reason and, for a web app, the
                # address that opens in a window; firstboot writes the menu entry.
                apps.append(app)
                log("%-14s %s (%s)" % (app["id"], kind, (app.get("site") or app.get("why") or "")[:60]))
                continue
            if kind == "github":
                got = newest_github_asset(app["repo"], app["pattern"], a.token)
                if not got:
                    raise RuntimeError("no matching asset in %s releases" % app["repo"])
                sha = got["sha256"]
                size = got["size"]
                if not sha:
                    # older releases carry no digest: measure the bytes ourselves
                    _, size, sha = head_size(got["url"], b"!<arch>")
                app.update({"kind": "deb", "url": got["url"], "size": size,
                            "sha256": sha, "version": got["version"],
                            "asset": got["asset"]})
            else:
                u = urllib.parse.urlparse(app["url"])
                resolve = MOVING_URLS.get(u.netloc + u.path)
                if resolve:
                    app["url"], asset_name, version = resolve()
                    log("%-14s %s is replaced in place; pinning the versioned file %s instead"
                        % (app["id"], u.path.rsplit("/", 1)[-1], version))
                final, size, sha = head_size(app["url"], b"!<arch>")
                app.update({"kind": "deb", "url": final, "size": size, "sha256": sha,
                            "version": version if "version" in dir() else "",
                            "asset": final.rsplit("/", 1)[-1].split("?")[0]})
                if moving_url_note(final):
                    log("%-14s WARNING: %s is a name the vendor replaces, so this pin stops "
                        "matching when they ship a new build" % (app["id"], final))
            if not app.get("sha256"):
                raise RuntimeError("no sha256 could be established")
            apps.append(app)
            log("%-14s %-34s %10d %s" % (app["id"], app.get("asset", "")[:34], app["size"], app["sha256"][:16]))
        except ApiRefused:
            # Not this program's fault and not this program's fact: stop the run.
            raise
        except Exception as exc:
            app.update({"kind": "unavailable", "why": str(exc)[:200]})
            apps.append(app)
            log("%-14s UNAVAILABLE (%s)" % (app["id"], str(exc)[:80]))

    shipped = preinstall_ids()
    for app in apps:
        if app["id"] in shipped:
            app["preinstall"] = True
    log("%d of these are already installed in the image, not fetched on a first boot"
        % len([a for a in apps if a.get("preinstall")]))

    doc = {
        "generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "base": "Debian 12 (bookworm), amd64",
        "apps": apps,
    }
    out = a.out
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w") as fh:
        json.dump(doc, fh, indent=1)
        fh.write("\n")
    # What counts as done is a program the machine will install. A web row and a
    # row that waits for the person's own installer are not failures and must not
    # inflate the count, or a run where half the list is links reads as a success.
    ok = [x for x in apps if x.get("kind") in ("apt", "deb", "tar", "wine")]
    links = [x for x in apps if x.get("kind") in ("web", "local")]
    gone = [x for x in apps if x.get("kind") == "unavailable"]
    log("\n%d programs pinned, %d open in a window or wait for a file, %d unavailable; written to %s"
        % (len(ok), len(links), len(gone), out))
    for x in apps:
        if x.get("kind") == "unavailable":
            log("  not shipped: %-14s %s" % (x["id"], x.get("why")))


if __name__ == "__main__":
    try:
        main()
    except ApiRefused as exc:
        log("")
        log("REFUSED: %s" % exc)
        log("No list was written. A list built while the API was refusing requests would "
            "say every program has no Linux build, which is a claim about the programs "
            "made out of a fact about the runner. Give this build a token "
            "(GITHUB_TOKEN, the workflow's own) and run it again.")
        sys.exit(4)
