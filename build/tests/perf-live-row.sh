#!/usr/bin/env bash
# The perf-live row judges what the panel SHOWS, and the same probe line gives two verdicts.
#
# WHY THIS TEST EXISTS. The row's sentence says "with the file gone", and the stop alone does not take
# the file away: orion-performance.service is Type=oneshot with RemainAfterExit=yes and no ExecStop, so
# /run/orion/performance.json is still there afterwards and /api/perf answers present:true from it. Run
# 52607354668, 2026-12-29 read the panel as {"data":true,"stale":false} - a live reading of a real file -
# and failed the panel for being honest.
#
# THEN THE OPPOSITE HAPPENED. Run 52645634462, 2026-12-30: with the file really gone the panel said, row
# by row, "no /run/orion/performance.json (No such file or directory)" and the page's own state said
# has:false - and the probe line was {"loaded":true,"data":true,"stale":false,"nofile_rows":4}, the same
# shape as the honest one above. "has" and "data" ask whether the page holds an ANSWER object, and the
# host's answer object exists precisely when the file is gone. So the rule reads the count of file rows
# that are showing a value instead, and this fixture carries BOTH cases and requires different verdicts
# from the same key: an honest panel with the file gone is proven, a live reading with the file present
# is not proven, and the same live reading with the file gone is a failure.
#
#   bash build/tests/perf-live-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
SHELL_PY="$ROOT/build/live/includes.chroot/usr/share/orion/shell/orion-shell.py"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# BOTH functions: perf_live_verdict now calls perf_bridge_note, and a fixture that lifts only the caller
# tests a copy that cannot run - the first version of this extraction printed "perf_bridge_note: command
# not found" and still passed, which is the signature break this file exists to catch in the tree.
awk '$0 ~ "^perf_bridge_note\\(\\)\\{"{on=1} on{print} on&&/^\}/{seen++} on&&seen==2{exit}' "$SRC" > "$TMP/perf_live_verdict.sh"
[ -s "$TMP/perf_live_verdict.sh" ] || { echo "FAIL: perf_live_verdict() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/perf_live_verdict.sh"

# The rule this row used before the fix: the probe's own keys, and nothing about what the rows show.
old_verdict(){ case "$1" in
  *'"data":false'*) case "$1" in *'"stale":true'*) echo failed ;; *'"nofile_rows":0'*) echo failed ;; *) echo proven ;; esac ;;
  *'"data":true'*)  echo failed ;;
  *)                echo unproven ;;
esac; }

# BOTH panels, as the machine reported them. The first is run 52645634462 with the file gone; the second
# is run 52607354668 with the file still on disk. Note that the keys the old rule reads are IDENTICAL.
HONEST_GONE='{"loaded":true,"data":true,"stale":false,"nofile_rows":4,"filereading":0,"file_said":6,"host":false}'
LIVE_PRESENT='{"loaded":true,"data":true,"stale":false,"nofile_rows":0,"filereading":6,"file_said":0,"host":false}'
LIVE_GONE='{"loaded":true,"data":true,"stale":false,"nofile_rows":0,"filereading":6,"file_said":0,"host":false}'

[ "$(old_verdict "$HONEST_GONE")" = "failed" ] \
  && pass "the old rule fails the honest panel: the defect this rule was rewritten for" \
  || fail "the old rule did not fail the honest panel, so the fixture does not reproduce it"

# THE TWO CASES, SIDE BY SIDE, FROM THE SAME KEYS.
A="$(perf_live_verdict gone "$HONEST_GONE")"
B="$(perf_live_verdict present "$LIVE_PRESENT")"
case "$A" in
  proven:*"every row that needs the profile file says it has no reading"*) pass "an honest panel with the file gone is proven, in those words: ${A#*: }" ;;
  *) fail "an honest panel with the file gone was not proven: $A" ;;
esac
case "$B" in
  unproven:*"did not test what its sentence says"*) pass "the live reading's own line, with the file still there, is not proven and does not call the panel wrong: ${B#*: }" ;;
  *) fail "the live reading with the file present was judged: $B" ;;
esac
[ "${A%%:*}" != "${B%%:*}" ] && pass "the same keys give different verdicts on the two cases, which is the whole point of the count" \
  || fail "both cases got the same verdict (${A%%:*} / ${B%%:*}), so the new key decided nothing"

# THE RED STAYS RED. A live reading with the file actually gone is the defect the row exists for.
C="$(perf_live_verdict gone "$LIVE_GONE")"
case "$C" in
  failed:*"showing a value with the file gone"*) pass "a live reading with the file gone is failed, with the count in the sentence: ${C#*: }" ;;
  *) fail "a live reading with the file gone was not failed: $C" ;;
esac
case "$(perf_live_verdict gone '{"data":true,"stale":true,"nofile_rows":2,"filereading":0}')" in
  failed:*"boot copy"*) pass "the boot copy is failed even when every file row says no reading" ;;
  *) fail "the boot copy was not failed" ;;
esac
# A shell older than this rule prints the line without the count. It must not be judged by a number it
# does not carry, and it must not pass either.
case "$(perf_live_verdict gone '{"loaded":true,"data":true,"stale":false,"nofile_rows":4,"host":false}')" in
  unproven:*"predates the rule"*) pass "a panel line without the count is unproven, saying this shell predates the rule" ;;
  *) fail "a panel line without the count was judged: $(perf_live_verdict gone '{"loaded":true,"data":true,"stale":false,"nofile_rows":4,"host":false}')" ;;
esac
case "$(perf_live_verdict gone '{"data":false,"stale":false,"nofile_rows":0,"filereading":0}')" in
  failed:*"no row says so"*) pass "no data and no row saying so is still failed" ;;
  *) fail "a silent no-data panel was not failed" ;;
esac
case "$(perf_live_verdict unread "$HONEST_GONE")" in
  unproven:*) pass "a file state that could not be read is unproven, not a verdict on the panel" ;;
  *) fail "an unreadable file state produced a verdict" ;;
esac

# ---- and the probe actually reports the count ----
[ -f "$SHELL_PY" ] || { echo "FAIL: $SHELL_PY is not there, so the probe cannot be tested"; exit 1; }
grep -q 'filereading:show' "$SHELL_PY" && pass "the probe reports filereading, the number of file rows showing a value" \
  || fail "the probe does not report filereading, so the rule has nothing to read"
grep -q "FK=\['pstate','pcpu','pgov','pgova','pceil','ptur'\]" "$SHELL_PY" \
  && pass "the rows it counts are the six that read the profile file, by name" \
  || fail "the probe does not name the file-derived rows"
grep -q "s.indexOf('/run/orion/performance.json')" "$SHELL_PY" \
  && pass "a row counts as saying no reading when it names the file it could not read" \
  || fail "the probe has no test for what a no-reading row says"

# ---- which wrapper answered, decoded from the line ----------------
NOTE="$(perf_bridge_note '{"cached":true,"bridge_host":1,"bridge_present":0,"filereading":0}')"
case "$NOTE" in
  *"orion_host=1 present=0"*"cached=true"*) pass "the bridge's own shape is decoded from the line: ${NOTE}" ;;
  *) fail "perf_bridge_note did not decode the bridge shape: ${NOTE}" ;;
esac
# The line the 2026-12-30 disc produced, with the shape added: orion_host absent is the smoking gun -
# the page can only have taken its "older wrapper" branch, which is the one the fix made unreachable.
NOTE="$(perf_bridge_note '{"data":true,"stale":false,"cached":false,"bridge_host":0,"bridge_present":0,"filereading":0}')"
case "$NOTE" in
  *"orion_host=0"*) pass "a bridge answer with no orion_host is reported as such, which is the branch the fix was written to close: ${NOTE}" ;;
  *) fail "a bridge answer without orion_host was not reported: ${NOTE}" ;;
esac
# ---- and the probe reports the three keys that make that decodable ----
for k in 'cached:!!PERF.cached' 'bridge_host:bh' 'bridge_present:bp'; do
  grep -q "$k" "$SHELL_PY" && pass "the probe reports ${k%%:*}" || fail "the probe does not report ${k%%:*}"
done

[ "$FAILS" -eq 0 ] && echo "PASS: the perf row judges what the panel shows, and the same keys give two verdicts" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
