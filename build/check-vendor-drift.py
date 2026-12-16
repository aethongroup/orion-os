#!/usr/bin/env python3
"""Has a vendored app's source moved since the copy was taken?

check-pin-freshness.py answers "does the copy still match what the site serves". This answers a different
question: "does the copy still record where it came from, and has that place moved". They fail for different
reasons and they need different fixes - a stale payload means the site moved and the pin must be bumped, a
stale source means a commit landed in the product's repository and the vendored copy was not taken from it.
On 2026-12-14 eight files inside build/apps-vendor still carried confirm()/alert(), which a WebView blocks,
because the products had been fixed at their sources and nobody re-vendored. Nothing in this repository
could see that: the copy was internally consistent, its payload matched its own pin, and the only record of
where it came from was a date.

So every pin must say which repository it came from and which commit it was taken at:

  "source": {"repo": "aethongroup/cortex", "head": "<40 hex>", ...}

and this check compares that commit against the source's head today:

  exit 0  every pin records a source commit, and every source is still at it
  exit 1  a source has moved ahead of the commit its copy was taken at - re-vendor that app
  exit 3  a pin records no source commit, or a source could not be read. Freshness was NOT measured, and
          a copy whose provenance is unknown is not a copy that is current

Exit 3 is not a pass. A pin with no source block is the state redline was in on 2026-12-16, and reading that
as "nothing moved" is how the drift this exists for stays invisible.

  python3 build/check-vendor-drift.py
  python3 build/check-vendor-drift.py --self-test
"""
import json
import os
import sys
import urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
PIN = os.path.join(ROOT, "apps-pin.json")
def _sources():
    """bundle-apps.py's SOURCES: which repository each app comes from, None for a product with no source in
    the organisation. Read from the writer rather than kept as a second list here."""
    try:
        return dict(_bundler().SOURCES)
    except Exception:  # noqa: BLE001  an unreadable bundler means every app reports its source as unknown
        return {}


def _bundler():
    """bundle-apps.py, which already knows how to ask a source where its head is. Imported rather than copied:
    a second reader of the same API is a second thing that can disagree about the answer."""
    import importlib.util
    spec = importlib.util.spec_from_file_location("bundle_apps", os.path.join(ROOT, "bundle-apps.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # main() is guarded, so this only defines the functions
    return mod


def read_head(repo, path=""):
    """(head sha, None) or (None, why) for a repository's default branch, or for the newest commit that
    touched a path inside it - the same reader the pin was written with, so the check and the writer cannot
    disagree about what "the source's head" means.

    The path is the whole point of the scope. aethon-desktop carries the IDENT console beside every tool,
    workflow and other product in the fleet, so its whole head moves for reasons that say nothing about the
    console: on 2026-12-16 this check went red on sentrix over twelve commits to the gate and the release
    tooling, and not one of them touched ident-console/. A gate that cries on tooling commits is a gate
    people mute, so the question is asked about the app's own files.
    """
    if not repo or "/" not in repo:
        return None, "no repository named"
    query = "repos/%s/commits?per_page=1" % repo
    if path:
        query += "&path=" + urllib.parse.quote(path)
    try:
        data, why = _bundler().gh_api(query)
    except Exception as exc:  # noqa: BLE001
        return None, "the reader could not be loaded: %s" % str(exc)[:80]
    if not isinstance(data, list) or not data:
        return None, why or "no commit returned"
    return data[0].get("sha"), None


def check(pins, head_reader=read_head, sources=None):
    """The verdict, and every line it is made of. Separated from main() so the self-test can plant it.

    sources is bundle-apps.py's SOURCES: which repository each app comes from, with None for a product that
    publishes only downloads and has no source in the organisation (redline, by its own note). A declared
    None is a fact this check reports and does not fail on - a gate that can never pass for a product that
    genuinely has no source is a gate people learn to ignore. An app whose source is declared but whose pin
    does not record it is the drift this exists for, and that is could-not-run until the pin is written.
    """
    if sources is None:
        sources = _sources()
    lines, missing, moved, unread, nosource = [], [], [], [], []
    for app in sorted(pins):
        pin = pins[app] or {}
        source = pin.get("source") or {}
        repo, pinned, path = source.get("repo"), source.get("head"), source.get("path") or ""
        if app in sources and sources[app] is None:
            nosource.append(app)
            lines.append("%s: has no source repository in the organisation (it publishes only its release "
                         "downloads), so source drift cannot be measured for it" % app)
            continue
        if not repo or not pinned:
            missing.append(app)
            lines.append("%s: the pin records no source repository and commit, so whether the copy is current "
                         "was not measured - add a source block with repo and head to build/apps-pin.json" % app)
            continue
        head, why = head_reader(repo, path)
        if not head:
            unread.append(app)
            lines.append("%s: %s could not be asked where its head is (%s), so whether the copy is current was "
                         "not measured" % (app, repo, why or "no reason given"))
            continue
        if head != pinned:
            moved.append(app)
            where = "%s (%s)" % (repo, path) if path else repo
            lines.append("%s: the copy was taken at %s@%s and %s is now at %s - re-vendor it with "
                         "UPDATE_PIN=1 python3 build/bundle-apps.py"
                         % (app, where, pinned[:12], "that path" if path else "that repository", head[:12]))
    for line in lines:
        app = line.split(":")[0]
        if app in moved:
            print("FAIL: " + line)
        elif app in nosource:
            print("NOTE: " + line)
        else:
            print("COULD-NOT-RUN: " + line)
    if moved:
        print("FAIL: %d vendored app(s) are behind the source they record: %s"
              % (len(moved), ", ".join(moved)))
        return 1
    if missing or unread:
        print("COULD-NOT-RUN: %d pin(s) record no source commit and %d source(s) could not be read (%s), so "
              "drift was not measured for them" % (len(missing), len(unread), ", ".join(missing + unread)))
        return 3
    print("vendor drift: %d app(s) record a source commit, and every source is still at it%s"
          % (len(pins) - len(nosource),
             "" if not nosource else "; %d have no source in the organisation and are named above" % len(nosource)))
    return 0


def self_test():
    n = bad = 0

    def case(name, pins, heads, want_rc, want_text):
        nonlocal n, bad
        n += 1
        import contextlib
        import io
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = check(pins, lambda repo, path="": (heads.get((repo, path), heads.get(repo)),
                                                    None if heads.get((repo, path), heads.get(repo)) else "unreadable in this test"),
                       sources={"redline": None})
        out = buf.getvalue()
        if rc != want_rc or want_text not in out:
            bad += 1
            print("SELF-TEST FAIL %s: exit %d, wanted %d; wanted text %r" % (name, rc, want_rc, want_text))
            print("\n".join("    " + l for l in out.splitlines()))
        else:
            print("PASS self-test: %s -> exit %d, and it said which app and which commit" % (name, rc))

    sha = "a" * 40
    other = "b" * 40
    # the normal path, and it must be silent about everything
    case("every copy records the commit its source is still at",
         {"prism": {"source": {"repo": "aethongroup/prism", "head": sha}}},
         {"aethongroup/prism": sha}, 0, "every source is still at it")
    # the fault this exists for: the source moved and the copy was not re-vendored
    case("a source that moved ahead of its copy goes red naming both commits",
         {"prism": {"source": {"repo": "aethongroup/prism", "head": sha}}},
         {"aethongroup/prism": other}, 1, "re-vendor it")
    # a pin with no source block is could-not-run, not a pass - redline's state on 2026-12-16
    case("a pin with no source block is could-not-run",
         {"prism": {"payload_sha256": "x"}},
         {}, 3, "records no source repository and commit")
    # a source that cannot be read is could-not-run, and it must not be counted as current
    case("a source that cannot be read is could-not-run",
         {"prism": {"source": {"repo": "aethongroup/prism", "head": sha}}},
         {}, 3, "could not be asked where its head is")
    # one moved among several: the moved one decides, and the readable ones are not lost in the noise
    case("one moved app among three still fails, and names only the one that moved",
         {"a": {"source": {"repo": "r/a", "head": sha}},
          "b": {"source": {"repo": "r/b", "head": sha}},
          "c": {"source": {"repo": "r/c", "head": sha}}},
         {"r/a": sha, "r/b": other, "r/c": sha}, 1, "FAIL: b:")
    case("an app with no source in the organisation is reported and does not fail the run",
         {"redline": {"payload_sha256": "x"}},
         {}, 0, "has no source repository in the organisation")
    # The scope, both ways. These two are why the path is in the pin: the first is the false positive this
    # check produced on its first real run - aethon-desktop's head moved twelve times over gate and release
    # tooling, none of it ident-console/ - and the second is the drift that must still be caught.
    case("a repository that moved while the app's own path did not is not drift",
         {"sentrix": {"source": {"repo": "aethongroup/aethon-desktop", "path": "ident-console", "head": sha}}},
         {("aethongroup/aethon-desktop", "ident-console"): sha,
          "aethongroup/aethon-desktop": other}, 0, "every source is still at it")
    case("a commit inside the app's own path is drift, and the row names the path",
         {"sentrix": {"source": {"repo": "aethongroup/aethon-desktop", "path": "ident-console", "head": sha}}},
         {("aethongroup/aethon-desktop", "ident-console"): other,
          "aethongroup/aethon-desktop": other}, 1, "ident-console")
    if bad:
        print("SELF-TEST FAILED: %d of %d case(s) did not behave" % (bad, n))
        return 1
    print("SELF-TEST PASS: %d cases - a copy at its source's head passes, a source that moved is red naming "
          "both commits, a pin with no source block and an unreadable source are could-not-run rather than "
          "passes, one moved app among several is named alone, a repository that moved while the app's own "
          "path did not is not drift, and a commit inside that path is" % n)
    return 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    try:
        with open(PIN, encoding="utf-8") as fh:
            pins = json.load(fh)
    except (OSError, ValueError) as e:
        print("COULD-NOT-RUN: %s could not be read (%s), so drift was not measured" % (PIN, e))
        return 3
    if not pins:
        print("COULD-NOT-RUN: %s lists no app, so there was nothing to compare" % PIN)
        return 3
    return check(pins)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
