#!/usr/bin/env bash
# EVERY STEP'S WORDS, IN ONE FILE THE VERDICT CAN READ, WITHOUT TOUCHING SIXTY-EIGHT STEPS.
#
# Measured 2026-12-29. Run 52534741190's Build ISO failed and the reason existed only in the job log, which
# answers "Must have admin rights" to anyone without one. The first attempt at a fix teed each long step's
# output by editing its run block - sixty-eight edits, and the first try broke the workflow file, which is
# how a run with zero jobs is born. So the tee lives here instead: the build job declares this script as the
# shell for every run step, GitHub writes each step's script to a temp file and calls this with its path, and
# one act copies the step's output to the job's step-words log while still printing it to the job log.
#
# The step's own identity comes from GITHUB_ACTION, which is the step's `id` when it has one - so a reader of
# the artifact can see where one step ended and the next began without any step cooperating.
#
# usage (as a shell template): shell: bash tools/ci/tee-step.sh {0}
set -uo pipefail
script="${1:?the script path GitHub wrote for this step}"
dir="${RUNNER_TEMP:-/tmp}/step-words"
mkdir -p "$dir"
log="$dir/job.log"
{
  printf '\n== step %s (%s) ==\n' "${GITHUB_ACTION:-unknown}" "$(date -u +%H:%M:%SZ)"
} >> "$log"
status=0
bash "$script" 2>&1 | tee -a "$log" || status=$?
# PIPESTATUS is lost through the ||, so ask the tee pipeline directly
printf '== step %s ended %s at %s ==\n' "${GITHUB_ACTION:-unknown}" "$status" "$(date -u +%H:%M:%SZ)" >> "$log"
exit "$status"
