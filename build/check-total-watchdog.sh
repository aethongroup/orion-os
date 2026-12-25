#!/bin/bash
# THE TOTAL CAP MUST FIRE FROM WALL CLOCK, NOT FROM A PHASE BOUNDARY.
#
# install-test.sh's total_guard is called between phases, so a phase that hangs never reaches it: run 51702169927 sat
# in that step from 02:56:40Z past 07:08, more than half an hour past a 13200s cap. The watchdog at the top of the
# script enforces the same number from wall clock. This proves it stops a script that would otherwise finish, and the
# control proves the test can fail: the same stub without the watchdog runs to the end and says so.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SNIP="$(sed -n '/^if \[ -z "\${ORION_TOTAL_WRAPPED:-}" \]/,/^fi$/p' "$HERE/install-test.sh")"
[ -n "$SNIP" ] || { echo "FAIL: install-test.sh no longer installs a total watchdog"; exit 1; }

stub(){ # $1 = 1 include the watchdog, 0 leave it out. The body runs ten seconds and then says SURVIVED.
  local d; d="$(mktemp -d)"
  { echo '#!/bin/bash'; echo 'MAX_TOTAL=2'; echo 'START_TS=$(date +%s)'
    [ "$1" = 1 ] && printf '%s\n' "$SNIP"
    echo 'sleep 10'; echo 'echo SURVIVED'; } > "$d/run.sh"
  chmod +x "$d/run.sh"; echo "$d"
}

D1="$(stub 1)"; T0=$(date +%s)
OUT1="$(timeout 25 bash "$D1/run.sh" 2>&1)"; T1=$(date +%s); rm -rf "$D1"
ELAPSED=$((T1 - T0))
case "$OUT1" in *SURVIVED*) echo "FAIL: the watchdog did not stop a script that outlived MAX_TOTAL"; exit 1;; esac
case "$OUT1" in *PHASE_TOTAL_CAP*) ;; *) echo "FAIL: it stopped, but did not say why: $OUT1"; exit 1;; esac
if [ "$ELAPSED" -ge 9 ]; then echo "FAIL: it ran ${ELAPSED}s with MAX_TOTAL=2, so the watchdog was not what ended it"; exit 1; fi

D0="$(stub 0)"
OUT0="$(timeout 25 bash "$D0/run.sh" 2>&1)"; rm -rf "$D0"
case "$OUT0" in *SURVIVED*) ;; *) echo "FAIL: the control (no watchdog) did not reach the end, so this test proves nothing"; exit 1;; esac
echo "total watchdog: stopped a 10s script after ${ELAPSED}s at a 2s cap with a named reason, and the same script without it ran to the end"
