#!/usr/bin/env bash
# The no-data row reads the page's own marker, not the digits in the rows.
#
# WHY THIS TEST EXISTS. The page keeps showing the copy it read at boot when the machine has no file,
# and it marks it: "A COPY IS NOT A READING ... offered as a cache: marked, with the reason the machine
# was not asked or did not answer, and with the time the machine itself read it" (index.html,
# perfFromHost). Run 52607354668, 2026-12-29 moved the profile away and the panel showed exactly that
# marked copy - "2 / 2 online ... read previously from the machine, not now ... 2026-12-29T21:02:50+0000"
# - and the row failed it, because its rule only looked for digits. The rows are localized, so the
# marker cannot be grepped; the page's PERF.cached flag is read instead.
#
# The real rows from that run are used verbatim, in Arabic, because a rule that only works on an
# English fixture would have passed this row and failed the machine.
#
#   bash build/tests/perf-nodata-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '$0 ~ "^perfpanel_nodata_verdict\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/nodata.sh"
[ -s "$TMP/nodata.sh" ] || { echo "FAIL: perfpanel_nodata_verdict() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/nodata.sh"

# The panel's own rows from run 52607354668, 2026-12-29, verbatim: a marked copy of the boot reading.
REAL='{"pprof":"أقصى أداء","pstate":"2 / 2 متصلة · تيربو غير متاح: لا توجد قراءة · قُرئت سابقًا من الجهاز، وليس الآن · 2026-12-29T21:02:50+0000","pcpu":"2 / 2 متصلة","pgov":"غير متاح: لا توجد قراءة","pgova":"غير متاح: لا توجد قراءة","pceil":"النواة لا تكشف عن التحكم في التردد","ptur":"غير متاح: لا توجد قراءة","pcores":"4 أنوية","pmem":"لا يبلّغ عنه المتصفح","pcheck":""}'
MARKED='{"loaded":true,"cached":true,"has":true,"why":"read previously from the machine, not now"}'
LIVE='{"loaded":true,"cached":false,"has":true,"why":""}'

# The rule this row used before the fix: digits in the rows, and nothing else.
old_verdict(){ if printf '%s' "$1" | grep -qE '"pcpu":"[^"]*[0-9]+ */ *[0-9]+'; then echo failed; else echo proven; fi; }

OLD="$(old_verdict "$REAL")"
NEW_MARKED="$(perfpanel_nodata_verdict "$REAL" "$MARKED")"
NEW_LIVE="$(perfpanel_nodata_verdict "$REAL" "$LIVE")"
NEW_NOSTATE="$(perfpanel_nodata_verdict "$REAL" '')"
NEW_NODATA="$(perfpanel_nodata_verdict '{"pcpu":"","pgov":""}' '{"loaded":true,"cached":false,"has":false,"why":"no /run/orion/performance.json"}')"

[ "$OLD" = "failed" ] \
  && pass "the old rule fails the real marked copy (${OLD}): this is the row that failed run 52607354668" \
  || fail "the old rule did not fail the real rows (${OLD}), so the fixture does not reproduce the defect"
case "$NEW_MARKED" in
  proven:*"marks it cached"*) pass "the new rule passes the same rows when the page says it is a marked copy (${NEW_MARKED})" ;;
  *) fail "a marked copy was not proven: ${NEW_MARKED}" ;;
esac
case "$NEW_LIVE" in
  failed:*"does not mark as a copy"*) pass "the same digits presented as a live reading are still failed (${NEW_LIVE})" ;;
  *) fail "a reading presented as live was not failed: ${NEW_LIVE}" ;;
esac
case "$NEW_NOSTATE" in
  unproven:*"did not say what it is showing"*) pass "with no state from the page the row says it cannot tell, instead of guessing (${NEW_NOSTATE})" ;;
  *) fail "an unreadable page state was not unproven: ${NEW_NOSTATE}" ;;
esac
case "$NEW_NODATA" in
  proven:*"no reading at all"*) pass "a panel with no data and no copy is proven (${NEW_NODATA})" ;;
  *) fail "a panel with no reading at all was not proven: ${NEW_NODATA}" ;;
esac

[ "$FAILS" -eq 0 ] && echo "PASS: the no-data row fails a copy it cannot see marked and passes the one the page marks" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
