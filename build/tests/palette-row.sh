#!/usr/bin/env bash
# The palette row judges a card in a box, and it takes a second frame before it decides.
#
# WHY THIS TEST EXISTS. Run 52607354668, 2026-12-29: ctrl+k ran the page's handler on every press -
# "kp=keyctrl:k:open" six times in the serial log - and the row still failed it, because it judged one
# frame taken 3 s after the press with a whole-frame rule whose floor was six times the wallpaper's own
# two-second delta (2.47% -> 14.8%). The frame taken two seconds later shows the 480x430 card with its
# results drawn. A row that fails a palette that opened is a row that cannot be believed about a
# palette that did not, so both halves are tested here: the old rule on the frames that failed it, and
# the new one on the same frames.
#
#   bash build/tests/palette-row.sh
#
# Exit 0 when the new rule passes the frames the old rule fails and still fails the frames it should,
# exit 1 with the assertion named otherwise.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
SRC="$ROOT/build/boot-test.sh"
FAILS=0
fail(){ printf 'FAIL: %s\n' "$*"; FAILS=$((FAILS + 1)); }
pass(){ printf 'PASS: %s\n' "$*"; }

[ -f "$SRC" ] || { echo "FAIL: $SRC is not there, so the row cannot be tested"; exit 1; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The functions, taken from the script that runs them rather than copied here: a test of a copy
# proves the copy.
for fn in same_shot palette_box_diff palette_verdict; do
  awk -v n="$fn" '$0 ~ "^"n"\\(\\)\\{"{on=1} on{print} on&&/^\}/{exit}' "$SRC" > "$TMP/$fn.sh"
  [ -s "$TMP/$fn.sh" ] || { echo "FAIL: $fn() could not be taken out of $SRC (the markers moved); a test that silently tests nothing is worse than no test"; exit 1; }
done
# shellcheck disable=SC1090
. "$TMP/same_shot.sh"; . "$TMP/palette_box_diff.sh"; . "$TMP/palette_verdict.sh"

# A FIXTURE THAT CANNOT LOOK MUST SAY SO BY NAME, NOT SKIP AND NOT FAIL AS IF THE PAGE WERE WRONG.
# Measured 2026-12-30, run 52644021349: this file ran on a runner without Pillow, died with
# ModuleNotFoundError inside the drawing step, and reported it as failed assertions - a red that read
# as "the palette row is broken" when the truth was "this fixture could not draw its frames". Pillow is
# installed by the step "Pillow, pinned, so the rows that read frames measure instead of failing to" in
# .github/workflows/build-iso.yml, which runs immediately before the step that runs this file.
if ! python3 -c 'import PIL' >/dev/null 2>&1; then
  echo "FAIL: build/tests/palette-row.sh draws its frames with Pillow and Pillow is not importable here (python3 -c 'import PIL' failed). It is installed by the step 'Pillow, pinned, so the rows that read frames measure instead of failing to' in .github/workflows/build-iso.yml, immediately before the step that runs this file. Without it no frame is written and the comparisons below would measure nothing, so this is a failure with a name, not a skip."
  exit 1
fi

python3 - "$TMP" <<'PY'
import sys, random
from PIL import Image, ImageDraw
tmp = sys.argv[1]
W, H = 1280, 800

def wallpaper(seed):
    im = Image.new('RGB', (W, H), (10, 12, 20)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 56], fill=(22, 24, 34))
    rnd = random.Random(seed)
    for _ in range(400):
        x = rnd.randrange(W); y = rnd.randrange(60, H - 10)
        d.line([x, y, x + 2, y + rnd.randrange(20, 140)], fill=(30, 34, 50))
    return im

def with_card(im):
    out = im.copy(); d = ImageDraw.Draw(out)
    left = W // 2 - 240; right = left + 480; bottom = H - 98; top = bottom - 430
    d.rounded_rectangle([left, top, right, bottom], radius=22, fill=(34, 36, 48), outline=(60, 64, 80))
    for i in range(3):
        d.rectangle([left + 20, top + 60 + i * 46, right - 20, top + 96 + i * 46], fill=(46, 50, 66))
    return out

wallpaper(1).save(tmp + '/before.ppm')
wallpaper(2).save(tmp + '/wall.ppm')
with_card(wallpaper(2)).save(tmp + '/card.ppm')
PY

# THE FRAMES HAVE TO BE THERE. A drawing step that failed silently would leave three absent files and
# every comparison below would be an uncomparable that reads as a finding.
for _f in before.ppm wall.ppm card.ppm; do
  [ -s "$TMP/$_f" ] || { echo "FAIL: the frames were not written ($_f is missing or empty), so the comparisons below would measure nothing"; exit 1; }
done

NZ="$(same_shot "$TMP/before.ppm" "$TMP/wall.ppm" | cut -d' ' -f2)"
FLOOR="$(python3 -c "print(max(0.02, 6*$NZ))")"
OLD_CARD="$(same_shot "$TMP/before.ppm" "$TMP/card.ppm" "$NZ" | cut -d' ' -f1)"
NEW_CARD="$(palette_box_diff "$TMP/before.ppm" "$TMP/card.ppm" | cut -d' ' -f1)"
OLD_WALL="$(same_shot "$TMP/before.ppm" "$TMP/wall.ppm" "$NZ" | cut -d' ' -f1)"
NEW_WALL="$(palette_box_diff "$TMP/before.ppm" "$TMP/wall.ppm" | cut -d' ' -f1)"

printf 'the wallpaper alone moves %.3f of the frame, so the old floor was %.3f\n' "$NZ" "$FLOOR"
[ "$OLD_CARD" = "same" ] \
  && pass "the old whole-frame rule calls a frame WITH the card drawn 'same' (${NZ} noise -> floor ${FLOOR}): this is the rule that failed run 52607354668" \
  || fail "the old rule passed a drawn card in this fixture (${OLD_CARD}), so the fixture does not reproduce the defect it is meant to"
[ "$NEW_CARD" = "changed" ] \
  && pass "the new rule sees the card in its own box" \
  || fail "the new rule did not see a card that fills the card's box"
[ "$OLD_WALL" = "same" ] && [ "$NEW_WALL" = "same" ] \
  && pass "neither rule calls the wallpaper a card" \
  || fail "a rule called the wallpaper a card (old ${OLD_WALL}, new ${NEW_WALL})"

V1="$(palette_verdict "$TMP/before.ppm" "$TMP/wall.ppm" "$TMP/card.ppm" 1)"
V2="$(palette_verdict "$TMP/before.ppm" "$TMP/wall.ppm" "$TMP/wall.ppm" 1)"
V3="$(palette_verdict "$TMP/before.ppm" "$TMP/wall.ppm" - 0)"
V4="$(palette_verdict "$TMP/before.ppm" "$TMP/card.ppm" - 1)"
case "$V1" in
  "proven 2:"*) pass "a card that painted after the first frame is proven on the second (${V1})" ;;
  *) fail "a card painted on the second frame was not proven: ${V1}" ;;
esac
case "$V2" in
  "failed 1:"*) pass "the page opened it and neither frame shows the card: failed (${V2})" ;;
  *) fail "two wallpaper frames with the page having opened it were not failed: ${V2}" ;;
esac
case "$V3" in
  "failed 1:"*"never ran"*) pass "the page never ran its handler and no card appeared: failed (${V3})" ;;
  *) fail "a page that never opened the palette was not failed: ${V3}" ;;
esac
case "$V4" in
  "proven 1:"*) pass "a card already painted on the first frame is proven without a second shot (${V4})" ;;
  *) fail "a card painted on the first frame was not proven: ${V4}" ;;
esac

[ "$FAILS" -eq 0 ] && echo "PASS: the palette row fails the frames that failed it and passes a card in its box" || echo "FAIL: $FAILS assertion(s) above"
[ "$FAILS" -eq 0 ]
