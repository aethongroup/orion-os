#!/usr/bin/env bash
# The updater measures the disk before it starts, and says what is short in words a person can act on.
#
# WHY THIS TEST EXISTS. Run 52775210203 (2026-12-30) ended a kernel update with "only 1560 MB free on
# the installed disk, and the update needs about 2500 MB" - after the attempt, which is the worst
# moment to learn it. The updater now measures before it fetches anything and refuses with the three
# numbers a person needs: what it needs, what is free, and how much is missing.
#
# The two easy things to get wrong, both covered here: counting only the download (the unpacked copy
# needs the same room again), and treating a manifest that states no sizes as a pass instead of
# saying the check could not be made.
#
#   bash build/tests/updater-space-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
UPD="$ROOT/build/live/includes.chroot/usr/local/bin/orion-update"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$UPD" ] || { echo "FAIL: $UPD is not there"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# Import the updater without running it, and call its own functions.
python3 - "$UPD" "$TMP" <<'PYX' > "$TMP/out" 2>&1
import contextlib, importlib.util, io, os, sys
from importlib.machinery import SourceFileLoader
sys.dont_write_bytecode = True   # importing the updater must not leave a __pycache__ in the tree
path, tmp = sys.argv[1], sys.argv[2]
loader = SourceFileLoader("orion_update", path)
spec = importlib.util.spec_from_loader("orion_update", loader)
m = importlib.util.module_from_spec(spec)
loader.exec_module(m)
fails = []
def check(name, cond, detail=""):
    if not cond: fails.append("%s: %s" % (name, detail))

MB = 1024 * 1024

# 1. the sentence carries all three numbers and tells the person what to do
s = m.space_sentence(2500 * MB, 1560 * MB, "the staging area")
check("need is named", "2500 MB" in s, s)
check("free is named", "1560 MB" in s, s)
check("the shortfall is computed", "940 MB" in s, s)
check("it says what to do", "delete" in s, s)
check("it names where", "the staging area" in s, s)

# 2. room enough: passes silently
man = {"components": {"shell": {"size": 1 * MB}, "apps": {"size": 1 * MB}}}
ok, why = m.space_check(man, tmp)
check("a small update in a directory with room passes", ok and why == "", (ok, why))

# 3. not enough room: refuses, and the sentence is the one above
man = {"components": {"shell": {"size": 10 ** 12}, "apps": {"size": 10 ** 12}}}
ok, why = m.space_check(man, tmp)
check("an update larger than the disk is refused", not ok, (ok, why))
check("the refusal is the three numbers", "needs" in why and "free" in why and "short" in why, why)

# 4. THE BYTES ARE COUNTED TWICE. The archive and what comes out of it both sit on the disk while it
# stages, so a 400 MB update needs 800 MB of room. A check that counted only the download would pass a
# machine that then fills up while unpacking - the same failure, one step later. Held to a fixed free
# space so the boundary is exact.
real_free = m.free_bytes
m.free_bytes = lambda path: 600 * MB
ok_small, _ = m.space_check({"components": {"shell": {"size": 250 * MB}}}, tmp)   # 500 MB <= 600
ok_exact, _ = m.space_check({"components": {"shell": {"size": 400 * MB}}}, tmp)   # 800 MB > 600
m.free_bytes = real_free
check("an update needing 500 of 600 MB free passes", ok_small, ok_small)
check("the same machine refuses 400 MB, because it needs 800", not ok_exact, ok_exact)

# 5. a manifest with no sizes is not a pass: it says the check could not be made
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    ok, why = m.space_check({"components": {"shell": {}, "apps": {}}}, tmp)
said = buf.getvalue()
check("a manifest that states no sizes does not read as a silent pass",
      "not measured" in said, said.strip())
check("and it says the update went ahead rather than failing", ok, (ok, why))

if fails:
    for f in fails: print("FAIL: %s" % f)
    sys.exit(1)
print("OK")
PYX
if grep -q '^OK$' "$TMP/out"; then
  grep -c . "$TMP/out" >/dev/null
  pass "space_sentence and space_check behave: $(head -1 "$TMP/out")"
else
  fail "$(cat "$TMP/out")"
fi

# ---- 6. and it runs BEFORE anything is fetched ----
CHK=$(grep -n 'ok, why = space_check' "$UPD" | head -1 | cut -d: -f1)
FET=$(grep -n 'fetch(base + comp\["url"\]' "$UPD" | head -1 | cut -d: -f1)
if [ -n "$CHK" ] && [ -n "$FET" ] && [ "$CHK" -lt "$FET" ]; then
  pass "the space check runs before the first fetch (line $CHK vs $FET)"
else
  fail "the space check is not before the fetch (check $CHK, fetch $FET)"
fi
grep -q 'def free_bytes' "$UPD" && pass "free space is measured on the filesystem that will hold the update" \
  || fail "the updater has no free-space measurement"
grep -q 'refusing: %s" % why' "$UPD" && pass "a refusal carries the sentence, not just a red" \
  || fail "a refusal does not carry its sentence"

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
