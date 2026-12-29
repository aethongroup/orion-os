#!/usr/bin/env bash
# The window-floor row reads the probe window twice, prints what the watcher had to scan on a pass as
# well as on a fail, and does not call a window that grows at 35 s a pass.
#
# WHY THIS TEST EXISTS. Run 52607354668, 2026-12-29: the probe window was 300 px when it was read 8 s
# after it opened (the frame p4-window-floor.png shows it at 300, running off the bottom edge) and the
# row failed on that one read. A watcher that walks every visible window at three to four subprocess
# calls each may simply not have got there yet - and a row that looks once cannot tell that from a
# watcher that never acts. So: two reads, the scan count in every sentence, and a window that grows
# late is a failure of the watcher that says the product's rule works.
#
#   bash build/tests/window-floor-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '$0 ~ "^window_floor_verdict\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/wf.sh"
[ -s "$TMP/wf.sh" ] || { echo "FAIL: window_floor_verdict() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/wf.sh"

# The row that failed: one read at 8 s, nothing else. Kept as the old rule so the fixture shows the
# same numbers judged wrong by it and right by the new one.
old_verdict(){ if [ "${2:-0}" -ge 640 ] 2>/dev/null; then echo "proven: grown to $2 px"; else echo "failed: still $2 px"; fi; }

SLOW="$(window_floor_verdict running 4242 300 640 812 9)"
STUCK="$(window_floor_verdict running 4242 300 300 812 9)"
FAST="$(window_floor_verdict running 4242 640 "" 40 6)"
NOWATCH="$(window_floor_verdict none "" 300 "" 812 9)"
NOTRUN="$(window_floor_verdict notrunning "" 300 "" 812 9)"
UNREAD="$(window_floor_verdict unread "" 300 "" 812 9)"
NOHEIGHT="$(window_floor_verdict running 4242 "" "" 812 9)"

OLD_SLOW="$(old_verdict running 300)"
[ "$OLD_SLOW" = "failed: still 300 px" ] \
  && pass "the old rule failed the 8 s read (${OLD_SLOW}) and could say nothing else about it" \
  || fail "the old rule did not reproduce the failure (${OLD_SLOW})"

case "$SLOW" in
  failed:*"stayed 300 px"*"was 640 px at 35 s"*"too slow"*"812 visible windows"*"9 of them managed toplevels"*)
    pass "a window that grows at 35 s is a failure that names both facts and the scan: ${SLOW}" ;;
  *) fail "a late growth was not reported as a slow watcher with both numbers: ${SLOW}" ;;
esac
case "$STUCK" in
  failed:*"still 300 px at 35 s"*"812 visible windows"*) pass "a window that never grows fails with the scan count: ${STUCK}" ;;
  *) fail "a window that never grows was not failed with the count: ${STUCK}" ;;
esac
case "$FAST" in
  proven:*"grown to 640 px"*"40 visible windows"*"6 of them managed toplevels"*)
    pass "a pass carries the scan count too, which is the whole point of printing it: ${FAST}" ;;
  *) fail "a pass did not carry the scan count: ${FAST}" ;;
esac
case "$NOWATCH" in
  failed:*"no orion-minheight watcher"*"812 visible windows"*) pass "no watcher in the image: failed with the count (${NOWATCH})" ;;
  *) fail "a missing watcher was not failed with the count: ${NOWATCH}" ;;
esac
case "$NOTRUN" in
  failed:*"is not running"*) pass "installed and not running: failed (${NOTRUN})" ;;
  *) fail "a watcher that is not running was not failed: ${NOTRUN}" ;;
esac
case "$UNREAD" in
  unproven:*"could not be read"*) pass "an unreadable watcher state: unproven (${UNREAD})" ;;
  *) fail "an unreadable watcher state was not unproven: ${UNREAD}" ;;
esac
case "$NOHEIGHT" in
  unproven:*"height could not be read"*"812 visible windows"*) pass "an unreadable height: unproven with the count (${NOHEIGHT})" ;;
  *) fail "an unreadable height was not unproven with the count: ${NOHEIGHT}" ;;
esac

[ "$FAILS" -eq 0 ] && echo "PASS: the window-floor row measures twice, prints the scan on a pass and a fail, and calls a late growth a slow watcher" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
