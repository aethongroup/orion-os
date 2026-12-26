#!/usr/bin/env sh
# The re-vendor workflow gates the swap: the key gate runs after the fetch and before the commit.
#
# The defect this is the fixture for, measured 2026-12-25 on run 51820662588: all eleven steps of
# revendor-shell.yml went green, commit 28f2acc1 landed the shell at v866 with 96 packs short of
# s3_nobatt and s3_nonet, and the same commit's own build/shell-lang-gap.json recorded
# "s3": {"keys": 2, "cells": 192}. Nothing in the workflow asked the question, so the answer
# arrived at the disc. This fails if the step is missing, if it runs before the fetch, if it runs
# after the commit, or if it stops running the gate itself.
#
# Run: sh build/tests/revendor-shell-gate.sh [WORKFLOW]
#      exit 0 the order holds, exit 1 it does not.
set -eu
here="$(cd "$(dirname "$0")/../.." && pwd)"
python3 - "${1:-$here/.github/workflows/revendor-shell.yml}" <<'PY'
import re
import sys

path = sys.argv[1]
lines = open(path, encoding="utf-8").read().splitlines()
steps = []          # (line number, name)
for i, line in enumerate(lines):
    m = re.match(r"\s*-\s+name:\s*(.+?)\s*$", line)
    if m:
        steps.append((i, m.group(1).strip("'\"")))
names = [n for _i, n in steps]
FETCH = "Re-fetch the deployed shell"
GATE = "The shell does not land without the packs that carry its keys"
COMMIT = "Commit it, if the shell moved"


def at(name):
    for i, n in steps:
        if n == name:
            return i
    return None


def body_of(start):
    """The lines of the step that starts at `start`, up to the next step."""
    later = [i for i, _n in steps if i > start]
    return "\n".join(lines[start:(later[0] if later else len(lines))])


fetch, gate, commit = at(FETCH), at(GATE), at(COMMIT)
if fetch is None or commit is None:
    print("FAIL: the workflow no longer has the fetch/commit pair this fixture is about: %s" % names)
    sys.exit(1)
ok = True
if gate is None:
    print("FAIL: no step gates the swap - a re-vendor can land a shell whose packs do not carry "
          "its keys, which is what happened on 2026-12-25 (run 51820662588, commit 28f2acc1)")
    ok = False
else:
    if not fetch < gate:
        print("FAIL: the gate runs before the fetch, so it measures the tree from the last run")
        ok = False
    if not gate < commit:
        print("FAIL: the gate runs after the commit, so the swap is already on main when it speaks")
        ok = False
    body = body_of(gate)
    if "check-selected-shell-keys.sh --prepare" not in body:
        print("FAIL: the step is there but does not run build/check-selected-shell-keys.sh --prepare, "
              "so it asks nothing about the packs")
        ok = False
    if "fetch-shell.py --self-test" not in body:
        print("FAIL: the step does not run the door's own fixture, so the refusal it relies on is "
              "untested on every run")
        ok = False
if ok:
    print("PASS: the key gate runs on the fetched tree, after the fetch and before the commit, "
          "and both fixtures run with it")
sys.exit(0 if ok else 1)
PY
