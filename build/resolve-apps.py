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
import urllib.request

API = "https://api.github.com"
COMPANY_REPO = "aethongroup/aethon-desktop"
UA = "orion-os-build/1.0 (+https://github.com/aethongroup/orion-os)"

# the seven company programs, by the prefix of the release tag that ships them
COMPANY = [
    ("prism", "PRISM", "prism-", "prism"),
    ("lucid", "LUCID", "lucid-desktop-", "lucid"),
    ("eon", "EON", "eon-", "eon"),
    ("forge", "FORGE", "forge-desktop-", "forge"),
    ("cortex", "CORTEX", "cortex-desktop-", "cortex"),
    ("redline", "REDLINE", "redline-", "overdrive"),
    # SENTRIX is its own product and keeps its own name. It has no Linux build
    # published, and that is the honest reason, not a resolver bug. IDENT is a
    # different product, not a rename, so its ident-v2.2.13 package is not this
    # row's package and must never be installed under this name.
    ("sentrix", "SENTRIX", "sentrix-v", "sentrix"),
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
    "lucid": "the Linux build is a draft release, not published yet",
    "forge": "no Linux release has been published yet",
    "cortex": "CORTEX has no Linux build",
    "redline": "REDLINE has no desktop build",
}

# everyday programs. kind "apt" installs from Debian's archive; kind "url" downloads
# a vendor file and pins its sha256; "unavailable" is a decision, with the reason.
EVERYDAY = [
    {"id": "chrome", "name": "Google Chrome", "kind": "url",
     "url": "https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb",
     "bin": "google-chrome"},
    {"id": "firefox", "name": "Firefox", "kind": "apt", "pkg": ["firefox-esr"], "bin": "firefox-esr"},
    {"id": "libreoffice", "name": "LibreOffice", "kind": "apt",
     "pkg": ["libreoffice-writer", "libreoffice-calc", "libreoffice-impress", "libreoffice-gtk3"],
     "bin": "libreoffice"},
    {"id": "pdf", "name": "PDF reader", "kind": "apt", "pkg": ["evince"], "bin": "evince"},
    {"id": "whatsapp", "name": "WhatsApp", "kind": "unavailable",
     "why": "WhatsApp ships its Windows app only as an MSIX through the Microsoft Store now. "
            "The URL that used to serve the installer answers with a web page instead of a file "
            "(a redirect for a plain client, HTTP 400 for a browser), and WhatsApp's own download "
            "page tells people to use the Store. Wine cannot install an MSIX. WhatsApp Web is in "
            "the menu and opens in a window of its own"},
    {"id": "telegram", "name": "Telegram", "kind": "apt", "pkg": ["telegram-desktop"], "bin": "telegram-desktop"},
    {"id": "zoom", "name": "Zoom", "kind": "url", "url": "https://zoom.us/client/latest/zoom_amd64.deb",
     "bin": "zoom"},
    {"id": "teams", "name": "Microsoft Teams", "kind": "unavailable",
     "why": "Microsoft ended the classic Teams client on 2025-07-01 and the URL that served its "
            "installer now answers 404. The current client is an MSIX package provisioned by "
            "teamsbootstrapper.exe, which needs Windows app packaging that Wine cannot provide, "
            "so there is nothing here that would install and then open. Microsoft Teams Web is "
            "in the menu and opens in a window of its own"},
    {"id": "discord", "name": "Discord", "kind": "url",
     "url": "https://discord.com/api/download?platform=linux&format=deb", "bin": "discord"},
    {"id": "gimp", "name": "GIMP", "kind": "apt", "pkg": ["gimp"], "bin": "gimp"},
    {"id": "inkscape", "name": "Inkscape", "kind": "apt", "pkg": ["inkscape"], "bin": "inkscape"},
    {"id": "davinci", "name": "DaVinci Resolve", "kind": "unavailable",
     "why": "Blackmagic ships it only behind a licence form (no stable download URL) and it "
            "needs a working OpenCL GPU; it cannot be installed unattended and would not run here"},
    {"id": "vlc", "name": "VLC", "kind": "apt", "pkg": ["vlc"], "bin": "vlc"},
    {"id": "vscode", "name": "Visual Studio Code", "kind": "url",
     "url": "https://update.code.visualstudio.com/latest/linux-deb-x64/stable", "bin": "code"},
    {"id": "git", "name": "git", "kind": "apt", "pkg": ["git"], "bin": "git", "cli": True},
    {"id": "python", "name": "Python 3", "kind": "apt", "pkg": ["python3"], "bin": "python3", "cli": True},
    {"id": "sevenzip", "name": "7-Zip", "kind": "apt", "pkg": ["7zip"], "bin": "7zz", "cli": True},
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


def log(*a):
    print(*a, flush=True)


def api(url, token):
    req = urllib.request.Request(url, headers={
        "User-Agent": UA, "Accept": "application/vnd.github+json"})
    if token:
        req.add_header("Authorization", "token " + token)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="build/live/includes.chroot/usr/share/orion/firstboot/apps.json")
    ap.add_argument("--token", default=os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "")
    a = ap.parse_args()

    apps = []
    for aid, name, prefix, binname in COMPANY:
        where = WHERE.get(aid) or {}
        repo = where.get("repo") or COMPANY_REPO
        pref = where["prefix"] if "prefix" in where else prefix
        try:
            rels = api("%s/repos/%s/releases?per_page=100" % (API, repo), a.token)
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

    for spec in EVERYDAY:
        app = dict(spec)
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
                final, size, sha = head_size(app["url"], b"!<arch>")
                app.update({"kind": "deb", "url": final, "size": size, "sha256": sha,
                            "version": "", "asset": final.rsplit("/", 1)[-1].split("?")[0]})
            if not app.get("sha256"):
                raise RuntimeError("no sha256 could be established")
            apps.append(app)
            log("%-14s %-34s %10d %s" % (app["id"], app.get("asset", "")[:34], app["size"], app["sha256"][:16]))
        except Exception as exc:
            app.update({"kind": "unavailable", "why": str(exc)[:200]})
            apps.append(app)
            log("%-14s UNAVAILABLE (%s)" % (app["id"], str(exc)[:80]))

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
    ok = [x for x in apps if x.get("kind") != "unavailable"]
    log("\n%d programs pinned, %d unavailable; written to %s" % (len(ok), len(apps) - len(ok), out))
    for x in apps:
        if x.get("kind") == "unavailable":
            log("  not shipped: %-14s %s" % (x["id"], x.get("why")))


if __name__ == "__main__":
    main()
