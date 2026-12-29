#!/usr/bin/env bash
# Every not-applicable row carries its own reason into the step's exit, not the kernel's.
#
# WHY THIS TEST EXISTS. install-test.sh turns any not-applicable row into exit 3 ("could not measure"),
# which is right - but the sentence it printed under it used KERNEL_NA_WHY for all of them. A run whose
# four wine rows went not-applicable because the Windows package never installed would have said "the
# stage had no subject on this image", which is the kernel family's sentence about the Windows family.
# A count with the wrong reason under it is a row nobody can act on.
#
# The rows below are the real shape: "<stage>|<claim>|<artifact>|<state>".
#
#   bash build/tests/na-exit-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the exit cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '$0 ~ "^na_reasons\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/na_reasons.sh"
[ -s "$TMP/na_reasons.sh" ] || { echo "FAIL: na_reasons() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/na_reasons.sh"

PROOF=(
  'wine-steam|the Windows build of steam opens a window under Wine (not applicable: this image ships no Wine, Windows support was none)|-|not-applicable'
  'wine-teams|the Windows build of teams opens a window under Wine (not applicable: this image ships no Wine, Windows support was none)|-|not-applicable'
  'holdblocks|apt refuses a kernel upgrade because of the hold (not applicable: this image carries one kernel, so there is no hold to test)|install-logs/serial-boot2.log|not-applicable'
  'newkernel|the newer kernel installs when the hold is overridden|install-logs/serial-boot2.log|proven'
  'installed-boot|the installed disk boots to the ORION desktop on its own|install-30-installed-desktop.png|proven'
)

MSG="$(na_reasons)"
case "$MSG" in
  *"wine-steam: this image ships no Wine, Windows support was none"*) pass "a wine row's own reason reaches the exit line: ${MSG}" ;;
  *) fail "the wine row's own reason is missing: ${MSG}" ;;
esac
case "$MSG" in
  *"wine-teams: this image ships no Wine"*) pass "so does the second wine row" ;;
  *) fail "the second wine row's reason is missing: ${MSG}" ;;
esac
case "$MSG" in
  *"holdblocks: this image carries one kernel"*) pass "the kernel row keeps its own, different reason" ;;
  *) fail "the kernel row's reason is missing: ${MSG}" ;;
esac
case "$MSG" in
  *"newkernel"*|*"installed-boot"*) fail "a row that is not not-applicable is in the n/a reasons: ${MSG}" ;;
  *) pass "rows that measured something are not in the n/a reasons" ;;
esac

# The old shape, kept so the fixture shows the defect: one reason for every row.
OLD="wine-steam wine-teams holdblocks - the stage had no subject on this image; not a pass"
case "$OLD" in
  *"this image ships no Wine"*) fail "the fixture's copy of the old line already names the wine reason, so it cannot show the defect" ;;
  *) pass "the old line named the kernel's reason for the wine rows too" ;;
esac

PROOF=()
EMPTY="$(na_reasons)"
[ -z "$EMPTY" ] && pass "with no n/a rows the line is empty, so the exit message falls back to its own default" \
  || fail "with no n/a rows the line was not empty: ${EMPTY}"

[ "$FAILS" -eq 0 ] && echo "PASS: the not-applicable exit names each row with its own reason" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
