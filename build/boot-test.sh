#!/bin/bash
# Boot the built ISO in QEMU and prove the ORION desktop renders: real screenshots, checked pixel by pixel.
set -uo pipefail

# THE TYPING VERDICT, SEPARATE FROM THE BOOT THAT PRODUCES IT. Run 51628851517 printed
# "typing-at-boot: characters typed at the desktop land in the shell (0.138 of the screen changed; the page
# received 2 keydown(s) ... view_is_focus=True view_has_focus=False)": the WebView was the focused view and did
# not hold focus, so the keys went somewhere else. The old rule proved this claim whenever the screen changed,
# which is a reading about pixels, not about whether a person could type. The rule now needs both - the screen
# changed AND the page held focus - and it is a function so the reading that failed can be fed to it in the
# self-test instead of waiting for a two-hour boot to reproduce it.
typing_verdict(){ # typing_verdict <same_shot result> <gtk focus text>
  local r="${1:-}" kf="${2:-}"
  case "$r" in
    different*)
      case "$kf" in
        *view_has_focus=False*) printf 'failed:the screen changed but the page did not hold focus, so the keys landed somewhere else (%s)' "$kf" ;;
        *) printf 'proven' ;;
      esac ;;
    *) printf 'failed:the screen did not change' ;;
  esac
}

# THE TYPED CHARACTERS ARE NOT THE PALETTE KEY. Run 52775210203's typing-at-boot row printed "the page received 2
# keydown(s) since the press (:Control :k)" - a count taken at the ctrl+k press, before a character was typed - and then
# reported the screen as unchanged, so the sentence attributed the palette's own two keydowns to the typing. The row had
# no measurement of whether the characters arrived at all. This rule takes the count from the typing window and says
# which of the three worlds it is in: the characters never reached the page, they reached it and changed nothing, or
# they reached it and the screen changed with the page holding focus.
typed_verdict(){ # typed_verdict <keydowns since the typing began> <same_shot result> <gtk focus text>
  local n="${1:-}" r="${2:-}" kf="${3:-}"
  case "$n" in ''|*[!0-9]*) printf 'failed:how many keydowns the typed characters produced was not read'; return ;; esac
  if [ "$n" -eq 0 ]; then
    printf 'failed:no keydown from the typed characters reached the page'
    return
  fi
  case "$r" in
    different*)
      case "$kf" in
        *view_has_focus=False*) printf 'failed:%s keydown(s) from the typed characters reached the page and the screen changed, but the page did not hold focus while they did (%s)' "$n" "$kf" ;;
        *) printf 'proven' ;;
      esac ;;
    *) printf 'failed:%s keydown(s) from the typed characters reached the page and the screen did not change' "$n" ;;
  esac
}

# WHICH SIDE THE BAR PUTS ITS LAUNCHER BUTTON ON, read from the session's own language. The bar mirrors
# with the language, so the button has no single address: this row pressed 1390,34 in every session and
# then wrote, in its own failure sentence, that the button is at 50,34 when the session is English. Run
# 52194079668 read exactly that sentence - "nothing opened (the launcher button at 1390,34 left the
# desktop unchanged - if the session is English the bar mirrors and the button is at 50,34)" - so the row
# was red for a reason the test already knew and did not act on. A language the boot log does not name is
# not a side and not a guess: the row is unmeasured, because a click on the wrong side lands on whatever
# the mirror put there and would read as a product failure that never happened.
lbtn_side(){ # lbtn_side <serial log> -> rtl | ltr, or nothing when the log does not name the language
  local log="${1:-}" lang=""
  [ -n "$log" ] && [ -f "$log" ] || return 1
  lang="$(grep -ao 'ORION_SHELL seed .*lang=[A-Za-z_-]*' "$log" 2>/dev/null | tail -1 | sed 's/.*lang=//')"
  [ -n "$lang" ] || return 1
  case "${lang%%[-_]*}" in ar|he|fa|ur|yi) printf 'rtl' ;; *) printf 'ltr' ;; esac
}

# The self-test runs the claim rules against readings, not against a machine. It is the only way a boot
# claim can be proved to fail without spending a boot: the reading that failed on 24 December is a fixture.
if [ "${1:-}" = "--self-test" ]; then
  rc=0
  got="$(typing_verdict different 'view_is_focus=True view_has_focus=False')"
  case "$got" in
    failed:*view_has_focus=False*) echo "PASS self-test: a changed screen with the page not holding focus is a failed typing claim, and it names the focus reading" ;;
    *) echo "SELF-TEST FAIL: a changed screen with view_has_focus=False gave '$got'"; rc=1 ;;
  esac
  got="$(typing_verdict different 'view_is_focus=True view_has_focus=True')"
  [ "$got" = proven ] && echo "PASS self-test: a changed screen with the page holding focus is proven" || { echo "SELF-TEST FAIL: a changed screen with focus gave '$got'"; rc=1; }
  got="$(typing_verdict same 'view_is_focus=True view_has_focus=True')"
  case "$got" in
    failed:the\ screen\ did\ not\ change) echo "PASS self-test: an unchanged screen is a failed typing claim even with focus" ;;
    *) echo "SELF-TEST FAIL: an unchanged screen gave '$got'"; rc=1 ;;
  esac
  got="$(typed_verdict 0 same 'view_is_focus=True view_has_focus=True')"
  case "$got" in
    failed:*no\ keydown\ from\ the\ typed\ characters*) echo "PASS self-test: a typing row whose characters produced no keydown says so, instead of blaming the screen" ;;
    *) echo "FAIL self-test: zero typed keydowns gave '$got'"; rc=1 ;;
  esac
  got="$(typed_verdict 5 same 'view_is_focus=True view_has_focus=True')"
  case "$got" in
    failed:*5\ keydown\(s\)\ from\ the\ typed\ characters\ reached\ the\ page\ and\ the\ screen\ did\ not\ change*) echo "PASS self-test: characters that reached the page and changed nothing are a failed claim, and it names the count" ;;
    *) echo "FAIL self-test: five typed keydowns with an unchanged screen gave '$got'"; rc=1 ;;
  esac
  got="$(typed_verdict 5 different 'view_is_focus=True view_has_focus=True')"
  case "$got" in
    proven) echo "PASS self-test: characters that reached the page and changed the screen with focus held are proven" ;;
    *) echo "FAIL self-test: five typed keydowns, a changed screen and held focus gave '$got'"; rc=1 ;;
  esac
  got="$(typed_verdict '' same '')"
  case "$got" in
    failed:*was\ not\ read*) echo "PASS self-test: an unread count is reported as unread, never as a product failure" ;;
    *) echo "FAIL self-test: an empty count gave '$got'"; rc=1 ;;
  esac
  # The launcher button's side, on fixtures: the reading that failed on 52194079668 was a session pressed
  # at the right-hand address, and the rule has to answer for a language it knows, a language with a
  # region, a log with two boots in it, and a log that names none.
  t="$(mktemp)"
  printf 'ORION_SHELL seed host=h disk=vda 27GB user=orion lang=ar programs=40\n' > "$t"
  [ "$(lbtn_side "$t")" = rtl ] && echo "PASS self-test: an Arabic session puts the launcher button on the right" || { echo "SELF-TEST FAIL: lang=ar gave '$(lbtn_side "$t")'"; rc=1; }
  printf 'ORION_SHELL seed host=h disk=vda 27GB user=orion lang=en programs=40\n' > "$t"
  [ "$(lbtn_side "$t")" = ltr ] && echo "PASS self-test: an English session puts it on the left" || { echo "SELF-TEST FAIL: lang=en gave '$(lbtn_side "$t")'"; rc=1; }
  printf 'ORION_SHELL seed host=h disk=vda 27GB user=orion lang=en_GB programs=40\n' > "$t"
  [ "$(lbtn_side "$t")" = ltr ] && echo "PASS self-test: a language with a region reads by its language" || { echo "SELF-TEST FAIL: lang=en_GB gave '$(lbtn_side "$t")'"; rc=1; }
  printf 'ORION_SHELL seed host=h disk=vda 27GB user=orion lang=ar programs=40\nORION_SHELL seed host=h disk=vda 27GB user=orion lang=fr programs=40\n' > "$t"
  [ "$(lbtn_side "$t")" = ltr ] && echo "PASS self-test: the last seed line is the one that counts" || { echo "SELF-TEST FAIL: two seed lines gave '$(lbtn_side "$t")'"; rc=1; }
  printf 'boot: nothing about a session here\n' > "$t"
  got="$(lbtn_side "$t")"
  [ -z "$got" ] && echo "PASS self-test: a log that names no language is not a side, so the row is unmeasured rather than red" || { echo "SELF-TEST FAIL: a log with no language gave '$got'"; rc=1; }
  rm -f "$t"
  # THE REFUSAL ITSELF, PLANTED. A script that exits 3 or 4 is filed by the verdict as a failure unless it
  # leaves a marker naming the step and carrying its sentence, so the marker is what this self-test proves -
  # through the same function every refusal site above calls, not a copy of it.
  . "$(cd "$(dirname "$0")" && pwd)/../tools/ci/refuse.sh"
  t="$(mktemp -d)"
  ( RUNNER_TEMP="$t" ORION_STEP_NAME="Boot the ISO in QEMU and capture screenshots" orion_refuse "SELF-TEST: planted refusal" 4 ) >/dev/null 2>&1
  rc4=$?
  [ "$rc4" = "4" ] && echo "PASS self-test: a planted refusal keeps the site's own exit code (4, could not measure)" || { echo "SELF-TEST FAIL: a planted refusal exited $rc4, not 4"; rc=1; }
  marker="$t/could-not-run/boot-the-iso-in-qemu-and-capture-screenshots.json"
  if [ -f "$marker" ] && grep -q '"step": "Boot the ISO in QEMU and capture screenshots"' "$marker" && grep -q '"exit": 4' "$marker"; then
    echo "PASS self-test: the planted refusal wrote a marker naming this step and its code, so the verdict files it as could-not-measure"
  else
    echo "SELF-TEST FAIL: the planted refusal left no marker naming this step ($marker)"; rc=1
  fi
  rm -rf "$t"
  exit $rc
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
# What this step is doing, in the two places a person can see it while the step runs: the file the
# silence watchdog reads, and the heartbeat branch. See tools/ci/phase.sh for why the log is not enough.
. "$HERE/../tools/ci/phase.sh"
orion_phase_start
. "$HERE/lib/boot-verdict.sh"
# A REFUSAL IS NOT A FINDING, AND THE API CANNOT TELL THEM APART: exit 3 and exit 4 are both "failure".
# Every refusal site below calls orion_refuse, which files the sentence it prints against the step name
# the workflow gave this script, so proof/iso-last-run.json says could-not-measure instead of failed.
. "$HERE/../tools/ci/refuse.sh"
ISO="${1:-$HERE/../output/$(sh "$HERE/iso-name.sh")}"
OUT="${2:-$HERE/../screenshots}"
WAIT_SECONDS="${WAIT_SECONDS:-900}"
mkdir -p "$OUT" /tmp/shots
rm -f /tmp/serial.log /tmp/qmon /tmp/ser.sock
: > /tmp/serial.log

KVM="-accel tcg"
if python3 "$HERE/kvm-ready.py"; then KVM="-accel kvm -cpu host"; fi

# How long a wait for the desktop may take is a fact about the accelerator, not a taste.
# The desktop proof on 18 Dec measured ORION_DESKTOP_READY at 212-269 s under TCG and well
# under 100 s under KVM, so one 300 s budget is a budget for the fast path. This step
# reported "waited 300s for ORION_DESKTOP_READY (not seen)" on a machine that did draw the
# desktop, which reads as a product failure and is not one.
DESK_READY_WAIT=300
SELFTEST_WAIT=300
case "$KVM" in
  *tcg*) DESK_READY_WAIT=900; SELFTEST_WAIT=900 ;;
esac
echo "booting $ISO (accelerator flags: $KVM)"
# The machine has no network card unless a caller asks for one. That is right for most of this
# test - the apps must come from the image - but it makes one row unmeasurable rather than red:
# the update feed is a request to the internet, and a machine with no card cannot make it. Run
# 50470544643's upd-feed row read "HTTP 000000; no body", which is what curl says when there is
# no interface at all. ORION_NIC=1 boots the same image with a card so that row can be measured,
# and the row itself now says "unmeasured" when the machine has no interface instead of calling
# it a defect in the feed.
NICARG="-nic none"
[ "${ORION_NIC:-0}" = "1" ] && NICARG="-nic user,model=e1000"
echo "network card: ${NICARG}"

qemu-system-x86_64 $KVM -m 2048 -smp 2 -machine q35 \
  -cdrom "$ISO" -boot d -vga std -display none \
  -monitor unix:/tmp/qmon,server,nowait \
  -chardev "socket,id=ser0,path=/tmp/ser.sock,server=on,wait=off,logfile=/tmp/serial.log" \
  -serial chardev:ser0 -no-reboot \
  -audiodev none,id=snd0 -device intel-hda -device hda-duplex,audiodev=snd0 \
  $NICARG &   # network OFF by default: the apps must come from the image

QPID=$!
cleanup(){
  local status=$? guest verdict summary
  guest="$(orion_boot_guest_verdict /tmp/serial.log)"
  verdict="$(orion_boot_driver_verdict "$status" "$guest")"
  # One line that answers "what failed" without opening four artifact files. The claim names
  # are already collected in FAILED; the aggregate result alone left a reader to guess.
  # THE COUNT IS NOT THE LIST. A count of nine unproven rows with seven of them unnamed is the same as no count:
  # the reader knows something is unproved and cannot go and look. The names go on the same line as the failures,
  # so one line answers "what failed" and "what was never proved" without opening an artifact.
  summary="ORION_BOOT_DRIVER result=$verdict guest=$guest exit=$status failed=${FAILED[*]:-none} failed_why=${FAILED_WHY[*]:-none} unproven=$UNMEASURED unproven_names=${UNPROVEN[*]:-none}"
  printf '%s\n' "$summary" | tee "$OUT/boot-verdict.log"
  orion_phase "$summary"
  stages_summary
  guest_postmortem
  kill "$QPID" 2>/dev/null || true
}
trap cleanup EXIT

# Every frame carries the shell's own word about the keyboard at the moment it was taken.
# Run 51121525607 shot twenty consecutive black frames at a desktop whose window state nothing
# recorded, and its log could not say which of three things had happened: the page stopped
# painting, the window lost the keyboard, or the capture returned nothing. Three different fixes,
# one undifferentiated red. The shell answers `focus` on its control fifo without touching the
# page, so this reading still arrives when the page is the thing that died - which is exactly the
# case the reading is for. Until the desktop announces itself there is no shell to ask, and the
# boot-menu frames are taken on a countdown, so nothing is asked before ORION_DESKTOP_READY.
framefocus(){ # frame path -> <frame>.focus beside it, and one line in the log
  local f="${1%.ppm}" line
  grep -qa 'ORION_DESKTOP_READY' /tmp/serial.log 2>/dev/null || return 0
  ser --send "printf 'focus\n' > /tmp/orion-shell.fifo" --timeout 8 >/dev/null 2>&1 || true
  sleep 0.6
  line="$(grep -a 'ORION_FOCUS fifo:focus' /tmp/serial.log 2>/dev/null | tail -1)"
  [ -n "$line" ] || line="ORION_FOCUS fifo:focus missing (the shell did not answer, so the keyboard state at this frame is unknown)"
  printf '%s\n' "$line" > "$f.focus" 2>/dev/null || true
  # stderr, not stdout. This is a log line, and noisefloor() is read with "$(...)", so a frame
  # line on stdout became the noise floor itself: in run 51564270193 same_shot() was handed
  # "frame p5-noise-small-a ORION_FOCUS fifo:focus ..." and raised ValueError at line 6, which
  # ended a boot that had worked as a failed run. A log line must not be able to become a value.
  echo "frame $(basename "$f") $line" >&2
}
shot(){ python3 "$HERE/qmon-shot.py" /tmp/qmon "$1" >/dev/null 2>&1 || true; framefocus "$1"; }
# The frames are .ppm in /tmp/shots; the artefact uploads $OUT/*.png. That conversion used to run
# only near the end of this script, so any step that exited early took its frames with it - run
# 48997371410 fail-fasted with the desktop photographed and the artefact carried no desktop frame
# at all, which is the one thing a person asks for. Everything that exits early calls this first.
flush_shots(){
  python3 - "$OUT" <<'PYF'
import glob, os, sys
from PIL import Image
out = sys.argv[1]
for ppm in sorted(glob.glob('/tmp/shots/*.ppm')):
    name = os.path.basename(ppm)[:-4] + '.png'
    try:
        im = Image.open(ppm).convert('RGB')
    except Exception as exc:
        print('cannot read %s: %s' % (ppm, exc)); continue
    im.save(os.path.join(out, name))
    px = list(im.resize((200, 120)).getdata())
    lit = sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
    # The keyboard state at the moment of the frame travels with it, so a black frame reads as
    # "no focus / no repaint" or "capture returned nothing" instead of one undifferentiated red.
    side = os.path.join('/tmp/shots', name[:-4] + '.focus')
    focus = 'focus=unrecorded'
    if os.path.exists(side):
        try:
            focus = open(side).read().strip().replace('ORION_FOCUS fifo:focus ', 'focus=') or 'focus=empty'
        except Exception as exc:
            focus = 'focus=unreadable(%s)' % exc
    print('%-18s %s lit=%.2f distinct_colors=%d %s' % (name, im.size, lit, len(set(px)), focus))
PYF
}
# A command typed into a console that is still printing is a command the shell may never
# see. The switch drop below was sent at 320s into a boot whose desktop was still being
# painted, and the probe sat 91 seconds and got nothing back.
wait_quiet(){
  local last=-1 stable=0 i sz
  for i in $(seq 1 45); do
    sz=$(wc -c < /tmp/serial.log 2>/dev/null || echo 0)
    if [ "$sz" = "$last" ]; then stable=$((stable + 1)); else stable=0; last=$sz; fi
    [ "$stable" -ge 3 ] && return 0
    sleep 1
  done
  return 1
}
FAILED=()
CANNOT_RUN=()
# The failure NAMES answer "which row", not "what it measured". Run 51913154277's boot verdict
# read "failed=palette-at-boot palette-big launcher-btn-big" and the reading behind each one - the
# delta the claim had in its hand - was printed to the step log and nowhere a reader could get it:
# the step log of a cancelled run is not retrievable, and the verdict file carries names only. The
# claim's own sentence travels with the name now, so the next run answers the question instead of
# raising it. Bounded, because this is one line.
FAILED_WHY=()
# ---- what this run was supposed to measure, and what it actually did ----
# Run 48593658394 ended at 1375s with a failure list naming one row, and five rows it never
# reached were not mentioned anywhere at all: a test that stops halfway read exactly like a test
# that finished. This is the plan, in the order the rows are claimed, and the summary printed at
# exit compares it against what came out. A row that is claimed but not in the plan says so, so a
# stale plan cannot silently stop watching something.
PLAN=( shell-pin live-console live-no-disk live-overlay live-writable live-installer live-shutdown-schedule
       menu-photographed harness-switch perf-js languages window-floor menu-first menu-second
       focus-at-boot palette-at-boot typing-at-boot
       dock-1440x900 dock-inside-big palette-big launcher-btn-big shell-command shell-command-refused
       dock-1440x640 dock-inside-small palette-small launcher-btn-small
       light-desktop desktop-clock updates-fire upd-feed programs-wine programs-deb-open programs-deb-install
       stages-summary )
PLANNED=${#PLAN[@]}
EMITTED=(); MEASURED=0; UNMEASURED=0; UNPROVEN=(); LAST_ROW="none"; MACHINE_LOST_AFTER=""
# THE CLAIMS GO ON THE BRANCH, NOT ONLY INTO THE JOB LOG. Measured 2026-12-30, run 52645634462: the boot
# step that carries palette-at-boot, perf-live, perf-panel-nodata and window-floor failed after 33 minutes,
# and every one of those sentences existed only inside the job log and the step-words artifact. The log is
# not readable without a token and the artifact was unreadable for an hour because the public proxy that
# serves it was down, so a red step hid what it had measured until someone else's server came back. The
# rows have travelled on heartbeat/iso all night through the same push; the claims are the same kind of
# text, so they travel beside them, in their own file, readable the moment they are written.
BOOT_CLAIMS_FILE="${ORION_BOOT_CLAIMS:-${RUNNER_TEMP:-/tmp}/orion-boot-claims.txt}"
: > "$BOOT_CLAIMS_FILE" 2>/dev/null || true
boot_claims_push(){
  # Best effort, like the beat: a missing token or a refused push leaves the log as the record and
  # never fails a measurement.
  [ -n "${ORION_HEARTBEAT:-}" ] || return 0
  [ -s "$BOOT_CLAIMS_FILE" ] || return 0
  ORION_ROWS_PATH="${ORION_BOOT_CLAIMS_PATH:-heartbeat/iso-claims.txt}" \
    bash "$HERE/../tools/ci/heartbeat-push.sh" \
      --phase "boot test: ${LAST_ROW:-starting}" --stage boot --elapsed "${SECONDS:-0}" \
      --rows-file "$BOOT_CLAIMS_FILE" >/dev/null 2>&1 || true
}
claim(){
  local stage="$1" what="$2" artifact="$3" state="$4" in_plan=0 p
  for p in "${PLAN[@]}"; do [ "$p" = "$stage" ] && in_plan=1; done
  [ "$in_plan" = 1 ] || echo "PLAN STALE: $stage is claimed but is not in PLAN, so the summary cannot account for it" >&9
  EMITTED+=("$stage"); LAST_ROW="$stage"
  case "$state" in
    proven) echo "CLAIM proven    $stage: $what${artifact:+ [$artifact]}"; MEASURED=$((MEASURED + 1)) ;;
    # A measurement the world refused to give is neither a pass nor a product failure. It is its
    # own state, it counts as unmeasured, and it names what stopped it: run 51121525607 had the
    # update host answer HTTP 429 and the row could only have been written as a red that blamed
    # the image for the runner's egress.
    could-not-measure) echo "CLAIM could-not-measure $stage: $what${artifact:+ [$artifact]}"; UNMEASURED=$((UNMEASURED + 1)); UNPROVEN+=("$stage") ;;
    # A MACHINE THAT COULD NOT RUN THE ROW IS NOT A HARNESS THAT COULD NOT READ IT. "There is no X
    # server on :0" is a fact about the image; "the probe answered something unreadable" is a fact
    # about the harness. Both are unmeasured, both are named, and until 2026-12-31 they were the same
    # word - so anything that grouped or gated on states treated them as one thing, and a reader had
    # to parse a sentence to tell them apart. It counts as unmeasured, it is listed by name in the
    # summary, and it is never a pass.
    could-not-run) echo "CLAIM could-not-run $stage: $what${artifact:+ [$artifact]}"; UNMEASURED=$((UNMEASURED + 1)); UNPROVEN+=("$stage"); CANNOT_RUN+=("$stage") ;;
    failed) echo "CLAIM failed    $stage: $what${artifact:+ [$artifact]}"; FAILED+=("$stage"); FAILED_WHY+=("$stage: $(printf '%s' "$what" | tr '\n' ' ' | cut -c1-240)"); MEASURED=$((MEASURED + 1)) ;;
    limit)  echo "CLAIM limited   $stage: $what${artifact:+ [$artifact]}"; MEASURED=$((MEASURED + 1)) ;;
    unproven) echo "CLAIM unproven  $stage: $what${artifact:+ [$artifact]}"; UNMEASURED=$((UNMEASURED + 1)); UNPROVEN+=("$stage") ;;
    # A STATE NOBODY DEFINED IS A ROW THAT WAS NEVER WRITTEN CORRECTLY. This used to fall through to
    # unproven, so a typo read as an honest could-not-measure for ever. It is a failure now, and it
    # says which word it did not know.
    *) echo "CLAIM REFUSED   $stage: the state '${state}' is not one this harness knows, so the row is not recorded as measured: $what"; MEASURED=$((MEASURED + 1)); FAILED+=("$stage"); FAILED_WHY+=("$stage: unknown state '${state}'") ;;
  esac
  # The row, in the shape the install rows already use, so a reader of the branch gets the sentence
  # and not only the step's conclusion.
  printf '%s|%s|%s|%s\n' "$stage" "$(printf '%s' "$what" | tr '\n' ' ')" "${artifact:--}" "$state" \
    >> "$BOOT_CLAIMS_FILE" 2>/dev/null || true
  boot_claims_push
}
# One line, printed to the log and to the run's step summary, which is the part of a run page a
# person sees first. It answers "did this run measure what it set out to measure", which nothing
# on the page answered before.
stages_summary(){
  [ "${SUMMARY_DONE:-0}" = 1 ] && return 0
  SUMMARY_DONE=1
  # A row of its own, so the one line this run's honesty depends on is in the table a person
  # reads, not only in the log above it. If the trap never runs (the runner is killed), the row
  # is absent and the run cannot read as complete.
  claim "stages-summary" "this run printed its planned/measured/unmeasured line, so a short test cannot read as a complete one" "-" "proven"
  local missing=() p e found
  for p in "${PLAN[@]}"; do
    found=0
    for e in "${EMITTED[@]:-}"; do [ "$e" = "$p" ] && found=1; done
    [ "$found" = 1 ] || missing+=("$p")
  done
  local line="STAGES planned=${PLANNED} emitted=${#EMITTED[@]} measured=${MEASURED} unmeasured=${UNMEASURED} could-not-run=${#CANNOT_RUN[@]} never-ran=${#missing[@]}"
  [ "${#missing[@]}" -gt 0 ] && line="$line (first never reached: ${missing[0]})"
  [ -n "${MACHINE_LOST_AFTER:-}" ] && line="$line; the machine stopped answering after ${MACHINE_LOST_AFTER} at ${SECONDS}s"
  echo "$line"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "**${line}**" >> "$GITHUB_STEP_SUMMARY"
  return 0
}
# ---- which shell is this image carrying, and is it the one the site serves? ----
# Run 51121525607 measured orion-web-v767 while the site served v821: fifty-four builds of drift
# inside a branch's frozen copy, admitted on one NOTE line in the build log and nowhere in this
# table. Every frame below is a measurement of the shell in the image, so the table has to say
# which shell that is before it says anything else. The stamps come from the image's own
# index.html, and the live tip from the SHELL-BUILD.txt the build wrote next to the ISO.
# A shell that is behind is not a failure of this test - it is the bound on every row in it, so
# the row is a limit and it names both stamps, the gap and the permission it was built under.
shellpin(){
  local idx="$HERE/live/includes.chroot/usr/share/orion/shell/index.html" rec="$HERE/../output/SHELL-BUILD.txt"
  local stamp build live behind
  stamp="$(grep -o 'content="orion-web-v[0-9]*"' "$idx" 2>/dev/null | head -1 | grep -o 'orion-web-v[0-9]*')"
  build="$(grep -o 'content="[0-9a-f]\{12\}"' "$idx" 2>/dev/null | head -1 | grep -o '[0-9a-f]\{12\}')"
  live="$(awk '$1 == "live_tip_at_build" {print $2}' "$rec" 2>/dev/null | head -1)"
  behind="$(awk '$1 == "builds_behind_live" {print $2}' "$rec" 2>/dev/null | head -1)"
  if [ -z "${stamp:-}" ]; then
    claim "shell-pin" "which shell this image carries (the image has no shell index.html with a stamp, so nothing below is known to be a measurement of any particular shell)" "-" "could-not-measure"
    return 0
  fi
  case "${live:-}" in
    orion-web-v[0-9]*)
      if [ "$live" = "$stamp" ]; then
        claim "shell-pin" "this image carries the deployed shell: ${stamp} (build ${build:-unrecorded}), which is what the site serves, so the rows below measure today's system" "-" "proven"
      else
        claim "shell-pin" "this image carries ${stamp} (build ${build:-unrecorded}); the site serves ${live}${behind:+ - ${behind} builds apart -} and this build was allowed to be behind (allow_behind / ORION_ALLOW_STALE_SHELL=1): being behind bounds this table rather than describing the product, so every row below measures ${stamp} and not today's system" "-" "limit"
      fi ;;
    *)
      claim "shell-pin" "this image carries ${stamp} (build ${build:-unrecorded}); the deployed shell was not read when it was built (${live:-no record}), so how far behind it is cannot be said from here" "-" "could-not-measure" ;;
  esac
}
shellpin

# What the guest was doing when this run ended: still there, or gone?
# Three runs have ended this step at a length that cannot tell the two apart (run 145 at 24
# minutes, run 150 at 30, against a 75-minute step timeout and no wall-clock cap in this
# script), and the exit code only says whether the harness could not measure (4) or the product
# failed (1). Those need opposite fixes: a machine that died inside needs the reason, a harness
# that gave up on a live machine needs the harness fixed. So record the state of the machine
# itself, in the run's own log, at the moment it ends.
# The memory line is here because it is the difference between this test and the two that do
# reach a desktop on the same ISO: install-test.sh and update-test.sh boot it with 3 GB, this
# one with 2 GB, and a guest that ran out of memory is a live possibility rather than a figure
# of speech. The serial log is copied into the screenshots directory because every row above
# cites it as its artifact and the run has never uploaded it, so the evidence those rows point
# at did not exist for anyone reading the run afterwards.
guest_postmortem(){
  local alive="gone" cause
  kill -0 "$QPID" 2>/dev/null && alive="alive"
  echo "POSTMORTEM qemu=${alive} at=${SECONDS}s serial_bytes=$(wc -c < /tmp/serial.log 2>/dev/null || echo 0)"
  cause="$(grep -a -m5 -E 'Out of memory|oom-kill|Killed process|Kernel panic|not syncing|soft lockup|watchdog: BUG' /tmp/serial.log 2>/dev/null | tr '\n' '|')"
  if [ -n "$cause" ]; then
    echo "POSTMORTEM the guest's own console names a cause: $cause"
  else
    echo "POSTMORTEM the guest's own console names no OOM, no panic and no lockup, so nothing inside the guest reported why this ended"
  fi
  echo "--- last 40 lines of the guest console ---"
  tail -40 /tmp/serial.log 2>/dev/null || true
  # Under the name the rows above cite. Thirty-five of them name "serial.log" as their
  # artifact, and a log uploaded as boot-serial.log would leave every one of them
  # pointing at a file the artifact does not contain - the same defect this copy
  # exists to fix, one word smaller.
  cp -f /tmp/serial.log "$OUT/serial.log" 2>/dev/null || true
}
exec 9>&1
# A LIVENESS SIGNAL THAT GOES QUIET EXACTLY WHEN THE WORK IS LONGEST IS NOT A LIVENESS SIGNAL. Measured
# 2026-12-28 on run 52227991756: the heartbeat branch stood still from 05:59:32Z, when this script said
# "programs: can a person install and run something", until 06:36:19Z when the install phase began - 37
# minutes across a stretch of this test that has no notes in it. From outside that is indistinguishable from a
# wedge, and the run was cancelled as dead one minute after it started installing for real.
#
# So this test beats the way the install test does: a line a minute whatever it is doing, carrying the phase it
# last named and the elapsed seconds, on top of a beat at every note. Best effort by construction - a missing
# token or a refused push is not this test's failure - and the beater is killed with the script.
BOOT_LAST_NOTE="starting"
BOOT_BEAT_SECONDS=${ORION_BEAT_SECONDS:-60}
boot_beat(){
  [ -n "${GITHUB_REPOSITORY:-}" ] || return 0
  [ -n "${GH_TOKEN:-${GITHUB_TOKEN:-}}" ] || return 0
  bash "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/tools/ci/heartbeat-push.sh" \
    --phase "boot test: ${BOOT_LAST_NOTE} (${SECONDS}s elapsed)" \
    --stage boot --elapsed "$SECONDS" >/dev/null 2>&1 || true
}
(
  while :; do
    sleep "$BOOT_BEAT_SECONDS"
    boot_beat
  done
) &
BOOT_BEATER=$!
# THE TRAP THAT WAS ALREADY THERE IS NOT REPLACED. cleanup() runs on EXIT from line 138, so this one calls it
# too: a second trap on the same signal replaces the first, and the first is what removes the temporary disks.
trap 'kill "$BOOT_BEATER" 2>/dev/null; cleanup' EXIT INT TERM
# Six section headers were written with note() and note() did not exist in this script,
# so every one of them printed "note: command not found" and the record has no sections
# (run 886f7ee, line 473). Same shape as the install test's: a line you can find.
note(){ echo "PHASE at=${SECONDS}s :: $*" >&9; orion_phase "$*" >&9; BOOT_LAST_NOTE="$*"; boot_beat; }
# Every guest probe goes through here, so a stall names itself: the probe, how long it
# waited, what it was waiting for and whether it timed out. The line is written to the
# real stdout (fd 9) because most callers throw the probe's own output away.
DEAD_PROBES=0
ser(){
  local t0=$SECONDS what="$*" wait_for="" prev="" a
  for a in "$@"; do [ "$prev" = "--wait" ] && wait_for="$a"; prev="$a"; done
  # Before and after every probe, flushed to the real stdout: when the console goes
  # away, the last TRACE with no PROBE under it names the exact command that was being
  # sent at that second. Re-running the whole image to rediscover the same wall costs
  # twenty minutes and tells you nothing the pair would not have told you.
  echo "TRACE at=${SECONDS}s sending: $(printf '%s' "$what" | tr -d '\n' | cut -c1-110)" >&9
  python3 "$HERE/serial-run.py" /tmp/ser.sock /tmp/serial.log "$@"
  local rc=$?
  echo "PROBE at=${SECONDS}s took=$((SECONDS - t0))s rc=$rc waiting_for='${wait_for:-nothing}' cmd='$(printf '%s' "$what" | tr -d '\n' | cut -c1-110)'" >&9
  # rc 2 is serial-run.py saying it could not connect at all. One is a hiccup; three in a
  # row means the guest's console is gone, and every probe after that is sixty seconds of
  # timeout that ends in "the shell painted a desktop but its live test did not pass" -
  # which reads as a product failure and is a dead machine. Run 886f7ee spent about a
  # thousand seconds that way and then blamed the shell for not answering a console that
  # was not there.
  if [ "$rc" = 2 ] && ! kill -0 "$QPID" 2>/dev/null; then
    # The socket refusing a connection and the machine being gone are two different
    # facts, and the second one explains the first. -no-reboot means a guest that
    # reboots ends the VM, so this is also how a live session that shuts itself down
    # would appear: not as a shell that failed, as a machine that is not there.
    wait "$QPID" 2>/dev/null; local qrc=$?
    echo "ERROR: the virtual machine exited at ${SECONDS}s (QEMU is gone, status ${qrc}; with -no-reboot a guest reboot ends it). The console cannot answer because there is no machine to answer." >&9
    echo "--- the last 25 lines of the console before it went ---" >&9
    tail -25 /tmp/serial.log 2>/dev/null >&9
    MACHINE_LOST_AFTER="$LAST_ROW"
    orion_refuse "NOT MEASURED: the machine exited at ${SECONDS}s (QEMU is gone, status ${qrc}), so every stage after this one was not measured" 4
  fi
  if [ "$rc" = 2 ]; then
    DEAD_PROBES=$((DEAD_PROBES + 1))
    if [ "$DEAD_PROBES" -ge 3 ]; then
      echo "ERROR: the guest's serial console stopped answering at ${SECONDS}s: three probes in a row could not connect to /tmp/ser.sock. Nothing after this point was measured, and the rows below say so instead of reading as product failures." >&9
      # Deliberately not a claim. A claim line names a product capability, and a dead
      # console says nothing about the product - it says this run measured nothing. The
      # line below cannot be quoted as a product row.
      MACHINE_LOST_AFTER="$LAST_ROW"
      echo "ERROR: console lost at ${SECONDS}s; exiting 4 (could not measure) rather than 1 (the product failed)" >&2
      orion_refuse "NOT MEASURED: the console stopped answering at ${SECONDS}s, so every stage after this one was not measured" 4
    fi
  else
    DEAD_PROBES=0
  fi
  return $rc
}
# Run a command on the guest and report its exit status. Three outcomes, and the
# caller can tell all three apart: a number (it ran), or nothing (it never reported
# back, so nothing was measured). It used to wait for a constant marker that its own
# command text contained, so the echo of the command satisfied the wait whether or
# not it ran: run 48417774327 reported "the switch was dropped" two seconds after
# sending it, with nothing executed. The marker is built in the guest now, from a
# nonce that never appears next to it in the text we send, so only a command that
# really ran can print it. serial-run.py refuses the forgeable shape outright.
live(){  # command -> its exit status, or nothing
  local n="n$$$RANDOM" v
  ser --send "ORIONLIVE_N=$n; $* ; echo ORIONLIVE_\${ORIONLIVE_N}_RC=\$?" \
      --wait "ORIONLIVE_${n}_RC=" --timeout "${LIVE_TIMEOUT:-90}" >/dev/null 2>&1
  v="$(grep -a -o "ORIONLIVE_${n}_RC=[0-9]*" /tmp/serial.log 2>/dev/null | tail -1 | cut -d= -f2)"
  [ -n "$v" ] && printf '%s\n' "$v"
  return 0
}
# Ask the guest for one value and read it back. The command prints "<TAG>_${TAG}=value"
# and the wait looks for that tag with the nonce in it, which only exists inside the
# guest: the echo of the command carries "<TAG>_${TAG}=", so it can never satisfy the
# wait. Same reason as live(): a wait the command text contains proves nothing.
ask(){  # tag, guest command (prints <tag>_${TAG}=value) -> the value, or nothing
  local tag="$1"; shift
  local n="n$$$RANDOM" v
  ser --send "ORIONLIVE_N=$n; TAG=\${ORIONLIVE_N}; $*" \
      --wait "${tag}_${n}=" --timeout "${ASK_TIMEOUT:-60}" >/dev/null 2>&1
  # The wait above already proved the marker arrived; reading the log once, immediately,
  # is a race against the hypervisor's flush - the same race that turned a script that had
  # arrived into "never arrived intact" in the install test. Poll the file for a moment
  # instead of once, and never mistake a lagging flush for a guest that said nothing.
  v=""
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    v="$(grep -a -o "${tag}_${n}=.*" /tmp/serial.log 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\r')"
    [ -n "$v" ] && break
    sleep 0.5
  done
  [ -n "$v" ] && printf '%s\n' "$v"
  return 0
}

# A display mode the display is already in is a mode that does not need setting. This is
# hygiene, not a diagnosis: run 51121525607 re-applied 1440x900 at 995s while the display was
# already at 1440x900, and the screen was black before that call, so the re-apply is not what
# made it black. It is still a thing the harness does to the system under test for no reason,
# and a redundant mode set is a redraw the product is asked to survive on a machine a person
# would never hand it.
setmode(){ # WxH -> sets it only when the display is somewhere else, and says which it was
  local want="$1" now
  now="$(ask MODENOW 'printf "MODENOW_${TAG}=%s\n" "$(DISPLAY=:0 xdotool getdisplaygeometry 2>/dev/null | tr " " "x")"')"
  if [ "${now:-}" = "$want" ]; then
    echo "mode: already ${want}, not re-applied"
    return 0
  fi
  ser --send "DISPLAY=:0 xrandr --output ${XR_OUT:-Virtual-1} --mode $want >/dev/null 2>&1 || (DISPLAY=:0 xrandr --newmode m$want \$(cvt ${want%x*} ${want#*x} | sed -n 2p | cut -d' ' -f3-) >/dev/null 2>&1; DISPLAY=:0 xrandr --addmode ${XR_OUT:-Virtual-1} m$want >/dev/null 2>&1; DISPLAY=:0 xrandr --output ${XR_OUT:-Virtual-1} --mode m$want >/dev/null 2>&1)" --timeout 30 >/dev/null 2>&1
  echo "mode: set to ${want} (the display was at ${now:-unread})"
}

# Shoot the boot menu itself while it is on screen. It waits ten seconds now, which
# is long enough to photograph if we start looking immediately instead of sleeping
# through it and photographing the splash that follows.
# Wait for the selection bar itself, not for "a lit screen": the BIOS banner and
# the splash are lit too, and a probe that stops at either one photographs the
# wrong thing and then presses keys at a machine that is already booting. Once the
# bar is on screen an arrow key stops the countdown, so the menu stays up long
# enough to be photographed and read.
m=0; BAR=-1
while [ "$m" -lt 900 ]; do
  shot /tmp/shots/00-menu.ppm
  BAR="$(python3 "$HERE/menu-bar.py" /tmp/shots/00-menu.ppm 2>/dev/null || echo -1)"
  [ "$BAR" -ge 0 ] && break
  kill -0 $QPID 2>/dev/null || break
  m=$((m+1)); sleep 0.15
done
if [ "$BAR" -ge 0 ]; then
  python3 "$HERE/qmon-sendkey.py" /tmp/qmon up >/dev/null 2>&1 || true
  sleep 1
  shot /tmp/shots/00-menu.ppm
  echo "boot menu captured after $m probes, selection bar at y=$BAR"
  claim "menu-photographed" "the boot menu is drawn, is readable, and offers the live session first" "00-menu.png" "proven"
else
  echo "WARNING: the boot menu never appeared; the ISO booted its default entry"
  claim "menu-photographed" "the boot menu is drawn and readable" "00-menu.png" "failed"
fi
# and then boot the preselected entry
python3 "$HERE/qmon-sendkey.py" /tmp/qmon ret >/dev/null 2>&1 || true
sleep 15
shot /tmp/shots/01-splash.ppm

READY=0
elapsed=35
while [ "$elapsed" -lt "$WAIT_SECONDS" ]; do
  if grep -q ORION_DESKTOP_READY /tmp/serial.log 2>/dev/null; then READY=1; break; fi
  if ! kill -0 $QPID 2>/dev/null; then echo "qemu exited early"; break; fi
  sleep 15
  elapsed=$((elapsed + 15))
  if [ $((elapsed % 60)) -lt 15 ]; then
    shot "/tmp/shots/0$((elapsed / 60 + 1))-wait.ppm"
  fi
done
echo "ready marker: $READY after ~${elapsed}s"

# The shell's self-test is off by default, and that default is right: it opens real
# windows (LUCID to read the packaged bytes, a second one for the rollback check), and
# on a person's machine that is a window nobody asked for. But a switch that must be on
# for a check to pass cannot default to off and then be dropped on the quiet: run
# 48417774327 dropped it, the shell said "ORION_SHELL selftest=off", and this step then
# spent 25 minutes waiting for lines the shell was never going to write before failing
# with "the shell painted a desktop but its live test did not pass". The switch is now
# its own row: what was written, where, by which account, whether the file is there,
# and whether the shell turned the harness on - and the waits below are skipped, not
# burned, when it did not.
# The path is the guest's, not this runner's: "$HOME" here is /home/runner, and a row
# that printed it read as if the harness had written the switch into its own home.
SWITCH="/home/orion/.config/orion/selftest"
SWITCH_RC=""

# Which prompt is in front of the harness? Everything below is typed into a shell, and on
# 2026-12-11 it was typed at a login prompt instead: the line appeared after "orion login:"
# in the guest's own log and the shell never saw it, so a row that asked "did the shell
# turn its self-test on" answered no to a question nobody had asked. The prompt is read
# before typing, printed on every run, and the console is logged in when it is at one.
console_prompt(){  # prints shell | login | password | unknown
  # The prompt is the LAST prompt-shaped thing the console printed, wherever it sits in the log.
  # Two wrong readings cost two runs, and each one fixed the other into a new failure:
  #   a window match tested "login: " first, so after the getty arrived a live "orion@orion:~$"
  #   four lines below "orion login: orion (automatic login)" read as a login prompt (48981807891,
  #   the harness typed "orion" into a working shell three times);
  #   a last-line-only match then read 'unknown' when the shell printed its startup lines after
  #   the prompt - "orion@orion:~$ ORION_SHELL seed ..." is one line, and ORION_SHELL selftest=off
  #   is the last line of the log (48997371410, a console with a working shell read as nothing).
  # So every prompt-shaped token is located, and the one that appears latest wins. Escape
  # sequences are stripped first: the shell paints its prompt behind a bracketed-paste escape, so
  # raw bytes show "\033[?2004h" where a person sees "orion@orion:~$ ".
  local clean pos best name pair
  clean="$(tail -c 4000 /tmp/serial.log 2>/dev/null \
           | sed -e 's/\x1b\[[0-9;?]*[a-zA-Z]//g' -e 's/\r//g')"
  best=-1; name=unknown
  for pair in \
      "$(printf '%s' "$clean" | grep -aboE '@orion[^[:cntrl:]]*[$#]' | tail -1 | cut -d: -f1) shell" \
      "$(printf '%s' "$clean" | grep -abo 'Password:' | tail -1 | cut -d: -f1) password" \
      "$(printf '%s' "$clean" | grep -abo 'login:' | tail -1 | cut -d: -f1) login" \
      "$(printf '%s' "$clean" | grep -aboE '[$#] *$' | tail -1 | cut -d: -f1) shell"; do
    set -- $pair
    # A matcher that found nothing leaves its name in $1, and comparing that with -gt is
    # what printed "[: password: integer expression expected" and "[: shell: ..." in run
    # 50229970409. A non-number is not a position, so it is skipped rather than compared.
    case "${1:-}" in ''|*[!0-9]*) continue ;; esac
    if [ "$1" -gt "$best" ]; then best="$1"; name="$2"; fi
  done
  printf '%s\n' "$name"
}

wait_for_prompt(){  # up to N seconds for a console that is still booting
  local limit="${1:-90}" waited=0 p="unknown"
  while [ "$waited" -lt "$limit" ]; do
    p="$(console_prompt)"
    [ "$p" = "shell" ] && { printf 'shell\n'; return 0; }
    sleep 5; waited=$((waited+5))
  done
  printf '%s\n' "$p"
  return 1
}

same_shot(){ # a, b [noise] -> "same <fraction>" or "different <fraction>"
  python3 - "$1" "$2" "${3:-}" <<'SHOTPY'
import sys
from PIL import Image, ImageChops
a = Image.open(sys.argv[1]).convert("RGB"); b = Image.open(sys.argv[2]).convert("RGB")
noise = None
raw = sys.argv[3] if len(sys.argv) > 3 else ""
if raw not in ("", "-"):
    try:
        noise = float(raw)
    except ValueError:
        # A floor that is not a number is a measurement that did not happen, not a comparison
        # that failed. Skip it, say what was skipped, and compare against the default floor -
        # raising here turned a working boot into a failed run in 51564270193.
        print("same_shot: skipped an unreadable noise floor %r - comparing against the default floor"
              % raw[:160], file=sys.stderr)
if a.size != b.size:
    # Two frames of different sizes are not a comparison. Printing "different" here made a size
    # mismatch read as "the screen changed", which is how a launcher probe could pass on two
    # frames it never compared - the fourth instrument tonight with this shape.
    print("uncomparable %s vs %s" % (a.size, b.size)); raise SystemExit
px = list(ImageChops.difference(a, b).getdata())
n = sum(1 for p in px if sum(p) > 24) / float(len(px))
# A still screen is not a still picture. The wallpaper animates, and run 192 passed a launcher
# probe on 0.005 against a 0.004 threshold with nothing open - the difference was the wallpaper's
# own green glow, not a surface. With a measured noise floor the press has to move the screen many
# times more than the wallpaper moves it on its own, and never less than 2% of the frame.
floor = 0.004 if noise is None else max(0.02, 6.0 * noise)
print("%s %.3f" % ("different" if n > floor else "same", n))
SHOTPY
}

# same_shot is defined up here because bash resolves a function only once execution has
# passed its definition: it used to sit below the palette probe that calls it, so the first
# call answered 'same_shot: command not found' and the probe failed on an empty comparison
# (run 50229970409, 'CLAIM failed palette-at-boot').

palette_box_diff(){ # before.ppm after.ppm -> "changed <fraction>" / "same <fraction>"
  # A CARD IS A PANEL IN ONE PLACE, AND THE WALLPAPER MOVES EVERYWHERE. same_shot compares the whole
  # frame against a floor of six times the wallpaper's own two-second delta - on run 52607354668 that
  # measured 2.47%, a floor of 14.8% - while the card this row looks for is 480x430, a fifth of the
  # frame. So only a surface bigger than the wallpaper's noise could ever pass, and the row failed a
  # palette that had opened. This compares the box the card must fill (the page's own geom('card'):
  # min(W-16,480) wide, min(430,0.58H) tall, bottom-centre above the dock) and asks whether a quarter
  # of THAT changed. The wallpaper moves a few per cent of it; a card fills it.
  python3 - "$1" "$2" <<'BOXPY'
import sys
from PIL import Image, ImageChops
a = Image.open(sys.argv[1]).convert("RGB"); b = Image.open(sys.argv[2]).convert("RGB")
if a.size != b.size:
    print("uncomparable %s vs %s" % (a.size, b.size)); raise SystemExit
W, H = a.size
w = min(W - 16, 480); h = min(430, int(round(H * 0.58)))
left = max(0, W // 2 - w // 2); right = min(W, left + w)
bottom = H - (84 + 14); top = max(0, bottom - h)
if right - left < 40 or bottom - top < 40:
    print("uncomparable box %dx%d on a %dx%d frame" % (right - left, bottom - top, W, H)); raise SystemExit
pa = a.crop((left, top, right, bottom)); pb = b.crop((left, top, right, bottom))
px = list(ImageChops.difference(pa, pb).getdata())
n = sum(1 for q in px if sum(q) > 24) / float(len(px))
print("%s %.3f" % ("changed" if n >= 0.25 else "same", n))
BOXPY
}

palette_verdict(){ # before.ppm first.ppm second.ppm-or-- page-opened(0/1) -> "<state> <frame 1|2>: <why>"
  # THE WHOLE DECISION, IN ONE PLACE, SO A TEST CAN DRIVE IT WITHOUT A GUEST. The old row judged one
  # frame 3 s after the press with the whole-frame rule and nothing else, so a palette that opened
  # slowly read as a palette that never opened. This asks the page first (did the handler run), then
  # the card's own box on the first frame, then on the second frame the row takes before deciding.
  local before="$1" first="$2" second="$3" opened="${4:-0}" rb1 rb2 why
  rb1="$(palette_box_diff "$before" "$first")"
  case "$rb1" in
    changed*) printf 'proven 1: the card'"'"'s box changed by %s on the first frame
' "${rb1#* }"; return 0 ;;
    uncomparable*) printf 'unproven 1: %s
' "$rb1"; return 0 ;;
  esac
  if [ "${opened:-0}" != "1" ]; then
    printf 'failed 1: the page never ran its palette handler, and the card'"'"'s box did not change (%s)
' "${rb1#* }"; return 0
  fi
  if [ -n "${second:-}" ] && [ "${second:-}" != "-" ] && [ -s "$second" ]; then
    rb2="$(palette_box_diff "$before" "$second")"
    case "$rb2" in
      changed*) printf 'proven 2: the card'"'"'s box was the wallpaper on the first frame (%s) and changed by %s on the second, so the card painted after the first shot
' "${rb1#* }" "${rb2#* }"; return 0 ;;
      uncomparable*) printf 'unproven 2: %s
' "$rb2"; return 0 ;;
      *) why="${rb2#* }" ;;
    esac
  else
    why="${rb1#* }"
  fi
  printf 'failed 1: the page ran its palette handler and neither frame shows the card (the box moved %s, which is the wallpaper)
' "$why"
}

ensure_shell(){
  local p i waited=0
  # The desktop has to be up before there is a shell to type into. Run 48810324273 asked at
  # 17:35 and the guest's console was still at "Begin: Running /scripts/init-premount" - the
  # machine was in its initramfs, so no matcher could have found a prompt and 'unknown' was
  # the honest answer to the wrong question. The shell announces ORION_DESKTOP_READY when the
  # desktop is drawn; that line is the gate, and it costs nothing when it is already there.
  while [ "$waited" -lt "$DESK_READY_WAIT" ] && ! grep -qa 'ORION_DESKTOP_READY' /tmp/serial.log 2>/dev/null; do
    sleep 5; waited=$((waited+5))
    kill -0 $QPID 2>/dev/null || break
  done
  DESK_WAIT="$waited"
  echo "console: waited ${waited}s of ${DESK_READY_WAIT}s for ORION_DESKTOP_READY ($(grep -qa 'ORION_DESKTOP_READY' /tmp/serial.log 2>/dev/null && echo seen || echo not seen))"
  # A console that is still booting says nothing useful, so give it up to ninety seconds to
  # reach a prompt before deciding: three five-second looks was how a machine mid-boot was
  # read as 'unknown' and then typed into anyway.
  p="$(wait_for_prompt 90)"
  echo "console: after waiting up to 90s the prompt is '${p}'"
  for i in 1 2 3; do
    p="$(console_prompt)"
    echo "console: the prompt in front of the harness is '${p}' (attempt ${i})"
    case "$p" in
      shell) CONSOLE_STATE="shell"; return 0 ;;
      login)
        CONSOLE_STATE="login"
        ser --send "orion" --wait "Password:" --timeout 30 >/dev/null 2>&1 || true
        ser --send "orion" --wait "$ " --timeout 30 >/dev/null 2>&1 || true
        ;;
      password)
        CONSOLE_STATE="password"
        ser --send "orion" --wait "$ " --timeout 30 >/dev/null 2>&1 || true
        ;;
      *)
        CONSOLE_STATE="unknown"
        sleep 5
        ;;
    esac
  done
  p="$(console_prompt)"
  echo "console: after ${i} attempts the prompt is '${p}'"
  [ "$p" = "shell" ] && { CONSOLE_STATE="shell"; return 0; }
  return 1
}

CONSOLE_STATE="unknown"
# ---- does the keyboard reach the desktop, before anything is clicked? ----
# This is the row that matters most on a desktop: a person boots ORION and starts typing. Run 207
# measured input focus sitting on "Openbox" at 1440x900, so ctrl+space did nothing, while at
# 1440x640 a mode change had handed the window focus and the same key opened the search palette. The
# window was built with accept_focus(False) and a DESKTOP type hint, which is exactly "never take the
# keyboard". orion-shell.py now accepts focus, keeps no DESKTOP hint, and grabs the caret into the
# page at startup. This asks the machine, with no click before it.
# The product name, read from the one file that declares it. Every comparison in this script
# that names the shell's window has to come from here, or a rename turns a working desktop into
# a red row.
BRAND_NAME="$(sed -n 's/^PRODUCT_NAME="\(.*\)"$/\1/p' "$HERE/live/includes.chroot/usr/share/orion/brand/brand.env" 2>/dev/null | head -1)"

bootfocus(){
  local fid nm a=/tmp/shots/p8-boot-a.ppm b=/tmp/shots/p8-boot-b.ppm c=/tmp/shots/p8-boot-c.ppm r nz
  fid="$(ask BFID 'echo "BFID_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus 2>/dev/null)"')"
  nm="$(ask BNM 'echo "BNM_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus getwindowname 2>/dev/null)"')"
  echo "BOOT-FOCUS focused=${fid:-none} name=${nm:-none} (nothing has been clicked)"
  # The name is the product's, so it comes from brand.env: run 50346410570 failed this row
  # with "the focused window is ORBIT Shell, not the shell" - the window was right and the
  # comparison was a literal from before the rename.
  # The separator sometimes survives the read: run 51238205971 reported the focused window as
  # "=ORBIT Shell" - the window was right, the parse kept the "=" that joins the marker to the
  # answer. Both spellings name the shell, so both count.
  case "${nm:-}" in
    "${BRAND_NAME:-ORBIT} Shell"|"=${BRAND_NAME:-ORBIT} Shell") claim "focus-at-boot" "the shell holds the keyboard as soon as the desktop is up, read back from the window manager by name (${nm})" "p8-boot-a.png" "proven" ;;
    "")            claim "focus-at-boot" "the shell holds the keyboard as soon as the desktop is up (the focused window could not be read at all, so nothing is known about it)" "p8-boot-a.png" "unproven" ;;
    *)             claim "focus-at-boot" "the shell holds the keyboard as soon as the desktop is up (the focused window is ${nm:-nothing}, not the shell, so a person typing at the desktop is typing into that)" "p8-boot-a.png" "failed" ;;
  esac
  # The three sides of the keyboard question, read before the key is sent so the claim below can say
  # what was measured instead of naming a cause. focus-at-boot reads the window manager; ORION_FOCUS
  # reads GTK (is the toplevel active, which widget has focus, does the view have it); ORION_KEYPAGE is
  # the page's own state, read back by the host. A still screen is not evidence about which of them
  # dropped the key, and until this line said so the failure text asserted one.
  KF="$(grep -a -o 'ORION_FOCUS [^|]*' /tmp/serial.log 2>/dev/null | tail -3 | tr '\n' ';')"
  KP="$(grep -a -o 'ORION_FOCUS page:[^|]*' /tmp/serial.log 2>/dev/null | tail -4 | tr '\n' ';')"
  KPR="$(grep -a -o 'ORION_KEYPAGE [^|]*' /tmp/serial.log 2>/dev/null | tail -3 | tr '\n' ';')"
  shot "$a"; sleep 2; shot "$b"
  nz="$(same_shot "$a" "$b")"; nz="${nz#* }"
  # What the page itself received, before and after the press. The shell posts every keydown
  # as /api/health?kp=keydown:<key> and the host prints that line, so the serial log is a
  # record of whether the key reached the page at all - the one thing a still screen cannot
  # say. Run 50346410570 pressed ctrl+space, the screen did not change, and the log held
  # "kp=keydown%3AControl" and "kp=keydown%3A%20": the page had the key and the shortcut did
  # not act on it, which is a different defect from a key that never arrives.
  kd_before="$(grep -a -c 'kp=keydown' /tmp/serial.log 2>/dev/null || true)"
  # ctrl+k, not ctrl+space. The deployed page binds ctrl+k to openCmd('') and ctrl+l to openLucid
  # and binds nothing at all to ctrl+space; ctrl+space exists only as an openbox keybinding, which
  # is a different path to a different surface. This row read "ctrl+space opens the search palette"
  # and pressed a key nothing binds, so it could only ever be red.
  # THE PAGE'S OWN SIGNAL THAT THE PALETTE OPENED. openCmd('') writes kp=keyctrl:k:open as its first
  # act, so that line says the handler ran even when the card has not painted - and on this guest it
  # has not, three seconds later. Run 52607354668, 2026-12-29: the handler ran on every press (six
  # such lines) and the frame taken 3 s after it showed the plain desktop, while the frame taken 2 s
  # later showed the 480x430 card with its results drawn. So the press is gated on the page's line,
  # the first frame is judged on the card's box, and a second frame is taken before deciding.
  ko_before="$(grep -a -c 'kp=keyctrl%3Ak%3Aopen' /tmp/serial.log 2>/dev/null || true)"
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+k" --timeout 15 >/dev/null 2>&1
  ko_waited=0
  while [ "$ko_waited" -lt 20 ]; do
    ko_now="$(grep -a -c 'kp=keyctrl%3Ak%3Aopen' /tmp/serial.log 2>/dev/null || true)"
    [ "${ko_now:-0}" -gt "${ko_before:-0}" ] && break
    sleep 1; ko_waited=$((ko_waited+1))
  done
  if [ "${ko_now:-0}" -gt "${ko_before:-0}" ]; then KO_OPEN=1; else KO_OPEN=0; fi
  sleep 3; shot "$c"
  kd_after="$(grep -a -c 'kp=keydown' /tmp/serial.log 2>/dev/null || true)"
  kd_new="$(grep -a -o 'kp=keydown[^ ]*' /tmp/serial.log 2>/dev/null | tail -n $(( ${kd_after:-0} - ${kd_before:-0} )) | sed 's/.*kp=keydown//' | sed 's/%3A/:/g; s/%20/space/g' | tr '\n' ' ')"
  if [ "${kd_after:-0}" -gt "${kd_before:-0}" ]; then
    KEYPAGE="the page received $(( kd_after - kd_before )) keydown(s) since the press (${kd_new% })"
  else
    KEYPAGE="no keydown reached the page at all"
  fi
  r="$(same_shot "$b" "$c" "$nz")"
  # A CARD THAT HAS NOT PAINTED YET IS NOT A CARD THAT DID NOT OPEN: if the box is still the wallpaper
  # and the page says the handler ran, take a second frame before deciding. It is kept as evidence
  # either way, so the row's own words say which frame showed the card.
  C2="-"
  if [ "${KO_OPEN:-0}" = "1" ]; then
    case "$(palette_box_diff "$b" "$c")" in
      changed*) ;;
      *) sleep 5; shot /tmp/shots/p8-boot-c2.ppm; [ -s /tmp/shots/p8-boot-c2.ppm ] && C2=/tmp/shots/p8-boot-c2.ppm ;;
    esac
  fi
  PV="$(palette_verdict "$b" "$c" "${C2:--}" "${KO_OPEN:-0}")"
  PVSTATE="${PV%% *}"; PVREST="${PV#* }"; PVFRAME="${PVREST%%:*}"; PVWHY="${PVREST#*: }"
  if [ "$PVFRAME" = "2" ]; then CFRAME="p8-boot-c2.png"; else CFRAME="p8-boot-c.png"; fi
  echo "BOOT-FOCUS ctrl+k with no click before it: ${PV}; whole frame ${r#* } (${r%% *}); ${KEYPAGE} [$CFRAME]"
  case "$PVSTATE" in
    proven) claim "palette-at-boot" "ctrl+k, the page's own binding, opens its command palette before anything has been clicked (${PVWHY}; ${KEYPAGE})" "$CFRAME" "proven" ;;
    failed) claim "palette-at-boot" "ctrl+k, the page's own binding, opens its command palette before anything has been clicked (${PVWHY}; the whole frame moved ${r#* }, which is the wallpaper; ${KEYPAGE}; gtk ${KF:-unread}; page ${KP:-unread})" "$CFRAME" "failed" ;;
    *)      claim "palette-at-boot" "ctrl+k, the page's own binding, opens its command palette before anything has been clicked (${PVWHY}; ${KEYPAGE})" "$CFRAME" "unproven" ;;
  esac
  # The counter starts here, at the moment the characters are typed, so the row can say how many of them the page
  # received. The palette's own keydowns were counted above and are not this number.
  kd_before_type="$(grep -a -c 'kp=keydown' /tmp/serial.log 2>/dev/null || true)"
  ser --send "DISPLAY=:0 xdotool type --delay 60 orion" --timeout 20 >/dev/null 2>&1
  sleep 2; shot /tmp/shots/p8-boot-d.ppm
  r="$(same_shot "$c" "/tmp/shots/p8-boot-d.ppm" "$nz")"
  kd_after_type="$(grep -a -c 'kp=keydown' /tmp/serial.log 2>/dev/null || true)"
  if [ -n "${kd_after_type:-}" ] && [ -n "${kd_before_type:-}" ]; then
    TYPED_KEYS=$(( ${kd_after_type:-0} - ${kd_before_type:-0} ))
    TYPED_NEW="$(grep -a -o 'kp=keydown[^ ]*' /tmp/serial.log 2>/dev/null | tail -n "$TYPED_KEYS" | sed 's/.*kp=keydown//' | sed 's/%3A/:/g; s/%20/space/g' | tr '\n' ' ')"
    TYPEKEYS="the page received ${TYPED_KEYS} keydown(s) from the typed characters (${TYPED_NEW% })"
  else
    TYPED_KEYS=""
    TYPEKEYS="how many keydowns the typed characters produced was not read"
  fi
  echo "BOOT-FOCUS typing after the palette opened: ${r#* } (${r%% *}) [p8-boot-d.png]"
  # The two sides of the keyboard question, from the shell's own log. focus-at-boot reads
  # the window manager; these lines read GTK (is the toplevel active, which widget has
  # focus, does the view have it) and the page (did a keydown arrive at all). A screen that
  # did not change plus a keydown that did arrive is a page that got the key and ignored
  # it; a screen that did not change and no keydown is the key dying before the page.
  # Re-read after the typing: the palette's key and the typed characters are two different moments.
  KF="$(grep -a -o 'ORION_FOCUS [^|]*' /tmp/serial.log 2>/dev/null | tail -3 | tr '\n' ';')"
  KP="$(grep -a -o 'ORION_FOCUS page:[^|]*' /tmp/serial.log 2>/dev/null | tail -4 | tr '\n' ';')"
  # The page's own state, read back by the host rather than posted by the page: the
  # first probe reported only through the message handler, and run 49587457974 came
  # back with GTK focused and not one page line, which reads the same as a page that
  # never ran the script. This line tells those two apart.
  KPR="$(grep -a -o 'ORION_KEYPAGE [^|]*' /tmp/serial.log 2>/dev/null | tail -3 | tr '\n' ';')"
  echo "BOOT-KEYS gtk=${KF:-none}"
  echo "BOOT-KEYS page=${KP:-none}"
  echo "BOOT-KEYS probe=${KPR:-none}"
  TV="$(typed_verdict "${TYPED_KEYS:-}" "$r" "${KF:-}")"
  # WHAT THE ROW WAS LOOKING AT WHEN IT TYPED, named rather than assumed: the palette's own state, the focus owner and
  # the count from the typing window. A sentence about typing that does not say which screen it typed into is a claim
  # about a state nobody recorded.
  TYPED_INTO="typed with the palette ${KO_OPEN:+$([ "${KO_OPEN:-0}" = "1" ] && echo open || echo closed)}"
  case "$TV" in
    proven) claim "typing-at-boot" "characters typed at the desktop land in the shell and change the screen, and the page held focus while they did (${TYPED_INTO}; ${r#* }; ${TYPEKEYS}; gtk ${KF:-unread}; page ${KP:-unread})" "p8-boot-d.png" "proven" ;;
    *)      claim "typing-at-boot" "characters typed at the desktop land in the shell (${TYPED_INTO}; ${r#* } of the screen changed; ${TV#failed:}; ${TYPEKEYS}; gtk ${KF:-unread}; page ${KP:-unread})" "p8-boot-d.png" "failed" ;;
  esac
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers Escape" --timeout 10 >/dev/null 2>&1
}
if ensure_shell; then
  echo "console: logged in, the switch below is typed into a shell"
  # Only photograph or operate a desktop that reported ready.
  if grep -qa 'ORION_DESKTOP_READY' /tmp/serial.log; then bootfocus; fi
else
  # Stop here rather than type into nothing. Everything below this line is a question asked of a
  # shell on that console: the self-test switch, the overlay and installer probes, the update
  # timer, the shutdown schedule, the clock, and the two-boot kernel comparison. With no shell
  # they can only answer 'unread', and on 2026-12-12 this step spent another 57 minutes after its
  # third failed attempt doing exactly that - while the install test waited behind it for 52
  # minutes and then died at stage 2b on the same missing getty.
  # The desktop itself did arrive, so it is photographed before the exit: the half that worked
  # stays on record, and the half that could not be asked is named as could-not-measure (exit 3)
  # rather than failed. The reason to keep the frame is that the frame is the instrument for
  # "does it reach a desktop"; the console is only the instrument for "can I ask it anything".
  shot /tmp/shots/90-desktop.ppm
  flush_shots
  echo "FAIL-FAST: the console never reached a shell prompt after three attempts (last state '${CONSOLE_STATE}', waited ${DESK_WAIT:-0}s for ORION_DESKTOP_READY, which $(grep -qa ORION_DESKTOP_READY /tmp/serial.log 2>/dev/null && echo 'was seen' || echo 'was not seen'))."
  echo "FAIL-FAST: every claim below this line is typed into that console, so none of them was attempted; the desktop frame is 90-desktop.ppm and the serial log is kept beside it."
  orion_refuse "COULD-NOT-MEASURE: no shell on the serial console, so the shell claims were not measured; the desktop frame is 90-desktop.ppm and the serial log is kept beside it" 3
fi

for _sw_try in 1 2; do
  wait_quiet || echo "switch: the console never went quiet; typing anyway"
  SWITCH_RC="$(live 'mkdir -p ~/.config/orion && touch "$HOME/.config/orion/selftest" && echo ORION_SELFTEST_REQUESTED=1')"
  [ -n "${SWITCH_RC:-}" ] && break
  echo "switch: no answer from the console on attempt ${_sw_try}; waiting for it to settle and trying once more"
  sleep 10
done
# live() reports a status, not output: the account, its home and whether the file is
# really there come back through ask(), inside the answer.
SWITCH_WHO="$(ask SWITCH 'echo "SWITCH_${TAG}=$(id -un):$HOME:$(test -e "$HOME/.config/orion/selftest" && echo present || echo missing)"')"
case "$SWITCH_RC" in
  0) echo "switch: the console ran the drop and it succeeded as ${SWITCH_WHO:-?}" ;;
  "") echo "switch: the drop never reported back - it was sent to the console and no result line came back, so nothing was measured" ;;
  *)  echo "switch: the drop ran and failed with rc=$SWITCH_RC as ${SWITCH_WHO:-?}" ;;
esac
HARNESS=off
w=0
while [ "$w" -lt 90 ] && ! grep -q 'ORION_SHELL selftest=on' /tmp/serial.log 2>/dev/null; do
  sleep 3; w=$((w+3))
  kill -0 $QPID 2>/dev/null || break
done
LAST_SW="$(grep -a 'ORION_SHELL selftest' /tmp/serial.log 2>/dev/null | tail -1 | tr -d '\r')"
if grep -q 'ORION_SHELL selftest=on' /tmp/serial.log 2>/dev/null; then
  HARNESS=on
  claim "harness-switch" "the gate asked the shell for its self-test and the shell turned it on (the console was a shell at ${CONSOLE_STATE:-unknown} after waiting ${DESK_WAIT:-0}s for ORION_DESKTOP_READY, so the switch went into a finished desktop rather than into a boot)" "serial.log" "proven"
else
  if [ -z "${SWITCH_RC:-}" ]; then
    # Nothing was measured: the drop never reached the console, so "the shell refused"
    # would be a claim about a question the shell was never asked.
    claim "harness-switch" "the gate asked the shell for its self-test and the shell turned it on (not measured: the drop never reached the console - no answer after two attempts; the file it would have written is ${SWITCH}; the shell last said: ${LAST_SW:-nothing})" "serial.log" "unproven"
  elif [ "${CONSOLE_STATE:-unknown}" != "shell" ]; then
    # The three states are different facts and were being reported as one. "The shell
    # refused" is only true when a shell was reached and did not turn the test on; when the
    # console never got to a shell, nothing was asked.
    claim "harness-switch" "the gate asked the shell for its self-test and the shell turned it on (the console was at '${CONSOLE_STATE}' and never reached a shell prompt, so the switch was typed at a login prompt - nothing was asked; waited ${w}s; console account:home:file=${SWITCH_WHO:-unread}; drop rc=${SWITCH_RC:-none}; the shell last said: ${LAST_SW:-nothing})" "serial.log" "failed"
  elif [ "${SWITCH_WHO##*:}" = "missing" ]; then
    claim "harness-switch" "the gate asked the shell for its self-test and the shell turned it on (the console was at a shell as ${SWITCH_WHO%:*}, but the file the switch writes is missing afterwards, so the drop did not land; drop rc=${SWITCH_RC:-none})" "serial.log" "failed"
  else
    claim "harness-switch" "the gate asked the shell for its self-test and the shell turned it on (waited ${w}s for 'ORION_SHELL selftest=on' after writing $SWITCH; console account:home:file=${SWITCH_WHO:-unread}; drop rc=${SWITCH_RC:-none}; the shell last saw the file but did not act on it: ${LAST_SW:-nothing})" "serial.log" "failed"
  fi
fi

# The desktop only exists once the shell's own sign-in is done. Shoot it when the
# shell says it is there, not at a fixed moment: under emulation that took 90s.
d=0
while [ "$d" -lt "$DESK_READY_WAIT" ] && ! grep -q "ORION_DESKTOP_READY" /tmp/serial.log 2>/dev/null; do
  sleep 5; d=$((d+5))
  if ! kill -0 $QPID 2>/dev/null; then echo "qemu exited early"; break; fi
done
sleep 3
shot /tmp/shots/90-desktop.ppm
if ! grep -qa 'ORION_DESKTOP_READY' /tmp/serial.log; then
  # A serial login alone does not mean the graphical session started. Ask for
  # independent evidence of each boundary before running any display probes.
  session="$(ASK_TIMEOUT=12 ask SESSION 'echo "SESSION_${TAG}=$(ps -t tty1 -o comm= | paste -sd ,)"')"
  display="$(ASK_TIMEOUT=12 ask DISPLAY0 'echo "DISPLAY0_${TAG}=$(DISPLAY=:0 xdotool getdisplaygeometry 2>/dev/null | paste -sd x)"')"
  shell="$(ASK_TIMEOUT=12 ask SHELL0 'echo "SHELL0_${TAG}=$(pgrep -f "[o]rion-shell[.]py" | paste -sd ,)"')"
  printf 'BOOT_SESSION tty1-processes=%s display-geometry=%s shell-pids=%s\n' \
    "${session:-unmeasured}" "${display:-unmeasured}" "${shell:-unmeasured}"
  if ! grep -qa 'ORION_DESKTOP_READY' /tmp/serial.log; then
    flush_shots
    guest="$(orion_boot_guest_verdict /tmp/serial.log)"
    case "$guest" in
      fail) echo 'The guest self-test explicitly reported failure.' >&2; exit 1 ;;
      *) orion_refuse 'NOT MEASURED: no desktop-ready marker; desktop rows were not run.' 3 ;;
    esac
  fi
fi
# The clock a person reads on the desktop, measured rather than assumed. Four frames of
# this build taken minutes apart all read ٠٦:٤٨ while the host kept moving, so a clock
# that is stopped or an hour out is a live possibility, and it is visible in the first
# ten seconds of the machine. The guest's own epoch, its timezone and its hardware clock
# are read here and again before the frames are converted, so the gap between the two
# readings is the test's own work rather than a sleep added to make a number.
# Both clock frames are taken at one known mode. Run 49007083096 compared a 1280x800 frame
# against a 1440x900 one, the crop sizes differed, the comparison said 'unread' - and the claim
# reported that as "the clock did not change", which is a could-not-measure wearing a product
# failure's clothes. The two crops, read by eye, say ١٨:٢٣ and ١٨:٤٧: the clock moves.
setmode 1440x900
sleep 6
CLOCK_A_HOST="$(date +%s)"
CLOCK_A="$(ask CLOCKA 'printf "CLOCKA_${TAG}=%s|%s|%s|%s|%s|%s" "$(date +%s)" "$(date -u +%H:%M:%S)" "$(date +%H:%M:%S)" "$(cat /etc/timezone 2>/dev/null)" "$(hwclock -r 2>/dev/null | tail -1)" "$(systemctl is-active systemd-timesyncd 2>&1)"')"
shot /tmp/shots/96-clock-a.ppm
# per-app proof: shoot 5s after each "appshot" line the shell logs (window rendered, network off)
( n=0; while true; do
    # grep -c already prints 0 and exits 1 when nothing matches; appending another 0
    # gave "0\n0" and every numeric test in this loop failed with an integer error.
    c=$(grep -c "ORION_SELFTEST appshot" /tmp/serial.log 2>/dev/null || true); c=${c:-0}
    while [ "$n" -lt "$c" ]; do
      n=$((n+1)); id=$(grep "ORION_SELFTEST appshot" /tmp/serial.log | sed -n "${n}p" | sed 's/.*id=\([a-z]*\).*/\1/')
      sleep 5; shot "/tmp/shots/a${n}-app-${id}.ppm"
    done
    sleep 2
  done ) &
WATCH=$!
# wait for the app step (LUCID from the offline bundle), shoot with the window open.
# Only when the harness is on: waiting 1200 s for lines a switched-off harness cannot
# write is how this step came to take 57 minutes and still prove nothing.
w=0
if [ "$HARNESS" = on ]; then
  while [ $w -lt "$SELFTEST_WAIT" ] && ! grep -q "ORION_SELFTEST app=" /tmp/serial.log 2>/dev/null; do
    sleep 5; w=$((w+5)); orion_phase_tick
  done
  # Say when a wait ran out. A silent loop that expires is how this step spent 42 minutes on 2026-12-17 and
  # left no record of where the time went: the frames taken after it are of a desktop with no app step, and
  # nothing in the log said so.
  if [ "$w" -ge "$SELFTEST_WAIT" ]; then
    # Two different failures wear the same red here, and telling them apart is one grep: no ORION_SELFTEST
    # line at all means the harness never spoke, while a result= line with no app= line means it spoke and
    # the app did not start. The first is the harness and the second is the product, and until now both read
    # as "the boot test failed".
    if grep -q "ORION_SELFTEST " /tmp/serial.log 2>/dev/null; then
      note "the self-test's app line never appeared in 300s, but it did speak ($(grep -o 'ORION_SELFTEST [a-z]*=' /tmp/serial.log | sort -u | tr '\n' ' ')); the app did not start - that is the product"
    else
      note "the self-test never spoke at all in 300s - no ORION_SELFTEST line on the console; that is the harness, not the product"
    fi
  fi
fi
sleep 4
shot /tmp/shots/91-app-offline.ppm
sleep 3
shot /tmp/shots/92-app-offline.ppm
w=0
if [ "$HARNESS" = on ]; then
  while [ $w -lt 900 ] && ! grep -q "ORION_SELFTEST result=" /tmp/serial.log 2>/dev/null; do
    sleep 5; w=$((w+5)); orion_phase_tick
  done
  if [ "$w" -ge 900 ]; then
    if grep -q "ORION_SELFTEST app=" /tmp/serial.log 2>/dev/null; then
      note "the self-test reported its app step but no result in 900s - the app started and did not finish: that is the product"
    else
      note "the self-test never spoke in 900s - no ORION_SELFTEST line at all: that is the harness, not the product"
    fi
  fi
fi
sleep 8; kill $WATCH 2>/dev/null
shot /tmp/shots/93-desktop.ppm
note "live session: what the running system is"
# The shell reports these itself, from the kernel, the moment it starts: a serial
# console you have to type a password into is a test convenience, not a property of
# the product, so the facts come from the system rather than from a login prompt.
for i in $(seq 1 40); do
  grep -q "ORION_LIVE " /tmp/serial.log 2>/dev/null && break
  sleep 3
done
LIVE="$(grep -a -o "ORION_LIVE .*" /tmp/serial.log | tail -1)"
echo "live facts: ${LIVE:-none}"
field(){ printf '%s' "$LIVE" | sed -n "s/.*[ ]$1=\([^ ]*\).*/\1/p"; }
ROOTFS="$(field rootfs)"; WRITABLE="$(field writable)"; DISKS="$(field disks)"
INSTALLER="$(field installer)"; MEDIUM="$(field medium)"

case "$ROOTFS" in
  overlay|tmpfs) claim "live-overlay" "the root filesystem is a writable overlay in RAM ($ROOTFS), so the session is usable" "serial.log" "proven" ;;
  unknown|"")    claim "live-overlay" "the root filesystem is a writable overlay in RAM (the answer could not be read, so nothing is known about it)" "serial.log" "unproven" ;;
  *)             claim "live-overlay" "the root filesystem is a writable overlay in RAM (it is: ${ROOTFS})" "serial.log" "failed" ;;
esac
case "${WRITABLE:-}" in
  yes) claim "live-writable" "a write outside /tmp succeeds, in memory, with no disk involved" "serial.log" "proven" ;;
  # An empty answer is a console that did not reply, not a write that failed: the two used to
  # share the word "failed", which is how a dead console became a product defect.
  unknown|"") claim "live-writable" "a write outside /tmp succeeds (the answer could not be read, so nothing is known about it)" "serial.log" "unproven" ;;
  *) claim "live-writable" "a write outside /tmp succeeds (it is: ${WRITABLE})" "serial.log" "failed" ;;
esac
if [ "$DISKS" = 0 ]; then
  claim "live-no-disk" "the session runs on a machine with no internal disk at all, and reaches the desktop" "serial.log" "proven"
else
  claim "live-no-disk" "the session runs with ${DISKS:-?} disks present and writes to none of them" "serial.log" "limit"
fi
case "$INSTALLER" in
  yes) claim "live-installer" "the installer can be started from inside the live session (payload on $MEDIUM)" "serial.log" "proven" ;;
  partial) claim "live-installer" "install-orion is present but the installer payload was not found on the medium" "serial.log" "failed" ;;
  unknown|"") claim "live-installer" "the installer can be started from inside the live session (the answer could not be read, so nothing is known about it)" "serial.log" "unproven" ;;
  *)   claim "live-installer" "the installer can be started from inside the live session (it is: ${INSTALLER})" "serial.log" "failed" ;;
esac

# ---- updates: enabled is not the same as fired ----
# The timer is enabled in the image (hook 0100-orion, lines 179-186, with a symlink
# fallback), and an enabled unit is not a unit that ran. Nothing in this product proves
# it fired: no probe reads its log, and a timer that fires and exits in a second leaves
# no trace anywhere a person would look. OnBootSec=10min, so the proof has to be taken
# after ten minutes, not at the desktop.
note "updates: is the timer enabled, and does it actually fire"
UPD_EN="$(ask ORIONUPDEN 'printf "ORIONUPDEN_${TAG}=%s/%s\n" "$(systemctl is-enabled orion-update.timer 2>&1)" "$(systemctl is-active orion-update.timer 2>&1)"')"
UPD_NEXT="$(ask ORIONUPDNEXT 'printf "ORIONUPDNEXT_${TAG}=%s\n" "$(systemctl list-timers --no-legend orion-update.timer 2>/dev/null | head -1 | tr -s " ")"')"
echo "update timer: enabled/active=${UPD_EN:-unread} next=${UPD_NEXT:-unread}"

# the serial console: useful for the other tests, not something the session needs
if ser --send "orion" --wait "assword" --timeout 25 >/dev/null 2>&1 \
   && ser --send "live" --wait "orion@" --timeout 40 >/dev/null 2>&1; then
  claim "live-console" "the live session also accepts a login on the serial console" "serial.log" "proven"
else
  claim "live-console" "the live session also accepts a login on the serial console (it does not; the session itself is unaffected)" "serial.log" "limit"
fi

# What ends this machine? Run 48593658394's guest answered at 1375s and was gone at 1436s, with
# QEMU status 0 under -no-reboot: that is a clean shutdown or reboot from inside the guest, and the
# console cannot answer afterwards, so nothing about it survives to be read. The schedule has to be
# read while the machine is still up. Written out on every run so the next exit has a cause
# instead of a number.
SHUT_SCHED="$(ask ORIONSHUT 'printf "ORIONSHUT_${TAG}=TIMERS=%s|AT=%s|CRON=%s|OFFUNITS=%s\n" "$(systemctl list-timers --all --no-legend 2>/dev/null | tr -s " " | head -6 | tr "\n" ";")" "$(atq 2>&1 | tr "\n" " ")" "$(crontab -l 2>&1 | tr "\n" " ")" "$(grep -rls "poweroff\|shutdown\|reboot" /etc/systemd/system 2>/dev/null | head -6 | tr "\n" " ")"')"
echo "shutdown schedule: ${SHUT_SCHED:-unread}"
# Only the schedule decides the row. The unit-file list is evidence for a person to read: a unit
# that mentions reboot in its own body (a first-boot unit that reboots when it is done, say) is not
# a schedule, and counting it would turn this row red for something that cannot end the test.
SCHED_ONLY="${SHUT_SCHED%%|OFFUNITS=*}"
if [ -n "${SHUT_SCHED:-}" ]; then
  # A schedule that can power the machine off inside the window this test needs is a defect in the
  # image, not in the test: the test cannot finish its stages if the guest leaves first.
  case "$SCHED_ONLY" in
    *poweroff*|*shutdown*|*reboot*)
      claim "live-shutdown-schedule" "nothing in the live session is scheduled to power the machine off while the test runs (the guest reports: ${SHUT_SCHED})" "serial.log" "failed" ;;
    *) claim "live-shutdown-schedule" "nothing in the live session is scheduled to power the machine off while the test runs" "serial.log" "proven" ;;
  esac
else
  claim "live-shutdown-schedule" "nothing in the live session is scheduled to power the machine off while the test runs (the schedule could not be read, so nothing is known about it)" "serial.log" "unproven"
fi

# What the booted image does about the performance profile, measured in the image and not in the
# plan: orion-performance.service ran, orion-perf's own report was written next to the shell, its
# head was read, and orion-perf's own exit code was read. What this step does NOT measure is the
# panel. This row used to say perf.js "is what the shell's performance panel reads", and that was
# a capture nobody made: nothing in the page loaded that file, so the sentence described a read
# that did not happen. The panel's own read-back is the step below ("the panel's own numbers"),
# and that is the only thing that can make a sentence about the panel true.
note "performance: does the booted image write the profile orion-perf reports"
PERF_EN="$(ask ORIONPERF_ENABLED 'echo "ORIONPERF_ENABLED_${TAG}=$(systemctl is-enabled orion-performance.service 2>&1)"')"
PERF_ACT="$(ask ORIONPERF_ACTIVE 'echo "ORIONPERF_ACTIVE_${TAG}=$(systemctl is-active orion-performance.service 2>&1)"')"
PERF_JS="$(ask ORIONPERF_JS 'echo "ORIONPERF_JS_${TAG}=$(test -s /usr/share/orion/shell/perf.js && echo present || echo missing)"')"
PERF_BYTES="$(ask ORIONPERF_BYTES 'echo "ORIONPERF_BYTES_${TAG}=$(stat -c%s /usr/share/orion/shell/perf.js 2>/dev/null || echo 0)"')"
PERF_HEAD="$(ask ORIONPERF_HEAD 'echo "ORIONPERF_HEAD_${TAG}=$(head -c 200 /usr/share/orion/shell/perf.js 2>/dev/null | tr -d "\n")"' | cut -c1-160)"
PERF_RC="$(ask ORIONPERF_RC 'orion-perf report >/dev/null 2>&1; echo "ORIONPERF_RC_${TAG}=$?"')"
echo "perf: enabled=${PERF_EN:-?} active=${PERF_ACT:-?} perf.js=${PERF_JS:-?} orion-perf rc=${PERF_RC:-?}"
echo "perf.js says: ${PERF_HEAD:-nothing}"
case "${PERF_JS}:${PERF_EN}" in
  present:enabled)
    claim "perf-js" "the booted image ran orion-performance.service and wrote perf.js from what the kernel says (the file is present, its head and orion-perf's exit code were read; whether the panel can read it is the perf-panel row, not this one)" "serial.log" "proven" ;;
  present:*)
    claim "perf-js" "perf.js is written but orion-performance.service is ${PERF_EN:-not enabled} (so the file is whatever last wrote it, not this boot's reading)" "serial.log" "limit" ;;
  unknown:*|unread:*|"":*)
    claim "perf-js" "the booted image writes perf.js from the kernel's own values (the probes could not be read: perf.js ${PERF_JS:-nothing}, service ${PERF_EN:-nothing}/${PERF_ACT:-nothing}, so nothing is known about it)" "serial.log" "unproven" ;;
  *)
    claim "perf-js" "the booted image writes perf.js from the kernel's own values (it is ${PERF_JS:-missing}, service ${PERF_EN:-?}/${PERF_ACT:-?})" "serial.log" "failed" ;;
esac

perf_bridge_note(){ # panel line -> "bridge answer: ..."
  # WHICH WRAPPER ANSWERED, DECODED. The probe reports the page's own cached flag and the shape of the
  # bridge's answer, so a reader does not have to infer the wrapper from data and stale. This is the
  # line that turns "the panel is wrong" into "this branch of perfLoad ran".
  case "$1" in
    *'"bridge_host":'*)
      local bh bp ca be
      bh="$(printf '%s' "$1" | sed -n 's/.*"bridge_host":\([01]\).*/\1/p')"
      bp="$(printf '%s' "$1" | sed -n 's/.*"bridge_present":\([01]\).*/\1/p')"
      ca="$(printf '%s' "$1" | sed -n 's/.*"cached":\([a-z]*\).*/\1/p')"
      be="$(printf '%s' "$1" | sed -n 's/.*"bridge_err":"\([^"]*\)".*/\1/p')"
      printf 'bridge answer: orion_host=%s present=%s%s; the page marked its copy cached=%s' \
        "${bh:-?}" "${bp:-?}" "${be:+ (${be})}" "${ca:-?}" ;;
    *) printf 'the panel line carries no bridge shape, so this shell predates the probe' ;;
  esac
}
perf_live_verdict(){ # file-state(gone|present|unread) panel-line -> "<state>: <why>"
  # THE ROW MUST NOT TEST A CONDITION IT DID NOT CREATE. Its sentence says "with the file gone", and
  # the stop alone does not take the file away: orion-performance.service is Type=oneshot with
  # RemainAfterExit=yes and no ExecStop, so /run/orion/performance.json is still there after
  # `systemctl stop` and /api/perf answers present:true from it. Run 52607354668, 2026-12-29 read the
  # panel as "data":true with "stale":false - a live reading of a real file - and failed the panel for
  # being honest. So the file's state is an argument here: if it is not gone, this row says it could
  # not measure what it says it measures, and it is not allowed to call the panel wrong.
  local file="${1:-unread}" line="${2:-}"
  if [ "$file" != "gone" ]; then
    printf 'unproven: the profile file is %s after the stop, so this row did not test what its sentence says and cannot call the panel wrong\n' "$file"
    return 0
  fi
  case "$line" in
    # WHAT THE PANEL SHOWS, NOT WHETHER THE PAGE HOLDS AN OBJECT. "has" and "data" in this line ask
    # whether the page holds an ANSWER object, and the host's answer object exists precisely when
    # the file is gone - it is the object full of "no ..." strings. So the same line,
    # {"data":true,"stale":false,"nofile_rows":4}, came from an honest panel with the file gone
    # (run 52645634462, 2026-12-30) and from a panel showing a live reading with the file present
    # (run 52607354668). The number that can tell them apart is how many of the rows that need the
    # file are showing a value: with the file gone, every one of them must say it has no reading.
    *'"filereading":0'*)
      case "$line" in
        *'"stale":true'*)  printf 'failed: it is showing the boot copy: %s\n' "$line" ;;
        *'"nofile_rows":0'*) printf 'failed: the panel has no data but no row says so: %s\n' "$line" ;;
        *)                  printf 'proven: every row that needs the profile file says it has no reading, and none of them is the boot copy (%s): %s\n' "$(perf_bridge_note "$line")" "$line" ;;
      esac ;;
    *'"filereading":'*)
      printf 'failed: rows that need the profile file are showing a value with the file gone (%s): %s\n' "$(perf_bridge_note "$line")" "$line" ;;
    # A SHELL OLDER THAN THIS RULE CANNOT BE JUDGED BY IT. The line without the count is the line the
    # previous shell prints, and reading its old keys is how this row called an honest panel a failure.
    # One thing it can still settle without the count: no data and no row saying why is a failure
    # whatever shell printed it.
    *'"stale":true'*)  printf 'failed: it is showing the boot copy: %s\n' "$line" ;;
    *'"data":false'*)
      case "$line" in
        *'"nofile_rows":0'*) printf 'failed: the panel has no data but no row says so: %s\n' "$line" ;;
        *)                  printf 'unproven: the panel line carries no count of the rows that need the file, so this shell predates the rule and the panel cannot be judged from it (%s)\n' "$line" ;;
      esac ;;
    *'"data":true'*)  printf 'unproven: the panel line carries no count of the rows that need the file, so this shell predates the rule and a panel holding an answer object cannot be told from one holding a reading (%s)\n' "$line" ;;
    *)                printf 'unproven: the panel did not report (%s)\n' "${line:-nothing}" ;;
  esac
}

# ---- the panel with the service stopped: no reading, never the boot copy ----
# perf.js is a copy, and a copy outlives the boot that wrote it. With orion-performance.service
# stopped the file is gone (/run is tmpfs) while perf.js still sits beside the shell, so this is
# the case where a panel that reads the copy shows numbers nothing measured. The stage asks the
# machine's route, asks the page what it settled on, and photographs the window.
note "performance: the panel with orion-performance.service stopped"
live "systemctl stop orion-performance.service" >/dev/null
# THE FILE THE SENTENCE NAMES IS REMOVED, AND ITS ABSENCE IS READ BACK. The stop does not remove it (a
# oneshot with RemainAfterExit writes it once and exits), so without this the row asks the panel about a
# machine that still has the reading and calls an honest panel a failure - which is exactly what run
# 52607354668 did. What the row is for is the fallback: with no file, does the panel show the perf.js
# copy it read at boot as if it were a live reading?
live "rm -f /run/orion/performance.json" >/dev/null
PERF_FILE="$(ask ORIONPERFFILE 'echo "ORIONPERFFILE_${TAG}=$(test -e /run/orion/performance.json && echo present || echo gone)"')"
PERF_STOP="$(ask ORIONPERFSTOP 'echo "ORIONPERFSTOP_${TAG}=$(systemctl is-active orion-performance.service 2>&1)"')"
PERF_ROUTE="$(ask ORIONPERFROUTE 'echo "ORIONPERFROUTE_${TAG}=$(curl -s --max-time 8 http://127.0.0.1:8770/api/perf | head -c 180 | tr -d "\n")"')"
live "rm -f /tmp/orion-perf-probe; touch /tmp/orion-perf-probe" >/dev/null
PERF_LINE=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  PERF_LINE="$(grep -a -o 'ORION_PERF {.*' /tmp/serial.log 2>/dev/null | tail -1 | cut -c1-220)"
  [ -n "$PERF_LINE" ] && break
  sleep 1
done
shot /tmp/shots/perf-panel.ppm
echo "perf panel: service=${PERF_STOP:-?} file=${PERF_FILE:-unread} route=${PERF_ROUTE:-nothing} panel=${PERF_LINE:-nothing}"
PERF_LIVE="$(perf_live_verdict "${PERF_FILE:-unread}" "${PERF_LINE:-}")"
case "${PERF_LIVE%%:*}" in
  proven)   claim "perf-live" "with orion-performance.service stopped and its file removed, the Settings > Performance panel says it has no reading instead of showing the boot copy (${PERF_LIVE#*: }; route ${PERF_ROUTE:-unread})" "perf-panel.png" "proven" ;;
  failed)   claim "perf-live" "with orion-performance.service stopped and its file removed, the Settings > Performance panel shows no reading (${PERF_LIVE#*: }; route ${PERF_ROUTE:-unread})" "perf-panel.png" "failed" ;;
  *)        claim "perf-live" "with orion-performance.service stopped and its file removed, the Settings > Performance panel says it has no reading (${PERF_LIVE#*: }; route ${PERF_ROUTE:-unread}, service ${PERF_STOP:-unread})" "perf-serial" "unproven" ;;
esac

# ---- a program the shell starts, in the language the person chose ----
# A child reads LANG once, at the moment it starts. The shell held the right language and passed
# none of it on, so a terminal or a text editor drew the image's default however the desktop was
# set. This starts both through the shell's own launcher path and reads each child's environment
# back out of /proc - the child's own answer, not the shell's intention.
note "language: a terminal and a text editor started by the shell"
live "rm -f /tmp/orion-lang-probe; touch /tmp/orion-lang-probe" >/dev/null
LANG_LINES=""; LANG_N=0
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  LANG_LINES="$(grep -a -o 'ORION_LANGCHILD .*' /tmp/serial.log 2>/dev/null | tail -2 | tr '\n' ';')"
  LANG_N="$(printf '%s' "$LANG_LINES" | grep -o 'ORION_LANGCHILD' | wc -l | tr -d ' ')"
  [ "${LANG_N:-0}" -ge 2 ] && break
  sleep 1
done
shot /tmp/shots/lang-child.ppm
echo "language children: ${LANG_LINES:-nothing}"
case "${LANG_N:-0}" in
  2)
    if printf '%s' "$LANG_LINES" | grep -q 'unreadable='; then
      claim "lang-child" "a program the shell starts runs in the language the person chose (a child's environment could not be read: ${LANG_LINES})" "lang-child.png" "unproven"
    elif printf '%s' "$LANG_LINES" | grep -qE 'LANG=C(\.UTF-8)?;|LC_ALL=C'; then
      claim "lang-child" "a program the shell starts runs in the language the person chose (a child still runs in the C locale: ${LANG_LINES})" "lang-child.png" "failed"
    else
      claim "lang-child" "a program the shell starts runs in the language the person chose, read from the child's own environment (${LANG_LINES})" "lang-child.png" "proven"
    fi ;;
  *)
    claim "lang-child" "a program the shell starts runs in the language the person chose (the probe reported ${LANG_N:-0} of 2 children: ${LANG_LINES:-nothing}, so nothing is known about it)" "serial.log" "unproven" ;;
esac

# The image has to carry every language the picker offers, not just the tree it was built
# from: a pack that is in the repo and not on the disc is a language that silently falls back
# to English, and nobody sees it unless they pick that language.
#
# The absent list is computed HERE, on the host, against the tree the build bakes - not on the
# guest. It used to be a python program sent down the serial console, so the program was quoted
# by this shell and then by the guest's shell, and the nested quotes broke: run 48311904375
# printed raw Python source inside its own claim line, which is a claim nobody can read, and a
# claim that cannot be read cannot be acted on. The guest is asked for one number now and every
# string in the claim is built here.
note "languages: does the booted image carry every pack the picker offers"
LANG_TREE="$(cd "$(dirname "$0")/live/includes.chroot/usr/share/orion/shell/lang" 2>/dev/null && pwd)"
LANG_COUNT="$(ask ORIONLANG_COUNT 'echo "ORIONLANG_COUNT_${TAG}=$(ls /usr/share/orion/shell/lang/*.json 2>/dev/null | wc -l)"')"
LANG_HOST_PICKER=""
LANG_HOST_FILES=""
LANG_HOST_ABSENT="unknown"
if [ -n "${LANG_TREE:-}" ]; then
  read -r LANG_HOST_PICKER LANG_HOST_FILES LANG_HOST_ABSENT <<EOF_LANG
$(python3 - "$LANG_TREE" <<'PYLANG'
import json, os, sys
d = sys.argv[1]
try:
    picker = json.load(open(os.path.join(d, "index.json"), encoding="utf-8"))
except Exception:
    print("0 0 index.json-unreadable")
    raise SystemExit(0)
absent = [c for c in picker if not os.path.isfile(os.path.join(d, str(c) + ".json"))]
print("%d %d %s" % (len(picker), len([f for f in os.listdir(d) if f.endswith(".json")]),
                    ",".join(absent) if absent else "-"))
PYLANG
)
EOF_LANG
fi
echo "lang: guest ${LANG_COUNT:-?} file(s); tree ${LANG_HOST_FILES:-?} file(s), picker ${LANG_HOST_PICKER:-?}, absent ${LANG_HOST_ABSENT}"
if [ "${LANG_HOST_ABSENT}" = "unknown" ] || [ "${LANG_HOST_ABSENT}" = "index.json-unreadable" ]; then
  claim "languages" "every language the picker offers is on the disc (the build tree's own index.json could not be read here, so nothing is known about the picker)" "serial.log" "unproven"
elif [ "${LANG_HOST_ABSENT}" != "-" ]; then
  claim "languages" "every language the picker offers is on the disc (the build tree is missing: ${LANG_HOST_ABSENT})" "serial.log" "failed"
elif [ "${LANG_COUNT:-0}" = "${LANG_HOST_FILES:-x}" ] && [ "${LANG_HOST_PICKER:-0}" -ge 98 ] 2>/dev/null; then
  claim "languages" "every language the picker offers is on the disc: ${LANG_COUNT} pack files on the disc for ${LANG_HOST_PICKER} languages in the picker" "serial.log" "proven"
else
  claim "languages" "every language the picker offers is on the disc (the disc carries ${LANG_COUNT:-?} pack files and the tree has ${LANG_HOST_FILES:-?} for ${LANG_HOST_PICKER:-?} languages)" "serial.log" "unproven"
fi

window_floor_verdict(){ # watcher(none|notrunning|running|unread) pid first late scan_all scan_toplevels
  # A SLOW PASS IS A NUMBER, NOT A RED, AND THE COUNT GOES IN THE ROW EITHER WAY. orion-minheight walks
  # every window the display has (`xdotool search --onlyvisible --class ""`), children included, and
  # runs three to four subprocess calls on each before it acts, once a second. Run 52607354668,
  # 2026-12-29: the probe window was still 300 px when it was read 8 s after it opened, and the frame
  # p4-window-floor.png shows it at 300 running off the bottom edge. Whether that is a watcher that
  # never acts or one that has not got there yet was a question the row could not answer, because it
  # looked once. This looks twice and says how much the watcher had to scan, on a pass and on a fail.
  #
  # A WINDOW THAT GROWS AT 35 s IS NOT A PASS. The product's rule then works and the watcher took half
  # a minute to apply it, which is a person looking at a 300 px window for half a minute: the row says
  # both facts and picks neither.
  local watcher="${1:-unread}" pid="${2:-}" first="${3:-}" late="${4:-}" sa="${5:-?}" st="${6:-?}"
  case "$watcher" in
    unread)     printf 'unproven: the watcher state could not be read, so nothing is known about it (the display had %s visible windows, %s managed toplevels)\n' "$sa" "$st"; return 0 ;;
    none)       printf 'failed: the image carries no orion-minheight watcher at all (the display had %s visible windows, %s managed toplevels)\n' "$sa" "$st"; return 0 ;;
    notrunning) printf 'failed: orion-minheight is installed and is not running in the booted session (the display had %s visible windows, %s managed toplevels)\n' "$sa" "$st"; return 0 ;;
  esac
  if [ -z "${first:-}" ]; then
    printf 'unproven: the watcher is running as pid %s, but the probe window height could not be read (it had %s visible windows to walk, %s of them managed toplevels)\n' "$pid" "$sa" "$st"; return 0
  fi
  if [ "$first" -ge 640 ] 2>/dev/null; then
    printf 'proven: a 300 px window is grown to %s px by pid %s within the first 8 s (the watcher walked %s visible windows, %s of them managed toplevels)\n' "$first" "$pid" "$sa" "$st"
    return 0
  fi
  if [ -n "${late:-}" ] && [ "$late" -ge 640 ] 2>/dev/null; then
    printf 'failed: the window stayed %s px for the first 8 s and was %s px at 35 s - so the product rule works and the watcher is too slow to apply it (it walked %s visible windows, %s of them managed toplevels, on every pass)\n' "$first" "$late" "$sa" "$st"
    return 0
  fi
  printf 'failed: a 300 px window is still %s px at 35 s with the watcher running as pid %s (it walked %s visible windows, %s of them managed toplevels, on every pass)\n' "${late:-$first}" "$pid" "$sa" "$st"
}

# No window under 640 px high. Openbox has no such rule; orion-minheight is the watcher.
# Proved here under the real Openbox of the booted image, not in a bare X server: open a
# 300 px window and read its height back, then a maximized and a fullscreen window, which
# the watcher must leave alone. The probe is a plain GTK window, so what is measured is
# the window manager and the watcher, not a program's own sizing.
note "window floor: a 300 px window, a maximized one and a fullscreen one, under real Openbox"
mhprobe(){ # name, extra gtk call
  ser --send "DISPLAY=:0 python3 -c 'import gi;gi.require_version(\"Gtk\",\"3.0\");from gi.repository import Gtk;w=Gtk.Window(title=\"mh-$1\");w.set_default_size(700,300);$2;w.show_all();Gtk.main()' >/tmp/mh-$1.log 2>&1 &" --timeout 15 >/dev/null 2>&1
  sleep 8
  ask "MH_$1" "echo \"MH_$1_\${TAG}=\$(DISPLAY=:0 xdotool search --name mh-$1 | head -1 | xargs -r -I{} sh -c 'DISPLAY=:0 xdotool getwindowgeometry --shell {} | grep HEIGHT | cut -d= -f2')\""
}
# The watcher's own state has to be a measurement, not a guess. As written, any line the
# probe could not read came out as "the watcher is not running" - a failed claim about a
# thing nobody had measured. Ask for its binary and its pid instead, so three different
# facts can be told apart: not in the image, in the image and not running, running.
MHW_BIN="$(ask MHWATCH_BIN 'echo "MHWATCH_BIN_${TAG}=$(command -v orion-minheight || echo none)"')"
MHW_PID="$(ask MHWATCH_PID 'echo "MHWATCH_PID_${TAG}=$(pgrep -f orion-minheight | head -1)"')"
MHW=""
[ -n "$MHW_BIN" ] && [ "$MHW_BIN" != "none" ] && [ -n "$MHW_PID" ] && MHW="running"
echo "window floor: watcher binary=${MHW_BIN:-unread} pid=${MHW_PID:-none}"
MH_SMALL="$(mhprobe small 'pass')"
shot /tmp/shots/p4-window-floor.ppm
# What the watcher has to walk, and a second look at the same window. The count is the difference
# between a slow pass and a watcher that never acts: every pass walks this many windows, children
# included, at three to four subprocess calls each - and it goes in the row whether the row passes or
# fails, because a row that prints it only on failure says nothing about the day it went slow and
# still passed.
MHW_SCAN_ALL="$(ask MHWSCAN_ALL 'echo "MHWSCAN_ALL_${TAG}=$(DISPLAY=:0 xdotool search --onlyvisible --class "" 2>/dev/null | wc -l)"')"
MHW_SCAN_TOP="$(ask MHWSCAN_TOP 'echo "MHWSCAN_TOP_${TAG}=$(DISPLAY=:0 xprop -root _NET_CLIENT_LIST 2>/dev/null | grep -o "0x[0-9a-f]*" | wc -l)"')"
echo "window floor: the watcher walks ${MHW_SCAN_ALL:-?} visible windows, ${MHW_SCAN_TOP:-?} of them managed toplevels"
sleep 24
MH_SMALL_LATE="$(ask MH_SMALL_LATE 'echo "MH_SMALL_LATE_${TAG}=$(DISPLAY=:0 xdotool search --name mh-small | head -1 | xargs -r -I{} sh -c "DISPLAY=:0 xdotool getwindowgeometry --shell {} | grep HEIGHT | cut -d= -f2")"')"
MH_MAX="$(mhprobe max 'w.maximize()')"
MH_FULL="$(mhprobe full 'w.fullscreen()')"
ser --send "pkill -f 'title=.mh-' ; true" --timeout 10 >/dev/null 2>&1
echo "window floor: watcher=${MHW:-?} small=${MH_SMALL:-?} small-at-35s=${MH_SMALL_LATE:-?} maximized=${MH_MAX:-?} fullscreen=${MH_FULL:-?} (opened at 300)"
case "${MHW_BIN:-}" in
  "")    WF_WATCHER=unread ;;
  none)  WF_WATCHER=none ;;
  *)     if [ -n "${MHW_PID:-}" ]; then WF_WATCHER=running; else WF_WATCHER=notrunning; fi ;;
esac
WF="$(window_floor_verdict "$WF_WATCHER" "${MHW_PID:-}" "${MH_SMALL:-}" "${MH_SMALL_LATE:-}" "${MHW_SCAN_ALL:-?}" "${MHW_SCAN_TOP:-?}")"
case "${WF%%:*}" in
  proven)
    if [ "${MH_MAX:-0}" -gt 0 ] && [ "${MH_FULL:-0}" -gt 0 ] 2>/dev/null; then
      claim "window-floor" "no window is shorter than 640 px (${WF#*: }; maximized ${MH_MAX} and fullscreen ${MH_FULL} windows are left alone)" "p4-window-floor.png" "proven"
    else
      claim "window-floor" "no window is shorter than 640 px (${WF#*: }; the maximized ${MH_MAX:-?} and fullscreen ${MH_FULL:-?} windows could not be measured)" "p4-window-floor.png" "unproven"
    fi ;;
  failed) claim "window-floor" "no window is shorter than 640 px (${WF#*: })" "p4-window-floor.png" "failed" ;;
  *)      claim "window-floor" "no window is shorter than 640 px (${WF#*: })" "serial.log" "unproven" ;;
esac

# The dock and the launcher, at two sizes: the surface the shell's dock/glass change touches.
# The size is set with xrandr in the guest; when the display refuses a mode the shot is
# still taken at the size it has, and the claim says which sizes were really reached.
note "dock and launcher at 1440x900 and at 640 high"
XR_OUT="$(ask XR_OUT 'echo "XR_OUT_${TAG}=$(DISPLAY=:0 xrandr 2>/dev/null | grep " connected" | head -1 | cut -d" " -f1)"')"
# Where the shell's window actually is, and how big the screen is. The dock is drawn along
# the bottom edge of that window, so "is the dock on screen" is "is the window inside the
# screen". Measured in the guest and read back here; a probe that cannot see the window
# says so instead of passing.
dockgeom(){ # -> "WxH|X,Y,W,H" ("-,-,-,-" when there is no shell window)
  # Three short questions, not one 400-character python program. The emulated UART
  # mangles long lines - run 48417774327's log carries "s.runn(" where "s.run(" was
  # sent - and a mangled probe reported the shell window as unmeasurable ("measures x
  # at ,"), which hides whether the window is off the screen or the probe failed.
  local disp wid geo x y w h
  disp="$(ask GEOMD 'echo "GEOMD_${TAG}=$(DISPLAY=:0 xdotool getdisplaygeometry 2>/dev/null | tr " " x)"')"
  wid="$(ask GEOMW 'echo "GEOMW_${TAG}=$(DISPLAY=:0 xdotool search --class orion-shell 2>/dev/null | head -1)"')"
  if [ -z "${wid:-}" ]; then echo "${disp:-}|-,-,-,-"; return 0; fi
  geo="$(ask GEOMG "echo \"GEOMG_\${TAG}=\$(DISPLAY=:0 xdotool getwindowgeometry --shell $wid 2>/dev/null | tr '\\n' ' ')\"")"
  x="$(printf '%s' "${geo:-}" | tr ' ' '\n' | sed -n 's/^X=//p' | head -1)"
  y="$(printf '%s' "${geo:-}" | tr ' ' '\n' | sed -n 's/^Y=//p' | head -1)"
  w="$(printf '%s' "${geo:-}" | tr ' ' '\n' | sed -n 's/^WIDTH=//p' | head -1)"
  h="$(printf '%s' "${geo:-}" | tr ' ' '\n' | sed -n 's/^HEIGHT=//p' | head -1)"
  # Four comma fields and nothing else. It used to carry the display first, separated by
  # a pipe, and dockclaim split the whole record on pipes as if the geometry had none -
  # so x came back as the mode string, and the row compared "1440x900" to a number.
  echo "${x:--},${y:--},${w:--},${h:--}"
}
# Opening the launcher is the probe that failed before: it pressed Super, the shot did not
# change, and the run called that "the launcher is captured". So the probe measures the
# outcome now - does the screen change at all - and tries both routes the shell documents,
# because Openbox grabs Super before the page can see it.
# The wallpaper moves on its own, so "the screen changed" needs a floor measured on this screen
# rather than a constant: two frames are taken before anything is pressed, and every comparison
# after that has to beat that noise many times over. A screen that will not sit still is
# unmeasurable, not a failure.
#
# How far apart that floor can be, measured 2026-12-15: two still frames 2.2s apart differ by 0.005
# in run 192's session, and by 0.34 in the browser harness where the wallpaper's motion is on. On a
# screen that moves a third of itself between frames, no pixel measure can tell a surface from the
# wallpaper, which is why the floor is measured where the row runs instead of being assumed - and
# why a screen above 5% is reported unmeasured rather than judged.
noisefloor(){ # name -> prints the fraction, or "UNCOMPARABLE <why>"
  local a="/tmp/shots/p5-noise-$1-a.ppm" b="/tmp/shots/p5-noise-$1-b.ppm" r n
  shot "$a"; sleep 2; shot "$b"
  r="$(same_shot "$a" "$b")"
  case "$r" in
    uncomparable*) echo "UNCOMPARABLE ${r#uncomparable }"; return 0;;
  esac
  n="${r#* }"
  if awk -v n="$n" 'BEGIN{exit !(n > 0.05)}'; then
    echo "UNCOMPARABLE the screen moves ${n} of itself with nothing pressed"
    return 0
  fi
  echo "$n"
}
lprobe(){ # name, the dock shot, the noise floor -> "opened by <route> <fraction>" or "nothing opened"
  local name="$1" dock="$2" noise="${3:-}" f="/tmp/shots/p5-palette-$1.ppm" r=""
  ser --send "DISPLAY=:0 xdotool search --class orion-shell windowactivate --sync" --timeout 20 >/dev/null 2>&1
  # ctrl+k, not ctrl+space. The deployed page binds ctrl+k to openCmd('') and ctrl+l to openLucid
  # and binds nothing at all to ctrl+space; ctrl+space exists only as an openbox keybinding, which
  # is a different path to a different surface. This row read "ctrl+space opens the search palette"
  # and pressed a key nothing binds, so it could only ever be red.
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+k" --timeout 15 >/dev/null 2>&1
  sleep 4; shot "$f"; r="$(same_shot "$dock" "$f" "$noise")"
  case "$r" in
    different*) echo "opened by ctrl+k (${r#different })"; return 0;;
    uncomparable*) echo "UNCOMPARABLE ctrl+space (${r#uncomparable })"; return 2;;
  esac
  ser --send "DISPLAY=:0 xdotool keydown Super_L" --timeout 10 >/dev/null 2>&1
  sleep 1
  ser --send "DISPLAY=:0 xdotool keyup Super_L" --timeout 10 >/dev/null 2>&1
  sleep 4; shot "$f"; r="$(same_shot "$dock" "$f" "$noise")"
  case "$r" in
    different*) echo "opened by Super (${r#different })"; return 0;;
    uncomparable*) echo "UNCOMPARABLE Super (${r#uncomparable })"; return 2;;
  esac
  echo "nothing opened (ctrl+k left the desktop unchanged)"
  return 1
}
# Two surfaces, two routes, and this block names each by what it presses. ctrl+k is the page's
# own binding and opens its command palette; the row that measures it is `palette-<size>`.
# The launcher's keyboard route is not a page key at all: openbox binds W-d and W-space to
# `echo launcher > /tmp/orion-shell.fifo`, the shell presses the top bar's button by id, and the
# row that measures that is `shell-command`, in the fifo block further down. Super+Space is bound
# in the page to openSearch, which closes the launcher before it draws - so a row that pressed it
# and expected a launcher could only ever be red, and one did, for three runs.
#
LB_X_RTL=1390
LB_X_LTR=50
LB_Y=34
LB_SERIAL="${LB_SERIAL:-/tmp/serial.log}"
lbtnprobe(){ # name, the dock shot, the noise floor -> "opened by the launcher button <fraction>"
  local name="$1" dock="$2" noise="${3:-}" f="/tmp/shots/p5-launcher-btn-$1.ppm" r="" side x why=""
  side="$(lbtn_side "$LB_SERIAL")"
  case "$side" in
    rtl) x="$LB_X_RTL"; why="the session reads right to left, so the bar is mirrored and the button is on the right" ;;
    ltr) x="$LB_X_LTR"; why="the session reads left to right, so the button is on the left" ;;
    *)   echo "UNCOMPARABLE the launcher button (the boot log names no session language, so which side the bar put the button on is not known - pressing a side would be a guess that reads as a product failure)"; return 2 ;;
  esac
  # A warp and a click in one invocation can reach the page with no pointer motion before the
  # click, and WebKit then hit-tests a pointer that never moved. Move, let it land, then click.
  ser --send "DISPLAY=:0 xdotool mousemove $x $LB_Y" --timeout 15 >/dev/null 2>&1
  sleep 1
  ser --send "DISPLAY=:0 xdotool click 1" --timeout 15 >/dev/null 2>&1
  sleep 4; shot "$f"; r="$(same_shot "$dock" "$f" "$noise")"
  case "$r" in
    different*) echo "opened by the launcher button at $x,$LB_Y, where $why (${r#different })"; return 0;;
    uncomparable*) echo "UNCOMPARABLE the launcher button (${r#uncomparable })"; return 2;;
  esac
  echo "nothing opened (the launcher button at $x,$LB_Y left the desktop unchanged, and $why)"
  return 1
}
dockshot(){ # name, WxH -> "mode|geometry|palette-probe|button-probe"
  # Set the mode with no wait (it is fire-and-forget), then ask for the size that was
  # actually reached: two short lines instead of one long one that also waited for a
  # marker it contained.
  setmode "$2"
  sleep 6
  shot "/tmp/shots/p5-dock-$1.ppm"
  local mode geom probe
  mode="$(ask XRMODE 'echo "XRMODE_${TAG}=$(DISPLAY=:0 xdotool getdisplaygeometry 2>/dev/null | tr " " x)"')"
  geom="$(dockgeom)"
  local noise bprobe
  noise="$(noisefloor "$1")"
  # what holds the keyboard at this size, before the row presses anything: "at every size" is part of
  # the claim about the keyboard, so the size it was read at is on the record
  echo "DOCK-FOCUS $1: $(ask DKFN 'echo "DKFN_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus getwindowname 2>/dev/null)"')"
  probe="$(lprobe "$1" "/tmp/shots/p5-dock-$1.ppm" "$noise")"
  ser --send "DISPLAY=:0 xdotool key Escape" --timeout 10 >/dev/null 2>&1
  sleep 1
  bprobe="$(lbtnprobe "$1" "/tmp/shots/p5-dock-$1.ppm" "$noise")"
  ser --send "DISPLAY=:0 xdotool key Escape" --timeout 10 >/dev/null 2>&1
  echo "${mode:-}|${geom:-}|${probe:-}|${bprobe:-}"
}
dockclaim(){ # name, asked, "mode|geometry|probe"
  local name="$1" asked="$2" got="$3" mode geom probe bprobe scrw scrh x y w h over
  mode="${got%%|*}"; got="${got#*|}"
  geom="${got%%|*}"; got="${got#*|}"
  probe="${got%%|*}"; bprobe="${got#*|}"
  if [ "$mode" = "$asked" ]; then
    claim "dock-$asked" "the dock is captured at $asked in the booted session" "p5-dock-$name.png" "proven"
  else
    claim "dock-$asked" "the dock captured at $asked (the display gave ${mode:-nothing})" "p5-dock-$name.png" "limit"
  fi
  scrw="${mode%x*}"; scrh="${mode#*x}"
  IFS=, read -r x y w h <<< "${geom}"
  case "${x}${y}${w}${h}" in
    ""|*[!0-9]*)
      claim "dock-inside-$name" "the shell window that carries the dock is inside the ${mode:-?} screen (not measured: its geometry was [${geom:-nothing}], which is not four numbers)" "p5-dock-$name.png" "unproven" ;;
    *)
      # Both halves of this comparison have to be numbers before they are compared. The
      # mode came from the display and the geometry from the window; when either was not
      # a number the test printed "[: 1440x900: integer expression expected" and then
      # judged the window anyway.
      case "${scrw}:${scrh}" in
        *[!0-9:]*)
          claim "dock-inside-$name" "the shell window that carries the dock is inside the ${mode:-?} screen (not measured: the display reported [${mode:-nothing}], which is not a width x height)" "p5-dock-$name.png" "unproven" ;;
        *)
          right=$((x + w - scrw)); [ "$right" -lt 0 ] && right=0
          over=$((y + h - scrh)); [ "$over" -lt 0 ] && over=0
          why=""
          [ "$x" -lt 0 ] && why="${why}its left edge is ${x} px off the screen; "
          [ "$y" -lt 0 ] && why="${why}its top edge is ${y} px off the screen; "
          [ "$right" -gt 0 ] && why="${why}its right edge is ${right} px past the screen; "
          [ "$over" -gt 0 ] && why="${why}its bottom edge is ${over} px below the screen; "
          if [ -z "$why" ]; then
            claim "dock-inside-$name" "at ${mode} the shell window (which carries the dock on its bottom edge) measures ${w}x${h} at ${x},${y} and is inside the screen" "p5-dock-$name.png" "proven"
          else
            claim "dock-inside-$name" "at ${mode} the shell window measures ${w}x${h} at ${x},${y}, and ${why}so the dock is off it" "p5-dock-$name.png" "failed"
          fi ;;
      esac ;;
  esac
  # Two rows, because these are two routes and two claims. The pixel measure says a surface
  # appeared; which surface it was is in the frame, not in the fraction.
  case "$probe" in
    UNCOMPARABLE*) claim "palette-$name" "pressing ctrl+k at $asked changes the screen (not measured: ${probe#UNCOMPARABLE })" "p5-palette-$name.png" "unproven" ;;
    opened*) claim "palette-$name" "ctrl+k opens the command palette at $asked (the page binds it to openCmd; the screen changed by ${probe#opened by super+space (})" "p5-palette-$name.png" "proven" ;;
    "")      claim "palette-$name" "pressing ctrl+k at $asked changes the screen (the probe never ran, so nothing is known about it)" "p5-palette-$name.png" "unproven" ;;
    *)       claim "palette-$name" "pressing ctrl+k at $asked changes the screen (${probe})" "p5-palette-$name.png" "failed" ;;
  esac
  case "$bprobe" in
    UNCOMPARABLE*) claim "launcher-btn-$name" "pressing the bar's launcher button at $asked changes the screen (not measured: ${bprobe#UNCOMPARABLE })" "p5-launcher-btn-$name.png" "unproven" ;;
    opened*) claim "launcher-btn-$name" "the launcher opens from its taskbar button at $asked (the screen changed by ${bprobe#opened by the launcher button (})" "p5-launcher-btn-$name.png" "proven" ;;
    "")      claim "launcher-btn-$name" "pressing the bar's launcher button at $asked changes the screen (the probe never ran, so nothing is known about it)" "p5-launcher-btn-$name.png" "unproven" ;;
    *)       claim "launcher-btn-$name" "the launcher opens from its taskbar button at $asked (${bprobe})" "p5-launcher-btn-$name.png" "failed" ;;
  esac
}
# ---- does a key reach the page at all? ----
# orion-shell.py builds its window with set_accept_focus(False), set_keep_below(True) and a DESKTOP
# type hint, so the window manager is told not to give it keyboard focus. The shell's shortcuts are
# a document keydown listener, and a key that is never delivered to the window never reaches it -
# which would make the whole shortcut table dead on an installed machine. This prints what holds
# input focus and what the same key does before and after a focus call that goes past the window
# manager, so the conclusion rests on a difference rather than on one run. It emits no claim: it is
# an instrument, and the frames are the evidence.
focusprobe(){
  local sid fid0 nm0 fid1 nm1 nz r f="/tmp/shots"
  mkdir -p "$f"
  sid="$(ask FSID 'echo "FSID_${TAG}=$(DISPLAY=:0 xdotool search --class orion-shell 2>/dev/null | head -1)"')"
  fid0="$(ask FID0 'echo "FID0_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus 2>/dev/null)"')"
  nm0="$(ask FNM0 'echo "FNM0_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus getwindowname 2>/dev/null)"')"
  echo "FOCUS-PROBE shell-window=${sid:-none} focused-before=${fid0:-none} name-before=${nm0:-none}"
  shot "$f/p6-focus-a0.ppm"; sleep 2; shot "$f/p6-focus-a1.ppm"
  nz="$(same_shot "$f/p6-focus-a0.ppm" "$f/p6-focus-a1.ppm")"; nz="${nz#* }"
  P6_NOISE="$nz"   # the same screen's noise floor, for the probe that runs next
  # ctrl+k, not ctrl+space. The deployed page binds ctrl+k to openCmd('') and ctrl+l to openLucid
  # and binds nothing at all to ctrl+space; ctrl+space exists only as an openbox keybinding, which
  # is a different path to a different surface. This row read "ctrl+space opens the search palette"
  # and pressed a key nothing binds, so it could only ever be red.
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+k" --timeout 15 >/dev/null 2>&1
  sleep 4; shot "$f/p6-focus-a2.ppm"
  r="$(same_shot "$f/p6-focus-a1.ppm" "$f/p6-focus-a2.ppm" "$nz")"
  echo "FOCUS-PROBE keys-before-focus ctrl+space: ${r#* } (${r%% *}) [p6-focus-a2.png]"
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers Escape" --timeout 10 >/dev/null 2>&1
  sleep 1
  if [ -n "${sid:-}" ]; then
    ser --send "DISPLAY=:0 xdotool windowfocus --sync $sid" --timeout 15 >/dev/null 2>&1
  else
    echo "FOCUS-PROBE the shell window was not found, so no focus call was made"
  fi
  # the read-back: a focus call that silently did nothing would look exactly like a page that drops
  # the key, and that is the confusion this probe exists to remove
  fid1="$(ask FID1 'echo "FID1_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus 2>/dev/null)"')"
  nm1="$(ask FNM1 'echo "FNM1_${TAG}=$(DISPLAY=:0 xdotool getwindowfocus getwindowname 2>/dev/null)"')"
  echo "FOCUS-PROBE focused-after=${fid1:-none} name-after=${nm1:-none} (focus call on ${sid:-nothing})"
  shot "$f/p6-focus-b0.ppm"; sleep 2; shot "$f/p6-focus-b1.ppm"
  # ctrl+k, not ctrl+space. The deployed page binds ctrl+k to openCmd('') and ctrl+l to openLucid
  # and binds nothing at all to ctrl+space; ctrl+space exists only as an openbox keybinding, which
  # is a different path to a different surface. This row read "ctrl+space opens the search palette"
  # and pressed a key nothing binds, so it could only ever be red.
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+k" --timeout 15 >/dev/null 2>&1
  sleep 4; shot "$f/p6-focus-b2.ppm"
  r="$(same_shot "$f/p6-focus-b1.ppm" "$f/p6-focus-b2.ppm" "$nz")"
  echo "FOCUS-PROBE keys-after-focus ctrl+space: ${r#* } (${r%% *}) [p6-focus-b2.png]"
  # A bare space reaches the page (it activated the focused power button in run 207), so what is in
  # doubt is the modifier, not the delivery. Two more ctrl combinations with visible effects say
  # which: the overview (Ctrl+Alt+O) and snap-left (Ctrl+Alt+Left), both documented in the shell's
  # own shortcut table as the fallbacks for Super.
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers Escape" --timeout 10 >/dev/null 2>&1
  sleep 1; shot "$f/p6-focus-c0.ppm"
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+alt+o" --timeout 15 >/dev/null 2>&1
  sleep 4; shot "$f/p6-focus-c1.ppm"
  r="$(same_shot "$f/p6-focus-c0.ppm" "$f/p6-focus-c1.ppm" "$nz")"
  echo "FOCUS-PROBE keys ctrl+alt+o (overview): ${r#* } (${r%% *}) [p6-focus-c1.png]"
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers Escape" --timeout 10 >/dev/null 2>&1
  sleep 1; shot "$f/p6-focus-d0.ppm"
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+alt+Left" --timeout 15 >/dev/null 2>&1
  sleep 4; shot "$f/p6-focus-d1.ppm"
  r="$(same_shot "$f/p6-focus-d0.ppm" "$f/p6-focus-d1.ppm" "$nz")"
  echo "FOCUS-PROBE keys ctrl+alt+Left (snap): ${r#* } (${r%% *}) [p6-focus-d1.png]"
  # and a bare space, which is the control: run 207 showed it reaches the page
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers Escape" --timeout 10 >/dev/null 2>&1
  sleep 1; shot "$f/p6-focus-e0.ppm"
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers space" --timeout 15 >/dev/null 2>&1
  sleep 3; shot "$f/p6-focus-e1.ppm"
  r="$(same_shot "$f/p6-focus-e0.ppm" "$f/p6-focus-e1.ppm" "$nz")"
  echo "FOCUS-PROBE keys space alone (control): ${r#* } (${r%% *}) [p6-focus-e1.png]"
}
# ---- can the shell be driven by name? ----
# /tmp/orion-shell.fifo accepted lines and threw them away for a night: it evaluated
# window.orionCommand, which the page never had, so the && guard turned every line into a no-op and two
# openbox keybindings did nothing. The fix makes each command press a control by id and return a
# verdict. This proves it from outside, three ways at once: the launcher visibly opens, the shell says
# what it did in its own log, and a name nobody implemented is refused by name rather than swallowed.
# Wait for the shell to say what it did with a command, and say how long that took. A fixed sleep
# here was the whole of the shell-command row's evidence: on run 52645634462, 2026-12-30 the log read
# "dispatched=yes", then the shell's own "no-answer=3s dispatched=yes page-alive=12s", and THEN
# "command=launcher result=opened" - the page answered, more than three seconds after dispatch, and
# the row had already taken its one reading and called the page silent. A row that asks whether the
# page answered must wait for the answer it is asking about, and name how long it waited.
wait_for_result(){ # log pattern [seconds] -> "<waited>:<line>"
  local log="$1" pat="$2" secs="${3:-15}" w=0 line=""
  while [ "$w" -lt "$secs" ]; do
    line="$(grep -a -o "$pat" "$log" 2>/dev/null | tail -1)"
    [ -n "$line" ] && break
    sleep 1; w=$((w+1))
  done
  printf '%s:%s\n' "$w" "${line:-}"
}
fifoprobe(){ # noise floor -> prints two FIFO-PROBE lines
  local noise="${1:-}" a=/tmp/shots/p7-fifo-a.ppm b=/tmp/shots/p7-fifo-b.ppm c=/tmp/shots/p7-fifo-c.ppm r out1 out2
  shot "$a"
  ser --send "printf 'launcher\\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
  # The answer, waited for, and the frame taken after it: a picture of the launcher that was shot
  # before the page opened it proves nothing either way.
  local WAIT WAITED
  WAIT="$(wait_for_result /tmp/serial.log 'ORION_SHELL command=launcher result=[a-z:#]*' 15)"
  WAITED="${WAIT%%:*}"; out1="${WAIT#*:}"
  sleep 1; shot "$b"
  # Whether the page was still answering when the command arrived, and whether its own process
  # died before it. Run 50587216733 recorded "dispatched=yes" and then nothing at all, and the log
  # had no way to say that the page had stopped minutes earlier.
  local alive dead gate dispatched
  alive="$(grep -a -o 'ORION_SHELL command=launcher page-alive=[a-z0-9]*' /tmp/serial.log 2>/dev/null | tail -1)"
  dead="$(grep -a -o 'ORION_SHELL web-process-terminated[^|]*' /tmp/serial.log 2>/dev/null | tail -1)"
  # The host's own gate, and whether it dispatched at all. Run 51121525607 wrote
  # "command=launcher page-alive=272s" and nothing after it: the host refused to send the command
  # because its liveness reading was stale, and this row called that "the command was swallowed".
  # A row that names the launcher has to say whether the launcher was ever asked.
  gate="$(grep -a -o 'ORION_SHELL command=launcher page-dead[^|]*' /tmp/serial.log 2>/dev/null | tail -1)"
  dispatched="$(grep -a -o 'ORION_SHELL command=launcher dispatched=yes' /tmp/serial.log 2>/dev/null | tail -1)"
  r="$(same_shot "$a" "$b" "$noise")"
  echo "FIFO-PROBE launcher: ${r#* } (${r%% *}) waited=[${WAITED}s] log=[${out1:-nothing}] alive=[${alive:-nothing}] gate=[${gate:-none}] dead=[${dead:-nothing}] [p7-fifo-b.png]"
  ser --send "printf 'not-a-command\\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
  sleep 2; shot "$c"
  out2="$(grep -a -o 'ORION_SHELL command=not-a-command refused=unknown[^|]*' /tmp/serial.log 2>/dev/null | tail -1)"
  echo "FIFO-PROBE unknown: log=[${out2:-nothing}] [p7-fifo-c.png]"
  case "$out1" in
    *result=opened*) claim "shell-command" "a line in the control fifo presses the launcher and the shell says so (${out1}; the screen changed by ${r#* })" "p7-fifo-b.png" "proven" ;;
    *page-dead*)     claim "shell-command" "a line in the control fifo presses the launcher (the shell refused to send it, so the launcher was never asked: ${out1}${alive:+; ${alive}}${dead:+; ${dead}})" "p7-fifo-b.png" "could-not-measure" ;;
    "")
      if [ -n "$gate" ]; then
        # The host's liveness gate, not the launcher, is what this run measured.
        claim "shell-command" "a line in the control fifo presses the launcher (the shell's own liveness reading was stale, so it refused to dispatch and the launcher was never asked: ${gate}${alive:+; ${alive}})" "p7-fifo-b.png" "could-not-measure"
      elif [ -n "$dispatched" ]; then
        claim "shell-command" "a line in the control fifo presses the launcher and the shell says so (it was dispatched to the page and the page answered nothing in ${WAITED}s, which is the defect this row exists for: ${dispatched}${alive:+; ${alive}})" "p7-fifo-b.png" "failed"
      else
        claim "shell-command" "a line in the control fifo presses the launcher (the shell wrote nothing at all about it: not received, not dispatched, not refused)" "p7-fifo-b.png" "failed"
      fi ;;
    *)               claim "shell-command" "a line in the control fifo presses the launcher and the shell says so (${out1})" "p7-fifo-b.png" "failed" ;;
  esac
  case "$out2" in
    *refused=unknown*) claim "shell-command-refused" "a command nobody implemented is refused by name in the shell's log (${out2})" "p7-fifo-c.png" "proven" ;;
    "")                claim "shell-command-refused" "a command nobody implemented is refused by name in the shell's log (the shell said nothing about it, so a stale keybinding would go quiet again)" "p7-fifo-c.png" "failed" ;;
    *)                 claim "shell-command-refused" "a command nobody implemented is refused by name in the shell's log (${out2})" "p7-fifo-c.png" "failed" ;;
  esac
}
GOT_BIG="$(dockshot big 1440x900)"
# at 1440x900, and before the small mode is set, because the probe reads what the key does on the
# screen the row above it just measured
focusprobe
# the same screen, driven by name instead of by key or by position
# ---- the panel's own numbers ----
# The rows above measure a file. This measures what a person reads. Two verdict functions rather
# than one, because the second read asks a different question, and both are driven with a
# matching stub, a mismatching one and an empty one by build/check-perf-panel.py: a verdict that
# can only say "proven" is not a verdict.
perfpanel_verdict(){ # panel-json, kernel-governors, kernel-online -> "proven|limit|failed|unproven: why"
  python3 - "$1" "$2" "$3" <<'PY'
import json, sys
panel, govs, online = (sys.argv[1:4] + ['', '', ''])[:3]

def out(v, why):
    print('%s: %s' % (v, why))
    sys.exit(0)

if not panel.strip():
    out('unproven', 'the shell answered nothing when asked for the panel rows')
if panel.startswith(('no:', 'err:')):
    out('unproven', 'the panel was not there to read (%s)' % panel)
try:
    rows = json.loads(panel)
except ValueError:
    out('unproven', 'the shell answered something that is not JSON (%s)' % panel[:80])
pgov = (rows.get('pgov') or '').strip()
pcpu = (rows.get('pcpu') or '').strip()
want = [g for g in (govs or '').replace(',', ' ').split() if g]
online = (online or '').strip()
if not online.isdigit():
    out('unproven', 'the kernel online count could not be read (the panel says %r)' % pcpu)
if not pcpu.startswith(online + ' /'):
    out('failed', 'the panel says %r and the kernel says %s processors online' % (pcpu, online))
if not want:
    out('limit', 'the panel\'s processor count is the kernel\'s (%s); this kernel exposes no governor, so the governor row (%r) had nothing to compare against' % (pcpu, pgov))
missing = [g for g in want if g not in pgov]
if missing:
    out('failed', 'the panel says governor %r and the kernel says %s' % (pgov, ','.join(want)))
out('proven', 'panel governor %r and %r against the kernel %s, %s online' % (pgov, pcpu, ','.join(want), online))
PY
}
perfpanel_nodata_verdict(){ # panel-json page-state-json -> "proven|failed|unproven: why"
  # THE MARKER IS THE POINT, NOT THE ABSENCE OF DIGITS. The page is built to keep showing the copy it
  # read at boot when the machine has no file - "A COPY IS NOT A READING ... offered as a cache:
  # marked, with the reason the machine was not asked or did not answer, and with the time the machine
  # itself read it" (index.html, perfFromHost). Run 52607354668, 2026-12-29: with the profile moved
  # away the panel showed exactly that marked copy - "2 / 2 online ... read previously from the machine,
  # not now ... 2026-12-29T21:02:50+0000" - and this row failed it for showing the digits. The rows are
  # localized, so the marker cannot be grepped: the page's own PERF.cached flag is read instead, and
  # the row fails only a copy presented as if it were a live reading.
  python3 - "$1" "${2:-}" <<'NODATA'
import json, re, sys
panel = sys.argv[1] if len(sys.argv) > 1 else ''
state = sys.argv[2] if len(sys.argv) > 2 else ''


def out(v, why):
    print('%s: %s' % (v, why))
    sys.exit(0)


if not panel.strip():
    out('unproven', 'the shell answered nothing for the second read')
if panel.startswith(('no:', 'err:')):
    out('unproven', 'the panel was not there to read (%s)' % panel)
try:
    rows = json.loads(panel)
except ValueError:
    out('unproven', 'the shell answered something that is not JSON (%s)' % panel[:80])
st = None
if state.strip() and not state.startswith(('no:', 'err:')):
    try:
        st = json.loads(state)
    except ValueError:
        st = None
cpu = (rows.get('pcpu') or '').strip()
gov = (rows.get('pgov') or '').strip()
looks_live = bool(re.search(r'\d+\s*/\s*\d+', cpu)) or ('performance' in gov.lower())
if st is None:
    out('unproven', 'the page did not say what it is showing (%s), so a marked copy cannot be told '
                    'from a live reading; the rows are %r / %r' % (state or 'nothing', cpu, gov))
if not st.get('has'):
    out('proven', 'with the profile moved away the panel shows no reading at all (%r / %r)' % (cpu, gov))
if st.get('cached'):
    out('proven', 'with the profile moved away the panel shows the copy it read earlier and says so: '
                  'its own state marks it cached, with the reason %r, and the rows are %r / %r'
        % (str(st.get('why') or '')[:120], cpu, gov))
if looks_live:
    out('failed', 'with no profile on disk the panel shows a reading it does not mark as a copy '
                  '(%r / %r, page state %s)' % (cpu, gov, json.dumps(st)[:160]))
out('proven', 'with the profile moved away the panel shows no reading (%r / %r)' % (cpu, gov))
NODATA
}
fifoprobe "${P6_NOISE:-}"

# ---- performance: the panel's own numbers ----
# The image writes the profile; this asks the panel, in the same breath, whether it is showing
# what the kernel says. Both sides are read here - the kernel's governor and online count from
# the guest, the panel's rows from the page - and the comparison happens where both live.
PERF_SYS_GOV="$(ask ORIONPERFGOV 'cat /sys/devices/system/cpu/cpufreq/policy*/scaling_governor 2>/dev/null | sort -u | tr "\n" " "')"
PERF_SYS_ON="$(ask ORIONPERFON 'nproc')"
ser --send "printf 'perfpanel\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
sleep 4
PERF_PANEL_OPEN="$(grep -a -o 'ORION_SHELL command=perfpanel result=[a-z:#]*' /tmp/serial.log 2>/dev/null | tail -1)"
ser --send "printf 'perfread\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
sleep 2
PERF_PANEL="$(grep -a -o 'ORION_SHELL command=perfread result=.*' /tmp/serial.log 2>/dev/null | tail -1 | sed 's/.*result=//')"
echo "perf panel: open=[${PERF_PANEL_OPEN:-nothing}] kernel governor=[${PERF_SYS_GOV:-none}] online=[${PERF_SYS_ON:-?}]"
echo "perf panel rows: ${PERF_PANEL:-nothing}"
PERF_PANEL_LINE="$(perfpanel_verdict "$PERF_PANEL" "$PERF_SYS_GOV" "$PERF_SYS_ON")"
case "${PERF_PANEL_LINE%%:*}" in
  proven) claim "perf-panel" "the Settings > Performance panel shows the machine's own numbers (${PERF_PANEL_LINE#*: })" "serial.log" "proven" ;;
  limit)  claim "perf-panel" "the Settings > Performance panel shows the machine's own processor count (${PERF_PANEL_LINE#*: })" "serial.log" "limit" ;;
  failed) claim "perf-panel" "the Settings > Performance panel shows the machine's own numbers (${PERF_PANEL_LINE#*: })" "serial.log" "failed" ;;
  *)      claim "perf-panel" "the Settings > Performance panel shows the machine's own numbers (${PERF_PANEL_LINE#*: })" "serial.log" "unproven" ;;
esac
# The other half of the same fact: a panel that keeps the number after the source is gone is a
# panel showing a stale reading, which is the one thing this row exists to prevent.
ask ORIONPERFAWAY 'mv /run/orion/performance.json /run/orion/performance.json.away 2>/dev/null; echo "ORIONPERFAWAY_${TAG}=moved"' >/dev/null 2>&1
ser --send "printf 'perfpanel\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
sleep 4
ser --send "printf 'perfread\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
sleep 2
PERF_PANEL2="$(grep -a -o 'ORION_SHELL command=perfread result=.*' /tmp/serial.log 2>/dev/null | tail -1 | sed 's/.*result=//')"
ser --send "printf 'perfstate\n' > /tmp/orion-shell.fifo" --timeout 10 >/dev/null 2>&1
sleep 2
PERF_STATE2="$(grep -a -o 'ORION_SHELL command=perfstate result=.*' /tmp/serial.log 2>/dev/null | tail -1 | sed 's/.*result=//')"
echo "perf panel with no profile: ${PERF_PANEL2:-nothing}"
echo "perf panel's own state with no profile: ${PERF_STATE2:-nothing}"
PERF_PANEL2_LINE="$(perfpanel_nodata_verdict "$PERF_PANEL2" "$PERF_STATE2")"
case "${PERF_PANEL2_LINE%%:*}" in
  proven) claim "perf-panel-nodata" "with the profile moved away the panel stops showing a reading instead of keeping the last one (${PERF_PANEL2_LINE#*: })" "serial.log" "proven" ;;
  failed) claim "perf-panel-nodata" "with the profile moved away the panel stops showing a reading instead of keeping the last one (${PERF_PANEL2_LINE#*: })" "serial.log" "failed" ;;
  *)      claim "perf-panel-nodata" "with the profile moved away the panel stops showing a reading instead of keeping the last one (${PERF_PANEL2_LINE#*: })" "serial.log" "unproven" ;;
esac
ask ORIONPERFBACK 'mv /run/orion/performance.json.away /run/orion/performance.json 2>/dev/null; echo "ORIONPERFBACK_${TAG}=back"' >/dev/null 2>&1
GOT_SMALL="$(dockshot small 1440x640)"
echo "dock shots: 1440x900 -> ${GOT_BIG:-nothing}; 1440x640 -> ${GOT_SMALL:-nothing}"
dockclaim big 1440x900 "$GOT_BIG"
dockclaim small 1440x640 "$GOT_SMALL"

# ---- the same desktop in the light theme ----
# A tile can be legible on a saturated dark tile and vanish on a pale one, so one frame is not the
# proof. The shell's only supported switch is its own terminal command and the boot test has no app
# launcher, so this opens the terminal from the keyboard and types it. The claim is not "I typed
# it": the frame has to move the way a light theme moves it, measured against the dark frame of the
# same screen with the same measure the shot listing uses. A typed command that did nothing is
# unmeasured, never a pass - the same rule as the OCR row.
lightdesk(){
  # Back to the desktop's own size first: the dock shots left the display at 1440x640, and two
  # frames of different sizes are not a like-for-like comparison. The reference frame is taken
  # here, in dark, seconds before the light one, so the only thing between them is the command.
  setmode 1440x900
  sleep 6
  shot /tmp/shots/94-dark-reference.ppm
  # Ctrl+K is the shell's own command palette (bound in index.html, openCmd), and the terminal is
  # the app whose builtin set includes "theme dark|light" (CMDS in index.html). Typing into the
  # palette and pressing Return is the same route a person takes; no launcher coordinates to guess.
  ser --send "DISPLAY=:0 xdotool key --clearmodifiers ctrl+k" --timeout 15 >/dev/null 2>&1
  sleep 3
  ser --send "DISPLAY=:0 xdotool type --delay 120 term" --timeout 15 >/dev/null 2>&1
  sleep 2
  ser --send "DISPLAY=:0 xdotool key Return" --timeout 15 >/dev/null 2>&1
  sleep 6
  ser --send "DISPLAY=:0 xdotool type --delay 120 'theme light'" --timeout 15 >/dev/null 2>&1
  sleep 1
  ser --send "DISPLAY=:0 xdotool key Return" --timeout 15 >/dev/null 2>&1
  sleep 3
  shot /tmp/shots/95-light-desktop.ppm
  # back to dark for everything after this point, which was measured in dark
  ser --send "DISPLAY=:0 xdotool type --delay 120 'theme dark'" --timeout 15 >/dev/null 2>&1
  ser --send "DISPLAY=:0 xdotool key Return" --timeout 15 >/dev/null 2>&1
  sleep 2
  ser --send "DISPLAY=:0 xdotool key Escape" --timeout 10 >/dev/null 2>&1
}
lightdesk
LIGHT_MEASURE="$(python3 - 94-dark-reference 95-light-desktop <<'LIT'
import glob, os, sys
from PIL import Image
def lit(path):
    im = Image.open(path).convert('RGB').resize((200, 120))
    px = list(im.getdata())
    return sum(1 for r, g, b in px if r + g + b > 45) / float(len(px))
def find(name):
    hits = [p for p in glob.glob('/tmp/shots/*.ppm') if os.path.basename(p).startswith(name)]
    return sorted(hits)[0] if hits else ''
a, b = sys.argv[1], sys.argv[2]
pa, pb = find(a), find(b)
if not pa or not pb:
    print('MISSING %s=%s %s=%s' % (a, pa or 'none', b, pb or 'none'))
else:
    print('%.3f %.3f' % (lit(pa), lit(pb)))
LIT
)"
LIT_DARK="$(echo "$LIGHT_MEASURE" | awk '{print $1}')"
LIT_LIGHT="$(echo "$LIGHT_MEASURE" | awk '{print $2}')"
if [ -n "$LIT_LIGHT" ] && [ "$LIT_DARK" != "MISSING" ] && python3 -c "import sys; sys.exit(0 if float('$LIT_LIGHT') - float('$LIT_DARK') >= 0.05 else 1)"; then
  claim "light-desktop" "the desktop draws in the light theme too (typed 'theme light' in the shell's terminal; the frame's lit fraction went ${LIT_DARK} -> ${LIT_LIGHT})" "95-light-desktop.png" "proven"
elif [ -n "$LIT_LIGHT" ] && [ "$LIT_DARK" != "MISSING" ]; then
  claim "light-desktop" "the desktop draws in the light theme too (typed 'theme light' in the shell's terminal and the frame did not change: lit fraction ${LIT_DARK} -> ${LIT_LIGHT}, so nothing is known about the light theme)" "95-light-desktop.png" "unproven"
else
  claim "light-desktop" "the desktop draws in the light theme too (the frames could not be read: ${LIGHT_MEASURE:-no answer}, so nothing is known about the light theme)" "" "unproven"
fi


# The same mode again, for the same reason: the dock and light-theme stages in between move the
# display, and two frames of different sizes are not a comparison.
setmode 1440x900
sleep 6
CLOCK_B_HOST="$(date +%s)"
CLOCK_B="$(ask CLOCKB 'printf "CLOCKB_${TAG}=%s|%s|%s|%s|%s|%s" "$(date +%s)" "$(date -u +%H:%M:%S)" "$(date +%H:%M:%S)" "$(cat /etc/timezone 2>/dev/null)" "$(hwclock -r 2>/dev/null | tail -1)" "$(systemctl is-active systemd-timesyncd 2>&1)"')"
shot /tmp/shots/97-clock-b.ppm
flush_shots
# What the two readings and the two frames say together. The three answers are different
# defects and the row names which one it is: the machine's clock moves and the screen's
# does not (the session pins what it shows), neither moves (nothing is keeping time), or
# both move and the display is offset from the host (a timezone, or an unsynced RTC).
CLOCK_PX="$(python3 - "$OUT/96-clock-a.png" "$OUT/97-clock-b.png" <<'PYCLK' 2>/dev/null || echo unread
import sys
from PIL import Image
try:
    a = Image.open(sys.argv[1]).convert('RGB'); b = Image.open(sys.argv[2]).convert('RGB')
except Exception:
    print('unread'); raise SystemExit
# Where the clock is depends on the layout, so look at both bottom corners instead of one
# fixed box. The old box was x 0.25-0.35 of the frame, which on run 49243859718's Arabic
# desktop is empty wallpaper: the clock widget sits at x 0.01-0.24, reading ١م ٢٣ث and then
# ١٢م ٤٣ث, and the check called a moving clock "same" because it was photographing nothing.
# The threshold is pixels, not a fraction: the widget's own text changing is about a hundred
# pixels, which is 0.25% of that crop and would never clear a 0.5% bar.
def crop(im, x0, x1):
    w, h = im.size
    return im.crop((int(w * x0), int(h * 0.85), int(w * x1), int(h * 0.98)))
def changed(ca, cb):
    if ca.size != cb.size:
        return -1
    return sum(1 for p, q in zip(ca.getdata(), cb.getdata()) if p != q)
left = changed(crop(a, 0.0, 0.25), crop(b, 0.0, 0.25))
right = changed(crop(a, 0.75, 1.0), crop(b, 0.75, 1.0))
if left < 0 and right < 0:
    print('unread'); raise SystemExit
best, where = (left, 'bottom left') if left >= right else (right, 'bottom right')
print(('changed %d %s' % (best, where)) if best >= 30 else ('same %d %s' % (best, where)))
PYCLK
)"
CLK_A_EPOCH="${CLOCK_A%%|*}"; CLK_B_EPOCH="${CLOCK_B%%|*}"
CLK_A_LOC="$(printf '%s' "$CLOCK_A" | cut -d'|' -f3)"; CLK_B_LOC="$(printf '%s' "$CLOCK_B" | cut -d'|' -f3)"
CLK_A_UTC="$(printf '%s' "$CLOCK_A" | cut -d'|' -f2)"; CLK_TZ="$(printf '%s' "$CLOCK_A" | cut -d'|' -f4)"
CLK_HW="$(printf '%s' "$CLOCK_A" | cut -d'|' -f5)"; CLK_TS="$(printf '%s' "$CLOCK_A" | cut -d'|' -f6)"
CLK_WHAT="clock area ${CLOCK_PX:-unread}; guest ${CLK_A_LOC:-?} -> ${CLK_B_LOC:-?} local, ${CLK_A_UTC:-?} UTC; timezone ${CLK_TZ:-unread}; hwclock ${CLK_HW:-unread}; timesyncd ${CLK_TS:-unread}"
if [ -n "$CLK_A_EPOCH" ] && [ -n "$CLK_B_EPOCH" ] && [ -n "${CLOCK_A_HOST:-}" ] && [ -n "${CLOCK_B_HOST:-}" ]; then
  CLK_HOST_D=$((CLOCK_B_HOST - CLOCK_A_HOST))
  CLK_GUEST_D=$((CLK_B_EPOCH - CLK_A_EPOCH))
  CLK_SKEW=$((CLK_A_EPOCH - CLOCK_A_HOST))
  if [ "$CLK_GUEST_D" -lt $((CLK_HOST_D - 2)) ] || [ "$CLK_GUEST_D" -gt $((CLK_HOST_D + 2)) ]; then
    claim "desktop-clock" "the desktop clock moves with the machine (the machine's clock advanced ${CLK_GUEST_D}s while the host advanced ${CLK_HOST_D}s over the same two readings, so it is not keeping time; ${CLK_WHAT})" "96-clock-a.png, 97-clock-b.png" "failed"
  elif [ "$CLOCK_PX" = unread ]; then
    claim "desktop-clock" "the desktop clock moves with the machine (not measured: the two frames could not be compared, so nothing is known about what the clock shows; ${CLK_WHAT})" "96-clock-a.png, 97-clock-b.png" "unproven"
  elif [ "${CLOCK_PX%% *}" != changed ]; then
    claim "desktop-clock" "the desktop clock moves with the machine (the machine's clock is right, but the clock on the desktop did not change between the two frames: the session is pinning the time it shows; ${CLK_WHAT})" "96-clock-a.png, 97-clock-b.png" "failed"
  else
    claim "desktop-clock" "the desktop clock moves with the machine (the machine advanced ${CLK_GUEST_D}s while the host advanced ${CLK_HOST_D}s, the clock area changed by ${CLOCK_PX#changed }, and it reads ${CLK_SKEW}s from the host; ${CLK_WHAT})" "96-clock-a.png, 97-clock-b.png" "proven"
  fi
else
  claim "desktop-clock" "the desktop clock moves with the machine (not measured: the machine's epoch was not read twice - first [${CLOCK_A:-nothing}], second [${CLOCK_B:-nothing}]; ${CLK_WHAT})" "96-clock-a.png, 97-clock-b.png" "unproven"
fi
# ---- is this actually a usable live session, or only a painted desktop? ----
# ---- programs: a Windows program runs, a .deb opens in an installer ----
# The second half of the update proof, taken here rather than at the desktop: the timer
# fires ten minutes after boot, so asking earlier would report "not fired yet" as a
# failure. Nothing is slept away unless this point is reached early.
while [ "$SECONDS" -lt 640 ]; do sleep 5; done
UPD_RAN="$(ask ORIONUPDRAN 'printf "ORIONUPDRAN_${TAG}=%s\n" "$(tail -3 /var/log/orion-update.log 2>/dev/null | tr "\n" "|")"')"
echo "update timer fired? log=${UPD_RAN:-nothing} at ${SECONDS}s"
if [ "${UPD_EN:-}" = "enabled/active" ] && [ -n "${UPD_RAN:-}" ]; then
  claim "updates-fire" "the update timer is enabled, armed and fires inside the live session (next elapse: ${UPD_NEXT:-unread}; the service wrote: ${UPD_RAN})" "serial.log" "proven"
elif [ "${UPD_EN:-}" != "enabled/active" ]; then
  # A timer whose state could not be read is not a timer that failed: reporting it as failed
  # sent a night chasing a product bug that did not exist (run 48593658394 printed
  # "it is: unread" as a failed row). Unread is could-not-measure, so it says so.
  case "${UPD_EN:-unread}" in
    unread|unknown|"")
      claim "updates-fire" "the update timer is enabled and fires (the timer's state could not be read, so nothing is known about it)" "serial.log" "unproven" ;;
    *)
      claim "updates-fire" "the update timer is enabled and fires (it is: ${UPD_EN})" "serial.log" "failed" ;;
  esac
elif [ -z "${UPD_RAN:-}" ]; then
  # The probe itself came back empty. "The service wrote nothing" and "the console did not
  # answer" both leave the same blank, and only one of them is a fact about the product.
  claim "updates-fire" "the update timer is enabled and fires (the log could not be read at all, so nothing is known about it)" "serial.log" "unproven"
else
  claim "updates-fire" "the update timer is enabled and fires (enabled and armed, but the service had written nothing to /var/log/orion-update.log by ${SECONDS}s)" "serial.log" "failed"
fi

# ---- can the machine reach the update feed? ----
# Run 207's Settings screen said "could not reach the update server: HTTP 502" while every row stayed
# green: the row above proves a LOCAL channel fires, not that the real feed answers. This asks the
# feed the way the shell asks it - the shell builds <feed>/version/orion/<os>?t=<ms> - from inside the
# machine, and records the status and the first bytes. A machine that cannot reach the internet is a
# finding about the OS, not a reason to skip the row.
UPD_URL="$(ask UPDFEEDURL 'UPDU=https://aethon-dl.aethongroup.workers.dev/version/orion/linux-deb; printf "UPDFEEDURL_${TAG}=%s\n" "$UPDU"')"
UPD_HOST="$(printf '%s' "${UPD_URL:-}" | sed -e 's#^[a-z]*://##' -e 's#/.*##')"
# three short lines, not one long one: the emulated UART mangles long commands
UPD_CODE="$(ask UPDCODE 'printf "UPDCODE_${TAG}=%s\n" "$(curl -sS -o /tmp/u.json -w %{http_code} --max-time 25 "$UPDU" 2>/tmp/u.err || echo 000)"')"
UPD_ERR="$(ask UPDERR 'printf "UPDERR_${TAG}=%s\n" "$(head -c 120 /tmp/u.err 2>/dev/null | tr "\n" " ")"')"
UPD_BODY="$(ask UPDBODY 'printf "UPDBODY_${TAG}=%s\n" "$(head -c 120 /tmp/u.json 2>/dev/null | tr "\n" " ")"')"
echo "update feed: code=${UPD_CODE:-nothing} err=${UPD_ERR:-none} body=${UPD_BODY:-none}"
case "${UPD_CODE:-}" in
  200) claim "upd-feed" "the machine reaches the update feed the shell asks, and it answers 200 (${UPD_BODY:-no body})" "serial.log" "proven" ;;
  000|000*|"")
    # 000000 is what this probe prints when curl never connected (its own "000" plus the fallback
    # echo), so the pattern has to match the six-zero form too - the first version matched only
    # "000" and the row fell through to the generic branch, which is why run 50542575693 still
    # said "HTTP 000000; no body" after the interface check went in.
    # No interface at all and a feed that will not answer are different findings, and the harness
    # used to print the second for the first.
    IFACE="$(ask IFACE 'printf "IFACE_${TAG}=%s\n" "$(ip -o link show 2>/dev/null | awk -F": " "\$2 ~ /^(eth|en|wl)/ {print \$2}" | tr "\n" "," )"')"
    case "${IFACE:-}" in
      ""|"unread") claim "upd-feed" "the machine can reach the update feed (this harness boots it with no network card, so the feed was never asked - nothing is known about it)" "serial.log" "unproven" ;;
      *) claim "upd-feed" "the machine can reach the update feed (it could not, with ${IFACE} present: ${UPD_ERR:-the request did not complete and said nothing})" "serial.log" "failed" ;;
    esac ;;

  # 429 and 5xx are the host refusing to serve this runner, not the image failing to reach it.
  # Run 51121525607 was red on HTTP 429 with an HTML error page from the feed: the image did
  # nothing wrong and the row blamed it. This state says which host said no and with what code,
  # and it counts as unmeasured, so it is neither a red nor a silent pass.
  429|5[0-9][0-9])
    claim "upd-feed" "the update feed answered the machine, so the feed could not be measured: ${UPD_HOST:-the feed host} answered HTTP ${UPD_CODE}, which is that host refusing this runner and not a fact about the image" "serial.log" "could-not-measure" ;;
  *) claim "upd-feed" "the update feed answers the machine (HTTP ${UPD_CODE}; ${UPD_BODY:-no body})" "serial.log" "failed" ;;
esac

note "programs: can a person install and run something"
if ser --send "orion" --wait "assword" --timeout 20 >/dev/null 2>&1; then
  ser --send "live" --wait "orion@" --timeout 30 >/dev/null 2>&1 || true
fi
# 1. a real Windows program, through Wine, launched the way a person would
#
# FOUR THINGS IN ORDER, AND NONE OF THEM MAY BE SKIPPED. Run 52775210203 (2026-12-30) was the first
# image this project ever built with Wine in it. The row ran `wine notepad`, waited 180 s for a
# window, saw none, and came back "unproven: a Windows program runs under Wine" - while
# /tmp/wine.log, the one file that says why, was written and never read. A row that runs a command
# and throws its answer away is judging on nothing, and this is the row that judges. So: prove a
# display, build the prefix and wait for it, run the program, quote what it said, and only then
# decide. A "no window" verdict without the program's own sentence is a refusal to answer, not an
# answer.
winprobe(){ # tag -> the guest command that prints <tag>_${TAG}=<window list>|NO-DISPLAY
  printf 'if DISPLAY=:0 wmctrl -l >/tmp/wins.$$ 2>/dev/null; then echo "%s_${TAG}=$(tr "\\n" "|" < /tmp/wins.$$)"; else echo "%s_${TAG}=NO-DISPLAY"; fi; rm -f /tmp/wins.$$' "$1" "$1"
}
# The verdict, in one place, so it can be tested against both cases without a machine
# (build/tests/programs-wine-row.sh): a missing display or a prefix that never finished is a
# could-not-measure, and only a display that works with a prefix that is ready lets a missing
# window be a fact about Wine.
wine_row_verdict(){ # display(ok|none|unread) prefix(ready|waiting|unread) window(yes|no|unread) log -> "<state>: <sentence>"
  local d="${1:-}" p="${2:-}" w="${3:-}" log="${4:-}" prog="${PROG:-notepad}"
  # THREE WORLDS THAT LOOK ALIKE FROM A DISTANCE, AND MUST NOT. A probe that is not on the image fails
  # every run and would say "could-not-measure" for ever, which reads as scrupulous honesty and tells
  # nobody the instrument is missing. A machine with no X is not a broken probe. A probe that answers
  # something unreadable is not a machine with no X. Each gets its own sentence, and the tool and its
  # version go in all of them, so a later argument about a missing window can be settled by asking
  # whether the instrument was there at all.
  case "$d" in
    ok) ;;
    probe-missing) printf 'failed: the image carries no window probe (%s), which is the tool this row needs to prove a display and to see a window; the row cannot judge Wine without it\n' "${PROBE_NEEDS:-wmctrl}"; return 0 ;;
    no-x) printf 'could-not-run: %s is on the image and DISPLAY=:0 has no X server, so there is no desktop to open a window on - that is the machine, not Wine\n' "${PROBE_VER:-wmctrl}"; return 0 ;;
    unreadable) printf 'could-not-measure: the window probe (%s) answered something this row could not read (%s), so nothing here is a fact about Wine\n' "${PROBE_VER:-wmctrl}" "${DISPLAYPROBE_OUT:-no answer}"; return 0 ;;
    *)    printf 'could-not-measure: whether the machine had a display could not be read, so this row has nothing to judge\n'; return 0 ;;
  esac
  case "$p" in
    ready) ;;
    waiting) printf 'could-not-measure: Wine'"'"'s prefix was still being created after %ss (%s), so the program was never started and nothing here is a fact about Wine\n' "${PFX_WAIT:-300}" "${WINEBOOT_LOG:-wineboot wrote nothing}"; return 0 ;;
    *) printf 'could-not-measure: whether Wine'"'"'s prefix exists could not be read, so the program was not started\n'; return 0 ;;
  esac
  case "$w" in
    yes) printf 'proven: with a display (%s) and a prefix in place, wine %s ran a Windows program in a window of its own\n' "${DISPLAYPROBE_OUT:-display read}" "$prog" ;;
    no)
      if [ -n "$log" ]; then
        printf 'failed: the display was there (%s), the prefix was ready, and wine %s opened no window in %ss; wine'"'"'s own last lines were: %s\n' "${DISPLAYPROBE_OUT:-display read}" "$prog" "${WIN_WAIT:-180}" "$log"
      else
        printf 'failed: the display was there (%s), the prefix was ready, and wine %s opened no window in %ss and printed nothing at all\n' "${DISPLAYPROBE_OUT:-display read}" "$prog" "${WIN_WAIT:-180}"
      fi ;;
    *) printf 'could-not-measure: the window list could not be read, so nothing here is a fact about Wine\n' ;;
  esac
}
PROG=notepad
WINEPATH="$(ask WINEPATH 'echo "WINEPATH_${TAG}=$(command -v wine 2>/dev/null || echo none)|$(HOME=/home/orion wine --version 2>/dev/null | head -1)"')"
WINE_CMD="${WINEPATH%%|*}"; WINE_VER="${WINEPATH#*|}"
if [ "${WINE_CMD:-none}" = "none" ]; then
  # the shipped image carries no Wine on purpose: it arrives on the first boot of an installed
  # machine, where the .exe path is proven instead. A proof image asks for Wine and never lands here.
  claim "programs-wine" "Wine is not in the live image by design (no wine on PATH); the .exe path is proven on the installed system" "p1-wine.png" "limit"
else
  # (1) A DISPLAY, PROVED WITH THE SAME INSTRUMENT THAT WILL JUDGE THE WINDOW.
  # THE INSTRUMENT IS CHECKED BEFORE IT IS USED. wmctrl is the probe: if it is not on the image the
  # row can neither prove a display nor see a window, and that is a fact about the image, not a quiet
  # could-not-measure on every disc for ever.
  PROBE_TOOL="$(ask WINEPROBE 'echo "WINEPROBE_${TAG}=$(command -v wmctrl 2>/dev/null || echo none)|$(wmctrl --version 2>/dev/null | head -1)"')"
  PROBE_BIN="${PROBE_TOOL%%|*}"; PROBE_VER="${PROBE_TOOL#*|}"
  DISPLAY_STATE=unreadable; DISPLAYPROBE_OUT=""
  if [ "${PROBE_BIN:-none}" = "none" ]; then
    DISPLAY_STATE=probe-missing
  else
    for _ in 1 2 3 4 5 6; do
      DISPLAYPROBE_OUT="$(ask DISPLAYPROBE "$(winprobe DISPLAYPROBE)")"
      case "$DISPLAYPROBE_OUT" in
        NO-DISPLAY) DISPLAY_STATE=no-x; sleep 5 ;;
        "") DISPLAY_STATE=unreadable ;;
        *) DISPLAY_STATE=ok; break ;;
      esac
    done
  fi
  # (2) THE PREFIX, BUILT AND WAITED FOR, BEFORE THE CLOCK ON THE PROGRAM STARTS. A cold VM creates
  # ~/.wine with 32-bit support and that can take minutes; a 180 s window that includes it measures
  # the machine, not Wine.
  # wineboot STARTS IN THE BACKGROUND AND IS NOT WAITED ON BY THE CONSOLE CALL. ask() gives a guest
  # command 60 s to answer, and creating a 32-bit prefix on a cold VM takes longer than that - so
  # waiting for wineboot to return would have timed out on a machine that was working perfectly, and
  # the row would have called it unread. It is started, the prefix is polled for, and the log is read
  # at the end whatever happened.
  ser --send "DISPLAY=:0 HOME=/home/orion wineboot -i >/tmp/wineboot.log 2>&1 &" --timeout 15 >/dev/null 2>&1
  PFX_WAIT="${PFX_WAIT:-300}"
  PFX_STATE=waiting
  p=0
  while [ "$p" -lt "$PFX_WAIT" ]; do
    PFX_NOW="$(ask PFXNOW 'echo "PFXNOW_${TAG}=$(test -d /home/orion/.wine/drive_c && echo ready || echo waiting)"')"
    [ "$PFX_NOW" = "ready" ] && { PFX_STATE=ready; break; }
    p=$((p+30)); sleep 30
  done
  WINEBOOT_LOG="$(ask WINEBOOTLOG 'echo "WINEBOOTLOG_${TAG}=$(tail -c 300 /tmp/wineboot.log 2>/dev/null | tr "\n" "|")"')"
  # (3) THE PROGRAM, AND ITS OWN WORDS KEPT.
  WIN_WAIT="${WIN_WAIT:-180}"
  ser --send "DISPLAY=:0 HOME=/home/orion wine $PROG >/tmp/wine.log 2>&1 &" --timeout 15 >/dev/null 2>&1
  w=0; WINOK=0; WINS=""
  while [ "$w" -lt "$WIN_WAIT" ]; do
    WINS="$(ask WINS "$(winprobe WINS)")"
    case "$WINS" in *"$PROG"*) WINOK=1; break ;; esac
    w=$((w+15)); sleep 15
  done
  shot /tmp/shots/p1-wine.ppm
  WINE_LOG="$(ask WINELOG 'echo "WINELOG_${TAG}=$(tail -c 400 /tmp/wine.log 2>/dev/null | tr "\n" "|")"')"
  WINE_WIN_STATE=no
  [ "$WINOK" = 1 ] && WINE_WIN_STATE=yes
  WINE_VERDICT="$(wine_row_verdict "$DISPLAY_STATE" "${PFX_STATE:-unread}" "$WINE_WIN_STATE" "$WINE_LOG")"
  case "${WINE_VERDICT%%:*}" in
    proven)  claim "programs-wine" "a Windows program (${PROG}) runs under Wine in a window of its own (${WINE_VERDICT#*: }; wine ${WINE_VER:-unknown}, window probe ${PROBE_VER:-none})" "p1-wine.png" "proven" ;;
    failed)  claim "programs-wine" "a Windows program (${PROG}) runs under Wine in a window of its own (${WINE_VERDICT#*: }; wine ${WINE_VER:-unknown}, window probe ${PROBE_VER:-none})" "p1-wine.png" "failed" ;;
    could-not-measure) claim "programs-wine" "a Windows program (${PROG}) runs under Wine in a window of its own (${WINE_VERDICT#*: }; wine ${WINE_VER:-unknown}, window probe ${PROBE_VER:-none})" "p1-wine.png" "could-not-measure" ;;
    # THE MACHINE COULD NOT RUN THE ROW, which is its own state now: no X on :0 is a fact about the
    # image, and the sentence no longer has to open by saying so.
    could-not-run) claim "programs-wine" "a Windows program (${PROG}) runs under Wine in a window of its own (${WINE_VERDICT#*: }; wine ${WINE_VER:-unknown}, window probe ${PROBE_VER:-none})" "p1-wine.png" "could-not-run" ;;
    *)       claim "programs-wine" "a Windows program (${PROG}) runs under Wine in a window of its own (${WINE_VERDICT#*: })" "p1-wine.png" "unproven" ;;
  esac
fi
# 2. a .deb opened the way a person would: through its default handler
# The route a person takes, which is the route orion_host.py takes: the session user runs
# xdg-open and the system's mimeapps.list picks gdebi. This line used to run gdebi-gtk under
# sudo, and root has no X cookie, so GTK died with "Can't create a GtkStyleContext without a
# display connection" and the row proved the test's own route rather than the product's. The
# next boot is this change's verification: until a run opens the window this way, the row keeps
# saying what it measured.
# THE MECHANISM IS LOOKED UP, NOT ASSUMED. Run 52645634462, 2026-12-30: this line was
# `runuser -l orion -c ...`, the serial log's last line was "-bash: runuser: command not found",
# and nothing was handed to the installer at all. So programs-deb-open and programs-deb-install
# came back unproven for a binary the harness assumed rather than for anything the product did -
# and the same 15 s line is very likely part of the 3h40m step that followed it. runuser ships in
# /usr/sbin on Debian, which a console shell whose PATH stops at /bin does not search. Resolve it
# by path, fall back to su, and write the choice into the log the row already quotes: a launch
# mechanism that cannot be read is a launch nobody can check.
# ROOT, OR IT IS THE WRONG TOOL. Run 52731703515, 2026-12-30: the resolver picked runuser because
# it was on the disc, and the console shell that ran it was not root, so runuser answered
# "runuser: may not be used by non-root users" and nothing was handed to the installer at all.
# Which tool is right depends on who is asking, not on what is installed: root gets runuser,
# anyone else gets su. The identity goes into the log beside the choice, so the next run can check
# the choice rather than the symptom it produced.
DEB_LAUNCHER='R=/usr/sbin/runuser; [ -x $R ] || R=/usr/bin/runuser; if [ "$(id -u)" != 0 ]; then R=su; fi; echo "UID=$(id -u) USER=$(id -un)" > /tmp/gdebi.log'
ser --send "$DEB_LAUNCHER; echo LAUNCHER=\$R >> /tmp/gdebi.log; \$R -l orion -c 'DISPLAY=:0 xdg-open /usr/share/orion/samples/orion-hello.deb' >>/tmp/gdebi.log 2>&1 &" --timeout 15 >/dev/null 2>&1
sleep 30
shot /tmp/shots/p2-gdebi.ppm
WINS_DEB="$(ask WINSDEB "$(winprobe WINSDEB)")"
if printf '%s' "${WINS_DEB:-}" | grep -aqi "orion-hello"; then
  claim "programs-deb-open" "double-clicking a .deb opens a graphical installer" "p2-gdebi.png" "proven"
elif printf '%s' "${WINS_DEB:-}" | grep -q "NO-DISPLAY"; then
  # Same rule as the Wine row: a probe with no display cannot say the installer did not open.
  GDEBI_LOG="$(ask GDEBILOG 'printf "GDEBILOG_${TAG}=%s\n" "$(tail -c 300 /tmp/gdebi.log 2>/dev/null | tr "\n" " ")"' || true)"
  claim "programs-deb-open" "double-clicking a .deb opens a graphical installer (unmeasured: the window probe had no display; the installer's own log says: ${GDEBI_LOG:-it wrote nothing})" "p2-gdebi.png" "unproven"
else
  # The installer's own words are the only record of why it did not open. gdebi-gtk died with
  # Trace/breakpoint trap and the log that names the assert was thrown away by the redirect, so
  # run 51121525607's row could say "unproven" and nothing else. Read it into the evidence.
  GDEBI_LOG="$(ask GDEBILOG 'printf "GDEBILOG_${TAG}=%s\n" "$(tail -c 300 /tmp/gdebi.log 2>/dev/null | tr "\n" " ")"')"
  echo "gdebi log: ${GDEBI_LOG:-nothing written}"
  if printf '%s' "${GDEBI_LOG:-}" | grep -q 'command not found'; then
    # THE HARNESS'S OWN MISSING BINARY IS NOT THE PRODUCT'S FAILURE. Run 52645634462's log held
    # "-bash: runuser: command not found" and this row read as a fact about the installer.
    claim "programs-deb-open" "double-clicking a .deb opens a graphical installer (unmeasured: the test could not start it - the machine answered \"${GDEBI_LOG}\", which is the harness's own missing binary and says nothing about the installer)" "p2-gdebi.png" "unproven"
  else
    claim "programs-deb-open" "double-clicking a .deb opens a graphical installer (it did not open; the installer's own log says: ${GDEBI_LOG:-it wrote nothing, so it died before it could})" "p2-gdebi.png" "unproven"
  fi
fi
# 3. and the install completes when the installer is told to go ahead
ser --send "DISPLAY=:0 xdotool key Return" --timeout 15 >/dev/null 2>&1
sleep 30
PKGINFO="$(ask ORIONPKG 'echo "ORIONPKG_${TAG}=$(dpkg -s orion-hello 2>/dev/null | head -2 | tr "\n" "|")"' || true)"
shot /tmp/shots/p3-installed.ppm
if printf '%s' "${PKGINFO:-}" | grep -aq "Package: orion-hello"; then
  claim "programs-deb-install" "the package installs and is registered with the system" "p3-installed.png" "proven"
elif printf '%s' "${GDEBI_LOG:-}" | grep -q 'command not found'; then
  # Nothing was ever handed to the installer, so dpkg not knowing the package is not a fact
  # about the package: it is the harness's launch that never happened.
  claim "programs-deb-install" "the package installs and is registered with the system (not measured: the installer was never started - ${GDEBI_LOG})" "p3-installed.png" "unproven"
else
  claim "programs-deb-install" "the package installs and is registered with the system (it did not: dpkg does not know orion-hello - ${PKGINFO:-dpkg answered nothing}; the installer's own log says: ${GDEBI_LOG:-nothing written})" "p3-installed.png" "unproven"
fi

# 4. sound and codecs. The claim is that a file plays, not that a package installed. QEMU is given
# a sound card above so the guest has a device to open; its output goes nowhere, so the strongest
# honest reading here is that the stream reached the sink, and the rows say exactly that.
SNDCARD="$(ask SNDCARD 'echo "SNDCARD_${TAG}=$(aplay -l 2>/dev/null | grep "^card " | head -1)"')"
case "${SNDCARD:-}" in
  *"card "*) claim "multimedia-sound-card" "the system has a sound card to open (${SNDCARD#SNDCARD_${TAG}=})" "-" "proven" ;;
  *)         claim "multimedia-sound-card" "the system has a sound card to open (aplay -l named none)" "-" "failed" ;;
esac
MP4RC="$(ask MP4RC 'timeout 90 gst-play-1.0 --no-interactive --videosink=fakesink --audiosink=fakesink /usr/share/orion/samples/tone.mp4 >/tmp/mp4.log 2>&1; echo "MP4RC_${TAG}=$?"')"
MP4TAIL="$(ask MP4TAIL 'echo "MP4TAIL_${TAG}=$(tail -c 160 /tmp/mp4.log 2>/dev/null | tr "\n" " ")"')"
if [ "${MP4RC#MP4RC_${TAG}=}" = "0" ]; then
  claim "multimedia-mp4" "an mp4 (H.264 with AAC) decodes to the end in the shell's own pipeline" "-" "proven"
else
  claim "multimedia-mp4" "an mp4 (H.264 with AAC) decodes to the end in the shell's own pipeline (exit ${MP4RC#MP4RC_${TAG}=}; ${MP4TAIL#MP4TAIL_${TAG}=})" "-" "failed"
fi
MP3RC="$(ask MP3RC 'timeout 90 gst-play-1.0 --no-interactive --audiosink=fakesink /usr/share/orion/samples/tone.mp3 >/tmp/mp3.log 2>&1; echo "MP3RC_${TAG}=$?"')"
MP3TAIL="$(ask MP3TAIL 'echo "MP3TAIL_${TAG}=$(tail -c 160 /tmp/mp3.log 2>/dev/null | tr "\n" " ")"')"
if [ "${MP3RC#MP3RC_${TAG}=}" = "0" ]; then
  claim "multimedia-mp3" "an mp3 decodes to the end in the shell's own pipeline" "-" "proven"
else
  claim "multimedia-mp3" "an mp3 decodes to the end in the shell's own pipeline (exit ${MP3RC#MP3RC_${TAG}=}; ${MP3TAIL#MP3TAIL_${TAG}=})" "-" "failed"
fi
ser --send "DISPLAY=:0 audacity /usr/share/orion/samples/tone.wav >/tmp/audacity.log 2>&1 &" --timeout 15 >/dev/null 2>&1
a=0; AUDOK=0; AUDW=""
while [ "$a" -lt 60 ]; do
  AUDW="$(ask AUDW "$(winprobe AUDW)")"
  case "$AUDW" in *[Aa]udacity*) AUDOK=1; break ;; esac
  a=$((a+10)); sleep 10
done
shot /tmp/shots/p4-audacity.ppm
if [ "$AUDOK" = 1 ]; then
  claim "multimedia-audacity-wav" "Audacity opens a wav in a window of its own" "p4-audacity.png" "proven"
elif printf '%s' "${AUDW:-}" | grep -q "NO-DISPLAY"; then
  claim "multimedia-audacity-wav" "Audacity opens a wav (unmeasured: the window probe had no display)" "p4-audacity.png" "unproven"
else
  claim "multimedia-audacity-wav" "Audacity opens a wav (no Audacity window appeared; its log says: $(ask AUDLOG 'echo "AUDLOG_${TAG}=$(tail -c 160 /tmp/audacity.log 2>/dev/null | tr "\n" " ")"' | cut -c1-200))" "p4-audacity.png" "failed"
fi

# the boot menu must offer the live session first and the installer second
if [ ! -s /tmp/orion-bootentries.log ]; then
  claim "menu-first" "the first menu entry runs the system without installing (there is no boot menu record in this run, so nothing is known about the order)" "-" "unproven"
  claim "menu-second" "the second menu entry installs (there is no boot menu record in this run, so nothing is known about the order)" "-" "unproven"
fi
if [ -f /tmp/orion-bootentries.log ]; then
  echo "--- boot menu ---"
  grep -a "^MENUINDEX " /tmp/orion-bootentries.log || true
  # By label, not by position. The menu now opens with a Language row that loads another config
  # rather than booting anything, so entry 0 stopped being the run entry and this row went red
  # saying "the first menu entry runs the system without installing (it is: ^Language / Sprache /
  # ...)" - true about a position, false about the menu. The row is for "the menu offers a way to
  # run the system without installing", and the entry that does it is the one whose own label says
  # so, wherever it sits. The default is unchanged: live.cfg still carries "menu default" on it,
  # which is why the countdown lands there in the boot frames.
  RUN_LINE="$(grep -a "^MENUINDEX " /tmp/orion-bootentries.log | grep -aiE 'run |^MENUINDEX [0-9]+ .*(try|live)' | head -1)"
  RUN_IDX="$(printf '%s' "$RUN_LINE" | sed 's/^MENUINDEX \([0-9]*\) .*/\1/')"
  RUN_LABEL="$(printf '%s' "$RUN_LINE" | sed 's/^MENUINDEX [0-9]* //')"
  FIRST="$(grep -a "^MENUINDEX 0 " /tmp/orion-bootentries.log | sed 's/^MENUINDEX 0 //')"
  case "$RUN_LINE" in
    "") claim "menu-first" "the menu offers an entry that runs the system without installing (no entry's label says so; entry 0 is: ${FIRST:-none})" "bootentries.log" "failed" ;;
    *) claim "menu-first" "the menu offers an entry that runs the system without installing (it is entry ${RUN_IDX}: ${RUN_LABEL})" "bootentries.log" "proven" ;;
  esac
  # This row used to read entry 1 and require it to be an installer. On 2026-12-19 the menu grew
  # two entries above the installer ("ORBIT check the disk", "ORBIT shell"), so the row went red
  # saying "the second menu entry installs (it is: ORBIT check the disk)" - which is true and is
  # about a position, not about the menu. What the row is for is that the menu offers a way to
  # install; it now finds that entry by its own label and names where it sits.
  INSTALL_LINE="$(grep -a "^MENUINDEX " /tmp/orion-bootentries.log | grep -ai 'nstall' | head -1)"
  INSTALL_IDX="$(printf '%s' "$INSTALL_LINE" | sed 's/^MENUINDEX \([0-9]*\) .*/\1/')"
  INSTALL_LABEL="$(printf '%s' "$INSTALL_LINE" | sed 's/^MENUINDEX [0-9]* //')"
  case "$INSTALL_LINE" in
    "") claim "menu-second" "the menu offers an entry that installs (no entry in the record names an installer, so nothing is known about it)" "bootentries.log" "unproven" ;;
    *) claim "menu-second" "the menu offers an entry that installs (entry $INSTALL_IDX: $INSTALL_LABEL)" "bootentries.log" "proven" ;;
  esac
fi

echo "--- shell self test ---"
grep ORION_SELFTEST /tmp/serial.log 2>/dev/null || echo "(no self test lines)"
case "$(orion_boot_guest_verdict /tmp/serial.log)" in
  ok) echo "OK: the guest shell reported a passing live self-test" ;;
  fail) echo "ERROR: the guest shell reported a failed live self-test" >&2; exit 1 ;;
  *) orion_refuse "NOT MEASURED: the guest did not report a terminal self-test result" 3 ;;
esac
if [ "${#FAILED[@]}" -gt 0 ]; then
  echo "ERROR: failed stages: ${FAILED[*]}" >&2
  exit 1
fi

# ---- the machine is stopped here, and only here ----
# This kill sat a few lines after the dock shots, before the update-timer, the programs and the
# menu stages. Those stages then asked a machine the harness itself had stopped, and every one of
# them reported "the machine exited at 1375s, so every stage after this one was not measured" (run
# 48593658394, the probe at 1375s with rc=2). The 1375s was this line, three lines earlier, not
# the product. A test whose window closes before its last stage is a test that cannot pass.
kill $QPID 2>/dev/null
sleep 1
echo "--- serial tail ---"
tail -80 /tmp/serial.log || true
