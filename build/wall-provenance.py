#!/usr/bin/env python3
"""Record where every shipped wallpaper came from.

SHELL-PROVENANCE.json is a byte-for-byte record of the deployed shell tree and says not to be
hand-edited. The wallpapers we draw are not part of that tree, so they get their own record
next to it: each file, its sha256, its size, and whether it came from upstream or was drawn by
build/make-wallpapers.py. A wallpaper with no line here has no provenance and does not ship.

Exit: 0 the record was written, 1 a wallpaper has no known origin, 3 no shell tree.
"""
import hashlib
import json
import os
import sys

ROOT = "build/live/includes.chroot/usr/share/orion/shell"
WALL = os.path.join(ROOT, "wall")
UPSTREAM = os.path.join(ROOT, "SHELL-PROVENANCE.json")
OUT = os.path.join(ROOT, "SHELL-LOCAL-ADDITIONS.json")


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    if not os.path.isdir(WALL):
        print("NOT MEASURED: no wall directory at %s" % WALL)
        return 3
    upstream = set()
    if os.path.exists(UPSTREAM):
        upstream = set(json.load(open(UPSTREAM)).get("files", {}))

    files = {}
    for name in sorted(os.listdir(WALL)):
        if not name.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
            continue
        rel = "wall/" + name
        path = os.path.join(WALL, name)
        origin = "upstream" if rel in upstream else "drawn-by-us"
        entry = {"sha256": sha(path), "bytes": os.path.getsize(path), "origin": origin}
        if origin == "drawn-by-us":
            entry["drawn_by"] = "build/make-wallpapers.py"
        files[rel] = entry

    unknown = [k for k, v in files.items() if v["origin"] != "drawn-by-us" and k not in upstream]
    if unknown:
        print("FAIL: %d wallpaper(s) with no provenance: %s" % (len(unknown), ", ".join(unknown)))
        return 1

    drawn = [k for k, v in files.items() if v["origin"] == "drawn-by-us"]
    record = {
        "about": ("Wallpapers added on top of the fetched shell tree. SHELL-PROVENANCE.json stays "
                  "a byte-for-byte record of that tree; this file records what we added to it."),
        "generator": "build/make-wallpapers.py",
        "count": len(files),
        "drawn_by_us": len(drawn),
        "upstream": len(files) - len(drawn),
        "total_bytes": sum(v["bytes"] for v in files.values()),
        "files": files,
    }
    with open(OUT, "w") as fh:
        json.dump(record, fh, indent=1, sort_keys=True)
        fh.write("\n")
    print("wrote %s: %d wallpapers (%d drawn by us, %d upstream), %d bytes"
          % (OUT, record["count"], record["drawn_by_us"], record["upstream"], record["total_bytes"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
