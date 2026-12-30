#!/usr/bin/env bash
# The .exe sample exists, is a real Windows program, and the row keeps its two claims apart.
#
# WHY THIS TEST EXISTS. Run 52731703515 (2026-12-30) reported files-open-exe as "the sample is none
# what Files may reach - no sample at all": the row copied its sample out of Wine's own tree, so a
# disc without Wine had nothing to open, and the row could never have proven the Windows path however
# long the run went. build/make-sample-exe.sh now builds the program into the image from text. This
# file checks the three things that would let that go wrong silently:
#
#   1. the generator builds a PE32 GUI executable and its own checks are in it (a generator that
#      writes a broken binary is worse than no sample: the row would fail for the fixture's reason);
#   2. the row looks for the sample this repository builds, inside the roots Files may reach, and
#      falls back to any .exe the disc carries rather than to nothing;
#   3. the row's two claims stay apart - a window means Wine ran it, and a reachable file with no
#      Wine means exactly that and nothing more.
#
#   bash build/tests/exe-sample-row.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
GEN="$ROOT/build/make-sample-exe.sh"
ROW="$ROOT/build/install-test.sh"
BUILD="$ROOT/build/build.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$GEN" ] || { echo "FAIL: $GEN is not there, so there is no sample to test"; exit 1; }
[ -f "$ROW" ] || { echo "FAIL: $ROW is not there, so the row cannot be tested"; exit 1; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# ---- 1. the generator builds a real Windows program, and says so itself ----
if bash "$GEN" "$TMP" > "$TMP/gen.log" 2>&1; then
  pass "the generator ran: $(tail -1 "$TMP/gen.log")"
else
  fail "the generator failed: $(tail -3 "$TMP/gen.log")"
fi
EXE="$TMP/orion-hello.exe"
[ -s "$EXE" ] && pass "it wrote a file ($(wc -c < "$EXE") bytes)" || fail "it wrote no file"
if command -v file >/dev/null; then
  case "$(file -b "$EXE")" in
    *"PE32 executable (GUI) Intel 80386"*) pass "the file is a PE32 GUI executable: $(file -b "$EXE")" ;;
    *) fail "the file is not a PE32 GUI executable: $(file -b "$EXE")" ;;
  esac
fi
if command -v objdump >/dev/null; then
  # The two imports are the whole program: a message box a person can see, and an exit. A sample
  # that imported neither would still be a PE and would prove nothing about a window.
  IMP="$(objdump -p "$EXE" 2>/dev/null | grep -cE 'MessageBoxA|ExitProcess')"
  [ "${IMP:-0}" -ge 2 ] && pass "it imports MessageBoxA and ExitProcess" \
    || fail "its import table names ${IMP:-0} of the two functions it calls"
  objdump -d "$EXE" 2>/dev/null | grep -q 'call.*0x402050' \
    && pass "its entry point calls through the MessageBoxA thunk" \
    || fail "its entry point does not call through the MessageBoxA thunk"
fi
# A binary nobody checked is the same defect as a row nobody checked: the generator must refuse to
# finish on a file that is not what it says it built. Both checks are in it, so both are looked for.
grep -q 'not a PE32 GUI executable' "$GEN" && pass "the generator fails the build if the file is not a PE32 GUI executable" \
  || fail "the generator has no check on the file it built"
grep -q 'does not call through the MessageBoxA thunk' "$GEN" && pass "the generator fails the build if the entry point is not the code it wrote" \
  || fail "the generator does not check the entry point it wrote"

# ---- 2. the image carries it, built from text, with nothing binary in git ----
grep -q 'make-sample-exe.sh' "$BUILD" && pass "build/build.sh runs the generator into the image's samples directory" \
  || fail "build/build.sh never builds the sample, so the disc has none"
grep -q 'bash "$HERE/make-sample-exe.sh" config/includes.chroot/usr/share/orion/samples' "$BUILD" \
  && pass "it lands in /usr/share/orion/samples, the one directory the shell's server may reach" \
  || fail "the generator is run with some other destination"

# ---- 3. the row looks for it, and keeps its two claims apart ----
grep -q '^EXE=/usr/share/orion/samples/orion-hello.exe' "$ROW" \
  && pass "the row opens the sample this repository builds" \
  || fail "the row still opens a sample that only exists when Wine does"
grep -q 'ls /usr/share/orion/samples/\*.exe' "$ROW" \
  && pass "the row falls back to any .exe the disc carries rather than to nothing" \
  || fail "the row has no fallback, so a renamed sample reads as no sample"
# The proven sentence must name the sample and the window, and must not be the bare claim it was:
# "a .exe opened through the shell's server lands in Wine" with nothing after it reads the same
# whether Wine ran the file or the row merely found it.
grep -q 'Wine ran it - wine state' "$ROW" \
  && pass "the proven sentence says Wine ran it, and names the wine state" \
  || fail "the proven sentence does not say what it measured"
grep -q 'reachable is not the same claim as run' "$ROW" \
  && pass "the no-Wine sentence separates a reachable file from a file that ran" \
  || fail "the no-Wine sentence does not separate reachable from run"

# ---- and the classifier both sentences rely on, on all three inputs ----
# index(), not a regex: the function's first line is "exe_sample_state(){ # path -> ...", and an ERE
# built from those brackets is both a warning and, once awk strips the escapes, no match at all.
awk 'index($0,"exe_sample_state(){")==1{on=1} on{print} on&&/^\}/{exit}' "$ROW" > "$TMP/state.sh"
[ -s "$TMP/state.sh" ] || { echo "FAIL: exe_sample_state() could not be taken out of $ROW (the markers moved)"; exit 1; }
# shellcheck disable=SC1090
. "$TMP/state.sh"
for c in "/usr/share/orion/samples/orion-hello.exe:inside" "/home/orion/orion-hello.exe:outside" ":none"; do
  p="${c%%:*}"; want="${c##*:}"; got="$(exe_sample_state "$p")"
  [ "$got" = "$want" ] && pass "exe_sample_state('$p') = $got" || fail "exe_sample_state('$p') = $got, wanted $want"
done

echo
[ "$FAILS" -eq 0 ] && echo "all checks passed" || echo "$FAILS check(s) failed"
exit $((FAILS > 0))
