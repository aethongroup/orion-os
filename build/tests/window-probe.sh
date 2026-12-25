#!/bin/bash
# Fixture for the window probe in build/boot-test.sh.
# A probe that cannot reach a display must say so, in a token no row can read as a count. The
# defect this exists for: step 45 of run 51702169927 ran `wmctrl -l` with no DISPLAY, got nothing,
# and the run was read as a machine with no desktop when the probe had no display at all.
# Both directions are checked, because a probe that always says NO-DISPLAY would pass the first
# half and be just as useless as the one it replaced.
set -u
here="$(cd "$(dirname "$0")/../.." && pwd)"
script="$here/build/boot-test.sh"
fail=0
say(){ printf '%s\n' "$*"; }

# the function is taken out of the script itself, so this fixture cannot test a copy that drifted
fn="$(sed -n '/^winprobe(){/,/^}/p' "$script")"
if [ -z "$fn" ]; then say "FAIL: build/boot-test.sh has no winprobe() to test"; exit 1; fi
eval "$fn"

# and the probes in the script must go through it
if ! grep -q 'ask WINS "$(winprobe WINS)"' "$script"; then say "FAIL: the wine window probe does not use winprobe()"; fail=1; fi
if ! grep -q 'ask WINSDEB "$(winprobe WINSDEB)"' "$script"; then say "FAIL: the .deb window probe does not use winprobe()"; fail=1; fi
if grep -q 'wmctrl -l 2>/dev/null | tr' "$script"; then say "FAIL: a bare wmctrl probe with no display survives in build/boot-test.sh"; fail=1; fi

tmp="$(mktemp -d)"; mkdir -p "$tmp/bin"
cat > "$tmp/bin/wmctrl" <<'EOS'
#!/bin/sh
# A stand-in for the real thing, in the three states that matter. WMCTRL_FIXTURE names the state:
#   down   - no display to reach at all, which is what step 45 of run 51702169927 was in
#   empty  - a live display with no windows on it, which is a real fact about a desktop
#   one    - a live display with one window
[ "${WMCTRL_FIXTURE:-down}" = down ] && { echo "Cannot open display" >&2; exit 1; }
[ "${WMCTRL_FIXTURE:-down}" = empty ] && exit 0
printf '0x00400003  0 host  ORION Desktop\n'
EOS
chmod +x "$tmp/bin/wmctrl"
PATH="$tmp/bin:$PATH"; export PATH
TAG=fixture

export WMCTRL_FIXTURE=down
out_no="$(eval "$(winprobe WINS)")"
if [ "$out_no" = "WINS_fixture=NO-DISPLAY" ]; then say "ok: a display that cannot be reached reads as NO-DISPLAY"
else say "FAIL: an unreachable display read as '$out_no' instead of WINS_fixture=NO-DISPLAY"; fail=1; fi

# the case the whole fix is for: a live display with nothing on it is a fact, and must not be
# confused with the blind probe above
export WMCTRL_FIXTURE=empty
out_empty="$(eval "$(winprobe WINS)")"
if [ "$out_empty" = "WINS_fixture=" ]; then say "ok: a live display with no windows reads as an empty list, not NO-DISPLAY"
else say "FAIL: a live display with no windows read as '$out_empty'"; fail=1; fi

export WMCTRL_FIXTURE=one
out_yes="$(eval "$(winprobe WINS)")"
case "$out_yes" in
  WINS_fixture=*ORION*Desktop*) say "ok: with a window on it the probe returns the window list" ;;
  *) say "FAIL: with a window the probe said '$out_yes'"; fail=1 ;;
esac

if [ "$fail" = 0 ]; then say "PASS: the window probe carries the display and cannot report a blind probe as an empty desktop"; exit 0; fi
exit 1
