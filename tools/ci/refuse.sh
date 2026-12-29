#!/usr/bin/env bash
# A REFUSAL INSIDE A SCRIPT THE WORKFLOW RUNS NEEDS THE STEP'S OWN NAME, OR THE VERDICT CANNOT FILE IT.
#
# tools/ci/could-not-run.sh writes the marker the verdict job reads, and it needs the step's name exactly
# as the workflow spells it. The steps that boot the disc do not call that helper directly - they run
# build/boot-test.sh, build/boot-entry-frame.sh and build/boot-entry-test.sh, and those scripts refuse in
# a dozen places with "exit 3" or "exit 4". GitHub records exit 1, exit 3 and exit 4 with one word,
# "failure", so a refusal and a finding arrive identical in proof/iso-last-run.json.
#
# Measured 2026-12-29 on run 52542612970 (head 55bd50f): "Boot the ISO in QEMU and capture screenshots"
# and "Boot menu entry - install, the one that asks" both concluded failure, and neither script called
# could-not-run.sh anywhere - so the machinery that moves a refusal out of failed_steps could not move
# either of them, whatever they had actually done. A harness that gave up and a harness that found
# something wrong were the same line in the file a reader gets.
#
# So the refusal sites in those three scripts call orion_refuse. It takes the sentence the script was
# already printing and the exit code that site uses, and hands both to could-not-run.sh together with the
# step's own name.
#
# THE NAME COMES FROM THE WORKFLOW, as ORION_STEP_NAME, because a script cannot know which step's name the
# workflow gave it. build/could-not-measure.py refuses a workflow whose boot steps do not set it to their
# own name, so a forgotten line is a red gate rather than a silent hole.
#
# usage inside a script:
#   . "$HERE/../tools/ci/refuse.sh"
#   orion_refuse "NOT MEASURED: no desktop-ready marker; desktop rows were not run." 3
#
# The exit code stays the site's own: 3 for could-not-run, 4 for a machine or a console that went away.
# The marker carries that code and the verdict keeps it, so the file says which refusal it was.

orion_refuse(){ # orion_refuse <sentence a reader gets> [exit code, default 3]
  local sentence="${1:?orion_refuse needs the sentence a reader gets}"
  local code="${2:-3}"
  local here helper step
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  helper="$here/could-not-run.sh"
  step="${ORION_STEP_NAME:-}"
  if [ -z "$step" ]; then
    # NOT A SILENT FALLBACK. A refusal filed under no name is the fault this file exists to end, so it
    # says so loudly and still exits with the site's code: the step is red either way, and the line names
    # the missing piece instead of leaving a marker that would be filed against the wrong step.
    printf 'COULD-NOT-RECORD: ORION_STEP_NAME is not set, so this refusal cannot be filed against the step that wrote it (the workflow sets it; running this script by hand does not). The sentence, so it is not lost: %s\n' "$sentence" >&2
    exit "$code"
  fi
  if [ ! -f "$helper" ]; then
    printf 'COULD-NOT-RECORD: %s is missing, so this refusal has no marker and the verdict will read it as a failure. The sentence, so it is not lost: %s\n' "$helper" "$sentence" >&2
    exit "$code"
  fi
  bash "$helper" "$step" "$sentence" "could not measure" "$code"
  exit "$code"
}

# The self-test runs only when this file is executed, not when a script sources it: a script that is itself
# called with --self-test must not have another self-test run underneath it and exit first.
if [ "${BASH_SOURCE[0]}" = "$0" ] && [ "${1:-}" = "--self-test" ]; then
  rc=0; ok=0; bad=0
  pass(){ ok=$((ok+1)); echo "PASS self-test: $1"; }
  fail(){ bad=$((bad+1)); echo "SELF-TEST FAIL: $1"; rc=1; }
  work="$(mktemp -d)"
  sentence="SELF-TEST: the console stopped answering, so nothing after it was measured (42)"

  ( RUNNER_TEMP="$work" ORION_STEP_NAME="Boot the ISO in QEMU and capture screenshots" \
      orion_refuse "$sentence" 4 ) >"$work/out" 2>&1
  got=$?
  [ "$got" = "4" ] && pass "a refusal keeps the site's own exit code (4, a machine that went away)" \
    || fail "a refusal keeps the site's own exit code (got $got)"

  marker="$work/could-not-run/boot-the-iso-in-qemu-and-capture-screenshots.json"
  if [ ! -f "$marker" ]; then
    fail "the refusal wrote a marker named for the step it is in (no file at $marker)"
  else
    pass "the refusal wrote a marker named for the step it is in"
    if python3 - "$marker" "$sentence" <<'PYX'
import json, sys
path, sentence = sys.argv[1:3]
d = json.load(open(path, encoding='utf-8'))
assert d['step'] == 'Boot the ISO in QEMU and capture screenshots', d['step']
assert d['sentence'] == sentence, d['sentence']
assert d['exit'] == 4, d['exit']
PYX
    then pass "the marker carries the step's own name, its own sentence and its own exit code"
    else fail "the marker carries the step's own name, its own sentence and its own exit code"
    fi
  fi
  grep -qF -- "$sentence" "$work/out" && pass "the sentence is printed as well as filed" \
    || fail "the sentence is printed as well as filed"

  work2="$(mktemp -d)"
  ( unset ORION_STEP_NAME; RUNNER_TEMP="$work2" orion_refuse "SELF-TEST: no name" ) >"$work2/out" 2>&1
  got=$?
  [ "$got" = "3" ] && pass "with no step name it still exits with the site's code (3)" \
    || fail "with no step name it still exits with the site's code (got $got)"
  if [ -d "$work2/could-not-run" ] && [ -n "$(ls -A "$work2/could-not-run" 2>/dev/null)" ]; then
    fail "with no step name it writes no marker (found: $(ls "$work2/could-not-run" 2>/dev/null | tr '\n' ' '))"
  else
    pass "with no step name it writes no marker, so a refusal is never filed against the wrong step"
  fi
  grep -q "COULD-NOT-RECORD: ORION_STEP_NAME is not set" "$work2/out" \
    && pass "with no step name it says which piece is missing, out loud" \
    || fail "with no step name it says which piece is missing, out loud"
  rm -rf "$work" "$work2"
  echo "refuse self-test: $ok ok, $bad failed"
  exit $rc
fi
