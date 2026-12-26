#!/bin/sh
# The fixture for build/shell-fills.py, which applies the pack fills as cells instead of as a diff.
# Every direction is watched, because a rule nobody has seen fail is the rule that just lied:
#   the same cells land on two DIFFERENT pack sets - the whole point: no base, no version, nothing to go stale
#   a cell the pack already carries is left alone - the site's own wording wins
#   apply then revert gives the upstream bytes back, byte for byte
#   a cell equal to the English source is refused unless the file says why
#   an empty cell value is refused
#   a cell for a pack the tree does not carry is refused, not counted as applied
#   a tree with no packs exits 3, never 0
#   --check and apply say the SAME thing on the same tree, including the case that was invisible: a cell whose
#   word is the English word too (Czech "Menu", French "1 min") is not missing and is not a fault - no write can
#   change it, and it is NOT recorded, because a record entry invents a key the site never carried
#   apply then revert gives the upstream bytes back; a second apply records nothing new; a changed fill set
#   changes the tree's bytes, so the provenance record is re-derived in the same cut and never after it
# Run: sh build/tests/shell-fill-cells.sh   (exit 0 every direction holds, exit 1 one did not)
set -u
here=$(cd "$(dirname "$0")/../.." && pwd)
tool="$here/build/shell-fills.py"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0

# The module's own fixture: the rules above, each asserted inside it, on packs it builds itself.
# Every apply here passes its own --record: a fixture that writes the tree's record file leaves state behind
# that the next run reads, and then a passing case depends on what an earlier case did.
out=$(python3 "$tool" --self-test 2>&1); rc=$?
echo "  self-test: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || { echo "  FAIL the self-test failed"; fail=1; }
echo "$out" | grep -q "^FAIL" && { echo "  FAIL the self-test reported a failing case"; fail=1; }

# End to end on two pack sets built here: the same cells, two different generations, the same result.
cells="$tmp/cells.json"
cat > "$cells" <<'JSON'
{"cells": {"xx": {"c_one": "Eins", "c_two": "Zwei"}},
 "identical": {"xx c_three": {"kind": "same-word", "why": "the language uses this word too"}}}
JSON
for stamp in vA vB; do
  mkdir -p "$tmp/$stamp/lang"
  printf '%s' '{"_meta":{"agent":0},"c_one":"schon hier"}' > "$tmp/$stamp/lang/xx.json"
  printf '%s' '{"_meta":{"agent":0},"unrelated":"x"}' > "$tmp/$stamp/lang/xx_alt.json"
  if [ "$stamp" = vB ]; then printf '%s' '{"_meta":{"agent":0},"unrelated":"x"}' > "$tmp/$stamp/lang/xx.json"; fi
  printf '%s' '{"c_one":"One","c_two":"Two","c_three":"Three"}' > "$tmp/$stamp/lang/en.json"
done

for stamp in vA vB; do
  out=$(python3 "$tool" --tree "$tmp/$stamp" --cells "$cells" --record "$tmp/rec-$stamp.json" 2>&1); rc=$?
  echo "  apply on $stamp: exit $rc"
  echo "$out" | sed 's/^/    /'
  [ "$rc" -eq 0 ] || { echo "  FAIL the cells did not apply to the $stamp pack set"; fail=1; }
done

python3 - "$tmp" <<'PY' || fail=1
import json, sys
root = sys.argv[1]
a = json.load(open(root + "/vA/lang/xx.json", encoding="utf-8"))
b = json.load(open(root + "/vB/lang/xx.json", encoding="utf-8"))
if a.get("c_one") != "schon hier":
    print("    FAIL the pack's own cell was overwritten on vA: %r" % a.get("c_one")); sys.exit(1)
if a.get("c_two") != "Zwei":
    print("    FAIL a cell the pack was missing did not land on vA"); sys.exit(1)
if b.get("c_one") != "Eins" or b.get("c_two") != "Zwei":
    print("    FAIL the cells did not land on vB"); sys.exit(1)
print("    ok: vA keeps its own cell and gains the missing one, vB gains both")
PY

# Apply then revert must give the upstream bytes back, byte for byte.
mkdir -p "$tmp/vC/lang"
printf '%s' '{"_meta":{"agent":0},"unrelated":"x"}' > "$tmp/vC/lang/xx.json"
printf '%s' '{"c_one":"One","c_two":"Two","c_three":"Three"}' > "$tmp/vC/lang/en.json"
cp "$tmp/vC/lang/xx.json" "$tmp/vC.orig.json"
python3 "$tool" --tree "$tmp/vC" --cells "$cells" --record "$tmp/rec-vC.json" >/dev/null 2>&1
python3 "$tool" --tree "$tmp/vC" --cells "$cells" --record "$tmp/rec-vC.json" --revert >/dev/null 2>&1 || { echo "  FAIL revert refused"; fail=1; }
if cmp -s "$tmp/vC.orig.json" "$tmp/vC/lang/xx.json"; then
  echo "  revert: byte-identical to the pack before the fill"
else
  echo "  FAIL revert did not restore the pack: $(cat "$tmp/vC/lang/xx.json")"; fail=1
fi

# A cell equal to the English source is refused unless the file says why, and by name when it does not.
printf '%s' '{"cells": {"xx": {"c_four": "Four"}}}' > "$tmp/english.json"
printf '%s' '{"_meta":{"agent":0},"unrelated":"x"}' > "$tmp/vB/lang/xx.json"
printf '%s' '{"c_one":"One","c_two":"Two","c_three":"Three","c_four":"Four"}' > "$tmp/vB/lang/en.json"
out=$(python3 "$tool" --tree "$tmp/vB" --cells "$tmp/english.json" --record "$tmp/rec-english.json" 2>&1); rc=$?
echo "  an English copy: exit $rc"
[ "$rc" -eq 1 ] || { echo "  FAIL an English copy was not refused"; fail=1; }
echo "$out" | grep -q "c_four" || { echo "  FAIL the refusal did not name the cell"; fail=1; }

# An empty value is refused at load.
printf '%s' '{"cells": {"xx": {"c_one": "  "}}}' > "$tmp/empty.json"
out=$(python3 "$tool" --tree "$tmp/vB" --cells "$tmp/empty.json" --record "$tmp/rec-empty.json" 2>&1); rc=$?
echo "  an empty cell: exit $rc"
[ "$rc" -ne 0 ] || { echo "  FAIL an empty cell value was accepted"; fail=1; }

# A cell for a pack the tree does not carry is refused, not counted as applied.
# A cells file that names only packs the tree does not carry read nothing at all, which is exit 3 -
# the same rule as an empty tree: a run that read no pack is not a pass, whatever it was asked to do.
printf '%s' '{"cells": {"zz": {"c_one": "Eins"}}}' > "$tmp/gone.json"
out=$(python3 "$tool" --tree "$tmp/vB" --cells "$tmp/gone.json" --record "$tmp/rec-gone.json" 2>&1); rc=$?
echo "  a cells file naming only missing packs: exit $rc"
[ "$rc" -eq 3 ] || { echo "  FAIL it did not exit 3"; fail=1; }
echo "$out" | grep -q "zz" || { echo "  FAIL the refusal did not name the pack"; fail=1; }

# A tree with no packs is not a pass.
mkdir -p "$tmp/bare"
out=$(python3 "$tool" --tree "$tmp/bare" --cells "$cells" --record "$tmp/rec-bare.json" 2>&1); rc=$?
echo "  no packs at all: exit $rc"
[ "$rc" -eq 3 ] || { echo "  FAIL a tree with no packs did not exit 3"; fail=1; }

# A cell whose value IS the English source, declared as such, is named as source - not as missing and not as
# done - and it is applied like any other cell. Measured 2026-12-26: the run printed "counted as gaps, not as
# done" for two Maltese cells, which called a string that is present in the pack an absent one.
mkdir -p "$tmp/vD/lang"
printf '%s' '{"c_one":"Eins"}' > "$tmp/vD/lang/xx.json"
printf '%s' '{"c_four":"Four"}' > "$tmp/vD/lang/en.json"
printf '%s' '{"cells": {"xx": {"c_four": "Four"}}, "identical": {"xx c_four": {"kind": "english-gap", "why": "an English copy kept because nothing verified is better"}}}' > "$tmp/source.json"
out=$(python3 "$tool" --tree "$tmp/vD" --cells "$tmp/source.json" --record "$tmp/rec-source.json" 2>&1); rc=$?
echo "  a declared English-source cell: exit $rc"
[ "$rc" -eq 0 ] || { echo "  FAIL a declared English-source cell was refused"; fail=1; }
echo "$out" | grep -q "named as source" || { echo "  FAIL the English-source cell was not named as source"; fail=1; }
echo "$out" | grep -q "c_four" || { echo "  FAIL the English-source line did not name the cell"; fail=1; }
echo "$out" | grep -qi "counted as gaps" && { echo "  FAIL it still called the English source a gap"; fail=1; }
grep -q '"c_four": *"Four"' "$tmp/vD/lang/xx.json" || { echo "  FAIL the source cell was not applied to the pack"; fail=1; }

# THE SAME CELLS AGAIN: every one is already carried byte for byte, so nothing is applied and the run says so.
# It used to print "N of the N written cells re-wrote a value the pack already held", which read as N cells of
# work and was N cells of nothing.
out=$(python3 "$tool" --tree "$tmp/vD" --cells "$tmp/source.json" --record "$tmp/rec-source.json" 2>&1); rc=$?
echo "  the same cells a second time: exit $rc"
echo "$out" | grep -q "applied 0 of 1 named cell(s)" || { echo "  FAIL a second apply did not report 0 applied of 1 named: $(echo "$out" | grep applied)"; fail=1; }
echo "$out" | grep -q "count as unchanged, not as applied" || { echo "  FAIL a second apply did not say the cell was unchanged"; fail=1; }

[ "$fail" -eq 0 ] && echo "PASS: the cells land on any pack set, the site's wording wins, revert is byte-exact, an English copy and a missing pack are refused by name, a tree with no packs is not a pass, a declared English-source cell is named as source, and a second apply reports 0 applied of the cells it named"
exit $fail
