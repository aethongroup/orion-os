#!/usr/bin/env bash
# The beat that keeps a long step readable must fire on its OWN clock, and a push that fails must say so.
#
# WHY THIS TEST EXISTS. Run 52122780460 spent 4368s in the install step and its last heartbeat was at
# elapsed 675s. The loop that was supposed to push every 300s did not, and nothing recorded that it had
# stopped - the phase line simply went on reporting an hour-old truth. A beat whose only owner is the
# foreground is a beat that stops when the foreground stops, and a push whose failure goes to /dev/null
# is indistinguishable from a step with nothing to say. Both of those are cheap to test and expensive to
# discover, so this runs before the long step rather than after it.
#
#   bash build/tests/install-beat.sh
#
# Exit 0 when the beat fires while the foreground is idle, its sentence carries the wait and the bound
# and a sign-of-life number that grows, and a missing push script lands in the stage file. Exit 1 with
# the failing assertion named, otherwise.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the beat cannot be tested"; exit 1; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/build" "$TMP/tools/ci"

# The block, taken from the script that runs it rather than copied here: a test of a copy proves the copy.
awk '/^# A BEAT FROM ITS OWN CLOCK/{on=1} /^MACHINE_LOST_AFTER=/{on=0} on' "$SRC" > "$TMP/build/beat.sh"
if [ ! -s "$TMP/build/beat.sh" ]; then
  echo "FAIL: the beat block could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"
  exit 1
fi
for fn in beat_life beat_bound beat_push beat_start beat_stop; do
  grep -q "^${fn}(){" "$TMP/build/beat.sh" || fail "the block does not define ${fn}()"
done

cat > "$TMP/build/driver.sh" <<'DRIVER'
set -uo pipefail
START_TS=$(date +%s)
# The block finds its sibling as $HERE/../tools/ci/beat-line.sh, so the driver says where the block is.
HERE=$(cd "$(dirname "$BEAT_BLOCK")" && pwd)
WORK=$(mktemp -d); STAGE_FILE="$WORK/stage.txt"; ROWS_TMP="$WORK/rows.txt"
LAST_PHASE=""; LAST_STAGE="install"; ORION_HEARTBEAT=1; ORION_BEAT_SECS=1
source "$BEAT_BLOCK"
rows_write(){ :; }
# stage_write is the real one's shape, because the beat's life file is written from it.
stage_write(){
  { printf '%s phase=%s stage=%s elapsed=%ss\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${LAST_PHASE:-none}" "${LAST_STAGE:-none}" "$(( $(date +%s) - START_TS ))"; } >> "$STAGE_FILE" 2>/dev/null || true
  beat_life
}
note(){ LAST_PHASE="$*"; stage_write; }
note "installing (waiting for the installer to finish and reboot, up to 5400s)"
beat_bound 5400 "step 74, the disk install"
beat_start
sleep "${IDLE_SECS:-3}"
beat_stop
cat "$STAGE_FILE"
DRIVER

# THE BLOCK DELEGATES ITS SENTENCE TO tools/ci/beat-line.sh, and this test must give it the real one:
# 1fec1649 moved the arithmetic there so the stage's age and the script's age could not be read as one
# number, and this test went on extracting only the block - so the block took its "stage start not
# recorded" fallback, the sentence lost "of 5400s" and "last sign of life", and every ISO run since
# died here in six minutes. The tool is COPIED FROM THE TREE, like the block, so a test of a copy
# cannot pass while the real one is broken.
[ -f "$ROOT/tools/ci/beat-line.sh" ] || { echo "FAIL: $ROOT/tools/ci/beat-line.sh is not there, so the beat's sentence cannot be produced at all"; exit 1; }
cp "$ROOT/tools/ci/beat-line.sh" "$TMP/tools/ci/beat-line.sh"

cat > "$TMP/tools/ci/heartbeat-push.sh" <<'STUB'
#!/usr/bin/env bash
echo "would push: $*"
STUB

OUT=$(BEAT_BLOCK="$TMP/build/beat.sh" IDLE_SECS=3 bash "$TMP/build/driver.sh" 2>/dev/null)

BEATS=$(printf '%s\n' "$OUT" | grep -c 'still in step 74, the disk install' || true)
[ "${BEATS:-0}" -ge 2 ] && pass "the beat fired ${BEATS} time(s) in 3s while the foreground did nothing" \
  || fail "the beat fired ${BEATS:-0} time(s) in 3s of an idle foreground; a beat the foreground owns is the defect this test exists for"

printf '%s\n' "$OUT" | grep -q 'of 5400s' || fail "the beat's sentence does not carry the wait's bound (of 5400s)"
printf '%s\n' "$OUT" | grep -q 'last sign of life' || fail "the beat's sentence does not carry a sign-of-life number"
# The fallback says so in its own words; naming it here means a missing sibling is a finding about the
# sibling and not a puzzle about the wording.
printf '%s\n' "$OUT" | grep -q 'stage start not recorded' && fail "the beat took its fallback: tools/ci/beat-line.sh was not reached, so the sentence the run prints is not the one this test is reading" || true

# The sign of life must be measured from the last real action, so it grows while the foreground is idle.
first=$(printf '%s\n' "$OUT" | grep -o 'last sign of life [0-9]*s' | head -1 | grep -o '[0-9]*' | head -1)
last=$(printf '%s\n' "$OUT" | grep -o 'last sign of life [0-9]*s' | tail -1 | grep -o '[0-9]*' | head -1)
if [ -n "${first:-}" ] && [ -n "${last:-}" ] && [ "$last" -gt "$first" ]; then
  pass "the sign-of-life number grew from ${first}s to ${last}s while nothing happened, so a stuck step cannot read as a live one"
else
  fail "the sign-of-life number did not grow (${first:-none} -> ${last:-none}); a number measured from the clock would read the same on a live step and a dead one"
fi

# A push that cannot reach the branch must leave its reason behind instead of disappearing.
rm -f "$TMP/tools/ci/heartbeat-push.sh"
OUT2=$(BEAT_BLOCK="$TMP/build/beat.sh" IDLE_SECS=2 bash "$TMP/build/driver.sh" 2>/dev/null)
if printf '%s\n' "$OUT2" | grep -q 'beat=.*No such file'; then
  pass "a push that could not run left its reason in the stage file"
else
  fail "a push that could not run left nothing in the stage file, so a dead beat is still indistinguishable from a quiet step"
fi

# WHERE THE BEAT STARTS, which is the half the first version got wrong. Run 52194079668 spent 96 minutes
# in a step whose beat was started at the install note, and never reached that note, so the branch was
# silent for the whole step. A beat that begins at the first interesting event cannot report that the
# machine never got there, so this asserts the start is before that event.
start_line=$(grep -n '^beat_start$' "$SRC" | head -1 | cut -d: -f1)
note_line=$(grep -n '^note "installing' "$SRC" | head -1 | cut -d: -f1)
if [ -n "${start_line:-}" ] && [ -n "${note_line:-}" ] && [ "$start_line" -lt "$note_line" ]; then
  pass "the beat starts at line ${start_line}, before the install note at ${note_line}, so a step that never reaches the note still leaves a trail"
else
  fail "the beat starts at line ${start_line:-none} and the install note at ${note_line:-none}: a beat that begins at the first interesting event cannot report that the machine never got there"
fi

if [ "$FAILS" -eq 0 ]; then
  echo "PASS: the beat fires on its own clock, names the wait and its bound, counts the time since the last real action, and records a push that failed"
  exit 0
fi
echo "FAIL: ${FAILS} assertion(s) above"
exit 1
