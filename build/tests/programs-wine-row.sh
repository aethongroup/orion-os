#!/usr/bin/env bash
# The Wine row answers, and a missing window only counts once the machine could have shown one.
#
# WHY THIS TEST EXISTS. Run 52775210203 (2026-12-30) was the first image this project built with Wine
# in it. The row ran `wine notepad`, waited 180 s, saw no window, and reported "unproven: a Windows
# program runs under Wine" - while /tmp/wine.log, which holds the reason, was written and never read.
# The row was judging on nothing, and worse, it could not tell three different worlds apart: no
# display, a prefix that had not finished being created, and Wine actually failing.
#
# So the verdict is a function with three inputs, and this fixture drives all three worlds through it.
# The rule it enforces: a missing display or an unfinished prefix is a could-not-measure, never a
# verdict on Wine; and with a display and a prefix, a missing window is a failure that must carry
# Wine's own words.
#
#   bash build/tests/programs-wine-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# index(), not a regex: the function's first line ends in a comment, and an ERE built from its
# brackets is an awk warning and, once the escapes are stripped, no match at all.
awk 'index($0,"wine_row_verdict(){")==1{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/v.sh"
[ -s "$TMP/v.sh" ] || { echo "FAIL: wine_row_verdict() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/v.sh"

LOG='wine: created the configuration directory /home/orion/.wine|wine: Bad EXE format for notepad|'

# ---- 1. THE THREE WORLDS THAT LOOK ALIKE. Each gets its own state and its own words. ----
# The probe is not on the image: a defect in the image, named, with the tool it needs - not a quiet
# could-not-measure that would repeat for ever and read as honesty.
A="$(wine_row_verdict probe-missing unread unread "")"
case "$A" in
  failed:*"no window probe (wmctrl)"*) pass "a missing probe is a failure that names the tool: ${A#*: }" ;;
  *) fail "a missing probe produced: $A" ;;
esac
# The probe is there and the machine has no X: the machine, not Wine, and it says so in those words.
A2="$(PROBE_VER="wmctrl 1.07" wine_row_verdict no-x unread unread "")"
case "$A2" in
  could-not-run:*"no X server"*) pass "no X is the could-not-run state itself, with the probe's version: ${A2#*: }" ;;
  *) fail "no X produced: $A2" ;;
esac
# The probe answered something unreadable: could-not-measure, carrying what it said.
A3="$(PROBE_VER="wmctrl 1.07" DISPLAYPROBE_OUT="???" wine_row_verdict unreadable ready no "")"
case "$A3" in
  could-not-measure:*"could not read (???)"*) pass "an unreadable probe answer is a could-not-measure carrying it: ${A3#*: }" ;;
  *) fail "an unreadable probe answer produced: $A3" ;;
esac
# The three must not share a state: a rule that collapsed them would be the defect this split exists
# for.
states="$(printf '%s\n%s\n%s\n' "${A%%:*}" "${A2%%:*}" "${A3%%:*}" | sort -u | wc -l | tr -d ' ')"
[ "$states" = "3" ] && pass "a missing probe, no X and an unreadable answer are three different states" \
  || fail "the three worlds collapsed into $states state(s): ${A%%:*} / ${A2%%:*} / ${A3%%:*}"

# ---- 2. THE PREFIX WAS STILL BEING CREATED. The program was never started. ----
B="$(WINEBOOT_LOG='fixme: ...|' PFX_WAIT=300 wine_row_verdict ok waiting no "")"
case "$B" in
  could-not-measure:*"prefix was still being created"*) pass "an unfinished prefix is a could-not-measure that names the wait: ${B#*: }" ;;
  *) fail "an unfinished prefix produced: $B" ;;
esac

# ---- 3. DISPLAY AND PREFIX IN PLACE, AND THE WINDOW APPEARED: the one proven case. ----
C="$(DISPLAYPROBE_OUT="0x00e00002  0 orion ORION" PROG=notepad wine_row_verdict ok ready yes "")"
case "$C" in
  proven:*"window of its own"*) pass "a window, with a display and a prefix, is proven: ${C#*: }" ;;
  *) fail "the proven case produced: $C" ;;
esac

# ---- 4. DISPLAY AND PREFIX IN PLACE, NO WINDOW: a failure that carries Wine's own words. ----
D="$(DISPLAYPROBE_OUT="0x00e00002  0 orion ORION" PROG=notepad WIN_WAIT=180 wine_row_verdict ok ready no "$LOG")"
case "$D" in
  failed:*"Bad EXE format for notepad"*) pass "no window with a display and a prefix is failed, quoting Wine: ${D#*: }" ;;
  *) fail "no window with a display and a prefix produced: $D" ;;
esac
# THE SAME KEYS, TWO VERDICTS. Only the window differs between C and D, and the two must not read the
# same - a rule that returned one state for both would be reading nothing.
[ "${C%%:*}" != "${D%%:*}" ] && pass "the same display and prefix give different verdicts on the window, which is the whole point" \
  || fail "the window made no difference (${C%%:*} / ${D%%:*})"

# ---- 5. AND WHEN THE PROGRAM SAID NOTHING AT ALL, THE ROW SAYS THAT. ----
E="$(DISPLAYPROBE_OUT="0x00e00002  0 orion ORION" wine_row_verdict ok ready no "")"
case "$E" in
  failed:*"printed nothing at all"*) pass "no window and no output is failed, and says the program was silent: ${E#*: }" ;;
  *) fail "a silent program produced: $E" ;;
esac

# ---- 6. THE ROW ITSELF: the order of the four steps, and the log it must read ----
# The prefix is built before the program is started: if wineboot ran after `wine notepad`, the 180 s
# window would include prefix creation and measure the machine.
BOOT_LINE=$(grep -n 'wineboot -i' "$SRC" | head -1 | cut -d: -f1)
PROG_LINE=$(grep -n 'wine \$PROG >/tmp/wine.log' "$SRC" | head -1 | cut -d: -f1)
if [ -n "$BOOT_LINE" ] && [ -n "$PROG_LINE" ] && [ "$BOOT_LINE" -lt "$PROG_LINE" ]; then
  pass "wineboot runs before the program is started (line $BOOT_LINE vs $PROG_LINE)"
else
  fail "the prefix is not built before the program starts (wineboot $BOOT_LINE, program $PROG_LINE)"
fi
grep -q 'tail -c 400 /tmp/wine.log' "$SRC" \
  && pass "the row reads the program's log back" \
  || fail "the row never reads /tmp/wine.log, so a no-window verdict has no reason in it"
grep -q 'wine_row_verdict "\$DISPLAY_STATE"' "$SRC" \
  && pass "the row's verdict comes from the three inputs, not from the window list alone" \
  || fail "the row does not pass the display, the prefix and the window to the verdict"
# A display probe that cannot reach a display must not be able to reach the unproven branch.
grep -q 'command -v wmctrl' "$SRC" \
  && pass "the row checks that the probe itself is on the image" \
  || fail "the row never checks for the probe, so a missing instrument would read as an honest could-not-measure for ever"
grep -q 'DISPLAY_STATE=probe-missing' "$SRC" \
  && pass "a missing probe sets a state the verdict reads as a failure" \
  || fail "the row has no probe-missing state"
# proven, failed, could-not-measure and could-not-run: every sentence that reaches a claim names the
# instrument, so a later argument about a missing window can be settled by asking whether it was there.
grep -c 'window probe ${PROBE_VER' "$SRC" | grep -qx 4 \
  && pass "all four judged sentences name the probe and its version" \
  || fail "the claim sentences do not all carry the probe version ($(grep -c 'window probe ${PROBE_VER' "$SRC") of 4)"

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
