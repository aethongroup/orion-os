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

# And the empty case: a checker that read nothing must not pass.
mkdir -p "$tmp/none"
out=$(python3 "$checker" "$tmp/none" 2>&1); rc=$?
echo "  no patch at all: exit $rc"
[ "$rc" -eq 3 ] || { echo "  FAIL an empty patch dir did not exit 3"; fail=1; }

[ "$fail" -eq 0 ] && echo "PASS: a patch that adds cells passes, one that drops a key is refused and named, and an empty dir is not a pass"
exit $fail
