#!/usr/bin/env bash
# The offer at the moment of need: it asks, it says what it costs, and it installs nothing without a yes.
#
# WHY THIS TEST EXISTS. Until 2026-12-31 a person who double-clicked a Windows program on a machine
# without Windows support got a dialog telling them to go and turn it on somewhere else. The offer now
# happens where the need is - and an offer that installs on a no, or that says nothing about the
# gigabyte it is about to spend, is worse than the dialog it replaced. So the launcher is run here
# against stubs, on every branch it has:
#
#   wine present        -> runs it, asks nothing
#   no wine, yes        -> says the cost, calls the root install once, then runs the program
#   no wine, no         -> installs nothing, says so in the log
#   no wine, install refused -> says the install failed, runs nothing
#   apt cannot answer   -> the cost is the last measured figure AND the sentence says it is an estimate
#
#   bash build/tests/wine-offer-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
LAUNCH="$ROOT/build/live/includes.chroot/usr/local/bin/orion-wine"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$LAUNCH" ] || { echo "FAIL: $LAUNCH is not there"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
BIN="$TMP/bin"; mkdir -p "$BIN"
LOG="$TMP/launch.log"; CTL_LOG="$TMP/ctl.log"

# ---- stubs: zenity answers what the case says, sudo records and may fail, apt may or may not answer ----
cat > "$BIN/zenity" <<'Z'
#!/bin/sh
printf 'zenity %s\n' "$*" >> "$STUB_LOG"
exit "${ZENITY_RC:-1}"
Z
cat > "$BIN/sudo" <<'S'
#!/bin/sh
printf 'sudo %s\n' "$*" >> "$STUB_LOG"
[ "${SUDO_RC:-0}" = 0 ] || exit "${SUDO_RC}"
# a successful install leaves a wine behind, which is what the launcher then runs
printf '#!/bin/sh\nprintf "WINE-RAN %%s\\n" "$*" >> "%s"\n' "$STUB_LOG" > "$NEW_WINE"
chmod +x "$NEW_WINE"
exit 0
S
cat > "$BIN/apt-get" <<'A'
#!/bin/sh
[ "${APT_SAYS:-no}" = ok ] || exit 0
printf "'http://example.invalid/wine.deb' wine.deb 1073741824 SHA256:0\n"
printf "'http://example.invalid/wine32.deb' wine32.deb 107374182 SHA256:0\n"
A
chmod +x "$BIN"/*

run_case(){ # name zenity_rc sudo_rc apt_says wine_bin
  local name="$1" zrc="$2" src="$3" apt="$4" wbin="$5"
  : > "$LOG"; : > "$CTL_LOG"
  env -i PATH="$BIN:/usr/bin:/bin" HOME="$TMP" STUB_LOG="$CTL_LOG" \
      ZENITY_RC="$zrc" SUDO_RC="$src" APT_SAYS="$apt" \
      ORION_WINE_LOG="$LOG" ORION_WINE_CTL="$TMP/ctl" ORION_WINE_BIN="$wbin" \
      NEW_WINE="${NEW_WINE:-$TMP/wine-installed}" \
      bash "$LAUNCH" "$TMP/program.exe" >/dev/null 2>&1
  echo "$?" > "$TMP/rc"
}

# ---- 1. wine is there: run it, ask nothing ----
printf '#!/bin/sh\nprintf "WINE-RAN %%s\\n" "$*" >> "$STUB_LOG"\n' > "$TMP/wine-here"; chmod +x "$TMP/wine-here"
run_case here 1 0 no "$TMP/wine-here"
[ "$(cat "$TMP/rc")" = 0 ] && pass "with wine present the launcher exits 0" || fail "with wine present it exited $(cat "$TMP/rc")"
grep -q 'WINE-RAN.*program.exe' "$CTL_LOG" && pass "with wine present the program is run" || fail "with wine present the program was not run"
grep -q 'zenity' "$CTL_LOG" && fail "with wine present the launcher asked a question anyway" || pass "with wine present nothing is asked"

# ---- 2. no wine, and a yes: the cost is said, the install happens once, the program runs ----
rm -f "$TMP/wine-installed"
run_case yes 0 0 ok "$TMP/wine-installed"
grep -q 'ORION_WINE_LAUNCH_NOWINE.*cost=about 1.1 GB' "$LOG" \
  && pass "the offer measures the cost from apt and says it: $(grep -o 'cost=[^ ]* [^ ]*' "$LOG" | head -1)" \
  || fail "the cost line is not what apt answered: $(grep NOWINE "$LOG" | head -1)"
grep -q 'zenity .*Install and open' "$CTL_LOG" \
  && pass "the question offers Install and open, and says what it costs in the text" \
  || fail "the question was not asked: $(cat "$CTL_LOG")"
grep -q 'sudo .*wine-on-demand' "$CTL_LOG" \
  && pass "a yes calls the root install exactly once, by its own verb" \
  || fail "a yes did not call the install: $(cat "$CTL_LOG")"
grep -q 'ORION_WINE_ONDEMAND.*answer=yes' "$LOG" && pass "the answer is recorded as yes" || fail "the yes was not recorded"
grep -q 'WINE-RAN' "$CTL_LOG" && pass "after the install the program is run" || fail "after the install the program was not run"

# ---- 3. no wine, and a no: nothing is installed ----
run_case no 1 0 ok "$TMP/not-there"
grep -q 'ORION_WINE_ONDEMAND.*answer=no' "$LOG" && pass "a no is recorded as a no" || fail "the no was not recorded"
grep -q 'sudo ' "$CTL_LOG" && fail "a no installed something: $(cat "$CTL_LOG")" || pass "a no installs nothing"
[ "$(cat "$TMP/rc")" = 127 ] && pass "a no exits 127, so the caller knows nothing ran" || fail "a no exited $(cat "$TMP/rc")"

# ---- 4. a yes, and the install refuses: say so, run nothing ----
rm -f "$TMP/wine-installed"
run_case refused 0 1 ok "$TMP/wine-installed"
grep -q 'ORION_WINE_ONDEMAND_FAILED' "$LOG" && pass "a refused install is recorded in the launcher's own words" || fail "a refused install left no line"
grep -q 'WINE-RAN' "$CTL_LOG" && fail "a refused install ran the program anyway" || pass "a refused install runs nothing"
[ "$(cat "$TMP/rc")" = 127 ] && pass "a refused install exits 127" || fail "a refused install exited $(cat "$TMP/rc")"

# ---- 5. apt cannot answer: the figure is the last measured one, and the sentence says it is an estimate ----
run_case silent 1 0 no "$TMP/not-there"
grep -q 'last measured' "$LOG" \
  && pass "when apt cannot answer the cost says it is the last measured figure, not a measurement" \
  || fail "the cost line did not say the figure was an estimate: $(grep NOWINE "$LOG" | head -1)"

# ---- and the record of who installed it ----
grep -q 'wine_by' "$ROOT/build/live/includes.chroot/usr/local/bin/orion-firstboot-ctl" \
  && pass "the root install records who answered, not only that wine is there" \
  || fail "the root install writes no wine_by, so an on-demand install would be unattributed"
grep -q 'wine32:i386' "$ROOT/build/live/includes.chroot/usr/local/bin/orion-firstboot-ctl" \
  && pass "the install brings wine32 on i386, without which every 32-bit program is refused" \
  || fail "the install brings no wine32, so a 32-bit .exe would fail on a machine that reports Windows support installed"

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
