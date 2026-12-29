#!/usr/bin/env bash
# The perf-live row removes the profile file before it asks the panel, and refuses to blame the panel
# when the file is still there.
#
# WHY THIS TEST EXISTS. The row's sentence says "with the file gone", and the stop alone does not take
# the file away: orion-performance.service is Type=oneshot with RemainAfterExit=yes and no ExecStop, so
# /run/orion/performance.json is still there afterwards and /api/perf answers present:true from it. Run
# 52607354668, 2026-12-29: the panel reported {"loaded":true,"data":true,"stale":false,...} - a live
# reading of a real file - and the row failed it for being honest. The old rule is kept here as
# old_verdict, so the fixture shows the same panel line judged wrong by it and right by the new one.
#
#   bash build/tests/perf-live-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '$0 ~ "^perf_live_verdict\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/perf_live_verdict.sh"
[ -s "$TMP/perf_live_verdict.sh" ] || { echo "FAIL: perf_live_verdict() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/perf_live_verdict.sh"

# The rule this row used before the fix: the panel's own line, and nothing about the file.
old_verdict(){ case "$1" in
  *'"data":false'*) case "$1" in *'"stale":true'*) echo failed ;; *'"nofile_rows":0'*) echo failed ;; *) echo proven ;; esac ;;
  *'"data":true'*)  echo failed ;;
  *)                echo unproven ;;
esac; }

# The line the panel really gave on run 52607354668, 2026-12-29.
REAL='{"loaded":true,"data":true,"stale":false,"nofile_rows":4,"host":false}'
OLD="$(old_verdict "$REAL")"
NEW_PRESENT="$(perf_live_verdict present "$REAL")"
NEW_GONE="$(perf_live_verdict gone "$REAL")"
[ "$OLD" = "failed" ] \
  && pass "the old rule fails that line (${OLD}): the panel was showing a reading from a file that was still on disk" \
  || fail "the old rule did not fail the real line (${OLD}), so the fixture does not reproduce the defect"
case "$NEW_PRESENT" in
  unproven:*"did not test what its sentence says"*) pass "with the file still there the row says it did not test what it says, instead of blaming the panel (${NEW_PRESENT})" ;;
  *) fail "with the file still there the row did not refuse to judge the panel: ${NEW_PRESENT}" ;;
esac
case "$NEW_GONE" in
  failed:*"has a reading with the file gone"*) pass "with the file gone a reading is the defect the row exists for: failed (${NEW_GONE})" ;;
  *) fail "with the file gone a live reading was not failed: ${NEW_GONE}" ;;
esac
case "$(perf_live_verdict gone '{"data":false,"stale":true,"nofile_rows":2}')" in
  failed:*"boot copy"*) pass "with the file gone and the boot copy showing: failed" ;;
  *) fail "the boot copy was not failed: $(perf_live_verdict gone '{"data":false,"stale":true,"nofile_rows":2}')" ;;
esac
case "$(perf_live_verdict gone '{"data":false,"stale":false,"nofile_rows":0}')" in
  failed:*"no row says so"*) pass "with no data and no row saying so: failed" ;;
  *) fail "a silent no-data panel was not failed" ;;
esac
case "$(perf_live_verdict gone '{"data":false,"stale":false,"nofile_rows":3}')" in
  proven:*) pass "with the file gone and the panel saying it has no reading: proven" ;;
  *) fail "an honest no-reading panel was not proven" ;;
esac
case "$(perf_live_verdict gone '')" in
  unproven:*) pass "with nothing from the panel: unproven" ;;
  *) fail "a silent panel was not unproven" ;;
esac

[ "$FAILS" -eq 0 ] && echo "PASS: the perf-live row refuses a false premise and still catches the fallback it exists for" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
