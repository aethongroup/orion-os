#!/bin/sh
# The fixture for build/check-shell-patches-keep-keys.py. Both directions, because a rule that only ever
# passes is a rule nobody has seen work:
#   a patch that ADDS a cell and keeps every key it had must pass
#   a patch that DROPS one key must fail and NAME that key
# Run: sh build/tests/shell-patch-keys.sh   (exit 0 both directions hold, exit 1 one did not)
set -u
here=$(cd "$(dirname "$0")/../.." && pwd)
checker="$here/build/check-shell-patches-keep-keys.py"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/add" "$tmp/drop"

# A pack as it stands: two keys. The additive patch keeps both and adds a third.
base='{"a_one":"One","b_two":"Two"}'
added='{"a_one":"One","b_two":"Two","c_three":"Three"}'
printf 'diff --git a/lang/xx.json b/lang/xx.json\n--- a/lang/xx.json\n+++ b/lang/xx.json\n@@ -1 +1 @@\n-%s\n\\ No newline at end of file\n+%s\n\\ No newline at end of file\n' "$base" "$added" > "$tmp/add/0001-adds-a-cell.patch"
# The dropping patch takes b_two out - the shape that cost cy, de, fr and ga their five browser labels.
dropped='{"a_one":"One"}'
printf 'diff --git a/lang/xx.json b/lang/xx.json\n--- a/lang/xx.json\n+++ b/lang/xx.json\n@@ -1 +1 @@\n-%s\n\\ No newline at end of file\n+%s\n\\ No newline at end of file\n' "$base" "$dropped" > "$tmp/drop/0002-drops-a-key.patch"

fail=0
out=$(python3 "$checker" "$tmp/add" 2>&1); rc=$?
echo "  additive patch: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || { echo "  FAIL the additive patch was refused"; fail=1; }

out=$(python3 "$checker" "$tmp/drop" 2>&1); rc=$?
echo "  dropping patch: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 1 ] || { echo "  FAIL the dropping patch was not refused"; fail=1; }
echo "$out" | grep -q 'b_two' || { echo "  FAIL the refusal did not name the dropped key"; fail=1; }

# The empty case: nothing declared is a state, not a refusal, and the line must name the count it checked so the
# absence is recorded rather than assumed. Retiring the last declared patch on 2026-12-25 turned this from a
# theoretical case into main's actual state, and a guard that exits 3 on it fails a tree where nothing is wrong.
mkdir -p "$tmp/none"
out=$(python3 "$checker" "$tmp/none" 2>&1); rc=$?
echo "  no patch at all: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || { echo "  FAIL an empty patch dir was refused instead of recorded"; fail=1; }
echo "$out" | grep -q '0 patch(es) checked' || { echo "  FAIL the empty case did not name the count it checked"; fail=1; }

# A patch that touches no pack file is out of this rule's scope, but the count of them has to be on the line:
# "0 pack file(s) read" with no note of the ones skipped is the same defect as an empty population read as a pass.
mkdir -p "$tmp/nonpack"
printf 'diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -1 +1 @@\n-<html>\n+<html lang="xx">\n' > "$tmp/nonpack/0003-touches-no-pack.patch"
out=$(python3 "$checker" "$tmp/nonpack" 2>&1); rc=$?
echo "  a patch that touches no pack: exit $rc"
echo "$out" | sed 's/^/    /'
[ "$rc" -eq 0 ] || { echo "  FAIL a patch that touches no pack file was refused"; fail=1; }
echo "$out" | grep -q '1 non-pack file(s) skipped by name' || { echo "  FAIL the skip was not counted on the line"; fail=1; }

[ "$fail" -eq 0 ] && echo "PASS: a patch that adds cells passes, one that drops a key is refused and named, an empty dir is recorded as zero, and a patch that touches no pack is counted as skipped"
exit $fail
