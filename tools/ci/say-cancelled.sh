#!/usr/bin/env bash
# Say that this run was cancelled, in the two places that outlive the log.
#
# WHY. Run 51628851517 was cancelled three hours in. Its job log then answered BlobNotFound
# and no artifact had been uploaded, so the one sentence that explains a cancellation was
# written into a file that no longer existed - and so were the stages the run had already
# measured. A cancelled run is not a verdict about the product, and it must not be a silence
# either: the step summary is kept with the run, and the heartbeat branch is readable while
# the run is alive and after it is dead.
#
# WHICH RUN. This script usually runs in a DIFFERENT run from the one it is noting - the workflow_run notifier
# is a run of its own - so the run id this script would write by default is the notifier's, not the cancelled
# run's. On 2026-12-28 the note for run 52227991756 was written by run 52241846326 and the heartbeat record came
# to name the notifier. The third argument is the run being described; it defaults to this run's id.
#
# Usage: bash tools/ci/say-cancelled.sh "<where it was cancelled>" ["<extra line>"] [<run id being described>]
set -uo pipefail

WHERE="${1:-in this job}"
EXTRA="${2:-}"
SUBJECT_RUN="${3:-${ORION_RUN_ID:-${GITHUB_RUN_ID:-0}}}"
ROWS="${ORION_ROWS_FILE:-/tmp/orion-install-rows.txt}"
HERE="$(cd "$(dirname "$0")" && pwd)"

LINE="CANCELLED: this run did not finish ($WHERE). A run is cancelled when a newer run arrives in the same concurrency group, or when a person stops it. Nothing here is a verdict about the product: a cancelled run measured nothing it did not already print."
[ -n "$EXTRA" ] && LINE="$LINE $EXTRA"

# 1. The run page keeps a step summary; the log of a cancelled job does not survive.
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    printf '## Run cancelled\n\n'
    printf '%s\n\n' "$LINE"
    if [ -f "$ROWS" ]; then
      printf '### The rows this run had made before it was stopped\n\n```\n'
      cat "$ROWS"
      printf '```\n'
    else
      printf 'No rows file was on the runner, so this run had not reached the install stage.\n'
    fi
  } >> "$GITHUB_STEP_SUMMARY" 2>/dev/null || true
fi

# 2. The heartbeat branch is the only surface readable while a run is alive and after it dies.
ROWS_ARG=()
[ -f "$ROWS" ] && ROWS_ARG=(--rows-file "$ROWS")
bash "$HERE/heartbeat-push.sh" --run-id "$SUBJECT_RUN" --phase "cancelled ($WHERE)" --stage cancelled \
  --elapsed "${ORION_ELAPSED:-0}" "${ROWS_ARG[@]}" >/dev/null 2>&1 || true

echo "$LINE"
exit 0
