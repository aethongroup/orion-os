#!/usr/bin/env python3
"""Fail the build when the shell names an asset the image does not ship.

A path in a stylesheet or an <img> is a promise to the person looking at the screen. If the
file behind it is not in the tree, the screen shows a blank tile and every gate we have stays
green, because nothing was ever asked to resolve that path. This asks.

Every local reference in the shell's html, css and js is resolved against the shell tree. A
reference that does not land on a file is a failure, and the message names the file that
promised it and the path it promised.

Exit: 0 every reference resolves, 1 at least one does not, 3 nothing could be scanned.
  check-shell-assets.py [--root DIR]
"""
import argparse
import os
import re
import sys

ASSET_EXT = {
    ".jpg", ".jpeg", ".png", ".svg", ".webp", ".gif", ".ico", ".avif", ".bmp",
    ".woff", ".woff2", ".ttf", ".otf", ".mp3", ".ogg", ".wav", ".mp4", ".webm",
    ".json", ".css", ".js", ".wasm", ".txt", ".html", ".htm", ".webmanifest",
}
SKIP_SCHEMES = ("http://", "https://", "data:", "blob:", "mailto:", "javascript:", "#", "//", "about:")

# src= href= poster= content= (meta) inside html, url(...) inside css or inline style,
# and quoted path literals in js.
HTML_ATTR = re.compile(r"""(?:src|href|poster|content)\s*=\s*["']([^"']+)["']""", re.I)
CSS_URL = re.compile(r"""url\(\s*["']?([^"')]+)["']?\s*\)""", re.I)
JS_STRING = re.compile(r"""["'`]([^"'`\s<>()]+)["'`]""")
SRCSET = re.compile(r"""srcset\s*=\s*["']([^"']+)["']""", re.I)


def scan_file(path):
    try:
        text = open(path, encoding="utf-8", errors="replace").read()
    except OSError as exc:
        return [], "cannot read %s: %s" % (path, exc)
    ext = os.path.splitext(path)[1].lower()
    found = []
    if ext in (".html", ".htm"):
        found += HTML_ATTR.findall(text)
        for group in SRCSET.findall(text):
            found += [part.strip().split(" ")[0] for part in group.split(",") if part.strip()]
    if ext in (".css", ".html", ".htm"):
        found += CSS_URL.findall(text)
    if ext == ".js":
        found += JS_STRING.findall(text)
    return found, None


def looks_like_asset(ref):
    ref = ref.split("?")[0].split("#")[0]
    return os.path.splitext(ref)[1].lower() in ASSET_EXT


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default="build/live/includes.chroot/usr/share/orion/shell")
    args = ap.parse_args()
    root = os.path.abspath(args.root)
    if not os.path.isdir(root):
        print("NOT MEASURED: no shell tree at %s" % root)
        return 3

    scanned = 0
    missing = []
    for base, _dirs, files in os.walk(root):
        for name in files:
            if os.path.splitext(name)[1].lower() not in (".html", ".htm", ".css", ".js"):
                continue
            path = os.path.join(base, name)
            refs, err = scan_file(path)
            if err:
                print(err)
                return 3
            scanned += 1
            for ref in refs:
                ref = ref.strip()
                if not ref or ref.startswith(SKIP_SCHEMES):
                    continue
                if any(marker in ref for marker in ("${", "{{", "%s")):
                    continue
                if not looks_like_asset(ref):
                    continue
                clean = ref.split("?")[0].split("#")[0]
                if clean.startswith("/"):
                    target = os.path.join(root, clean.lstrip("/"))
                else:
                    target = os.path.join(os.path.dirname(path), clean)
                    if not os.path.exists(target):
                        # A page at the root may name a path relative to the shell root.
                        alt = os.path.join(root, clean)
                        if os.path.exists(alt):
                            target = alt
                if not os.path.exists(target):
                    missing.append((os.path.relpath(path, root), ref))

    if scanned == 0:
        print("NOT MEASURED: found no html, css or js under %s" % root)
        return 3

    if missing:
        seen = set()
        unique = []
        for owner, ref in missing:
            if (owner, ref) in seen:
                continue
            seen.add((owner, ref))
            unique.append((owner, ref))
        print("FAIL: %d reference(s) to files the tree does not ship (%d page/script file(s) scanned)"
              % (len(unique), scanned))
        for owner, ref in unique:
            print("  %s -> %s  (missing)" % (owner, ref))
        return 1

    print("PASS: every local asset reference resolves (%d page/script file(s) scanned)" % scanned)
    return 0


if __name__ == "__main__":
    sys.exit(main())
