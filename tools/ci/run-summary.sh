#!/usr/bin/env bash
# What this run set out to answer, and what it has to say about it, in the run's own summary.
#
# WHY. A boot-only run measures the boot menu and the desktop against an image that was built
# somewhere else. Its result is easy to misread in two directions: as covering the whole product
# when it only booted one disc, and as a verdict on the build when it built nothing. So the
# summary says which questions the run asked, in the same breath as the shape of the run.
#
# It prints what the run MEASURED, from the logs the boot tests left. When a line is not there
# it says so rather than implying the question was answered.
#
# Usage: bash tools/ci/run-summary.sh <stages> [<iso_run>]
set -uo pipefail

STAGES="${1:-all}"
ISO_RUN="${2:-}"
OUT="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

{
  echo "## What this run asked"
  echo
  case "$STAGES" in
    boot)
      echo "**The plain shape: no Android stage.** This run built nothing. It booted an image that was already built (run ${ISO_RUN:-unknown}) and measured the boot menu and the desktop on it. A green here says nothing about the Android shell, the installer or the first boot - those live in the runs that build the disc."
      echo
      echo "The questions it was dispatched to answer:"
      echo
      echo "1. Which window held the keyboard when the typing claim typed - the \`ORION_FOCUS\` line names the active window, the toplevel and the page's own focus, so the handoff can be fixed on the right side instead of guessed at."
      echo "2. What the console-startx gate declined for, on the fail-safe entry: the gate names the clause that stopped it, or says that every clause held and it still did not fire."
      echo "3. Whether each menu entry drew its screen or started its session - safe mode, recovery, the installer that asks, fail-safe graphics, and Utilities."
      ;;
    tail)
      echo "**The tail on an existing image.** This run built nothing; it installed the disc, booted the installed system, ran the first boot and the kernel stages on an image built elsewhere."
      ;;
    *)
      echo "**The release gate.** This run built the disc and measured it: the menu entries, the desktop, the install, the first boot and the kernel stages."
      ;;
  esac
  echo
  echo "## What it measured"
  echo
  if [ -s /tmp/serial.log ]; then
    focus="$(grep -a -o 'ORION_FOCUS [^|]*' /tmp/serial.log 2>/dev/null | tail -3)"
    if [ -n "$focus" ]; then
      echo "The keyboard, at the moment the typing claim read it:"
      echo '```'
      printf '%s\n' "$focus"
      echo '```'
    else
      echo "No \`ORION_FOCUS\` line is in the desktop boot's serial log, so this run did not reach the typing claim."
    fi
    gate="$(grep -a -i -o 'ORION_CONSOLE_STARTX[^|]*' /tmp/serial.log 2>/dev/null | tail -3)"
    if [ -n "$gate" ]; then
      echo
      echo "The console-startx gate:"
      echo '```'
      printf '%s\n' "$gate"
      echo '```'
    fi
  else
    echo "No serial log was left on the runner, so this run measured no boot."
  fi
  echo
  echo "The rows themselves are in the step logs and in the artifacts; this summary names the questions, not the answers."
} >> "$OUT" 2>/dev/null || true
exit 0
