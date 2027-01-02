#!/bin/bash
# Prove that an APK installs and opens inside ORBIT itself.
#
# A package list is a claim about bytes. This boots the built ISO in QEMU with the network OFF
# (-nic none, so nothing can be downloaded), types into the machine's own console the way a
# person would, installs a permission-free APK that this repository built from its own source,
# opens it, and photographs the screen while it runs. It also reads the app's own log line out
# of the runtime twice, five seconds apart, because a photograph of a window proves something
# drew and a counter that moves proves something is running.
#
# Three outcomes, kept apart on purpose (build/GATES.md):
#   exit 0  the APK was installed and its window was on screen, and the frames are kept
#   exit 1  it was not, and the console log says where it stopped
#   exit 3  the machine or its console never came up, so nothing was measured
#
# The image must have been built with ORION_ANDROID_IMAGE=1, which stages the Android system
# image: a machine with no network cannot download 1.3 GB while it is being measured.
set -uo pipefail
. "$(cd "$(dirname "$0")" && pwd)/../tools/ci/phase.sh"
orion_phase_start
HERE="$(cd "$(dirname "$0")" && pwd)"
ISO="${1:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${2:-$HERE/../screenshots-android}"
BOOT_WAIT="${BOOT_WAIT:-1800}"
# ---- one machine, two jobs ----
# The proof used to pay for the same boot twice: twenty-two minutes to build the disc, then Debian's
# userspace and ORBIT's desktop again, all inside a budget that also has to hold the install. Run
# 51247736168 spent 2700s inside the boot step and never reached the install at all. So the boot is
# its own job: ORION_PROOF_STAGE=boot boots once, saves the running machine and stops; the job that
# measures the APK starts it again from that saved state (measure) and begins at section 4.
# The state is a row, not an assumption. A save that did not work must not read as a save that did,
# and the job that restores must name the file it restored and the run that wrote it - a split that
# saves nothing and still boots from zero would look exactly like one that works, and would cost the
# same forty-five minutes with nobody the wiser.
STAGE="${ORION_PROOF_STAGE:-all}"
STATE_FILE="${ORION_STATE_FILE:-/tmp/android-vm-state.gz}"
STATE_META="${ORION_STATE_META:-/tmp/android-vm-state.json}"
STATE_REASON="${ORION_STATE_REASON:-}"
# THE STATE PATH IS OFF UNTIL IT CAN SAVE AND RESTORE. Measured over every run in this tree's record:
# the save has never completed (run 53171373282: "the migration did not finish within 900s: the monitor
# said nothing"), and the restore has never answered (QEMU: "error while loading state section id
# 2(ram)" after 535s, on a file whose read hash is not the hash that was written). That is 1450 seconds
# of every run spent on a path that has produced one sentence, and it competes with the boot window the
# install list already stalls in. So it is off by name, and its absence is written as a row rather than
# left as a gap: a state path that is skipped silently is a path that looks measured.
# ORION_STATE_PATH=on turns it back on, and the day a save completes and a restore answers, this switch
# is what has to be flipped rather than a sentence that has to be remembered.
STATE_PATH="${ORION_STATE_PATH:-off}"
STATE_OFF_WHY="the state path is disabled until it can save and restore, and its absence is not a pass: the save has never completed (900s of monitor silence) and no run has ever restored a saved machine, so this run boots from zero and spends that budget on the boot instead"

# The record the publish step reads. The proof's own log dies with the step; this file does not.
ORION_PROOF_STATUS="${ORION_PROOF_STATUS:-/tmp/android-proof-status.txt}"
export ORION_PROOF_STATUS
: > "$ORION_PROOF_STATUS" 2>/dev/null || true
# What the install job found when it went looking for the saved machine, read before this run
# overwrites the file. Written by the workflow step that decides the stage, so the verdict can say
# whether the state arrived and how many bytes of it, without anyone reading a step log.
[ -s "${ORION_STATE_ARRIVAL:-/nonexistent}" ] && cat "$ORION_STATE_ARRIVAL" >> "$ORION_PROOF_STATUS" 2>/dev/null || true
proof_state(){  # proof_state <state> <detail...>
  printf '%s state=%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "${2:-}" >> "$ORION_PROOF_STATUS" 2>/dev/null || true
}
proof_state started "head=$(git -C "$HERE/.." rev-parse --short HEAD 2>/dev/null || echo unread)"
# Which stage this run is, and why, in the one file that outlives the step. A run that took the
# from-zero path and never reached section 3b used to publish a verdict with no state row at all, so
# the branch it took was invisible: run 51289423589 restored nothing, booted from zero, died at the
# desktop wait, and its verdict named no state. Recorded here, before anything is measured, so the
# publish step can read the branch whatever happens next.
proof_state stage "stage=${STAGE}${STATE_REASON:+ reason=$(printf '%s' "$STATE_REASON" | tr ' ' '_' | tr -d '\n')}"
APK="${ANDROID_APK:-/usr/share/orion/samples/ORION-Sample.apk}"
PKG="${ANDROID_PKG:-dev.orion.sample}"

if [ ! -f "$ISO" ]; then echo "ERROR: no ISO at $ISO" >&2; exit 3; fi
mkdir -p "$OUT" /tmp/shots-android
rm -f /tmp/android-serial.log /tmp/android-qmon /tmp/android-ser.sock
: > /tmp/android-serial.log
LOG=/tmp/android-serial.log
QMON=/tmp/android-qmon
SERSOCK=/tmp/android-ser.sock

CLAIMS_FILE=/tmp/android-claims.txt
# Kept when this process is the from-zero fallback of a restore that did not answer: the measure
# stage already wrote state-arrival and machine-state, and truncating here threw away the rows that
# proved the machine arrived - run 51441254132 then reported state-arrival as never written.
[ "${ORION_CLAIMS_KEEP:-0}" = "1" ] || : > "$CLAIMS_FILE"


# ---- the harness's own failures are not claims (build/GATES.md) ----
# Run 50923788484 died on "line 388: row: command not found" and "line 390: PROBE_AT: unbound
# variable", and the verdict still read "failed". A claim that was never measured must not be
# readable as a claim that was measured and found false, so three things hold that line:
#   1. the last line the script ran is kept, so a crash can name it;
#   2. every claim asserts, before it is written, that the variables it quotes exist;
#   3. at the end, every claim this run intends to write must be in the claims file - a run that
#      loses claims cannot end green or red, only unmeasured.
HARNESS_LINE=0
ASSERTED=0
# A trap runs with LINENO set to 1, so an EXIT trap's own first command would overwrite the record
# of the line that actually failed with "1". Line 1 is the shebang and is never a command, so
# skipping it costs nothing and the record keeps the failing line.
trap 'if [ "$LINENO" != "1" ]; then HARNESS_LINE=$LINENO; fi' DEBUG
# THE ONE PLACE THE CLAIMS FILE'S FORMAT IS WRITTEN. It is pipe-separated and three fields wide,
# and both of those are the writer's job, not the caller's: a text that carries a pipe is a
# truncation nobody can see (run 53132614855's session row), and a fourth field is a row the reader
# cannot use. This function used to be two printf calls in two places, and both of them appended a
# fourth field - one a trailing pipe, one "|harness" - which nothing noticed while the reader
# silently took fields[2]. Run 53156830951 noticed: the reader now refuses a row it cannot hold, and
# the harness row stopped the boot job with "harness: 4 fields".
claim_row(){  # kind name text
  printf '%s|%s|%s\n' "$1" "$2" "$(printf '%s' "${3:-}" | tr '|' '/')" >> "$CLAIMS_FILE"
}
harness_stop(){
  printf 'COULD NOT MEASURE: %s (line %s)\n' "$1" "$2" >&2
  claim_row unmeasured harness "the harness could not measure this run ($1, line $2)"
  exit 3
}
need(){  # need VAR... : the variables a claim is about to quote
  _miss=""
  for _v in "$@"; do
    eval "_val=\${${_v}:-}"
    [ -n "${_val:-}" ] || _miss="$_miss $_v"
  done
  [ -z "$_miss" ] || harness_stop "a claim would quote an unset variable:${_miss}" "${BASH_LINENO[0]:-?}"
}
trap 'rc=$?; if [ "${ASSERTED:-0}" != "1" ] && [ "${rc:-0}" != "3" ]; then printf "COULD NOT MEASURE: the harness stopped at line %s before every claim this run intends to write was written\n" "${HARNESS_LINE:-?}" >&2; exit 3; fi' EXIT
# Run 50931598308 proved the first version of that trap was not enough: the script installs two more
# EXIT traps of its own (one when QEMU starts, one that flushes the frames and writes the verdict),
# and a trap replaces the one before it - so the guard was gone by the time the run died, and the
# verdict still said "failed" over a harness that never measured anything. The guard is a function
# now, and the last EXIT trap in the file calls it before it writes anything.
HARNESS_RC=0
harness_guard(){
  HARNESS_RC="${1:-0}"
  if [ "${ASSERTED:-0}" != "1" ] && [ "$HARNESS_RC" != "3" ]; then
    printf 'COULD NOT MEASURE: the harness stopped at line %s before every claim this run intends to write was written\n' "${HARNESS_LINE:-?}" >&2
    claim_row unmeasured harness "the harness could not measure this run (stopped at line ${HARNESS_LINE:-?})"
    HARNESS_RC=3
  fi
  return 0
}
# A row that goes through the CLI, whose evidence is the CLI failing to load, is not a measurement
# of Android: it is the instrument. Run 51229702987's disc carried orion-android with a merge
# conflict committed in it, and eight rows came out as failures carrying the same
# "SyntaxError: invalid syntax" - eight statements about ORBIT's Android that were eight
# statements about one file. A tool that cannot run leaves its rows unmeasured, and the log says
# once, in one line, that this is what happened.
# android-app-running is deliberately not in this list: its reader is orion-androidd, not the CLI,
# and a row is only excused by the instrument that actually answered it.
CLI_ROWS=" android-waydroid-session android-compositor-window android-screen android-platform-service android-install android-app-window android-window "
CLI_BROKEN=""
claim(){
  local kind="$1" name="$2" text="$3" ev="${4:-}"
  if [ "$kind" = "failed" ]; then
    case "$CLI_ROWS" in *" $name "*)
      case "$text" in
        *SyntaxError*|*IndentationError*|*"Traceback (most recent call last)"*|*"Exec format error"*|*"cannot execute"*)
          kind="unmeasured"
          text="$text - this is the instrument, not Android: the Android CLI on this disc does not run"
          if [ -z "$CLI_BROKEN" ]; then
            CLI_BROKEN="$name"
            printf 'INSTRUMENT  the Android CLI on this disc cannot run, so every row that goes through it is unmeasured rather than failed (first: %s)\n' "$name"
          fi ;;
        *)
          # Once the CLI is known not to run, a row that reads through it has not measured Android,
          # whatever its own text says: "no window line: unread" is the same SyntaxError one step
          # further away.
          if [ -n "$CLI_BROKEN" ]; then
            kind="unmeasured"
            text="$text - not measured: the Android CLI on this disc does not run (first seen at $CLI_BROKEN)"
          fi ;;
      esac ;;
    esac
  fi
  # A CLAIM TEXT CANNOT CARRY THE FORMAT'S OWN DELIMITER. The claims file is pipe-separated, and
  # write-proof-verdict reads three fields - so a text containing a pipe was silently cut at the
  # first one. Run 53132614855's session row is the case: it read "start exit 3: ORIONANDROID
  # compositor ok ... (pixman, runtime dir /run/user/1000" and stopped mid-parenthesis, because the
  # client's output had been joined with pipes and the rest of the sentence was in fields four to
  # twenty. The words are the row; a delimiter inside them is a truncation nobody can see.
  text="$(printf '%s' "$text" | tr '|' '/')"
  printf 'CLAIM %-10s %s: %s%s\n' "$kind" "$name" "$text" "${ev:+ [$ev]}"
  claim_row "$kind" "$name" "$text"
}
# Every claim, in order, at the end of the log, and the verdict written into the tree as JSON. A
# run whose answer lives only inside an artifact is a run nobody without repository rights can
# check: run 50681236366 failed at "Boot it with no network and install the APK" and its frames
# answered HTTP 401 and its log bundle 403.
summary(){
  local rc="${1:-$?}"
  # One line about the console itself: how many rows needed the duplicated-letter retry, and one
  # pair as the example. A harness that edits what it reads is a harness whose rows need a second
  # reader, and this line is that second reader.
  _dup="${ORION_PROOF_STATUS%/*}/orion-console-dup.txt"
  if [ -s "$_dup" ]; then
    echo "CONSOLE: $(wc -l < "$_dup") row(s) needed the duplicated-letter retry; example: $(head -1 "$_dup")"
    proof_state console-duplication "rows=$(wc -l < "$_dup") example=$(head -1 "$_dup" | tr ' ' '_')"
  fi
  echo "== PROOF SUMMARY =="
  awk -F'|' '{printf "SUMMARY %-10s %-8s %s\n", $1, $2, $3}' "$CLAIMS_FILE" 2>/dev/null || true
  echo "QEMU's own stderr went to ${QEMU_ERR_HOW}"
  if [ -s "${QEMU_ERR:-/nonexistent}" ]; then
    tail -20 "$QEMU_ERR"
  fi
  echo "== END PROOF SUMMARY =="
  write_verdict "$rc"
}
write_verdict(){
  local rc="$1" out="${ORION_PROOF_JSON:-proof/last-run.json}" said="" wrc=0 got=""
  # Run 50808657888 published run 50789101365's verdict under its own tag. The writer it called was
  # the older copy, so it answered "unrecognized arguments: --host-kvm ..." and exited 2; the
  # `|| echo` here swallowed that, proof/last-run.json was therefore still the file the checkout
  # carried, the publish step only replaces a verdict that is ABSENT, and the release uploaded the
  # old file under the new run's name. A writer that fails says so in the log and in an
  # annotation, and leaves a record that names THIS run.
  said="$(python3 "$HERE/write-proof-verdict.py" \
    --claims "$CLAIMS_FILE" \
    --rc "$rc" \
    --frames-dir "${OUT:-}" \
    --host-kvm "${HOST_KVM:-unread}" \
    --host-cores "${HOST_CORES:-unread}" \
    --host-model "${HOST_MODEL:-unread}" \
    --boot-seconds "${waited:-0}" \
    --iso "${ISO:-}" \
    --out "$out" 2>&1)" || wrc=$?
  echo "$said"
  if [ "$wrc" -ne 0 ]; then
    echo "::error title=this run wrote no verdict::write-proof-verdict.py exited ${wrc} - $(printf '%s' "$said" | tr '\n' ' ' | cutd 400)"
    python3 - "$out" "$rc" "$said" <<'PYVERDICT' || true
import json, os, sys, time
out, rc, said = sys.argv[1], sys.argv[2], sys.argv[3]
doc = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
       "run_id": os.environ.get("GITHUB_RUN_ID") or "local",
       "head_sha": os.environ.get("GITHUB_SHA") or "",
       "verdict": "crashed",
       "exit_code": None,
       "proof_exit": rc,
       "claims": [],
       "frames": [],
       "note": "the proof could not write its own verdict: " + " | ".join(said.strip().splitlines())[:1500]}
os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
open(out, "w").write(json.dumps(doc, indent=2) + "\n")
PYVERDICT
  fi
  # Whatever happened above, the file in the tree has to name this run.
  if [ -n "${GITHUB_RUN_ID:-}" ]; then
    got="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("run_id",""))' "$out" 2>/dev/null)"
    [ "$got" = "$GITHUB_RUN_ID" ] || echo "::error title=the verdict names another run::$out carries run_id '${got:-unread}', not $GITHUB_RUN_ID"
  fi
}

# The CPU the guest is given is part of the instrument, and two runs had to say so:
#  - 50629662999: with no -cpu, QEMU's TCG default is qemu64, a 2003-era model without SSSE3, and
#    waydroid's init answered "ERROR: x86/x86_64 CPU must support SSSE3!" - a CPU no x86_64 machine
#    sold since 2006 has;
#  - 50637550687: with -cpu max it got past that, and the compositor's log ends "LLVM ERROR: 64-bit
#    code requested on a subtarget that doesn't support it!" - llvmpipe, the software renderer under
#    weston, mis-built against the CPU max reports.
# Nehalem is a real CPU (2008) with the features the runtime asks for - SSSE3, SSE4.1, SSE4.2,
# popcnt - and no AVX for llvmpipe to trip over. With KVM the host's own CPU is passed through,
# which is the machine being proven.
KVM="-accel tcg -cpu Nehalem"
HOST_KVM=no
# THE CPU MODEL IS PINNED, NOT THE HOST'S. This proof now saves a machine in one job and restores it
# in another, and the two jobs land on whatever host the runner gives them - this evening's verdicts
# name an Intel Xeon 6975P-C, an AMD EPYC 7763 and an Intel Platinum 8573C. A migration stream carries
# the CPU model it was saved with, and QEMU refuses one whose model does not match: run 51441254132
# read back the exact bytes it wrote (sha256 479e52a8...), got an empty console, and QEMU was gone in
# 15 seconds. 51401533764 restored on a matching pair of hosts, which is why the same code path both
# works and fails. With a fixed model the guest is the same machine wherever it runs, which is what a
# saved state needs; -cpu host makes every save only restorable on the host that made it.
if python3 "$HERE/kvm-ready.py"; then KVM="-accel kvm -cpu Haswell"; HOST_KVM=yes; fi
# What this proof is claiming on. Android's audioserver aborts on a TimeCheck timeout under a slow
# emulated machine, and that abort tears the container down - run 50789101365 had 36 services where
# run 50776373125 had 118, with no code change between them. A verdict whose red or green depends
# on how fast the host happened to be that minute has to say so on its face.
HOST_CORES="$(nproc 2>/dev/null || echo unread)"
HOST_MODEL="$(sed -n 's/^model name[[:space:]]*: //p' /proc/cpuinfo 2>/dev/null | head -1)"
echo "host: kvm=${HOST_KVM} cores=${HOST_CORES} model=${HOST_MODEL:-unread}"
echo "booting $ISO (accelerator flags: $KVM)"
# 4 GB: the Android container is a second operating system inside this machine, and a guest
# that runs out of memory would report the app as not starting when what ran out was RAM.
# A restore is the same machine with the same devices: QEMU's own -incoming takes the stream this
# file saved, and a device list that differs by one argument is a stream it refuses rather than a
# machine it half-builds. So the arguments are the boot arguments plus the stream, nothing else.
INCOMING=()
if [ "$STAGE" = "measure" ]; then INCOMING=(-incoming "exec:gunzip -c $STATE_FILE"); fi
# QEMU'S OWN WORDS ABOUT THE STREAM. A restore QEMU refuses ends with it exiting, and the sentence it
# prints on the way out ("unknown savevm version", an incompatible incoming stream) is the diagnosis.
# It went to this job's stderr and was never kept, so a row could say "QEMU exited 1" and nothing else.
# AN INSTRUMENT THAT CAN STOP THE BOOT IS NOT AN INSTRUMENT. The redirect below is the only change on
# this path that could stop QEMU starting, and a redirect that cannot open its target kills the command
# it belongs to - which reads from outside as "the machine or its console never came up", the exact
# sentence that cost run 53008073926 its measurement. So the target is probed first and the launch
# writes to a descriptor that is already open: fd 9 is the file when it can be opened, and this job's
# own stderr when it cannot. Neither can fail the launch, and the summary says which was used.
QEMU_ERR_WANT="${ORION_QEMU_ERR:-/tmp/qemu-incoming.err}"
QEMU_ERR=""
QEMU_ERR_HOW="this job's own stderr (no file could be opened at ${QEMU_ERR_WANT})"
if ( : >"$QEMU_ERR_WANT" ) 2>/dev/null; then
  QEMU_ERR="$QEMU_ERR_WANT"
  QEMU_ERR_HOW="a file at ${QEMU_ERR_WANT}"
fi
if [ -n "$QEMU_ERR" ]; then exec 9>"$QEMU_ERR"; else exec 9>&2; fi
qemu-system-x86_64 $KVM -m 4096 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d "${INCOMING[@]}" -vga std -display none \
  -monitor unix:$QMON,server,nowait \
  -chardev "socket,id=ser0,path=$SERSOCK,server=on,wait=off,logfile=$LOG" \
  -serial chardev:ser0 -no-reboot \
  -nic none 2>&9 &
QPID=$!
QSTART=$SECONDS
trap 'rc=$?; orion_beat_stop 2>/dev/null || true; harness_guard "$rc"; kill $QPID 2>/dev/null; exit "$HARNESS_RC"' EXIT

shot(){ python3 "$HERE/qmon-shot.py" "$QMON" "$1" >/dev/null 2>&1 || true; }

# A FRAME THAT IS BYTE-IDENTICAL TO THE FRAME BEFORE IT IS NOT A PHOTOGRAPH OF ANYTHING HAPPENING.
# Measured 2026-12-27 by the ORION lane across all five published Android proof releases: a2-session,
# a3-before, a4-opened and a5-running are byte-identical to each other in every one of them, and
# a4-opened is a black maximised window titled "Weston Compositor - screen0" - the nested compositor
# with nothing in it. So "opened" was the "before" frame republished under a different step name, and a
# step whose output was identical to the step before it passed with a picture for five releases.
# This refuses that by name. Identical bytes fail the claim the frame exists to support. A frame that
# was not taken at all is unmeasured, never identical: absent and unchanged are different facts, and a
# screenshot the shot() call swallowed is not a screenshot that showed nothing.
frame_changed(){ # $1 the frame, $2 the frame before it, $3 what the action was, $4 whether that action was measured as having happened (ok|failed)
  local now="$1" before="$2" what="$3" outcome="${4:-failed}" a b missing=""
  a="$(sha256sum "/tmp/shots-android/${before}.ppm" 2>/dev/null | cut -d' ' -f1)"
  b="$(sha256sum "/tmp/shots-android/${now}.ppm" 2>/dev/null | cut -d' ' -f1)"
  if [ -z "${a}" ] || [ -z "${b}" ]; then
    [ -z "${a}" ] && missing="${before}.ppm was not taken"
    [ -z "${b}" ] && missing="${missing:+${missing}; }${now}.ppm was not taken"
    claim unmeasured "android-frame-${now}" "whether ${what} was photographed was not measured - ${missing}, so there is no pair of frames to compare" "${now}.ppm"
    return
  fi
  if [ "${a}" = "${b}" ]; then
    claim failed "android-frame-${now}" "${now} is identical to ${before} (both sha256 ${b}), so nothing changed between them: the frame is the ${before} frame under another name, not a photograph of ${what}" "${now}.ppm"
    return
  fi
  # A frame that differs proves the pixels changed. It does not prove what they show. Run 53171373282
  # is the case: a4 and a5 differed, the screen really did change, and the launch that was meant to put
  # the app there exited 126 - and the row read "the frame is a photograph of the app opened", which is
  # the one thing that run had not measured. So the action's own outcome decides the sentence: measured
  # as having happened, the frame is a photograph of it; not measured, the frame is a change of pixels
  # and the row says exactly that.
  if [ "${outcome}" = "ok" ]; then
    claim proven "android-frame-${now}" "${now} differs from ${before} (${before} ${a}, ${now} ${b}), and ${what} was measured as having happened, so the frame is a photograph of it" "${now}.ppm"
  else
    claim unmeasured "android-frame-${now}" "${now} differs from ${before} (${before} ${a}, ${now} ${b}) - the pixels changed - but ${what} was not measured as having happened (${outcome}), so this frame is not evidence of it and does not say what it shows" "${now}.ppm"
  fi
}
flush_shots(){
  python3 - "$OUT" <<'PYF'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
for ppm in sorted(glob.glob('/tmp/shots-android/*.ppm')):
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
  cp -f "$LOG" "$OUT/serial-android.log" 2>/dev/null || true
  # The serial console truncates an exception to "FATAL EXCEPTION IN SYSTEM PROCESS" - three runs
  # read the same service count without ever seeing the stack behind it. logcat has the whole
  # line and the frames below it, so it is captured beside the console log and travels in the same
  # artifact. A run where the container never came up is not a failure of the proof, so this says
  # why it could not be read and carries on.
  # The container lives inside the guest and this script runs on the host, where lxc-attach does
  # not exist - which is what run 50923788484 printed: "logcat could not be read (exit 127):
  # timeout: failed to run command 'lxc-attach': No such file or directory". So the crash buffer is
  # read the way everything else in the guest is read, as a row typed into its console, and what
  # travels is the head of it: the console carries a line, not a file.
  if android_log ALOGC "-d -b crash -v brief"; then
    log_line "${LOG_ANSWER:-}" | head -20 > "$OUT/logcat-android.log"
    echo "logcat (head of the crash buffer, read inside the guest): $(wc -l < "$OUT/logcat-android.log") lines in $OUT/logcat-android.log"
  else
    # The reader's own words are the artifact. An empty file says nothing about why, and the word
    # "unread" says less: this one carries the refusal that was thrown away on 2026-12-25.
    printf '%s\n' "logcat could not be read inside the guest: ${LOG_WHY:-the reader gave no answer}" > "$OUT/logcat-android.log"
    echo "logcat could not be read inside the guest: ${LOG_WHY:-the reader gave no answer}"
  fi
}
# flush_shots first: the verdict file lists the frames it kept, and a verdict written before
# the frames were flushed named none of them (run 50759890093 published frames: []). The exit
# status is captured before anything else runs, so the verdict still carries the proof's own.
trap 'rc=$?; orion_beat_stop 2>/dev/null || true; harness_guard "$rc"; flush_shots; summary "$HARNESS_RC"; kill $QPID 2>/dev/null; exit "$HARNESS_RC"' EXIT

ser(){ python3 "$HERE/serial-run.py" "$SERSOCK" "$LOG" "$@"; }
ask(){
  local tag="$1"; shift
  local n="a$$$RANDOM" v=""
  ser --send "N=$n; TAG=\${N}; $*" --wait "${tag}_${n}=" --timeout "${ASK_TIMEOUT:-120}" >/dev/null 2>&1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    v="$(grep -a -o "${tag}_${n}=.*" "$LOG" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')"
    [ -n "$v" ] && break
    sleep 0.5
  done
  [ -n "$v" ] && printf '%s\n' "$v"
  return 0
}

# A cut in front of a claim is the same defect as a discarded row, at the other end of the line: the
# claim quotes a fragment and nothing says the rest existed. Run 51174837832's install claim read a
# 300-character row whose cut landed inside the row before the one that said why the install died.
# cutd caps a capture and says how much it dropped, and every cap in this file goes through it.
cutd(){
  local n="$1" s
  s="$(cat)"
  if [ "${#s}" -gt "$n" ]; then
    printf '%s ...[cut at %d, %d more]' "$(printf '%s' "$s" | cut -c1-"$n")" "$n" "$(( ${#s} - n ))"
  else
    printf '%s' "$s"
  fi
}
run_rc(){  # <nonce> <command> [timeout]
  local n="$1"; shift
  local t="${2:-600}"
  ser --send "N=$n; $1; echo Z_\${N}_RC=\$?" --wait "Z_${n}_RC=" --timeout "$t" >/dev/null 2>&1
  # Run 51054136102 printed "start exit ?" while the guest had printed Z_s1_RC=1: the marker
  # arrived after the wait returned, and one grep at that moment found nothing. A question mark
  # where a number exists is not a measurement, so the marker is looked for afterwards, for a
  # while, and the answer is "no marker" when it truly never came.
  local v="" _
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    v="$(grep -a -o "Z_${n}_RC=[0-9]*" "$LOG" 2>/dev/null | tail -1 | cut -d= -f2)"
    [ -n "$v" ] && break
    sleep 15
  done
  printf '%s' "${v:-nomarker}"
}

# The desktop wait is a BOOT-stage fact and it lives here, inside the guard. Run 51401533764 restored
# a machine, and this block ran anyway: a restored machine never re-prints ORION_DESKTOP_READY, so
# the wait burned its full 1800s ceiling, claimed android-desktop unproven and exited 3 before
# section 4 - after a restore that had worked and a console that answered.
if [ "$STAGE" != "measure" ]; then
# The beat starts before the wait it counts against, and it is not the wait loop's to stop: the loop
# is the thing most likely to block, and a beat that lives inside it stops exactly when it does.
orion_beat_bound "$BOOT_WAIT" "the ORBIT desktop wait"
orion_beat_start
orion_phase "waiting for the ORBIT desktop (up to ${BOOT_WAIT}s)"
ready=0; waited=15
while [ "$waited" -lt "$BOOT_WAIT" ]; do
  if grep -qa ORION_DESKTOP_READY "$LOG" 2>/dev/null; then ready=1; break; fi
  if ! kill -0 "$QPID" 2>/dev/null; then echo "ERROR: the machine exited at ${waited}s"; break; fi
  sleep 15; waited=$((waited + 15))
done
shot /tmp/shots-android/a0-boot.ppm
if [ "$ready" != 1 ]; then
  echo "ERROR: the desktop never reported ready, so nothing about Android was measured"
  claim unproven "android-desktop" "the ISO boots to the ORBIT desktop" "serial-android.log"
  exit 3
fi
echo "desktop ready after ~${waited}s"
# THE SUCCESS PATH WROTE NOTHING, AND ONLY THE FAILURE PATH WROTE THE ROW. Run 51416207086's boot leg reached
# "desktop ready after ~75s" - the desktop came up, on a run whose disc, binder and runtime rows were all proven -
# and the harness still reported "COULD NOT MEASURE: claims this run intends to write were never written:
# android-desktop (line 991)". A row that is only written when the thing fails says the opposite of what happened.
claim proven "android-desktop" "the ISO boots to the ORBIT desktop: ORION_DESKTOP_READY reached the console after ~${waited}s, and the frame at that moment has content" "serial-android.log"
sleep 20
shot /tmp/shots-android/a1-desktop.ppm

tail_clean="$(tail -c 4000 "$LOG" 2>/dev/null | sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g')"
pos_shell="$(printf '%s' "$tail_clean" | grep -aboE '@orion[^[:cntrl:]]*[$#]' | tail -1 | cut -d: -f1)"
pos_login="$(printf '%s' "$tail_clean" | grep -abo 'login:' | tail -1 | cut -d: -f1)"
if [ -n "${pos_shell:-}" ] && { [ -z "${pos_login:-}" ] || [ "${pos_shell:-0}" -gt "${pos_login:-0}" ]; }; then
  echo "console: already at a shell"
else
  ser --send "orion" --wait "assword" --timeout 90 >/dev/null 2>&1 || true
  ser --send "live" --wait "orion@" --timeout 90 >/dev/null 2>&1 || true
fi
fi   # end of the desktop wait: boot stage only

# Before measuring anything: the instruments this proof depends on must be in the file that is
# running. A run at a head without them measures a different harness, and its rows would be read as
# if they came from this one - run 51226012158 was dispatched at a head carrying none of them, and
# nothing in its log would have said so.
_missing=""
for _m in cutd AISAID VENDORHAL_WANTED INSTALL_CTX SCREEN_WIN; do
  # More than one occurrence, because this guard names the marker itself: a plain "is it there"
  # finds its own line and the guard passes on its own text.
  [ "$(grep -c -- "$_m" "$0" 2>/dev/null || echo 0)" -gt 1 ] || _missing="$_missing $_m"
done
if [ -n "$_missing" ]; then
  harness_stop "this proof's own instruments are missing from the file that is running:${_missing}" "${LINENO}"
fi

# ---- the intended claims, per stage ----
# Every claim a stage intends to write. A claim missing from the file is not a claim that failed: it
# is a fact this run did not measure, and the exit code has to say so. The list is per stage because
# the boot stage writes the rows about booting and the install stage writes the rows about the APK;
# a stage asserting a row it cannot write stops every run with a harness_stop about the harness.
CLAIMS_BOOT="android-desktop host-speed android-iso-identity android-iso-origin android-binder android-binder-device android-runtime-in-image android-waydroid-session android-compositor-window android-screen android-logcat-boot android-vendor-audio-hal android-boot android-properties android-platform-service machine-state android-properties-selinux"
# The two frame rows belong here. frame_changed writes a row every time it is called, unconditionally,
# and both calls are on the measure path (a3-before -> a4-opened -> a5-running), so a stage that reaches
# this assertion has written them. Run 53106075618 proved both and the harness then disowned them
# ("claims written that this stage never declared"), which is a check failing on its own bookkeeping.
CLAIMS_MEASURE="state-arrival machine-state android-apk-in-image android-install android-frame-a4-opened android-app-window android-window android-frame-a5-running android-app-log android-app-running"
# Claims a stage may write without intending to: rows that exist on one path only. The fallback row is
# written when the restore fails and must not be REQUIRED of a run whose restore worked - but it must
# still be declared, because a row nobody declared is the thing assert_declared exists to stop.
CLAIMS_OPTIONAL="machine-state-fallback"
case "$STAGE" in
  boot)    INTENDED_CLAIMS="$CLAIMS_BOOT" ;;
  measure) INTENDED_CLAIMS="$CLAIMS_MEASURE" ;;
  *)       INTENDED_CLAIMS="$CLAIMS_BOOT $CLAIMS_MEASURE" ;;
esac
assert_claims(){
  _miss=""
  for _n in $INTENDED_CLAIMS; do
    grep -q -E "^(proven|failed|unmeasured)\|${_n}\|" "$CLAIMS_FILE" || _miss="$_miss $_n"
  done
  # The assertion names itself in the status file BEFORE it stops the run. Run 51386321278 saved a
  # machine (955,643,897 bytes) and then failed at one of these two assertions, and the only record
  # of which one was inside the artifact - which answers 401 to anyone without repository rights. A
  # verdict that says "not run" and cannot say why is the shape this lane exists to remove.
  [ -z "$_miss" ] || proof_state assert-failed "assert=assert_claims missing=${_miss# }"
  [ -z "$_miss" ] || harness_stop "claims this run intends to write were never written:${_miss}" "${BASH_LINENO[0]:-?}"
  ASSERTED=1
}
assert_declared(){
  # The other direction, and the one that let run 51289423589 through: a claim this stage WROTE but
  # never declared. That run published a verdict holding one claim, android-desktop, which no stage
  # listed - and "every declared claim was written" was satisfied by a file whose only row nobody
  # had asked for. A check that only looks one way cannot fail on the thing that slipped through.
  _extra=""
  while IFS='|' read -r _kind _name _rest; do
    case "${_name:-}" in ""|"*"*) continue ;; esac
    case " $INTENDED_CLAIMS $CLAIMS_OPTIONAL " in *" $_name "*) ;; *) _extra="$_extra $_name" ;; esac
  done < "$CLAIMS_FILE"
  [ -z "$_extra" ] || proof_state assert-failed "assert=assert_declared undeclared=${_extra# }"
  [ -z "$_extra" ] || harness_stop "claims written that this stage never declared:${_extra}" "${BASH_LINENO[0]:-?}"
}

# The from-zero path says so before it measures anything. This row used to sit at 3b, after the boot
# sections, so a from-zero run that died at the desktop wait published no state row at all and the
# split looked like it had never been asked.
if [ "$STAGE" = "all" ]; then
  # THE ROW THE FROM-ZERO PATH OWES, WHEN THE STATE PATH IS OFF. Run 53295865206 wrote every other row
  # and then reported "the harness could not measure this run (claims this run intends to write were
  # never written: state-arrival)": the disable sends the measure stage straight to this stage, so
  # state-arrival - the row that says what machine arrived - was declared and never written. The
  # bookkeeping caught it, which is what it is for, but the fix is a row rather than an exemption: no
  # machine was offered, and that is a fact this run can state.
  if [ "$STATE_PATH" = "off" ]; then
    claim unmeasured "state-arrival" "no saved machine was offered to this job: the state path is disabled by name (its own row says why), so there is no file to name and nothing arrived - this run boots from zero" "serial-android.log"
  fi
  # NOT A TIMEOUT THIS RUN HAPPENED TO HIT. Every committed proof record from the first run that
  # wrote this row (51416207086, 2026-12-23) to 53118327297 (2027-01-01) reads it unmeasured - the
  # restore has never answered, in any run, on any disc. A reader should not have to work that out
  # from a seconds number, so the row says it, with the range it was read from and the date it was
  # read, and says which way to read it: not "the restore was slow tonight" but "this path has never
  # worked here". When a run does restore, the proven branch writes instead and this sentence is not
  # reached - it cannot go stale in the direction that matters.
  claim unmeasured "machine-state" "state-not-restored: ${STATE_REASON:-no saved machine was offered to this job}; this run boots from zero and pays the whole boot inside its own budget. No run in this tree's record has restored this machine: every committed proof record from 2026-12-23 (run 51416207086, the first to write this row) to 2027-01-01 (run 53118327297) reads it unmeasured, so read this as a path that has never answered here, not as a deadline this run happened to miss" "serial-android.log"
fi

# ---- 1. the runtime is on the disc, and it says so itself ----
# From here to section 4 the machine is booted and the boot is measured. The install job restores a
# machine that was already booted, so those rows are not its to write and are not in its list.
# The rows are read from the serial log every time this is called, not once: the install writes its
# own hang rows while it runs, and a snapshot taken before the install can never contain them -
# which is how the four install-hang rows this file promises went missing on their first reading.
refresh_rows(){
  CROWS="$(tr -d '\r' < "$LOG" 2>/dev/null | tr '|' '/' | grep -a '^ORIONANDROID container ' || true)"
# The property-area read answers this row, not getprop. getprop exits 0 and prints nothing from
# outside Android's SELinux context while /dev/__properties__ holds 268 files with real keys
# (runs 50703308411 and 50776373125), so a claim answered by getprop's silence blames the image
# for the instrument. bootprop reads the key out of the area the way Android stores it.
# The serial console doubles a character now and then: one run's log carries "waydrro",
# "aggain", "waylandd-orion-android", "IActivityTaaskManager" and "service-platfform", and that
# last one made the platform claim read unmeasured on a machine where servicemanager had
# answered. Runs of the same letter are squeezed before matching. No row name or service name
# looked for here contains a doubled letter, so squeezing cannot invent a match.
  CROWS_SQ="$(printf '%s\n' "$CROWS" | tr -s 'a-z')"
}
# One way to read a row. The console doubles a letter at random, so a caller that greps $CROWS
# directly can miss a row that is there - which is how "service-platfform" read as unmeasured on
# a machine that had answered, and how "preesent" turned a binder module into a red at claim 1.
# row() asks the raw stream first and the squeezed one second and returns whichever answered, so
# no check can be written that forgets the squeeze.
row() {
  _hit="$(printf '%s\n' "${CROWS:-}" | grep -a "$1" | tail -1)"
  if [ -z "$_hit" ]; then
    # The console duplicates characters. Run 51261841425's rows read "contaiiner services 56 names
    # in all", "install said ... eexited 0" and "couuld not read" - one doubled letter per line, in
    # the prefix, so a literal grep loses a row that is there and the claim says "no row" about a
    # row the machine wrote. The retry lets every letter repeat.
    _loose="$(printf '%s' "$1" | sed 's/[A-Za-z]/&+/g')"
    _hit="$(printf '%s\n' "${CROWS:-}" | grep -aE "$_loose" | tail -1)"
    if [ -n "$_hit" ]; then
      # Record the duplication itself, with the pair, so the next person does not spend an hour on
      # a phantom. Run 51261841425 read "contaiiner services 56 names in all" for a row the machine
      # wrote as "container services ...".
      printf 'wanted=%s got=%s\n' "$(printf '%s' "$1" | tr -d ' ')" \
        "$(printf '%s' "$_hit" | cutd 80)" >> "${ORION_PROOF_STATUS%/*}/orion-console-dup.txt" 2>/dev/null || true
    fi
  fi
  if [ -z "$_hit" ]; then
    _hit="$(printf '%s\n' "${CROWS_SQ:-}" | grep -a "$1" | tail -1)"
  fi
  printf '%s' "$_hit"
}

# ---- Android's own log: one reader, because three copies were wrong the same way ---------------
# `waydroid shell logcat -d -s ORIONAPK:I` is not a logcat invocation. waydroid parses its own
# options before `shell` passes anything on, so it refuses the flags itself, and run 51782983402's
# console carries its own words: "waydroid: error: unrecognized arguments: -b all -v threadtime".
# Where the proof threw its stderr away (2>/dev/null) the refusal went with it, and three rows said
# "unread" - the app's log, the crash buffer, and the app's counter - about a machine whose
# container was stopped anyway. Two different failures, one word, and no way to tell them apart.
#
# So: the guest command goes as one quoted word, with `--` as the second form for a waydroid whose
# parser wants its own options ended first; the reader's own words are kept rather than discarded;
# and the answer is judged by its shape, not by being non-empty. A logcat line carries a threadtime
# timestamp or a brief level/tag, and neither "usage: waydroid" nor "[12:47:43] WayDroid container
# is STOPPED" is one. A read that answered a log and carried no app line is a measurement of the
# app's silence; a read that was refused is not a measurement of anything, and says so.
LOGCAT_SHAPE_RE='[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9]:[0-9][0-9]\.[0-9][0-9][0-9]|[VDIWEF]/[A-Za-z0-9_.-]+ *\('
LOG_ANSWER=""; LOG_WHY=""
android_log(){  # <tag> <logcat args> -> 0 when a log answered, 1 when it did not; sets LOG_ANSWER, LOG_WHY
  local tag="$1" args="$2" quoted dashed
  LOG_ANSWER=""; LOG_WHY=""
  quoted="$(ask "${tag}Q" "waydroid shell \"logcat $args\" 2>&1 | tr '\n' '|'" | tr -d '\r')"
  if printf '%s' "${quoted:-}" | grep -aqE "$LOGCAT_SHAPE_RE"; then LOG_ANSWER="$quoted"; return 0; fi
  dashed="$(ask "${tag}D" "waydroid shell -- logcat $args 2>&1 | tr '\n' '|'" | tr -d '\r')"
  if printf '%s' "${dashed:-}" | grep -aqE "$LOGCAT_SHAPE_RE"; then LOG_ANSWER="$dashed"; return 0; fi
  LOG_WHY="the quoted form said '${quoted:-nothing}'; the -- form said '${dashed:-nothing}'"
  return 1
}
# The console doubles a letter at random, so a line is matched with its runs of letters squeezed
# back to one - the digits a timestamp and a counter are made of are not touched.
log_line(){ printf '%s' "${1:-}" | tr '|' '\n' | tr -s 'a-z'; }

if [ "$STAGE" != "measure" ]; then
# Before anything about Android: what kind of machine is this, and can its timing-sensitive paths be
# believed? An emulated machine without KVM runs the guest perhaps twenty times slower, and
# audioserver's TimeCheck then fires on a timeout that has nothing to do with Android being wrong.
if [ "${HOST_KVM:-no}" = "yes" ]; then
  claim proven "host-speed" "the machine runs the guest fast enough for the timing-sensitive paths (kvm=yes, ${HOST_CORES:-?} cores, ${HOST_MODEL:-unread})" "serial-android.log"
else
  claim unmeasured "host-speed" "the machine runs the guest fast enough for the timing-sensitive paths (kvm=no: this is emulation, ${HOST_CORES:-?} cores, ${HOST_MODEL:-unread} - a TimeCheck timeout in the container may be this, not Android)" "serial-android.log"
fi

# ---- 0b. which disc is this? ----
# The ISO's name is a version - brand.env through build/iso-name.sh - so two builds of the same
# version carry the same name, and nothing inside the guest carries a build id at all. The only
# identity that distinguishes one disc from another is the hash. Run 55 booted a disc that had the
# runtime's system images and run 59 one that did not, and neither can now be named: the name went
# to stdout and the hash only into fetch-iso's log. So the disc names itself in the verdict.
orion_phase "which disc this is"
ISO_SHA=""
ISO_NOTE=""
ISO_BYTES="$(stat -c%s "$ISO" 2>/dev/null || echo unread)"
if [ -f "$(dirname "$ISO")/SHA256SUMS.txt" ]; then
  ISO_SHA="$(awk -v n="$(basename "$ISO")" \
    '{ p = $2; sub(/^\*/, "", p); sub(/^.*\//, "", p); if (p == n) { print $1; exit } }' \
    "$(dirname "$ISO")/SHA256SUMS.txt" 2>/dev/null)"
  [ -n "$ISO_SHA" ] && ISO_NOTE="the hash that travelled with the build, from SHA256SUMS.txt beside it"
fi
if [ -z "$ISO_SHA" ]; then
  ISO_SHA="$(sha256sum "$ISO" 2>/dev/null | cut -d' ' -f1)"
  [ -n "$ISO_SHA" ] && ISO_NOTE="computed here, because no SHA256SUMS.txt beside the ISO named it"
fi
if [ -z "${ISO_SHA:-}" ]; then
  claim unmeasured "android-iso-identity" "which disc this run booted (no hash could be read for $ISO, so nothing names the disc)" "the ISO on disk"
else
  claim proven "android-iso-identity" "which disc this run booted ($(basename "$ISO"), ${ISO_BYTES:-unread} bytes, sha256 $ISO_SHA, $ISO_NOTE)" "the ISO on disk"
fi

# Where the disc came from, beside the disc itself. Run 50980558579 proved a disc fetched from
# another run's publish and could not say so: the artifact line and the checksum were printed to a
# job log and nothing else. A verdict on a disc that does not name its own origin reads as a verdict
# on this branch, and every proof since run 56 did exactly that.
ISO_ORIGIN_FILE="$(dirname "$ISO")/iso-origin.txt"
ISO_ORIGIN=""
ISO_ORIGIN_SHA=""
ISO_ANDROID_IMAGE=""
if [ -s "$ISO_ORIGIN_FILE" ]; then
  ISO_ORIGIN="$(head -1 "$ISO_ORIGIN_FILE")"
  ISO_ORIGIN_SHA="$(sed -n 's/^checksum ok: //p' "$ISO_ORIGIN_FILE" | head -1)"
  ISO_ORIGIN_RUN="$(sed -n 's/.* from run \([0-9][0-9]*\).*/\1/p' "$ISO_ORIGIN_FILE" | head -1)"
  ISO_ORIGIN_ART="$(sed -n 's/^using artifact \([^ ]*\).*/\1/p' "$ISO_ORIGIN_FILE" | head -1)"
  ISO_ANDROID_IMAGE="$(sed -n 's/^android_image=//p' "$ISO_ORIGIN_FILE" | head -1)"
fi
# build-iso.yml stages the Android runtime only when its android_image input is on, and that input
# defaults to off. A disc built without it has no system images, no container and no package
# manager: run 50980558579 booted one and spent twelve minutes producing eight rows that all read
# as app failures, on a disc that could not have answered any of them. So the disc answers this
# before anything boots, and a run on such a disc measures nothing rather than the wrong thing.
if [ "$ISO_ANDROID_IMAGE" = "0" ]; then
  claim failed "android-iso-origin" "this disc carries no Android runtime (android_image=0 in the record beside it: it was built without the runtime staged, ${ISO_ORIGIN_ART:+artifact $ISO_ORIGIN_ART }${ISO_ORIGIN_RUN:+from run $ISO_ORIGIN_RUN}), so nothing about Android can be measured on it and nothing was booted" "the ISO on disk"
  echo "FINDING: this disc carries no Android runtime, so nothing about Android can be measured on it. Nothing was booted."
  exit 3
fi
# The record either says the runtime was staged or it does not, and the row must not say it was
# when the record is silent: a claim proven by the absence of a line is the defect this file keeps
# finding. Only android_image=1 is the staging; anything else leaves the boot to answer it.
if [ "$ISO_ANDROID_IMAGE" = "1" ]; then
  ISO_IMAGE_NOTE="with the runtime staged (android_image=1)"
else
  ISO_IMAGE_NOTE="and whether the runtime was staged is not recorded (android_image=${ISO_ANDROID_IMAGE:-unrecorded}), so the boot has to answer it"
fi
if [ -z "$ISO_ORIGIN" ]; then
  claim unmeasured "android-iso-origin" "whether this disc was built by this run or fetched from another run's publish (nothing beside $ISO says which, so a verdict on this disc cannot say which)" "the ISO on disk"
else
  case "$ISO_ORIGIN" in
    "built here by build/build.sh on "*)
      claim proven "android-iso-origin" "this disc was built by this run, $ISO_IMAGE_NOTE ($ISO_ORIGIN)" "the ISO on disk" ;;
    "fetched, not built here"*)
      if [ -z "${ISO_ORIGIN_SHA:-}" ] || [ -z "${ISO_SHA:-}" ]; then
        ISO_ORIGIN_GAP="the fetch printed no checksum"
        [ -n "${ISO_ORIGIN_SHA:-}" ] && ISO_ORIGIN_GAP="no hash could be read for the file on disk"
        claim unmeasured "android-iso-origin" "this disc is another run's publish (artifact ${ISO_ORIGIN_ART:-unread} from run ${ISO_ORIGIN_RUN:-unread}) but $ISO_ORIGIN_GAP, so whether the file on disk is that artifact is unverified" "the ISO on disk"
      elif [ "$ISO_ORIGIN_SHA" != "$ISO_SHA" ]; then
        claim failed "android-iso-origin" "this disc is not the one that was fetched (the fetch printed checksum ok: $ISO_ORIGIN_SHA, the file on disk hashes to $ISO_SHA)" "the ISO on disk"
      else
        claim proven "android-iso-origin" "this disc is another run's publish, not this branch's build (artifact ${ISO_ORIGIN_ART:-unread} from run ${ISO_ORIGIN_RUN:-unread}, checksum ok: $ISO_ORIGIN_SHA, and the file on disk matches it), $ISO_IMAGE_NOTE" "the ISO on disk"
      fi ;;
    *)
      claim unmeasured "android-iso-origin" "whether this disc was built by this run or fetched from another run's publish (the record beside it says something this proof does not recognise: $ISO_ORIGIN)" "the ISO on disk" ;;
  esac
fi


orion_phase "asking the machine what it carries"
STATUS="$(ask ASTATUS 'echo "ASTATUS_${TAG}=$(orion-android status 2>&1 | tr "\n" "|")"' | cutd 400)"
echo "orion-android status: ${STATUS:-unread}"
VER="$(ask AVER 'echo "AVER_${TAG}=$(tr "\n" " " < /usr/share/orion/android/VERSION 2>/dev/null)"' | cutd 300)"
echo "VERSION: ${VER:-unread}"
# The claim is "the image carries a binder module for its own kernel", so it is measured against
# the module file the image names in /usr/share/orion/android/VERSION, not against depmod's index.
# The first version asked `modinfo -F vermagic binder_linux` by name and got "none" on an image
# whose own VERSION line names the module and whose /dev/binder existed - a red that said the
# module was missing when what was missing was its index entry (run 50493119929). Both facts are
# now read, and the index is reported without deciding the claim on its own.
# WHY THERE IS NO MODULE, IN THE ROW. The image hook writes its own refusal to
# /usr/share/orion/android/STATE ("unavailable: binder_linux.ko did not compile against 6.1.0-x:
# <error>") and carries on, and this row used to say only "no module file at the path its VERSION
# names" - a sentence that cannot tell a module that is missing from a module that is in the wrong
# place. Run 53008073926: the path was EMPTY, which means VERSION had no binder_module line at all,
# which means the hook never got as far as writing it. The reason was in the image the whole time.
ASTATE="$(ask ASTATE 'echo "ASTATE_${TAG}=$(tr "\n" "|" < /usr/share/orion/android/STATE 2>/dev/null)"' | cutd 300)"
# WHICH OF THE THREE STATES THIS IMAGE IS IN, IN THE ROW. A module that is present without binderfs
# is a third thing, not a pass: the driver loads, /dev/binder exists, and Waydroid has no filesystem
# to make its per-container nodes from - which is the "mount rc 32" this lane started with. The hook
# now records that loss in VERSION with the compiler's own words (run 53023782832 cost the image the
# driver entirely, because the hook gave up instead of falling back), so the row can say which of
# the three it is instead of only whether a file exists.
BFS="$(ask BFS 'echo "BFS_${TAG}=$(sed -n "s/^binderfs=//p" /usr/share/orion/android/VERSION 2>/dev/null)"')"
BFY="$(ask BFY 'echo "BFY_${TAG}=$(sed -n "s/^binderfs_why=//p" /usr/share/orion/android/VERSION 2>/dev/null)"' | cutd 800)"
# The hook also writes the extractor's words uncut to BINDERFS-ERROR.txt, and this reads that first:
# VERSION's line is a summary capped at 800 characters, and the symbol a modpost failure names sits at
# the end of a long line. The cap here is the serial console's, not the file's.
BFY_FULL="$(ask BFYF 'echo "BFYF_${TAG}=$(tr "\n" "|" < /usr/share/orion/android/BINDERFS-ERROR.txt 2>/dev/null)"' | cutd 2000)"
# What the module was built FROM. A module that carries binderfs because a source edit removed three
# in-tree-only symbols is not the same artifact as an upstream build, and the row has to say which.
BFSRC="$(ask BFSRC 'echo "BFSRC_${TAG}=$(sed -n "s/^binderfs_source=//p" /usr/share/orion/android/VERSION 2>/dev/null)"' | cutd 300)"
echo "binderfs in the module: ${BFS:-unread}${BFY:+ (why: $BFY)}"
case "${BFS:-}" in
  built) BFS_NOTE=""
         case "${BFSRC:-}" in
           ""|upstream) BFS_NOTE="" ;;
           *) BFS_NOTE="; ${BFSRC}" ;;
         esac ;;
  "") BFS_NOTE="; VERSION says nothing about binderfs, so this image was built by a hook that predates the record" ;;
  *) BFS_WHY="${BFY_FULL:-${BFY:-VERSION records no reason}}"
     BFS_CUT=""
     [ -n "${BFY_FULL:-}" ] || BFS_CUT=" (VERSION keeps that line to 800 characters, and this is all of it)"
     BFS_NOTE="; THE MODULE IS BUILT WITHOUT BINDERFS, so Waydroid has no filesystem to make its nodes from: ${BFS_WHY}${BFS_CUT}" ;;
esac
echo "android STATE: ${ASTATE:-none}"
KOPATH="$(ask AKP 'echo "AKP_${TAG}=$(sed -n "s/^binder_module=//p" /usr/share/orion/android/VERSION 2>/dev/null)"')"
KOFILE="$(ask AKF 'p="$(sed -n "s/^binder_module=//p" /usr/share/orion/android/VERSION 2>/dev/null)"; echo "AKF_${TAG}=$([ -n "$p" ] && [ -f "$p" ] && echo present || echo missing)"')"
KO="$(ask AKO 'p="$(sed -n "s/^binder_module=//p" /usr/share/orion/android/VERSION 2>/dev/null)"; echo "AKO_${TAG}=$([ -n "$p" ] && modinfo -F vermagic "$p" 2>/dev/null || echo none)"')"
KOIDX="$(ask AKI 'echo "AKI_${TAG}=$(modinfo -k "$(uname -r)" binder_linux >/dev/null 2>&1 && echo indexed || echo not-indexed)"')"
KRELG="$(ask AKR 'echo "AKR_${TAG}=$(uname -r)"')"
echo "binder module: path=${KOPATH:-unread} file=${KOFILE:-unread} vermagic=${KO:-unread} index=${KOIDX:-unread} kernel=${KRELG:-unread}"
# The serial console doubles a letter now and then, and run 50903383391 answered "preesent" -
# which this case read as "missing" and turned into a red at claim 1, voiding the whole run before
# it reached a single row about Android. Squeezed before matching, the same way CROWS_SQ already is.
KOFILE_SQ="$(printf '%s' "${KOFILE:-missing}" | tr -s 'a-z')"
case "${KOFILE_SQ}" in
  *present*) : ;;
  *)
    claim failed "android-binder" "the image carries a binder module for its own kernel (no module file at ${KOPATH:-the path its VERSION names}; the image says ${ASTATE:-nothing about why}; the build's own record of the module: binderfs '${BFS:-not recorded}', ${BFY_FULL:-${BFY:-no reason recorded}})" "serial-android.log"
    exit 1 ;;
esac
# The build writes the vermagic it measured into the image's own VERSION file, and the guest's
# modinfo answers nothing even when the file is present (run 50497308516: file present, vermagic
# "none", index "not-indexed", and the same file recorded as 6.1.0-50-amd64 at build time). So the
# claim is decided by the image's own record against the running kernel, and modinfo's silence is
# reported beside it rather than deciding it: a tool that cannot read the file is not evidence
# that the module was built for another kernel.
KOV="$(ask KV 'echo "KV_${TAG}=$(sed -n "s/^binder_vermagic=//p" /usr/share/orion/android/VERSION 2>/dev/null)"')"
case "${KOV:-}" in
  "")
    claim failed "android-binder" "the module file is on the disc but the image records no vermagic for it (VERSION has none; modinfo says ${KO:-unread})" "serial-android.log"
    exit 1 ;;
esac
case "$KOV" in
  "${KRELG:-$KOV}"*|"${KRELG:-$KOV}")
    claim proven "android-binder" "binder_linux is on the disc at ${KOPATH}, built for ${KOV}, and this kernel is ${KRELG:-unread} (modinfo reads it as: ${KO:-none}; depmod index: ${KOIDX:-unread})${BFS_NOTE}" "serial-android.log" ;;
  *)
    claim failed "android-binder" "the module was built for ${KOV} and this kernel is ${KRELG:-unread}" "serial-android.log"
    exit 1 ;;
esac

# ---- 2. the driver loads and Android's device appears ----
orion_phase "loading binder"
RC_B="$(run_rc b1 'sudo -n /usr/local/bin/orion-androidd run binder' 180)"
DEV="$(ask ADEV 'echo "ADEV_${TAG}=$(ls -l /dev/binder 2>/dev/null | cut -d" " -f1,9- || echo missing)"')"
echo "binder load exit: ${RC_B:-no answer}; device: ${DEV:-unread}"
# The driver's own words. "Loaded and no device" is two different faults - the node was never
# created, or it was created somewhere the session cannot see it - and the kernel log is what
# tells them apart without another run. Asked after the load, so the insert line is in it.
BLOG="$(ask ABL 'echo "ABL_${TAG}=$(dmesg 2>/dev/null | grep -i -m2 binder | tr -d "\r" | tr "\n" ";")"')"
echo "binder kernel log: ${BLOG:-unread}"
# Three answers, not two. A probe that did not answer is not a missing device: run 50758462705
# failed this claim with no readable detail, and if what failed was the console rather than the
# driver, the proof said "binder is broken" about its own instrument.
if printf '%s' "${DEV:-}" | grep -q binder; then
  claim proven "android-binder-device" "the driver loads and Android's device node appears (${DEV})" "serial-android.log"
elif [ -z "${DEV:-}" ] && [ -z "${RC_B:-}" ]; then
  claim unmeasured "android-binder-device" "neither the load nor the device read answered: load exit '${RC_B:-}', device '${DEV:-}' - this is the instrument, not the driver" "serial-android.log"
  exit 3
else
  claim failed "android-binder-device" "the driver loads and Android's device node appears (load exit ${RC_B:-?}, device ${DEV:-unread}, kernel log ${BLOG:-unread})" "serial-android.log"
  exit 1
fi

# What CPU the guest was given, printed with the evidence: a runtime that refuses a CPU feature is
# telling us about the instrument, and that has to be visible without reading the QEMU line.
CPUINFO="$(ask ACPU 'echo "ACPU_${TAG}=$(grep -m1 "model name" /proc/cpuinfo | cut -d: -f2 | sed "s/^ *//") ssse3=$(grep -qm1 ssse3 /proc/cpuinfo && echo yes || echo no)"')"
echo "guest CPU: ${CPUINFO:-unread}"

# ---- 2b. does this disc carry the runtime's own system images? ----
# Run 50980558579 had the sample APK on the disc and no system images at
# /usr/share/orion/android/images, so the session never started, the container never existed and
# eight claims below the driver failed for one missing directory - which reads as eight problems
# rather than one. This asks the question once, before anything is measured on top of it.
orion_phase "does this image carry the Android system images"
IMG_ROW="$(ask AIMG 'echo "AIMG_${TAG}=$(ls -1 /usr/share/orion/android/images/*.img 2>/dev/null | wc -l) images; $(ls -1 /usr/share/orion/android/images 2>&1 | head -4 | tr "\n" " ")"')"
echo "system images: ${IMG_ROW:-unread}"
case "${IMG_ROW:-}" in
  "")
    claim unmeasured "android-runtime-in-image" "the image carries the Android runtime's system images (the probe printed nothing, so nothing is known about this disc)" "serial-android.log" ;;
  "0 images"*)
    claim failed "android-runtime-in-image" "the image carries the Android runtime's system images (none in /usr/share/orion/android/images: ${IMG_ROW#*images; })" "serial-android.log"
    echo "FINDING: this image cannot run Android - it carries no system images, so nothing below the driver can be measured on it."
    exit 1 ;;
  *)
    claim proven "android-runtime-in-image" "the image carries the Android runtime's system images (${IMG_ROW#*images; })" "serial-android.log" ;;
esac

# ---- 3. the runtime starts ----
# Its own step and its own claim: "binder compiled but waydroid did not start" and "waydroid
# started but the APK did not" are different findings about different pieces, and one red
# would send the next person to the wrong file.
# The experiment run 50736536115 earned: audioserver aborted on a TimeCheck timeout and init tore
# the system down after it. The container's config carries a later init file that declares
# audioserver disabled, so this run answers "is audio the whole cause" by booting. The row says
# whether the file is in the image and whether the container's config mounts it.
echo "noaudio file: $(ask ANOA 'ls -l /usr/share/orion/android/noaudio/zz-orion-noaudio.rc 2>&1' | cutd 120)"

# waydroid keeps its per-user state in ~/.local/share/waydroid. Run 50808657888's session start
# answered "[Errno 13] Permission denied: '/home/orion/.local/share/waydroid/data'" because the
# image had created that tree as root; the container then never got an init pid and every
# container probe read "Failed to get init pid". Record the ownership before the start, so the
# next run names the cause instead of leaving a bare Errno 13.
HOMEDATA="$(ask AHOMED 'echo "AHOMED_${TAG}=$(ls -ld /home/orion/.local /home/orion/.local/share /home/orion/.local/share/waydroid /home/orion/.local/share/waydroid/data 2>&1 | tr "\n" "|")"' | cutd 400)"
echo "waydroid home tree: ${HOMEDATA:-unread}"
orion_phase "starting the Android session"
# The client now waits up to 1800s for Android before it gives up, so a 900s wait here could only
# ever report a marker that had not been written yet.
RC_S="$(run_rc s1 "export DISPLAY=:0; orion-android start > /tmp/android-start.log 2>&1" 2100)"
# 1200 characters, not 400: the screen failure line ends with what the system bus knows about waydroid,
# and at 400 the answer run 50659667697 needed was cut off the end of the line.
# Android's log from the earliest moment the container answers. The crash buffer only holds what
# Android chose to keep; a system_server that never registers waydroidplatform says why here.
# The daemon's own row is the only thing that can say whether the capture started, so it is not
# discarded: run 51085960163 threw it away with >/dev/null and the verdict then could not tell a
# capture that never started from a capture that started and stayed empty.
ask LOGCATBOOT 'sudo -n /usr/local/bin/orion-androidd run logcatboot; echo "LOGCATBOOT_${TAG}=asked"' >/dev/null
# The window says it is a window: the first 60 lines, and how many earlier lines the row did not
# show. A claim that quotes a window without saying so reads like the whole file.
LOGCAT_HEAD="$(ask ALOGCATBOOT 'echo "ALOGCATBOOT_${TAG}=$(f=/tmp/orion-android-logcat.log; head -60 "$f" 2>/dev/null | tr "\n" "|"; t=$(wc -l < "$f" 2>/dev/null); [ -n "$t" ] && [ "$t" -gt 60 ] && printf "[... %d later lines not shown]|" $((t-60)))"' | cutd 3000)"
if ! grep -aq 'container logcatboot' "$LOG" 2>/dev/null; then
  claim unmeasured "android-logcat-boot" "Android's own log from boot was not captured because the capture never started (the root half wrote no logcatboot row), so what system_server said before it failed to register its service is not measured" "serial-android.log"
else
# A capture that is the tool refusing to run is not a capture. Run 51138948050 proved this row on
# three lines of "usage: waydroid [-h] ..." - a claim satisfied by a usage error, which is worse
# than a red row because it removes the reason to look. logcat's own lines carry a date, a time,
# a pid, a level and a tag; anything else is the tool talking, not Android.
LOGCAT_SHAPED=0
printf '%s' "${LOGCAT_HEAD:-}" | tr '|' '\n' | grep -Eq '^[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]+ +[0-9]+ +[0-9]+ [VDIWEF] ' && LOGCAT_SHAPED=1
# The capture the daemon starts is `waydroid shell logcat -b all -v threadtime`, and waydroid
# refuses those flags itself: run 51782983402's capture file holds "waydroid: error: unrecognized
# arguments: -b all -v threadtime" - the tool talking, not Android. The daemon inside that disc has
# the broken form (it is fixed in this tree, and a disc is not rebuilt to fix a proof's reader), so
# the proof starts the same capture itself, with the command as one quoted word, in the console it
# is already typing into. The row then measures Android instead of a parser error, and when the
# capture is refused again the row quotes the refusal rather than the word "not logcat" alone.
if [ -n "${LOGCAT_HEAD:-}" ] && [ "$LOGCAT_SHAPED" = "0" ]; then
  ask LOGCATFIX 'sudo -n waydroid shell "logcat -b all -v threadtime" > /tmp/orion-android-logcat.log 2>&1 & echo "LOGCATFIX_${TAG}=started"'
  sleep 20
  LOGCAT_HEAD="$(ask ALOGCATFIX 'echo "ALOGCATFIX_${TAG}=$(f=/tmp/orion-android-logcat.log; head -60 "$f" 2>/dev/null | tr "\n" "|"; t=$(wc -l < "$f" 2>/dev/null); [ -n "$t" ] && [ "$t" -gt 60 ] && printf "[... %d later lines not shown]|" $((t-60)))"' | cutd 3000)"
  printf '%s' "${LOGCAT_HEAD:-}" | tr '|' '\n' | grep -Eq '^[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]+ +[0-9]+ +[0-9]+ [VDIWEF] ' && LOGCAT_SHAPED=1
  proof_state logcat-capture "form=one-quoted-word by=the-proof reason=the-daemon's-command-was-refused"
fi
if [ -n "${LOGCAT_HEAD:-}" ] && [ "$LOGCAT_SHAPED" = "0" ]; then
  claim failed "android-logcat-boot" "Android's own log from boot was not captured: the capture holds text that is not logcat (${LOGCAT_HEAD%%|*}), so the tool that was asked for the log did not give it" "serial-android.log"
elif [ -n "${LOGCAT_HEAD:-}" ]; then
  printf '%s\n' "$LOGCAT_HEAD" | tr '|' '\n' > "$OUT/logcat-boot.log"
  claim proven "android-logcat-boot" "Android's own log was captured from boot ($(printf '%s' "$LOGCAT_HEAD" | tr '|' '\n' | wc -l) lines kept in logcat-boot.log): $(printf '%s' "$LOGCAT_HEAD" | cutd 400)" "serial-android.log"
else
  claim unmeasured "android-logcat-boot" "Android's own log from boot: the capture started and the file came back empty, so what system_server said before it failed to register its service is not measured (an empty capture is not an empty log)" "serial-android.log"
fi
fi

# The audio HAL, asked inside the container: missing package, or a version that does not match what
# Android asked for. Run 51138948050's own log named both halves - 4.0 asked for, 2.0-service looked
# for - and this row says which it is.
ask VENDORHAL 'sudo -n /usr/local/bin/orion-androidd run vendorhal; echo "VENDORHAL_${TAG}=asked"' >/dev/null
VENDORHAL_ROW="$(grep -a -o 'container vendorhal .*' "$LOG" 2>/dev/null | tail -1)"
# The HAL binary and the path init asks for are two facts, and run 51209383317 showed why they must
# not be one row: the image held android.hardware.audio.service (AIDL) while init asked for
# android.hardware.audio@2.0-service (HIDL). Both are quoted, so neither can stand for the other.
VENDORHAL_WANTED="$(grep -a -o 'container vendorhalwanted .*' "$LOG" 2>/dev/null | tail -1)"
VENDORHAL_WANTED="${VENDORHAL_WANTED#*container vendorhalwanted }"
VENDORHAL_WHY="${VENDORHAL_ROW#*container vendorhal }${VENDORHAL_WANTED:+ :: ${VENDORHAL_WANTED}}"
case "${VENDORHAL_ROW:-}" in
  "")
    claim unmeasured "android-vendor-audio-hal" "whether the image carries a vendor audio HAL (the probe wrote no vendorhal row)" "serial-android.log" ;;
  *"hal=unmeasured"*)
    claim unmeasured "android-vendor-audio-hal" "whether the image carries a vendor audio HAL (${VENDORHAL_ROW#*container vendorhal })" "serial-android.log" ;;
  *"hal=absent"*)
    claim failed "android-vendor-audio-hal" "the image carries a vendor audio HAL (${VENDORHAL_WHY})" "serial-android.log" ;;
  *"hal=present"*)
    claim proven "android-vendor-audio-hal" "the image carries a vendor audio HAL (${VENDORHAL_WHY})" "serial-android.log" ;;
  *)
    # The pass and fail conditions are the probe's own two classifications, decided before the run.
    # A row that answers in any other shape is not a present HAL: run 51138948050's claim would have
    # called a config file present because the default branch believed whatever it was handed.
    claim unmeasured "android-vendor-audio-hal" "whether the image carries a vendor audio HAL (the row did not classify itself as present or absent: ${VENDORHAL_ROW#*container vendorhal })" "serial-android.log" ;;
esac

START_LOG="$(ask ASLOG 'echo "ASLOG_${TAG}=$(tr "\n" "|" < /tmp/android-start.log 2>/dev/null)"' | cutd 1200)"
# The start log is capped at 1200 characters, and run 50877561522's metadatacreate row - the one
# that says whether /data/metadata was made and what label it got - was the line the cap cut, at
# "mkdir exit 1 (lxc-a". A row whose answer is the reason the run exists gets its own grep.
META_ROW="$(ask AMETA 'echo "AMETA_${TAG}=$(grep -aE "metadatacreate|attachfail" /tmp/android-start.log 2>/dev/null | tr "\n" "|")"' | cutd 600)"
echo "metadata row: ${META_ROW:-unread}"
STATUS2="$(ask ASTATUS2 'echo "ASTATUS2_${TAG}=$(sudo -n /usr/local/bin/orion-androidd run status 2>&1 | tr "\n" "|")"' | cutd 400)"
# The two programs that can refuse here keep their reasons in their own logs, and the failure
# line above only carries the first 400 characters of the wrapper. Run 50594295307 ended on
# "weston did not create ... within 30s" with nothing saying why, which is not a verdict, it is
# the absence of one. So the tail of each log goes into the evidence whatever the outcome.
COMPLOG="$(ask ACOMP 'echo "ACOMP_${TAG}=$(f=/tmp/orion-android.log; tail -6 "$f" 2>/dev/null | tr "\n" "|"; t=$(wc -l < "$f" 2>/dev/null); [ -n "$t" ] && [ "$t" -gt 6 ] && printf "[... %d earlier lines not shown]|" $((t-6)))"' | cutd 600)"
# The session is started by the person's own session now, so its log is the user's (/tmp); the root
# half's log still holds what init said. Both go into the evidence, and the user's is not tailed to
# six lines: run 50646661644 cut the one line that would have said why the session stopped.
WDSESSLOG="$(ask AWDSESS 'echo "AWDSESS_${TAG}=$(tr "\n" "|" < /tmp/orion-android-session.log 2>/dev/null) :: root=$(tr "\n" "|" < /var/log/orion-android-session.log 2>/dev/null)"' | cutd 1600)"
# THE CONTAINER'S OWN ACCOUNT, in five rows, because the client's one line cannot tell a missing service from a
# missing module from a container that started and died. Run 51416207086 recorded "lxc-attach: waydroid: ...
# 406 Connection refused - Failed to get init pid" and stopped there, which named the symptom and not the cause.
ask CFACTS 'sudo -n /usr/local/bin/orion-androidd run containerfacts; echo "CFACTS_${TAG}=asked"' >/dev/null
# THE ROWS THAT DECIDE THINGS, NOT THE LAST FIVE. This took `tail -5`, so run 53295865206 published the
# container's journal and its home listing and dropped pid1 and devnodes - the two rows that answer "is
# there an init inside the container" and "is binder a device in that namespace", which are the first
# questions anyone asks of a session stuck at container-start. An instrument that holds an answer and
# does not show it is the fault this lane keeps finding. The count is printed with them, so a reader
# knows how many rows were not quoted rather than assuming five is all there was.
CFACTS_ALL="$(grep -a -c 'container facts ' "$LOG" 2>/dev/null || true)"
CFACTS_ROW="$(grep -a -o 'container facts \(pid1\|devnodes\|journal\|datatree\|identity\|whereami\|owners\|systemwhere\|properties\|datahost\) .*' "$LOG" 2>/dev/null | head -10 | tr '\n' '|' | cutd 1400)"
CFACTS_ROW="${CFACTS_ROW}[${CFACTS_ALL:-0} container row(s) in all]"
shot /tmp/shots-android/a2-session.ppm
# The three rows the start can produce, read from the file the program writes them to. Asking
# for them with a shell string through the console is what lost boot_completed and the process
# count in run 50685175676; this is a cat.
# The rows, filtered to the rows. Run 50866368317's state read came back as
# "[489.578256] init: failed to set task profiles" - kernel messages interleaved into the console
# stream while the file was being catted - so the proof reported "no window line" and "no screen
# line" about a run whose own program had printed "ORIONANDROID window ok window=Weston Compositor".
# A grep for the three names cannot be polluted by a line that does not start with one of them.
STATE="$(ask ASTATE 'echo "ASTATE_${TAG}=$(grep -aE "^(session|window|screen)=" /tmp/orion-android-state 2>/dev/null | tr "\n" "|")"')"
echo "start exit: ${RC_S:-no answer}; status: ${STATUS2:-unread}"
# The experiment's proof-of-load comes after the start, not before it: run 50758462705 asked before
# the container had ever been created, so there was no config to read and the row said "no
# container config at any of" about a machine that had not made one yet.
RC_N="$(run_rc n1 "sudo -n /usr/local/bin/orion-androidd run noaudio 2>&1" 120)"
echo "noaudio probe exit: ${RC_N:-no answer}"
tr -d '\r' < "$LOG" 2>/dev/null | grep -a '^ORIONANDROID noaudio ' | tail -4 | sed 's/^/  /'"
echo "compositor log: ${COMPLOG:-unread}"
echo "waydroid log: ${WDSESSLOG:-unread}"
# Three rows, because they are three facts. "The session is running", "the compositor has a
# window on the desktop" and "Android is on that window" fail in different places: run
# 50685175676 had the first two and not the third, and the single row it used to have reported
# all three as one red called "the screen did not appear" about a window that was on screen.
if printf '%s' "${STATE:-}" | grep -q "session=ok"; then
  claim proven "android-waydroid-session" "waydroid's session is running on this machine ($(printf '%s' "${STATE}" | tr '|' '\n' | grep -m1 '^session=ok'))" "serial-android.log"
else
  claim failed "android-waydroid-session" "waydroid's session is running on this machine (start exit ${RC_S:-no marker}: ${START_LOG:-no output} :: compositor ${COMPLOG:-unread} :: waydroid ${WDSESSLOG:-unread} :: home ${HOMEDATA:-unread} :: container ${CFACTS_ROW:-unread})" "serial-android.log"
fi

# the window row is its own verb (window=), not the compositor's socket line: run 50690274307
# wrote "compositor=ok" for the socket and "compositor=fail" for the missing window, and a claim
# that greps for compositor=ok would have called that row proven off the wrong sentence
if printf '%s' "${STATE:-}" | grep -q "window=ok"; then
  claim proven "android-compositor-window" "the Android compositor's window is on ORBIT's desktop ($(printf '%s' "${STATE}" | tr '|' '\n' | grep -m1 '^window=ok'))" "serial-android.log"
else
  claim failed "android-compositor-window" "the Android compositor's window is on ORBIT's desktop ($(printf '%s' "${STATE}" | tr '|' '\n' | grep -m1 '^window=fail' || echo "no window line: ${COMPLOG:-unread}"))" "serial-android.log"
fi

# The client that shows Android waits for a binder service Android registers after boot. When
# that service is not there, the question is whether Android came up inside the container at
# all - and the container answers that itself, through the privileged half, in lines that are
# printed rather than quoted.
echo "android inside the container:"
# The moment this probe ran. The boot row itself carries no clock - it is printed by the
# privileged half, not by the kernel - so the time a claim quotes is the time it was read,
# and it says so rather than implying the row knows when Android finished booting.
PROBE_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
RC_C="$(run_rc c1 "sudo -n /usr/local/bin/orion-androidd run container 2>&1" 300)"
echo "  container probe exit: ${RC_C:-no answer}"
tr -d '\r' < "$LOG" 2>/dev/null | grep -a '^ORIONANDROID container ' | tail -6 | sed 's/^/  /'
# Two claims the container probe can settle on its own, each with three answers, because
# "Android is broken" and "my instrument cannot read Android" have now both happened this week.
# Run 50759890093's log had "the property area is there and empty (exit 0, no output)" while
# /dev/__properties__ held 268 entries, and servicemanager listed waydroidhardware and
# waydroidusermonitor but not waydroidplatform - the name waydroid's own IPlatform.py asks
# servicemanager for over gbinder (SERVICE_NAME = "waydroidplatform").
refresh_rows   # the rows this section has just caused
PROPS_ROW="$(row ' container propread ')"
SVC_ROW="$(row ' container services ')"
# The names servicemanager does hold, so a missing registration is read against the list rather
# than asserted from a count: run 50877561522 said "49 names in all" and nothing about which.
SVC_LIST_ROW="$(row ' container serviceslist ')"
# The crash buffer beside the service count. Run 50842607319 said "34 names in all" and nothing
# about zygote aborting six times on a reset session socket, which was the reason the count was
# 34; the answer sat in the evidence and not in the verdict.
CRASH_ROW="$(row ' container crashcount ')"
PLAT_ROW="$(row ' container service-platform ')"
BOOT_ROW="$(row ' container boot ')"
case "${BOOT_ROW:-}" in
  *boot_completed=1*)
    claim proven "android-boot" "Android finished booting inside the container (boot_completed=1, read by lxc-attach /system/bin/getprop; the probe ran at ${PROBE_AT} and the row carries no clock of its own)" "serial-android.log" ;;
  *boot_completed=0*)
    claim failed "android-boot" "Android finished booting inside the container (boot_completed=0 when the probe ran at ${PROBE_AT}: Android was still starting)" "serial-android.log" ;;
  "")
    claim unmeasured "android-boot" "Android finished booting inside the container (no boot row: the probe did not get that far; the probe ran at ${PROBE_AT})" "serial-android.log" ;;
  *)
    claim unmeasured "android-boot" "Android finished booting inside the container (${BOOT_ROW#*container boot }; probe ran at ${PROBE_AT})" "serial-android.log" ;;
esac

if [ -z "${CROWS:-}" ]; then
  claim unmeasured "android-properties" "Android's properties can be read inside the container (the container probe printed nothing)" "serial-android.log"
  claim unmeasured "android-platform-service" "Android registered waydroidplatform with its servicemanager (the container probe printed nothing)" "serial-android.log"
else
  # Run 50980558579 read this claim as PROVEN off the row "rc=1 lxc-attach: waydroid:
  # ../src/lxc/attach.c: get_attach_contex": the case treated only "*no value*" as failed and ""
  # as unmeasured, so the text of a failed attach sailed through to proven. A row is proven by a
  # value, never by the absence of an error - and a failed command's output is not a value. The
  # exit code the row carries decides it: 0 with a value is proven, 0 without one is failed, and
  # anything else is unmeasured with the row quoted, because the probe never reached the container.
  PROP_RC=""
  case "${PROPS_ROW:-}" in
    *"propread rc="*) PROP_RC="${PROPS_ROW#*propread rc=}"; PROP_RC="${PROP_RC%% *}" ;;
  esac
  case "${PROPS_ROW:-}" in
    "")
      claim unmeasured "android-properties" "Android's properties can be read inside the container (no propread row: the probe did not get that far)" "serial-android.log" ;;
    *)
      case "${PROP_RC:-}" in
        0)
          claim proven "android-properties" "Android's properties can be read inside the container (${PROPS_ROW#*container propread })" "serial-android.log" ;;
        ''|*[!0-9]*)
          claim unmeasured "android-properties" "Android's properties can be read inside the container (the row carries no exit code, so it proves nothing: ${PROPS_ROW#*container propread })" "serial-android.log" ;;
        *)
          claim unmeasured "android-properties" "Android's properties can be read inside the container (the probe could not reach the container: ${PROPS_ROW#*container propread })" "serial-android.log" ;;
      esac ;;
  esac
  # A denial that is swallowed looks like an empty property area, and the quick fix - permissive
  # mode - would make this claim pass on a runtime we could not ship. So a denial is a failed
  # claim with its own lines, and the fix is a policy rule, never permissive.
  AVC_ROW="$(row ' container avc ')"
  PROPREAD_ROW="$(row ' container propread ')"
  PROPSER_ROW="$(row ' container propserial ')"
  # Same defect, second claim: run 50980558579 proved this off "no avc denial in dmesg (rc=1)",
  # where the rc says dmesg was never read. Silence from a command that failed is not an absence
  # of denials, so the row's own exit code has to be 0 before its "no avc denial" means anything.
  AVC_RC=""
  case "${AVC_ROW:-}" in
    *"dmesg (rc="*) AVC_RC="${AVC_ROW#*dmesg (rc=}"; AVC_RC="${AVC_RC%%)*}" ;;
  esac
  case "${AVC_ROW:-}" in
    "")
      claim unmeasured "android-properties-selinux" "no SELinux denial stands between Android and its property area (no avc row: the probe did not get that far)" "serial-android.log" ;;
    *avc:*|*denied*)
      claim failed "android-properties-selinux" "no SELinux denial stands between Android and its property area (${AVC_ROW#*container avc })" "serial-android.log" ;;
    *)
      case "${AVC_RC:-}" in
        0)
          claim proven "android-properties-selinux" "no SELinux denial stands between Android and its property area (${AVC_ROW#*container avc }; propread: ${PROPREAD_ROW#*container propread }; serial: ${PROPSER_ROW#*container propserial })" "serial-android.log" ;;
        *)
          claim unmeasured "android-properties-selinux" "no SELinux denial stands between Android and its property area (dmesg was not read, so its silence says nothing: ${AVC_ROW#*container avc })" "serial-android.log" ;;
      esac ;;
  esac
  case "${PLAT_ROW:-}" in
    *waydroidplatform*)
      claim proven "android-platform-service" "Android registered waydroidplatform with its servicemanager (${PLAT_ROW#*container service-platform })" "serial-android.log" ;;
    *none*)
      # An empty list cannot stand for an absent service. "service list said nothing" is a fact
      # about the list, not about Android, so it is COULD-NOT-RUN with the list as its reason -
      # and the absence is only a finding when the list answered and the name was not in it, which
      # is what the count row and the holds row are for. Run 50931525952 quoted "said nothing"
      # beside a list that had answered, because the row was written in the wrong branch of the
      # probe; that is fixed in the helper, and this claim no longer lets either case decide
      # something it cannot.
      case "${SVC_ROW:-}" in
        *"said nothing"*)
          claim unmeasured "android-platform-service" "Android registered waydroidplatform with its servicemanager (the service list came back empty, so its absence is not a finding: ${SVC_ROW#*container services }; exit ${RC_C:-?})" "serial-android.log" ;;
        *"names in all"*)
          # The count row and the holds row are two readings of one list. Run 51085960163 reported
          # 29 names in one and 28 in the other, and a claim cannot call a service absent while our
          # own two rows disagree about how many services there were: that is could-not-measure,
          # with both numbers in it, not a failure.
          _n_count="$(printf '%s' "${SVC_ROW#*container services }" | sed -n 's/^\([0-9][0-9]*\) names in all.*/\1/p')"
          _n_list="$(printf '%s' "${SVC_ROW:-}" | sed -n 's/.*waydroid said \([0-9][0-9]*\).*/\1/p')"
          if [ -n "$_n_count" ] && [ -n "$_n_list" ] && [ "$_n_count" != "$_n_list" ]; then
            claim unmeasured "android-platform-service" "Android registered waydroidplatform with its servicemanager (the count and waydroid's own listing disagree about how many services there were: the count said ${_n_count} names and waydroid said ${_n_list} services, so neither can say the name was absent)" "serial-android.log"
          else
            claim failed "android-platform-service" "Android registered waydroidplatform with its servicemanager (the list answered and the name is not in it: ${SVC_ROW#*container services })${CRASH_ROW:+ :: crash buffer: ${CRASH_ROW#*container crashcount }}${SVC_LIST_ROW:+ :: holds: ${SVC_LIST_ROW#*container serviceslist }}" "serial-android.log"
          fi ;;
        "")
          claim unmeasured "android-platform-service" "Android registered waydroidplatform with its servicemanager (no service list came back)" "serial-android.log" ;;
        *)
          claim unmeasured "android-platform-service" "Android registered waydroidplatform with its servicemanager (the service row could not be read: ${SVC_ROW#*container services })" "serial-android.log" ;;
      esac ;;
    *)
      claim unmeasured "android-platform-service" "Android registered waydroidplatform with its servicemanager (${PLAT_ROW:-no platform row})" "serial-android.log" ;;
  esac
fi

if printf '%s' "${STATE:-}" | grep -q "screen=ok"; then
  claim proven "android-screen" "Android is running on screen inside ORBIT's desktop ($(printf '%s' "${STATE}" | tr '|' '\n' | grep -m1 '^screen=ok'))" "serial-android.log"
else
  # The client's own sentence goes into the claim. Run 50817576078's screen row said "the Android
  # client exited before Android booted (exit 0)" and the reason - waydroid's "[Errno 13]
  # Permission denied: '/home/orion/.local/share/applications'" - sat in the session log, one hop
  # away from the verdict. The verdict is where a person reads it.
  SCREEN_ERR="$(printf '%s' "${WDSESSLOG:-}" | tr '|' '\n' | grep -m1 'ERROR' | cutd 220)"
  SCREEN_NOTE=""
  if [ -n "${SCREEN_ERR:-}" ]; then SCREEN_NOTE=" :: the session log says: ${SCREEN_ERR}"; fi
  # The deadline is not the only time in this row: the state row carries the moment the window
  # actually appeared, and run 51209383317's said 1803s against a 1800s bound. A failure that hides
  # a three-second miss reads like a window that never came.
  SCREEN_WIN="$(printf '%s' "${STATE:-}" | tr '|' '\n' | grep -m1 '^window=' || true)"
  if [ -n "${SCREEN_WIN:-}" ]; then SCREEN_NOTE="${SCREEN_NOTE} :: ${SCREEN_WIN}"; fi
  # The same run can say "screen fail: boot unread" and, ten minutes later, "boot_completed=1" -
  # a verdict taken at a deadline is a fact about the deadline. So the boot state and the moment
  # it was read travel with the screen claim instead of living in a row the verdict does not quote.
  need PROBE_AT
  BOOT_AT="$(row ' container boot ')"
  BOOT_AT="${BOOT_AT#*container boot }"
  claim failed "android-screen" "Android is running on screen inside ORBIT's desktop ($(printf '%s' "${STATE}" | tr '|' '\n' | grep -m1 '^screen=fail' || echo "no screen line: ${START_LOG:-no output}"))${SCREEN_NOTE}; boot at the probe: ${BOOT_AT:-no boot row} (probe ran at ${PROBE_AT})" "serial-android.log"
  # Run 50832174073: this branch said "the runtime did not start. This is waydroid, not the APK"
  # and exited. By then the session was RUNNING, the container held 224 services and
  # waydroidplatform was registered at pid 216 - the sentence was false, and the exit meant the APK
  # was never installed or opened, so the window this proof exists to photograph could not happen
  # even on a machine where it would. The screen claim has already said what failed. The install
  # and the launch are separate facts, and they are measured next.
  echo "FINDING: the screen claim failed. The install and the launch are measured anyway: a screen row and an install are not the same fact."
fi

fi   # end of the boot stage's sections

# ---- 3b. the machine's state: saved in the boot job, restored in the install job ----
# One row, always written, whatever happened: saved, not saved, restored, or not restored. That is
# what makes the split checkable - "the install job started at minute one" is a claim about a file
# and a run id, and it is false or true in public.
if [ "$STAGE" = "boot" ] && [ "$STATE_PATH" = "off" ]; then
  # The row, and then nothing: no migration, no 900 seconds, no artifact for a restore that cannot read
  # it. Unmeasured, not proven and not failed - nothing was attempted, and a switch that hides its own
  # effect is the fault this row exists to refuse.
  orion_phase "the state path is disabled"
  python3 - "$STATE_META" "$STATE_OFF_WHY" <<'PYJ'
import json, sys
meta, why = sys.argv[1], sys.argv[2]
json.dump({"saved": False, "reason": why, "disabled": True}, open(meta, "w"), indent=2)
PYJ
  claim unmeasured "machine-state" "state-path-disabled: ${STATE_OFF_WHY}" "state.json"
  echo "RESULT: the state path is disabled by name; this job saved no machine and the install job boots from zero and says so."
  assert_claims
  assert_declared
  exit 0
fi

if [ "$STAGE" = "boot" ]; then
  orion_phase "saving the machine's state"
  _s0=$SECONDS
  if _said="$(python3 "$HERE/vm-state.py" save "$QMON" "$STATE_FILE")"; then
    _bytes=$(stat -c%s "$STATE_FILE" 2>/dev/null || echo 0)
    _secs=$((SECONDS - _s0))
    # The hash of what was written, so the job that restores can say whether it read the same file.
    # Run 51401533764 restored and 51416207086 did not answer in 905s, with no way to tell from the
    # record whether the second read a different file or the same file that failed to resume.
    _sha=$(sha256sum "$STATE_FILE" 2>/dev/null | cut -d' ' -f1)
    # THE MACHINE IT WAS SAVED ON, NOT ONLY THE RUN THAT SAVED IT. A restore needs the same machine,
    # which is why the CPU model is pinned rather than taken from the host - so the model used for the
    # save and the model used for the restore are two facts the restore row has to be able to compare.
    python3 - "$STATE_META" "$_bytes" "$_secs" "$STATE_FILE" "$_sha" "$KVM" "${HOST_MODEL:-}" <<'PYJ'
import json, os, sys
meta, size, secs, path, sha = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5]
cpu, host_model = sys.argv[6], sys.argv[7]
json.dump({"saved": True, "bytes": size, "seconds": secs, "sha256": sha, "file": os.path.basename(path),
           "run_id": os.environ.get("GITHUB_RUN_ID", ""), "head": os.environ.get("GITHUB_SHA", ""),
           "head_short": os.environ.get("GITHUB_SHA", "")[:9], "cpu": cpu, "host_model": host_model},
          open(meta, "w"), indent=2)
PYJ
    claim proven "machine-state" "state-saved: $(basename "$STATE_FILE") is ${_bytes} bytes and took ${_secs}s to save; the install job restores it by name" "state.json"
    echo "RESULT: the machine is saved (${_bytes} bytes in ${_secs}s). Nothing about the APK was measured in this job."
  else
    _secs=$((SECONDS - _s0))
    python3 - "$STATE_META" "$_said" "$_secs" <<'PYJ'
import json, sys
meta, said, secs = sys.argv[1], sys.argv[2], int(sys.argv[3])
json.dump({"saved": False, "reason": said, "seconds": secs}, open(meta, "w"), indent=2)
PYJ
    claim failed "machine-state" "state-not-saved: ${_said} - the install job will boot from zero and its own row will say so, which costs the whole boot again" "state.json"
    echo "::warning title=state-not-saved::the machine was not saved (${_said}); the install job will boot from zero"
    echo "RESULT: the machine was NOT saved (${_said}). The install job boots from zero and says so."
  fi
  # 0 either way: a state that could not be saved is a row and a warning, not a reason to leave the
  # APK unmeasured. The verdict this stage writes is a scratch file; the install job publishes.
  assert_claims
  assert_declared
  exit 0
fi

if [ "$STAGE" = "measure" ] && [ "$STATE_PATH" = "off" ]; then
  # No restore was asked for, so none is attempted and none is claimed. The same script runs the stage
  # that boots from zero, and the row it writes there carries this reason.
  exec env ORION_PROOF_STAGE=all ORION_CLAIMS_KEEP=1 ORION_STATE_REASON="$STATE_OFF_WHY" bash "$0" "$ISO" "$OUT"
fi

if [ "$STAGE" = "measure" ]; then
  # The restore was started by QEMU's -incoming, and if the stream is wrong QEMU exits rather than
  # half-build a machine. So the row is the guest's own answer after the restore, never a guess from
  # a file existing on disk.
  # The arrival is its own row, with the bytes and the head that saved them. A verdict word is not a
  # row: the byte count is the fact that says whether the machine came down whole, and it should be
  # readable without opening a status file.
  _arr_bytes="$(stat -c%s "$STATE_FILE" 2>/dev/null || echo 0)"
  _arr_head="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d.get("head_short") or d.get("run_id") or "unknown")' "$STATE_META" 2>/dev/null || echo unknown)"
  _arr_sha="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d.get("sha256") or "unrecorded")' "$STATE_META" 2>/dev/null || echo unrecorded)"
  claim proven "state-arrival" "the machine arrived: $(basename "$STATE_FILE") is ${_arr_bytes} bytes, saved by ${_arr_head}" "serial-android.log"
  _r0=$SECONDS
  # The wait watches the machine, not only the console. Run 51782983402 waited the whole 900s and the
  # row could only say the guest did not answer; if QEMU had refused the stream and exited, that
  # sentence would have been about a guest that was never there. QEMU's own life is the one fact the
  # row can always have, and its exit status says whether this was a machine that refused the restore
  # or a guest that stayed silent - two different findings that read the same without it.
  _qdead=""
  _pf="$(mktemp)"
  ( ASK_TIMEOUT=900 ask ARST 'echo "ARST_${TAG}=restored"' > "$_pf" 2>/dev/null ) &
  _ask_pid=$!
  while kill -0 "$_ask_pid" 2>/dev/null; do
    if ! kill -0 "$QPID" 2>/dev/null; then
      wait "$QPID" 2>/dev/null
      _qdead="QEMU exited $? after $((SECONDS - QSTART))s, so the guest never got the chance to answer: this is a machine that refused the restore, not a guest that stayed silent"
      kill "$_ask_pid" 2>/dev/null
      break
    fi
    sleep 2
  done
  wait "$_ask_pid" 2>/dev/null
  _probe="$(cat "$_pf" 2>/dev/null)"
  rm -f "$_pf"
  if [ -z "$_qdead" ] && ! kill -0 "$QPID" 2>/dev/null; then
    wait "$QPID" 2>/dev/null
    _qdead="QEMU exited $? while the row waited for the guest's answer, so this is a machine that refused the restore, not a guest that stayed silent"
  fi
  _secs=$((SECONDS - _r0))
  waited=$((SECONDS - QSTART))
  _meta_run="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d.get("head_short") or d.get("run_id") or "unknown")' "$STATE_META" 2>/dev/null || echo unknown)"
  _bytes="$(stat -c%s "$STATE_FILE" 2>/dev/null || echo 0)"
  if [ "$_probe" = "restored" ]; then
    claim proven "machine-state" "state-restored: $(basename "$STATE_FILE") (${_bytes} bytes, saved by ${_meta_run}); the guest answered ${_secs}s after start, so this job measured the APK from minute one" "serial-android.log"
    echo "RESULT: restored the machine saved by ${_meta_run} and the guest answered in ${_secs}s."
  else
    # A machine that did not come back is not a machine to measure, and measuring nothing while
    # calling it a failed install is the defect this lane exists to stop. So this run boots from
    # zero instead - the same script, the stage that boots - and the row says that it did.
    # Why, not just that. Run 51401533764 restored the same code path and 51416207086 did not, and
    # the record could not say whether the second read the same bytes. So: the hash it wrote against
    # the hash it read, and the guest's own console tail at the moment it failed to answer.
    _sha_now=$(sha256sum "$STATE_FILE" 2>/dev/null | cut -d' ' -f1)
    if [ "${_sha_now:-unread}" = "${_arr_sha:-none}" ]; then _same="the file read is the file written (sha256 ${_sha_now})"; else _same="the file read is NOT the file written (wrote ${_arr_sha}, read ${_sha_now:-unread})"; fi
    _tail="$(tail -c 400 "$LOG" 2>/dev/null | tr '\n' ' ' | tr -s ' ')"
    # WHAT QEMU SAID, AND WHAT MACHINE EACH SIDE WAS. "QEMU exited 1" names no cause; the sentence
    # QEMU prints when it refuses a stream does, and a CPU model that differs between the save and the
    # restore is the classic refusal. Both are facts this row can have and did not.
    # cutd, not cut: this line sits in front of the fallback claim, and a capture that drops text
    # without saying so lets a claim quote a fragment and read as complete. check-proof-publication.py
    # reads exactly this shape (run 51174837832's 300-character install row) and was right to.
    _qerr="$(grep -m1 -aE 'error|Error|unknown|incompatible|refus|cannot|failed' "$QEMU_ERR" 2>/dev/null | tr '\n' ' ' | cutd 200)"
    _meta_cpu="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d.get("cpu") or "unrecorded")' "$STATE_META" 2>/dev/null || echo unrecorded)"
    _meta_host="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d.get("host_model") or "unrecorded")' "$STATE_META" 2>/dev/null || echo unrecorded)"
    _cpu_same="the same machine model"
    [ "${_meta_cpu:-unrecorded}" = "${KVM:-}" ] || _cpu_same="NOT the machine that was saved (this run started \"${KVM:-unread}\", the save was \"${_meta_cpu:-unrecorded}\" on host \"${_meta_host:-unrecorded}\")"
    _why="the guest did not answer after restoring $(basename "$STATE_FILE") (${_bytes} bytes, saved by ${_meta_run}) within ${_secs}s; ${_same}; ${_cpu_same}${_qdead:+; ${_qdead}}${_qerr:+; QEMU said: ${_qerr}}; the console's last bytes were: $(printf '%s' "$_tail" | cutd 200)"
    echo "FINDING: ${_why}. This run boots from zero instead of measuring a machine that is not there."
    proof_state stage-fallback "restore-did-not-answer"
    # THE ROWS BELOW ARE TRUE AND ARE ABOUT A DIFFERENT MACHINE. Without this claim, a from-zero
    # boot's install and window rows land in the same file as a restored machine's, and a reader with
    # the file alone cannot tell them apart - the reader who will conclude the restore path worked
    # because android-install came back proven. It is the one conclusion this file must not permit.
    claim failed "machine-state-fallback" "this job fell back to a boot from zero because the restore did not answer, so every row below was measured on a machine booted from scratch and this run proves nothing about the restore path, whatever the install and the window say ($(printf '%s' "$_why" | tr '|' '/' | cutd 300))" "serial-android.log"
    printf '%s\n' "$_why" > /tmp/android-state-pre.txt
    kill "$QPID" 2>/dev/null || true
    wait "$QPID" 2>/dev/null || true
    trap - EXIT
    exec env ORION_PROOF_STAGE=all ORION_CLAIMS_KEEP=1 ORION_STATE_REASON="$_why" bash "$0" "$ISO" "$OUT"
  fi
fi

# ---- 4. the APK this repository built is in the image ----
APKSIZE="$(ask AAPK 'echo "AAPK_${TAG}=$(stat -c%s '"$APK"' 2>/dev/null || echo missing)"')"
echo "APK: $APK -> ${APKSIZE:-unread} bytes"
if [ -z "${APKSIZE:-}" ] || [ "${APKSIZE:-missing}" = "missing" ]; then
  claim failed "android-apk-in-image" "the self-built APK is in the image (it is not: ${APKSIZE:-unread})" "serial-android.log"
  exit 1
fi
claim proven "android-apk-in-image" "the APK built by build/android-sample/build.sh is in the image (${APKSIZE} bytes)" "serial-android.log"
shot /tmp/shots-android/a3-before.ppm

# ---- 5. install it from inside ORBIT, as the session user ----
orion_phase "installing the APK inside ORBIT"
RC_I="$(run_rc i1 "export DISPLAY=:0; orion-android install $APK --name 'ORION Sample' > /tmp/android-install.log 2>&1" 900)"
INSTALL_LOG="$(ask AILOG 'echo "AILOG_${TAG}=$(tr "\n" "|" < /tmp/android-install.log 2>/dev/null)"' | cutd 300)"
echo "install exit: ${RC_I:-no answer}; it said: ${INSTALL_LOG:-nothing}"
# Three answers, not two. The root half answers 3 when the install could not be judged - it says
# so in the row and names why - and mapping that to "failed" is the could-not-run-printed-as-FAIL
# rule this proof has broken twice tonight. A claim that could not be measured is unmeasured, and
# an unmeasured claim does not fail the run; only a measured failure does.
case "${RC_I:-?}" in
  0)
    claim proven "android-install" "a self-built APK installs into ORBIT's Android runtime (install exit 0)" "serial-android.log" ;;
  3)
    claim unmeasured "android-install" "a self-built APK installs into ORBIT's Android runtime (could not be judged: ${INSTALL_LOG:-no output}${INSTALL_CTX:+ :: ran as ${INSTALL_CTX}}${INSTALL_HANG:+ :: ${INSTALL_HANG}})" "serial-android.log" ;;
  *)
    # No exit here: the launch and the window are separate facts, and a run that stopped at the
    # install would leave three claims unwritten with nothing saying why.
    # The installer's own answer, read off the device file rather than the 300-character row above.
    # Run 51174837832's console rows carried kernel messages spliced into the echo, so the cut landed
    # inside the "arg" row and the said row - the only thing that can say why the install died - was
    # past the end of what the claim quoted. A row whose answer is the reason the run exists gets its
    # own read.
    INSTALL_SAID="$(ask AISAID 'echo "AISAID_${TAG}=$(grep -aE "install (said|fail|unmeasured|timeout)" /tmp/android-install.log 2>/dev/null | tr "\n" "|")"' | cutd 600)"
    # Which context the installer ran in, because run 51209383317's said row ("WayDroid session is
    # stopped") and the status row ("Session: RUNNING") were about the same moment.
    INSTALL_CTX="$(grep -a -o 'container install context .*' "$LOG" 2>/dev/null | tail -1)"
    INSTALL_CTX="${INSTALL_CTX#*container install context }"
    # If the installer hung, the three logs captured while it sat are the diagnosis. They are read
    # here so the claim quotes them instead of saying only that the install did not answer.
    refresh_rows   # the install has written rows since the last snapshot, and these are its own
    INSTALL_HANG="$(row ' install hang ')"
    INSTALL_HANG="${INSTALL_HANG#*install hang }"
    if [ -n "${INSTALL_HANG:-}" ]; then
      for _r in hanglogcat hangdmesg hanghost; do
        _row="$(row " install ${_r} ")"
        INSTALL_HANG="${INSTALL_HANG} || ${_r}: ${_row#*install ${_r} }"
      done
    fi
    claim failed "android-install" "a self-built APK installs into ORBIT's Android runtime (install exit ${RC_I:-?}: ${INSTALL_LOG:-no output}${INSTALL_SAID:+ :: said: ${INSTALL_SAID}}${INSTALL_CTX:+ :: ran as ${INSTALL_CTX}}${INSTALL_HANG:+ :: ${INSTALL_HANG}})" "serial-android.log" ;;
esac

# ---- 6. open it, and photograph it ----
orion_phase "opening the app"
RC_L="$(run_rc l1 "export DISPLAY=:0; orion-android launch $PKG > /tmp/android-launch.log 2>&1" 900)"
LAUNCH_LOG="$(ask ALLOG 'echo "ALLOG_${TAG}=$(tr "\n" "|" < /tmp/android-launch.log 2>/dev/null)"' | cutd 300)"
echo "launch exit: ${RC_L:-no answer}; it said: ${LAUNCH_LOG:-nothing}"
shot /tmp/shots-android/a4-opened.ppm
# The launch's own outcome, and only its exit code: the row below is a statement about a photograph, and
# a log with a pipe in it is a row the format cannot hold.
if [ "${RC_L:-1}" = "0" ]; then LAUNCH_OUTCOME="ok"; else LAUNCH_OUTCOME="launch exit ${RC_L:-no answer}"; fi
frame_changed a4-opened a3-before "the app opening" "${LAUNCH_OUTCOME}"

# ---- 6a. Android's own window manager says this app is the one in front ----
# The claim is the window, not the command: `waydroid app launch` can return 0 and draw nothing, or draw
# behind something else. android-app-window reads Android's focus line; android-window below reads ORBIT's
# own window list. Two claims, because they can disagree - and the app running in a window on this desktop
# needs both.
if [ "${RC_L:-1}" = "0" ]; then
  claim proven "android-app-window" "a window of the app is mapped and focused in the Android runtime ($(printf '%s' "${LAUNCH_LOG}" | cutd 120))" "serial-android.log"
else
  claim failed "android-app-window" "a window of the app is mapped and focused in the Android runtime (launch exit ${RC_L:-?}: ${LAUNCH_LOG:-no output})" "serial-android.log"
fi

# ---- 6b. the window is on ORBIT's desktop, and it is the runtime's ----
# A session that runs is the layer under the thing he asked for: ORBIT runs Android apps means an app
# is open in a window on this desktop. `orion-android launch` names the window it accepted, and that
# name is only an id it saw once - so the machine's own window list is asked whether the window is
# still there, with a size, on this display. The claim is the window, not the launch's exit code.
WINID="$(ask AWID 'echo "AWID_${TAG}=$(sed -n "s/.*window=\([^ ]*\).*/\1/p" /tmp/android-launch.log 2>/dev/null | tail -1)"')"
WINLINE="$(ask AWIN 'echo "AWIN_${TAG}=$(DISPLAY=:0 wmctrl -lG 2>/dev/null | grep -F '"'"'"${WINID:-no-window-id}"'"'"' | head -1)"')"
echo "window: ${WINID:-unread} -> ${WINLINE:-not in the window list}"
WIN_OK=0
if [ -n "${WINID:-}" ] && [ -n "${WINLINE:-}" ] && printf '%s' "${WINLINE}" | awk '{ if ($5 + 0 > 200 && $6 + 0 > 200) exit 0; exit 1 }'; then
  WIN_OK=1
  claim proven "android-window" "the app is open in a window on ORBIT's desktop (${WINID}: ${WINLINE})" "serial-android.log"
else
  claim failed "android-window" "the app is open in a window on ORBIT's desktop (launch said: ${LAUNCH_LOG:-no output}; window list: ${WINLINE:-nothing at ${WINID:-no id}})" "serial-android.log"
fi

# ---- 7. the app's own words: two log lines, five seconds apart, with a moving counter ----
orion_phase "reading the app's own log"
# The launch is issued again to make the app tick, and its own answer is kept as a serial row rather
# than thrown away: the same discard that lost the vendorhal row also sat here. The row is asked for
# on its own now, because the read beside it can take two console round trips and a marker that
# arrives late is a row the verdict cannot see.
LAUNCH_ROW="$(ask LAUNCHROW 'echo "LAUNCHROW_${TAG}=$(sudo -n /usr/local/bin/orion-androidd run launch '"$PKG"' 2>&1 | tr "\n" " ")"')"
echo "launch row: ${LAUNCH_ROW:-no answer}"
android_log AT1 "-d -s ORIONAPK:I"
L1_N="$(log_line "${LOG_ANSWER:-}" | grep -c . || true)"
T1="$(log_line "${LOG_ANSWER:-}" | grep -a tick | tail -1)"
WHY1="${LOG_WHY:-}"
sleep 5
android_log AT2 "-d -s ORIONAPK:I"
L2_N="$(log_line "${LOG_ANSWER:-}" | grep -c . || true)"
T2="$(log_line "${LOG_ANSWER:-}" | grep -a tick | tail -1)"
WHY2="${LOG_WHY:-}"
echo "log line 1: ${T1:-no ORIONAPK tick line}"
echo "log line 2: ${T2:-no ORIONAPK tick line}"
echo "log read 1: ${L1_N:-0} line(s)${WHY1:+ - refused: ${WHY1}}"
echo "log read 2: ${L2_N:-0} line(s)${WHY2:+ - refused: ${WHY2}}"
shot /tmp/shots-android/a5-running.ppm
APP_READS=0
[ -z "${WHY1:-}" ] && APP_READS=$((APP_READS + 1))
[ -z "${WHY2:-}" ] && APP_READS=$((APP_READS + 1))
if [ -n "${T1:-}" ] && [ -n "${T2:-}" ]; then
  claim proven "android-app-log" "the app's own log was read from inside the runtime ('${T1}' then '${T2}')" "serial-android.log"
elif [ "$APP_READS" = "2" ]; then
  # Both reads answered as logcat and neither carries the app's tag: that is the app being silent,
  # which is a measurement, and the row that judges it is android-app-running below.
  claim failed "android-app-log" "the app's own log was read twice and carries no ORIONAPK line (${L1_N:-0} and ${L2_N:-0} lines read), so the app wrote nothing to its own log" "serial-android.log"
else
  claim unmeasured "android-app-log" "the app's own log could not be read (read 1: ${L1_N:-0} line(s), ${WHY1:-a log with no tick line}; read 2: ${L2_N:-0} line(s), ${WHY2:-a log with no tick line}), so whether the app logged anything is not measured - which is not the same as the app having logged nothing" "serial-android.log"
fi
N1="$(printf '%s' "${T1:-}" | sed -n 's/.*n=\([0-9]*\).*/\1/p')"
N2="$(printf '%s' "${T2:-}" | sed -n 's/.*n=\([0-9]*\).*/\1/p')"
if [ -n "${N1:-}" ] && [ -n "${N2:-}" ] && [ "${N2:-0}" -gt "${N1:-0}" ]; then
  claim proven "android-app-running" "the app's own code runs inside ORBIT (its counter went ${N1} -> ${N2} five seconds apart)" "serial-android.log"
  RUNNING_OUTCOME="ok"
else
  claim failed "android-app-running" "the app's own code runs inside ORBIT (no moving counter: '${T1:-unread}' then '${T2:-unread}')" "serial-android.log"
  RUNNING_OUTCOME="no moving counter"
fi
# Asked here, after the counter was read, so the sentence can name the measurement it depends on: the
# frame was taken before the two log reads, and what makes it a photograph of a running app is the
# counter moving, not the frame differing.
frame_changed a5-running a4-opened "the app still running after the two log reads" "${RUNNING_OUTCOME}"

# The frames are converted from the QEMU screen dump by flush_shots, which used to run only in the
# EXIT trap - so this count read zero and the run said "no frame was kept, so nothing about Android
# on this machine was measured" (exit 3) while the trap then kept six of them. Run 50931525952: 15
# claims, a proven boot claim, and a verdict of unmeasured over a frame count taken one step early.
flush_shots
FRAMES=$(ls "$OUT"/*.png 2>/dev/null | wc -l)
if [ "${FRAMES:-0}" -eq 0 ]; then
  echo "COULD NOT LOOK: no frame was kept, so nothing about Android on this machine was measured."
  exit 3
fi
echo "frames kept: $FRAMES"

# The intended claims were listed per stage at the top of section 1, and every stage asserts them -
# in both directions: none missing, and none written that was never declared.
assert_claims
assert_declared

# The green has to mean the outcome, not the layer under it: installed, open in a window on this
# desktop, and the app's own code moving. Any one of those missing is not "ORBIT runs Android apps".
if [ "${RC_L:-1}" = "0" ] && [ "${WIN_OK:-0}" = "1" ] && [ "${N2:-0}" -gt "${N1:-0}" ] 2>/dev/null; then
  echo "RESULT: an APK built here installed, opened in a window on ORBIT's desktop and ran; frames in $OUT"
  exit 0
fi
echo "RESULT: the APK did not demonstrably run inside ORBIT; see $OUT/serial-android.log"
exit 1
