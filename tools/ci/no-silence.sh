#!/usr/bin/env bash
# Run a command, and stop it when it has printed nothing for too long.
#
# 12 December: the ISO build's disk-install step held a runner for the length of its timeout because the
# only way to notice a stuck step was its duration, and the duration of a healthy one is hours. A step
# that prints nothing for twenty minutes is stuck whether its budget is 240 minutes or 30, so the thing
# worth watching is silence, not time.
#
# The bound comes from measurement, not taste: on a healthy run (48904997804) the longest silence inside
# the disk-install step was 40.6 minutes, all of it the installer working with nothing to say. That wait
# now prints a heartbeat every minute (build/install-test.sh), so a healthy step goes quiet for a minute
# at most and this can be set to fifteen.
#
# Exit codes, the three this repository uses:
#   0  the command finished and said so
#   1  the command finished and failed (its own exit code is passed through, when it is 1)
#   3  the command printed nothing for the whole bound, so it was stopped - nothing about the tree was
#      measured, and the step must not read as a finding about the product
#
# Usage:
#   bash tools/ci/no-silence.sh --minutes 15 -- ./run-the-thing.sh
#   bash tools/ci/no-silence.sh --self-test
set -uo pipefail

SELF=0
MINUTES=""
CMD=()
while [ $# -gt 0 ]; do
  case "$1" in
    --self-test) SELF=1; shift ;;
    --minutes) MINUTES="${2:-}"; shift 2 ;;
    --) shift; CMD=("$@"); break ;;
    *) echo "no-silence: unknown argument $1" >&2; exit 2 ;;
  esac
done

if [ "$SELF" = 1 ]; then
  tmp="$(mktemp -d)"; rc=0
  # A child that says nothing at all must be stopped, and the exit must be 3 with a sentence.
  printf '#!/usr/bin/env bash\nsleep 600\n' > "$tmp/silent.sh"; chmod +x "$tmp/silent.sh"
  start=$(date +%s)
  out=$(bash "$0" --minutes 0.2 -- "$tmp/silent.sh" 2>&1); got=$?
  took=$(( $(date +%s) - start ))
  if [ "$got" = 3 ] && printf '%s' "$out" | grep -q "COULD-NOT-RUN" && [ "$took" -lt 60 ]; then
    echo "PASS self-test: a child that prints nothing is stopped with COULD-NOT-RUN and exit 3"
  else
    echo "SELF-TEST FAIL: silent child gave exit $got after ${took}s"; printf '%s\n' "$out" | sed 's/^/    /'; rc=1
  fi
  # A child that talks and succeeds must pass its own exit code through untouched.
  printf '#!/usr/bin/env bash\nfor i in 1 2 3; do echo "tick $i"; sleep 1; done\n' > "$tmp/chatty.sh"; chmod +x "$tmp/chatty.sh"
  out=$(bash "$0" --minutes 1 -- "$tmp/chatty.sh" 2>&1); got=$?
  if [ "$got" = 0 ] && printf '%s' "$out" | grep -q "tick 3"; then
    echo "PASS self-test: a child that talks and succeeds keeps its own output and exit 0"
  else
    echo "SELF-TEST FAIL: chatty child gave exit $got"; printf '%s\n' "$out" | sed 's/^/    /'; rc=1
  fi
  # A child that talks and fails must keep its failure: a red is not turned into a could-not-run.
  printf '#!/usr/bin/env bash\necho "finding"; exit 1\n' > "$tmp/fails.sh"; chmod +x "$tmp/fails.sh"
  out=$(bash "$0" --minutes 1 -- "$tmp/fails.sh" 2>&1); got=$?
  if [ "$got" = 1 ]; then
    echo "PASS self-test: a child that fails keeps exit 1, so a red stays a red"
  else
    echo "SELF-TEST FAIL: failing child gave exit $got"; rc=1
  fi
  rm -rf "$tmp"
  exit $rc
fi

if [ -z "$MINUTES" ] || [ "${#CMD[@]}" -eq 0 ]; then
  echo "usage: no-silence.sh --minutes N -- <command...> | --self-test" >&2
  exit 2
fi
case "$MINUTES" in ''|*[!0-9.]*) echo "no-silence: --minutes must be a number of minutes" >&2; exit 2 ;; esac
bound=$(awk -v m="$MINUTES" 'BEGIN { printf "%d", m * 60 }')
if [ "$bound" -lt 5 ]; then echo "no-silence: --minutes $MINUTES is under five seconds, which measures nothing" >&2; exit 2; fi
log="$(mktemp)"
last=0; quiet=0

"${CMD[@]}" > >(tee "$log") 2>&1 &
pid=$!
while kill -0 "$pid" 2>/dev/null; do
  sleep 5
  size=$(stat -c%s "$log" 2>/dev/null || echo 0)
  if [ "$size" -gt "$last" ]; then last="$size"; quiet=0; else quiet=$((quiet + 5)); fi
  if [ "$quiet" -ge "$bound" ]; then
    # WHICH STAGE WAS SILENT, when the command says. A watchdog that reports only "the step was silent" leaves
    # the next person to guess which of a dozen phases it was in; the child writes its current phase to
    # $ORION_STAGE_FILE on every boundary, and the last line of that file is the answer.
    stage_note=""
    if [ -n "${ORION_STAGE_FILE:-}" ] && [ -s "${ORION_STAGE_FILE}" ]; then
      stage_note=" - last stage it named: $(tail -n 1 "$ORION_STAGE_FILE")"
    fi
    echo "COULD-NOT-RUN: ${CMD[*]} printed nothing for ${MINUTES} minute(s) (${bound}s), so it was stopped - a step silent that long is stuck, not slow, and this is not a finding about the tree${stage_note}" >&2
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill -TERM "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null
    rm -f "$log"
    exit 3
  fi
done
wait "$pid"; rc=$?
rm -f "$log"
exit "$rc"
