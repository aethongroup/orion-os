#!/usr/bin/env bash
# A frame that differs proves the pixels changed, and the row may not say more than that.
#
# WHY THIS TEST EXISTS. Run 53171373282, 2027-01-01: android-frame-a4-opened and android-frame-a5-running
# were "proven" with the sentences "so the frame is a photograph of the app opened, which is what the
# launch above claims" and "the app still running, after the two log reads above" - while the launch
# those frames were supposed to photograph exited 126 and android-app-window and android-window failed
# on it. The frames really did differ, so the measurement was real; the sentence was not. That is the
# green-that-means-the-marker-appeared class, and it survived because everything about the row looked
# measured.
#
# So the row takes the action's own outcome as an argument: measured as having happened, the frame is a
# photograph of it; not measured, the row says the pixels changed and nothing about what they show.
# Both halves are tested here, on the function the proof actually runs, taken from the proof itself.
#
#   bash build/tests/frame-row.sh
#
# Exit 0 when a differing frame under a failed action does not read as proof of that action, exit 1
# with the assertion named otherwise.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/android-proof.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }

# frame_changed reads and writes /tmp/shots-android by name, so the fixture uses that directory with
# names of its own and leaves anything else in it alone.
SHOTS=/tmp/shots-android
mkdir -p "$SHOTS"
TMP=$(mktemp -d)
cleanup(){ rm -rf "$TMP"; rm -f "$SHOTS"/framerow-*.ppm; }
trap cleanup EXIT

# The function, taken from the script that runs it rather than copied here: a test of a copy proves
# the copy, and this row was wrong in the script.
awk '/^frame_changed\(\)\{/,/^}/' "$SRC" > "$TMP/frame_changed.sh"
[ -s "$TMP/frame_changed.sh" ] || { echo "FAIL: no frame_changed in $SRC"; exit 1; }
. "$TMP/frame_changed.sh"
# The proof's claim() writes a pipe-separated row; the fixture reads the same three fields.
claim(){ printf '%s|%s|%s\n' "$1" "$2" "$3"; }

printf 'frame one\n' > "$SHOTS/framerow-before.ppm"
printf 'frame two\n' > "$SHOTS/framerow-after.ppm"
printf 'frame one\n' > "$SHOTS/framerow-same.ppm"

row(){ # $1 before, $2 now, $3 what, $4 outcome -> one claim line
  frame_changed "$2" "$1" "$3" "$4" 2>&1 | head -1
}
verdict(){ printf '%s' "$1" | cut -d'|' -f1; }
text(){ printf '%s' "$1" | cut -d'|' -f3; }

# 1. A differing frame under an action that was measured as having happened: proven, and it says why.
r="$(row framerow-before framerow-after "the app opening" ok)"
if [ "$(verdict "$r")" = "proven" ]; then
  pass "a differing frame under a measured action is proven"
else
  fail "a differing frame under a measured action came out '$(verdict "$r")', not proven: $r"
fi
case "$(text "$r")" in
  *"was measured as having happened"*) pass "the proven row names the measurement it rests on" ;;
  *) fail "the proven row does not name the action's measurement: $r" ;;
esac

# 2. THE CASE THIS FILE EXISTS FOR: the launch failed and the frames still differ.
r="$(row framerow-before framerow-after "the app opening" "launch exit 126")"
case "$(verdict "$r")" in
  proven) fail "a differing frame under a FAILED action is still proven - this is the row that lied: $r" ;;
  unmeasured) pass "a differing frame under a failed action is unmeasured, not proven" ;;
  *) fail "a differing frame under a failed action came out '$(verdict "$r")', which is not a row about a photograph: $r" ;;
esac
case "$(text "$r")" in
  *"photograph"*) fail "the unmeasured row still calls the frame a photograph of the action: $r" ;;
  *"pixels changed"*) pass "the unmeasured row says the pixels changed and no more" ;;
  *) fail "the unmeasured row does not say what the pixels do prove: $r" ;;
esac
case "$(text "$r")" in
  *"launch exit 126"*) pass "the unmeasured row carries the outcome that made it unmeasured" ;;
  *) fail "the unmeasured row does not carry the failed action's own outcome: $r" ;;
esac

# 3. Identical frames are still a failure whatever the action did: nothing was photographed.
r="$(row framerow-before framerow-same "the app opening" ok)"
if [ "$(verdict "$r")" = "failed" ]; then
  pass "an identical pair is failed even when the action was measured"
else
  fail "an identical pair came out '$(verdict "$r")', not failed: $r"
fi

# 4. A missing frame is unmeasured, not a difference.
r="$(row framerow-before framerow-absent "the app opening" ok)"
if [ "$(verdict "$r")" = "unmeasured" ]; then
  pass "a frame that was never taken is unmeasured"
else
  fail "a missing frame came out '$(verdict "$r")', not unmeasured: $r"
fi

# 5. THE WIRING, not just the function: the proof must hand each frame row its action's own outcome,
#    and a5's outcome must be the counter, which is the only thing that makes that frame a photograph
#    of an app running. A function that can say the right thing and is called without the argument
#    proves nothing, and that is exactly how this row was wrong.
grep -qE 'frame_changed a4-opened a3-before .*"\$\{LAUNCH_OUTCOME\}"' "$SRC" \
  && pass "a4-opened is handed the launch's outcome" \
  || fail "the a4-opened call does not pass the launch's outcome, so the row cannot know the launch failed"
grep -qE 'frame_changed a5-running a4-opened .*"\$\{RUNNING_OUTCOME\}"' "$SRC" \
  && pass "a5-running is handed the counter's outcome" \
  || fail "the a5-running call does not pass the counter's outcome"
grep -qE 'RUNNING_OUTCOME="ok"' "$SRC" \
  && pass "the counter moving is what sets the running outcome" \
  || fail "nothing sets RUNNING_OUTCOME=ok, so a5 can never be proven"
# And the sentence may not name the app opening when nothing measured the app opening.
# Code only: the comment that records this defect quotes the sentence on purpose.
if grep -v '^[[:space:]]*#' "$SRC" | grep -q 'photograph of the app opened'; then
  fail "the proof still carries the sentence 'a photograph of the app opened' as a fixed phrase"
else
  pass "the fixed phrase that lied about the photograph is gone from the code"
fi

if [ "$FAILS" -ne 0 ]; then
  printf 'FAILED: %d assertion(s).\n' "$FAILS"
  exit 1
fi
echo "PASS: a differing frame is a photograph only of an action that was measured, and the proof hands each frame row its own outcome"
