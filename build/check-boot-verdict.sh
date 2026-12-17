#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/lib/boot-verdict.sh"
fixture=$(mktemp)
trap 'rm -f "$fixture"' EXIT
expect(){
  local name="$1" want="$2" got
  printf '%b' "$3" > "$fixture"
  got=$(orion_boot_guest_verdict "$fixture")
  if [ "$got" != "$want" ]; then
    printf 'FAIL: %s: expected %s, got %s\n' "$name" "$want" "$got" >&2
    exit 1
  fi
}
expect silent unmeasured ''
expect partial unmeasured 'ORION_SELFTEST_REQUESTED=1\nORION_SELFTEST desktop=fail\r\n'
expect malformed unmeasured 'ORION_SELFTEST result=okay\n'
expect pass ok '\033[?2004horion:~$ ORION_SELFTEST result=ok (app=ok)\r\n'
expect fail fail 'ORION_SELFTEST result=fail (app=fail)\n'
expect latest ok 'ORION_SELFTEST result=fail\nORION_SELFTEST result=ok (app=ok)\n'
test "$(orion_boot_driver_verdict 0 unmeasured)" = unmeasured
test "$(orion_boot_driver_verdict 1 unmeasured)" = unmeasured
test "$(orion_boot_driver_verdict 3 ok)" = unmeasured
test "$(orion_boot_driver_verdict 1 fail)" = fail
test "$(orion_boot_driver_verdict 1 ok)" = fail
test "$(orion_boot_driver_verdict 0 ok)" = pass
printf 'PASS: absent or partial markers never make a boot test pass or fail\n'
