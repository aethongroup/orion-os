#!/usr/bin/env python3
"""Bundle each DATUM web app into the image so it runs offline.

Crawls every same-origin file an app references (html, css, js, images,
fonts, manifest) and writes it under includes.chroot/usr/share/orion/apps/<id>/.
Fails the build if a bundle looks empty. Writes apps.json (id, port, live URL,
file count, bytes, sha256 of the file list) which the shell and the tests read.
"""
import hashlib, json, os, re, sys, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "live/includes.chroot/usr/share/orion/apps")
APPS = [
    ("lucid", "https://lucid-aethon.pages.dev", 47101),
    ("cortex", "https://cortex-datum.pages.dev", 47102),
    ("eon", "https://aethon-eon.pages.dev", 47103),
    ("ident", "https://sentrix.aethongroup.workers.dev", 47104),
    ("prism", "https://prism-axd.pages.dev", 47105),
    ("forge", "https://aethonforge.pages.dev", 47106),
    ("redline", "https://redline-monitor.pages.dev", 47107),
    ("aethon", "https://aethongroup.pages.dev", 47108),
]
EXT = r"(?:html?|css|js|mjs|json|webmanifest|png|jpe?g|webp|svg|ico|gif|woff2?|ttf|otf|wasm|mp3|ogg|wav|txt|map)"
REF = [
    re.compile(r"""(?:src|href|data-src|poster|content)\s*=\s*["']([^"'#]+)["']""", re.I),
    re.compile(r"""url\(\s*["']?([^"')]+)["']?\s*\)""", re.I),
    re.compile(r"""@import\s+["']([^"']+)["']"""),
    re.compile(r"""(?:from|import)\s*\(?\s*["'](\.{0,2}/[^"']+)["']"""),
    re.compile(r"""["']((?:\.{1,2}/|/)[A-Za-z0-9_\-./]+\.%s)["']""" % EXT),
]
UA = {"User-Agent": "Mozilla/5.0 ORION-bundler"}

def fetch(url):
    import time
    last = None
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read(), r.headers.get("content-type", "")
        except urllib.error.HTTPError as exc:
            if 300 <= exc.code < 500:
                raise
            last = exc
        except Exception as exc:
            last = exc
        RETRIES.append("%s attempt %d failed: %s" % (url, attempt + 1, last))
        time.sleep(2 * (attempt + 1))
    raise last

def local_path(origin, url):
    p = urllib.parse.urlparse(url)
    path = p.path or "/"
    if path.endswith("/"):
        path += "index.html"
    return path.lstrip("/")

# Which build is this app? The apps publish their own build identity in the served HTML -
# <meta name="build" content="v5294d61">, or ident-console/e79cb6a/c466cf19116a - and that
# stamp is what moves when the app is deployed. Reading it costs one request and answers the
# question the crawler exists to answer; crawling the whole site costs 4 to 74 requests and
# answers it too. On 2026-12-13 one app's payload moved twice inside two hours, and a build
# crawls all eight apps twice (once to vendor, once to prove), so the difference is hundreds
# of requests per build against eight.
#
# The shortcut is only as good as the stamp. An app with no meta build tag falls back to the
# hash of its index.html, which is a weaker signal: it says the HTML did not change, and a
# deploy that changed only assets would be missed. The pin records which kind each app is on,
# by name, so that weakness is visible in the record rather than assumed away.
META_BUILD = re.compile(r'<meta[^>]+name=["\']build["\'][^>]+content=["\']([^"\']+)["\']', re.I)

def build_identity(files):
    """(kind, value): what this app says about which build it is."""
    html = files.get("index.html", b"")
    if isinstance(html, str):
        html = html.encode("utf-8", "replace")
    m = META_BUILD.search(html.decode("utf-8", "replace"))
    if m:
        return ("meta-build", m.group(1))
    return ("index-sha256", hashlib.sha256(html).hexdigest())

def probe_identity(origin):
    """One request: the app's own build identity, or None if it cannot be read."""
    try:
        data, _ctype = fetch(origin + "/")
        return build_identity({"index.html": data})
    except Exception:
        return None

# Where each product's source lives, so a pin can name the commit the bytes came from.
#
# A pin that records only a build stamp cannot answer "did the source move since this copy was taken".
# On 2026-12-16 the eight stamps were tried against their own repositories and not one of them was a
# git commit: cortex v86bb507, eon 187f824b, forge d387304, lucid 9fde3df, prism c29e58d, sentrix
# ident-console/e79cb6a/c466cf19116a and aethon 9ea86b76d502 all came back "no commit found". The
# stamp is a build hash, not a revision, so the revision is recorded separately here.
SOURCES = {
    "lucid": "aethongroup/lucid",
    "cortex": "aethongroup/cortex",
    "eon": "aethongroup/eon",
    # The console ORION ships is the IDENT console, built from ident-console/ in aethon-desktop.
    "ident": "aethongroup/aethon-desktop",
    "prism": "aethongroup/prism",
    "forge": "aethongroup/forge",
    # redline publishes only its release downloads to the org; its source is not there.
    "redline": None,
    # aethongroup.pages.dev and datumhq.pages.dev serve byte-identical trees and the deploy is
    # `sh tools/deploy.sh` from the site repo, so the site's source of record is site-datum.
    "aethon": "aethongroup/site-datum",
}

# Where inside that repository the app's own files live, when the repository is not the app. This is the
# scope the drift check reads: aethon-desktop carries the IDENT console beside every tool, workflow and
# other product in the fleet, so comparing its whole head against the console's copy turned a commit to a
# lint in tools/ci into "the console drifted" - a false positive on every tooling commit, which is how a
# gate gets muted. An empty path means the repository is the product.
SOURCE_PATHS = {
    "ident": "ident-console",     # aethon-desktop carries the console beside the whole fleet's tooling
    "lucid": "lucid-web",         # the web app; lucid-android-src/ and lucid-desk-src/ are other products
    "cortex": "public",           # the site tree; android/, desk-src/ and functions/ are other products
    "eon": "web/public",          # the site tree inside web/; android/ and desktop/ are other products
    "forge": "public",            # the site tree; publish/, functions/ and tools/ are the release machinery
    # aethon's source of record is the site repo itself: datumhq and aethongroup.pages.dev both serve the
    # tree at its root, so there is no path inside it to scope to.
    "aethon": "",
    # prism is deliberately absent: aethongroup/prism has no web tree at its root (prism/ holds desk-src
    # only), and nothing under aethon-desktop/prism carries an index.html. Until the prism site's source of
    # record is identified, its pin records the repository and the comparison is repo-wide - named here
    # rather than guessed at, because a path that points at another product's files is worse than none.
}

# Products that publish their own deployment record. Only the IDENT console does today: it writes
# the sha256 the host served and the run that uploaded it, so a pin can quote the product instead
# of guessing which deploy produced these bytes.
PROVENANCE = {
    "ident": ("aethongroup/aethon-desktop", "ident-console/provenance.json"),
}


def gh_api(path):
    """One GitHub API read. Returns (json, None) or (None, why) - never raises, never guesses."""
    tok = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not tok:
        return None, "no GITHUB_TOKEN in this build"
    req = urllib.request.Request(
        "https://api.github.com/" + path,
        headers={"Authorization": "Bearer " + tok,
                 "Accept": "application/vnd.github+json",
                 "User-Agent": UA["User-Agent"]})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read()), None
    except urllib.error.HTTPError as exc:
        return None, "HTTP %s" % exc.code
    except Exception as exc:  # noqa: BLE001
        return None, str(exc)[:80]


def source_record(app_id, previous=None):
    """The source repository, the path the app lives at, and the newest commit touching that path.

    The path is what makes the comparison mean something. A repository's head moves for reasons that have
    nothing to do with the app - a lint, a workflow, another product vendored beside it - and a check that
    compares the whole head reports drift that never happened. Asking for the newest commit that touched
    the app's own path is the same question with the right scope: has this app's source moved?
    """
    repo = SOURCES.get(app_id)
    if not repo:
        return {"repo": None, "head": None,
                "read": "no source repository in the organisation: this product publishes only its downloads"}
    path = SOURCE_PATHS.get(app_id, "")
    query = "repos/%s/commits?per_page=1" % repo
    if path:
        query += "&path=" + urllib.parse.quote(path)
    data, why = gh_api(query)
    if not isinstance(data, list) or not data:
        # A PASS THAT COULD NOT READ THE SOURCE MUST NOT ERASE WHAT AN EARLIER PASS READ. Run by hand without a
        # GITHUB_TOKEN this function returned "unread: no GITHUB_TOKEN in this build" for every product and the
        # pin writer stored it - so one local run with UPDATE_PIN=1 replaced four recorded source heads and
        # ident's whole deploy record with the tool's own inability to look. A reader could no longer tell "this
        # app's source has not been read since 2026-12-26T16:52:24Z" from "nobody has ever read it". The last
        # read is kept, and the record says which pass could not read it and when the kept read was taken.
        why = why or "no commit returned"
        prev = previous or {}
        if prev.get("head"):
            rec = dict(prev)
            rec["read"] = ("unread on this pass: %s - the head below is the last one read, at %s"
                           % (why, prev.get("head_at") or "a time the record does not carry"))
            return rec
        return {"repo": repo, "path": path, "head": None, "read": "unread: " + why}
    row = data[0]
    return {"repo": repo, "path": path, "head": row["sha"],
            "head_at": row["commit"]["committer"]["date"], "read": "github api"}


def deploy_record(app_id, files, previous=None):
    """What the product itself says about the deployment these bytes came from, when it says anything."""
    where = PROVENANCE.get(app_id)
    if not where:
        return None
    repo, path = where
    data, why = gh_api("repos/%s/contents/%s" % (repo, path))
    rec = {"record": "%s:%s" % (repo, path)}
    if not isinstance(data, dict) or "content" not in data:
        # Same rule as the source head: an unread pass keeps the last record and says why this pass could not
        # read it, rather than replacing a deployment the product itself reported with the tool's own blindness.
        why = why or "no content returned"
        prev = previous or {}
        if prev.get("record") and (prev.get("last_at") or prev.get("runs_latest") or prev.get("declared_sha256")):
            carried = dict(prev)
            carried["read"] = "unread on this pass: %s - the record below is the last one read, at %s" % (
                why, prev.get("last_at") or "a time the record does not carry")
            return carried
        rec["read"] = "unread: " + why
        return rec
    try:
        import base64
        doc = json.loads(base64.b64decode(data["content"]).decode("utf-8"))
    except Exception as exc:  # noqa: BLE001
        rec["read"] = "unread: not readable as json (%s)" % str(exc)[:60]
        return rec
    page = (doc.get("worker") or {}).get("page") or {}
    hist = doc.get("history") or []
    last = hist[-1] if hist else {}
    runs = sorted(set(re.findall(r"run (\d+)", json.dumps(doc))))
    rec.update({"read": "recorded by the product itself",
                "page_build": page.get("build"),
                "page_sha256": page.get("sha256"),
                "declared_sha256": page.get("declared_sha256"),
                "runs_latest": runs[-1] if runs else None,
                "runs_recorded": len(runs),
                "last": last.get("note"), "last_at": last.get("at")})
    served = files.get("index.html", b"")
    if isinstance(served, str):
        served = served.encode("utf-8", "replace")
    # The record holds two page hashes: the one it captured by fetching the host, and the one the
    # deploy declared. Compare against the declared one when it is there, because that is the hash
    # of the page this pin just fetched; say which one was compared so the number can be checked.
    target = page.get("declared_sha256") or page.get("sha256")
    rec["compared_against"] = ("declared_sha256" if page.get("declared_sha256")
                               else "page_sha256" if page.get("sha256") else "nothing in the record")
    if target:
        rec["matches_fetched_index"] = hashlib.sha256(served).hexdigest() == target
    return rec


FETCH_ERRORS = []
REFUSED = []
# A site that answers 4xx is telling us to go away, not telling us it is broken. That app is baked
# from its vendored pin instead, and named. A 5xx or a timeout is a site that is broken, and those
# still stop the build: an image must not ship an app whose live copy we could not read and could
# not explain.
APP_4XX = {}
PINNED_FALLBACKS = []

MAGIC = {
    ".png": [b"\x89PNG"], ".jpg": [b"\xff\xd8"], ".jpeg": [b"\xff\xd8"], ".gif": [b"GIF8"],
    ".webp": [b"RIFF"], ".ico": [b"\x00\x00\x01\x00", b"\x89PNG"], ".woff": [b"wOFF"], ".woff2": [b"wOF2"],
    ".wasm": [b"\x00asm"], ".ttf": [b"\x00\x01\x00\x00", b"true"], ".otf": [b"OTTO"],
}
TYPE_OK = {
    ".css": ("css",), ".js": ("javascript", "ecmascript"), ".mjs": ("javascript", "ecmascript"),
    ".json": ("json",), ".webmanifest": ("json", "manifest"), ".svg": ("svg",),
    ".png": ("image",), ".jpg": ("image",), ".jpeg": ("image",), ".gif": ("image",), ".webp": ("image",), ".ico": ("image", "icon"),
    ".woff": ("font", "woff", "octet"), ".woff2": ("font", "woff", "octet"), ".ttf": ("font", "octet"), ".otf": ("font", "octet"),
    ".wasm": ("wasm", "octet"),
}

def check_asset(rel, data, ctype=None):
    """Return None if the bytes are what the path says they are, else the reason. A 200 is not proof."""
    ext = os.path.splitext(rel)[1].lower()
    head = data[:16]
    if ctype is not None and ext in TYPE_OK and not any(t in ctype.lower() for t in TYPE_OK[ext]):
        return "content-type %r for %s" % (ctype, ext)
    if ext in MAGIC and not any(head.startswith(m) for m in MAGIC[ext]):
        return "bytes do not look like %s" % ext
    if ext in (".css", ".js", ".mjs", ".json", ".webmanifest", ".svg"):
        start = data[:400].lstrip().lower()
        if start.startswith((b"<!doctype html", b"<html")):
            return "an HTML page served where %s was expected" % ext
    if ext == ".json" or ext == ".webmanifest":
        try:
            json.loads(data.decode("utf-8"))
        except Exception:
            return "not valid JSON"
    return None

def crawl(app_id, origin):
    from concurrent.futures import ThreadPoolExecutor
    seen, files = set(), {}
    level = [origin + "/"]
    def get(key):
        try:
            return key, fetch(key), None
        except Exception as exc:
            return key, None, exc
    while level and len(files) < 300:
        batch = []
        for u in level:
            k = u.split("#")[0]
            if k not in seen:
                seen.add(k); batch.append(k)
        with ThreadPoolExecutor(16) as ex:
            results = list(ex.map(get, batch))
        level = []
        for key, got, err in sorted(results, key=lambda r: r[0]):
            if err:
                if isinstance(err, urllib.error.HTTPError) and 300 <= err.code < 500:
                    # Remembered per app, not printed as a fetch error: a 4xx is the case that has a
                    # fallback, and the fallback names itself where it happens.
                    APP_4XX.setdefault(app_id, err.code)
                else:
                    FETCH_ERRORS.append("%s: %s (%s)" % (app_id, key, err))
                continue
            data, ctype = got
            rel = local_path(origin, key)
            ext = os.path.splitext(rel)[1].lower()
            if "html" in ctype and ext not in ("", ".html", ".htm"):
                continue
            if "." not in os.path.basename(rel):
                continue
            why = check_asset(rel, data, ctype)
            if why:
                REFUSED.append("%s %s: %s" % (app_id, rel, why))
                continue
            segs = rel.split("/")
            if len(segs) > 5 or any(segs[i] == segs[i + 1] for i in range(len(segs) - 1)):
                continue  # runaway relative path (e.g. i18n/i18n/i18n), not a real file
            if rel != "index.html" and rel.endswith("index.html") and "index.html" in files and data == files["index.html"]:
                continue  # SPA fallback: the server answered with the home page
            if len(data) > 3_000_000 or sum(len(v) for v in files.values()) + len(data) > 30_000_000:
                continue
            files[rel] = data
            if any(t in ctype for t in ("html", "css", "javascript", "json", "manifest")) or rel.endswith((".js", ".css", ".html", ".json", ".webmanifest", ".mjs")):
                text = data.decode("utf-8", "replace")
                for rx in REF:
                    for m in rx.finditer(text):
                        ref = m.group(1).strip()
                        if not ref or re.search(r"[\s{}<>,;()]", ref) or not ref.isascii() or ref.startswith(("data:", "javascript:", "mailto:", "blob:", "tel:")):
                            continue
                        full = urllib.parse.urljoin(key, ref)
                        if re.match(r"^/(dl|get)(/|$)", urllib.parse.urlparse(full).path):
                            continue  # download redirects, not part of the app
                        if urllib.parse.urlparse(full).netloc != urllib.parse.urlparse(origin).netloc:
                            continue
                        level.append(full)
    return files

PIN = os.path.join(ROOT, "apps-pin.json")

def content_hash(files):
    h = hashlib.sha256()
    for k in sorted(files):
        h.update(k.encode()); h.update(b"\0"); h.update(hashlib.sha256(files[k]).digest())
    return h.hexdigest()

VENDOR = os.path.join(ROOT, "apps-vendor")
RETRIES = []

def read_dir(base):
    files = {}
    for dp, _dn, fn in os.walk(base):
        for f in fn:
            full = os.path.join(dp, f)
            with open(full, "rb") as fh:
                files[os.path.relpath(full, base)] = fh.read()
    return files

def write_dir(base, files):
    import shutil
    shutil.rmtree(base, ignore_errors=True)
    for rel, data in files.items():
        dest = os.path.join(base, rel)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as fh:
            fh.write(data)

def main():
    """Default: bake the vendored, pinned payloads (same bytes every build).
    UPDATE_PIN=1: fetch live, replace the vendored copy and the pin, log what moved and any retries."""
    os.makedirs(OUT, exist_ok=True)
    update = os.environ.get("UPDATE_PIN") == "1"
    old_pins = json.load(open(PIN)) if os.path.exists(PIN) else {}
    new_pins, meta, failed, log = {}, [], [], []
    only = os.environ.get("ONLY")
    todo = [a for a in APPS if not only or a[0] in only.split(",")]
    reused = {}
    if update:
        from concurrent.futures import ThreadPoolExecutor
        # One request per app decides whether to crawl it at all.
        to_crawl = []
        for (app_id, origin, port) in todo:
            want = (old_pins.get(app_id) or {}).get("build_identity")
            got = probe_identity(origin)
            if want and got and want == got and os.path.isdir(os.path.join(VENDOR, app_id)):
                reused[app_id] = got
            else:
                to_crawl.append((app_id, origin, port))
        with ThreadPoolExecutor(8) as ex:
            crawled = list(ex.map(lambda a: crawl(a[0], a[1]), to_crawl))
        by_id = {a[0]: f for a, f in zip(to_crawl, crawled)}
        # todo order is the bake order; reused apps come from the vendored copy unchanged.
        crawled = [by_id[a[0]] if a[0] in by_id else read_dir(os.path.join(VENDOR, a[0])) for a in todo]
        if FETCH_ERRORS:
            for e in FETCH_ERRORS[:20]:
                print("ERROR: unreadable bundle file: " + e, file=sys.stderr)
            sys.exit(4)
    else:
        crawled = [read_dir(os.path.join(VENDOR, a[0])) for a in todo]
    for (app_id, origin, port), files in zip(todo, crawled):
        total = sum(len(v) for v in files.values())
        ok = "index.html" in files and total > 1500
        fell_back = False
        if update and not ok and APP_4XX.get(app_id):
            # The site answered 4xx, so the live copy cannot be read and will not be readable by
            # trying again. Bake the vendored, pinned bytes instead - the same bytes the last
            # successful build shipped - and say in the build log and in the image's own manifest
            # which app came from the pin, its payload hash and when that pin was taken.
            pin = old_pins.get(app_id, {})
            files = read_dir(os.path.join(VENDOR, app_id))
            total = sum(len(v) for v in files.values())
            ok = "index.html" in files and total > 1500
            fell_back = ok
            if not ok:
                print("ERROR: %s answered HTTP %s and its vendored pin is unusable too (%d files, %d bytes)"
                      % (app_id, APP_4XX[app_id], len(files), total), file=sys.stderr)
            else:
                PINNED_FALLBACKS.append((app_id, APP_4XX[app_id], pin.get("payload_sha256", "none"), pin.get("pinned_at", "unknown")))
        ch = content_hash(files)
        bad = [(r, check_asset(r, d)) for r, d in files.items() if check_asset(r, d)]
        homes = [r for r, d in files.items() if r != "index.html" and r.endswith("index.html") and d == files.get("index.html")]
        deep = [r for r in files if len(r.split("/")) > 5 or any(a == b for a, b in zip(r.split("/"), r.split("/")[1:]))]
        if bad or homes or deep:
            print("ERROR: %s bundle contains files that are not what their path says: %s" % (app_id, (bad + [(h, "home page copy") for h in homes] + [(d, "runaway path") for d in deep])[:8]), file=sys.stderr)
            sys.exit(5)
        ident = build_identity(files)
        if update and not fell_back and app_id not in reused:
            write_dir(os.path.join(VENDOR, app_id), files)
            old = old_pins.get(app_id, {}).get("payload_sha256")
            if old != ch:
                log.append("- %s: %s -> %s (%d files, %d bytes)" % (app_id, (old or "new")[:12], ch[:12], len(files), total))
        elif update and app_id in reused:
            log.append("- %s: unchanged (%s %s) - one request, not crawled"
                       % (app_id, ident[0], ident[1][:24]))
        elif old_pins.get(app_id, {}).get("payload_sha256") != ch:
            print("ERROR: vendored %s does not match its pin (pinned=%s actual=%s)" % (app_id, old_pins.get(app_id, {}).get("payload_sha256", "none")[:16], ch[:16]), file=sys.stderr)
            sys.exit(2)
        base = os.path.join(OUT, app_id)
        write_dir(base, files)
        if content_hash(read_dir(base)) != ch:
            print("ERROR: %s changed during bake (read-back hash differs)" % app_id, file=sys.stderr)
            sys.exit(3)
        import datetime
        was = old_pins.get(app_id, {})
        pinned_at = was.get("pinned_at", "unknown")
        if update and was.get("payload_sha256") != ch:
            pinned_at = datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
        new_pins[app_id] = {"live": origin, "payload_sha256": ch, "files": len(files), "bytes": total,
                            "pinned_at": pinned_at, "build_identity": {"kind": ident[0], "value": ident[1]}}
        # Where these bytes came from. Read only when this run actually fetched the app: a reused
        # copy keeps the record written when it was fetched, so the pin never claims a commit the
        # bytes were not taken from.
        if update and not fell_back and app_id not in reused:
            new_pins[app_id]["source"] = source_record(app_id, (was or {}).get("source"))
            dep = deploy_record(app_id, files, (was or {}).get("deploy"))
            if dep:
                new_pins[app_id]["deploy"] = dep
        else:
            for carried in ("source", "deploy"):
                if carried in was:
                    new_pins[app_id][carried] = was[carried]
        src = new_pins[app_id].get("source") or {}
        if src.get("head"):
            print("%s: source %s at %s" % (app_id, src["repo"], src["head"][:12]))
        elif update and not fell_back and app_id not in reused:
            print("%s: source commit not recorded - %s" % (app_id, src.get("read", "unknown")))
        digest = hashlib.sha256("\n".join(sorted("%s:%d" % (k, len(v)) for k, v in files.items())).encode()).hexdigest()
        meta.append({"id": app_id, "port": port, "live": origin, "files": len(files), "bytes": total, "sha256": digest, "payload_sha256": ch, "pinned_at": pinned_at, "ok": ok,
                     "source_repo": src.get("repo"), "source_head": src.get("head")})
        if fell_back:
            print("PINNED: %s baked from the vendored pin, not from the live site, which answered HTTP %s; pin payload %s pinned %s (%d files, %d bytes)"
                  % (app_id, APP_4XX[app_id], ch[:12], was.get("pinned_at", "unknown"), len(files), total))
        print("%s: %d files, %d bytes, index=%s, payload %s" % (app_id, len(files), total, "index.html" in files, ch[:12]))
        if not ok:
            failed.append(app_id)
    if update:
        merged = dict(old_pins); merged.update(new_pins)
        json.dump(merged, open(PIN, "w"), indent=1, sort_keys=True)
        with open(os.path.join(ROOT, "apps-vendor-log.md"), "a") as fh:
            import datetime
            fh.write("\n## Bump %s UTC\n" % datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M"))
            fh.write("\n".join(log) + "\n" if log else "(no app changed)\n")
            for r in REFUSED:
                fh.write("- refused: %s\n" % r)
            for r in RETRIES:
                fh.write("- retry: %s\n" % r)
        print("vendored copy and pin updated. changed:\n" + ("\n".join(log) or "none"))
    with open(os.path.join(OUT, "apps.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    with open(os.path.join(OUT, "MANIFEST.txt"), "w") as fh:
        fh.write("ORION bundled apps. Each is a pinned copy of the DATUM web app, kept on the image so it works offline.\n")
        fh.write("The live site may be newer than this copy. Pinned set:\n\n")
        for m in meta:
            fh.write("%-8s payload %s  pinned %s  from %s  (%d files)\n" % (m["id"], m["payload_sha256"][:12], m["pinned_at"], m["live"], m["files"]))
        for app_id, code, h, at in PINNED_FALLBACKS:
            fh.write("\n%s was taken from the pin and not from its live site: the site answered HTTP %s when this image was built.\n"
                     "Its bytes are payload %s, pinned %s. Every other app was read from its site at build time.\n"
                     % (app_id, code, h[:12], at))
    if failed:
        print("ERROR: bundles missing index or too small: %s" % failed, file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
