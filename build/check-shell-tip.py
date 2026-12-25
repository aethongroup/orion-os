#!/usr/bin/env python3
"""The image builds from the shell it was pinned to, and says so.

The image ships a copy of the shell. On 2026-12-09 the tree carried orion-web-v326 while
the live shell was v338, twelve builds behind, and nothing said so; the first fix was to
compare the tree against the live site, which then refused three builds in a row because
the shell owner was deploying every few minutes (v341 to v347 inside one re-vendor). A
three-minute gate against a moving tip races a deploy pipeline it cannot win.

So the shell is pinned at dispatch. fetch-shell.py records the build it fetched in
SHELL-PROVENANCE.json, and that record is the pin. This gate then checks two different
things, and only one of them can fail the build:

  FAIL  the tree does not match its own pin: version.json says one build, the provenance
        another, or index.html is not the file the provenance hashed. That is a real
        fault - the image would ship a shell it cannot name.
  FAIL  the pin is no longer the newest shell. This used to be a NOTE, on the reasoning that
        an ISO is a released object rather than a mirror of main. Build 181 showed the cost of
        that: the note was printed at minute three and ignored, and forty minutes later the
        image carried a shell sixteen generations old, so every frame of it was of the wrong
        shell. A build that means to ship the pinned generation says so with --allow-behind.

An authority that cannot be read is still a refusal, not a shrug: unmeasured is the state
that let a stale shell ship in the first place. --allow-unknown is the named override for
a build that must run with no network, and it prints what it skipped.

  python3 build/check-shell-tip.py [--repo OWNER/NAME] [--site URL] [--token T]

Exit 1 on a positive mismatch, and exit 1 when neither authority can be read: unmeasured
is the state that let a stale shell ship, so it stops the build instead of passing it. A
build that must run while the network is down says so out loud, with --allow-unknown, and
that prints exactly what it skipped.
"""
import argparse
import json
import os
import re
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
    ap.add_argument("--allow-behind", action="store_true",
                    help="ship the pinned shell even though the site carries a newer one: the "
                         "deliberate 'this ISO carries the pinned generation' build")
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
    print("shell pin: %s (commit %s, fetched %s)"
          % (vendored, commit, prov.get("fetched_at") or "unrecorded"))

    # The pin is only worth anything if the tree is the tree it describes. This half needs
    # no network and it is the half that can stop a build.
    shell = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
    try:
        with open(os.path.join(shell, "version.json")) as fh:
            tree_build = json.load(fh).get("build")
    except Exception as exc:
        print("SHELL PIN BROKEN: cannot read the vendored version.json: %s" % exc)
        return 1
    want_sha = (prov.get("files") or {}).get("index.html", {}).get("sha256")
    got_sha = None
    if want_sha:
        import hashlib
        try:
            got_sha = hashlib.sha256(open(os.path.join(shell, "index.html"), "rb").read()).hexdigest()
        except OSError as exc:
            print("SHELL PIN BROKEN: cannot read the vendored index.html: %s" % exc)
            return 1
    if tree_build != vendored:
        print("SHELL PIN BROKEN: the provenance says %s, the vendored version.json says %s"
              % (vendored, tree_build))
        print("  the image would ship a shell it cannot name. Re-run build/fetch-shell.py.")
        return 1
    if want_sha and got_sha != want_sha:
        print("SHELL PIN BROKEN: index.html is %s, the provenance recorded %s"
              % (got_sha[:16], want_sha[:16]))
        print("  something edited the shell tree instead of re-fetching it.")
        return 1
    print("shell pin: the tree is the shell it was pinned to (index.html %s)"
          % ((want_sha or "unrecorded")[:16]))

    # The page's own stamp, against the record. The page, version.json and the provenance are
    # three statements about one generation, and until now only two of the three pairs were
    # compared. Build 181 carried a page stamped orion-web-v527 and a record that said
    # orion-web-v473, and this gate passed it - the frames it produced were of a generation
    # nobody had asked for, and no line anywhere said the two disagreed.
    try:
        page = open(os.path.join(shell, "index.html"), encoding="utf-8", errors="replace").read(400000)
    except OSError as exc:
        print("SHELL PIN BROKEN: cannot read the vendored index.html: %s" % exc)
        return 1
    m = re.search(r'<meta name="stamp" content="([^"]+)"', page)
    page_stamp = m.group(1) if m else ""
    rec_stamp = prov.get("page_stamp") or ""
    if not page_stamp:
        print("SHELL PIN BROKEN: the vendored page carries no stamp, so the image cannot name "
              "the generation it ships")
        return 1
    if rec_stamp and page_stamp != rec_stamp:
        print("SHELL PIN BROKEN: the page is stamped %s, the provenance recorded %s."
              % (page_stamp, rec_stamp))
        print("  The tree carries a page from one generation and a record from another. "
              "Re-run build/fetch-shell.py; do not hand-edit the shell tree.")
        return 1
    if not rec_stamp:
        print("SHELL PIN: the provenance carries no page stamp (recorded before this check "
              "existed), so the page's %s is unverified against it. Re-fetch to record it."
              % page_stamp)
    else:
        print("shell pin: the page says %s and the provenance agrees" % page_stamp)

    # What ships is the gate; what the repository holds is a warning.
    #
    # The tree's vendored shell has to match the DEPLOYED shell, because that is the only
    # shell a user can have. A commit on the shell repository that no deploy has taken is
    # not shippable, and blocking an ISO build on it makes this product wait for another
    # lane's deploy - which is what happened on 2026-12-13: the tree carried the deployed
    # e1a8f84b12bb, orion-web@main had moved to 39ce87d7c923, and every build refused for
    # a commit nobody could install. Repository drift is printed, named, and never blocks.
    moved = []
    moved_ids = []
    tried = []
    for name, fn in (("deployment", lambda: build_at_site(a.site)),
                     ("repository", lambda: build_at_repo_tip(repo, a.token))):
        try:
            build, where = fn()
        except Exception as exc:
            tried.append("%s: %s" % (name, str(exc)[:120]))
            continue
        if not build:
            tried.append("%s: no build id in %s" % (name, where))
            continue
        if build != vendored:
            if name == "repository":
                # Drift on the repository is information, not a verdict: nothing a user can
                # install has changed until the deploy happens, and the deploy is what the
                # check above measures. Say it, do not act on it.
                print("NOTE the shell repository has moved on: %s says %s, this image carries %s "
                      "(%s). That is not shippable until a deploy takes it, so it does not block "
                      "this build." % (name, build, vendored, where))
                continue
            moved.append("%s says %s" % (name, build))
            moved_ids.append(build)
            print("NOTE the deployed shell has moved on: the %s says %s, this image carries %s (%s)"
                  % (name, build, vendored, where))
            continue
        print("shell pin: the %s still says %s, which is what this tree carries (%s)"
              % (name, build, where))
        if name == "deployment":
            # The gate has passed. Name any repository drift anyway, because a deploy that
            # has not happened yet is worth knowing about - it is just not worth stopping a
            # build over.
            try:
                tip, tip_where = build_at_repo_tip(repo, a.token)
                if tip and tip != vendored:
                    print("NOTE the shell repository has moved on: %s says %s, this image carries "
                          "%s (%s). Not shippable until a deploy takes it; it does not block this "
                          "build." % ("repository", tip, vendored, tip_where))
            except Exception as exc:
                print("NOTE the shell repository could not be read (%s), so whether it has moved "
                      "on is unknown here" % str(exc)[:100])
        return 0
    if moved:
        # A stale pin used to be a note. On 2026-12-13 build 181 printed exactly these lines at
        # minute three and then spent forty minutes building, booting and installing an image
        # carrying orion-web-v473 - two days and sixteen generations behind the shell that had
        # just been pushed - and the frames it produced were of a shell nobody wanted. The
        # information was there and nothing acted on it. A build that starts with the wrong
        # shell stops in its first minute now, unless the dispatch says out loud that the pinned
        # shell is the one it means to ship.
        if a.allow_behind:
            print("shell pin ok (behind, on purpose): building the pinned %s; the shell has since "
                  "moved on (%s). --allow-behind was given, so this build ships the pinned shell "
                  "and says so here." % (vendored, "; ".join(moved)))
            return 0
        # ONE LINE SAYS WHICH OF THE TWO STAMPS IS THE BLOCKER. The refusal used to print two NOTEs
        # (deployment ahead, repository ahead) and then a verdict that named neither, so a reader had to
        # work out from the order of the lines which one had killed the build - and the repository line
        # says in its own words that it does not block. The verdict names the deployment now, and says
        # the other one is information.
        print("SHELL PIN BEHIND: the DEPLOYED shell is %s and this tree carries %s. That deployment is what "
              "blocks this build; the shell repository having moved on does not, and is printed above only so "
              "the two are not confused." % (", ".join(moved_ids), vendored))
        print("  The image would ship a shell older than the one a user gets from the site, which "
              "is how build 181 photographed a generation nobody wanted.")
        print("  Re-vendor first:  python3 build/fetch-shell.py && commit the shell tree.")
        # A refusal a person can act on in one line is not a blocker. This one named the fix and
        # stopped there, which left the reader to discover that the fix runs by itself.
        print("  Normally nobody runs that by hand: the re-vendor job runs every three hours and on "
              "the shell lane's deploy (.github/workflows/revendor-shell.yml). Wait a few minutes and "
              "dispatch this build again, or run the re-vendor now:  gh workflow run revendor-shell.yml")
        print("  A build that means to ship this pinned shell says so with --allow-behind.")
        return 1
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
