#!/bin/sh
# THE ONE LINE A HEARTBEAT SAYS ABOUT TIME, so that two numbers can never be read as one.
#
# Measured 2026-12-29 on run 52542612970. The install step's heartbeat said
#   "firstboot [still in step 74, the first boot of the installed system: 8104s of 5400s, ...]"
# and a reader - this fleet's own push lane, at 18:18Z - read that as "the first boot has been
# running for 8104 seconds against a 5400-second ceiling", reported it as a bound that does not
# bite, and nearly had another lane patch a bound that does bite (install-test.sh compares
# fb_wait against FB_CEIL and breaks). What the number actually was: the SCRIPT was 8104 seconds
# old, and the label in force was the first boot's. Two populations, one number, and the wrong
# reading was the natural one.
#
# So the stage's elapsed and the script's total are separate words, and a bound with no recorded
# stage start says so instead of borrowing the script's age:
#
#   firstboot: 240s of 5400s (script 8104s), last sign of life 12s ago
#   firstboot: bound 5400s, stage start not recorded (script 8104s), last sign of life 12s ago
#   firstboot: 5700s of 5400s (script 8104s), last sign of life 12s ago - OVER ITS BOUND by 300s
#
# usage: beat-line.sh --bound N --label L --start EPOCH|none --now EPOCH --script N --life N
#        beat-line.sh --self-test
set -u

BOUND=""; LABEL=""; START=""; NOW=""; SCRIPT=""; LIFE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --bound) BOUND="${2:-}"; shift 2 ;;
    --label) LABEL="${2:-}"; shift 2 ;;
    --start) START="${2:-}"; shift 2 ;;
    --now) NOW="${2:-}"; shift 2 ;;
    --script) SCRIPT="${2:-}"; shift 2 ;;
    --life) LIFE="${2:-}"; shift 2 ;;
    --self-test) SELF=1; shift ;;
    *) echo "beat-line: unknown argument $1" >&2; exit 2 ;;
  esac
done

is_num(){ case "${1:-}" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }

line(){
  _b="${BOUND:-0}"; _l="${LABEL:-stage}"; _s="${SCRIPT:-0}"; _f="${LIFE:-0}"
  is_num "$_b" || _b=0
  is_num "$_s" || _s=0
  is_num "$_f" || _f=0
  if is_num "${START:-}" && [ "${START:-0}" -gt 0 ] && is_num "${NOW:-}" && [ "${NOW:-0}" -ge "${START}" ]; then
    _stage=$(( NOW - START ))
    printf '%s: %ss of %ss (script %ss), last sign of life %ss ago' "$_l" "$_stage" "$_b" "$_s" "$_f"
    # A bound that has been passed is said out loud, with the overrun, because the reader who needs
    # this line is asking "is this stuck" and the answer is not "look it up in the script".
    if [ "$_b" -gt 0 ] && [ "$_stage" -gt "$_b" ]; then
      printf ' - OVER ITS BOUND by %ss' "$(( _stage - _b ))"
    fi
  else
    # No stage start recorded: the old two-field record, or a caller that has not been updated.
    # It says so rather than printing the script's age where a stage's belongs.
    printf '%s: bound %ss, stage start not recorded (script %ss), last sign of life %ss ago' \
      "$_l" "$_b" "$_s" "$_f"
  fi
  printf '\n'
}

if [ "${SELF:-0}" = "1" ]; then
  ok=0; bad=0
  case_of(){
    want="$1"; shift
    got="$(line "$@")"
    case "$got" in
      *"$want"*) ok=$((ok+1)); echo "ok   $want" ;;
      *) bad=$((bad+1)); echo "FAIL wanted [$want] got [$got]" ;;
    esac
  }
  # The case that produced tonight's misreading: the script is far older than the stage.
  START=1000; NOW=1240; SCRIPT=8104; BOUND=5400; LABEL=firstboot; LIFE=12
  case_of "firstboot: 240s of 5400s (script 8104s), last sign of life 12s ago"
  case "$(line)" in
    *"240s of"*) ;;
    *) bad=$((bad+1)); echo "FAIL the stage's own elapsed is not printed" ;;
  esac
  case "$(line)" in
    *"8104s of 5400s"*) bad=$((bad+1)); echo "FAIL the script's age was printed as the stage's" ;;
    *) ok=$((ok+1)); echo "ok   the script's age is never printed as the stage's" ;;
  esac
  # A bound that has been passed says so, with the overrun.
  START=1000; NOW=6700; SCRIPT=9000
  case_of "5700s of 5400s (script 9000s)" 
  case_of "OVER ITS BOUND by 300s"
  # No stage start: the old record says it does not know, and still does not borrow the script's age.
  START=none; NOW=9000; SCRIPT=9000; BOUND=5400; LABEL=install
  case_of "install: bound 5400s, stage start not recorded (script 9000s)"
  case "$(line)" in
    *"9000s of"*) bad=$((bad+1)); echo "FAIL an unrecorded stage start borrowed the script's age" ;;
    *) ok=$((ok+1)); echo "ok   an unrecorded stage start does not borrow the script's age" ;;
  esac
  # A start in the future (clock skew) is not a negative elapsed.
  START=9500; NOW=9000
  case_of "stage start not recorded"
  echo "beat-line self-test: $ok ok, $bad failed"
  [ "$bad" = 0 ] || exit 1
  exit 0
fi

line
