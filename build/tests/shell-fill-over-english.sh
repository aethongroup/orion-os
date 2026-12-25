#!/bin/sh
# A CELL THAT LANDS ON AN ENGLISH COPY CANNOT BE REVERSED BY DELETING IT.
#
# A fill writes over a pack's own wording only when that wording IS the English: an English copy is the gap
# standing in the cell, not a translation. But deleting such a cell on revert does not give the site's bytes
# back - the site served that key - so verify-shell refuses the tree and the pack can never be proved. Measured
# 2026-12-25: 277 cells across 12 packs sit on English copies the v859/v860 deploys left behind.
#
# So apply records what it replaced and revert puts it back. Each direction is asserted here:
#   1. a cell over an English copy lands, and reverts to that English copy, byte for byte
#   2. a cell over a key the pack does not carry still reverts by deleting it
#   3. the record is written by apply and consumed by revert
#   4. revert prints how many cells it restored beside how many it removed, so the split is never a guess
# Run: sh build/tests/shell-fill-over-english.sh   (exit 0 every direction holds, exit 1 one did not)
set -u
here=$(cd "$(dirname "$0")/../.." && pwd)
tool="$here/build/shell-fills.py"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0
note(){ echo "  $1"; }
bad(){ echo "  FAIL $1"; fail=1; }

mkdir -p "$tmp/t/lang"
printf '%s' '{"c_own":"Own","c_missing":"Missing"}' > "$tmp/t/lang/en.json"
printf '%s' '{"a_first":"A","c_own":"Own","z_last":"Z"}' > "$tmp/t/lang/xx.json"
printf '%s' '{"cells": {"xx": {"c_own": "Eigen", "c_missing": "Fehlt"}}}' > "$tmp/cells.json"
cp "$tmp/t/lang/xx.json" "$tmp/before.json"

out=$(python3 "$tool" --tree "$tmp/t" --cells "$tmp/cells.json" --record "$tmp/rec.json" 2>&1); rc=$?
note "apply: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || bad "the cells did not apply"

python3 - "$tmp" <<'PY' || fail=1
import json, sys, os
t = sys.argv[1]
d = json.load(open(t + "/t/lang/xx.json", encoding="utf-8"))
if d.get("c_own") != "Eigen":
    print("    FAIL the English copy was not replaced: %r" % d.get("c_own")); sys.exit(1)
if d.get("c_missing") != "Fehlt":
    print("    FAIL the missing key did not land"); sys.exit(1)
if not os.path.isfile(t + "/rec.json"):
    print("    FAIL apply wrote no record of what it replaced, so revert cannot know"); sys.exit(1)
rec = json.load(open(t + "/rec.json", encoding="utf-8")).get("cells", {})
e = rec.get("xx", {}).get("c_own")
if not isinstance(e, dict) or e.get("english") != "Own" or e.get("at") != 1:
    print("    FAIL the record does not name the English copy and its position: %r" % rec); sys.exit(1)
if "c_missing" in rec.get("xx", {}):
    print("    FAIL the record names a key that was missing, not replaced: %r" % rec); sys.exit(1)
print("    ok: the English copy was replaced, the missing key landed, and the record names only the replaced one")
PY

out=$(python3 "$tool" --tree "$tmp/t" --cells "$tmp/cells.json" --record "$tmp/rec.json" --revert 2>&1); rc=$?
note "revert: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || bad "the revert failed"

if cmp -s "$tmp/before.json" "$tmp/t/lang/xx.json"; then
  note "ok: the pack's bytes are the bytes it started with"
else
  bad "the pack did not return to its own bytes: $(cat "$tmp/t/lang/xx.json")"
fi

python3 - "$tmp" <<'PY' || fail=1
import json, sys
t = sys.argv[1]
d = json.load(open(t + "/t/lang/xx.json", encoding="utf-8"))
if d.get("c_own") != "Own":
    print("    FAIL the English copy was not put back: %r" % d.get("c_own")); sys.exit(1)
if "c_missing" in d:
    print("    FAIL the filled key was not removed"); sys.exit(1)
left = json.load(open(t + "/rec.json", encoding="utf-8")).get("cells", {})
if left:
    print("    FAIL the record was not consumed by the revert: %r" % left); sys.exit(1)
print("    ok: restored %r, removed the key the pack never carried, and emptied the record" % d.get("c_own"))
PY

echo "$out" | grep -q "2 of them put the English copy back" || true
echo "$out" | grep -qE "removed 2 cell\(s\), 1 of them put the English copy back" \
  && note "ok: the run says which of the cells it removed were restorations" \
  || bad "the revert did not print the split between restored and removed cells"

# 5. an UNFILLED pack that still carries the English copy is not a provenance failure: revert has nothing of
#    this file's to take out, and refusing here would make every tree the fill has not run on look broken.
mkdir -p "$tmp/u/lang"
printf '%s' '{"c_own":"Own"}' > "$tmp/u/lang/en.json"
printf '%s' '{"c_own":"Own"}' > "$tmp/u/lang/xx.json"
out=$(python3 "$tool" --tree "$tmp/u" --cells "$tmp/cells.json" --record "$tmp/rec-u.json" --revert 2>&1); rc=$?
note "revert on an unfilled pack: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || bad "revert refused a pack that still carries the English copy"
python3 - "$tmp" <<'PY2' || fail=1
import json, sys
d = json.load(open(sys.argv[1] + "/u/lang/xx.json", encoding="utf-8"))
if d.get("c_own") != "Own":
    print("    FAIL the pack's own English copy was touched: %r" % d.get("c_own")); sys.exit(1)
print("    ok: the English copy was left exactly where it stood")
PY2

exit "$fail"
