#!/usr/bin/env bash
# The setup card is placed wholly on the screen, and the placement is arithmetic a test can run.
#
# WHY THIS TEST EXISTS. Run 52645634462, 2026-12-30: the no-network stage read the card at
# 254,252 780x640 on a 1280x800 screen - "and 92 px below the bottom edge" - with the sentence
# that explains the state and the Try again button inside the part nobody can reach. A card you
# cannot reach is not a card. The placement watch was connected and the card still hung over the
# edge, so the rule itself is what gets tested here rather than the widget that calls it.
#
#   bash build/tests/card-place.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/live/includes.chroot/usr/local/bin/orion-firstboot"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the placement cannot be tested"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
awk '/^def place_card\(/{on=1} on{print} on && /^    return nx, ny$/{exit}' "$SRC" > "$TMP/place.py"
[ -s "$TMP/place.py" ] || { echo "FAIL: place_card() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }

run(){ python3 -c "
import sys
src = open('$TMP/place.py').read()
ns = {}
exec(src, ns)
print('%d %d' % ns['place_card'](*[int(a) for a in sys.argv[1:]]))
" "$@"; }

# The run's own numbers: a 780x640 card at 254,252 on a 1280x800 screen, no frame extents read.
read -r X Y < <(run 1280 800 780 640 254 252 0 0 0)
[ "$Y" -eq 152 ] && pass "the card that sat 92 px past the bottom edge is placed at y=152 (its bottom edge on the screen)" \
  || fail "the run's card would be placed at y=$Y, not 152, and the bottom edge stays off the screen"
[ "$X" -eq 254 ] && pass "a card already inside the screen sideways is not moved: x stays 254" \
  || fail "the card was moved sideways to x=$X for no reason"
# With the titlebar counted (46 px above the client), the card has to sit higher still: the frame
# is what hangs over the edge, and the row reads the frame's corner.
read -r X Y < <(run 1280 800 780 640 254 252 46 0 0)
[ "$Y" -eq 152 ] && pass "with a 46 px titlebar the client is still placed so the frame's bottom edge is on the screen (y=152, frame top 106)" \
  || fail "with the frame counted the card lands at y=$Y"
# A window taller than the screen cannot be placed inside it, and must not be pushed off the top
# trying: the top edge is the one a person needs, so y=0 is the answer.
read -r X Y < <(run 1280 800 780 900 254 252 0 0 0)
[ "$Y" -eq 0 ] && pass "a card taller than the screen is pinned to the top edge rather than pushed above it" \
  || fail "an oversized card was placed at y=$Y"
# The frame's top edge is never above the screen either.
read -r X Y < <(run 1280 800 780 640 254 -40 46 0 0)
[ "$Y" -eq 46 ] && pass "a card above the top edge is placed so its titlebar is on the screen (y=46, frame top 0)" \
  || fail "a card above the top edge was placed at y=$Y"
# And a card wider than the screen stops at the left edge instead of running off the right.
read -r X Y < <(run 1280 800 1400 640 254 252 0 0 0)
[ "$X" -eq 0 ] && pass "a card wider than the screen is pinned to the left edge" \
  || fail "an oversized card was placed at x=$X"
# The call site uses the rule, rather than carrying a second copy of the arithmetic that could
# drift from the one this test runs.
grep -q 'nx, ny = place_card(sw, sh, w, h, x, y, ft, fr, fb)' "$SRC" \
  && pass "clamp_inside places the card with this rule and no second copy of the arithmetic" \
  || fail "clamp_inside does not call place_card, so the tested rule is not the one that runs"
grep -q 'GLib.timeout_add(600, again)' "$SRC" \
  && pass "the placement is read again after a growth that arrives late, instead of trusting the last size signal" \
  || fail "nothing re-reads the placement after the card grows"

[ "$FAILS" -eq 0 ] && echo "PASS: the setup card is placed wholly on the screen by a rule a test can run" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
