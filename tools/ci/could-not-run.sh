#!/usr/bin/env bash
# A STEP THAT COULD NOT MEASURE SAYS SO IN A FILE, BECAUSE THE API CANNOT TELL IT FROM A FAILURE.
#
# GitHub records exit 3 as conclusion "failure" - the same word as exit 1 - so every COULD-NOT-RUN and
# COULD-NOT-MEASURE sentence this repository has written has been invisible in proof/iso-last-run.json, the
# one artifact a reader gets. Measured 2026-12-29, run 52514160900: the split job's install step ended in 42
# seconds against a 120-minute bound, which is its own COULD-NOT-MEASURE guard and nothing else, and the
# verdict listed it under failed_steps with no reason attached.
#
# So a refusing step calls this instead of echoing and exiting. One act, like long-step.sh: print the
# sentence, annotate the run page, put it in the step summary (the one place a person reads without a
# token), write the same sentence to a marker file the verdict job collects, and exit 3.
#
# The marker carries the step's own sentence, not just its name: a list of ids is a list of questions.
#
# usage: tools/ci/could-not-run.sh "<the step's own name, as the workflow spells it>" "<the sentence>" \
#          ["<annotation title>"] ["<exit code, 3 or 4; default 3>"]
#
# THE EXIT CODE IS THE SITE'S OWN. A script that refuses because the machine went away exits 4, and the
# verdict keeps that number, so the file says which kind of refusal it was. tools/ci/refuse.sh passes it;
# a workflow call site that passes nothing still gets 3, which is what every call site written before
# 2026-12-29 expects.
set -uo pipefail
name="${1:?pass the step name as the workflow spells it}"
sentence="${2:?pass the sentence a reader gets, in the step own words}"
title="${3:-could not run}"
code="${4:-3}"
case "$code" in
  3|4) ;;
  *) echo "could-not-run: the exit code must be 3 or 4 (got '$code')" >&2; exit 2 ;;
esac
dir="${RUNNER_TEMP:-/tmp}/could-not-run"
# THE MARKER DIRECTORY IS MADE AND THE MAKING IS CHECKED. Run 52542612970, 2026-12-29: the split job's
# guard refused with a bare exit 3 and /home/runner/work/_temp/could-not-run/ did not exist, so the
# verdict job's download found no path at all and the refusal was not in failed_steps, not in
# could_not_measure, nowhere. A refusal that cannot write its own record is invisible to the one
# artifact a reader gets. This file sets -u and not -e, so a failed mkdir used to be silent: it is
# named and fatal here.
if ! mkdir -p "$dir"; then
  echo "could-not-run: cannot create $dir, so this refusal cannot be recorded - it will not appear in the verdict" >&2
  echo "could-not-run: the sentence for this step follows anyway, so a reader of this log still has it" >&2
  echo "$sentence" >&2
  exit 2
fi
slug=$(printf '%s' "$name" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | sed -E 's/^-+//; s/-+$//' | cut -c1-90)
marker="$dir/${slug:-step}.json"
python3 - "$marker" "$name" "$sentence" "$code" <<'PY'
import json
import sys

path, name, sentence, code = sys.argv[1:5]
with open(path, 'w', encoding='utf-8') as f:
    json.dump({'step': name, 'sentence': sentence, 'exit': int(code)}, f, indent=2)
    f.write('\n')
PY
# A MARKER THAT SILENTLY FAILED TO WRITE IS WORSE THAN NO MARKER, because the verdict job reads this
# directory, finds nothing, and concludes nothing was refused. So the write is asserted, not assumed.
if [ ! -s "$marker" ]; then
  echo "could-not-run: the marker $marker was not written (or is empty), so this refusal would be invisible to the verdict job" >&2
  echo "could-not-run: the sentence follows, so this log still carries the reason even though the run does not" >&2
  echo "$sentence" >&2
  exit 2
fi
printf '%s\n' "$sentence"
echo "::error title=$title::$sentence"
{
  echo "### COULD-NOT-RUN: $name"
  echo ""
  echo "$sentence"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "marker written: $marker - the verdict job reads it into could_not_measure, so this step's reason survives the API's single word for both a refusal and a failure"
exit "$code"
