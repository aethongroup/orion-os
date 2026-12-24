#!/usr/bin/env python3
"""Put an ISO from an earlier run into output/, so a stage run does not rebuild it.

A stage run exists so a red can be diagnosed without paying for the whole pipeline.
Rebuilding the same ISO to measure one stage is 14 minutes and a second copy of the
same bytes; this takes the artifact the earlier run already kept and verifies it
against the SHA256SUMS.txt that travelled with it.

usage: fetch-iso.py <run-id> [output-dir]
"""
import hashlib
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
    # The artifact name carries the product and the version, derived from brand.env by
    # build/iso-name.sh, so it is read from there rather than spelled here. Runs from before the
    # rename to ORBIT kept the artifact as orion-iso-<run>-<sha>, and borrowing one of those is
    # still allowed: a proof of an older disc is a legitimate thing to want.
    here = os.path.dirname(os.path.abspath(__file__))
    stem = ""
    try:
        stem = subprocess.run(["sh", os.path.join(here, "iso-name.sh")], capture_output=True,
                              text=True, timeout=60).stdout.strip().replace("-amd64.iso", "")
    except Exception:
        stem = ""
    # Only the ISO artifact carries these: "orion-os-" was tried and matched
    # orion-os-install-proof and orion-os-evidence, which are not discs.
    prefixes = [p for p in (stem, "orion-iso-") if p]
    # And the split step keeps a second artifact whose name begins with the same stem,
    # <stem>-<run>-<sha>-parts, created a minute AFTER the disc. Picking the newest by id therefore
    # chose the parts zip: a proof pointed at a run that had split its disc would have been handed
    # three parts to mount as one disc. Measured on run 51588337343, where the disc artifact is id
    # 17771233753 and the parts artifact 17771706316. A disc is the artifact that is not a part set.
    iso = [a for a in arts if any(a["name"].startswith(p) for p in prefixes)
           and not a["name"].endswith("-parts")]
    if not iso:
        print("ERROR: run %s has no %s artifact; it is kept only when the build reached the "
              "ISO step" % (run_id, " or ".join(prefixes)), file=sys.stderr)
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
    # The name is derived from brand.env by build/iso-name.sh, not typed here: the version lives
    # in one place. A run built before the rename to ORBIT carries the old prefix, and borrowing
    # its ISO is a normal thing to do - the photograph runs take an image another run built - so
    # the old name is accepted too, newest first.
    here = os.path.dirname(os.path.abspath(__file__))
    try:
        want = subprocess.run(["sh", os.path.join(here, "iso-name.sh")],
                              capture_output=True, text=True, check=True).stdout.strip()
    except (subprocess.CalledProcessError, OSError) as exc:
        print("ERROR: cannot read the version from brand.env: %s"
              % (getattr(exc, "stderr", "") or exc), file=sys.stderr)
        return 1
    names = [want, want.replace("orbit-os-", "orion-os-", 1)]
    iso_path = None
    for name in names:
        candidate = os.path.join(out, name)
        if os.path.isfile(candidate):
            iso_path = candidate
            break
    if iso_path is None:
        print("ERROR: the artifact contained neither %s" % " nor ".join(names), file=sys.stderr)
        return 1
    # The sums file in the artifact is written twice on the way out: build.sh writes it
    # from inside output/ as a bare name, and the "Inspect ISO" step overwrites it with
    # `sha256sum output/*.iso`, which carries the directory. So the entry is matched by
    # its file name and the hash is compared here, in Python, instead of handing
    # sha256sum -c a path shape that depends on which step wrote it last. That shape is
    # what failed run 48487065699: "output/orbit-os-0.9-amd64.iso: FAILED open or read".
    sums = os.path.join(out, "SHA256SUMS.txt")
    if not os.path.isfile(sums):
        print("ERROR: the artifact carried no SHA256SUMS.txt, so this copy cannot be "
              "verified against the one that was built", file=sys.stderr)
        return 1
    want = ""
    with open(sums) as fh:
        for line in fh:
            parts = line.split()
            if len(parts) == 2 and os.path.basename(parts[1].lstrip("*")) == os.path.basename(iso_path):
                want = parts[0].lower()
                break
    if not want:
        print("ERROR: SHA256SUMS.txt does not name %s" % os.path.basename(iso_path),
              file=sys.stderr)
        return 1
    h = hashlib.sha256()
    with open(iso_path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    got = h.hexdigest()
    if got != want:
        print("ERROR: the ISO does not match the checksum that travelled with it "
              "(artifact says %s, this copy is %s)" % (want, got), file=sys.stderr)
        return 1
    print("checksum ok: %s" % got)
    print("ISO in place: %s (%d bytes)" % (iso_path, os.path.getsize(iso_path)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
