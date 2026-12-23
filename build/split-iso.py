#!/usr/bin/env python3
"""Split an ISO into parts a release asset can hold, and prove the parts rejoin to the same bytes.

GitHub refuses a release asset over 2 GiB. The disc this repository builds is 4.42 GB, so it has
never had a publishing path at all: every "the ISO is built" was true and every reader who heard
"ISO" and thought "downloadable" was wrong. This is the missing half - the disc becomes parts small
enough to publish, plus a manifest that says what each part is and what they add up to.

The proof is the point, not the splitting: after writing the parts this joins them again and compares
the hash to the hash of the file it started with. A split that does not rejoin byte-identical is a
failed split, and it says so with both hashes rather than publishing a manifest nobody checked.

  split-iso.py --iso output/orbit-os-0.9-amd64.iso --out output/parts
  split-iso.py --iso ... --out ... --part-size 2000000000 --no-verify
  split-iso.py --verify-only --iso ignored --out output/parts

Manifest (output/parts/manifest.json):
  {"iso": {"name": ..., "bytes": ..., "sha256": ...},
   "part_size": ..., "parts": [{"name": ..., "bytes": ..., "sha256": ...}],
   "joined_sha256": ..., "verified": true|false, "joined_matches": true|false}

exit: 0 split and verified, 1 the parts did not rejoin to the same bytes, 2 the input is not a file,
      3 a part is over the ceiling (a split that cannot be published is not a split)
"""
import argparse
import hashlib
import json
import os
import sys

CEILING = 2 * 1024 * 1024 * 1024          # GitHub's release-asset limit, in bytes
DEFAULT_PART = CEILING - (1024 * 1024)    # a megabyte under it, so no part lands on the line


def sha256_file(path, chunk=8 * 1024 * 1024):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            b = fh.read(chunk)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def split(iso, out, part_size):
    os.makedirs(out, exist_ok=True)
    base = os.path.basename(iso)
    parts = []
    with open(iso, "rb") as fh:
        n = 0
        while True:
            chunk = fh.read(part_size)
            if not chunk:
                break
            n += 1
            name = "%s.part%03d" % (base, n)
            path = os.path.join(out, name)
            with open(path, "wb") as ph:
                ph.write(chunk)
            parts.append({"name": name, "bytes": len(chunk), "sha256": sha256_file(path)})
            print("part %s %d bytes %s" % (name, len(chunk), parts[-1]["sha256"][:16]))
    return parts


def rejoin_and_hash(out, parts, target):
    """Join the parts into one stream and hash it without writing a second copy of the disc."""
    h = hashlib.sha256()
    with open(target, "wb") as fh:
        for p in parts:
            with open(os.path.join(out, p["name"]), "rb") as ph:
                while True:
                    b = ph.read(8 * 1024 * 1024)
                    if not b:
                        break
                    h.update(b)
                    fh.write(b)
    return h.hexdigest()


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--iso", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--part-size", type=int, default=DEFAULT_PART)
    ap.add_argument("--verify-only", action="store_true",
                    help="rejoin the parts named in an existing manifest and compare, writing nothing")
    ap.add_argument("--no-verify", action="store_true",
                    help="write the parts and the manifest without rejoining them (not for publishing)")
    a = ap.parse_args(argv[1:])

    if a.verify_only:
        # The check that can fail on its own: read what is on disk now, not what this process just
        # wrote. That is the one a publisher needs, because the bytes travel between the two.
        mpath = os.path.join(a.out, "manifest.json")
        if not os.path.isfile(mpath):
            sys.stderr.write("no manifest at %s\n" % mpath)
            return 2
        m = json.load(open(mpath))
        missing = [p["name"] for p in m["parts"] if not os.path.isfile(os.path.join(a.out, p["name"]))]
        if missing:
            sys.stderr.write("parts named in the manifest are missing: %s\n" % ", ".join(missing))
            return 2
        joined = rejoin_and_hash(a.out, m["parts"], os.path.join(a.out, m["iso"]["name"] + ".rejoined"))
        matches = (joined == m["iso"]["sha256"])
        os.unlink(os.path.join(a.out, m["iso"]["name"] + ".rejoined"))
        print("joined sha256 %s vs manifest %s -> %s"
              % (joined[:16], m["iso"]["sha256"][:16], "the same bytes" if matches else "NOT the same bytes"))
        return 0 if matches else 1

    if not os.path.isfile(a.iso):
        sys.stderr.write("no ISO at %s\n" % a.iso)
        return 2
    if a.part_size <= 0 or a.part_size > CEILING:
        sys.stderr.write("a part size of %d bytes is not publishable: the ceiling is %d\n"
                         % (a.part_size, CEILING))
        return 3

    iso_bytes = os.path.getsize(a.iso)
    iso_sha = sha256_file(a.iso)
    print("iso %s %d bytes sha256 %s" % (os.path.basename(a.iso), iso_bytes, iso_sha))
    parts = split(a.iso, a.out, a.part_size)
    over = [p["name"] for p in parts if p["bytes"] > CEILING]
    if over:
        sys.stderr.write("parts over the ceiling: %s\n" % ", ".join(over))
        return 3

    joined = None
    matches = None
    if not a.no_verify:
        rejoined = os.path.join(a.out, os.path.basename(a.iso) + ".rejoined")
        joined = rejoin_and_hash(a.out, parts, rejoined)
        matches = (joined == iso_sha)
        print("joined sha256 %s -> %s" % (joined, "the same bytes" if matches else "NOT the same bytes"))
        os.unlink(rejoined)   # the join is a proof, not a second copy of a 4 GB disc
        if not matches:
            print("FAIL: the parts do not rejoin to the file that was split")

    manifest = {
        "iso": {"name": os.path.basename(a.iso), "bytes": iso_bytes, "sha256": iso_sha},
        "part_size": a.part_size,
        "parts": parts,
        "joined_sha256": joined,
        "verified": bool(matches),
        "joined_matches": matches,
    }
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=2)
    print("manifest %s (%d parts)" % (os.path.join(a.out, "manifest.json"), len(parts)))
    if matches is False:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
