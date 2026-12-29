#!/usr/bin/env bash
# Say what a long step is doing, in a place a person can read WHILE it runs.
#
# WHY THIS EXISTS. On 2026-12-17 the ISO's disk install sat inside one step for hours and the only
# question anyone had - is it working or is it stuck - could not be answered. Two reasons, and both are
# in this file's shape:
#   1. The run's own log is not retrievable while the job runs. GET on the job's logs answers
#      BlobNotFound, so anything printed into the log is invisible for exactly the window that matters.
#      The repository is readable while the run runs, so a heartbeat goes there.
#   2. A step that says nothing and a step that is doing something slow look identical from outside. A
#      named phase is what tells them apart, and it survives the run as a file.
#
# THE CONTRACT, so a workflow step and a script agree without either knowing the other:
#   ORION_STAGE_FILE  a path the script appends "phase=... stage=... elapsed=..." to on every boundary.
#                     tools/ci/no-silence.sh reads its last line when the watchdog fires, so a silent
#                     step is reported as "silent in phase X" instead of "silent".
#   ORION_HEARTBEAT=1 the script may push one small file to the heartbeat branch every so often.
#                     Never required: no token, no network, a refused push are each a line and exit 0.
#
# USAGE, in a script that runs long:
#   source "$(dirname "$0")/../tools/ci/phase.sh"
#   orion_phase_start
#   orion_phase "booting the installed system"
#   orion_phase_tick                     # inside a long wait loop, prints and pushes at most every 60s
#
# Everything here is best effort by construction. A phase record that can fail a build gets deleted,
# and then there is no record at all - so nothing in this file returns non-zero.
#
#   bash tools/ci/phase.sh --self-test

ORION_PHASE_FILE="${ORION_STAGE_FILE:-}"
ORION_PHASE_START="${ORION_PHASE_START:-}"
ORION_PHASE_LAST="${ORION_PHASE_LAST:-none}"
ORION_PHASE_LAST_PUSH=0
ORION_PHASE_HELPER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

orion_phase_start() {
  [ -n "$ORION_PHASE_START" ] || ORION_PHASE_START=$(date +%s)
  return 0
}

orion_phase_elapsed() {
  [ -n "$ORION_PHASE_START" ] || ORION_PHASE_START=$(date +%s)
  echo $(( $(date +%s) - ORION_PHASE_START ))
}

# Write the phase to the file the watchdog reads. Appended, never truncated, so the last line is always
# the phase that was running when a step died - a truncated file would lose exactly that line.
orion_phase_record() {
  [ -n "$ORION_PHASE_FILE" ] || return 0
  printf '%s phase=%s stage=%s elapsed=%ss\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ORION_PHASE_LAST" "$ORION_PHASE_LAST" "$(orion_phase_elapsed)" \
    >> "$ORION_PHASE_FILE" 2>/dev/null || true
  return 0
}

# The repository, because the log is not readable while this runs. Rate limited by the caller's cadence:
# this never sleeps and never retries, so a slow or absent network costs one attempt and nothing else.
orion_phase_push() {
  [ -n "${ORION_HEARTBEAT:-}" ] || return 0
  bash "$ORION_PHASE_HELPER/heartbeat-push.sh" \
    --phase "$ORION_PHASE_LAST" --stage "$ORION_PHASE_LAST" --elapsed "$(orion_phase_elapsed)" \
    >/dev/null 2>&1 || true
  return 0
}

# GitHub records these separately from the downloadable log. An annotation
# establishes only that Actions received it; it does not guarantee delivery.
orion_phase_annotate() {
  [ "${GITHUB_ACTIONS:-}" = true ] || return 0
  local text="$ORION_PHASE_LAST"
  text="${text//%/%25}"
  text="${text//$'\r'/%0D}"
  text="${text//$'\n'/%0A}"
  printf '::notice title=ORION phase::%s\n' "$text"
}

# A phase boundary: name it, print it, record it, publish it.
orion_phase() {
  ORION_PHASE_LAST="$*"
  printf 'PHASE %s +%ss :: %s\n' "$(date -u +%H:%M:%S)" "$(orion_phase_elapsed)" "$*"
  # The log is not the record. A step that is killed takes its log's tail with it, and the publish
  # step then has nothing to read - run 51261841425's bound fired and the tree still recorded
  # "crashed". Every phase appends one line here, so the last line says how far this run got.
  if [ -n "${ORION_PROOF_STATUS:-}" ]; then
    printf '%s phase=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ORION_PHASE_LAST" >> "$ORION_PROOF_STATUS" 2>/dev/null || true
  fi
  orion_phase_record
  orion_phase_annotate
  orion_phase_push
  orion_beat_life
  return 0
}

# A tick inside a long wait: keeps the phase visible without inventing a new one. Prints at most once a
# minute and pushes at most once every five, so a loop that runs every second does not become the log.
orion_phase_tick() {
  local now; now=$(date +%s)
  [ $(( now - ORION_PHASE_LAST_PUSH )) -lt 60 ] && return 0
  ORION_PHASE_LAST_PUSH=$now
  printf 'PHASE %s +%ss :: %s (still working)\n' "$(date -u +%H:%M:%S)" "$(orion_phase_elapsed)" "$ORION_PHASE_LAST"
  orion_phase_record
  if [ $(( now % 300 )) -lt 60 ]; then orion_phase_push; fi
  orion_beat_life
  return 0
}

# A BEAT FROM ITS OWN CLOCK, FOR THE STEPS THAT WAIT. Measured 2026-12-27 on run 52122780460: the
# install step ran 4368s and its last heartbeat was at elapsed 675s, so for the last hour the phase
# line reported an hour-old truth and the step's death could not be placed anywhere inside it. A push
# the foreground makes is a push the foreground can stop making. So the beat runs in a subshell on its
# own clock and reads what it reports from three small files, because a subshell cannot see the
# parent's variables change after the fork:
#   $ORION_BEAT_DIR/phase  the phase the script last recorded (orion_phase and orion_phase_tick keep it)
#   $ORION_BEAT_DIR/life   the epoch of the last time the script did anything measurable
#   $ORION_BEAT_DIR/bound  "<seconds>|<label>" the wait this beat is counting against
# Every fire says the phase, then "[still in <label>: Ns of <bound>s, last sign of life Xs ago]". The
# sign-of-life number is the one that separates "working, slowly" from "stopped": it is measured from
# the last real action, not from the clock.
ORION_BEAT_DIR="${ORION_BEAT_DIR:-${TMPDIR:-/tmp}/orion-beat}"
orion_beat_life(){
  mkdir -p "$ORION_BEAT_DIR" 2>/dev/null || return 0
  printf '%s\n' "${ORION_PHASE_LAST:-none}" > "$ORION_BEAT_DIR/phase" 2>/dev/null || true
  date +%s > "$ORION_BEAT_DIR/life" 2>/dev/null || true
  return 0
}
orion_beat_bound(){ # <seconds> <label>
  mkdir -p "$ORION_BEAT_DIR" 2>/dev/null || return 0
  # THE STAGE'S OWN START IS RECORDED, because without it the only clock this beat has is the
  # script's, and printing the script's age against a stage's ceiling is what made run
  # 52542612970's heartbeat say "the first boot: 8104s of 5400s" about a first boot that had just
  # started. The reader took the natural reading and reported a bound that does bite as one that
  # does not. Three fields now, and beat-line.sh keeps the two numbers apart.
  printf '%s|%s|%s\n' "${1:-0}" "${2:-stage}" "$(date +%s)" > "$ORION_BEAT_DIR/bound" 2>/dev/null || true
  return 0
}
orion_beat_push(){
  local bound=0 label=stage start=none phase life now now_epoch out
  [ -r "$ORION_BEAT_DIR/bound" ] && { IFS='|' read -r bound label start < "$ORION_BEAT_DIR/bound" || true; }
  phase=$(cat "$ORION_BEAT_DIR/phase" 2>/dev/null || echo "${ORION_PHASE_LAST:-none}")
  life=$(cat "$ORION_BEAT_DIR/life" 2>/dev/null || date +%s)
  now=$(orion_phase_elapsed)
  now_epoch=$(date +%s)
  local beat
  beat=$(sh "$ORION_PHASE_HELPER/beat-line.sh" --bound "${bound:-0}" --label "${label:-stage}" \
    --start "${start:-none}" --now "$now_epoch" --script "$now" \
    --life "$(( now_epoch - ${life:-$now_epoch} ))" 2>/dev/null) || beat="${label:-stage}: bound ${bound:-0}s, stage start not recorded (script ${now}s)"
  out=$(bash "$ORION_PHASE_HELPER/heartbeat-push.sh" \
    --phase "${phase} [still in ${beat}]" \
    --stage "${ORION_PHASE_LAST:-none}" --elapsed "$now" 2>&1) || true
  # A PUSH THAT SAID NOTHING IS STILL A RECORD. heartbeat-push.sh exits 0 when it cannot reach the
  # branch and prints why; that reason used to go nowhere, so a beat that had died looked exactly like
  # a step with nothing to say. It goes to the phase file now, where the watchdog and a reader look.
  if [ -n "${out:-}" ]; then
    printf '%s beat=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-240)" \
      >> "${ORION_PHASE_FILE:-/dev/null}" 2>/dev/null || true
  fi
  return 0
}
orion_beat_start(){
  [ -n "${ORION_HEARTBEAT:-}" ] || return 0
  [ -n "${ORION_BEAT_PID:-}" ] && orion_beat_stop
  ORION_BEAT_STOP="$ORION_BEAT_DIR/stop"; rm -f "$ORION_BEAT_STOP"
  # The sleep belongs to the beat and the beat owns it: a bare sleep inside the subshell is not
  # interruptible, so killing the subshell leaves the sleep running and a `wait` on it then sits out
  # the rest of that sleep. Measured 2026-12-27 while testing this block: a stop that should take
  # milliseconds blocked for the remainder of a nine-hundred-second sleep. A stop that can hang the
  # step it was added to make readable is worse than the silence it replaced.
  (
    _ob_sleep=""
    trap 'kill "$_ob_sleep" 2>/dev/null; exit 0' TERM INT
    while [ ! -e "$ORION_BEAT_STOP" ]; do
      sleep "${ORION_BEAT_SECS:-180}" & _ob_sleep=$!
      wait "$_ob_sleep" 2>/dev/null
      [ -e "$ORION_BEAT_STOP" ] && break
      orion_beat_push
    done
  ) &
  ORION_BEAT_PID=$!
  return 0
}
orion_beat_stop(){
  [ -n "${ORION_BEAT_STOP:-}" ] && : > "$ORION_BEAT_STOP"
  # No `wait`: the trap above is what ends the sleep.
  [ -n "${ORION_BEAT_PID:-}" ] && kill "$ORION_BEAT_PID" 2>/dev/null
  ORION_BEAT_PID=""
  return 0
}

# Guarded so that sourcing this file from its own self-test cannot re-enter it. `source` passes the
# caller's positional parameters through, so `source "$0" orion-phase-lib` inside the block below would see --self-test
# and run the self-test again, recursively: the test then HANGS instead of failing, which looks like work
# in progress and is worse than a red. Hence the sentinel as well as the argument, and the dummy argument
# on every source call in the test.
if [ "${1:-}" = "--self-test" ] && [ -z "${ORION_PHASE_SELF:-}" ]; then
  ORION_PHASE_SELF=1
  rc=0
  tmp=$(mktemp -d)
  # A phase is written where the watchdog looks, and the file keeps the LAST phase, which is the one a
  # dead step was in.
  ( ORION_STAGE_FILE="$tmp/stage.txt"; source "$0" orion-phase-lib; orion_phase_start; orion_phase "first thing"; orion_phase "second thing" )
  last=$(tail -1 "$tmp/stage.txt" 2>/dev/null)
  case "$last" in
    *"phase=second thing"*) : ;;
    *) echo "SELF-TEST FAIL: the stage file's last line is not the last phase: $last"; rc=1 ;;
  esac
  grep -q "phase=first thing" "$tmp/stage.txt" 2>/dev/null || { echo "SELF-TEST FAIL: the first phase was not recorded, so a file with only the last line cannot show what came before"; rc=1; }
  # A tick inside a long wait prints something and does not invent a phase.
  out=$( ORION_STAGE_FILE="$tmp/tick.txt"; source "$0" orion-phase-lib; orion_phase_start; orion_phase "waiting"; ORION_PHASE_LAST_PUSH=0; orion_phase_tick )
  printf '%s' "$out" | grep -q "still working" || { echo "SELF-TEST FAIL: a tick said nothing, so a long wait is still silent"; rc=1; }
  printf '%s' "$out" | grep -q "phase=waiting" && { echo "SELF-TEST FAIL: a tick invented a phase name"; rc=1; }
  # No stage file set, no heartbeat set: still silent-safe, still exit 0. A step that does not opt in
  # must not be broken by this file existing.
  ( unset ORION_STAGE_FILE; source "$0" orion-phase-lib; orion_phase "no file, no heartbeat" >/dev/null ) || { echo "SELF-TEST FAIL: a script with neither variable set returned non-zero"; rc=1; }
  # The heartbeat push is optional and its absence is a no-op, not an error.
  ( ORION_STAGE_FILE="$tmp/x.txt"; ORION_HEARTBEAT=1; source "$0" orion-phase-lib; orion_phase "no token" >/dev/null ) || { echo "SELF-TEST FAIL: a heartbeat with no token returned non-zero"; rc=1; }
  rm -rf "$tmp"
  [ "$rc" = 0 ] && echo "PASS self-test: a phase is recorded where the watchdog looks, the file keeps every phase and ends on the last one, a tick speaks without inventing a phase, and neither variable being set is an error"
  exit "$rc"
fi
