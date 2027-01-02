#!/usr/bin/env bash
# A launch-stages run asks the first boot for the fewest programs that can prove the question,
# and every row it produces says what it was asked for.
#
# WHY THIS EXISTS. On run 52775210203 the three program-launch rows all read unproven, and the
# reason was not a program: twenty of twenty-one apps were in, android-studio was 280s into
# extracting, seven more were queued, and the install list stopped moving for 900s so the desktop
# was measured anyway. One Linux program opening a window does not need adobe, capcut, figma,
# kiro-cli, lovable, notion-calendar and office2010 installed first. So ORION_STAGES=launch asks
# the first boot for ONLY_APPS and nothing else, runs the launch check on exactly those, and says
# so in every row - including the rows whose subject (the full list) it did not measure.
#
# This is a wiring test, not a boot: it holds the contract the two files must keep with each
# other, and it is the part that a later edit is most likely to break silently.
#
#   bash build/tests/launch-mode-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
IT="$ROOT/build/install-test.sh"
FB="$ROOT/build/live/includes.chroot/usr/local/bin/orion-firstboot"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

bash -n "$IT" && pass "install-test.sh parses" || fail "install-test.sh does not parse"
python3 -c "import ast,sys;ast.parse(open(sys.argv[1]).read())" "$FB" && pass "orion-firstboot parses" \
  || fail "orion-firstboot does not parse"

# ---- the mode exists and an unknown mode still refuses ----
grep -q 'options: \[all, tail, launch, boot\]' "$ROOT/.github/workflows/build-iso.yml" \
  && pass "the workflow offers launch as a stage, so a dispatch can ask for it" \
  || fail "the workflow's stage choices do not include launch"
grep -q 'all|tail|kernel|split|launch)' "$IT" && pass "launch is one of the modes" \
  || fail "launch is not in the mode list"
grep -q '(all, tail, kernel, split, launch)' "$IT" && pass "the refusal names every mode, launch included" \
  || fail "the unknown-mode error does not name launch"

# ---- the mode's inputs ----
grep -q 'ONLY_FB_APPS="\${ORION_LAUNCH_APPS:-vlc,firefox}"' "$IT" \
  && pass "a launch run asks for a default minimum list, overridable" \
  || fail "a launch run has no default program list"
grep -q 'launch-stages run: the first boot was asked for \${ONLY_FB_APPS} only' "$IT" \
  && pass "every row it produces carries a MODE_NOTE naming the list" \
  || fail "launch mode sets no MODE_NOTE"

# ---- the ids reach the installed disk, and only as ids ----
grep -q "printf 'ONLY_APPS=__ONLY_APPS__" "$IT" && pass "the list is written into the installed first boot's conf" \
  || fail "the list never reaches /etc/orion/firstboot.conf"
grep -q '\*\[!a-z0-9.,-\]\*)' "$IT" && pass "the list is checked against the alphabet of a program id before a root shell sees it" \
  || fail "the program ids are not validated before substitution"

# ---- the first boot honours it, and never calls an unasked program installed ----
grep -q 'if line.startswith("ONLY_APPS=")' "$FB" && pass "the first boot reads ONLY_APPS from its conf" \
  || fail "the first boot does not read ONLY_APPS"
grep -q 'wanted = \[a for a in todo if a\["id"\] in ONLY_APPS\]' "$FB" \
  && pass "only the asked-for programs are installed" \
  || fail "the first boot does not filter its install list"
if python3 - "$FB" <<'PYA'
import sys
src = open(sys.argv[1]).read()
i = src.rfind('if ONLY_APPS:')
j = src.find('light = [a for a in todo', i)
block = src[i:j]
ok = ('"state": "skipped"' in block) and ('"why":' in block) and ('"state": "done"' not in block)
sys.exit(0 if ok else 1)
PYA
then pass "an unasked program is marked skipped with its reason, never done"
else fail "an unasked program can read as installed"
fi

# ---- the check is asked about exactly those programs ----
grep -q 'orion-launch-check \$LAUNCH_ARGS' "$IT" && pass "the launch check is given the list, not the whole catalogue" \
  || fail "the launch check still runs over the whole catalogue"
grep -qF 'NEED_N=$(printf' "$IT" && grep -qF '$LAUNCH_ARGS | grep -c .' "$IT" \
  && pass "the bar is the number asked for" \
  || fail "the row has no count of what was asked for"

# ---- and the rows that are about the full list say they did not measure it ----
grep -q 'the first boot installs the pinned list by itself (this run asked it for' "$IT" \
  && pass "the pinned-list row is scoped to the list it actually asked for" \
  || fail "the pinned-list row would claim the full list installed"
grep -q 'the products that are a web app were not part of it' "$IT" \
  && pass "the web-app row says it was not part of this run" \
  || fail "the web-app row is silent about scope"
grep -q 'the products with no Linux build on this base were not part of it' "$IT" \
  && pass "the not-shipped row says it was not part of this run" \
  || fail "the not-shipped row is silent about scope"

# ---- the full-list path is unchanged: no list means the old bar of ten ----
if python3 - "$IT" <<'PYB'
import sys
src = open(sys.argv[1]).read()
i = src.find('LAUNCH_ARGS="${ONLY_FB_APPS//,/ }"')
block = src[i:i + 400]
sys.exit(0 if 'NEED_N=10' in block else 1)
PYB
then pass "a run with no list keeps the ten-program bar it had"
else fail "the full-list run no longer uses its own bar"
fi

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
