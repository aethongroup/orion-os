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
    ("cortex", "https://omniverse-6av.pages.dev", 47102),
    ("eon", "https://aethon-eon.pages.dev", 47103),
    ("sentrix", "https://sentrix.aethongroup.workers.dev", 47104),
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
            if 400 <= exc.code < 500:
                raise
            last = exc
        except Exception as exc:
            last = exc
        time.sleep(2 * (attempt + 1))
    raise last

def local_path(origin, url):
    p = urllib.parse.urlparse(url)
    path = p.path or "/"
    if path.endswith("/"):
        path += "index.html"
    return path.lstrip("/")

FETCH_ERRORS = []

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
                if not (isinstance(err, urllib.error.HTTPError) and 400 <= err.code < 500):
                    FETCH_ERRORS.append("%s: %s (%s)" % (app_id, key, err))
                continue
            data, ctype = got
            rel = local_path(origin, key)
            ext = os.path.splitext(rel)[1].lower()
            if "html" in ctype and ext not in ("", ".html", ".htm"):
                continue
            if "." not in os.path.basename(rel):
                continue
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

def main():
    os.makedirs(OUT, exist_ok=True)
    update = os.environ.get("UPDATE_PIN") == "1"
    pins = {} if update else json.load(open(PIN))
    new_pins, mismatch = {}, []
    meta, failed = [], []
    from concurrent.futures import ThreadPoolExecutor
    only = os.environ.get("ONLY")
    todo = [a for a in APPS if not only or a[0] in only.split(",")]
    with ThreadPoolExecutor(8) as ex:
        crawled = list(ex.map(lambda a: crawl(a[0], a[1]), todo))
    for (app_id, origin, port), files in zip(todo, crawled):
        print("bundled", app_id, origin)
        total = sum(len(v) for v in files.values())
        ok = "index.html" in files and total > 1500
        base = os.path.join(OUT, app_id)
        for rel, data in files.items():
            dest = os.path.join(base, rel.split("?")[0])
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as fh:
                fh.write(data)
        ch = content_hash(files)
        back = {}
        for rel in files:
            with open(os.path.join(base, rel.split("?")[0]), "rb") as fh:
                back[rel] = fh.read()
        if content_hash(back) != ch:
            print("ERROR: %s changed between fetch and bake (hash differs on read-back)" % app_id, file=sys.stderr)
            sys.exit(3)
        new_pins[app_id] = {"live": origin, "payload_sha256": ch, "files": len(files), "bytes": total}
        if not update and pins.get(app_id, {}).get("payload_sha256") != ch:
            mismatch.append((app_id, pins.get(app_id, {}).get("payload_sha256"), ch))
        digest = hashlib.sha256("\n".join(sorted("%s:%d" % (k, len(v)) for k, v in files.items())).encode()).hexdigest()
        meta.append({"id": app_id, "port": port, "live": origin, "files": len(files), "bytes": total, "sha256": digest, "payload_sha256": ch, "ok": ok})
        print("  %d files, %d bytes, index=%s" % (len(files), total, "index.html" in files))
        if not ok:
            failed.append(app_id)
    if update:
        json.dump(new_pins, open(PIN, "w"), indent=1, sort_keys=True)
        print("pin file written:", PIN)
    elif mismatch and os.environ.get("PIN_AUTO") == "1":
        # CI: a live app moved (shipped fixes). Record old -> new in the release notes and carry on.
        with open(os.path.join(ROOT, "pin-moves.md"), "w") as fh:
            for a, want, got in mismatch:
                line = "- %s moved since the committed pin: %s -> %s (re-pinned by CI for this build)" % (a, (want or "none")[:12], got[:12])
                print("PIN MOVE:", line); fh.write(line + "\n")
        json.dump(new_pins, open(PIN, "w"), indent=1, sort_keys=True)
    elif mismatch:
        for a, want, got in mismatch:
            print("ERROR: %s payload does not match its pin. pinned=%s fetched=%s" % (a, (want or "none")[:16], got[:16]), file=sys.stderr)
        print("The live site changed. Review it, then re-pin with UPDATE_PIN=1 and commit apps-pin.json.", file=sys.stderr)
        sys.exit(2)
    with open(os.path.join(OUT, "apps.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    if FETCH_ERRORS:
        for e in FETCH_ERRORS[:20]:
            print("ERROR: unreadable bundle file: " + e, file=sys.stderr)
        sys.exit(4)
    if failed:
        print("ERROR: bundles missing index or too small: %s" % failed, file=sys.stderr)
        sys.exit(1)
    core = [a for a in ("lucid", "cortex", "eon") if a in failed]
    if core:
        print("ERROR: core app bundles empty: %s" % core, file=sys.stderr)
        sys.exit(1)
    if failed:
        print("WARNING: these bundles are incomplete and will fall back to the live site: %s" % failed)

if __name__ == "__main__":
    main()
