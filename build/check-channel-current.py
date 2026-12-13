#!/usr/bin/env python3
"""Does the update channel name the build this image carries?

An ORION machine presses "Check now" and the shell fetches its own origin's version.json,
compares it with what it is running, and offers an update if the channel is newer. So the
channel is the thing every installed machine measures itself against.

On 2026-12-13 build 185 carried orion-web-v544 and the channel's manifest said
orion-web-v432 - two days and a hundred generations behind. The update path worked: it
answered, it verified, and it correctly told every real install there was nothing newer.
A path that fails is visible; a path that answers with a build nobody would want is not.

So this compares the two by their own names for themselves - the page's stamp against the
channel manifest's build - and refuses when they differ. Both are generation labels; the
commit hash in version.json is a different kind of value and is not compared with either.

Three verdicts, per build/GATES.md:
  0  measured, and the channel names this image's build
  1  measured, and it names something else - the release is incomplete without a channel
     that offers what it just published
  3  could not measure: no channel manifest, no stamp in the image, or an unreadable answer.
     Nothing is known about the channel from a 3, and a 3 is not a pass.

usage: python3 build/check-channel-current.py [--shell-dir DIR] [--channel URL]
"""

import argparse
import json
import os
import re
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_SHELL = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
DEFAULT_CHANNEL = "https://github.com/aethongroup/orion-os/releases/download/orion-channel"


def image_stamp(shell_dir):
    """What this image calls itself, from the page it ships."""
    page = os.path.join(shell_dir, "index.html")
    if not os.path.isfile(page):
        return None, "there is no shell at %s" % shell_dir
    try:
        with open(page, encoding="utf-8", errors="replace") as fh:
            head = fh.read(400000)
    except OSError as exc:
        return None, "cannot read %s (%s)" % (page, exc)
    m = re.search(r'<meta name="stamp" content="([^"]+)"', head)
    if not m:
        return None, "the shipped page carries no stamp, so the image cannot name its build"
    return m.group(1), None


def channel_manifest(base):
    url = base.rstrip("/") + "/manifest.json?t=%d" % int(__import__("time").time())
    req = urllib.request.Request(url, headers={"User-Agent": "orion-release-gate/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            body = r.read()
    except Exception as exc:                      # noqa: BLE001 - an unreadable channel is a non-answer
        return None, "the channel did not answer (%s)" % str(exc)[:160]
    try:
        return json.loads(body.decode("utf-8")), None
    except Exception as exc:                      # noqa: BLE001
        return None, "the channel's manifest is not JSON (%s)" % str(exc)[:120]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--shell-dir", default=DEFAULT_SHELL)
    ap.add_argument("--channel", default=DEFAULT_CHANNEL)
    ap.add_argument("--expect", help="compare against this build label instead of the image's")
    args = ap.parse_args()

    stamp, err = image_stamp(args.shell_dir)
    if err:
        print("CHANNEL UNMEASURED: %s - not a pass" % err, file=sys.stderr)
        return 3
    want = args.expect or stamp
    print("image:   %s (from %s)" % (want, os.path.join(args.shell_dir, "index.html")))

    manifest, err = channel_manifest(args.channel)
    if err:
        print("CHANNEL UNMEASURED: %s - not a pass" % err, file=sys.stderr)
        return 3
    have = str(manifest.get("build") or "")
    print("channel: %s (from %s)" % (have or "no build label", args.channel))
    if not have:
        print("CHANNEL UNMEASURED: the manifest carries no build label - not a pass",
              file=sys.stderr)
        return 3

    if have != want:
        print("")
        print("the channel does not offer what this image is: it names %s, the image carries %s."
              % (have, want))
        print("  A machine running %s would press Check now, be told there is nothing newer, and"
              % want)
        print("  stay on it. That is the update path working correctly on the wrong build.")
        print("  Republish the channel from this build: python3 build/make-channel.py --out DIR "
              "--version <v> --build %s --notes-from build/live/includes.chroot/usr/share/orion/"
              "shell/version.json --key <key>, then upload DIR to the orion-channel release."
              % want)
        return 1

    print("channel matches the image")
    return 0


if __name__ == "__main__":
    sys.exit(main())
