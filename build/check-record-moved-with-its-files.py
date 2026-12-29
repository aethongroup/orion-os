#!/usr/bin/env python3
"""A COMMIT THAT CHANGES A FILE A RECORD NAMES MUST MOVE THE RECORD IN THE SAME COMMIT.

SHELL-PROVENANCE.json names 1,746 files with a sha256 each. On 2026-12-29 commit e7563f9 re-serialised
lang/ar.json - 1,329 keys, not one string changed, 86,668 bytes became 95,346 - and the record stayed where it
was. Nothing said so until a build refused on it, twice, in two different workflows, and the refusal printed a
basename that three files share.

This is a DIFF check and it has to be one. On the tree the pair disagrees from the moment the file changes until
the record moves, which is a legitimate state while a change is in flight. What is never legitimate is a COMMIT
that moves one without the other: that is a record which no longer describes the tree it is committed with, and
every later reader - a build, a person, the next agent - inherits the disagreement without the reason.

  check-record-moved-with-its-files.py --range <base>..<head>
  check-record-moved-with-its-files.py --commit <sha>          # sha^..sha
  check-record-moved-with-its-files.py --self-test             # two fixtures, both colours

Exit: 0 every commit in the range moved its records with its files, 1 a commit did not (named), 3 nothing was
measured (no git, an unreadable sha, a record that cannot be parsed).
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Each record, and the directory its keys are relative to. A record is added here when it starts pinning bytes;
# the check is worth nothing for a record nobody listed, so the list is the whole of what this protects.
RECORDS = [
    ("build/live/includes.chroot/usr/share/orion/shell/SHELL-PROVENANCE.json",
     "build/live/includes.chroot/usr/share/orion/shell"),
]


def git(*args, cwd=None):
    return subprocess.run(["git"] + list(args), cwd=cwd or ROOT, capture_output=True, text=True)


def changed_between(base, head, cwd=None):
    r = git("diff", "--name-only", base, head, cwd=cwd)
    if r.returncode != 0:
        raise SystemExit(3)
    return {ln.strip() for ln in r.stdout.splitlines() if ln.strip()}


def record_files(record_path, head, cwd=None):
    r = git("show", "%s:%s" % (head, record_path), cwd=cwd)
    if r.returncode != 0:
        raise SystemExit(3)
    doc = json.loads(r.stdout)
    return (doc.get("files") or {})


def check(base, head, cwd=None, records=None, say=print):
    records = records if records is not None else RECORDS
    changed = changed_between(base, head, cwd=cwd)
    bad = []
    for record_path, root in records:
        if record_path in changed:
            # The record moved in this commit. What it says about the files is the record's own business, and
            # the tree check is what reads it; this check is only about the pair moving together.
            continue
        files = record_files(record_path, head, cwd=cwd)
        moved = sorted(os.path.join(root, name) for name in files if os.path.join(root, name) in changed)
        for path in moved:
            bad.append("%s records %s and commit %s changed the file without moving the record"
                       % (record_path, path, head[:12]))
    return bad


def self_test():
    """Two fixtures, because a guard nobody has watched fail is a guard nobody knows the colour of."""
    with tempfile.TemporaryDirectory(prefix="record-moved-") as td:
        def run(*a, **kw):
            r = subprocess.run(a, cwd=td, capture_output=True, text=True)
            if r.returncode != 0:
                raise RuntimeError("%s failed: %s" % (" ".join(a), r.stderr))
            return r
        run("git", "init", "-q", "-b", "main", ".")
        run("git", "config", "user.email", "t@example.invalid")
        run("git", "config", "user.name", "t")
        os.makedirs(os.path.join(td, "build/live/x"), exist_ok=True)
        rec = "build/live/x/RECORD.json"
        path = "build/live/x/pack.json"
        with open(os.path.join(td, path), "w") as fh:
            fh.write('{"a":"1"}\n')
        with open(os.path.join(td, rec), "w") as fh:
            json.dump({"files": {"pack.json": {"sha256": "0" * 64}}}, fh)
        run("git", "add", "-A")
        run("git", "commit", "-qm", "one")
        base = run("git", "rev-parse", "HEAD").stdout.strip()

        # Fixture 1: the file and its record move together. Must pass.
        with open(os.path.join(td, path), "w") as fh:
            fh.write('{\n "a": "1"\n}\n')
        with open(os.path.join(td, rec), "w") as fh:
            json.dump({"files": {"pack.json": {"sha256": "1" * 64}}}, fh)
        run("git", "add", "-A")
        run("git", "commit", "-qm", "both")
        both = run("git", "rev-parse", "HEAD").stdout.strip()
        recs = [(rec, "build/live/x")]
        if check(base, both, cwd=td, records=recs, say=lambda *_: None):
            print("SELF-TEST FAILED: a commit that moved the record with its file was reported as a violation")
            return 1

        # Fixture 2: the file moves alone. Must fail, and name the record, the path and the commit.
        with open(os.path.join(td, path), "w") as fh:
            fh.write('{\n "a": "2"\n}\n')
        run("git", "add", "-A")
        run("git", "commit", "-qm", "file only")
        only = run("git", "rev-parse", "HEAD").stdout.strip()
        bad = check(both, only, cwd=td, records=recs, say=lambda *_: None)
        if len(bad) != 1 or rec not in bad[0] or path not in bad[0] or only[:12] not in bad[0]:
            print("SELF-TEST FAILED: a commit that changed the file without the record was not named correctly")
            print("  got: %r" % (bad,))
            return 1

        # Fixture 3: the record moves alone, which is a record naming bytes nothing changed. Allowed here: a
        # re-record after a writer change looks exactly like this, and the tree check is what proves the pair.
        with open(os.path.join(td, rec), "w") as fh:
            json.dump({"files": {"pack.json": {"sha256": "3" * 64}}}, fh)
        run("git", "add", "-A")
        run("git", "commit", "-qm", "record only")
        rec_only = run("git", "rev-parse", "HEAD").stdout.strip()
        if check(only, rec_only, cwd=td, records=recs, say=lambda *_: None):
            print("SELF-TEST FAILED: a commit that moved only the record was reported as a violation")
            return 1

    print("SELF-TEST OK: both colours, and the record-only case is allowed")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--range", dest="rng")
    ap.add_argument("--commit")
    ap.add_argument("--self-test", action="store_true")
    a = ap.parse_args()
    if a.self_test:
        return self_test()
    if a.rng:
        base, _, head = a.rng.partition("..")
        if not base or not head:
            print("COULD-NOT-MEASURE: --range needs <base>..<head>", file=sys.stderr)
            return 3
    elif a.commit:
        base, head = a.commit + "^", a.commit
    else:
        base, head = "HEAD^", "HEAD"
    try:
        bad = check(base, head)
    except SystemExit:
        print("COULD-NOT-MEASURE: git could not answer for %s..%s, so nothing was measured" % (base, head),
              file=sys.stderr)
        return 3
    except json.JSONDecodeError as e:
        print("COULD-NOT-MEASURE: a record could not be parsed (%s), so nothing was measured" % e, file=sys.stderr)
        return 3
    if bad:
        for b in bad:
            print("FAIL: " + b)
        return 1
    print("ok: every commit in %s..%s moved each record with the files it names" % (base[:12], head[:12]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
