#!/usr/bin/env bash
# A failed connect names the path it could not reach, and says whether the socket was there BEFORE
# it tries.
#
# WHY. Run 52775210203 printed, as the whole explanation of three unmeasured rows:
#   files token: none answer=[{"ok": false, "error": "FileNotFoundError: [Errno 2] No such file or directory"}]
# The probe constructs the socket path, so it knows it; the exception does not carry it, because a
# unix-socket connect opens no file Python could name. A message that depends on the exception for
# the one fact the reader needs is a message that goes blank exactly when it matters.
#
# The probe is read out of install-test.sh and run for real against a path that is not there, so
# this checks the code that ships rather than a copy of it.
#
#   bash build/tests/host-socket-message-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
TEST="$ROOT/build/install-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# the probe, verbatim, from the heredoc the step sends to the machine
python3 - "$TEST" "$TMP/probe.py" <<'PY'
import re, sys
src = open(sys.argv[1], encoding='utf-8').read()
m = re.search(r"ANS=\"\$\(python3 - <<'PY2'\n(.*?)\nPY2\n\)\"", src, re.S)
if not m:
    sys.stderr.write("could not find the host-socket probe in install-test.sh\n")
    raise SystemExit(1)
open(sys.argv[2], 'w', encoding='utf-8').write(m.group(1) + "\n")
PY
[ -s "$TMP/probe.py" ] || { fail "the probe was not found in install-test.sh"; echo; echo "$FAILS check(s) failed"; exit 1; }
pass "the host-socket probe is in install-test.sh and can be read out of it"

MISSING="$TMP/no-such-socket-$$.sock"
OUT="$(ORION_HOST_SOCK="$MISSING" python3 "$TMP/probe.py" 2>&1)"
printf '%s\n' "$OUT" | sed 's/^/  /'
case "$OUT" in
  *"$MISSING"*) pass "the failure names the path it could not reach" ;;
  *) fail "the failure does not name the path (looked for ${MISSING})" ;;
esac
case "$OUT" in
  *"cannot connect to"*) pass "the message says what it was trying to do" ;;
  *) fail "the message does not say it was a connect" ;;
esac
# THE DIAGNOSTIC COMES FIRST. If SESSION_SOCKET is printed after the attempt, a run that dies at
# the mint never prints it - which is the shape this fixture exists to keep out.
FIRST="$(printf '%s\n' "$OUT" | head -1)"
case "$FIRST" in
  SESSION_SOCKET=missing*) pass "the socket's own state is printed before the attempt" ;;
  *) fail "the first line is not the socket's state: ${FIRST}" ;;
esac
# and on the happy path the same line is there too, so a present socket reads as present
mkdir -p "$TMP/dir"
OUT2="$(ORION_HOST_SOCK="$TMP/dir" python3 "$TMP/probe.py" 2>&1)"
case "$(printf '%s\n' "$OUT2" | head -1)" in
  SESSION_SOCKET=present*) pass "a path that exists reads as present, before the attempt" ;;
  *) fail "a present path did not read as present: $(printf '%s\n' "$OUT2" | head -1)" ;;
esac

printf '\n%d check(s) failed\n' "$FAILS"
[ "$FAILS" -eq 0 ]
