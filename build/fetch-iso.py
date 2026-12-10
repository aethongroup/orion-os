#!/usr/bin/env python3
"""Put an ISO from an earlier run into output/, so a stage run does not rebuild it.

A stage run exists so a red can be diagnosed without paying for the whole pipeline.
Rebuilding the same ISO to measure one stage is 14 minutes and a second copy of the
same bytes; this takes the artifact the earlier run already kept and verifies it
against the SHA256SUMS.txt that travelled with it.

usage: fetch-iso.py <run-id> [output-dir]
"""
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
    os.makedirs(out, exist_ok=True)
    # The download URL redirects to blob storage that carries its own signed token, and a
    # bearer header sent along to that host is what answers 401 "Server failed to
    # authenticate the request" - which is how run 48479405756's Build ISO step died
    # without ever touching the ISO. curl drops the Authorization header when a redirect
    # crosses to another host, which is exactly the behaviour this needs.
    archive = os.path.join(out, "iso-artifact.zip")
    rc = subprocess.run(
        ["curl", "-sSL", "--fail", "-H", "Authorization: Bearer %s" % token,
         "-H", "Accept: application/vnd.github+json", "-o", archive,
         art["archive_download_url"]],
        capture_output=True, text=True)
    if rc.returncode != 0:
        print("ERROR: downloading the artifact failed: %s" % (rc.stderr.strip()[:400] or "curl rc %d" % rc.returncode),
              file=sys.stderr)
        return 1
    with zipfile.ZipFile(archive) as z:
        z.extractall(out)
    os.unlink(archive)
    iso_path = os.path.join(out, "orion-os-0.9-amd64.iso")
    if not os.path.isfile(iso_path):
        print("ERROR: the artifact did not contain orion-os-0.9-amd64.iso", file=sys.stderr)
        return 1
    # sha256sum -c runs with the output directory as its working directory, so the
    # checksum file is named relative to it. Passing the joined path as well made it look
    # for output/output/SHA256SUMS.txt and run 48482692585 died on the file it had just
    # unpacked.
    sums = "SHA256SUMS.txt"
    if os.path.isfile(os.path.join(out, sums)):
        rc = subprocess.run(["sha256sum", "-c", sums], cwd=out,
                            capture_output=True, text=True)
        print(rc.stdout.strip() or rc.stderr.strip())
        if rc.returncode != 0:
            print("ERROR: the ISO does not match the checksums that travelled with it",
                  file=sys.stderr)
            return 1
    else:
        # The build always uploads the sums with the ISO. Without them this is a 2.5 GB
        # file nobody checked, and a stage run that measures a wrong image is worse than
        # one that does not run.
        print("ERROR: the artifact carried no SHA256SUMS.txt, so this copy cannot be "
              "verified against the one that was built", file=sys.stderr)
        return 1
    print("ISO in place: %s (%d bytes)" % (iso_path, os.path.getsize(iso_path)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
