#!/usr/bin/env bash
# could-not-run is its own state, and an unknown state is refused rather than guessed.
#
# WHY THIS TEST EXISTS. Until 2026-12-31 the boot harness had four states and no word for "this
# machine cannot run the row": a disc with no X server had to be filed as could-not-measure, which is
# what the harness says when IT could not read an answer. Both are unmeasured, and one of them is a
# fact about the image while the other is a fact about the harness. A leading sentence in the row
# kept the difference for a human reading that one line and lost it for everything that groups,
# counts or gates on states - so the state set now has the word, and this file holds the two things
# that make adding a word safe:
#
#   1. every state is distinct, and could-not-run is counted apart from could-not-measure;
#   2. a state nobody defined is REFUSED, loudly, as a failure - not quietly filed as unproven.
#      A typo used to read as an honest could-not-measure for ever.
#
#   bash build/tests/claim-states-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
BOOT="$ROOT/build/boot-test.sh"
INST="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$BOOT" ] || { echo "FAIL: $BOOT is not there, so the harness cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# ---- the boot harness's claim(), in a stub environment ----
awk 'index($0,"claim(){")==1{on=1} on{print} on&&/^\}/{exit}' "$BOOT" > "$TMP/claim.sh"
[ -s "$TMP/claim.sh" ] || { echo "FAIL: claim() could not be taken out of $BOOT (the markers moved)"; exit 1; }
BOOT_CLAIMS_FILE="$TMP/claims.txt"; : > "$BOOT_CLAIMS_FILE"
PLAN=(proven-row cnr-row cnm-row failed-row limit-row typo-row)
EMITTED=(); MEASURED=0; UNMEASURED=0; FAILED=(); FAILED_WHY=(); UNPROVEN=(); CANNOT_RUN=(); LAST_ROW=""
boot_claims_push(){ :; }
exec 9>/dev/null
# shellcheck disable=SC1090
. "$TMP/claim.sh"

# EACH CALL RUNS IN THIS SHELL, NOT IN A $(...). A command substitution forks, so the counters the
# claim() call increments would be thrown away with the subshell - which is how the first version of
# this fixture passed its label checks and then reported zero rows counted.
claim proven-row "a row that measured something" - proven > "$TMP/out.proven" 2>&1
claim cnr-row "there is no X server on :0" - could-not-run > "$TMP/out.cnr" 2>&1
claim cnm-row "the probe answered something unreadable" - could-not-measure > "$TMP/out.cnm" 2>&1
claim failed-row "a row that measured a defect" - failed > "$TMP/out.failed" 2>&1
claim limit-row "a row the machine cannot show" - limit > "$TMP/out.limit" 2>&1
claim typo-row "a row with a misspelt state" - prooven > "$TMP/out.typo" 2>&1

case "$(cat "$TMP/out.proven")" in "CLAIM proven"*) pass "proven prints its own label" ;; *) fail "proven printed: $(cat "$TMP/out.proven")" ;; esac
case "$(cat "$TMP/out.cnr")" in "CLAIM could-not-run"*) pass "could-not-run prints its own label" ;; *) fail "could-not-run printed: $(cat "$TMP/out.cnr")" ;; esac
case "$(cat "$TMP/out.cnm")" in "CLAIM could-not-measure"*) pass "could-not-measure prints its own label" ;; *) fail "could-not-measure printed: $(cat "$TMP/out.cnm")" ;; esac
case "$(cat "$TMP/out.typo")" in "CLAIM REFUSED"*) pass "an unknown state is refused, not guessed: $(cut -c1-70 "$TMP/out.typo")" ;; *) fail "an unknown state printed: $(cat "$TMP/out.typo")" ;; esac

# ---- the counts, which are what anything downstream groups on ----
# proven, failed, limit, and the refused row: a refused row is a red, so it counts as a verdict the
# run has to account for. It must never count as unmeasured, which would hide it among the rows the
# world refused.
[ "$MEASURED" = "4" ] && pass "measured counts the three verdicts and the refused row, and nothing unmeasured" \
  || fail "measured is $MEASURED, expected 4 (proven, failed, limit, refused)"
[ "$UNMEASURED" = "2" ] && pass "unmeasured counts could-not-run and could-not-measure together, as it must" \
  || fail "unmeasured is $UNMEASURED, expected 2"
[ "${#CANNOT_RUN[@]}" = "1" ] && [ "${CANNOT_RUN[0]}" = "cnr-row" ] \
  && pass "could-not-run is listed by name, on its own" \
  || fail "could-not-run is not listed on its own: ${CANNOT_RUN[*]:-none}"
case " ${FAILED[*]} " in *" typo-row "*) pass "the refused row is a failure, with the word it did not know" ;; *) fail "the refused row is not in FAILED: ${FAILED[*]:-none}" ;; esac
case " ${FAILED[*]} " in *" cnr-row "*) fail "could-not-run was counted as a failure" ;; *) pass "could-not-run is not a failure" ;; esac

# ---- the claims file carries the state word, so a reader never has to parse a sentence ----
grep -q '^cnr-row|.*|could-not-run$' "$BOOT_CLAIMS_FILE" \
  && pass "the claims file records could-not-run as its own word" \
  || fail "the claims file does not carry could-not-run: $(grep '^cnr-row' "$BOOT_CLAIMS_FILE" 2>/dev/null)"
grep -q '^cnm-row|.*|could-not-measure$' "$BOOT_CLAIMS_FILE" \
  && pass "the claims file keeps could-not-measure apart from it" \
  || fail "the claims file does not carry could-not-measure"

# ---- the summary line counts it, so a run can never report it as an unread answer ----
grep -q 'could-not-run=\${#CANNOT_RUN\[@\]}' "$BOOT" \
  && pass "the boot summary line counts could-not-run on its own" \
  || fail "the boot summary line does not count could-not-run"

# ---- the install harness: same word, same rules ----
grep -q 'could-not-run) PROOF+=' "$INST" \
  && pass "the install harness records could-not-run as its own row state" \
  || fail "the install harness has no could-not-run row state"
grep -q 'could-not-run) echo "CLAIM could-not-run' "$INST" \
  && pass "the install harness prints its own label for it" \
  || fail "the install harness prints no label for it"
grep -q 'could-not-run\*) _cnr=' "$INST" \
  && pass "the install summary counts it apart from unmeasured" \
  || fail "the install summary folds it into unmeasured"
grep -q 'CLAIM REFUSED' "$INST" \
  && pass "the install harness refuses an unknown state too" \
  || fail "the install harness still falls through to unproven on an unknown state"

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
