#!/usr/bin/env bash
# A check must not change the tree it checks, and no step order has to be preserved to keep that true.
#
# WHY THIS TEST EXISTS. build/check-proof-publication.py execs the Android helper through
# SourceFileLoader to see what load_binder() does, and that wrote __pycache__ beside the file - in
# build/live/includes.chroot/usr/local/bin, which live-build copies into the image as it stands.
# build/check-android-runtime.py refuses files that must not ship and named it. So two checks in the
# same job disagreed about the tree, and the only thing keeping the job green was the ORDER of the
# steps: run the runtime check first and it passes, run the publication check first and it fails, for
# a reason that has nothing to do with either of the things they measure. Nothing in the workflow says
# so, and the next person to reorder a step for an unrelated reason would find out by going red.
#
# The fix is in the check (it writes no bytecode at all). This fixture is what keeps the ORDER
# irrelevant: it runs the check and then requires the tree to be exactly as it was, so the assertion
# passes whatever order the steps run in, and fails the moment a check starts leaving something behind.
#
#   bash build/tests/tree-clean-row.sh
#
# Exit 0 when the check leaves the tree untouched, exit 1 with the added paths named otherwise.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$ROOT" || exit 1
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

# The whole build tree, paths only: a file that appears, a directory that appears, and a file whose
# name changed all show up, and the comparison does not depend on git being here.
snapshot(){ find build -print 2>/dev/null | sort; }
added(){ comm -13 <(printf '%s\n' "$1") <(printf '%s\n' "$2"); }

BEFORE="$(snapshot)"
python3 build/check-proof-publication.py > /tmp/tree-clean-check.log 2>&1
RC=$?
AFTER="$(snapshot)"
NEW="$(added "$BEFORE" "$AFTER")"

if [ "$RC" -ne 0 ]; then
  fail "build/check-proof-publication.py exited $RC on its own; this fixture is about the tree, so fix that first ($(tail -2 /tmp/tree-clean-check.log | tr '\n' ' '))"
elif [ -z "$NEW" ]; then
  pass "the proof-publication check leaves the tree exactly as it found it"
else
  fail "the check added to the tree it checks: $(printf '%s' "$NEW" | tr '\n' ' ')"
fi

# And the comparison itself has to be able to see something appear, or the pass above proves nothing.
touch build/.tree-clean-probe
PROBED="$(snapshot)"
FOUND="$(added "$BEFORE" "$PROBED")"
rm -f build/.tree-clean-probe
case "$FOUND" in
  *".tree-clean-probe"*) pass "the comparison notices a file that appears, so a clean pass means clean" ;;
  *) fail "a file planted under build/ was not noticed, so the clean result above is not evidence" ;;
esac

# The bytecode guard is stated where the check lives, so a future edit that re-enables writing fails
# here rather than in whichever job happens to run the other check first.
grep -q "dont_write_bytecode = True" build/check-proof-publication.py \
  && pass "the check turns bytecode writing off for itself" \
  || fail "nothing in build/check-proof-publication.py turns bytecode writing off"
grep -q '"-B"' build/check-proof-publication.py \
  && pass "the helper probe runs with -B as well, so the child cannot write it either" \
  || fail "the helper probe is not run with -B"

if [ "$FAILS" -ne 0 ]; then
  printf 'FAILED: %d assertion(s).\n' "$FAILS"
  exit 1
fi
echo "PASS: a check that changes the tree it checks is refused, and no step order is load-bearing"
