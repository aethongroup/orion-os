#!/bin/bash
# Run a script inside the built ORION image, on the real session, and keep what it said.
#
# This is the harness the shell lane asked for: the image is the only machine in this fleet
# with a real WebKit2 and a real ORION desktop, and a probe that cannot run here cannot run
# anywhere. It boots the image, waits until the shell host is actually serving the desktop,
# logs in on the console, runs the script as the orion user with DISPLAY=:0 - the actual
# GTK/WebKit host, not a substitute - and captures its stdout, its exit code, the session
# before and after, and the machine's own diagnostics.
#
# Everything the guest produces leaves through a 9p share, not through the console. The
# emulated UART mangles long command lines (this repository has known that since a base64
# payload arrived with bytes changed inside it), and two runs were lost to capture blocks
# that were too long to arrive intact. The console is now used only for short commands whose
# answers are a single number or marker.
#
# Exit codes, the same meaning as every other check in this repo (build/GATES.md):
#   0  the script ran and exited 0
#   1  the script ran and exited non-zero, or it is not in the image
#   3  could not measure: no desktop, no console, or the share could not be mounted - the
#      reason is printed, and the frame and the shell log are kept either way
#
# Usage: tools/ci/probe-in-image.sh [iso] [outdir]
#   PROBE_IN_IMAGE  the script's path inside the image (default /usr/share/orion/probe/probe.sh)
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# The helpers this borrows (qmon-shot.py, serial-run.py) live with the build, not next to
# this file: it sits in tools/ci on purpose, so that committing it does not match the ISO
# build's own paths filter and start a full image build nobody asked for.
HELPERS="$(cd "$HERE/../../build" && pwd)"
ISO="${1:-$PWD/output/orion-os-0.9-amd64.iso}"
OUT="${2:-$PWD/screenshots-probe}"
PROBE_IN_IMAGE="${PROBE_IN_IMAGE:-/usr/share/orion/probe/probe.sh}"
PROBE_TIMEOUT="${PROBE_TIMEOUT:-180}"
BOOT_WAIT="${BOOT_WAIT:-1500}"

if [ ! -f "$ISO" ]; then echo "ERROR: no ISO at $ISO" >&2; exit 3; fi
mkdir -p "$OUT" "$OUT/from-guest" /tmp/shots-probe
rm -f /tmp/probe-serial.log /tmp/probe-qmon /tmp/probe-ser.sock
: > /tmp/probe-serial.log
LOG=/tmp/probe-serial.log
QMON=/tmp/probe-qmon
SERSOCK=/tmp/probe-ser.sock

say(){ printf '%s\n' "$*"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf '%s\n' "$*" >> "$GITHUB_STEP_SUMMARY"; return 0; }

KVM=""; if [ -e /dev/kvm ] && [ -w /dev/kvm ]; then KVM="-enable-kvm -cpu host"; fi
echo "booting $ISO (kvm: ${KVM:-no}), probe $PROBE_IN_IMAGE"
# 4 GB: a WebKit2 page with a camera pipeline, a compositor and a desktop in one guest needs
# more than the 2 GB the boot test gives it.
qemu-system-x86_64 $KVM -m 4096 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:$QMON,server,nowait \
  -chardev "socket,id=ser0,path=$SERSOCK,server=on,wait=off,logfile=$LOG" \
  -serial chardev:ser0 -no-reboot \
  -nic none \
  -virtfs local,path="$OUT/from-guest",mount_tag=probeout,security_model=none,readonly=off &
QPID=$!
shot(){ python3 "$HELPERS/qmon-shot.py" "$QMON" "$1" >/dev/null 2>&1 || true; }
flush_shots(){
  python3 - "$OUT" <<'PYF'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
for ppm in sorted(glob.glob('/tmp/shots-probe/*.ppm')):
    name = os.path.basename(ppm)[:-4] + '.png'
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception as exc:
        print('cannot read %s: %s' % (ppm, exc)); continue
    im.save(os.path.join(out, name))
    px = list(im.resize((200, 120)).getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    print('%-18s %s lit=%.2f distinct_colors=%d' % (name, im.size, lit, len(set(px))))
PYF
  cp -f "$LOG" "$OUT/serial-probe.log" 2>/dev/null || true
}
trap 'flush_shots; kill $QPID 2>/dev/null' EXIT

ser(){ python3 "$HELPERS/serial-run.py" "$SERSOCK" "$LOG" "$@"; }
# A command whose answer is a value. The marker is built in the machine from a nonce, so the
# echo of the command cannot satisfy the wait (build/serial-run.py refuses that shape).
ask(){
  local tag="$1"; shift
  local n="p$$$RANDOM" v=""
  ser --send "N=$n; TAG=\${N}; $*" --wait "${tag}_${n}=" --timeout "${ASK_TIMEOUT:-90}" >/dev/null 2>&1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    v="$(grep -a -o "${tag}_${n}=.*" "$LOG" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')"
    [ -n "$v" ] && break; sleep 0.5
  done
  [ -n "$v" ] && printf '%s\n' "$v"; return 0
}

# ---- the console: logged into first, because everything else needs a shell ----
say "== waiting for the console (up to 300s) =="
console_up=0; w=0
while [ "$w" -lt 300 ]; do
  tail_clean="$(tail -c 4000 "$LOG" 2>/dev/null | sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g')"
  pos_shell="$(printf '%s' "$tail_clean" | grep -aboE '@orion[^[:cntrl:]]*[$#]' | tail -1 | cut -d: -f1)"
  pos_login="$(printf '%s' "$tail_clean" | grep -abo 'login:' | tail -1 | cut -d: -f1)"
  if [ -n "${pos_shell:-}" ] && { [ -z "${pos_login:-}" ] || [ "${pos_shell:-0}" -gt "${pos_login:-0}" ]; }; then
    console_up=1; echo "console: already at a shell"; break
  fi
  if [ -n "${pos_login:-}" ]; then
    echo "console: logging in as orion"
    ser --send "orion" --wait "assword" --timeout 60 >/dev/null 2>&1 || true
    ser --send "live" --wait "orion@" --timeout 60 >/dev/null 2>&1 || true
    console_up=1; break
  fi
  sleep 10; w=$((w + 10))
done
if [ "$console_up" != 1 ]; then
  say "COULD-NOT-MEASURE: the console never gave a login prompt or a shell, so the probe could not be run"
  shot /tmp/shots-probe/nodesktop.ppm; flush_shots; exit 3
fi

# ---- the share, before the probe: everything the guest produces goes into it ----
say "== the share the probe's output will leave by =="
ser --send "echo live | sudo -S mkdir -p /mnt/probeout 2>/dev/null; echo live | sudo -S chmod 777 /mnt/probeout 2>/dev/null; N=y9; echo MNT_\${N}_RC=\$?" --wait "MNT_y9_RC=" --timeout 60 >/dev/null 2>&1
MNT="$(grep -a -o 'MNT_y9_RC=[0-9]*' "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
if [ "${MNT:-1}" != "0" ]; then
  say "COULD-NOT-MEASURE: /mnt/probeout could not be created in the guest (exit ${MNT:-no answer}), so the probe's output had nowhere to go"
  shot /tmp/shots-probe/nodesktop.ppm; flush_shots; exit 3
fi
ser --send "echo live | sudo -S timeout 20 mount -t 9p -o trans=virtio,version=9p2000.L probeout /mnt/probeout 2>/tmp/mnt.err; N=y8; echo MT_\${N}_RC=\$?" --wait "MT_y8_RC=" --timeout 60 >/dev/null 2>&1
MT="$(grep -a -o 'MT_y8_RC=[0-9]*' "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
MNT_ERR="$(ask MNTERR 'echo "MNTERR_${TAG}=$(tail -c 200 /tmp/mnt.err 2>/dev/null | tr "\n" " ")"')"
if [ "${MT:-1}" != "0" ]; then
  say "COULD-NOT-MEASURE: the 9p share would not mount (exit ${MT:-no answer}: ${MNT_ERR:-no message}), so nothing the guest wrote could be read back. The frames below are still real."
  shot /tmp/shots-probe/nodesktop.ppm; flush_shots; exit 3
fi
echo "share mounted in the guest at /mnt/probeout"

# ---- readiness: the machine's own answer, not a line of output ----
# The shell host serves the desktop on 127.0.0.1:8770 and /api/health answers 200 once it is
# up. A marker on stdout is a fact about one line of output; health is a fact about the
# machine at the moment it is asked, which is what the probe needs.
say "== waiting for the ORION desktop (up to ${BOOT_WAIT}s) =="
ready=0; waited=0
while [ "$waited" -lt "$BOOT_WAIT" ]; do
  HEALTH="$(ask HEALTH 'echo "HEALTH_${TAG}=$(curl -s -o /dev/null -w %{http_code} --max-time 4 http://127.0.0.1:8770/api/health 2>/dev/null || echo 000)"')"
  echo "at ${waited}s: desktop health=${HEALTH:-no answer}"
  case "${HEALTH:-000}" in
    200*) ready=1; break ;;
  esac
  if ! kill -0 "$QPID" 2>/dev/null; then break; fi
  sleep 15; waited=$((waited + 15))
done
shot /tmp/shots-probe/before.ppm
if [ "$ready" != 1 ]; then
  say "COULD-NOT-MEASURE: the desktop never answered on 127.0.0.1:8770, so the probe was not run"
  ser --send "echo live | sudo -S sh -c 'tail -c 3000 /var/log/orion-shell.log > /mnt/probeout/shell.log 2>&1'; N=y7; echo SL_\${N}_RC=\$?" --wait "SL_y7_RC=" --timeout 60 >/dev/null 2>&1
  flush_shots; exit 3
fi
# The opening animation plays after the host starts serving, so a machine that answers health
# can still be mid-boot. Settle, then confirm.
sleep 45
HEALTH2="$(ask HEALTH2 'echo "HEALTH2_${TAG}=$(curl -s -o /dev/null -w %{http_code} --max-time 4 http://127.0.0.1:8770/api/health 2>/dev/null || echo 000)"')"
echo "health after the settle: ${HEALTH2:-no answer}"
say "desktop ready after ~${waited}s (health ${HEALTH:-?} then ${HEALTH2:-?})"

PRESENT="$(ask PRESENT 'echo "PRESENT_${TAG}=$(test -f '"$PROBE_IN_IMAGE"' && echo yes || echo no)"')"
if [ "${PRESENT:-no}" != "yes" ]; then
  say "FAILED: the probe script is not in the image at $PROBE_IN_IMAGE, so nothing was measured"
  exit 1
fi

# ---- the probe, writing to a path the session owns ----
# Not into the share. The 9p mount replaces /mnt/probeout with a root-owned directory, so the session
# that runs the probe cannot open a file there: on 2026-12-15 that refusal skipped the probe entirely
# ("-bash: /mnt/probeout/probe.out: Permission denied", the command never ran) and the run still
# reported success, because the statement after the failed command was "N=y6", which set $? to 0
# before the echo read it. So the probe writes to /tmp, its status is captured on the very next
# statement, and the share is filled afterwards as root.
say "== running the probe =="
ser --send "DISPLAY=:0 timeout $PROBE_TIMEOUT bash $PROBE_IN_IMAGE >/tmp/probe.out 2>&1; rc=\$?; N=y6; echo RC_\${N}_RC=\$rc" --wait "RC_y6_RC=" --timeout "$((PROBE_TIMEOUT + 120))" >/dev/null 2>&1
RC="$(grep -a -o 'RC_y6_RC=[0-9]*' "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
echo "probe exit: ${RC:-no answer}"
sleep 3
shot /tmp/shots-probe/after.ppm

# ---- everything the guest has to say, into the share, as root ----
say "== the probe's output and the machine's own words, into the share =="
ser --send "echo live | sudo -S sh -c 'cp -f /tmp/probe.out /mnt/probeout/probe.out; cp -a /tmp/orion-perm-probe/*.png /mnt/probeout/ 2>/dev/null; cp -a /tmp/*.png /mnt/probeout/ 2>/dev/null; dmesg 2>/dev/null | tail -40 > /mnt/probeout/dmesg.txt; journalctl -b --no-pager 2>/dev/null | tail -40 > /mnt/probeout/journal.txt; ps -ef > /mnt/probeout/ps.txt 2>&1; ls -l /var/log/orion-shell.log /home/orion/.local/state/orion-shell.log > /mnt/probeout/shelllog-ls.txt 2>&1; tail -c 6000 /var/log/orion-shell.log > /mnt/probeout/shell.log 2>&1; chmod -R a+rX /mnt/probeout'; rc=\$?; N=y5; echo SHARE_\${N}_RC=\$rc" --wait "SHARE_y5_RC=" --timeout 120 >/dev/null 2>&1
SHARE_RC="$(grep -a -o 'SHARE_y5_RC=[0-9]*' "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
ser --send "echo live | sudo -S umount /mnt/probeout; rc=\$?; N=y1; echo UM_\${N}_RC=\$rc" --wait "UM_y1_RC=" --timeout 45 >/dev/null 2>&1

flush_shots
# The one test an exit code cannot satisfy: is the probe's own output actually here?
SHARE_BYTES=0
if [ -s "$OUT/from-guest/probe.out" ]; then SHARE_BYTES="$(wc -c < "$OUT/from-guest/probe.out" | tr -d ' ')"; fi
{
  printf 'probe      %s\n' "$PROBE_IN_IMAGE"
  printf 'exit code  %s\n' "${RC:-no answer}"
  printf 'timeout    %ss\n' "$PROBE_TIMEOUT"
  printf 'health     %s then %s\n' "${HEALTH:-?}" "${HEALTH2:-?}"
  if [ "$SHARE_BYTES" -gt 0 ]; then
    printf 'share      probe.out, %s bytes, copy exit %s\n' "$SHARE_BYTES" "${SHARE_RC:-?}"
  else
    printf 'share      probe.out MISSING - nothing the probe said came back\n'
  fi
  printf 'result     %s\n' "$([ "${RC:-}" = "0" ] && echo 'the probe ran and exited 0' || echo "the probe exited ${RC:-with no answer}")"
} > "$OUT/PROBE-REPORT.txt"
printf '%s\n' "${RC:-none}" > "$OUT/probe.rc"
echo "== what the guest left in the share =="
ls -l "$OUT/from-guest" 2>/dev/null || true
cat "$OUT/PROBE-REPORT.txt"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && sed 's/^/    /' "$OUT/PROBE-REPORT.txt" >> "$GITHUB_STEP_SUMMARY"
echo "== the probe's own words =="
cat "$OUT/from-guest/probe.out" 2>/dev/null | head -60 || echo '(no probe.out in the share)'

# A run is a measurement only if the probe's output came back. An exit code alone is not, because it
# can be read from the wrong statement - on 2026-12-15 it was - and a green run that measured nothing is
# worse than a red one.
if [ "$SHARE_BYTES" -eq 0 ]; then
  say "FAILED: the probe's output never reached the share, so this run measured nothing, whatever its exit code said"
  exit 1
fi
if [ "${RC:-}" = "0" ]; then exit 0; fi
if [ -z "${RC:-}" ]; then
  say "COULD-NOT-MEASURE: the probe never reported an exit code - the console did not answer, or the machine went away"
  exit 3
fi
exit 1
