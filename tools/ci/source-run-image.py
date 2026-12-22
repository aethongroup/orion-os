#!/usr/bin/env python3
"""Say whether the run a proof borrowed its disc from staged the Android runtime.

build-iso.yml's android_image input defaults to false, and its own description says the input is
"for a proof run only". So an ordinary ISO build publishes a disc with no Android in it, and a
proof that boots that disc measures nothing: run 50933423318 built one, run 50980558579 fetched
and booted it, and the twelve minutes after QEMU started produced eight rows that all read as app
failures - no system images, no container, no install, no window.

The source run's own inputs answer the question without booting anything, and this prints the
answer for the workflow to record beside the disc:

  1        the run was dispatched with android_image on
  0        the run was dispatched with android_image off
  unknown  the answer could not be read, so nobody may claim the disc carries the runtime

It never fails. An unreadable answer is "unknown", because a proof that refuses to start on a
network error would be a proof that reports the network as a defect in the disc.
"""
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://api.github.com"


def read_inputs(run_id, token, repo):
    request = urllib.request.Request(
        "%s/repos/%s/actions/runs/%s" % (API, repo, run_id),
        headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response).get("inputs")


def truth(value):
    """The input as GitHub reports it: a boolean, or the string a dispatch sent."""
    if value is True or (isinstance(value, str) and value.strip().lower() in ("true", "1", "yes")):
        return "1"
    if value is False or (isinstance(value, str) and value.strip().lower() in ("false", "0", "no")):
        return "0"
    return None


def main(argv):
    if len(argv) != 2:
        print("unknown")
        return 0
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""
    repo = os.environ.get("GITHUB_REPOSITORY") or ""
    if not token or not repo:
        # No token is not "the disc has no runtime": it is a question this job cannot answer.
        print("unknown")
        return 0
    try:
        inputs = read_inputs(argv[1], token, repo)
    except (urllib.error.URLError, ValueError, OSError) as error:
        print("unknown")
        sys.stderr.write("source-run-image: could not read run %s's inputs (%s)\n" % (argv[1], error))
        return 0
    if not isinstance(inputs, dict):
        # A run that was not dispatched with inputs at all says nothing about android_image.
        print("unknown")
        return 0
    answer = truth(inputs.get("android_image"))
    print(answer or "unknown")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
