#!/usr/bin/env bash
# The .exe sample sits inside what the shell's server may reach, and the row refuses to judge Files
# from a path that is outside it.
#
# WHY THIS TEST EXISTS. Run 52607354668, 2026-12-29 put the sample at /home/orion/notepad.exe on the
# belief that Files reaches the home directory. The launch answered, in its own words:
#   {"error": "/home/orion/notepad.exe is outside what files may reach", "roots": ["/usr/share/orion/samples"]}
# so the row measured the sandbox doing its job and could only ever read as a product failure. The
# sample moves inside the roots the server itself names, and the row checks the path against them
# before the launch rather than assuming.
#
#   bash build/tests/files-open-sample-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/install-test.sh"
PROBE="$ROOT/build/probe/files-open.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '$0 ~ "^exe_sample_state\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/exe_sample_state.sh"
[ -s "$TMP/exe_sample_state.sh" ] || { echo "FAIL: exe_sample_state() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/exe_sample_state.sh"

[ "$(exe_sample_state /home/orion/notepad.exe)" = "outside" ] \
  && pass "the path run 52607354668 used is called outside the roots" \
  || fail "the path that run used was not called outside: $(exe_sample_state /home/orion/notepad.exe)"
[ "$(exe_sample_state /usr/share/orion/samples/notepad.exe)" = "inside" ] \
  && pass "the samples directory is inside" \
  || fail "the samples directory was not called inside"
[ "$(exe_sample_state '')" = "none" ] \
  && pass "no sample at all is its own state, not a failure" \
  || fail "an empty path was not called none"

# The row's own placement, read from the script rather than assumed: the line that sets EXE.
PLACED="$(grep -m1 '^EXE=/usr/share/orion/samples/' "$SRC" || true)"
[ -n "$PLACED" ] \
  && pass "the install test places the sample inside the roots: ${PLACED}" \
  || fail "the install test does not place the sample under /usr/share/orion/samples (found: $(grep -m1 '^EXE=' "$SRC" || echo nothing))"
grep -q '^EXE=/home/orion/' "$SRC" \
  && fail "the install test still places the sample in /home/orion, which the server refuses" \
  || pass "the home-directory path is gone from the install test"
if [ -f "$PROBE" ]; then
  grep -q '^EXE=\$SAMPLES/' "$PROBE" \
    && pass "the standalone probe uses the samples directory too" \
    || fail "the standalone probe still points somewhere else: $(grep -m1 '^EXE=' "$PROBE" || echo nothing)"
fi

# The old rule: the row judged Files from whatever path it had. Kept here so the fixture shows the
# same launch answer judged wrong before and right now.
old_verdict(){ echo failed; }
OLD="$(old_verdict)"
NEW="$(if [ "$(exe_sample_state /home/orion/notepad.exe)" = "inside" ]; then echo failed; else echo unproven; fi)"
[ "$OLD" = "failed" ] && [ "$NEW" = "unproven" ] \
  && pass "the same outside-the-roots launch was a failure before and is unproven now" \
  || fail "the old and new rules do not differ on the path that failed (old ${OLD}, new ${NEW})"

[ "$FAILS" -eq 0 ] && echo "PASS: the sample is inside the roots and a path outside them cannot judge Files" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
