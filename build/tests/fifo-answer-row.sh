#!/usr/bin/env bash
# The shell-command row waits for the answer it is asking about, and the answer it missed is in the log.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30. The row sent "launcher" to the control fifo, slept
# three seconds, read the serial log once, and reported: "it was dispatched to the page and the page
# answered nothing, which is the defect this row exists for". The log, from the same run, says:
#   ORION_SHELL command=launcher dispatched=yes
#   ORION_SHELL command=launcher no-answer=3s dispatched=yes page-alive=12s
#   ORION_SHELL command=launcher result=opened
# The page answered. It answered after the shell's own three-second watchdog, which is exactly what that
# watchdog is for, and the row had already taken its single reading. So the defect the row reported was
# its own instrument's, and the product did what it promises.
#
#   bash build/tests/fifo-answer-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '/^wait_for_result\(\)\{/{on=1} on{print} on && /^\}/{exit}' "$SRC" > "$TMP/wait_for_result.sh"
[ -s "$TMP/wait_for_result.sh" ] || { echo "FAIL: wait_for_result() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/wait_for_result.sh"

# The answer arrives late, exactly as it did on the run: dispatch, the shell's own no-answer line, and
# only then the result. The waiter must come back with the result and the seconds it took.
LOG="$TMP/serial.log"
: > "$LOG"
( sleep 4; printf 'ORION_SHELL command=launcher result=opened\n' >> "$LOG" ) &
BG=$!
OUT="$(wait_for_result "$LOG" 'ORION_SHELL command=launcher result=[a-z:#]*' 15)"
wait "$BG" 2>/dev/null || true
case "$OUT" in
  *"result=opened"*) pass "an answer that arrives after the three-second watchdog is waited for and found: waited ${OUT%%:*}s" ;;
  *) fail "the late answer was not found: [${OUT}]" ;;
esac
W="${OUT%%:*}"
[ "${W:-0}" -ge 3 ] && pass "and the wait it reports is the real one (${W}s), so the row can say how long it waited" \
  || fail "the reported wait was ${W}s, which cannot be right for an answer that took four"

# An answer that was already in the log is found at once, without a needless wait.
: > "$LOG"; printf 'ORION_SHELL command=launcher result=opened\n' >> "$LOG"
OUT="$(wait_for_result "$LOG" 'ORION_SHELL command=launcher result=[a-z:#]*' 15)"
[ "${OUT%%:*}" = "0" ] && pass "an answer already in the log is read on the first pass, with no wait" \
  || fail "an answer already present took ${OUT%%:*}s to read"

# No answer at all comes back empty and says how long it waited, which is what the failure sentence needs.
: > "$LOG"
OUT="$(wait_for_result "$LOG" 'ORION_SHELL command=launcher result=[a-z:#]*' 2)"
case "$OUT" in
  "2:") pass "with no answer the waiter returns the full wait and no line, so the row can name it" ;;
  *) fail "with no answer the waiter returned [${OUT}] instead of 2: (two seconds and nothing)" ;;
esac

# ---- and the row uses it, in the order that makes the picture mean something ----
grep -q 'wait_for_result /tmp/serial.log' "$SRC" && pass "the row waits on the shell's own answer instead of sleeping a fixed three seconds" \
  || fail "the row still takes a single reading after a fixed sleep"
awk '/ser --send "printf .launcher/{on=1} on{print} on && /shot "\$b"/{exit}' "$SRC" > "$TMP/order.txt"
if grep -q 'wait_for_result' "$TMP/order.txt" && [ "$(grep -n 'wait_for_result' "$TMP/order.txt" | head -1 | cut -d: -f1)" -lt "$(grep -n 'shot "\$b"' "$TMP/order.txt" | head -1 | cut -d: -f1)" ]; then
  pass "the frame is taken after the answer, so a picture of the launcher means the launcher opened"
else
  fail "the frame is taken before the answer is read, so it cannot show what the row claims"
fi
grep -q 'the page answered nothing in \${WAITED}s' "$SRC" && pass "a dispatch with no answer names how long it waited before calling it the defect" \
  || fail "the no-answer sentence does not carry the wait"

[ "$FAILS" -eq 0 ] && echo "PASS: the shell-command row waits for the answer it asks about" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
