#!/usr/bin/env bash
# orion-minheight walks the window manager's own list, once per pass, and still grows a short window.
#
# WHY THIS TEST EXISTS. The watcher used to enumerate with `xdotool search --onlyvisible --class ""`,
# which returns every window the display has, children included, and then ran three to four subprocess
# calls on each before it acted, once a second. On the ORION desktop the shell alone is a WebKit window
# tree of hundreds of windows, so one pass cost tens of seconds: run 52607354668, 2026-12-29 opened a
# 300 px window and it was still 300 px eight seconds later. This stubs xprop and xdotool on PATH, so
# the walk and the decision are tested without an X server, and it counts the calls: one xprop -root
# per pass, none of them a search over every window.
#
#   bash build/tests/minheight-walk.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/live/includes.chroot/usr/local/bin/orion-minheight"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the watcher cannot be tested"; exit 1; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
BIN="$TMP/bin"; mkdir -p "$BIN"
CALLS="$TMP/calls"

# Three managed windows: a normal 300 px one to grow, a maximized one to leave alone, and the shell's
# own window to leave alone. Plus one id in the list that is not a window at all, because a list that
# names a dead id must not stop the pass.
cat > "$BIN/xprop" <<'STUB'
#!/usr/bin/env bash
echo "xprop $*" >> "$CALLS"
case "$1" in
  -root) echo '_NET_CLIENT_LIST(WINDOW): window id # 0x1, 0x2, 0x3, 0xdead' ;;
  -id)
    case "$2" in
      0x1) case "$3" in
             WM_CLASS) echo 'WM_CLASS(STRING) = "probe", "Probe"' ;;
             _NET_WM_STATE) echo '_NET_WM_STATE(ATOM) = ' ;;
             _NET_WM_WINDOW_TYPE) echo '_NET_WM_WINDOW_TYPE(ATOM) = _NET_WM_WINDOW_TYPE_NORMAL' ;;
           esac ;;
      0x2) case "$3" in
             WM_CLASS) echo 'WM_CLASS(STRING) = "big", "Big"' ;;
             _NET_WM_STATE) echo '_NET_WM_STATE(ATOM) = _NET_WM_STATE_MAXIMIZED_VERT, _NET_WM_STATE_MAXIMIZED_HORZ' ;;
             _NET_WM_WINDOW_TYPE) echo '_NET_WM_WINDOW_TYPE(ATOM) = _NET_WM_WINDOW_TYPE_NORMAL' ;;
           esac ;;
      0x3) case "$3" in
             WM_CLASS) echo 'WM_CLASS(STRING) = "orion-shell", "Orion-shell"' ;;
             _NET_WM_STATE) echo '_NET_WM_STATE(ATOM) = ' ;;
             _NET_WM_WINDOW_TYPE) echo '_NET_WM_WINDOW_TYPE(ATOM) = _NET_WM_WINDOW_TYPE_NORMAL' ;;
           esac ;;
    esac ;;
esac
STUB
cat > "$BIN/xdotool" <<'STUB'
#!/usr/bin/env bash
echo "xdotool $*" >> "$CALLS"
case "$1" in
  getdisplaygeometry) echo "1280 800" ;;
  getwindowgeometry) echo "X=0"; echo "Y=0"; echo "WIDTH=700"; echo "HEIGHT=300"; echo "SCREEN=0" ;;
  search) echo "0x1 0x2 0x3 0x4 0x5 0x6 0x7 0x8" ;;   # the old walk, if anything still asks for it
  windowsize) echo "resized $2 to $3x$4" ;;
  windowmove) : ;;
esac
STUB
chmod +x "$BIN/xprop" "$BIN/xdotool"

: > "$CALLS"
PATH="$BIN:$PATH" CALLS="$CALLS" ORION_MIN_H=640 python3 "$SRC" --once || fail "the watcher exited non-zero on a stubbed pass"

ROOTS="$(grep -c '^xprop -root _NET_CLIENT_LIST$' "$CALLS" || true)"
SEARCHES="$(grep -c '^xdotool search' "$CALLS" || true)"
RESIZE="$(grep '^xdotool windowsize' "$CALLS" || true)"
TOTAL="$(wc -l < "$CALLS")"

[ "${ROOTS:-0}" -eq 1 ] \
  && pass "the pass reads the window manager's list once (xprop -root _NET_CLIENT_LIST)" \
  || fail "the pass read the list ${ROOTS:-0} times, not once"
[ "${SEARCHES:-0}" -eq 0 ] \
  && pass "nothing searches every window on the display any more" \
  || fail "the walk still searches every window (${SEARCHES} xdotool search call(s))"
case "$RESIZE" in
  "xdotool windowsize 0x1 700 640") pass "the 300 px window is grown to 640 by its own width: ${RESIZE}" ;;
  "") fail "the 300 px window was not grown at all" ;;
  *) fail "the window was resized to something other than 700x640: ${RESIZE}" ;;
esac
[ "$(grep -c 'windowsize 0x2' "$CALLS" || true)" -eq 0 ] \
  && pass "the maximized window is left alone" \
  || fail "the watcher resized a maximized window"
[ "$(grep -c 'windowsize 0x3' "$CALLS" || true)" -eq 0 ] \
  && pass "the shell's own window is left alone" \
  || fail "the watcher resized the shell window"
[ "${TOTAL:-0}" -le 14 ] \
  && pass "the whole pass is ${TOTAL} calls, so a 300 px window is reached in the first second" \
  || fail "the pass took ${TOTAL} calls, which is the shape of the slow walk this replaced"

[ "$FAILS" -eq 0 ] && echo "PASS: the watcher walks the managed list once, grows a short window, and leaves the rest alone" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
