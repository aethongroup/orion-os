#!/usr/bin/env bash
# The .deb launch names its mechanism, and a mechanism the harness does not have is not a product red.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: the boot step's own driver line was
# "result=pass guest=ok exit=0" - the disc booted - and three rows inside the guest went red. One of
# them was the .deb route, and its serial log ended with "-bash: runuser: command not found". The
# harness launched the sample with a binary it assumed, so programs-deb-open and programs-deb-install
# were unproven for the test's own missing file rather than for anything the installer did.
#
#   bash build/tests/deb-launch-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the launch cannot be tested"; exit 1; }

# ---- the resolver itself, taken out of the harness and run ----
RES="$(sed -n "s/^DEB_LAUNCHER='\(.*\)'$/\1/p" "$SRC")"
[ -n "$RES" ] || { echo "FAIL: DEB_LAUNCHER is not in $SRC (the marker moved); a test that silently tests nothing is worse than no test"; exit 1; }

# A console shell whose PATH stops at /bin is the shell that answered "command not found" for a
# binary in /usr/sbin. Run the resolver in exactly that shape.
OUT="$(PATH=/usr/local/bin:/usr/bin:/bin sh -c "$RES; echo RESOLVED=\$R")"
R="${OUT#RESOLVED=}"
case "$R" in
  /*) if [ -x "$R" ]; then pass "the launch resolves to an executable by path: $R"; else fail "the launch resolved to $R, which is not executable on this machine"; fi ;;
  su) pass "no runuser on this machine, so the launch falls back to su rather than to a command not found" ;;
  *) fail "the resolver answered [$R], which is neither an absolute path nor su" ;;
esac
case "$OUT" in
  *"command not found"*) fail "the resolver itself prints a command-not-found line: $OUT" ;;
  *) pass "the resolver never asks the shell to find the binary on PATH" ;;
esac

# ---- the fallback, on a machine where neither runuser path exists ----
NORES="$(printf '%s' "$RES" | sed 's#/usr/sbin/runuser#/nonexistent/runuser#; s#/usr/bin/runuser#/nonexistent/runuser#')"
OUT="$(PATH=/usr/local/bin:/usr/bin:/bin sh -c "$NORES; echo RESOLVED=\$R")"
[ "${OUT#RESOLVED=}" = "su" ] && pass "with no runuser anywhere the resolver lands on su, and the log will say so" \
  || fail "with no runuser the resolver answered [${OUT#RESOLVED=}] instead of su"

# ---- the choice is written where the row already reads ----
grep -q 'echo LAUNCHER=\\\$R >> /tmp/gdebi.log' "$SRC" \
  && pass "the mechanism used is appended to the installer's own log, so the row can name it" \
  || fail "the mechanism is not recorded, so a launch that never happened still reads as an installer that did nothing"
# APPENDED, NOT WRITTEN. The resolver's own line truncates the log (`> /tmp/gdebi.log`) to start it, and this line
# runs in the same command as the resolver; a `>` here would erase the UID/USER line the resolver had just written,
# and the row would then read a log with no resolver line and blame the installer for it. Measured 2026-12-30: run
# 52772913885 went red on this fixture demanding exactly that `>` while the harness appends - the test was wrong
# and the harness was right.
grep -q 'echo LAUNCHER=\\\$R > /tmp/gdebi.log' "$SRC" \
  && fail "the LAUNCHER line truncates the installer's log, which erases the UID line the resolver wrote in the same command" \
  || pass "the LAUNCHER line appends, so the resolver's own UID line survives it"
grep -q 'ser --send "runuser' "$SRC" \
  && fail "the harness still sends the bare word runuser to a shell that has no PATH for it" \
  || pass "the bare runuser call is gone from the sent line"

# ---- and a missing mechanism is the harness's own red, not the product's ----
grep -q "the harness's own missing binary" "$SRC" \
  && pass "a launch that failed on a missing binary says so instead of blaming the installer" \
  || fail "programs-deb-open would still report a missing harness binary as a fact about the installer"
grep -q 'the installer was never started' "$SRC" \
  && pass "programs-deb-install says the installer was never started rather than that the package did not install" \
  || fail "programs-deb-install has no branch for an installer that was never started"

[ "$FAILS" -eq 0 ] && echo "PASS: the .deb launch names its mechanism and a missing one is the harness's own red" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
