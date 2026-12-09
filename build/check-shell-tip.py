#!/usr/bin/env python3
"""Refuse to build an ISO whose vendored shell is not the shell that is current.

The image ships a copy of the shell, so the copy goes stale the moment the shell
moves. That is exactly what happened on 2026-12-09: the tree carried orion-web-v326
while the live shell was v338, twelve builds behind, and nothing said so.

This asks two authorities in order:

  1. the shell's source repository (aethongroup/orion-web), at the tip of its default
     branch, reading version.json there;
  2. the deployed shell, reading its own version.json.

The first is what Main named as the authority. The second is what the ISO can actually
be fetched from, and it is public, so it answers even where the repository cannot be
read from CI. Whichever answered is printed with the verdict.

  python3 build/check-shell-tip.py [--repo OWNER/NAME] [--site URL] [--token T]

Exit 1 on a positive mismatch, and exit 1 when neither authority can be read: unmeasured
is the state that let a stale shell ship, so it stops the build instead of passing it. A
build that must run while the network is down says so out loud, with --allow-unknown, and
that prints exactly what it skipped.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PROV = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell/SHELL-PROVENANCE.json")


def get(url, token="", raw=False):
    req = urllib.request.Request(url, headers={"User-Agent": "orion-os-build/1.0"})
    if raw:
        # The contents API answers with a JSON envelope around the file; this asks for
        # the file itself, so the body is version.json and not a description of it.
        req.add_header("Accept", "application/vnd.github.raw")
    if token:
        req.add_header("Authorization", "token %s" % token)
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read()


def build_at_repo_tip(repo, token):
    """The build id in version.json at the tip of the repository's default branch."""
    meta = json.loads(get("https://api.github.com/repos/%s" % repo, token).decode())
    branch = meta.get("default_branch") or "main"
    raw = get("https://api.github.com/repos/%s/contents/version.json?ref=%s" % (repo, branch),
              token, raw=True).decode()
    return json.loads(raw).get("build"), "%s@%s" % (repo, branch)


def build_at_site(site):
    raw = get(site.rstrip("/") + "/version.json").decode()
    return json.loads(raw).get("build"), site.rstrip("/") + "/version.json"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=None)
    ap.add_argument("--site", default="https://orion-2t5.pages.dev")
    ap.add_argument("--token", default=os.environ.get("SHELL_TOKEN")
                    or os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "")
    # Named, deliberate, and it says what it skipped. There is no quiet version of this.
    ap.add_argument("--allow-unknown", action="store_true",
                    help="build even though neither authority could be read, printing what was skipped")
    a = ap.parse_args()

    try:
        prov = json.load(open(PROV))
    except Exception as exc:
        print("shell tip: cannot read the provenance next to the tree: %s" % exc)
        return 2
    vendored = prov.get("build") or "unknown"
    repo = a.repo or prov.get("repo") or "aethongroup/orion-web"
    commit = prov.get("commit") or "unrecorded"
    print("shell tip: vendored %s (commit %s, fetched %s)"
          % (vendored, commit, prov.get("fetched_at") or "unrecorded"))

    tried = []
    for name, fn in (("repository", lambda: build_at_repo_tip(repo, a.token)),
                     ("deployment", lambda: build_at_site(a.site))):
        try:
            build, where = fn()
        except Exception as exc:
            tried.append("%s: %s" % (name, str(exc)[:120]))
            continue
        if not build:
            tried.append("%s: no build id in %s" % (name, where))
            continue
        if build != vendored:
            print("SHELL IS STALE: the %s says %s, this tree carries %s" % (name, build, vendored))
            print("  re-fetch it before building: python3 build/fetch-shell.py --commit <tip>")
            print("  (recorded source: %s)" % where)
            return 1
        print("shell tip: the %s says %s, which is what this tree carries (%s)"
              % (name, build, where))
        return 0
    print("SHELL UNMEASURED: neither authority could be read, so nothing checked whether "
          "the vendored %s is current" % vendored)
    for line in tried:
        print("  " + line)
    if a.allow_unknown:
        print("  building anyway: --allow-unknown was given on purpose, and this line records "
              "that the shell was not checked")
        return 0
    print("  refusing to build. Re-run with --allow-unknown only if the network is the reason,")
    print("  and say so when you report the build.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
