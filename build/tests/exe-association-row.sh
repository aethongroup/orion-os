#!/usr/bin/env bash
# ORION owns the Windows handler, and the row can tell our association from a package's.
#
# WHY THIS TEST EXISTS. Until 2026-12-30 the only thing on the image that claimed a Windows program
# was whatever handler the Debian wine package registered when it was installed. That is a behaviour
# ORION would inherit and lose without noticing, and it also makes the .exe row weak: a window on the
# screen cannot say whose association opened the file. ORION's own mimeapps.list now claims the
# Windows types and points them at /usr/local/bin/orion-wine, which writes down that it ran.
#
# THE CASE THAT MATTERS MOST IS THE ONE WHERE NOTHING LOOKS WRONG. Remove our association, leave the
# package's in place, and double-clicking a .exe still opens it. A row that only asks "did a window
# appear" passes there, and reports the wrong thing doing the work as a success. So this fixture
# feeds the same keys twice - once with our handler named, once with the package's - and requires
# different verdicts, the same rule the perf rows are held to.
#
#   bash build/tests/exe-association-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
ROW="$ROOT/build/install-test.sh"
MIME="$ROOT/build/live/includes.chroot/etc/xdg/mimeapps.list"
DESK="$ROOT/build/live/includes.chroot/usr/share/applications/orion-wine.desktop"
LAUNCH="$ROOT/build/live/includes.chroot/usr/local/bin/orion-wine"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$ROW" ] || { echo "FAIL: $ROW is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# index(), not a regex: the function's first line ends in a comment, and an ERE built from its
# brackets is a warning in awk and no match at all once the escapes are stripped.
awk 'index($0,"exe_handler_verdict(){")==1{on=1} on{print} on&&/^\}/{exit}' "$ROW" > "$TMP/v.sh"
[ -s "$TMP/v.sh" ] || { echo "FAIL: exe_handler_verdict() could not be taken out of $ROW (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/v.sh"

DOS=application/x-ms-dos-executable
PE=application/vnd.microsoft.portable-executable
OURS=orion-wine.desktop
OURLOG='ORION_WINE_LAUNCH at=2026-12-30T14:00:00Z user=orion doc=/usr/share/orion/samples/orion-hello.exe handler=/usr/local/bin/orion-wine|'
NOWINE='ORION_WINE_LAUNCH_NOWINE at=2026-12-30T14:00:00Z doc=/usr/share/orion/samples/orion-hello.exe why=no wine on this machine|'

# ---- our association, and our launcher's own line: proven ----
for T in "$DOS" "$PE"; do
  A="$(exe_handler_verdict "$T" "$OURS" "$OURLOG")"
  case "$A" in
    proven:*"default handler for it is ours"*) pass "ours, with our launcher's line, is proven and names the type ($T)" ;;
    *) fail "ours, with our launcher's line, was not proven: $A" ;;
  esac
done

# ---- THE WRONG THING DOING THE WORK. The package's handler is the default, the file opens, and our
# launcher never ran. A row that reads the window alone would call this a pass.
B="$(exe_handler_verdict "$DOS" "wine.desktop" "")"
case "$B" in
  failed:*"came with a package"*) pass "the package's handler doing the work is failed, in those words: ${B#*: }" ;;
  *) fail "the package's handler doing the work was not failed: $B" ;;
esac
[ "${A%%:*}" != "${B%%:*}" ] \
  && pass "the same type and the same (empty) log give different verdicts on the two handlers, which is the whole point" \
  || fail "both handlers got the same verdict (${A%%:*} / ${B%%:*}), so the association decided nothing"

# ---- ours is the default, and something else opened it anyway ----
C="$(exe_handler_verdict "$DOS" "$OURS" "")"
case "$C" in
  failed:*"our launcher never ran"*) pass "ours named but our launcher never ran is failed: ${C#*: }" ;;
  *) fail "ours named with no launcher line was not failed: $C" ;;
esac

# ---- our handler ran and found no wine: failed, with the launcher's reason ----
D="$(exe_handler_verdict "$DOS" "$OURS" "$NOWINE")"
case "$D" in
  failed:*"found no wine"*) pass "our handler ran and found no wine is failed, with the launcher's own line" ;;
  *) fail "our handler with no wine on the machine was not failed: $D" ;;
esac

# ---- nothing claims a Windows program at all ----
E="$(exe_handler_verdict "$DOS" "" "")"
case "$E" in
  failed:*"nothing on this machine claims"*) pass "no handler at all is failed, not unproven" ;;
  *) fail "no handler at all produced: $E" ;;
esac

# ---- the file is not typed as a Windows program, so nothing here tested the Windows handler ----
F="$(exe_handler_verdict "text/plain" "$OURS" "$OURLOG")"
case "$F" in
  failed:*"not a Windows program type"*) pass "a file the machine does not call a Windows program is failed, saying so" ;;
  *) fail "a non-Windows type produced: $F" ;;
esac
# ---- and a machine that could not be asked is unproven, never a verdict ----
G="$(exe_handler_verdict "" "" "")"
case "$G" in
  unproven:*) pass "a file type that could not be read is unproven, not a verdict on the desktop" ;;
  *) fail "an unreadable type produced: $G" ;;
esac

# ---- the association is ours, in the places the desktop reads it ----
for T in "$DOS" "$PE"; do
  grep -q "^${T}=orion-wine.desktop$" "$MIME" \
    && pass "mimeapps.list claims $T for our handler" \
    || fail "mimeapps.list does not claim $T, so a disc that types the file that way finds no handler of ours"
done
[ -f "$DESK" ] || fail "the desktop file that answers for the association is not there"
if [ -f "$DESK" ]; then
  grep -q '^Exec=/usr/local/bin/orion-wine %f$' "$DESK" \
    && pass "the desktop file runs our launcher with the file a person opened" \
    || fail "the desktop file does not run our launcher with the file"
  grep -q '^MimeType=.*application/x-ms-dos-executable' "$DESK" \
    && pass "the desktop file declares the Windows type it answers for" \
    || fail "the desktop file does not declare the Windows type"
fi
[ -f "$LAUNCH" ] || fail "our launcher is not there, so the association points at nothing"
if [ -f "$LAUNCH" ]; then
  bash -n "$LAUNCH" && pass "the launcher parses" || fail "the launcher does not parse"
  grep -q 'ORION_WINE_LAUNCH at=' "$LAUNCH" \
    && pass "the launcher writes the line the row reads back" \
    || fail "the launcher writes no line, so the row cannot tell our handler from a package's"
  grep -q 'ORION_WINE_LAUNCH_NOWINE' "$LAUNCH" \
    && pass "the launcher says so, in its own log, when there is no wine to run the file" \
    || fail "the launcher has no no-wine path, so a machine without Wine looks like a broken association"
fi
# A launcher that runs wine when wine is not there would hang a double-click. The exit is what keeps
# the desktop from waiting on a program that will never appear.
grep -q 'exit 127' "$LAUNCH" \
  && pass "the launcher exits instead of waiting when there is no wine" \
  || fail "the launcher does not exit when there is no wine"

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
