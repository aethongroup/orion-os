#!/usr/bin/env bash
# The handler row asks the machine, not the runner.
#
# WHY THIS TEST EXISTS. Run 52775210203 (2026-12-30) carried the sample on the disc, on the installed
# disk, and opened it from Files - the guest printed EXE= with the sample's path in the same block.
# The row still reported "the sample is none what Files may reach - no sample at all", because the
# three questions that decide it (what type is this file, who opens that type, did our launcher run)
# were asked by the HARNESS on the runner, about a variable that only exists inside the guest, with a
# tool (xdg-mime) that is not installed on the runner at all. Three answers about the wrong machine,
# one of them about a machine that has no such tool.
#
# The fix moves the questions into the guest and reads the answers out of the console log. This test
# holds both halves: the questions must be asked inside the guest block, and the host must read the
# guest's answers rather than ask again.
#
#   bash build/tests/exe-handler-asks-the-guest.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# ---- 1. the questions are asked inside the guest block ----
# The filesopen step is a guest script between `run_step filesopen` and its closing EOS.
START=$(grep -n "run_step filesopen" "$SRC" | head -1 | cut -d: -f1)
END=$(awk -v s="${START:-0}" 'NR>s && /^EOS$/{print NR; exit}' "$SRC")
[ -n "${START:-}" ] && [ -n "${END:-}" ] || { echo "FAIL: the filesopen guest block could not be found in $SRC"; exit 1; }
GUEST="$(sed -n "${START},${END}p" "$SRC")"
HOST="$(sed -n "$((END + 1)),\$p" "$SRC")"

for q in "xdg-mime query filetype" "xdg-mime query default" "orion-wine-launch.log"; do
  case "$GUEST" in
    *"$q"*) pass "the guest is asked: $q" ;;
    *) fail "the guest is never asked: $q" ;;
  esac
done
# ---- 2. and the host does not ask again, because it cannot ----
# A comment that names the tool is fine and useful; an invocation is not. Only live lines count.
if printf '%s\n' "$HOST" | grep -v '^[[:space:]]*#' | grep -q 'xdg-mime'; then
  fail "the host still runs xdg-mime, which is not installed on the runner: that answer is about the wrong machine"
else
  pass "the host does not run xdg-mime (a comment naming it is allowed)"
fi
for p in '^EXE_TYPE=' '^EXE_HANDLER=' '^EXE_LAUNCH_LOG=' '^EXE='; do
  case "$HOST" in
    *"$p"*) pass "the host reads the guest's answer: $p" ;;
    *) fail "the host never reads: $p" ;;
  esac
done

# ---- 3. the parse itself, against a console log that says what the guest said ----
LOG="$TMP/serial.log"
cat > "$LOG" <<'EOS'
EXE=/usr/share/orion/samples/orion-hello.exe
OPEN_EXE={"ok": true, "app": "files", "pid": 2279}
EXE_TYPE=application/vnd.microsoft.portable-executable
EXE_HANDLER=orion-wine.desktop
EXE_LAUNCH_LOG=ORION_WINE_LAUNCH at=2026-12-30T18:50:00Z user=orion doc=/usr/share/orion/samples/orion-hello.exe handler=/usr/local/bin/orion-wine|
EOS
CURLOG="$LOG"
EXE="$(grep -o '^EXE=[^ ]*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
[ "${EXE:-none}" = "none" ] && EXE=""
EXE_TYPE="$(grep -o '^EXE_TYPE=.*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
EXE_HANDLER="$(grep -o '^EXE_HANDLER=.*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"
EXE_WINE_LOG="$(grep -o '^EXE_LAUNCH_LOG=.*' "$CURLOG" 2>/dev/null | tail -1 | cut -d= -f2-)"

[ "$EXE" = "/usr/share/orion/samples/orion-hello.exe" ] \
  && pass "the host gets the sample's path from the guest's line" \
  || fail "the host got '${EXE:-empty}' for the sample's path"
[ "$EXE_TYPE" = "application/vnd.microsoft.portable-executable" ] \
  && pass "the host gets the file's type from the guest" \
  || fail "the host got '${EXE_TYPE:-empty}' for the type"
[ "$EXE_HANDLER" = "orion-wine.desktop" ] \
  && pass "the host gets the default handler from the guest" \
  || fail "the host got '${EXE_HANDLER:-empty}' for the handler"
case "$EXE_WINE_LOG" in
  ORION_WINE_LAUNCH*) pass "the host gets our launcher's own line from the guest" ;;
  *) fail "the host got '${EXE_WINE_LOG:-empty}' for the launcher's line" ;;
esac

# ---- 4. and the verdict those four produce is the proven one ----
awk 'index($0,"exe_handler_verdict(){")==1{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/v.sh"
[ -s "$TMP/v.sh" ] || { echo "FAIL: exe_handler_verdict() could not be taken out of $SRC"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/v.sh"
V="$(exe_handler_verdict "$EXE_TYPE" "$EXE_HANDLER" "$EXE_WINE_LOG")"
case "$V" in
  proven:*) pass "the four answers give the proven verdict: ${V#*: }" ;;
  *) fail "the four answers did not prove: $V" ;;
esac
# The same keys with the package's handler must still fail, so the parse cannot make everything pass.
V2="$(exe_handler_verdict "$EXE_TYPE" "wine.desktop" "$EXE_WINE_LOG")"
case "$V2" in
  failed:*"came with a package"*) pass "the package's handler still fails with the same parse: ${V2#*: }" ;;
  *) fail "the package's handler did not fail: $V2" ;;
esac

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
