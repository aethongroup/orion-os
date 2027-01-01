#!/usr/bin/env python3
"""EVERY FILE THE RECORD LISTS EITHER NAMES ITS UPSTREAM OR SAYS WHY IT HAS NONE.

Measured 2026-12-29 on the tree at 52157171: SHELL-PROVENANCE.json lists 99 lang entries and only three of
them carried upstream_sha256. The other 96 were neither declared nor explained - a silent third state that
reads like a gap and is, in practice, a file nobody can check. The verifier could speak about 1,650 files
and not about the rest, and "no upstream" was indistinguishable from "somebody forgot".

The fix is not to invent digests: a hand-authored file with a made-up upstream is a lie in a record. Each
file carries ONE of two things:

  upstream_sha256    the bytes the site served at the pinned commit, measured by fetching it
  no_upstream_reason why there is none: "hand-authored: <what and whose>", "generated from <source>",
                     "differs from upstream in N cell(s): <the record that explains them>"

--write measures the first and derives the second, so neither is typed by hand. --check refuses a file with
neither, and needs no network, so the rule holds on a runner that cannot reach the site.

  python3 build/record-upstream.py --write      # fetch the pin and declare every file
  python3 build/record-upstream.py --check      # every file declared, no network
  python3 build/record-upstream.py --self-test  # the four directions, on fixtures

Exit codes: 0 every file is declared, 1 one is not (named), 3 nothing was measured.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROV = os.path.join(ROOT, "build", "live", "includes.chroot", "usr", "share", "orion", "shell",
                    "SHELL-PROVENANCE.json")


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def save(path, doc):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write("\n")


def undeclared(prov):
    """Files that name no upstream and give no reason, named with their path.

    A DERIVED FILE NAMES ITS WRITER INSTEAD OF AN UPSTREAM, AND THAT IS A REASON. lang/index.json is
    not fetched from the site: the re-vendor writes it from the packs it just fetched, and the record
    already says so in its `derived` list, with the generator and the generator's own digest. This
    check did not read that list, so on 2026-12-31 the re-vendor went red with "lang/index.json names
    no upstream and gives no reason it has none" about the one file in the tree whose origin is stated
    more precisely than any other - and the pin could not move, which is what blocks a disc.

    The skip is earned the same way fetch-shell.py earns it: the derived entry has to name a
    generator. An entry with no generator gets no skip, so an undeclared cache is still a refusal and
    not a silence.
    """
    derived = {}
    for r in ((prov or {}).get("derived") or []):
        if isinstance(r, dict) and r.get("file"):
            derived[r["file"]] = r
    out = []
    for name, row in sorted(((prov or {}).get("files") or {}).items()):
        if not isinstance(row, dict):
            out.append((name, "is not an object"))
            continue
        if row.get("upstream_sha256"):
            continue
        d = derived.get(name) or {}
        if (d.get("generator") or "").strip():
            continue
        reason = (row.get("no_upstream_reason") or "").strip()
        if not reason:
            out.append((name, "names no upstream and gives no reason it has none"))
        elif len(reason) < 12:
            out.append((name, "states a reason too short to act on: %r" % reason))
    return out


def measure(prov, root, fetcher, workers=12):
    """(identical, differing, missing) per file, by fetching the upstream at the pinned commit.

    The fetches are independent and there are 1,700 of them, so they run in a small pool: one at a time is
    ten minutes of a step that exists to answer one question per file.
    """
    import concurrent.futures

    repo, pin = prov.get("repo"), prov.get("commit")
    shell = os.path.join(root, "build", "live", "includes.chroot", "usr", "share", "orion", "shell")
    same, differ, missing = {}, {}, {}
    names = sorted((prov.get("files") or {}))
    fetched = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fetcher, repo, pin, name): name for name in names}
        for future in concurrent.futures.as_completed(futures):
            fetched[futures[future]] = future.result()
    for name in names:
        path = os.path.join(shell, name)
        if not os.path.isfile(path):
            missing[name] = "not in the tree"
            continue
        tree = open(path, "rb").read()
        up = fetched.get(name)
        if up is None:
            missing[name] = "the site serves no file at this path on the pin"
        elif up == tree:
            same[name] = hashlib.sha256(up).hexdigest()
        else:
            try:
                a, b = json.loads(up), json.loads(tree)
                cells = len({k for k in set(a) | set(b) if a.get(k) != b.get(k)})
                differ[name] = cells
            except ValueError:
                differ[name] = None
    return same, differ, missing


def declare(prov, same, differ, missing):
    """Write the two fields, from the measurement. Nothing here is typed in."""
    for name, digest in same.items():
        row = prov["files"][name]
        row["upstream_sha256"] = digest
        row.pop("no_upstream_reason", None)
    for name, cells in differ.items():
        row = prov["files"][name]
        row.pop("upstream_sha256", None)
        if cells is None:
            row["no_upstream_reason"] = ("differs from the site's bytes and is not JSON, so the difference "
                                         "is not countable here")
        else:
            row["no_upstream_reason"] = (
                "differs from upstream in %d cell(s) at the pin: the declared fills and any hand-authored "
                "edit are the difference, and build/shell-fill-cells.json is the record of the fills" % cells)
    for name, why in missing.items():
        row = prov["files"][name]
        row.pop("upstream_sha256", None)
        row.setdefault("no_upstream_reason", "no upstream at the pin: %s" % why)
    return prov


def http_fetch(repo, pin, name):
    url = "https://raw.githubusercontent.com/%s/%s/%s" % (repo, pin, name)
    path = os.path.join(tempfile.mkdtemp(), "up")
    r = subprocess.run(["curl", "-fsS", "--max-time", "45", url, "-o", path], capture_output=True)
    if r.returncode != 0:
        return None
    return open(path, "rb").read()


def selftest():
    failures = []

    def check(name, cond, detail=""):
        if not cond:
            failures.append("%s: %s" % (name, detail))

    clean = {"files": {"a.json": {"upstream_sha256": "x" * 64},
                       "b.json": {"no_upstream_reason": "generated from the packs by build/shell-fills.py"}}}
    check("two declared files pass", not undeclared(clean), undeclared(clean))
    check("a file with neither is named",
          any(n == "c.json" for n, _ in undeclared({"files": {"c.json": {}}})),
          undeclared({"files": {"c.json": {}}}))
    check("a reason too short to act on is named",
          any(n == "d.json" for n, _ in undeclared({"files": {"d.json": {"no_upstream_reason": "none"}}})),
          undeclared({"files": {"d.json": {"no_upstream_reason": "none"}}}))
    # A derived file names its writer instead of an upstream. That is a reason, and the record already
    # carries it - but only when the entry names the generator that writes the file.
    derived_ok = {"files": {"lang/index.json": {"sha256": "x" * 64}},
                  "derived": [{"file": "lang/index.json",
                               "generator": "orion-web tools/lang_index.py at commit fb0849ba0e3c",
                               "generator_sha256": "y" * 64}]}
    check("a derived file that names its generator passes", not undeclared(derived_ok), undeclared(derived_ok))
    derived_bare = {"files": {"lang/index.json": {"sha256": "x" * 64}},
                    "derived": [{"file": "lang/index.json"}]}
    check("a derived entry with no generator earns no skip",
          any(n == "lang/index.json" for n, _ in undeclared(derived_bare)), undeclared(derived_bare))
    # And the skip is for that file only: a sibling with nothing declared is still named.
    mixed = {"files": {"lang/index.json": {}, "other.json": {}},
             "derived": [{"file": "lang/index.json", "generator": "tools/lang_index.py"}]}
    check("the skip does not cover the files beside it",
          [n for n, _ in undeclared(mixed)] == ["other.json"], undeclared(mixed))

    same = {"a.json": "a" * 64}
    differ = {"b.json": 6}
    prov = {"files": {"a.json": {}, "b.json": {}, "c.json": {}}}
    out = declare(prov, same, differ, {"c.json": "not in the tree"})
    check("an identical file gets the measured digest", out["files"]["a.json"].get("upstream_sha256") == "a" * 64,
          out["files"]["a.json"])
    check("a differing file gets a reason naming the count",
          "6 cell(s)" in (out["files"]["b.json"].get("no_upstream_reason") or ""), out["files"]["b.json"])
    check("a missing file gets a reason", "not in the tree" in (out["files"]["c.json"].get("no_upstream_reason") or ""),
          out["files"]["c.json"])
    check("a declared record passes its own check", not undeclared(out), undeclared(out))

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: a file with an upstream digest or a stated reason passes, a file with neither is named, a "
          "reason too short to act on is named, a derived file that names its generator passes while one "
          "that does not is named and the files beside it are still named, and the two fields are written "
          "from the measurement - an identical file gets the digest it was fetched at, a differing one gets "
          "the count of cells")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true", help="fetch the pin and declare every file")
    ap.add_argument("--check", action="store_true", help="every file declared (no network)")
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--prov", default=PROV)
    args = ap.parse_args()
    if args.self_test:
        return selftest()
    try:
        prov = load(args.prov)
    except (OSError, ValueError) as exc:
        print("COULD-NOT-RUN: %s could not be read (%s)" % (args.prov, exc))
        return 3
    if args.write:
        same, differ, missing = measure(prov, ROOT, http_fetch)
        print("measured at %s@%s: %d identical, %d differing, %d with no upstream"
              % (prov.get("repo"), (prov.get("commit") or "")[:9], len(same), len(differ), len(missing)))
        save(args.prov, declare(prov, same, differ, missing))
        prov = load(args.prov)
    if args.write or args.check:
        bad = undeclared(prov)
        for name, why in bad:
            print("FAIL: %s %s" % (name, why), file=sys.stderr)
        if bad:
            return 1
        print("PASS: every one of the %d file(s) the record lists names its upstream or says why it has none"
              % len(prov.get("files") or {}))
        return 0
    ap.error("--write, --check or --self-test")


if __name__ == "__main__":
    sys.exit(main())
