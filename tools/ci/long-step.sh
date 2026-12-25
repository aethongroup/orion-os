#!/usr/bin/env bash
# ONE ACT FOR A LONG STEP: arm the silence watchdog, name the phase, keep the heartbeat.
#
# WHY THIS EXISTS. A step that can run for an hour has to answer one question from outside - working, or
# stuck - and until 2026-12-25 that took three separate things in the workflow: the step had to call
# tools/ci/no-silence.sh, it had to pass ORION_STAGE_FILE, and the script it ran had to record a phase
# itself. Three conditions, three chances to satisfy two of them. When the bounds work added a
# timeout-minutes to every step, thirty-three rows went red at once for exactly that reason: each step
# had one of the three, or none.
#
# So the three become one. A long step runs its command through this file:
#
#   bash tools/ci/long-step.sh --minutes 20 -- python3 build/fetch-iso.py "$RUN" output
#
# and this file, in one act:
#   * makes a stage file and exports ORION_STAGE_FILE, so the watchdog can name the phase that went quiet;
#   * writes the first stage line itself, so a script that never names a phase is still not anonymous;
#   * runs the command under tools/ci/no-silence.sh, so a silent step is stopped at the bound and not at
#     its timeout.
#
# A script that wants finer phases still sources tools/ci/phase.sh and calls orion_phase; nothing here
# stops it. The point is that a script which says nothing is no longer a defect, because the wrapper
# already says where it was.
#
# Exit codes, the three this repository uses, passed through from the command and from the watchdog:
#   0  the command finished and said so
#   1  the command finished and failed
#   3  the command printed nothing for the whole bound and was stopped - nothing about the tree was
#      measured, so the step must not read as a finding about the product
#
#   bash tools/ci/long-step.sh --minutes 15 -- bash build/update-test.sh
#   bash tools/ci/long-step.sh --minutes 45 --heartbeat-minutes 20 -- timeout 1200 bash build/install-test.sh
#   bash tools/ci/long-step.sh --self-test
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WATCHDOG="$HERE/no-silence.sh"

MINUTES=""
HB_MINUTES=""
CMD=()
while [ $# -gt 0 ]; do
  case "$1" in
    --minutes) MINUTES="${2:-}"; shift 2 ;;
    --heartbeat-minutes) HB_MINUTES="${2:-}"; shift 2 ;;
    --self-test) SELF=1; shift ;;
    --) shift; CMD=("$@"); break ;;
    *) echo "long-step: unknown argument $1 (usage: --minutes N [--heartbeat-minutes N] -- <command...>)" >&2; exit 2 ;;
  esac
done

if [ "${SELF:-0}" = "1" ]; then
  ok=0; bad=0
  say() { if [ "$1" = ok ]; then ok=$((ok+1)); echo "ok   $2"; else bad=$((bad+1)); echo "FAIL $2"; fi; }

  # 1. the child sees a stage file, and it already names where the step started
  out=$(bash "$0" --minutes 5 -- bash -c 'echo "stage=${ORION_STAGE_FILE:-none}"; tail -1 "$ORION_STAGE_FILE"' 2>&1)
  case "$out" in
    *"stage=/"*) say ok "the child is given ORION_STAGE_FILE" ;;
    *) say bad "the child is given ORION_STAGE_FILE (got: $out)" ;;
  esac
  case "$out" in
    *"phase=start"*) say ok "the stage file names the start before the command runs" ;;
    *) say bad "the stage file names the start before the command runs (got: $out)" ;;
  esac

  # 2. a failing command's exit code comes through, so a failure is still a failure
  bash "$0" --minutes 5 -- bash -c 'exit 1' >/dev/null 2>&1; rc=$?
  [ "$rc" = "1" ] && say ok "a failing command exits 1" || say bad "a failing command exits 1 (got $rc)"

  # 3. a command that says nothing is stopped by the watchdog, and exits 3 rather than 1
  start=$SECONDS
  bash "$0" --minutes 1 -- bash -c 'sleep 90' >/dev/null 2>&1; rc=$?
  waited=$((SECONDS - start))
  if [ "$rc" = "3" ] && [ "$waited" -lt 80 ]; then
    say ok "a silent command is stopped at the bound and exits 3 (${waited}s)"
  else
    say bad "a silent command is stopped at the bound and exits 3 (exit $rc after ${waited}s)"
  fi

  # 4. a command that keeps printing is not stopped by the silence bound
  bash "$0" --minutes 1 -- bash -c 'for i in 1 2 3 4 5 6; do echo tick $i; sleep 15; done' >/dev/null 2>&1; rc=$?
  [ "$rc" = "0" ] && say ok "a command that keeps printing runs to the end" || say bad "a command that keeps printing runs to the end (got $rc)"

  echo "long-step self-test: $ok ok, $bad failed"
  [ "$bad" = "0" ] || exit 1
  exit 0
fi

if [ -z "$MINUTES" ]; then
  echo "long-step: --minutes is required: a bound nobody chose is the thing this replaces" >&2
  exit 2
fi
if [ "${#CMD[@]}" -eq 0 ]; then
  echo "long-step: nothing to run (usage: --minutes N [--heartbeat-minutes N] -- <command...>)" >&2
  exit 2
fi
if [ ! -f "$WATCHDOG" ]; then
  # NOT A SILENT FALLBACK. Running the command without the watchdog would be the exact state this file
  # exists to end, and a green step that has no bound is worse than a red one that says so.
  echo "COULD-NOT-RUN: $WATCHDOG is missing, so this step cannot be given a silence bound. Nothing was run." >&2
  exit 3
fi

STAGE="${ORION_STAGE_FILE:-$(mktemp -t orion-stage.XXXXXX)}"
export ORION_STAGE_FILE="$STAGE"
# The first line, before the command starts: the watchdog reads the last line it finds, and a script that
# never names a phase would otherwise be reported as silent with nothing to say about where.
printf 'phase=start stage=%s elapsed=0s\n' "$(basename "${CMD[0]}")" >> "$STAGE" 2>/dev/null || true

if [ -n "$HB_MINUTES" ]; then
  exec bash "$WATCHDOG" --minutes "$MINUTES" --heartbeat-minutes "$HB_MINUTES" -- "${CMD[@]}"
fi
exec bash "$WATCHDOG" --minutes "$MINUTES" -- "${CMD[@]}"
