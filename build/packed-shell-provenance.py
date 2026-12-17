#!/usr/bin/env python3
"""Write or check shell provenance from a closed ISO, never the checkout."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

SHELL = "usr/share/orion/shell/"


def inspect(iso):
    with tempfile.TemporaryDirectory(prefix="orion-packed-shell-") as tmp:
        fs = Path(tmp) / "filesystem.squashfs"
        with fs.open("wb") as stream:
            subprocess.run(["7z", "x", "-so", str(iso), "live/filesystem.squashfs"],
                           stdout=stream, check=True)

        def read(name):
            return subprocess.check_output(["7z", "x", "-so", str(fs), SHELL + name])

        provenance = json.loads(read("SHELL-PROVENANCE.json"))
        deployed = json.loads(read("build.json"))
        measured = hashlib.sha256(read("index.html")).hexdigest()
        reported = provenance["files"]["index.html"]["sha256"]
        if measured != reported or measured != deployed.get("digest"):
            raise ValueError(f"packed index {measured} disagrees with packed provenance {reported} "
                             f"or build.json digest {deployed.get('digest')}")
        build = provenance["build"]
        stamp = provenance["page_stamp"]
        if not build or build != deployed.get("build") or not stamp or stamp != deployed.get("stamp"):
            raise ValueError("packed provenance and build.json disagree on the shell build ID or stamp")
        commit = provenance.get("commit") or ""
        known = isinstance(commit, str) and re.fullmatch(r"[0-9a-f]{40}", commit)
        return {
            "build": build,
            "stamp": stamp,
            "tag": provenance.get("tag") or "unrecorded",
            "commit": commit if known else "unrecoverable",
            "index": measured,
            "source": provenance.get("source") or "unrecorded",
            "pinned_at": provenance.get("fetched_at") or "unrecorded",
        }


def check(sidecar, expected):
    seen = {}
    for line in sidecar.read_text(encoding="utf-8").splitlines():
        parts = line.split(maxsplit=1)
        if len(parts) != 2:
            raise ValueError("invalid shell provenance sidecar line")
        key, value = parts
        if key in seen:
            raise ValueError(f"duplicate shell provenance field: {key}")
        seen[key] = value
    for key, value in expected.items():
        if seen.get(key) != value:
            raise ValueError(f"sidecar {key} {seen.get(key)!r} disagrees with the packed value {value!r}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("iso", type=Path)
    parser.add_argument("sidecar", type=Path)
    parser.add_argument("--check", action="store_true", help="verify the existing sidecar instead of replacing it")
    parser.add_argument("--require-source", action="store_true", help="refuse publication without a full source SHA")
    parser.add_argument("--expected-index", help="hash of the refreshed input that should have been packed")
    args = parser.parse_args()
    try:
        actual = inspect(args.iso)
        if args.expected_index and actual["index"] != args.expected_index:
            raise ValueError(f"packed shell index {actual['index']} does not match staged shell index {args.expected_index}")
        if args.require_source and actual["commit"] == "unrecoverable":
            raise ValueError("the packed shell does not record a source commit; this ISO cannot be published")
        if not args.check:
            if any(not isinstance(v, str) or any(c in v for c in "\r\n") for v in actual.values()):
                raise ValueError("a provenance field is not a single line of text")
            args.sidecar.write_text("".join(f"{k}   {v}\n" for k, v in actual.items()), encoding="utf-8")
        check(args.sidecar, actual)
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError) as exc:
        print(f"PACKED SHELL PROVENANCE FAILED: {exc}", file=sys.stderr)
        return 1
    print(f"packed shell {actual['stamp']}: index {actual['index']}; source commit {actual['commit']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
