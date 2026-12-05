#!/usr/bin/env python3
"""Bundle each DATUM web app into the image so it runs offline.

Crawls every same-origin file an app references (html, css, js, images,
fonts, manifest) and writes it under includes.chroot/usr/share/orion/apps/<id>/.
Fails the build if a bundle looks empty. Writes apps.json (id, port, live URL,
file count, bytes, sha256 of the file list) which the shell and the tests read.
"""
import hashlib, json, os, re, sys, urllib.parse, urllib.request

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
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=40) as r:
        return r.read(), r.headers.get("content-type", "")

def local_path(origin, url):
    p = urllib.parse.urlparse(url)
    path = p.path or "/"
    if path.endswith("/"):
        path += "index.html"
    return path.lstrip("/")

def crawl(app_id, origin):
    seen, queue, files = set(), [origin + "/"], {}
    while queue and len(files) < 300:
        url = queue.pop(0)
        key = url.split("#")[0]
        if key in seen:
            continue
        seen.add(key)
        try:
            data, ctype = fetch(key)
        except Exception as exc:
            print("  skip %s (%s)" % (key, exc))
            continue
        rel = local_path(origin, key)
        ext = os.path.splitext(rel)[1].lower()
        if "html" in ctype and ext not in ("", ".html", ".htm"):
            continue  # SPA fallback, not a real file
        if len(data) > 3_000_000 or sum(len(v) for v in files.values()) > 30_000_000:
            print("  skip big %s" % key); continue
        if "." not in os.path.basename(rel):
            continue  # extensionless route that is not index: soft 404 or app route
        files[rel] = data
        if any(t in ctype for t in ("html", "css", "javascript", "json", "manifest")) or rel.endswith((".js", ".css", ".html", ".json", ".webmanifest", ".mjs")):
            text = data.decode("utf-8", "replace")
            for rx in REF:
                for m in rx.finditer(text):
                    ref = m.group(1).strip()
                    if not ref or re.search(r"[\s{}<>,;()]", ref) or not ref.isascii() or ref.startswith(("data:", "javascript:", "mailto:", "blob:", "tel:")):
                        continue
                    full = urllib.parse.urljoin(key, ref)
                    if urllib.parse.urlparse(full).netloc != urllib.parse.urlparse(origin).netloc:
                        continue
                    if full.split("#")[0] not in seen:
                        queue.append(full)
    return files

def main():
    os.makedirs(OUT, exist_ok=True)
    meta, failed = [], []
    for app_id, origin, port in APPS:
        print("bundling", app_id, origin)
        files = crawl(app_id, origin)
        total = sum(len(v) for v in files.values())
        ok = "index.html" in files and total > 1500
        base = os.path.join(OUT, app_id)
        for rel, data in files.items():
            dest = os.path.join(base, rel.split("?")[0])
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as fh:
                fh.write(data)
        digest = hashlib.sha256("\n".join(sorted("%s:%d" % (k, len(v)) for k, v in files.items())).encode()).hexdigest()
        meta.append({"id": app_id, "port": port, "live": origin, "files": len(files), "bytes": total, "sha256": digest, "ok": ok})
        print("  %d files, %d bytes, index=%s" % (len(files), total, "index.html" in files))
        if not ok:
            failed.append(app_id)
    with open(os.path.join(OUT, "apps.json"), "w") as fh:
        json.dump(meta, fh, indent=1)
    core = [a for a in ("lucid", "cortex", "eon") if a in failed]
    if core:
        print("ERROR: core app bundles empty: %s" % core, file=sys.stderr)
        sys.exit(1)
    if failed:
        print("WARNING: these bundles are incomplete and will fall back to the live site: %s" % failed)

if __name__ == "__main__":
    main()
