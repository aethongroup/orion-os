#!/usr/bin/env bash
# A boot claim travels on the branch, not only into the job log.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: the boot step that carries palette-at-boot,
# perf-live, perf-panel-nodata and window-floor failed after 33 minutes, and every one of those
# sentences existed only inside the job log and the step-words artifact. The log needs a token; the
# artifact needed a public proxy that was down for an hour. So a red step hid what it had measured
# until someone else's server came back. The install rows have travelled on heartbeat/iso all night
# through the same push; the claims now travel beside them in heartbeat/iso-claims.txt.
#
# This drives claim() with a stubbed push and asserts: one row per claim in the shape the install rows
# use, the push called once per claim, the push pointed at the claims path, and the row carrying the
# sentence rather than the step's conclusion alone.
#
#   bash build/tests/boot-claims-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the claims cannot be tested"; exit 1; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# The two functions, taken from the script that runs them rather than copied here.
awk '$0 ~ "^boot_claims_push\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/push.sh"
awk '$0 ~ "^claim\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/claim.sh"
for f in push.sh claim.sh; do
  [ -s "$TMP/$f" ] || { echo "FAIL: $f could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
done

# A stub push, so the test asserts what claim() asks for rather than what GitHub did with it.
# HERE is build/ in the real script, so the push lives one level above it: $HERE/../tools/ci.
mkdir -p "$TMP/tree" "$TMP/tools/ci"
cat > "$TMP/tools/ci/heartbeat-push.sh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "ROWS_PATH=${ORION_ROWS_PATH:-unset} ARGS=$*" >> "$PUSH_LOG"
STUB
chmod +x "$TMP/tools/ci/heartbeat-push.sh"

export PUSH_LOG="$TMP/pushes"
: > "$PUSH_LOG"
HERE="$TMP/tree"
BOOT_CLAIMS_FILE="$TMP/claims.txt"
: > "$BOOT_CLAIMS_FILE"
ORION_HEARTBEAT=1
LAST_ROW=none
PLAN=(proven-row failed-row unproven-row)
EMITTED=(); FAILED=(); FAILED_WHY=(); UNPROVEN=(); MEASURED=0; UNMEASURED=0
# shellcheck disable=SC1090
. "$TMP/push.sh"; . "$TMP/claim.sh"

claim "proven-row" "the machine said a thing and it was read back" "shot-a.png" proven
claim "failed-row" "the machine said a thing and it was not" "shot-b.png" failed
claim "unproven-row" "nobody could look at the thing, so nothing is known" "-" unproven

LINES=$(wc -l < "$BOOT_CLAIMS_FILE")
[ "${LINES:-0}" -eq 3 ] \
  && pass "one row per claim, in the shape the install rows use" \
  || fail "expected 3 rows in the claims file, found ${LINES:-0}: $(head -3 "$BOOT_CLAIMS_FILE" 2>/dev/null)"

grep -q '^failed-row|the machine said a thing and it was not|shot-b.png|failed$' "$BOOT_CLAIMS_FILE" \
  && pass "the row carries the sentence, the artifact and the state" \
  || fail "the failed row is not in the expected shape: $(grep '^failed-row' "$BOOT_CLAIMS_FILE" 2>/dev/null)"

PUSHES=$(wc -l < "$PUSH_LOG")
[ "${PUSHES:-0}" -eq 3 ] \
  && pass "the push was called once per claim" \
  || fail "the push was called ${PUSHES:-0} times for 3 claims"
grep -q 'ROWS_PATH=heartbeat/iso-claims.txt' "$PUSH_LOG" \
  && pass "the push is pointed at the claims path, not at the install rows' file" \
  || fail "the push did not name the claims path: $(head -1 "$PUSH_LOG" 2>/dev/null)"
grep -q -- '--rows-file' "$PUSH_LOG" \
  && pass "the claims file is what the push is given" \
  || fail "the push was not given a rows file"

# And with no heartbeat configured nothing is pushed at all: a boot test run by hand must not need a token.
: > "$PUSH_LOG"
ORION_HEARTBEAT=""
claim "proven-row" "run by hand, no branch" "-" proven
[ ! -s "$PUSH_LOG" ] \
  && pass "with no ORION_HEARTBEAT nothing is pushed, so a hand run needs no token" \
  || fail "a push was attempted with no heartbeat configured"

[ "$FAILS" -eq 0 ] && echo "PASS: a boot claim writes its row and travels on the branch beside the install rows" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
