#!/usr/bin/env bash
# An entry whose own machinery has no console is not applicable, and an undeclared empty console is
# still not measured.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: two boot-menu entries drew their screens and wrote
# ZERO bytes to the serial port. The Utilities entry chainloads memtest86+/the hardware detection tool,
# which draw on the VGA screen and carry no serial driver; the installer entry's own boot line is
# console=tty0 with no console=ttyS0. Both were counted as reds on a rule neither of them can satisfy,
# and the console rule itself is right - a lit screen does not say which entry ran. So the rule keeps
# its teeth for every entry that has a console, and an entry that has none is named as such, with the
# reason, and is never a pass.
#
#   bash build/tests/console-na-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
VERDICT="$ROOT/build/entry-console-verdict.py"
FRAME="$ROOT/build/boot-entry-frame.sh"
WF="$ROOT/.github/workflows/build-iso.yml"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$VERDICT" ] || { echo "FAIL: $VERDICT is not there, so the rule cannot be tested"; exit 1; }

# ---- the rule itself, all six cases ----
OUT="$(python3 "$VERDICT" --self-test 2>&1)"; RC=$?
[ "$RC" -eq 0 ] && pass "the console verdict's own cases pass: $(printf '%s' "$OUT" | tail -1)" \
  || { fail "the console verdict's self-test failed: $(printf '%s' "$OUT" | tail -3)"; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
: > "$TMP/empty.log"

# An empty console with no declaration: still exit 3, still "not measured". The teeth are intact.
python3 "$VERDICT" "$TMP/empty.log" utilities > "$TMP/plain.txt" 2>&1; RC=$?
[ "$RC" -eq 3 ] && pass "an empty console with nothing declared is still exit 3 (not measured)" \
  || fail "an undeclared empty console returned exit $RC instead of 3: $(cat "$TMP/plain.txt")"
grep -q "NOT MEASURED" "$TMP/plain.txt" && pass "and it still says NOT MEASURED in words" \
  || fail "the undeclared empty console did not say NOT MEASURED"

# The same console, declared: not applicable, with the reason carried through verbatim.
python3 "$VERDICT" "$TMP/empty.log" utilities --no-serial "chainloads a tool with no serial driver" > "$TMP/na.txt" 2>&1; RC=$?
[ "$RC" -eq 6 ] && pass "a declared entry with no console of its own is exit 6 (not applicable)" \
  || fail "a declared entry returned exit $RC instead of 6: $(cat "$TMP/na.txt")"
grep -q "chainloads a tool with no serial driver" "$TMP/na.txt" && pass "the reason reaches the verdict line in the harness's own words" \
  || fail "the declaration's reason was dropped from the verdict: $(cat "$TMP/na.txt")"
grep -qi "pass" "$TMP/na.txt" && fail "the not-applicable line contains the word pass: $(cat "$TMP/na.txt")" \
  || pass "the not-applicable line never claims a pass"

# A console with bytes in it is measured whether or not a declaration exists: the declaration cannot
# be used to skip an entry that does talk.
printf 'Linux version 6.1.0\n' > "$TMP/boot.log"
python3 "$VERDICT" "$TMP/boot.log" utilities --no-serial "ignored when there is a console" > "$TMP/ok.txt" 2>&1; RC=$?
[ "$RC" -eq 0 ] && pass "an entry that did write to the console is measured even when a declaration is set" \
  || fail "a written console returned exit $RC with a declaration set: $(cat "$TMP/ok.txt")"

# ---- the caller turns that into a verdict word, and never into a pass ----
grep -q 'ENTRY_NA=yes' "$FRAME" && pass "the frame harness marks the run not-applicable instead of exiting red" \
  || fail "the frame harness has no not-applicable path for exit 6"
grep -q 'result=na' "$FRAME" && pass "the verdict word is na, its own word, not a pass and not unmeasured" \
  || fail "the frame harness has no na verdict word"
awk '/if \[ "\$CONSOLE_RC" -eq 6 \]/{on=1} on{print} on && /^fi$/{exit}' "$FRAME" | grep -q 'exit 0' \
  && pass "the not-applicable path exits 0, so the step is not a product red" \
  || fail "the not-applicable path does not exit 0"
awk '/^entry_cleanup\(\)/{on=1} on{print} on && /^\}/{exit}' "$FRAME" | grep -q '\[ "\${ENTRY_NA:-}" = yes \] && result=na' \
  && pass "the cleanup maps the flag to na before it can be mistaken for a pass" \
  || fail "the cleanup has no na mapping"

# ---- and each entry that needs it declares its reason in the workflow ----
[ -f "$WF" ] || { echo "FAIL: $WF is not there, so the declarations cannot be tested"; exit 1; }
N="$(grep -c 'ORION_NO_SERIAL:' "$WF" || true)"
[ "${N:-0}" -ge 2 ] && pass "both interactive entries declare why their console is empty (${N} declaration(s))" \
  || fail "only ${N:-0} entry declaration(s) in the workflow; the two that need one do not have it"
grep -q 'no serial driver' "$WF" && pass "the Utilities declaration names the tool's own reason (no serial driver)" \
  || fail "the Utilities declaration does not say why its console is empty"
grep -q 'console=ttyS0 (live-build' "$WF" && pass "the installer declaration names the missing console=ttyS0, which is the real fix" \
  || fail "the installer declaration does not name what would fix it"

[ "$FAILS" -eq 0 ] && echo "PASS: an entry with no console of its own is not applicable, and an undeclared empty console is still not measured" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
