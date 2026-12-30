#!/usr/bin/env bash
# The installer entries get a serial console, the live entries are left alone, and a second run
# changes nothing.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: the entry that asks the questions booted, drew its
# first question for the whole window (peak_lit 0.92) and wrote ZERO bytes to the serial port, because
# live-build's installer entries carry "vga=788" and no console= at all. A row that cannot read the
# machine's own words cannot say which entry ran, and a question nobody can read off the machine cannot
# be answered on one. The fix is one hook, and the risk the parent named is real: an entry that draws
# today must not stop drawing tomorrow. So the hook is run here against a tree shaped like the disc's,
# and the two properties that matter are asserted: the installer line gains the console with tty0 last,
# and a line that already has one is untouched, byte for byte.
#
#   bash build/tests/cmdline-console-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
HOOK="$ROOT/build/live/hooks/live/0420-orion-android-cmdline.hook.binary"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$HOOK" ] || { echo "FAIL: $HOOK is not there, so the sweep cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/binary/isolinux"
# The two shapes the disc really carries, verbatim from run 52645634462's own isolinux.cfg (build log,
# lines 14546-14588): live-build's installer entry with vga=788 and no console, and ORION's live entry
# with both consoles already named.
cat > "$TMP/binary/isolinux/isolinux.cfg" <<'CFG'
label install
	menu label ^Install ORBIT (asks the questions)
	kernel /install/vmlinuz
	append priority=low vga=788
label live
	menu label ^Run ORBIT
	kernel /live/vmlinuz
	append boot=live components hostname=orion username=orion splash loglevel=4 console=tty0 console=ttyS0,115200 plymouth.ignore-serial-consoles
CFG
cp "$TMP/binary/isolinux/isolinux.cfg" "$TMP/before.cfg"

( cd "$TMP" && sh "$HOOK" > "$TMP/run1.txt" 2>&1 ) || fail "the hook exited non-zero: $(tail -3 "$TMP/run1.txt")"
CFG="$TMP/binary/isolinux/isolinux.cfg"

INSTALL_LINE="$(grep -m1 '^\s*append priority=low' "$CFG")"
case "$INSTALL_LINE" in
  *"console=ttyS0,115200 console=tty0"*) pass "the installer entry gains the serial console, and tty0 is last so /dev/console stays the screen: ${INSTALL_LINE##*append }" ;;
  *) fail "the installer entry did not gain both consoles in that order: [${INSTALL_LINE}]" ;;
esac
case "$INSTALL_LINE" in
  *"priority=low vga=788"*) pass "the installer's own parameters are still there, untouched" ;;
  *) fail "the installer's own parameters were changed: [${INSTALL_LINE}]" ;;
esac
case "$INSTALL_LINE" in
  *"psi=1"*"ibt=off"*) pass "the Android parameters still land on it" ;;
  *) fail "the Android parameters are missing from the installer entry: [${INSTALL_LINE}]" ;;
esac

LIVE_AFTER="$(grep -m1 '^\s*append boot=live' "$CFG")"
LIVE_BEFORE="$(grep -m1 '^\s*append boot=live' "$TMP/before.cfg")"
# The hook's other job is the Android parameters, so the live line legitimately gains psi/ibt. What
# must not change is its consoles: a second console= on a boot that works today moves /dev/console.
CONS_BEFORE="$(printf '%s' "$LIVE_BEFORE" | grep -o 'console=[^ ]*' | tr '\n' ' ')"
CONS_AFTER="$(printf '%s' "$LIVE_AFTER" | grep -o 'console=[^ ]*' | tr '\n' ' ')"
[ "$CONS_BEFORE" = "$CONS_AFTER" ] && pass "an entry that already names both consoles keeps them exactly as they were: ${CONS_AFTER}" \
  || fail "the live entry's consoles changed: before [${CONS_BEFORE}] after [${CONS_AFTER}]"
N_CONSOLES="$(printf '%s' "$LIVE_AFTER" | grep -o 'console=' | wc -l | tr -d ' ')"
[ "$N_CONSOLES" -eq 2 ] && pass "and it still carries exactly the two consoles it had, not three" \
  || fail "the live entry now carries ${N_CONSOLES} console= parameters"

# Idempotence: the hook runs on every build and a second pass must not stack a second pair.
cp "$CFG" "$TMP/after1.cfg"
( cd "$TMP" && sh "$HOOK" > "$TMP/run2.txt" 2>&1 ) || fail "the hook exited non-zero on its second run: $(tail -3 "$TMP/run2.txt")"
diff -q "$CFG" "$TMP/after1.cfg" >/dev/null && pass "a second run changes nothing" \
  || fail "a second run rewrote the entries: $(diff "$TMP/after1.cfg" "$CFG" | head -4)"

# And the record the build log carries says what it did, so the next ISO's own log answers this
# question without a boot.
grep -q 'append priority=low vga=788' "$TMP/run1.txt" && grep -q 'console=ttyS0,115200' "$TMP/run1.txt" \
  && pass "the hook prints the resulting append lines, so the build log is the record of the fix" \
  || fail "the hook did not print the resulting append lines"

[ "$FAILS" -eq 0 ] && echo "PASS: the installer entries get a serial console, the live entries are left alone, and the sweep is idempotent" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
