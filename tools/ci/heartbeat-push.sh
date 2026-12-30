#!/usr/bin/env bash
# Write one small heartbeat file to a branch nothing watches, so a person can see what a long step is doing
# while it is doing it.
#
# WHY. On 2026-12-17 the ISO's disk install sat inside one step for five hours and nobody could say whether it
# was working. The run's own log is not retrievable while the job runs (the API answers BlobNotFound), so a
# heartbeat printed into that log is invisible for exactly the window that matters. The repository is readable
# while the run runs and it survives the run, so the repository is the surface.
#
# THE RULES IT KEEPS
#   1. Its own branch (default heartbeat/iso), never main. One small file, overwritten each time, so it never
#      grows and never puts a commit on the branch people read.
#   2. Best effort by construction: a missing token, a refused push, a network that is not there - each exits 0
#      with a line saying what did not happen. A heartbeat that can fail an install gets turned off, and then it
#      reports nothing at all.
#   3. It reports the stage, not only that something is alive.
#
# The decision this makes, and the only one worth testing: whether the write is a CREATE of the branch and the
# file, or an UPDATE of a file that is already there. --dry-run prints the requests it would make so the test
# can assert on them instead of on a fake curl.
#
# WHICH RUN THE RECORD IS ABOUT. The record carries one run id, and it must be the id of the run it describes,
# not the id of whoever wrote it. Those are the same thing for every beat written from inside the run. They are
# not the same for a beat written by the workflow that says a run was cancelled: that is a separate run of its
# own, so on 2026-12-28 the record for run 52227991756 came to name 52241846326 - the notifier - and a reader
# asking "which run is this about" got an id that never built anything. --run-id names the run being described.
#
# Usage:
#   GH_TOKEN=... GITHUB_REPOSITORY=aethongroup/orion-os \
#     bash tools/ci/heartbeat-push.sh --phase "stage 4h: kernel update" --stage kernel --elapsed 3200
#   GH_TOKEN=... bash tools/ci/heartbeat-push.sh --run-id 52227991756 --phase "cancelled (...)" --stage cancelled
#   bash tools/ci/heartbeat-push.sh --self-test
set -uo pipefail

BRANCH="${ORION_HEARTBEAT_BRANCH:-heartbeat/iso}"
FILE="${ORION_HEARTBEAT_FILE:-heartbeat/iso.json}"
BASE="${ORION_HEARTBEAT_BASE:-main}"
API="${GITHUB_API_URL:-https://api.github.com}"
REPO="${GITHUB_REPOSITORY:-}"
TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
# The run this record is ABOUT. Inside the run that is this run; from a notifier it is the run being noted.
SUBJECT_RUN="${ORION_RUN_ID:-${GITHUB_RUN_ID:-0}}"

PHASE=""; STAGE=""; ELAPSED=""; DRY=0; SELF=0
# The rows this run has already made, pushed with the heartbeat. A cancelled run used to lose
# every stage it had measured: run 51628851517 was cancelled four hours in and left no artifact
# and no log, so the stages it had passed were gone with it. The rows are small and they are the
# thing a reader needs, so they travel on the same branch as the heartbeat.
ROWS_FILE=""
ROWS_PATH="${ORION_ROWS_PATH:-heartbeat/iso-rows.txt}"
# The stage's own log, tail only, on the same branch. The install logs were uploaded by a workflow
# step that runs AFTER the install step, so a run cancelled at the next step left no install log at
# all - run 51913154277's install failure cannot be named for exactly that reason, and the same
# blank cost a ninety-minute wait twice. The tail travels with the heartbeat, so a run that is
# stopped keeps what its own console said up to the stop.
LOG_FILE=""
LOG_PATH="${ORION_LOG_PATH:-heartbeat/iso-stage.log}"
LOG_BYTES="${ORION_LOG_BYTES:-20000}"
# THE STEP'S OWN WORDS, ON THE BRANCH, WHILE IT RUNS. Run 52645634462, 2026-12-30: the install step ran
# three hours forty minutes and ended in failure, and its own log - the stdout of the step, not the
# guest's serial - existed only in install-logs/install-step.log on a runner that was about to be torn
# down. The step that keeps it is downstream of the step that failed, and on a cancelled run the runner
# dies before the keeper runs: run 52096723858's job log came back BlobNotFound with the installer's tail
# and the cap table gone. A file that only exists on the runner is a file that exists until the runner
# does not. So the tail of the step's own log travels on every beat, on its own path, and a run that is
# killed still says what it was doing.
STEP_LOG=""
STEP_LOG_PATH="${ORION_STEP_LOG_PATH:-heartbeat/iso-step.txt}"
STEP_LOG_BYTES="${ORION_STEP_LOG_BYTES:-20000}"
ASSUME_REF=""; ASSUME_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --run-id) SUBJECT_RUN="${2:-}"; shift 2 ;;
    --phase) PHASE="${2:-}"; shift 2 ;;
    --stage) STAGE="${2:-}"; shift 2 ;;
    --elapsed) ELAPSED="${2:-}"; shift 2 ;;
    --rows-file) ROWS_FILE="${2:-}"; shift 2 ;;
    --log-file) LOG_FILE="${2:-}"; shift 2 ;;
    --log-bytes) LOG_BYTES="${2:-}"; shift 2 ;;
    --log-path) LOG_PATH="${2:-}"; shift 2 ;;
    --step-log) STEP_LOG="${2:-}"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --assume-ref) ASSUME_REF="${2:-}"; shift 2 ;;
    --assume-file) ASSUME_FILE="${2:-}"; shift 2 ;;
    --self-test) SELF=1; shift ;;
    *) echo "heartbeat-push: unknown argument $1" >&2; exit 2 ;;
  esac
done

say() { printf 'heartbeat: %s\n' "$*"; }

body_json() {
  printf '{"at":"%s","run":"%s","job":"%s","phase":"%s","stage":"%s","elapsed":%s}' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${SUBJECT_RUN:-0}" "${GITHUB_JOB:-unknown}" \
    "$(printf '%s' "$PHASE" | sed 's/\\/\\\\/g; s/"/\\"/g')" \
    "$(printf '%s' "$STAGE" | sed 's/\\/\\\\/g; s/"/\\"/g')" "${ELAPSED:-0}"
}

push_heartbeat() {
  if [ -z "$TOKEN" ]; then say "no GH_TOKEN in this step, so nothing would be written - the run keeps its own log and that is all"; return 0; fi
  if [ -z "$REPO" ]; then say "no GITHUB_REPOSITORY, so there is no repository to write a heartbeat into"; return 0; fi
  local auth="Authorization: Bearer $TOKEN" base_sha file_sha body payload
  body=$(body_json)

  # 1. Does the branch exist? In a dry run the caller says so; otherwise it is read.
  local ref_exists=0
  if [ "$DRY" = "1" ]; then
    [ "$ASSUME_REF" = "exists" ] && ref_exists=1
  elif curl -sf -H "$auth" "$API/repos/$REPO/git/ref/heads/$BRANCH" >/dev/null 2>&1; then
    ref_exists=1
  fi

  if [ "$ref_exists" = "0" ]; then
    if [ "$DRY" = "1" ]; then
      printf 'would POST %s/repos/%s/git/refs ref=refs/heads/%s base=%s\n' "$API" "$REPO" "$BRANCH" "$BASE"
    else
      base_sha=$(curl -sf -H "$auth" "$API/repos/$REPO/git/ref/heads/$BASE" 2>/dev/null | sed -n 's/.*"sha"[[:space:]]*:[[:space:]]*"\([0-9a-f]*\)".*/\1/p' | head -1)
      if [ -z "$base_sha" ]; then say "could not read $BASE, so $BRANCH was not created and nothing was written"; return 0; fi
      if curl -sf -X POST -H "$auth" -H 'Accept: application/vnd.github+json' \
           -d "{\"ref\":\"refs/heads/$BRANCH\",\"sha\":\"$base_sha\"}" "$API/repos/$REPO/git/refs" >/dev/null 2>&1; then
        say "created $BRANCH at ${base_sha:0:12}"
      else
        say "could not create $BRANCH, so this heartbeat has nowhere to go"; return 0
      fi
    fi
  fi

  PAYLOAD_TEXT="$body"
  put_current || return 0
  # The rows, if the caller has any: same branch, one small text file, replaced each time.
  if [ -n "${ROWS_FILE:-}" ] && [ -f "${ROWS_FILE:-}" ]; then
    FILE="$ROWS_PATH"
    # THE FILE NAMES THE RUN THAT WROTE IT. The verdict job falls back to this file when a run's own install
    # proof carries no table, and on 2026-12-27 run 52119780162 published yesterday's rows as its own because
    # this file carried no run id to refuse them by. One header line, written by the run that beats, is what
    # makes "whose rows are these" answerable instead of a guess.
    PAYLOAD_TEXT="$(printf '# run %s\n' "${SUBJECT_RUN:-0}"; cat "$ROWS_FILE")"
    put_current
  fi
  # The stage's log, tail only, replaced each time for the same reason: a file that only grows
  # would put a commit of unbounded size on a branch that is read while the run is going.
  if [ -n "${LOG_FILE:-}" ] && [ -f "${LOG_FILE:-}" ]; then
    FILE="$LOG_PATH"
    PAYLOAD_TEXT="$(tail -c "${LOG_BYTES:-20000}" "$LOG_FILE" 2>/dev/null)"
    [ -n "$PAYLOAD_TEXT" ] && put_current
  fi
  # The step's own stdout, on its own path, for the same reason and with the same cap: a reader who
  # wants the install's words during the run opens this file, and a run that is cancelled or whose
  # runner dies still leaves them here.
  if [ -n "${STEP_LOG:-}" ] && [ -f "${STEP_LOG:-}" ]; then
    FILE="$STEP_LOG_PATH"
    PAYLOAD_TEXT="$(tail -c "${STEP_LOG_BYTES:-20000}" "$STEP_LOG" 2>/dev/null)"
    [ -n "$PAYLOAD_TEXT" ] && put_current
  fi
  return 0
}

# One file on the heartbeat branch: create it or replace it by sha. Reads $FILE and $PAYLOAD_TEXT.
put_current() {
  local auth="Authorization: Bearer $TOKEN"
  # 2. The file is replaced, never appended. Its sha is what makes the write an update rather than a second file.
  local file_exists=0
  if [ "$DRY" = "1" ]; then
    [ "$ASSUME_FILE" = "exists" ] && file_exists=1
    file_sha="filesha1234"
  else
    file_sha=$(curl -sf -H "$auth" "$API/repos/$REPO/contents/$FILE?ref=$BRANCH" 2>/dev/null | sed -n 's/.*"sha"[[:space:]]*:[[:space:]]*"\([0-9a-f]*\)".*/\1/p' | head -1)
    [ -n "$file_sha" ] && file_exists=1
  fi

  payload=$(printf '{"message":"heartbeat %s","branch":"%s","content":"%s"%s}' \
    "${STAGE:-stage}" "$BRANCH" "$(printf '%s' "$PAYLOAD_TEXT" | base64 | tr -d '\n')" \
    "$([ "$file_exists" = "1" ] && printf ',"sha":"%s"' "$file_sha")")

  if [ "$DRY" = "1" ]; then
    if [ "$file_exists" = "1" ]; then
      printf 'would PUT %s/repos/%s/contents/%s branch=%s sha=%s\n' "$API" "$REPO" "$FILE" "$BRANCH" "$file_sha"
    else
      printf 'would PUT %s/repos/%s/contents/%s branch=%s create\n' "$API" "$REPO" "$FILE" "$BRANCH"
    fi
    printf 'would send %s\n' "$PAYLOAD_TEXT"
    return 0
  fi

  if curl -sf -X PUT -H "$auth" -H 'Accept: application/vnd.github+json' -d "$payload" \
       "$API/repos/$REPO/contents/$FILE" >/dev/null 2>&1; then
    say "wrote $FILE on $BRANCH: phase '${PHASE:-none}', stage '${STAGE:-none}', ${ELAPSED:-0}s"
  else
    say "the write was refused; the run carries on and the log is still the only record"
  fi
  return 0
}

if [ "$SELF" = "1" ]; then
  rc=0
  out=$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --dry-run --assume-ref absent --assume-file absent --phase "stage 4h" --stage kernel --elapsed 3200 2>&1)
  printf '%s\n' "$out" | grep -q 'would POST .*git/refs ref=refs/heads/heartbeat/iso' || { echo "SELF-TEST FAIL: a missing branch is not created"; rc=1; }
  printf '%s\n' "$out" | grep -q 'would PUT .*contents/heartbeat/iso.json branch=heartbeat/iso create' || { echo "SELF-TEST FAIL: a missing file is not created"; rc=1; }
  out=$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --dry-run --assume-ref exists --assume-file exists --phase "stage 5" --stage boot --elapsed 3400 2>&1)
  printf '%s\n' "$out" | grep -q 'would POST' && { echo "SELF-TEST FAIL: an existing branch was created again"; rc=1; }
  printf '%s\n' "$out" | grep -q 'would PUT .*sha=filesha1234' || { echo "SELF-TEST FAIL: an existing file is not updated by sha, so the write would be a second file"; rc=1; }
  printf '%s\n' "$out" | grep -q '"stage":"boot"' || { echo "SELF-TEST FAIL: the body does not carry the stage"; rc=1; }
  rowsf=$(mktemp); printf 'stage-a|proven\nstage-b|failed\n' > "$rowsf"
  out=$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --dry-run --assume-ref exists --assume-file exists --rows-file "$rowsf" --phase "stage 5" --stage boot --elapsed 3400 2>&1)
  printf '%s\n' "$out" | grep -q 'contents/heartbeat/iso-rows.txt' || { echo "SELF-TEST FAIL: the rows file is not written to the branch"; rc=1; }
  # The header is the whole point: without a run id in it, a fallback reader cannot tell whose rows these are,
  # and on 2026-12-27 that is how yesterday's table became run 52119780162's own.
  out=$(GITHUB_RUN_ID=777 GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --dry-run --assume-ref exists --assume-file exists --rows-file "$rowsf" --phase "stage 5" --stage boot --elapsed 3400 2>&1)
  printf '%s\n' "$out" | grep -q 'would send # run 777' || { echo "SELF-TEST FAIL: the rows file on the branch does not name the run that wrote it"; rc=1; }
  # The step's own words: its own path, its own tail, and nothing written when there is no file yet.
  stepf=$(mktemp); printf 'install: stage 4f, row firstboot-no-network-card failed\n' > "$stepf"
  out=$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --dry-run --assume-ref exists --assume-file exists --step-log "$stepf" --phase "stage 4f" --stage install --elapsed 900 2>&1)
  printf '%s\n' "$out" | grep -q 'contents/heartbeat/iso-step.txt' || { echo "SELF-TEST FAIL: the step's own log does not reach the branch, so a cancelled run still loses its words"; rc=1; }
  printf '%s\n' "$out" | grep -q 'row firstboot-no-network-card failed' || { echo "SELF-TEST FAIL: the step log's own words are not what was sent"; rc=1; }
  out=$(GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --dry-run --assume-ref exists --assume-file exists --step-log /nonexistent/step.log --phase x --stage y --elapsed 1 2>&1)
  printf '%s\n' "$out" | grep -q 'contents/heartbeat/iso-step.txt' && { echo "SELF-TEST FAIL: a step log that is not there was still written to the branch"; rc=1; }
  rm -f "$stepf"
  # A record written by a notifier must name the run it is about, not itself: 2026-12-28, run 52241846326 wrote
  # the cancellation note for run 52227991756 and the record came to name the notifier.
  out=$(GITHUB_RUN_ID=777 GH_TOKEN=t GITHUB_REPOSITORY=o/r bash "$0" --run-id 555 --dry-run --assume-ref exists --assume-file exists --rows-file "$rowsf" --phase "cancelled (in run 555)" --stage cancelled --elapsed 0 2>&1)
  printf '%s\n' "$out" | grep -q '"run":"555"' || { echo "SELF-TEST FAIL: --run-id does not name the run the record is about"; rc=1; }
  printf '%s\n' "$out" | grep -q 'would send # run 555' || { echo "SELF-TEST FAIL: the rows header names the describer rather than the described run"; rc=1; }
  printf '%s\n' "$out" | grep -q '"run":"777"' && { echo "SELF-TEST FAIL: the notifier's own id still reaches the record"; rc=1; }
  rm -f "$rowsf"
  out=$(env -u GH_TOKEN -u GITHUB_TOKEN GITHUB_REPOSITORY=o/r bash "$0" --dry-run --phase x --stage y --elapsed 1 2>&1); got=$?
  [ "$got" = "0" ] || { echo "SELF-TEST FAIL: no token exited $got"; rc=1; }
  printf '%s\n' "$out" | grep -q 'no GH_TOKEN' || { echo "SELF-TEST FAIL: no token does not say so"; rc=1; }
  if [ "$rc" = "0" ]; then
    echo "PASS self-test: a missing branch and file are created, an existing one is updated by sha rather than created again, the body carries the stage, --run-id names the run the record is about rather than the run that wrote it, and no token is a no-op that says so and exits 0"
  fi
  exit "$rc"
fi

push_heartbeat
exit 0
