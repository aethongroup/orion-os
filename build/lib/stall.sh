#!/bin/bash
# Progress, not output.
#
# A step is stalled when nothing it touches has moved. Console silence is not stall:
# update-initramfs says nothing for minutes while it writes forty megabytes into /boot,
# and a detector that watches output calls that stuck - which is what run 49215813291
# did, failing a working install and tearing the machine down mid-write (it left a
# 0-byte /boot/initrd.img-....new behind as the evidence).
#
# Two things count as progress, and either one is enough:
#   - a new line on the serial console, with the clock and status bar taken out (the
#     console redraws a clock every minute, so raw output is not progress - run
#     49197310497's dead installer grew the log for ninety minutes that way);
#   - the disk image changing size or mtime, which is the guest writing to the disk.
#
# usage: stall.sh <serial-log> <disk-image> <state-file>   -> prints "<verdict> <secs> <why>"
#        stall.sh --self-test
set -u

sig_of(){  # log image
  local log="$1" img="$2" fp isig
  fp=$(tr -d '\000\r' < "$log" 2>/dev/null \
       | sed 's/\x1b\[[0-9;]*[A-Za-z]//g' \
       | sed -E 's/\[[^]]*shell[^]]*\]//g; s/\[ *Dec [0-9]+ *[0-9:]+ *\]//g' \
       | tr -s ' ' | md5sum | cut -d' ' -f1)
  isig=$(stat -c '%s:%Y' "$img" 2>/dev/null || echo none)
  printf '%s|%s' "$fp" "$isig"
}

if [ "${1:-}" = "--self-test" ]; then
  tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  log=$tmp/serial.log; img=$tmp/disk.qcow2; st=$tmp/state
  printf 'installer started\n' > "$log"; printf 'x' > "$img"
  ok=0; bad=0
  say(){ if [ "$1" = 1 ]; then echo "PASS $2"; ok=$((ok+1)); else echo "FAIL $2"; bad=$((bad+1)); fi; }

  # 1. a hung step: nothing new on the console, nothing written to the disk.
  #    The clock still redraws, which is exactly the case that fooled the old detector.
  rm -f "$st"; sig_of "$log" "$img" > "$st"
  for i in 1 2 3; do
    printf '\033[24;79H\033[H[ 2 shell  3 shell (4*log) ][ Dec 14 3:%02d ]' "$i" >> "$log"
    v=$(bash "$0" "$log" "$img" "$st" 2>/dev/null | cut -d' ' -f1)
  done
  [ "$v" = still ] && say 1 "a clock-only console with no disk writes reads as stalled" \
                   || say 0 "a clock-only console with no disk writes reads as stalled (got '$v')"

  # 2. update-initramfs: the console says nothing new, but /boot is growing, so the
  #    image grows. This must NOT read as stalled.
  printf 'finishing the installation\n' > "$log"
  rm -f "$st"; sig_of "$log" "$img" > "$st"
  for i in 1 2 3; do
    printf 'yyyyyyyyyyyy' >> "$img"
    v=$(bash "$0" "$log" "$img" "$st" 2>/dev/null | cut -d' ' -f1)
  done
  [ "$v" = moved ] && say 1 "a silent console with the disk image growing reads as progress" \
                   || say 0 "a silent console with the disk image growing reads as progress (got '$v')"

  # 3. and a real installer line on the console is progress even with no writes.
  printf 'partman: writing the partition table\n' >> "$log"
  v=$(bash "$0" "$log" "$img" "$st" 2>/dev/null | cut -d' ' -f1)
  [ "$v" = moved ] && say 1 "a new installer line reads as progress" \
                   || say 0 "a new installer line reads as progress (got '$v')"

  echo "self-test: $ok passed, $bad failed"
  [ "$bad" -eq 0 ]
  exit $?
fi

log="${1:?}"; img="${2:?}"; state="${3:?}"
now=$(sig_of "$log" "$img")
prev=$(cat "$state" 2>/dev/null || echo "")
secs=$(cat "$state.secs" 2>/dev/null || echo 0)
if [ "$now" = "$prev" ]; then
  secs=$((secs + 30))
  echo "still $secs nothing new on the console and nothing written to the disk"
else
  case "$now" in
    *"|"*) : ;;
  esac
  # say which half moved, so the log says what the machine was doing
  if [ "${now%%|*}" != "${prev%%|*}" ]; then why="a new line on the console"
  else why="a write to the disk"; fi
  secs=0
  echo "moved 0 $why"
fi
printf '%s' "$now" > "$state"
printf '%s' "$secs" > "$state.secs"
