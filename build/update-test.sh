#!/bin/bash
# Prove the update path on a real booted ORION, without publishing anything.
#
# A local HTTP server on the host stands in for the channel. The live system is
# pointed at it, given the update public key, and then asked to do what an
# installed machine will do: see a newer build, verify it, install it, keep the
# previous one, refuse a build whose bytes do not match its manifest, refuse a
# manifest nobody signed, and report the channel's version in its own panel
# instead of its own copy.
#
# What this cannot prove on a live ISO: a rollback across a reboot. The live
# system runs from an overlay, so a reboot throws the whole test away. That stage
# belongs to the installed system and is reported unproven here.
#
# usage: update-test.sh [iso] [outdir]
set -uo pipefail
. "$(cd "$(dirname "$0")" && pwd)/../tools/ci/phase.sh"
orion_phase_start
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${2:-$HERE/../screenshots}"
WORK=/tmp/orion-update-test
CHAN=$WORK/channel
LOG=$WORK/serial.log
mkdir -p "$OUT" "$WORK" "$CHAN"
rm -f "$LOG" "$WORK"/ser.sock "$WORK"/qmon* "$WORK"/*.out
: > "$LOG"

BOOT_TIMEOUT="${BOOT_TIMEOUT:-900}"
PORT="${PORT:-8731}"

KVM="-accel tcg"
if python3 "$HERE/kvm-ready.py"; then KVM="-accel kvm -cpu host"; fi
echo "update test: $ISO (accelerator flags: $KVM), channel on port $PORT"

FAILED=(); UNPROVEN=(); PROOF=()
claim(){
  local stage="$1" what="$2" artifact="$3" state="$4"
  PROOF+=("$stage|$what|${artifact:--}|$state")
  case "$state" in
    proven) echo "CLAIM proven    $stage: $what${artifact:+ [$artifact]}" ;;
    failed) echo "CLAIM failed    $stage: $what${artifact:+ [$artifact]}"; FAILED+=("$stage") ;;
    limit)  echo "CLAIM limited   $stage: $what${artifact:+ [$artifact]}" ;;
    *)      echo "CLAIM unproven  $stage: $what${artifact:+ [$artifact]}"; UNPROVEN+=("$stage") ;;
  esac
}

Q=""; SRV=""
stopq(){ [ -n "$Q" ] && kill "$Q" 2>/dev/null; sleep 2; Q=""; }
cleanup(){ stopq; [ -n "$SRV" ] && kill "$SRV" 2>/dev/null; }
trap cleanup EXIT

# ------------------------------------------------------------------ channel --
KEY=$WORK/update.key
PUB=$WORK/update.pub
if [ ! -f "$KEY" ]; then
  openssl genpkey -algorithm ED25519 -out "$KEY" >/dev/null 2>&1 || { echo "cannot make a key"; exit 1; }
  openssl pkey -in "$KEY" -pubout -out "$PUB" >/dev/null 2>&1 || { echo "cannot export the key"; exit 1; }
fi

# the payload is the shipped shell with a new version.json and one marker file
make_payload(){
  local ver="$1" marker="$2" buildid="${3:-}"
  rm -rf "$WORK/payload"
  cp -a "$HERE/live/includes.chroot/usr/share/orion/shell" "$WORK/payload"
  rm -rf "$WORK/payload/__pycache__"
  python3 - "$WORK/payload/version.json" "$ver" "${buildid:-update-proof-$ver}" <<'PY'
import json, sys
p, ver, buildid = sys.argv[1:4]
d = json.load(open(p))
d["version"] = ver
d["build"] = buildid
d["notes"] = [{"en": "proof build %s" % ver, "ar": "نسخة اختبار %s" % ver}]
json.dump(d, open(p, "w"), indent=1)
PY
  printf '%s\n' "$marker" > "$WORK/payload/UPDATE-PROOF.txt"
}

build_channel(){  # version marker [build id]
  local ver="$1" marker="$2" buildid="${3:-update-proof-$1}"
  rm -f "$CHAN"/*
  make_payload "$ver" "$marker" "$buildid"
  python3 "$HERE/make-update.py" --version "$ver" --build "$buildid" \
    --shell "$WORK/payload" --no-apps --key "$KEY" --out "$CHAN" >/dev/null || return 1
  # a panel that reads the channel must be able to tell the channel apart from
  # the install, so the channel's version.json says something newer than both
  python3 - "$CHAN/version.json" <<'PY'
import json, sys
p = sys.argv[1]
d = json.load(open(p))
d["version"] = "9.9.9"
json.dump(d, open(p, "w"), indent=1)
PY
  return 0
}

build_channel 0.9.1 "proof build 0.9.1" || { echo "cannot build the channel"; exit 1; }
echo "channel: $(ls "$CHAN" | tr '\n' ' ')"
( cd "$CHAN" && python3 -m http.server "$PORT" --bind 0.0.0.0 >/dev/null 2>&1 ) &
SRV=$!
sleep 1

# ---------------------------------------------------------------------- vm ---
qemu-system-x86_64 $KVM -m 3072 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -nic user,model=virtio-net-pci \
  -monitor "unix:$WORK/qmon,server,nowait" \
  -chardev "socket,id=ser0,path=$WORK/ser.sock,server=on,wait=off,logfile=$LOG" \
  -serial chardev:ser0 -no-reboot &
Q=$!

ser(){ python3 "$HERE/serial-run.py" "$WORK/ser.sock" "$LOG" "$@"; }

# log in on the serial console; the live user's password is "live"
logged_in=0
for i in $(seq 1 40); do
  if grep -q "orion login:" "$LOG" 2>/dev/null; then
    ser --send "orion" --wait "assword" --timeout 30 >/dev/null 2>&1
    ser --send "live" --wait "orion@" --timeout 30 >/dev/null 2>&1 && { logged_in=1; break; }
  fi
  sleep 10
done
if [ "$logged_in" != 1 ]; then
  echo "ERROR: never got a shell on the serial console"
  claim "update-start" "the live system gives a root-capable console" "-" "failed"
  exit 1
fi

# the session has to be up: the panel check needs the shell's own server
waited=0
while [ "$waited" -lt "$BOOT_TIMEOUT" ]; do
  grep -q "ORION_DESKTOP_READY" "$LOG" 2>/dev/null && break
  sleep 10; waited=$((waited+10))
done
if ! grep -q "ORION_DESKTOP_READY" "$LOG" 2>/dev/null; then
  echo "ERROR: the desktop never came up; the update cannot be judged"
  claim "update-start" "the live system reaches the desktop" "-" "failed"
  exit 1
fi
SPORT="$(grep -o "ORION_SHELL served http://127.0.0.1:[0-9]*" "$LOG" | head -1 | grep -o "[0-9]*$")"
echo "desktop up; the shell serves on loopback port ${SPORT:-unknown}"

# a step runs as root over the serial line and reports one marker line
step(){
  local name="$1" tmo="$2" b64 out v rc err w
  # to stderr: this function's stdout is the caller's answer. orion_phase prints its PHASE line
  # to stdout, so with the note captured, R was "PHASE ... :: guest step setup, up to 120s" plus
  # "ok" and never equalled "ok" - run 50996910714's guest said OK: ORIONUP_setup=ok and the row
  # still read failed. The first fix sent step's own notes to stderr and missed this one because
  # the check's stub for orion_phase printed nothing.
  orion_phase "guest step $name, up to ${tmo}s" >&2
  b64="$(base64 -w0)"
  ser --send "echo $b64 | base64 -d > /tmp/$name.sh" --wait "orion@" --timeout 20 >/dev/null 2>&1
  # Both readers are used, and the line says which one answered. The console stream is the live
  # one; the log file is the transcript QEMU owns and writes on its own schedule. A wait that
  # reads only the stream has now called eight working stages failed twice (50346410570 and
  # 50587216733), so the stream gets its timeout and the transcript gets the same one.
  out="$(ser --send "echo live | sudo -S sh /tmp/$name.sh 2>&1" --wait "ORIONUP_$name=" --timeout "$tmo" 2>/tmp/ser-$name.err)"
  rc=$?
  err="$(tr '\n' ' ' < "/tmp/ser-$name.err" 2>/dev/null | cut -c1-200)"
  v="$(printf '%s\n' "$out" | grep -o "ORIONUP_$name=[a-z]*" | tail -1 | cut -d= -f2)"
  # stdout is the marker and nothing else: every caller reads this function as
  # R="$(step ...)" and compares R with "ok". The diagnostic used to be echoed to
  # stdout, so R was the diagnostic plus the marker and never equalled "ok" - run
  # 50946863610's guest answered all eight update steps with =ok in its own
  # transcript and the harness called all eight failed. A reader's notes go to
  # stderr; stdout carries the answer.
  echo "step $name: ser exit $rc${err:+ ($err)}; the stream said \"${out:-nothing}\"; the marker reads \"${v:-nothing}\"" >&2
  if [ -z "$v" ]; then
    # The guest writes to the console and QEMU owns the file it writes to, so the socket stream
    # this call watched is one reader of the transcript, not the transcript. Run 50587216733 read
    # eight stages as eight failures while its own serial-update.log held eight "=ok" markers in
    # order - the machine had done the work and the harness could not see it. So when the stream
    # has nothing, the transcript is read for the marker for as long as the stage was allowed to
    # take, and the line says which reader answered and why the other one did not.
    w=0
    while [ "$w" -lt "$tmo" ] && [ -z "$v" ]; do
      sleep 2; w=$((w+2))
      v="$(grep -o "ORIONUP_$name=[a-z]*" "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
    done
    if [ -n "$v" ]; then
      echo "step $name: the transcript says ${v} after ${w}s, where the stream said nothing" >&2
      printf '%s\n' "$v"; return 0
    fi
    echo "step $name: neither the stream nor the transcript (${LOG}) carried a marker in ${tmo}s" >&2
  fi
  printf '%s\n' "$v"
}

# 1. the machine is given the key and the channel
R="$(step setup 120 <<SH
mkdir -p /etc/orion
base64 -d > /etc/orion/update.pub <<'K'
$(base64 -w0 "$PUB")
K
sed -i 's|^CHANNEL=.*|CHANNEL=http://10.0.2.2:$PORT|' /etc/orion/update.conf
grep -q '^CHANNEL=http' /etc/orion/update.conf && echo ORIONUP_setup=ok || echo ORIONUP_setup=fail
SH
)"
[ "$R" = ok ] && claim "update-channel" "the machine can be pointed at a channel and given its public key" "serial.log" "proven" \
             || { claim "update-channel" "the machine can be pointed at a channel" "serial.log" "failed"; }

# 1b. the shape the real channel has: the same version string, a new build id.
#
# The shell's version stayed 0.3.16 across sixteen deploys (v543 to v559) while its build
# id moved every time. A reader that compares only the version therefore says "current"
# forever and the machine never updates. Every other channel in this test moves the
# version, which is exactly the thing that does not move in production, so the test could
# not have caught it. This channel moves only the build, the way the real one does.
TREE_VER=$(python3 -c "import json;print(json.load(open('$HERE/live/includes.chroot/usr/share/orion/shell/version.json'))['version'])")
echo "same-version case: channel at $TREE_VER with a new build id"
build_channel "$TREE_VER" "proof build, same version, new build" "update-proof-same-version" \
  || { echo "cannot build the same-version channel"; exit 1; }
R="$(step samever 180 <<'SH'
python3 - <<'PY'
import importlib.machinery, importlib.util
loader = importlib.machinery.SourceFileLoader("orion_update", "/usr/local/bin/orion-update")
spec = importlib.util.spec_from_loader("orion_update", loader)
mod = importlib.util.module_from_spec(spec)
loader.exec_module(mod)
r = mod.check(None, quiet=True)
m = r.get("manifest") or {}
print("state=%s installed=%s (%s) offers=%s (%s)"
      % (r["state"], r.get("installed"), r.get("build"), m.get("version"), m.get("build")))
print("ORIONUP_samever=ok" if r["state"] == "available" else "ORIONUP_samever=fail")
PY
SH
)"
[ "$R" = ok ] && claim "update-same-version" "a channel carrying the installed version and a different build is seen as an update" "serial.log" "proven" \
             || claim "update-same-version" "a channel carrying the installed version and a different build is seen as an update" "serial.log" "failed"
# Put the 0.9.1 channel back. Run 49243859718's own log shows why: this stage left the
# channel carrying the installed version, so the next stage's check read 0.3.16 where it
# expected 0.9.1, update-check failed on a channel that was right, and update-apply then
# installed this stage's build - three red rows that were one stage's leftovers.
build_channel 0.9.1 "proof build 0.9.1" || { echo "cannot restore the 0.9.1 channel"; exit 1; }

# 2. it sees the newer build
R="$(step check 180 <<'SH'
orion-update check > /tmp/check.out 2>&1
cat /tmp/check.out
grep -q "the channel offers 0.9.1" /tmp/check.out && echo ORIONUP_check=ok || echo ORIONUP_check=fail
SH
)"
[ "$R" = ok ] && claim "update-check" "the channel's newer build is seen and its signature verified" "serial.log" "proven" \
             || claim "update-check" "the channel's newer build is seen" "serial.log" "failed"

# 3. it installs it
R="$(step apply 300 <<'SH'
# A proof file that a previous apply wrote is not this apply's proof. Remove it first, so
# the only way the check below can pass is if this run wrote it.
rm -f /usr/share/orion/shell/UPDATE-PROOF.txt
orion-update apply > /tmp/apply.out 2>&1
cat /tmp/apply.out
v=$(python3 -c "import json;print(json.load(open('/usr/share/orion/shell/version.json'))['version'])" 2>/dev/null)
echo "installed version: $v"
if [ "$v" = "0.9.1" ] && [ -f /usr/share/orion/shell/UPDATE-PROOF.txt ]; then echo ORIONUP_apply=ok; else echo ORIONUP_apply=fail; fi
SH
)"
[ "$R" = ok ] && claim "update-apply" "the new build is verified and installed, and the shell now reports its version" "serial.log" "proven" \
             || claim "update-apply" "the new build is installed" "serial.log" "failed"

# 4. the panel tells the truth: the channel says 9.9.9, the install says 0.9.1
R="$(step panel 120 <<SH
body=\$(python3 - <<'PY'
import urllib.request
print(urllib.request.urlopen("http://127.0.0.1:$SPORT/version.json", timeout=10).read().decode())
PY
)
echo "\$body"
echo "\$body" | grep -q '"9.9.9"' && echo ORIONUP_panel=ok || echo ORIONUP_panel=fail
SH
)"
[ "$R" = ok ] && claim "update-panel" "the shell's own update panel reads the channel's version, not the local copy" "serial.log" "proven" \
             || claim "update-panel" "the shell's update panel reads the channel" "serial.log" "failed"

# 5. a build whose bytes do not match its manifest is refused
build_channel 0.9.2 "proof build 0.9.2" >/dev/null 2>&1
printf 'corrupted' >> "$CHAN/shell.tar.gz"
R="$(step badhash 240 <<'SH'
orion-update apply > /tmp/bad.out 2>&1
cat /tmp/bad.out
v=$(python3 -c "import json;print(json.load(open('/usr/share/orion/shell/version.json'))['version'])" 2>/dev/null)
echo "installed version after the bad build: $v"
if grep -q "refusing: shell is" /tmp/bad.out && [ "$v" = "0.9.1" ]; then echo ORIONUP_badhash=ok; else echo ORIONUP_badhash=fail; fi
SH
)"
[ "$R" = ok ] && claim "update-refuse-bad-bytes" "a payload that does not match its manifest is refused and the install is untouched" "serial.log" "proven" \
             || claim "update-refuse-bad-bytes" "a corrupted payload is refused" "serial.log" "failed"

# 6. a manifest nobody signed is refused
build_channel 0.9.3 "proof build 0.9.3" >/dev/null 2>&1
python3 - "$CHAN/manifest.json" <<'PY'
import json, sys
p = sys.argv[1]
d = json.load(open(p))
d["version"] = "0.9.4"
json.dump(d, open(p, "w"), indent=1)
PY
R="$(step unsigned 180 <<'SH'
orion-update check > /tmp/uns.out 2>&1
cat /tmp/uns.out
grep -q "signature does not verify" /tmp/uns.out && echo ORIONUP_unsigned=ok || echo ORIONUP_unsigned=fail
SH
)"
[ "$R" = ok ] && claim "update-refuse-unsigned" "a manifest without a valid signature is refused" "serial.log" "proven" \
             || claim "update-refuse-unsigned" "an unsigned manifest is refused" "serial.log" "failed"

# 7. the previous build is kept and can be put back
R="$(step rollback 240 <<'SH'
orion-update rollback > /tmp/rb.out 2>&1
cat /tmp/rb.out
v=$(python3 -c "import json;print(json.load(open('/usr/share/orion/shell/version.json'))['version'])" 2>/dev/null)
echo "version after rollback: $v"
if [ "$v" != "0.9.1" ] && [ ! -f /usr/share/orion/shell/UPDATE-PROOF.txt ]; then echo ORIONUP_rollback=ok; else echo ORIONUP_rollback=fail; fi
SH
)"
[ "$R" = ok ] && claim "update-rollback" "the previous build is kept and restored on request" "serial.log" "proven" \
             || claim "update-rollback" "the previous build is restored" "serial.log" "failed"

claim "update-boot-rollback" "a build that does not reach the desktop is rolled back across a reboot" "-" "unproven"
claim "update-packages" "base packages and security fixes arrive from the channel" "-" "unproven"

echo "--- update test summary ---"
for row in "${PROOF[@]}"; do echo "$row" | awk -F'|' '{printf "%-26s %-70s %-22s %s\n", $1, $2, $3, $4}'; done
if [ "${#FAILED[@]}" -gt 0 ]; then
  echo "ERROR: failed stages: ${FAILED[*]}" >&2
  exit 1
fi
if [ "${#UNPROVEN[@]}" -gt 0 ]; then
  echo "NOTE: unproven stages: ${UNPROVEN[*]}"
fi
echo "OK: the update path works on a booted system against a local channel"
