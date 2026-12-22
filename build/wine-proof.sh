#!/bin/bash
# Prove that a real Windows program installs from a file and runs under Wine, inside the
# ORION ISO itself.
#
# Wine being on the disc proves nothing: a package list is a claim about bytes. What this
# does is boot the built ISO in QEMU with the network OFF (-nic none, so nothing can be
# downloaded), type into the machine's own console the way a person would - open Wine,
# run the installer file that ships in the image, start the program it installed - and
# photograph the screen while that program is up.
#
# Three outcomes, and they are kept apart on purpose:
#   exit 0  the Windows program was on screen and the frame is kept
#   exit 1  it was not, and the console log says where it stopped
#   exit 3  the machine or its console never came up, so nothing was measured
#
# Everything it types is typed over the serial console with the same pacing a person's
# keystrokes would have, because the emulated UART mangles long writes (build/serial-run.py).
set -uo pipefail
. "$(cd "$(dirname "$0")" && pwd)/../tools/ci/phase.sh"
orion_phase_start
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${2:-$HERE/../screenshots-wine}"
BOOT_WAIT="${BOOT_WAIT:-1500}"
# The installer file that ships in the image. The workflow puts it there before the build;
# nothing here downloads anything, because the machine has no network.
APP="${WINE_APP:-/usr/share/orion/samples/7z-x64.exe}"
APP_EXE="${WINE_APP_EXE:-7zFM.exe}"
APP_NAME="${WINE_APP_NAME:-7-Zip}"

if [ ! -f "$ISO" ]; then
  echo "ERROR: no ISO at $ISO" >&2
  exit 3
fi
mkdir -p "$OUT" /tmp/shots-wine
rm -f /tmp/wine-serial.log /tmp/wine-qmon /tmp/wine-ser.sock
: > /tmp/wine-serial.log
LOG=/tmp/wine-serial.log
QMON=/tmp/wine-qmon
SERSOCK=/tmp/wine-ser.sock

claim(){ printf 'CLAIM %-10s %s: %s%s\n' "$1" "$2" "$3" "${4:+ [$4]}"; }

KVM="-accel tcg"
if python3 "$HERE/kvm-ready.py"; then KVM="-accel kvm -cpu host"; fi
echo "booting $ISO (accelerator flags: $KVM)"
# 3 GB, not the 2 GB boot-test.sh uses: Wine's first run unpacks a prefix into the
# machine's own memory, and a guest that runs out of memory during it would report the
# program as not starting when what ran out was RAM.
qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:$QMON,server,nowait \
  -chardev "socket,id=ser0,path=$SERSOCK,server=on,wait=off,logfile=$LOG" \
  -serial chardev:ser0 -no-reboot \
  -nic none &
QPID=$!
trap 'kill $QPID 2>/dev/null' EXIT

shot(){ python3 "$HERE/qmon-shot.py" "$QMON" "$1" >/dev/null 2>&1 || true; }
flush_shots(){
  python3 - "$OUT" <<'PYF'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
for ppm in sorted(glob.glob('/tmp/shots-wine/*.ppm')):
    name = os.path.basename(ppm)[:-4] + '.png'
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception as exc:
        print('cannot read %s: %s' % (ppm, exc)); continue
    im.save(os.path.join(out, name))
    px = list(im.resize((200, 120)).getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    print('%-22s %s lit=%.2f distinct_colors=%d' % (name, im.size, lit, len(set(px))))
PYF
  cp -f "$LOG" "$OUT/serial-wine.log" 2>/dev/null || true
}
trap 'flush_shots; kill $QPID 2>/dev/null' EXIT

ser(){ python3 "$HERE/serial-run.py" "$SERSOCK" "$LOG" "$@"; }
# A command whose answer is a value. The marker is built in the machine from a nonce, so
# the echo of the command cannot satisfy the wait (build/serial-run.py refuses that shape).
ask(){
  local tag="$1"; shift
  local n="w$$$RANDOM" v=""
  ser --send "N=$n; TAG=\${N}; $*" --wait "${tag}_${n}=" --timeout "${ASK_TIMEOUT:-90}" >/dev/null 2>&1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    v="$(grep -a -o "${tag}_${n}=.*" "$LOG" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')"
    [ -n "$v" ] && break
    sleep 0.5
  done
  [ -n "$v" ] && printf '%s\n' "$v"
  return 0
}
# Run one command and wait for its exit status to be printed by the machine itself.
run_rc(){  # <nonce> <command> [timeout]
  local n="$1"; shift
  local t="${2:-300}"
  ser --send "N=$n; $1; echo Z_\${N}_RC=\$?" --wait "Z_${n}_RC=" --timeout "$t" >/dev/null 2>&1
  grep -a -o "Z_${n}_RC=[0-9]*" "$LOG" 2>/dev/null | tail -1 | cut -d= -f2
}

orion_phase "waiting for the ORION desktop (up to ${BOOT_WAIT}s)"
ready=0; waited=15
while [ "$waited" -lt "$BOOT_WAIT" ]; do
  if grep -qa ORION_DESKTOP_READY "$LOG" 2>/dev/null; then ready=1; break; fi
  if ! kill -0 "$QPID" 2>/dev/null; then echo "ERROR: the machine exited at ${waited}s"; break; fi
  sleep 15; waited=$((waited + 15))
done
shot /tmp/shots-wine/w0-boot.ppm
if [ "$ready" != 1 ]; then
  echo "ERROR: the desktop never reported ready, so nothing about Wine was measured"
  claim unproven "wine-desktop" "the ISO boots to the ORION desktop" "serial-wine.log"
  exit 3
fi
echo "desktop ready after ~${waited}s"
sleep 20
shot /tmp/shots-wine/w1-desktop.ppm

# ---- the console in front of us: a shell, or a login prompt? ----
# The prompt is already on screen by the time we look, so "wait for login: before typing"
# would wait for a line that arrived before this connection opened and never send anything:
# the login below has to be decided from the log, not from what arrives next.
tail_clean="$(tail -c 4000 "$LOG" 2>/dev/null | sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g')"
pos_shell="$(printf '%s' "$tail_clean" | grep -aboE '@orion[^[:cntrl:]]*[$#]' | tail -1 | cut -d: -f1)"
pos_login="$(printf '%s' "$tail_clean" | grep -abo 'login:' | tail -1 | cut -d: -f1)"
if [ -n "${pos_shell:-}" ] && { [ -z "${pos_login:-}" ] || [ "${pos_shell:-0}" -gt "${pos_login:-0}" ]; }; then
  echo "console: already at a shell"
else
  echo "console: logging in as orion"
  ser --send "orion" --wait "assword" --timeout 90 >/dev/null 2>&1 || true
  ser --send "live" --wait "orion@" --timeout 90 >/dev/null 2>&1 || true
fi
PROMPT="$(ask PROMPT 'echo "PROMPT_${TAG}=$(id -un 2>/dev/null)"')"
echo "console user: ${PROMPT:-unread}"

# ---- 1. is the layer on the disc at all ----
WINEPATH="$(ask WINEPATH 'echo "WINEPATH_${TAG}=$(command -v wine || echo none)"')"
WINEPKG="$(ask WINEPKG 'echo "WINEPKG_${TAG}=$(dpkg -l wine wine64 2>/dev/null | awk "/^ii/{printf \"%s=%s \", \$2, \$3}")"')"
echo "wine: path=${WINEPATH:-unread} packages=[${WINEPKG:-unread}]"
if [ "${WINEPATH:-none}" = "none" ] || [ -z "${WINEPATH:-}" ]; then
  claim failed "wine-in-image" "Wine is on the disc and \`wine\` is a command (it is not: ${WINEPATH:-unread})" "serial-wine.log"
  echo "RESULT: no Wine in the image, so no Windows program could be run"
  exit 1
fi
claim proven "wine-in-image" "Wine is on the disc and \`wine\` is the command a .exe opens with (${WINEPATH}; ${WINEPKG:-no package line})" "serial-wine.log"

# ---- 2. the installer file the image ships ----
INST="$(ask INSTFILE 'echo "INSTFILE_${TAG}=$(test -f '"$APP"' && stat -c%s '"$APP"' || echo missing)"')"
echo "installer file: $APP -> ${INST:-unread} bytes"
if [ -z "${INST:-}" ] || [ "${INST:-missing}" = "missing" ]; then
  claim failed "wine-installer-file" "the Windows installer this proof installs from is in the image (it is not: ${INST:-unread})" "serial-wine.log"
  exit 1
fi

# ---- 3. Wine's own prefix, then the program installed from that file ----
orion_phase "creating Wine's prefix"
RC_BOOT="$(run_rc w1 'export DISPLAY=:0 WINEDLLOVERRIDES=mscoree,mshtml= WINEDEBUG=-all; wineboot -u >/tmp/wineboot.log 2>&1' 420)"
echo "wineboot exit: ${RC_BOOT:-no answer}"
orion_phase "installing the Windows program from the file"
RC_INST="$(run_rc w2 "export DISPLAY=:0 WINEDEBUG=-all; wine $APP /S >/tmp/wine-install.log 2>&1" 900)"
echo "installer exit: ${RC_INST:-no answer}"
INSTALLED="$(ask WINEINST 'echo "WINEINST_${TAG}=$(find /home/orion/.wine -name '"$APP_EXE"' 2>/dev/null | head -1)"')"
INSTALLED_LOG="$(ask WINEILOG 'echo "WINEILOG_${TAG}=$(tail -c 200 /tmp/wine-install.log 2>/dev/null | tr "\n" "|")"')"
echo "installed to: ${INSTALLED:-nothing}; installer said: ${INSTALLED_LOG:-nothing}"
if [ -n "${INSTALLED:-}" ]; then
  claim proven "wine-install" "a real Windows program installs from a file under Wine (installer exit ${RC_INST:-?}, and $APP_EXE is on the Wine drive at ${INSTALLED})" "serial-wine.log"
else
  claim failed "wine-install" "a real Windows program installs from a file under Wine (installer exit ${RC_INST:-?}, and $APP_EXE was not found afterwards: ${INSTALLED_LOG:-no installer output})" "serial-wine.log"
fi

# ---- 4. start it the way a person would, and photograph it on screen ----
orion_phase "starting the program"
ser --send "N=w3; (export DISPLAY=:0 WINEDEBUG=-all; wine \"\$(find /home/orion/.wine -name $APP_EXE | head -1)\" >/tmp/wine-run.log 2>&1 &); echo Z_\${N}_RC=\$?" --wait "Z_w3_RC=" --timeout 120 >/dev/null 2>&1
WINS=""; WINOK=0; w=0
while [ "$w" -lt 300 ]; do
  WINS="$(ask WINS 'echo "WINS_${TAG}=$(DISPLAY=:0 wmctrl -l 2>/dev/null | tr "\n" "|")"')"
  case "$WINS" in *"$APP_NAME"*|*"$APP_EXE"*) WINOK=1; break ;; esac
  w=$((w + 15)); sleep 15
done
sleep 5
shot /tmp/shots-wine/w2-program.ppm
echo "windows on screen: ${WINS:-nothing}"
if [ "$WINOK" = 1 ]; then
  claim proven "windows-program" "a real Windows program, installed from a file, is running under Wine on the ORION desktop ($APP_NAME in the window list: ${WINS})" "w2-program.png"
  RC=0
else
  RUNLOG="$(ask WINERUN 'echo "WINERUN_${TAG}=$(tail -c 300 /tmp/wine-run.log 2>/dev/null | tr "\n" "|")"')"
  claim failed "windows-program" "a real Windows program runs under Wine on the ORION desktop (no $APP_NAME window appeared; the program said: ${RUNLOG:-nothing})" "w2-program.ppm"
  RC=1
fi

# ---- 5. the frames, and one line a person can read without the log ----
flush_shots
{
  printf 'ISO        %s\n' "$ISO"
  printf 'ISO bytes  %s\n' "$(stat -c%s "$ISO" 2>/dev/null || echo unread)"
  printf 'wine       %s (%s)\n' "${WINEPATH:-unread}" "${WINEPKG:-unread}"
  printf 'installer  %s (%s bytes), exit %s\n' "$APP" "${INST:-unread}" "${RC_INST:-no answer}"
  printf 'installed  %s\n' "${INSTALLED:-not found}"
  printf 'windows    %s\n' "${WINS:-none}"
  printf 'result     %s\n' "$([ "$WINOK" = 1 ] && echo 'the program ran on screen' || echo 'the program did not appear')"
} > "$OUT/WINE-PROOF.txt"
cat "$OUT/WINE-PROOF.txt"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && sed 's/^/    /' "$OUT/WINE-PROOF.txt" >> "$GITHUB_STEP_SUMMARY"
exit "$RC"
