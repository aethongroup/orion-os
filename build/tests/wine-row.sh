#!/usr/bin/env bash
# The wine rows carry the installer's own words, and the harness's flag stops pretending to be them.
#
# WHY THIS TEST EXISTS. Run 52607354668, 2026-12-29: all four wine rows failed with "nothing was
# started: /usr/local/bin/orion-<id> does not exist on the installed system ... the log says:
# WINE_<id>_NOLAUNCHER=1". That last clause is the harness telling the row it set a flag - the flag was
# appended to the program's own log file, and the row quotes that file as the program's words. The
# installer's state and its own last lines had been read into WINST and WINSTLOG two rows earlier and
# were never used, so the record could not say whether Wine refused, the installer crashed, asked a
# question, or installed somewhere the launcher step does not look.
#
#   bash build/tests/wine-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '$0 ~ "^wine_evidence\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/wine_evidence.sh"
[ -s "$TMP/wine_evidence.sh" ] || { echo "FAIL: wine_evidence() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/wine_evidence.sh"

# The sentence run 52607354668 actually wrote for wine-steam, verbatim from the run's rows.
OLD='the Windows build of steam opens a window under Wine (nothing was started: /usr/local/bin/orion-steam does not exist on the installed system, so the 3 window(s) on screen are the desktop'"'"'s own - the log says: WINE_steam_NOLAUNCHER=1)'
case "$OLD" in
  *"not found afterwards"*) fail "the fixture's copy of the old sentence already carries the installer's words, so it cannot show the defect" ;;
  *) pass "the old sentence carries our flag and nothing the installer said" ;;
esac

INST='failed the installer ran but Steam.exe was not found afterwards'
INSTLOG='wine installer steam: downloading steam.exe; wine installer steam: wine exited 2; failed steam: Steam.exe was not found afterwards'
LOG=''
EV="$(wine_evidence "$INST" "$INSTLOG" "$LOG")"
case "$EV" in
  *"$INST"*) pass "the clause carries the install's own state and why: ${EV}" ;;
  *) fail "the install's own state is missing from the clause: ${EV}" ;;
esac
case "$EV" in
  *"Steam.exe was not found afterwards"*) pass "the clause carries the installer's own last lines, not a pointer to a file" ;;
  *) fail "the installer's lines are missing from the clause: ${EV}" ;;
esac
case "$EV" in
  *"NOLAUNCHER"*) fail "the clause still repeats the harness's own flag as if it were evidence" ;;
  *) pass "the harness's flag is not in the clause" ;;
esac
EMPTY="$(wine_evidence "" "" "")"
case "$EMPTY" in
  *"said nothing"*"left no line"*"wrote nothing"*) pass "with no evidence the clause says so instead of inventing a reason: ${EMPTY}" ;;
  *) fail "an empty evidence set did not say it was empty: ${EMPTY}" ;;
esac

# The flag must no longer be written into the program's own log.
if grep -q 'WINE_${wid}_NOLAUNCHER=1" >> /tmp/\$wid.log' "$SRC"; then
  fail "the harness still appends its flag to the program's log, which is what the row quotes as the program's words"
else
  pass "the harness's flag is no longer written into the program's log"
fi
grep -q 'echo "WINE_${wid}_NOLAUNCHER=1"' "$SRC" \
  && pass "the flag is still recorded, on the serial console with the other WINE_ lines" \
  || fail "the flag is no longer recorded at all, so the row cannot say the launcher was never started"

[ "$FAILS" -eq 0 ] && echo "PASS: the wine rows carry the installer's own words and the harness's flag is not one of them" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
