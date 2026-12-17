#!/usr/bin/env bash
# Classify the guest's terminal marker without treating a request, partial result,
# or test-driver status as a result from the guest.
orion_boot_guest_verdict() {
  local marker
  marker=$(LC_ALL=C grep -aoE 'ORION_SELFTEST result=(ok|fail)([[:space:]]|$)' "$1" 2>/dev/null | tail -1)
  case "$marker" in
    *result=ok*) printf '%s\n' ok ;;
    *result=fail*) printf '%s\n' fail ;;
    *) printf '%s\n' unmeasured ;;
  esac
}

orion_boot_driver_verdict() {
  case "$1:$2" in
    0:ok) printf '%s\n' pass ;;
    1:fail|1:ok) printf '%s\n' fail ;;
    *) printf '%s\n' unmeasured ;;
  esac
}
