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
. "$(cd "$(dirname "$0")" && pwd)/phase.sh"
orion_phase_start
HERE="$(cd "$(dirname "$0")" && pwd)"
# The helpers this borrows (qmon-shot.py, serial-run.py) live with the build, not next to
# this file: it sits in tools/ci on purpose, so that committing it does not match the ISO
# build's own paths filter and start a full image build nobody asked for.
HELPERS="$(cd "$HERE/../../build" && pwd)"
ISO="${1:-$PWD/output/$(sh "$PWD/build/iso-name.sh")}"
OUT="${2:-$PWD/screenshots-probe}"
PROBE_IN_IMAGE="${PROBE_IN_IMAGE:-/usr/share/orion/probe/probe.sh}"
PROBE_TIMEOUT="${PROBE_TIMEOUT:-180}"
BOOT_WAIT="${BOOT_WAIT:-1500}"

if [ ! -f "$ISO" ]; then echo "ERROR: no ISO at $ISO" >&2; exit 3; fi

# ---- preflight: does this tree carry what the probe measures? ----
# A tree without the permission layer builds a perfectly good image and then measures nothing:
# the probe looks for orion_permissions.py, or for a shell that never asks, and the run spends
# fifty minutes to say so. Refuse here instead, before anything boots, name what is missing, and
# exit 3. The check reads the probe's own staged copy, so it asks what THIS probe measures rather
# than imposing the permission layer on every probe that ever runs here.
REPO="$(cd "$HERE/../.." && pwd)"
PROBE_TREE="$REPO/build/live/includes.chroot/usr/share/orion/probe/probe.sh"
PERMS_SRC="$REPO/build/live/includes.chroot/usr/lib/orion/orion_permissions.py"
SHELL_SRC="$REPO/build/live/includes.chroot/usr/share/orion/shell/orion-shell.py"
if [ ! -f "$PROBE_TREE" ]; then
  echo "preflight: no staged probe at $PROBE_TREE, so this run cannot tell what the probe needs; the layer is not checked"
elif grep -qi 'orion-perm-probe\|permission_request\|orion_permissions' "$PROBE_TREE"; then
  MISSING=""
  [ -f "$PERMS_SRC" ] || MISSING="orion_permissions.py is not in the tree ($PERMS_SRC)"
  if [ ! -f "$SHELL_SRC" ]; then
    MISSING="${MISSING:+$MISSING; }the shell source is not in the tree ($SHELL_SRC)"
  elif ! grep -q 'permission_request' "$SHELL_SRC"; then
    MISSING="${MISSING:+$MISSING; }orion-shell.py never mentions permission_request, so nothing would ask"
  fi
  if [ -n "$MISSING" ]; then
    say "REFUSED: this tree does not carry what the probe measures - $MISSING"
    say "nothing was built, booted or measured; dispatch at a ref that carries the permission layer"
    exit 3
  fi
  echo "preflight: $PERMS_SRC is there and $SHELL_SRC asks on permission_request"
else
  echo "preflight: the probe asks for nothing outside the base image; no layer check needed"
fi
mkdir -p "$OUT" "$OUT/from-guest" /tmp/shots-probe
# The guest reads the share's mode as the host reports it, and the guest user is orion while the
# host directory belongs to the runner. Without 0777 here, a guest write fails the client-side
# permission check even with access=any on the mount - run 49612402574 mounted the share and was
# still refused. chmod inside the guest does nothing: the mount replaces the mountpoint.
chmod 0777 "$OUT/from-guest"

# ---- which shell is in these frames ----
# Every frame this harness keeps is stamped with the shell build the tree carries, and with the
# one the site serves. A frame cannot then be read as the live shell when it is not: on 2026-12-15
# a build with a pin two generations behind photographed a desktop nobody would be served, and the
# first question it drew was where the look had gone.
SHELL_TREE_BUILD="$(python3 - "$REPO/build/live/includes.chroot/usr/share/orion/shell/SHELL-PROVENANCE.json" <<'PYS' 2>/dev/null || echo unknown
import json, sys
try:
    print(json.load(open(sys.argv[1])).get("build") or "unknown")
except Exception:
    print("unknown")
PYS
)"
SHELL_LIVE_BUILD="$(curl -s --max-time 15 https://orion-2t5.pages.dev/version.json 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin).get("build") or "unknown")' 2>/dev/null || true)"
SHELL_LIVE_BUILD="${SHELL_LIVE_BUILD:-not read}"
# What the probe is measuring goes on the frame too. A camera frame and a location frame answer
# different questions, and a picture that does not say which is which is a picture someone will
# quote for the wrong one.
PROBE_SUBJECT="permission"
if grep -qi 'orion-geo-probe\|geolocation' "$PROBE_TREE" 2>/dev/null; then
  PROBE_SUBJECT="geolocation"
fi
if [ "$SHELL_TREE_BUILD" = "$SHELL_LIVE_BUILD" ]; then
  FRAME_LABEL="$PROBE_SUBJECT probe - ORION shell $SHELL_TREE_BUILD (the build the site serves)"
else
  FRAME_LABEL="$PROBE_SUBJECT probe - ORION shell $SHELL_TREE_BUILD - PINNED, NOT the live shell ($SHELL_LIVE_BUILD is what the site serves)"
fi
echo "shell in these frames: $FRAME_LABEL"
rm -f /tmp/probe-serial.log /tmp/probe-qmon /tmp/probe-ser.sock
: > /tmp/probe-serial.log
LOG=/tmp/probe-serial.log
QMON=/tmp/probe-qmon
SERSOCK=/tmp/probe-ser.sock

say(){ printf '%s\n' "$*"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && printf '%s\n' "$*" >> "$GITHUB_STEP_SUMMARY"; return 0; }

KVM="-accel tcg"; if python3 "$HERE/../../build/kvm-ready.py"; then KVM="-accel kvm -cpu host"; fi
echo "booting $ISO (accelerator flags: $KVM), probe $PROBE_IN_IMAGE"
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
  python3 - "$OUT" "$FRAME_LABEL" <<'PYF'
import glob, os, sys, tempfile
from PIL import Image, ImageDraw
out = sys.argv[1]
label = sys.argv[2] if len(sys.argv) > 2 else ''
BAND = 26

def verify(path, name):
    """Is the stamp in this picture's pixels? A step that was supposed to run is not evidence."""
    chk = Image.open(path).convert('RGB')
    band_px = [chk.getpixel((x, y)) for y in range(chk.height - 24, chk.height - 2)
               for x in range(0, chk.width, 4)]
    white = sum(1 for r, g, b in band_px if r > 180 and g > 180 and b > 180)
    dark = sum(1 for r, g, b in band_px if r < 40 and g < 40 and b < 40)
    ok = white >= 20 and dark >= len(band_px) // 2
    print('%-22s stamp=%s (white=%d dark=%d of %d)' % (name, 'ok' if ok else 'MISSING',
                                                       white, dark, len(band_px)))
    return ok

def stamp(path, name):
    """Put the label on the picture itself, then read it back.

    The band goes on a strip added below the picture, not over it: the frame of a prompt has its
    buttons along the bottom edge, and a stamp that covers what the picture is evidence of is
    worse than no stamp at all. The label wraps, because a 430-pixel prompt window cannot hold a
    sentence written for a 1280-pixel screen, and a stamp cut off mid-word is a stamp nobody can
    read. An already-stamped picture is left alone: flush_shots runs twice in a run (once on the
    way out and once from the trap), and run 49723986304 kept frames with the label on them twice.
    """
    if not label:
        return False
    if verify_quiet(path):
        print('%-22s already stamped, left as it is' % name)
        return True
    im = Image.open(path).convert('RGB')
    per_line = max(20, (im.width - 16) // 6)      # ~6 px per character at the default font
    lines = [label[i:i + per_line] for i in range(0, len(label), per_line)] or ['']
    band = 10 + 14 * len(lines)
    tall = Image.new('RGB', (im.width, im.height + band), (0, 0, 0))
    tall.paste(im, (0, 0))
    d = ImageDraw.Draw(tall)
    d.rectangle([0, tall.height - band, tall.width, tall.height], fill=(0, 0, 0))
    for i, line in enumerate(lines):
        d.text((8, tall.height - band + 5 + 14 * i), line, fill=(255, 255, 255))
    tall.save(path)
    return verify(path, name)


def verify_quiet(path):
    """verify() without the print, for the idempotence check."""
    try:
        chk = Image.open(path).convert('RGB')
        band_px = [chk.getpixel((x, y)) for y in range(chk.height - 24, chk.height - 2)
                   for x in range(0, chk.width, 4)]
        white = sum(1 for r, g, b in band_px if r > 180 and g > 180 and b > 180)
        dark = sum(1 for r, g, b in band_px if r < 40 and g < 40 and b < 40)
        return white >= 20 and dark >= len(band_px) // 2
    except Exception:
        return False

# The fixture first. A check nobody has ever seen fail is a check that might be decorative, so
# an unstamped picture is put through the same verify() and must come back MISSING. If it comes
# back stamped, the check is broken and this run is not a measurement.
fxdir = tempfile.mkdtemp()
fx = os.path.join(fxdir, 'fixture-unstamped.png')
Image.new('RGB', (320, 200), (90, 120, 150)).save(fx)
fixture_ok = not verify(fx, 'fixture-unstamped.png')
print('fixture: an unstamped picture is %s' % ('DETECTED (good)' if fixture_ok
                                               else 'NOT DETECTED - THE CHECK IS BROKEN'))
os.remove(fx); os.rmdir(fxdir)

stamped = 0
missing = []
# Every frame this run keeps, wherever it was made: the ones the host took, and the ones the
# probe wrote inside the guest and copied back. The guest's pictures never passed through here
# before, so run 49719283374 kept two frames with nothing on them saying which build they were of.
host = sorted(glob.glob('/tmp/shots-probe/*.ppm'))
guest = sorted(glob.glob(os.path.join(out, 'from-guest', '*.png')))
for ppm in host:
    name = os.path.basename(ppm)[:-4] + '.png'
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception as exc:
        print('cannot read %s: %s' % (ppm, exc)); continue
    path = os.path.join(out, name)
    im.save(path)
    px = list(im.resize((200, 120)).getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    print('%-22s %s lit=%.2f distinct_colors=%d' % (name, im.size, lit, len(set(px))))
    if stamp(path, name):
        stamped += 1
    else:
        missing.append(name)
for path in guest:
    name = 'from-guest/' + os.path.basename(path)
    if stamp(path, name):
        stamped += 1
    else:
        missing.append(name)
print('STAMPED %d frames, %d without a stamp %s' % (stamped, len(missing), missing))
sys.exit(0 if (not missing and fixture_ok) else 1)
PYF
  printf '%s\n' "$?" > /tmp/probe-stamp.status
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
orion_phase "waiting for the console (up to 300s)"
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
orion_phase "the share the probe's output will leave by"
# Three things had to be true for this to work, and each was learned by losing a run:
#  - the host directory must be 0777 (done above), because the guest checks the mode the host
#    reports against the user running the probe;
#  - the mount needs access=any, because 9p otherwise compares the guest's uid with the owner;
#  - the mountpoint must be chmod'ed after mounting, never before - the mount replaces it.
# A share that does not work no longer stops the run: the probe still runs, and its own words
# go to the console, so a run that cannot extract the pictures still says what happened.
SHARE_OK=1; SHARE_WHY=""
MNT="$(ask MNT 'echo live | sudo -S mkdir -p /mnt/probeout 2>/dev/null; R=$?; echo "MNT_${TAG}=$R"')"
if [ "${MNT:-1}" != "0" ]; then
  SHARE_OK=0; SHARE_WHY="/mnt/probeout could not be created in the guest (exit ${MNT:-no answer})"
fi
if [ "$SHARE_OK" = 1 ]; then
  MT="$(ask MOUNT 'echo live | sudo -S timeout 20 mount -t 9p -o trans=virtio,version=9p2000.L,access=any probeout /mnt/probeout 2>/tmp/mnt.err; R=$?; echo "MOUNT_${TAG}=$R"')"
  MNT_ERR="$(ask MNTERR 'echo "MNTERR_${TAG}=$(tail -c 200 /tmp/mnt.err 2>/dev/null | tr "\n" " ")"')"
  if [ "${MT:-1}" != "0" ]; then
    SHARE_OK=0; SHARE_WHY="the 9p share would not mount (exit ${MT:-no answer}: ${MNT_ERR:-no message})"
  fi
fi
if [ "$SHARE_OK" = 1 ]; then
  # A mount that succeeded is not a share that can be written. Ask it, in the guest, as orion.
  # Not touch: on this mount orion can create a file and write it, but not set its times - the
  # file is owned by the host uid - and touch reports that as a failure. Run 49655205022 was told
  # the share was unwritable for that reason while orion could write it perfectly well.
  WR="$(ask WRITE 'printf x > /mnt/probeout/.wtest 2>/dev/null; R=$?; rm -f /mnt/probeout/.wtest 2>/dev/null; echo "WRITE_${TAG}=$R"')"
  if [ "${WR:-1}" != "0" ]; then
    SHARE_OK=0; SHARE_WHY="the share mounted but orion cannot write into it (touch exit ${WR:-no answer})"
  fi
fi
if [ "$SHARE_OK" = 1 ]; then
  echo "share mounted in the guest at /mnt/probeout, and orion can write into it"
else
  say "SHARE NOT USABLE: $SHARE_WHY"
  # Short lines only: this is the console, and long lines do not survive it. What these say
  # decides whether the next run fixes the share or replaces the transport.
  ask DIAG_ID 'echo "DIAGID_${TAG}=$(id -un):$(id -u)"' >/dev/null
  ask DIAG_LS 'echo "DIAGLS_${TAG}=$(ls -ld /mnt/probeout 2>&1 | tr -s " " | cut -c1-70)"' >/dev/null
  ask DIAG_MT 'echo "DIAGMT_${TAG}=$(grep -o "probeout.*" /proc/mounts 2>/dev/null | cut -c1-90)"' >/dev/null
  ask DIAG_ERR 'touch /mnt/probeout/.wtest 2>/tmp/w.err; echo "DIAGERR_${TAG}=$(head -c 120 /tmp/w.err | tr "\n" " ")"' >/dev/null
  ask DIAG_ROOT 'echo live | sudo -S touch /mnt/probeout/.wt2 2>/dev/null; R=$?; echo "DIAGROOT_${TAG}=$R"' >/dev/null
  say "the probe still runs; its own words will be on the console, and its pictures cannot be extracted"
fi

# ---- readiness: the machine's own answer, not a line of output ----
# The shell host serves the desktop on 127.0.0.1:8770 and /api/health answers 200 once it is
# up. A marker on stdout is a fact about one line of output; health is a fact about the
# machine at the moment it is asked, which is what the probe needs.
orion_phase "waiting for the ORION desktop (up to ${BOOT_WAIT}s)"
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
  ask SHELLLOG 'tail -c 3000 /var/log/orion-shell.log > /mnt/probeout/shell.log 2>&1; R=$?; echo "SHELLLOG_${TAG}=$R"' >/dev/null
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

# ---- the probe ----
# Two rules learned the hard way, both on 2026-12-15:
#  - The probe must run even if the share turns out to be unusable. The share is transport, not
#    the measurement, so nothing about it may sit between the probe and its execution. When the
#    share is dead the probe runs with its own words going to the console, and the report says
#    the pictures could not be extracted.
#  - The exit code is read on the same line as the command. `... ; N=y6; echo RC=$?` reports the
#    exit of the assignment, which is always 0 - that is how run 49598641457 reported "the probe
#    ran and exited 0" for a probe whose redirect never opened and which never ran.
orion_phase "running the probe"
if [ "$SHARE_OK" = 1 ]; then
  RC="$(ASK_TIMEOUT=$((PROBE_TIMEOUT + 120)) ask PROBE 'DISPLAY=:0 timeout '"$PROBE_TIMEOUT"' bash '"$PROBE_IN_IMAGE"' >/tmp/probe.out 2>&1; R=$?; echo "PROBE_${TAG}=$R"')"
else
  RC="$(ASK_TIMEOUT=$((PROBE_TIMEOUT + 120)) ask PROBE 'DISPLAY=:0 timeout '"$PROBE_TIMEOUT"' bash '"$PROBE_IN_IMAGE"' 2>&1; R=$?; echo "PROBE_${TAG}=$R"')"
fi
echo "probe exit: ${RC:-no answer}"
if [ "$SHARE_OK" = 1 ]; then
  # The words also go to the console, a short tail at a time. Run 49655205022 lost its share to a
  # bad write test and was still readable because the probe ran on the console; a run whose share
  # works should not be the one that loses its evidence.
  ask PECHO 'cat /tmp/probe.out 2>/dev/null | tail -c 2000' >/dev/null
fi
sleep 3
shot /tmp/shots-probe/after.ppm

COPY=""; 
if [ "$SHARE_OK" = 1 ]; then
  # ---- what the probe said, and the machine's diagnostics, into the share ----
  COPY="$(ask COPY 'cp -f /tmp/probe.out /mnt/probeout/probe.out 2>/dev/null; R=$?; echo "COPY_${TAG}=$R"')"
  ask PICS 'cp -a /tmp/orion-perm-probe/*.png /mnt/probeout/ 2>/dev/null; cp -a /tmp/*.png /mnt/probeout/ 2>/dev/null; echo "PICS_${TAG}=ok"' >/dev/null
  ask DMESG 'dmesg 2>/dev/null | tail -40 > /mnt/probeout/dmesg.txt 2>&1; R=$?; echo "DMESG_${TAG}=$R"' >/dev/null
  ask JRNL 'journalctl -b --no-pager 2>/dev/null | tail -40 > /mnt/probeout/journal.txt 2>&1; R=$?; echo "JRNL_${TAG}=$R"' >/dev/null
  ask PS 'ps -ef > /mnt/probeout/ps.txt 2>&1; R=$?; echo "PS_${TAG}=$R"' >/dev/null
  ask SHELLLS 'ls -l /var/log/orion-shell.log /home/orion/.local/state/orion-shell.log > /mnt/probeout/shelllog-ls.txt 2>&1; R=$?; echo "SHELLLS_${TAG}=$R"' >/dev/null
  ask SHELL2 'tail -c 8000 /var/log/orion-shell.log > /mnt/probeout/shell.log 2>&1; R=$?; echo "SHELL2_${TAG}=$R"' >/dev/null
  ask UM 'echo live | sudo -S umount /mnt/probeout; R=$?; echo "UM_${TAG}=$R"' >/dev/null
fi

flush_shots
STAMP_RC="$(cat /tmp/probe-stamp.status 2>/dev/null || echo 9)"
HAVE_OUT="no"; [ -s "$OUT/from-guest/probe.out" ] && HAVE_OUT="yes"
# The escape exists so a shell deploy cannot block a measurement, and it is only honest while
# every frame says which build it was taken on. So a run that used the escape refuses to keep a
# frame the stamp did not land on: the frames are deleted and the run is a could-not-measure.
case "${ALLOW_BEHIND:-false}" in
  1|true|True|yes)
    if [ "$STAMP_RC" != "0" ]; then
      say "REFUSED: this run was built with the shell pin behind the site (the escape), so every frame must carry the build it was taken on - and the stamp did not land (exit $STAMP_RC). The frames are deleted; nothing unstamped can travel."
      rm -f "$OUT"/*.png
      {
        printf 'probe      %s\n' "$PROBE_IN_IMAGE"
        printf 'exit code  %s\n' "${RC:-no answer}"
        printf 'stamp      REFUSED: the stamp did not land on every frame (exit %s)\n' "$STAMP_RC"
        printf 'result     REFUSED: a run built with the escape kept no stamped frames, so it is not a measurement\n'
      } > "$OUT/PROBE-REPORT.txt"
      printf '%s\n' "refused" > "$OUT/probe.rc"
      exit 3
    fi
    ;;
esac
# The report is written on every path, including the ones that could not measure. A run that
# ends without a report tells the next person nothing about why.
{
  printf 'probe      %s\n' "$PROBE_IN_IMAGE"
  printf 'exit code  %s\n' "${RC:-no answer}"
  printf 'timeout    %ss\n' "$PROBE_TIMEOUT"
  printf 'health     %s then %s\n' "${HEALTH:-?}" "${HEALTH2:-?}"
  printf 'subject    %s\n' "${PROBE_SUBJECT:-permission}"
  printf 'shell      tree %s, site serves %s%s\n' "${SHELL_TREE_BUILD:-unknown}" "${SHELL_LIVE_BUILD:-unknown}" "$( [ "${SHELL_TREE_BUILD:-}" = "${SHELL_LIVE_BUILD:-}" ] || echo ' - THE FRAMES ARE OF THE PINNED SHELL, NOT THE LIVE ONE' )"
  if [ "$SHARE_OK" = 1 ]; then
    printf 'stamp      applied to every frame kept (stamp exit %s, escape %s)\n' "${STAMP_RC:-?}" "${ALLOW_BEHIND:-false}"
  printf 'share      usable; probe.out in it: %s (copy exit %s)\n' "$HAVE_OUT" "${COPY:-no answer}"
  else
    printf 'share      NOT USABLE: %s\n' "$SHARE_WHY"
  fi
  if [ "${RC:-}" = "0" ] && [ "$HAVE_OUT" = yes ]; then
    printf 'result     the probe ran and exited 0; its output is from-guest/probe.out\n'
  elif [ "${RC:-}" = "0" ]; then
    printf 'result     the probe exited 0 but its output did not reach the host: read its words on the console\n'
  else
    printf 'result     NOT MEASURED: exit %s, probe.out in the share: %s\n' "${RC:-no answer}" "$HAVE_OUT"
  fi
} > "$OUT/PROBE-REPORT.txt"
printf '%s\n' "${RC:-none}" > "$OUT/probe.rc"
echo "== what the guest left in the share =="
ls -l "$OUT/from-guest" 2>/dev/null || true
cat "$OUT/PROBE-REPORT.txt"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && sed 's/^/    /' "$OUT/PROBE-REPORT.txt" >> "$GITHUB_STEP_SUMMARY"
echo "== the probe's own words =="
if [ -s "$OUT/from-guest/probe.out" ]; then
  head -80 "$OUT/from-guest/probe.out"
else
  echo '(no probe.out in the share)'
  if [ "$SHARE_OK" = 1 ]; then
    say "COULD-NOT-MEASURE: the probe ran but its output never reached the share, so nothing can be read from it"
    exit 3
  fi
  # The share was dead, so the probe's words are in the console log and nowhere else: print them
  # from the line that started the probe to the end, cleaned of the console's escape codes.
  echo "== the probe's words, from the console log =="
  sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g' "$LOG" 2>/dev/null \
    | awk -v p="$PROBE_IN_IMAGE" 'index($0,p){n=NR} {l[NR]=$0} END{for(i=n;i<=NR;i++) print l[i]}' \
    | head -60
fi

# A pass needs the exit code and the output it produced. Either one alone is not evidence that
# the probe ran, so exit 0 is only returned when both are in hand.
if [ "${RC:-}" = "0" ] && [ "$HAVE_OUT" = yes ]; then exit 0; fi
if [ "${RC:-}" = "0" ]; then
  say "COULD-NOT-MEASURE: the probe reported exit 0 but its output never reached the host, so nothing can be read from it"
  exit 3
fi
if [ -z "${RC:-}" ]; then
  say "COULD-NOT-MEASURE: the probe never reported an exit code - the console did not answer, or the machine went away"
  exit 3
fi
exit 1
