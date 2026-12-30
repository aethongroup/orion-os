#!/usr/bin/env bash
# The step's own words reach the heartbeat branch while the step runs, so a cancelled or killed run still
# says what it was doing.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: the install step ran three hours forty minutes and
# ended in failure. Its own stdout existed only in install-logs/install-step.log on the runner, and the
# step that keeps it is DOWNSTREAM of the step that failed. `if: always()` is already on that keeper and
# it is not enough: on a cancelled run the runner is torn down before the keeper runs, and run
# 52096723858's job log came back BlobNotFound with the installer's tail, the cap table and the last
# disk-write line gone. The rows survived that night only because a branch nobody designed for the
# purpose happened to carry them. A file that exists only on the runner exists until the runner does not.
#
# So the tail of the step's own log travels on every beat, on its own path. This fixture wires the
# heartbeat tool's own self-test into the row fixtures (nothing ran it before) and checks the three
# places that have to agree for it to work.
#
#   bash build/tests/heartbeat-step-log-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
TOOL="$ROOT/tools/ci/heartbeat-push.sh"
WF="$ROOT/.github/workflows/build-iso.yml"
INSTALL="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$TOOL" ] || { echo "FAIL: $TOOL is not there, so the beat cannot be tested"; exit 1; }

# ---- the tool's own cases, which nothing else in the tree ran ----
OUT="$(bash "$TOOL" --self-test 2>&1)"; RC=$?
[ "$RC" -eq 0 ] && pass "the heartbeat tool's own self-test passes, and this fixture is what runs it" \
  || { fail "the heartbeat tool's self-test failed: $(printf '%s' "$OUT" | tail -3)"; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
STEPF="$TMP/install-step.log"
printf 'install: stage 4f, row firstboot-no-network-card failed\n' > "$STEPF"
OUT="$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$TOOL" --dry-run --assume-ref exists --assume-file exists \
        --step-log "$STEPF" --phase "stage 4f" --stage install --elapsed 900 2>&1)"
case "$OUT" in
  *contents/heartbeat/iso-step.txt*) pass "the step's own log is written to its own path on the branch" ;;
  *) fail "the step's own log did not reach the branch: $(printf '%s' "$OUT" | head -3)" ;;
esac
case "$OUT" in
  *"row firstboot-no-network-card failed"*) pass "and what is sent is the step's own words, not a summary of them" ;;
  *) fail "the payload was not the step log's own text" ;;
esac
# A path that does not exist yet must write nothing: the first beat of a step happens before its log has a
# line in it, and an empty file on the branch would say the step had said nothing rather than that it had
# not started.
OUT="$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$TOOL" --dry-run --assume-ref exists --assume-file exists \
        --step-log "$TMP/not-yet.log" --phase x --stage y --elapsed 1 2>&1)"
case "$OUT" in
  *contents/heartbeat/iso-step.txt*) fail "a step log that does not exist was still written to the branch" ;;
  *) pass "a step log that does not exist yet writes nothing" ;;
esac

# ---- the three places that have to agree ----
grep -q -- '--step-log "\${ORION_STEP_LOG:-}"' "$INSTALL" \
  && pass "the install test passes the step log path on every beat" \
  || fail "the install test does not pass a step log, so the branch never sees the step's words"
[ -f "$WF" ] || { echo "FAIL: $WF is not there"; exit 1; }
N="$(grep -c 'ORION_STEP_LOG: install-logs/' "$WF" || true)"
[ "${N:-0}" -ge 2 ] && pass "both long steps name the file their own words go to (${N} of them)" \
  || fail "only ${N:-0} long step(s) name a step log"
grep -q 'install-logs/install-step.log' "$WF" && grep -q 'tee -a install-logs/install-step.log' "$WF" \
  && pass "the install step's output is teed to the file it names, so the file is not a hope" \
  || fail "the install step names a log it does not write"
grep -q 'tee -a install-logs/update-step.log' "$WF" \
  && pass "the update step's output is teed too, so its own words also reach the branch" \
  || fail "the update step names a log it does not write"

# ---- and the keeper that is already there is not the answer on its own ----
grep -q 'if: always()' "$WF" && pass "the keeper still carries if: always(), which covers a failed step but not a dead runner" \
  || fail "the keeper lost its if: always()"

[ "$FAILS" -eq 0 ] && echo "PASS: a long step's own words travel on the branch while it runs" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
