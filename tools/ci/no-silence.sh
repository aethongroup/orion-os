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
# NOTHING ELSE CANCELS A RUN ON SILENCE, AND IF THIS CANNOT LOOK, NOBODY CANCELS. Measured 2026-12-28:
# run 52227991756 was silent from 05:59:32Z to 06:36:19Z - 37 minutes across the steps between the boot test
# and the install - and at 06:38:12Z it was cancelled as dead. It was not dead: at 06:37:16Z it had reached
# install-start and was installing, and the cancel stopped it one minute into its first real phase. Two
# instruments failed at once. The heartbeat is silent between phase boundaries, so silence inside a long stage
# looks exactly like a wedge; and this watchdog treats an unreadable heartbeat age as alive, so it could not
# have said either way. The rule below is the consequence: silence alone is never grounds for a cancel, and an
# age this file cannot read is unknown - it stops the step with COULD-NOT-RUN rather than permitting it.
#
# A SECOND CLOCK: THE HEARTBEAT. On 24 December a disk-install step sat for 143 minutes while its log kept
# printing and the one instrument that proved it was alive - the heartbeat branch - stopped moving at
# 19:54:32Z and was never heard from again. Silence is not the only way a step dies: a step that loops and
# prints can be just as dead, and the only thing that knew was the branch nobody was watching. So when
# --heartbeat-minutes is given, this also asks whether the heartbeat branch has moved in that long, and
# stops the step with its own sentence when it has not. A heartbeat that stops is not a hope, it is a fault.
#
#   bash tools/ci/no-silence.sh --minutes 15 -- ./run-the-thing.sh
#   bash tools/ci/no-silence.sh --minutes 15 --heartbeat-minutes 20 -- ./run-the-thing.sh
#   bash tools/ci/no-silence.sh --self-test
set -uo pipefail

SELF=0
MINUTES=""
HB_MINUTES=""
CMD=()
while [ $# -gt 0 ]; do
  case "$1" in
    --self-test) SELF=1; shift ;;
    --minutes) MINUTES="${2:-}"; shift 2 ;;
    --heartbeat-minutes) HB_MINUTES="${2:-}"; shift 2 ;;
    --) shift; CMD=("$@"); break ;;
    *) echo "no-silence: unknown argument $1" >&2; exit 2 ;;
  esac
done

# How old the heartbeat is, in seconds, and whether that is too old. Kept as two functions so the rule can be
# tested without a network: a watchdog whose decision is only exercised by a real outage is a watchdog nobody
# has seen work.
hb_age_seconds(){
  local repo="${GITHUB_REPOSITORY:-}" branch="${ORION_HEARTBEAT_BRANCH:-heartbeat/iso}" when
  [ -n "$repo" ] || { echo ""; return 0; }
  when=$(curl -sS --max-time 20 -H "Authorization: Bearer ${GH_TOKEN:-}" \
           "https://api.github.com/repos/${repo}/commits?sha=${branch}&per_page=1" 2>/dev/null \
         | python3 -c 'import json,sys,datetime
try:
    c=json.load(sys.stdin)[0]["commit"]["author"]["date"]
    t=datetime.datetime.strptime(c,"%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
    print(int((datetime.datetime.now(datetime.timezone.utc)-t).total_seconds()))
except Exception:
    print("")' 2>/dev/null)
  printf '%s' "$when"
}
hb_stale(){ # hb_stale <age-seconds-or-empty> <bound-seconds>
  case "${1:-}" in ''|*[!0-9]*) return 1 ;; esac
  [ "$1" -ge "$2" ]
}
hb_unknown(){ # hb_unknown <age-seconds-or-empty> ; true when the age could not be read at all
  case "${1:-}" in ''|*[!0-9]*) return 0 ;; esac
  return 1
}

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
  # A STOP IS FILED, NOT JUST PRINTED. The silence path must leave a marker naming the step, because a
  # refusal the verdict cannot see is the fault this whole change exists to end.
  printf '#!/usr/bin/env bash\nsleep 600\n' > "$tmp/silent2.sh"; chmod +x "$tmp/silent2.sh"
  marks="$(mktemp -d)"
  out=$(RUNNER_TEMP="$marks" ORION_STEP_NAME="A planted step the watchdog stopped" \
        bash "$0" --minutes 0.2 -- "$tmp/silent2.sh" 2>&1); got=$?
  marker="$marks/could-not-run/a-planted-step-the-watchdog-stopped.json"
  if [ "$got" = 3 ] && [ -f "$marker" ] && grep -q '"step": "A planted step the watchdog stopped"' "$marker" \
     && grep -q 'printed nothing for' "$marker"; then
    echo "PASS self-test: a silence stop files the sentence it printed against the step, so the verdict can say could-not-measure"
  else
    echo "SELF-TEST FAIL: a silence stop wrote no marker for its step (exit $got, marker $marker)"; printf '%s\n' "$out" | sed 's/^/    /'; rc=1
  fi
  # And with no name it says so instead of filing against a guess.
  marks2="$(mktemp -d)"
  out=$(unset ORION_STEP_NAME; RUNNER_TEMP="$marks2" bash "$0" --minutes 0.2 -- "$tmp/silent2.sh" 2>&1); got=$?
  if [ "$got" = 3 ] && [ -z "$(ls -A "$marks2/could-not-run" 2>/dev/null)" ] \
     && printf '%s' "$out" | grep -q "COULD-NOT-RECORD: ORION_STEP_NAME is not set"; then
    echo "PASS self-test: with no step name a silence stop says COULD-NOT-RECORD and files nothing"
  else
    echo "SELF-TEST FAIL: with no step name a silence stop did not say why it could not file (exit $got)"; rc=1
  fi
  rm -rf "$marks" "$marks2"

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
  # The heartbeat rule: stale means stale, fresh means fresh, and an unreadable age is not a fault to invent.
  if hb_stale 1800 1200; then echo "PASS self-test: a heartbeat 1800s old is stale against a 1200s bound"; else echo "SELF-TEST FAIL: a stale heartbeat was not called stale"; rc=1; fi
  if hb_stale 600 1200; then echo "SELF-TEST FAIL: a fresh heartbeat was called stale"; rc=1; else echo "PASS self-test: a heartbeat 600s old is not stale against a 1200s bound"; fi
  # THE RULE CHANGED ON 2026-12-28: an unreadable age is UNKNOWN, and unknown blocks the decision instead of
  # permitting it. The old case asserted the opposite and was the defect.
  if hb_unknown ""; then echo "PASS self-test: an unreadable heartbeat age is unknown, not alive"; else echo "SELF-TEST FAIL: an unreadable age was read as a known one"; rc=1; fi
  if hb_unknown 600; then echo "SELF-TEST FAIL: a readable age was called unknown"; rc=1; else echo "PASS self-test: a readable age is known"; fi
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
hb_bound=""
if [ -n "$HB_MINUTES" ]; then
  case "$HB_MINUTES" in ''|*[!0-9]*) echo "no-silence: --heartbeat-minutes must be a whole number of minutes" >&2; exit 2 ;; esac
  hb_bound=$((HB_MINUTES * 60))
  if [ "$hb_bound" -lt 60 ]; then echo "no-silence: --heartbeat-minutes $HB_MINUTES is under a minute, which measures nothing" >&2; exit 2; fi
  if [ -z "${GH_TOKEN:-}" ] || [ -z "${GITHUB_REPOSITORY:-}" ]; then
    echo "no-silence: --heartbeat-minutes was asked for but there is no GH_TOKEN or GITHUB_REPOSITORY, so the heartbeat cannot be read - refusing rather than watching nothing" >&2
    exit 2
  fi
fi
# A STEP THIS FILE STOPS DID NOT MEASURE THE TREE, AND UNTIL NOW THE RECORD COULD NOT SAY SO. Exit 3 is the
# same word to the API as exit 1, so every silence stop this file has ever made arrived in
# proof/iso-last-run.json as a plain failure - which is exactly why run 52542612970's step 77 ("Boot the ISO in
# QEMU and capture screenshots") cannot be attributed: its own harness wrote "ORION_BOOT_DRIVER result=pass
# ... exit=0" eight seconds before the step concluded failure, and nothing in the artifact says whether this
# file stopped it. The three stop paths below now file the same sentence they print through
# tools/ci/could-not-run.sh, under the step name the workflow gives them in ORION_STEP_NAME.
HELPER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/could-not-run.sh"
refuse(){ # refuse <sentence> - file it against this step and exit 3
  local sentence="$1" step="${ORION_STEP_NAME:-}"
  if [ -n "$step" ] && [ -f "$HELPER" ]; then
    bash "$HELPER" "$step" "$sentence" "could not measure" 3
  fi
  if [ -z "$step" ]; then
    printf 'COULD-NOT-RECORD: ORION_STEP_NAME is not set, so this stop cannot be filed against the step that hit it. The sentence, so it is not lost: %s\n' "$sentence" >&2
  fi
  exit 3
}

log="$(mktemp)"
last=0; quiet=0

"${CMD[@]}" > >(tee "$log") 2>&1 &
pid=$!
while kill -0 "$pid" 2>/dev/null; do
  sleep 5
  size=$(stat -c%s "$log" 2>/dev/null || echo 0)
  if [ "$size" -gt "$last" ]; then last="$size"; quiet=0; else quiet=$((quiet + 5)); fi
  if [ -n "$hb_bound" ] && [ $(( $(date +%s) % 60 )) -lt 5 ]; then
    hb_age="$(hb_age_seconds)"
    # AN AGE THAT COULD NOT BE READ IS NOT AN AGE THAT IS FINE. Before this, a token that expired mid-run or an
    # API call that failed made hb_age empty, hb_stale answered "not stale", and the one check that decides
    # whether to kill a step went quiet in the direction of "keep going" - the same defect as an empty result
    # reading green. It stops the step instead: a watchdog that cannot see is not a watchdog that approves.
    if hb_unknown "$hb_age"; then
      pkill -TERM -P "$pid" 2>/dev/null || true
      kill -TERM "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null
      rm -f "$log"
      refuse "COULD-NOT-RUN: the heartbeat age could not be read (no age came back from the branch), so whether this step is alive was not measured - and nothing cancels a step on silence when the watchdog cannot look. The step was stopped."
    fi
    if hb_stale "$hb_age" "$hb_bound"; then
      stage_note=""
      if [ -n "${ORION_STAGE_FILE:-}" ] && [ -s "${ORION_STAGE_FILE}" ]; then
        stage_note=" - last stage it named: $(tail -n 1 "$ORION_STAGE_FILE")"
      fi
      pkill -TERM -P "$pid" 2>/dev/null || true
      kill -TERM "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null
      rm -f "$log"
      refuse "COULD-NOT-RUN: the heartbeat stopped ${hb_age}s ago and has not moved for the ${HB_MINUTES} minute(s) this step allows, so the step was stopped - the step may still be printing, but nothing is proving it is alive${stage_note}"
    fi
  fi
  if [ "$quiet" -ge "$bound" ]; then
    # WHICH STAGE WAS SILENT, when the command says. A watchdog that reports only "the step was silent" leaves
    # the next person to guess which of a dozen phases it was in; the child writes its current phase to
    # $ORION_STAGE_FILE on every boundary, and the last line of that file is the answer.
    stage_note=""
    if [ -n "${ORION_STAGE_FILE:-}" ] && [ -s "${ORION_STAGE_FILE}" ]; then
      stage_note=" - last stage it named: $(tail -n 1 "$ORION_STAGE_FILE")"
    fi
    pkill -TERM -P "$pid" 2>/dev/null || true
    kill -TERM "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null
    rm -f "$log"
    refuse "COULD-NOT-RUN: ${CMD[*]} printed nothing for ${MINUTES} minute(s) (${bound}s), so it was stopped - a step silent that long is stuck, not slow, and this is not a finding about the tree${stage_note}"
  fi
done
wait "$pid"; rc=$?
rm -f "$log"
exit "$rc"
