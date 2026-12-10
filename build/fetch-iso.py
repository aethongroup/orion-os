#!/usr/bin/env python3
"""Put an ISO from an earlier run into output/, so a stage run does not rebuild it.

A stage run exists so a red can be diagnosed without paying for the whole pipeline.
Rebuilding the same ISO to measure one stage is 14 minutes and a second copy of the
same bytes; this takes the artifact the earlier run already kept and verifies it
against the SHA256SUMS.txt that travelled with it.

usage: fetch-iso.py <run-id> [output-dir]
"""
import io
import json
import os
import subprocess
import sys
import urllib.request
import zipfile

API = "https://api.github.com"


def get(url, token, raw=False):
    req = urllib.request.Request(url, headers={
        "Authorization": "Bearer %s" % token,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    })
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read() if raw else json.loads(r.read().decode())


def main():
    run_id = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else "output"
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    repo = os.environ.get("GITHUB_REPOSITORY", "aethongroup/orion-os")
    if not token:
        print("ERROR: no GITHUB_TOKEN", file=sys.stderr)
        return 2
    arts = get("%s/repos/%s/actions/runs/%s/artifacts" % (API, repo, run_id), token)["artifacts"]
    iso = [a for a in arts if a["name"].startswith("orion-iso-")]
    if not iso:
        print("ERROR: run %s has no orion-iso- artifact; it is kept only when the build "
              "reached the ISO step" % run_id, file=sys.stderr)
        return 1
    art = sorted(iso, key=lambda a: a["id"])[-1]
    print("using artifact %s (%d bytes) from run %s" % (art["name"], art["size_in_bytes"], run_id))
    blob = get(art["archive_download_url"], token, raw=True)
    os.makedirs(out, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        z.extractall(out)
    iso_path = os.path.join(out, "orion-os-0.9-amd64.iso")
    if not os.path.isfile(iso_path):
        print("ERROR: the artifact did not contain orion-os-0.9-amd64.iso", file=sys.stderr)
        return 1
    sums = os.path.join(out, "SHA256SUMS.txt")
    if os.path.isfile(sums):
        rc = subprocess.run(["sha256sum", "-c", sums], cwd=out,
                            capture_output=True, text=True)
        print(rc.stdout.strip() or rc.stderr.strip())
        if rc.returncode != 0:
            print("ERROR: the ISO does not match the checksums that travelled with it",
                  file=sys.stderr)
            return 1
    print("ISO in place: %s (%d bytes)" % (iso_path, os.path.getsize(iso_path)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
