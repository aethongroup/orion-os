#!/usr/bin/env bash
# The wine rows ask the catalogue before they test a product, and the wine state names its cause.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: eight wine rows came back red. Two of them -
# whatsapp and teams - failed with "the install said: None" on products the same disc's catalogue
# marks unavailable, in its own words: "WhatsApp ships only through the Microsoft Store now, as an
# MSIX Wine cannot install. WhatsApp Web is in the menu." The generator tested every product
# regardless, so the product's own decision came out as a failure of the harness's making. And
# windows-support was proved on "wine state: yes" while nothing on the machine named what put Wine
# there - the answer was the harness's own --accept-wine call, and the disc ships no wine package.
# A row may not report a state it cannot attribute, and a row may not test a capability the disc
# never claimed.
#
#   bash build/tests/wine-catalogue-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# ---- the catalogue's answer, read out of the row generator itself ----
awk '/wine_kind\(\) \{/{on=1} on{print} on && /wine_why\(\) \{/{exit}' "$SRC" > "$TMP/cat.sh"
[ -s "$TMP/cat.sh" ] || { echo "FAIL: wine_kind()/wine_why() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/cat.sh"

# The catalogue as the disc writes it: two products it does not ship, two it ships as Wine
# installers. The reasons are the catalogue's own sentences from build/resolve-apps.py.
WINE_CAT='teams|unavailable|Microsoft ended the classic Teams client on 2025-07-01; the current one is a Store package Wine cannot install. Teams Web is in the menu.
steam|wine|
whatsapp|unavailable|WhatsApp ships only through the Microsoft Store now, as an MSIX Wine cannot install. WhatsApp Web is in the menu.
winrar|wine|'

[ "$(wine_kind whatsapp)" = "unavailable" ] && pass "the catalogue's kind for whatsapp is read: unavailable" \
  || fail "whatsapp's kind was not read: [$(wine_kind whatsapp)]"
[ "$(wine_kind steam)" = "wine" ] && pass "a product the catalogue ships as a Wine installer reads as wine" \
  || fail "steam's kind was not read: [$(wine_kind steam)]"
[ -z "$(wine_kind figma)" ] && pass "a product with no catalogue row reads as nothing, not as a pass and not as a failure" \
  || fail "a missing row answered [$(wine_kind figma)] instead of nothing"
case "$(wine_why whatsapp)" in
  *"MSIX Wine cannot install"*) pass "the catalogue's own sentence comes with the kind: $(wine_why whatsapp)" ;;
  *) fail "the catalogue's sentence was lost: [$(wine_why whatsapp)]" ;;
esac

# ---- the not-applicable row carries that sentence, and the entry row goes with it ----
grep -q "not applicable: the setup's own catalogue does not ship this program - \${WID_WHY" "$SRC" \
  && pass "an unshipped product's row is not-applicable and carries the catalogue's reason" \
  || fail "the not-applicable sentence for an unshipped product is not in $SRC"
grep -q 'claim "wine-entry-\$wid" "an installed Windows program can be found again (not applicable:' "$SRC" \
  && pass "the entry row for an unshipped product is not-applicable too, rather than a red for an install that never happened" \
  || fail "the entry row has no not-applicable branch for an unshipped product"
grep -q "the setup's own catalogue could not be read on this system" "$SRC" \
  && pass "a catalogue that cannot be read is unproven with its reason, not a red" \
  || fail "there is no unproven branch for an unreadable catalogue"

# ---- the generator asks the catalogue before it spends three minutes on a product ----
awk '/^  for wid in whatsapp teams steam winrar; do/{on=1} on{print} on && /^    # Every substitution here is escaped/{exit}' "$SRC" > "$TMP/loop.sh"
grep -q 'WID_KIND="$(wine_kind "$wid")"' "$TMP/loop.sh" \
  && pass "the loop asks the catalogue about each product before it starts anything" \
  || fail "the loop does not read the catalogue's kind for the product"
grep -q 'WINEKIND' "$SRC" && pass "the catalogue is read on the machine, in its own file, and not from the runner" \
  || fail "nothing reads the catalogue on the installed system"

# ---- the instrument: the console's echo of the python must not pass for a catalogue answer ----
printf '        print("WINEKIND %%s|%%s|%%s" %% (a.get(\x27id\x27), a.get(\x27kind\x27), why))\n' > "$TMP/echo.txt"
[ -z "$(grep -o 'WINEKIND [a-z0-9-]*|[a-z]*|[^|]*' "$TMP/echo.txt")" ] \
  && pass "the console echoing the script is not read as a catalogue line (the pattern takes an id and a kind, and %s is neither)" \
  || fail "the parse pattern matched the script's own echo, so a run could report its own source as the catalogue's answer"

# ---- the state names its cause, or the row is unproven ----
awk '/^wine_source\(\) \{/{on=1} on{print} on && /^\}/{exit}' "$SRC" > "$TMP/src.sh"
[ -s "$TMP/src.sh" ] || { echo "FAIL: wine_source() could not be taken out of $SRC (the markers moved)"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/src.sh"

OUT="$(WINE_BY=command WINE_OURCALL='this harness ran orion-firstboot --accept-wine in stage 4g' wine_source)"
case "$OUT" in
  *"wine_by=command"*"--accept-wine"*) pass "support switched on by a command line is named as such, with the harness's own call in the sentence: ${OUT}" ;;
  *) fail "a command-line wine state did not name the harness's own call: [${OUT}]" ;;
esac
# AN OLDER IMAGE SAYS THE OLD WORD, AND THE READER MUST STILL READ IT. A disc built before the rename
# records wine_by=unattended for the same fact; a reader that dropped that word would call those
# machines unattributed, and unattributed is unproven.
OUT="$(WINE_BY=unattended WINE_OURCALL='this harness ran orion-firstboot --accept-wine in stage 4g' wine_source)"
case "$OUT" in
  *"older image recorded this as wine_by=unattended"*"now wine_by=command"*) pass "an older image's wine_by=unattended is read, and named as the old word: ${OUT}" ;;
  *) fail "an older image's wine_by=unattended was not read: [${OUT}]" ;;
esac
OUT="$(WINE_BY=person WINE_OURCALL='' wine_source)"
case "$OUT" in
  *"a person answering the setup card"*) pass "a person's answer is named as the cause: ${OUT}" ;;
  *) fail "a person's answer was not named: [${OUT}]" ;;
esac
[ -z "$(WINE_BY='' WINE_OURCALL='' wine_source)" ] \
  && pass "no recorded answer produces no source, which is what makes the row unproven instead of proved" \
  || fail "an unrecorded answer still produced a source sentence: [$(WINE_BY='' WINE_OURCALL='' wine_source)]"
grep -q 'A state without a source is unproven, not a pass' "$SRC" \
  && pass "windows-support has an unattributed branch, and it is unproven" \
  || fail "windows-support would still be proved on a wine state with no source"
grep -q 'WINE_OURCALL=this harness ran orion-firstboot --accept-wine' "$SRC" \
  && pass "the harness records its own --accept-wine call at the point it makes it" \
  || fail "the harness makes an --accept-wine call without recording that it was the one who made it"

[ "$FAILS" -eq 0 ] && echo "PASS: the wine rows ask the catalogue first and the wine state names its cause" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
