#!/bin/bash
# Run a script inside the built ORION image, on the real session, and keep what it said.
#
# This is the harness the shell lane asked for: the image is the only machine in this fleet
# with a real WebKit2 and a real ORION desktop, and a probe that cannot run here cannot run
# anywhere. It boots the image, waits for the desktop, logs in on the console, runs the
# script as the orion user with DISPLAY=:0 - the actual GTK/WebKit host, not a substitute -
# and captures four things per script:
#
#   probe.out      the script's stdout and stderr, verbatim
#   probe.rc       its exit code
#   before.png     the session before it started
#   after.png      the session after it ended
#
# Exit codes, the same meaning as every other check in this repo (build/GATES.md):
#   0  the script ran and exited 0
#   1  the script ran and exited non-zero, or it is not in the image
#   3  could not measure: no desktop, no console, or the machine went away - the reason is printed
#
# Usage: build/probe-in-image.sh [iso] [outdir]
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
# 4 GB: a WebKit2 page with a camera or microphone pipeline, a compositor and a desktop in
# one guest needs more than the 2 GB the boot test gives it.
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

# The desktop announces itself on the shell host's stdout. That used to be the console, so
# grepping the serial log was enough - and on 2026-12-15 it stopped being enough, because the
# permission series sends that stream to /var/log/orion-shell.log. Run 49542897488 waited
# twenty-five minutes for a marker that was being written, correctly, somewhere else, and
# reported could-not-measure on a machine whose desktop was up. So the marker is looked for in
# both places: the console, and the file the host now writes.
#
# The console is logged into FIRST, because the file can only be read from a shell, and the
# login prompt is on screen long before the desktop is.
# ---- the session's own log, read before anything else can go wrong ----
# This is the file that says why a desktop did not appear, and on 2026-12-15 it was the one
# thing the run did not collect: the harness reached the file-extraction step first, hung
# there, and ended with no evidence at all. It is a function so the no-desktop path can call
# it too, and every read inside it has its own timeout so it cannot become the next hang.
capture_shell_log(){
  # serial-run.py refuses a wait string that appears in the text it sends, because the echo
  # of the command would satisfy the wait and prove nothing. The markers below are therefore
  # built from a nonce inside the machine: the text carries "SL_${N}_END", the wait asks for
  # "SL_x9_END", and only a command that really ran can print the second.
  say "== the shell host's own log =="
  # Both places the image is allowed to put the shell host's stream: /var/log when the hook
  # created the file, and the user's own state directory when it fell back. A run that reads
  # only the first reports "(not captured)" for a session that logged perfectly well in the
  # second, which reads as an absence rather than as a fallback.
  ser --send "N=x9; echo SL_\${N}_BEGIN; ls -ld /var/log 2>&1; for f in /var/log/orion-shell.log /home/orion/.local/state/orion-shell.log; do echo \"--- \$f\"; ls -l \"\$f\" 2>&1; tail -c 4000 \"\$f\" 2>&1 | head -40; done; echo SL_\${N}_END; echo XS_\${N}_BEGIN; tail -c 2000 /home/orion/.xsession-errors 2>/dev/null || echo no-xsess; echo XS_\${N}_END" --wait "XS_x9_END" --timeout 90 >/dev/null 2>&1
  sleep 2
  python3 - "$LOG" "$OUT" <<'PYL'
import re, sys
log = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
def block(tag):
    a = log.rfind(tag + '_BEGIN'); b = log.rfind(tag + '_END')
    if a < 0 or b < a:
        return '(not captured)'
    body = log[a + len(tag) + 6:b]
    body = re.sub(r'\x1b\[[0-9;?]*[a-zA-Z]', '', body)
    body = re.sub(r'\r\n', '\n', body).replace('\r', '\n')
    lines = body.split('\n')
    if lines and 'echo ' + tag + '_' in lines[0]:
        lines = lines[1:]
    return '\n'.join(lines).strip('\n')
out = ('### /var/log/orion-shell.log\n' + block('SL_x9') + '\n\n### ~/.xsession-errors\n' + block('XS_x9') + '\n')
open(sys.argv[2] + '/SHELL-HOST-LOG.txt', 'w').write(out)
print(out[:3000])
PYL
}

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
  exit 3
fi

say "== waiting for the ORION desktop (up to ${BOOT_WAIT}s) =="
# The shell writes ORION_DESKTOP_READY to the console as a line of its own, and the console also
# carries the echo of every command this harness sends. A plain grep for the marker matches that
# echo: run 49576325309 reported "desktop ready" for a desktop that never announced itself,
# because the command asking the guest to count the marker contained the marker. So the console
# test is an exact line, and the shell's own ready file is read as a second, independent signal.
console_ready(){ sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g' "$LOG" 2>/dev/null | grep -qx 'ORION_DESKTOP_READY'; }
ready=0; waited=15
while [ "$waited" -lt "$BOOT_WAIT" ]; do
  if console_ready; then ready=1; break; fi
  INLOG="$(ask READY 'echo "READY_${TAG}=$(grep -c "^ORION_DESKTOP_READY$" /var/log/orion-shell.log 2>/dev/null || echo 0)"')"
  if [ "${INLOG:-0}" != "0" ] && [ -n "${INLOG:-}" ]; then ready=2; break; fi
  INREADY="$(ask RDYFILE 'echo "RDYFILE_${TAG}=$(test -f /tmp/orion-ready && echo yes || echo no)"')"
  if [ "${INREADY:-no}" = "yes" ]; then ready=3; break; fi
  if ! kill -0 "$QPID" 2>/dev/null; then break; fi
  sleep 15; waited=$((waited + 15))
done
if [ "$ready" = 0 ]; then
  say "COULD-NOT-MEASURE: the desktop never reported ready, so the probe was not run"
  say "checked all three signals: no ORION_DESKTOP_READY line of its own on the console, no such line in /var/log/orion-shell.log, no /tmp/orion-ready"
  say "the shell host's own log is collected below and in SHELL-HOST-LOG.txt; the session frame says what is on screen"
  shot /tmp/shots-probe/nodesktop.ppm
  capture_shell_log
  flush_shots
  exit 3
fi
case "$ready" in
  1) SIGNAL="console line" ;;
  2) SIGNAL="/var/log/orion-shell.log" ;;
  *) SIGNAL="/tmp/orion-ready" ;;
esac
say "desktop ready after ~${waited}s (signal: $SIGNAL)"
sleep 15

# The prompt is already on screen by the time we look: decide from the log, never by waiting
# for a line that arrived before this connection opened.
tail_clean="$(tail -c 4000 "$LOG" 2>/dev/null | sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g')"
pos_shell="$(printf '%s' "$tail_clean" | grep -aboE '@orion[^[:cntrl:]]*[$#]' | tail -1 | cut -d: -f1)"
pos_login="$(printf '%s' "$tail_clean" | grep -abo 'login:' | tail -1 | cut -d: -f1)"
if [ -n "${pos_shell:-}" ] && { [ -z "${pos_login:-}" ] || [ "${pos_shell:-0}" -gt "${pos_login:-0}" ]; }; then
  echo "console: already at a shell"
else
  ser --send "orion" --wait "assword" --timeout 90 >/dev/null 2>&1 || true
  ser --send "live" --wait "orion@" --timeout 90 >/dev/null 2>&1 || true
fi
WHO="$(ask WHO 'echo "WHO_${TAG}=$(id -un)"')"
echo "console user: ${WHO:-unread}"

PRESENT="$(ask PRESENT 'echo "PRESENT_${TAG}=$(test -f '"$PROBE_IN_IMAGE"' && echo yes || echo no)"')"
if [ "${PRESENT:-no}" != "yes" ]; then
  say "FAILED: the probe script is not in the image at $PROBE_IN_IMAGE, so nothing was measured"
  exit 1
fi
say "probe: $PROBE_IN_IMAGE ($(ask PROBESIZE 'echo "PROBESIZE_${TAG}=$(stat -c%s '"$PROBE_IN_IMAGE"')"') bytes)"

shot /tmp/shots-probe/before.ppm
say "== running the probe =="
# The marker is built inside the machine from a nonce, so the echo of the command cannot
# satisfy the wait (build/serial-run.py refuses that shape).
ser --send "N=p1; DISPLAY=:0 timeout $PROBE_TIMEOUT bash $PROBE_IN_IMAGE >/tmp/probe.out 2>&1; echo P_RC_\${N}=\$?" \
    --wait "P_RC_p1=" --timeout "$((PROBE_TIMEOUT + 90))" >/dev/null 2>&1
RC="$(grep -a -o 'P_RC_p1=[0-9]*' "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
sleep 3
shot /tmp/shots-probe/after.ppm

# The script's own words, read back through the console between two markers. This is the
# evidence: not a summary of what it did.
say "== the probe's output =="
# serial-run.py refuses a wait string that appears in the text it sends, and this call used fixed
# markers on both sides: every run was refused with exit 4, its stderr went to /dev/null, and the
# harness reported an empty probe.out instead of a refused read. The marker is built in the guest
# from a nonce now, the way capture_shell_log does it, and a refusal is printed rather than lost.
OUTN="o$$$RANDOM"
SERERR="$(ser --send "N=$OUTN; echo PROBE_OUT_BEGIN_\${N}; cat /tmp/probe.out 2>/dev/null; echo PROBE_OUT_END_\${N}" --wait "PROBE_OUT_END_$OUTN" --timeout 120 2>&1 >/dev/null)"
if [ -n "$SERERR" ]; then say "serial: $SERERR"; fi
sleep 2
python3 - "$LOG" "$OUT" "$OUTN" <<'PYO'
import re, sys
log = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
nonce = sys.argv[3]
start = log.rfind('PROBE_OUT_BEGIN_' + nonce)
end = log.rfind('PROBE_OUT_END_' + nonce)
text = ''
if start >= 0 and end > start:
    body = log[start + len('PROBE_OUT_BEGIN_' + nonce):end]
    # strip ANSI and the console's carriage returns, keep every other byte the script wrote
    body = re.sub(r'\x1b\[[0-9;?]*[a-zA-Z]', '', body)
    body = re.sub(r'\r\n', '\n', body).replace('\r', '\n')
    lines = [l for l in body.split('\n')]
    # the first line is whatever the console echoed after the marker; drop it if it is the echo
    if lines and 'cat /tmp/probe.out' in lines[0]:
        lines = lines[1:]
    text = '\n'.join(lines).strip('\n')
open(sys.argv[2] + '/probe.out', 'w').write(text + '\n')
print(text if text else '(the probe wrote nothing)')
PYO

capture_shell_log

# ---- the probe's own files, out of the machine ----
# A picture the probe takes of its own window cannot come back through the QEMU framebuffer,
# and base64 over a 115200 serial line is far too slow for a PNG. So the guest gets a 9p
# share on the host and copies its files into it. Every step is bounded with timeout and
# every marker is built from a nonce, because on 2026-12-15 this block hung the whole run:
# its wait strings appeared in the text being sent, so serial-run.py refused them, the mount
# never happened, and the run ended with no report and no shell log.
say "== taking the probe's own files out of the machine =="
ser --send "echo live | sudo -S mkdir -p /mnt/probeout 2>/dev/null; echo live | sudo -S timeout 20 mount -t 9p -o trans=virtio,version=9p2000.L probeout /mnt/probeout 2>/tmp/mnt.err; N=y9; echo MNT_\${N}_RC=\$?" --wait "MNT_y9_RC=" --timeout 60 >/dev/null 2>&1
MNT="$(grep -a -o 'MNT_y9_RC=[0-9]*' "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
MNT_ERR="$(ask MNTERR 'echo "MNTERR_${TAG}=$(tail -c 200 /tmp/mnt.err 2>/dev/null | tr "\n" " ")"')"
if [ "${MNT:-1}" = "0" ]; then
  # the probe keeps its own files under /tmp/orion-perm-probe, which none of the globs below reach
  ser --send "echo live | sudo -S timeout 30 sh -c 'cp -a /tmp/*.png /tmp/*.ppm /root/*.png /home/orion/*.png /mnt/probeout/ 2>/dev/null; mkdir -p /mnt/probeout/orion-perm-probe; cp -a /tmp/orion-perm-probe/. /mnt/probeout/orion-perm-probe/ 2>/dev/null; sync'; N=y8; echo CP_\${N}_RC=\$?" --wait "CP_y8_RC=" --timeout 60 >/dev/null 2>&1
  ser --send "echo live | sudo -S timeout 20 umount /mnt/probeout; N=y7; echo UM_\${N}_RC=\$?" --wait "UM_y7_RC=" --timeout 45 >/dev/null 2>&1
  echo "the probe's files copied out: $(ls -1 "$OUT/from-guest" 2>/dev/null | wc -l) file(s)"
  ls -l "$OUT/from-guest" 2>/dev/null || true
else
  echo "COULD-NOT-EXTRACT: the guest could not mount the share (mount exit ${MNT:-no answer}: ${MNT_ERR:-no message}), so any picture the probe took of its own window stayed in the machine. The session frames are framebuffer captures and are unaffected."
  printf 'the guest could not mount the 9p share: exit %s, %s\n' "${MNT:-?}" "${MNT_ERR:-no message}" > "$OUT/from-guest/EXTRACT-FAILED.txt"
fi

# ---- what the machine itself was saying while the probe ran ----
# A probe that fails has two different reasons: the thing it tested did not happen, or the
# thing that should have done it never started. Those are told apart by the kernel's own
# ring buffer and by the session's process table, not by the probe's output.
say "== the machine's own diagnostics =="
ser --send "echo PROBE_DIAG_BEGIN; echo '### dmesg'; (dmesg 2>/dev/null || sudo -n dmesg 2>/dev/null || journalctl -k -b --no-pager 2>/dev/null) | tail -40; echo '### journal'; journalctl -b --no-pager 2>/dev/null | tail -40; echo '### processes'; ps -ef | grep -E 'orion|X|wine|openbox' | grep -v grep; echo '### where the shell host writes'; for p in $(pgrep -f orion-shell.py); do echo "pid $p"; ls -l /proc/$p/fd/1 /proc/$p/fd/2 2>/dev/null; done; echo '### session log'; tail -60 /home/orion/.xsession-errors 2>/dev/null || echo 'no .xsession-errors'; echo PROBE_DIAG_END" --wait "PROBE_DIAG_END" --timeout 150 >/dev/null 2>&1
sleep 2
python3 - "$LOG" "$OUT" <<'PYD'
import re, sys
log = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
start = log.rfind('PROBE_DIAG_BEGIN'); end = log.rfind('PROBE_DIAG_END')
text = ''
if start >= 0 and end > start:
    body = log[start + len('PROBE_DIAG_BEGIN'):end]
    body = re.sub(r'\x1b\[[0-9;?]*[a-zA-Z]', '', body)
    body = re.sub(r'\r\n', '\n', body).replace('\r', '\n')
    lines = body.split('\n')
    if lines and 'echo PROBE_DIAG_BEGIN' in lines[0]:
        lines = lines[1:]
    text = '\n'.join(lines).strip('\n')
open(sys.argv[2] + '/PROBE-DIAGNOSTICS.txt', 'w').write(text + '\n')
print(text if text else '(the machine said nothing)')
PYD

flush_shots
{
  printf 'probe      %s\n' "$PROBE_IN_IMAGE"
  printf 'user       %s\n' "${WHO:-unread}"
  printf 'exit code  %s\n' "${RC:-no answer}"
  printf 'timeout    %ss\n' "$PROBE_TIMEOUT"
  printf 'result     %s\n' "$([ "${RC:-}" = "0" ] && echo 'the probe ran and exited 0' || echo "the probe exited ${RC:-with no answer}")"
} > "$OUT/PROBE-REPORT.txt"
printf '%s\n' "${RC:-none}" > "$OUT/probe.rc"
cat "$OUT/PROBE-REPORT.txt"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && sed 's/^/    /' "$OUT/PROBE-REPORT.txt" >> "$GITHUB_STEP_SUMMARY"

if [ "${RC:-}" = "0" ]; then exit 0; fi
if [ -z "${RC:-}" ]; then
  say "COULD-NOT-MEASURE: the probe never reported an exit code - the console did not answer, or the machine went away"
  exit 3
fi
exit 1
