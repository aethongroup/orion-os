#!/usr/bin/env bash
# The shell the image ships is a copy of the deployed site, and this gate is what keeps the copy
# honest: the keys the page draws exist in the packs, and neither the page nor the packs changed
# after the gate ran.
#
# AN ABSENT INPUT MUST FAIL IN THE DIRECTION THAT LOOKS LIKE A PROBLEM, NEVER IN THE DIRECTION THAT
# LOOKS LIKE PROGRESS. Measured three times on 2026-12-24, in three different checks, and each time the
# check went green while the thing it exists to measure was missing:
#   - a release list read to its page ceiling and called a short list, so a route was compared against a
#     window and reported as compared against the repository;
#   - a stamped copy that was never written read as a pass, because the comparison had nothing to fail on;
#   - a waiver path that was named and absent read as "there is no waiver", so 8,667 cells sat on the
#     record and were charged to nobody.
# The rule for anything added here: a missing file, an empty read, a truncated list and an unset variable
# each need their own refusal that names what was missing. A default that turns absence into "nothing to
# check" is the defect, not the convenience.
#
# THE WAIVER MAY ONLY SHRINK, AND A COMMIT THAT SHRINKS IT MUST ADD THE CELLS IT STOPS COVERING, IN THE
# SAME COMMIT. On 2026-12-24 the waiver was pruned to 8,536 cells while the cells it had been covering
# were still missing - ga owed 72 plural cells and mt 24 about/security cells, and the gate charged all
# 96 of them - so main carried a waiver that had been satisfied on paper by deleting the thing it was
# measuring. That is the third time that day a gate was satisfied by removing its own subject. The
# gate refuses a stale entry (a cell whose key is now in its pack must be deleted), which catches the
# opposite direction; this is the direction nothing was checking, so it is written here.
#
# On the pin itself, for whoever next finds it behind: the tree's copy is behind the deployment
# today (v767 against v804) because the deployed packs miss about 22 keys per pack in the sec_*,
# ab_* and qs_* families, and re-vendor refuses rather than ship a shell whose own page asks for
# keys its packs do not carry. That is the language lane's fill, which is blocked on the door
# truncating long keys.
#
# When the fill lands, RE-DERIVE the pin - run the re-vendor workflow, which fetches the deployed
# tree and records its stamp in SHELL-PROVENANCE.json. Do not "fix" the pin by setting it to
# whatever number the deployment happens to be on: a number typed in to make a gate pass is the
# same defect as a hand-written provenance, and it is what makes the next reader believe the tree
# is current when it is not.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SHELL_DIR="$HERE/live/includes.chroot/usr/share/orion/shell"
key_inputs(){
  (cd "$1" && LC_ALL=C sha256sum index.html tools/asked-for-keys.json lang/*.json)
}
verify_inputs(){
  local lock="$1" tree="$2" now
  # A FINGERPRINT THAT WAS NEVER WRITTEN IS NOT A FINGERPRINT THAT DOES NOT MATCH. Measured 2026-12-27, orion-os run
  # 52088415842: the language gate refused on the 223-key gap, allow_lang_gap let the pipeline past it, and because
  # --prepare exits on the gate's refusal BEFORE it writes the lock, the build later verified against a file that was
  # never created. The step said "the selected shell, key list or packs changed after the gate" - a sentence about a
  # change - when nothing had changed and nothing had been recorded. Absent and changed are different facts, and only
  # one of them is a finding about the tree.
  if [ ! -s "$lock" ]; then
    echo "COULD-NOT-MEASURE: no fingerprint was recorded at the gate (${lock} is missing or empty), so whether the selected shell, key list or packs changed afterwards was not measured. The gate's own refusal is above; this is not a second finding." >&2
    return 3
  fi
  now=$(key_inputs "$tree" 2>/dev/null) || { echo "COULD-NOT-MEASURE: the tree at $tree could not be read for a fingerprint, so nothing was compared" >&2; return 3; }
  if ! printf '%s\n' "$now" | cmp -s "$lock" -; then
    echo 'FAIL: the selected shell, key list or packs changed after the gate' >&2
    # WHICH ONE, BECAUSE "SOMETHING CHANGED" IS NOT A REPORT. The two lists are the same shape, so the difference is
    # the file whose hash moved, plus any file that appeared or disappeared.
    printf '%s\n' "$now" > "$lock.now"
    diff -u "$lock" "$lock.now" 2>/dev/null | sed -n '3,20p' | sed 's/^/  /' >&2 || true
    rm -f "$lock.now"
    return 1
  fi
}
# Two waivers, and they are different records. lang-keys-waiver.json is the fill's own dated debt; the
# pending-person file names cells no machine route can honestly fill, one (pack, key) at a time, so a green
# disc that still carries a few English strings says so on its own face. The gate unions the files it is
# given and takes the earliest expiry, and it refuses anything either file does not name - so this stays a
# record of a gap, never a loosening. The second path is passed only when the file exists: a waiver path that
# does not exist is not "no waiver", and the gate says so.
waiver_list(){
  local list="$HERE/lang-keys-waiver.json"
  if [ -f "$HERE/lang-keys-pending-person.json" ]; then list="$list,$HERE/lang-keys-pending-person.json"; fi
  printf '%s' "$list"
}
# THE FALLBACK RECORD CAN BE RE-ISSUED BY A DISPATCH THAT SAYS WHY, AND BY NOTHING ELSE. A rise is refused by
# default - a named fallback that grows is a gap nobody is chasing. But a shell can arrive from the live site
# drawing keys the packs do not carry, and freezing the re-vendor would leave this tree describing a shell nobody
# serves: measured 2026-12-29, the v915 shell draws 16 keys across 96 packs, 1,346 cells, while the record said 2.
# So a dispatch may pass a written reason, which the checker requires anyway before it will raise a count, and the
# record then carries that reason and the measured cells in the commit the re-vendor makes. With no reason, the
# refusal stands unchanged.
check_keys(){
  # An array, not a string: a written reason is a sentence with spaces in it, and splitting it on whitespace would
  # hand the checker the first word and call the rest of the reason a stray argument.
  local extra=()
  if [ -n "${REISSUE_FALLBACKS_REASON:-}" ]; then
    extra=(--write-fallbacks --fallback-reissue-reason "$REISSUE_FALLBACKS_REASON")
  fi
  python3 "$HERE/check-lang-keys.py" --require-index --dir "$1" --waiver "${2:-$(waiver_list)}" "${extra[@]}"
}

measured_tree(){ git -C "$HERE/.." rev-parse --short=9 HEAD 2>/dev/null || echo 'no git in this tree'; }

english_copy_self_test(){
  # A PACK THAT ANSWERS A KEY IN ENGLISH IS NOT DONE. The charge this gate was built on counts keys a pack does not
  # carry, so a pack carrying every key and answering one in English passed - 6,775 cells across 97 packs on the
  # deployed shell, measured 2026-12-25. The rule has to tell an English copy from a word the language really uses,
  # or it refuses the right answer: "ORBIT Browser" and the minute symbol are correct in eight languages.
  local D status
  D=$(mktemp -d)
  mkdir -p "$D/shell/lang"
  printf '%s\n' '{"en":{},"fr":{}}' > "$D/shell/lang/index.json"
  printf '%s\n' "<script>t('k_one') t('k_two') t('k_word')</script>" > "$D/shell/index.html"
  printf '%s\n' '{"k_one":"One","k_two":"Two","k_word":"ORBIT Browser","k_undrawn":"Hidden prose"}' > "$D/shell/lang/en.json"
  printf '%s\n' '{"k_one":"Un","k_two":"Two","k_word":"ORBIT Browser","k_undrawn":"Hidden prose"}' > "$D/shell/lang/fr.json"
  bash "$HERE/generate-shell-keys.sh" "$D/shell" > "$D/scan.log"
  printf '%s\n' '{"cells": {"fr": {"k_one": "Un"}}, "identical": {}}' > "$D/fill-bare.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --fill-cells "$D/fill-bare.json" > "$D/en.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'English copies: 2 cell(s)' "$D/en.log" || ! grep -qF 'k_two' "$D/en.log"; then
    echo "FAIL: an English copy did not fail the gate naming its key (status $status)" >&2; cat "$D/en.log" >&2; return 1
  fi
  printf '%s\n' '{"cells": {"fr": {"k_one": "Un"}}, "identical": {"fr k_word": {"kind": "same-word", "why": "a product name"}}}' > "$D/fill-word.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --fill-cells "$D/fill-word.json" > "$D/word.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'English copies: 1 cell(s)' "$D/word.log" || grep -qF 'fr k_word' "$D/word.log"; then
    echo "FAIL: a same-word cell was not excused by name (status $status)" >&2; cat "$D/word.log" >&2; return 1
  fi
  printf '%s\n' '{"k_one":"Un","k_two":"Deux","k_word":"ORBIT Browser","k_undrawn":"Hidden prose"}' > "$D/shell/lang/fr.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --fill-cells "$D/fill-word.json" > "$D/clean.log" 2>&1 || status=$?
  if [ "$status" != 0 ] || ! grep -qF 'English copies: 0 cell(s)' "$D/clean.log"; then
    echo "FAIL: a pack that translates its own cells did not pass with only the same-word cell excused (status $status)" >&2
    cat "$D/clean.log" >&2; return 1
  fi
  printf '%s\n' '{"k_one":"  ","k_two":7,"k_word":"ORBIT Browser","k_undrawn":"Hidden prose"}' > "$D/shell/lang/fr.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --fill-cells "$D/fill-word.json" > "$D/blank.log" 2>&1 || status=$?
  # A BLANK OR NON-STRING VALUE IS A CELL THE PACK CARRIES AND DOES NOT ANSWER, and that is its own red: the
  # key exists, so it is not a fallback, and it is not an English copy either - it renders as a blank button.
  if [ "$status" != 1 ] || ! grep -qF 'answer nothing' "$D/blank.log" || ! grep -qF 'k_two' "$D/blank.log"; then
    echo "FAIL: blank and non-string drawn values must fail as cells that answer nothing (status $status)" >&2
    cat "$D/blank.log" >&2; return 1
  fi
  rm -rf "$D"
  echo 'PASS: the gate counts only drawn keys, refuses blank and non-string values, and excuses named same-word cells'
}

frozen_list_self_test(){
  # THE FROZEN LIST IS A RATCHET. It carries the number of rows it was issued with, a commit that raises the count
  # fails by name, and the rows whose cell is filled are printed every run so pruning is the gate's job. Without
  # this the list could absorb a new gap in any commit while the count that is meant to fall quietly rose.
  local D status
  D=$(mktemp -d)
  mkdir -p "$D/shell/lang"
  printf '%s\n' '{"en":{},"fr":{}}' > "$D/shell/lang/index.json"
  printf '%s\n' "<script>t('k_one') t('k_two')</script>" > "$D/shell/index.html"
  printf '%s\n' '{"k_one":"One","k_two":"Two"}' > "$D/shell/lang/en.json"
  printf '%s\n' '{"k_one":"Un"}' > "$D/shell/lang/fr.json"
  bash "$HERE/generate-shell-keys.sh" "$D/shell" > "$D/scan.log"
  printf '%s\n' '{"_note":"fixture","issued_rows":1,"rows":[{"locale":"fr","key":"k_two","recorded":"2026-12-25","due":"2099-01-01"}]}' > "$D/base-ok.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --baseline "$D/base-ok.json" \
      --fill-cells "$D/none.json" > "$D/ok.log" 2>&1 || status=$?
  if [ "$status" != 0 ] || ! grep -qF 'frozen list: 1 row(s)' "$D/ok.log"; then
    echo "FAIL: a frozen list at its issued number did not pass and print the count (status $status)" >&2
    cat "$D/ok.log" >&2; return 1
  fi
  printf '%s\n' '{"_note":"fixture","issued_rows":1,"rows":[{"locale":"fr","key":"k_two","recorded":"2026-12-25","due":"2099-01-01"},{"locale":"fr","key":"k_one","recorded":"2026-12-25","due":"2099-01-01"}]}' > "$D/base-grew.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --baseline "$D/base-grew.json" \
      --fill-cells "$D/none.json" > "$D/grew.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'was issued with 1' "$D/grew.log"; then
    echo "FAIL: a frozen list past its issued number did not fail by name (status $status)" >&2
    cat "$D/grew.log" >&2; return 1
  fi
  # A ROW WITH NO DATE IS A ROW THAT WILL STILL BE THERE IN A YEAR. The list may absorb a gap when the commit
  # says so; what it may not do is hold one that nobody has to answer for. Three baselines over the same tree:
  # a row with no due date, a row whose date has passed, and the live one above, so the rule is a date and not
  # a permanent red.
  if ! grep -qF 'recorded but owed: 1 cell(s)' "$D/ok.log"; then
    echo "FAIL: the run did not print how many recorded cells are still owed" >&2
    cat "$D/ok.log" >&2; return 1
  fi
  printf '%s\n' '{"_note":"fixture","issued_rows":1,"rows":[{"locale":"fr","key":"k_two","recorded":"2026-12-25"}]}' > "$D/base-undated.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --baseline "$D/base-undated.json" \
      --fill-cells "$D/none.json" > "$D/undated.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'carries no due date' "$D/undated.log"; then
    echo "FAIL: a frozen row with no due date did not fail by name (status $status)" >&2
    cat "$D/undated.log" >&2; return 1
  fi
  printf '%s\n' '{"_note":"fixture","issued_rows":1,"rows":[{"locale":"fr","key":"k_two","recorded":"2025-01-01","due":"2025-02-01"}]}' > "$D/base-overdue.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --baseline "$D/base-overdue.json" \
      --fill-cells "$D/none.json" > "$D/overdue.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'was due 2025-02-01' "$D/overdue.log"; then
    echo "FAIL: a frozen row past its due date did not fail and name the date (status $status)" >&2
    cat "$D/overdue.log" >&2; return 1
  fi
  rm -rf "$D"
  echo 'PASS: the frozen list passes at its issued number, prints the count and the cells still owed, refuses a row with no due date and a row past it, and a commit that raises the number fails by name'
}

waiver_self_test(){
  local D status
  D=$(mktemp -d)
  mkdir -p "$D/shell/lang"
  printf '%s\n' '{"en":{},"fr":{}}' > "$D/shell/lang/index.json"
  printf '%s\n' "<script>t('k_one') t('k_two')</script>" > "$D/shell/index.html"
  printf '%s\n' '{"k_one":"One","k_two":"Two"}' > "$D/shell/lang/en.json"
  printf '%s\n' '{"k_one":"Un"}' > "$D/shell/lang/fr.json"
  bash "$HERE/generate-shell-keys.sh" "$D/shell" > "$D/scan.log"
  # AN UNWAIVED GAP IS A NAMED FALLBACK NOW, NOT A RED, and the fixture's own record says so: one cell issued,
  # one cell measured. What the waiver still owns is its own dates and its own shrink, tested below.
  printf '%s\n' '{"date":"2026-12-26","issued":1,"due":"2099-01-01","cells":[["fr","k_two"]]}' > "$D/fb.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --fallbacks "$D/fb.json" > "$D/plain.log" 2>&1 || status=$?
  if [ "$status" != 0 ] || ! grep -qF 'fallback:' "$D/plain.log" || ! grep -qF 'k_two' "$D/plain.log"; then
    echo "FAIL: an unwaived gap was not counted as a named fallback (status $status)" >&2; cat "$D/plain.log" >&2; return 1
  fi
  printf '%s\n' '{"date":"2026-12-22","expires":"2027-01-15","reason":"fixture","retires_when":"the fixture key lands","packs":["fr"],"keys":["k_two"]}' > "$D/waiver.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver "$D/waiver.json" --today 2026-12-22 > "$D/waived.log" 2>&1 || status=$?
  if [ "$status" != 0 ]; then
    echo "FAIL: the waiver did not accept the cell it names (status $status)" >&2; cat "$D/waived.log" >&2; return 1
  fi
  for want in 'waiver: 1 key(s) x 1 pack(s) = 1 cell(s), dated 2026-12-22, expires 2027-01-15' 'k_two' 'fixture'; do
    grep -qF "$want" "$D/waived.log" || { echo "FAIL: the waiver run did not print: $want" >&2; cat "$D/waived.log" >&2; return 1; }
  done
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver "$D/waiver.json" --today 2027-01-16 > "$D/expired.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'expired on 2027-01-15' "$D/expired.log"; then
    echo "FAIL: an expired waiver did not fail the gate naming its date (status $status)" >&2; cat "$D/expired.log" >&2; return 1
  fi
  printf '%s\n' "<script>t('k_one') t('k_two') t('k_three')</script>" > "$D/shell/index.html"
  printf '%s\n' '{"k_one":"One","k_two":"Two","k_three":"Three"}' > "$D/shell/lang/en.json"
  bash "$HERE/generate-shell-keys.sh" "$D/shell" > "$D/scan2.log"
  # A KEY OUTSIDE THE WAIVER IS A FALLBACK TOO, AND STILL NAMED. The tree grew k_three; the waiver covers k_two;
  # the gate must say k_three out loud even though it passes, which is the half that keeps a fallback visible.
  printf '%s\n' '{"date":"2026-12-26","issued":1,"due":"2099-01-01","cells":[["fr","k_three"]]}' > "$D/fb2.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver "$D/waiver.json" --today 2026-12-22 --fallbacks "$D/fb2.json" > "$D/extra.log" 2>&1 || status=$?
  if [ "$status" != 0 ] || ! grep -qF 'fallback:' "$D/extra.log" || ! grep -qF 'k_three' "$D/extra.log"; then
    echo "FAIL: a key outside the waiver was not counted as a named fallback (status $status)" >&2; cat "$D/extra.log" >&2; return 1
  fi
  printf '%s\n' '{"k_one":"Un","k_two":"Deux","k_three":"Trois"}' > "$D/shell/lang/fr.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver "$D/waiver.json" --today 2026-12-22 > "$D/stale.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'stale' "$D/stale.log"; then
    echo "FAIL: a stale waiver did not fail the gate (status $status)" >&2; cat "$D/stale.log" >&2; return 1
  fi
  # A NAMED WAIVER THAT IS MISSING IS NOT NO WAIVER: the wrapper passes a filename, and an absent path used to read
  # as an empty waiver, which reported the whole debt as new work. It must refuse instead, and name the path.
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver "$D/does-not-exist.json" > "$D/missing.out" 2> "$D/missing.err" || status=$?
  if [ "$status" != 3 ] || ! grep -qF "$D/does-not-exist.json" "$D/missing.err"; then
    echo "FAIL: a waiver path that does not exist did not refuse by name (status $status)" >&2
    cat "$D/missing.err" >&2; return 1
  fi
  rm -rf "$D"
  echo 'PASS: the waiver accepted exactly the cells it names, went red when expired or stale, and a missing waiver path refused by name'
}


# A PACK OWES ONLY THE CATEGORIES ITS LANGUAGE DEFINES. Two fixtures, because the rule has two halves and the
# half that has never been tested is the one that lets a language off: a pack missing a category its language
# DOES define must still fail, and a pack missing one it does not define must pass. cy defines few; ja does not.
plural_category_self_test(){
  local D status
  D=$(mktemp -d)
  mkdir -p "$D/shell/lang"
  printf '%s\n' '{"en":{},"cy":{},"ja":{}}' > "$D/shell/lang/index.json"
  printf '%s\n' "<script>t('plf_apps_one') t('plf_apps_few') t('plf_apps_other')</script>" > "$D/shell/index.html"
  printf '%s\n' '{"plf_apps_one":"1 application","plf_apps_few":"{n} applications","plf_apps_other":"{n} applications"}' > "$D/shell/lang/en.json"
  # both packs carry one and other and neither carries few: cy owes few and must be named, ja does not and must not be
  printf '%s\n' '{"plf_apps_one":"1 cais","plf_apps_other":"{n} o geisiadau"}' > "$D/shell/lang/cy.json"
  printf '%s\n' '{"plf_apps_one":"1 件のアプリ","plf_apps_other":"{n} 件のアプリ"}' > "$D/shell/lang/ja.json"
  bash "$HERE/generate-shell-keys.sh" "$D/shell" > "$D/scan.log"
  # A MISSING FORM IS A NAMED FALLBACK, AND THE PLURAL RULE STILL HAS TO HOLD: cy owes plf_apps_few and is named
  # as falling back for it, and ja is not charged for a form its language does not define.
  printf '%s\n' '{"date":"2026-12-26","issued":1,"due":"2099-01-01","cells":[["cy","plf_apps_few"]]}' > "$D/fb-plural.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none --fallbacks "$D/fb-plural.json" > "$D/cat.log" 2>&1 || status=$?
  if [ "$status" != 0 ] || ! grep -F 'plf_apps_few' "$D/cat.log" | grep -qF 'cy'; then
    echo "FAIL: a pack missing a category its language defines was not named as falling back (status $status)" >&2
    cat "$D/cat.log" >&2; rm -rf "$D"; return 1
  fi
  if grep -F 'plf_apps_few' "$D/cat.log" | grep -qF 'ja'; then
    echo "FAIL: a pack was charged for a plural category its language does not define" >&2
    cat "$D/cat.log" >&2; rm -rf "$D"; return 1
  fi
  # give cy the form it owed: the same fixture must now pass, so the first failure was the category and not the pack
  printf '%s\n' '{"plf_apps_one":"1 cais","plf_apps_few":"{n} o geisiadau","plf_apps_other":"{n} o geisiadau"}' > "$D/shell/lang/cy.json"
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none > "$D/cat2.log" 2>&1 || status=$?
  if [ "$status" != 0 ]; then
    echo "FAIL: the fixture did not pass once the owed category was filled (status $status)" >&2
    cat "$D/cat2.log" >&2; rm -rf "$D"; return 1
  fi
  rm -rf "$D"
  echo 'PASS: a pack missing a category its language defines is named as falling back, and the category its language does not define was not charged'
}

refuse_release_self_test(){
  # THE RELEASE REFUSAL IS A RULE, SO IT CARRIES ITS OWN FIXTURES. It landed without one on 2026-12-27, which is the
  # shape of a rule that stops being true quietly: the mode was reachable, nothing exercised it, and a mode nothing
  # exercises is a mode that can start answering "proceed" without anybody noticing. Five cases, and each one is a
  # different way a release could carry English cells and still be cut.
  local D status
  D="$(mktemp -d)"
  # a. no file at all: nothing is carried, so nothing is refused. Absence is a finding here, not a failure - the file
  #    only exists while there is something to name.
  status=0; bash "$HERE/check-selected-shell-keys.sh" --refuse-release > "$D/absent.log" 2>&1 || status=$?
  if [ "$status" != 0 ] || ! grep -qF 'nothing to refuse' "$D/absent.log"; then
    echo "FAIL: no pending-person file must read as nothing to refuse (status $status)" >&2; cat "$D/absent.log" >&2; rm -rf "$D"; return 1
  fi
  # b. one unexpired cell: a release must refuse, and the refusal must name the cell and its expiry.
  printf '%s\n' '{"issued":1,"cells":[["am","ab_sub"]],"expires":"2099-01-01"}' > "$HERE/lang-keys-pending-person.json"
  status=0; bash "$HERE/check-selected-shell-keys.sh" --refuse-release > "$D/live.log" 2>&1 || status=$?
  rm -f "$HERE/lang-keys-pending-person.json"
  if [ "$status" != 1 ] || ! grep -qF 'am ab_sub' "$D/live.log" || ! grep -qF '2099-01-01' "$D/live.log"; then
    echo "FAIL: a release carrying an unexpired pending-person cell was not refused by name (status $status)" >&2; cat "$D/live.log" >&2; rm -rf "$D"; return 1
  fi
  # c. expired: the gate reds on an expired file of its own accord, so the release refusal has nothing to add.
  printf '%s\n' '{"issued":1,"cells":[["am","ab_sub"]],"expires":"2020-01-01"}' > "$HERE/lang-keys-pending-person.json"
  status=0; bash "$HERE/check-selected-shell-keys.sh" --refuse-release > "$D/old.log" 2>&1 || status=$?
  rm -f "$HERE/lang-keys-pending-person.json"
  if [ "$status" != 0 ] || ! grep -qF 'expired' "$D/old.log"; then
    echo "FAIL: an expired pending-person file must not refuse a release (status $status)" >&2; cat "$D/old.log" >&2; rm -rf "$D"; return 1
  fi
  # d. unreadable JSON: "no entries" was never established, so it is could-not-run, never a pass.
  printf '%s\n' '{"cells": [' > "$HERE/lang-keys-pending-person.json"
  status=0; bash "$HERE/check-selected-shell-keys.sh" --refuse-release > "$D/bad.log" 2>&1 || status=$?
  rm -f "$HERE/lang-keys-pending-person.json"
  if [ "$status" != 3 ] || ! grep -qF 'COULD-NOT-RUN' "$D/bad.log"; then
    echo "FAIL: an unreadable pending-person file must stop as could-not-run (status $status)" >&2; cat "$D/bad.log" >&2; rm -rf "$D"; return 1
  fi
  # e. no expiry: the same reason. A file with no expiry is a waiver that never ends, which is the loosening this
  #    whole mechanism exists to avoid.
  printf '%s\n' '{"issued":1,"cells":[["am","ab_sub"]]}' > "$HERE/lang-keys-pending-person.json"
  status=0; bash "$HERE/check-selected-shell-keys.sh" --refuse-release > "$D/noexp.log" 2>&1 || status=$?
  rm -f "$HERE/lang-keys-pending-person.json"
  if [ "$status" != 3 ] || ! grep -qF 'COULD-NOT-RUN' "$D/noexp.log"; then
    echo "FAIL: a pending-person file with no expiry must stop as could-not-run (status $status)" >&2; cat "$D/noexp.log" >&2; rm -rf "$D"; return 1
  fi
  rm -rf "$D"
  echo 'PASS: the release refusal refuses a live entry by name, lets an expired one through, and stops as could-not-run on an unreadable or undated file'
}

case "${1:-}" in
  --prepare)
    LOCK="${2:?lock file}"
    echo "measured tree: $(measured_tree)"
    bash "$HERE/generate-shell-keys.sh" "$SHELL_DIR"
    # THE FINGERPRINT IS TAKEN BEFORE THE GATE'S VERDICT, NOT AFTER IT. The question the build asks later is "did these
    # inputs change after the gate", and that question is answerable whether the gate passed or refused. Writing the lock
    # after check_keys meant a refusal left no fingerprint at all, and the build then reported a change that never happened.
    key_inputs "$SHELL_DIR" > "$LOCK"
    check_keys "$SHELL_DIR"
    PREP_RC=$?
    # WHEN A DISPATCH ASKED FOR A RE-ISSUE, THE RUN SHOWS THE RECORD IT WROTE. A run that reports success without
    # showing the issued number, the reason and the due date has not shown that the record changed, and the whole
    # point of the re-issue is that the record follows the measurement. Unchanged is a plain failure with both
    # numbers, not a quiet pass.
    if [ -n "${REISSUE_FALLBACKS_REASON:-}" ]; then
      python3 - "$HERE/lang-fallbacks.json" "$PREP_RC" <<'PY'
import json, sys
path, rc = sys.argv[1], int(sys.argv[2])
d = json.load(open(path, encoding="utf-8"))
hist = d.get("issuance_history") or []
last = hist[-1] if hist else {}
print("record after this run: issued %s, due %s, cells %d" % (d.get("issued"), d.get("due"), len(d.get("cells") or [])))
print("  last issuance: %s -> %s on %s: %s" % (last.get("from"), last.get("to"), last.get("date"), (last.get("reason") or "")[:200]))
if rc != 0:
    print("FAIL: the checker exited %d even though a re-issue reason was given, so the record may not have followed the measurement" % rc)
    sys.exit(1)
PY
      PREP_RC=$?
    fi
    exit "$PREP_RC" ;;
  --verify)
    LOCK="${2:?lock file}"
    echo "measured tree: $(measured_tree)"
    verify_inputs "$LOCK" "$SHELL_DIR" ;;
  --self-test)
    DIR=$(mktemp -d)
    trap 'rm -rf "$DIR"' EXIT
    mkdir -p "$DIR/lang"
    printf '%s\n' '{"en":{},"fr":{}}' > "$DIR/lang/index.json"
    printf '%s\n' "<script>t('fixture_rendered_key')</script>" > "$DIR/index.html"
    printf '%s\n' '{"fixture_rendered_key":"A drawn label"}' > "$DIR/lang/en.json"
    printf '%s\n' '{"fixture_rendered_key":"Un libellé affiché"}' > "$DIR/lang/fr.json"
    bash "$HERE/generate-shell-keys.sh" "$DIR" > "$DIR/scanner.log"
    check_keys "$DIR" none
    key_inputs "$DIR" > "$DIR/inputs.sha256"
    verify_inputs "$DIR/inputs.sha256" "$DIR"
    printf '%s\n' '{"spare_key":"Une autre valeur"}' > "$DIR/lang/fr.json"
    # A KEY THE PACK DOES NOT CARRY IS A NAMED FALLBACK, AND ITS COUNT IS A RATCHET. Four runs over one fixture,
    # each in the direction that matters: at the issued count it passes and names the key and the pack; above it
    # the gate fails as a rise; at the count on its due date it fails as a stall, because a fallback nobody
    # chases is a fallback that stays; and below the record it passes and says to re-issue the record lower.
    # The fixture's own record is passed in every run, because the tree's record is not this fixture's business.
    printf '%s\n' '{"date":"2026-12-26","issued":1,"due":"2099-01-01","cells":[["fr","fixture_rendered_key"]]}' > "$DIR/fb-ok.json"
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-ok.json" > "$DIR/fb.log" 2>&1 || status=$?
    if [ "$status" != 0 ] || ! grep -qF 'fallback: 1 cell(s)' "$DIR/fb.log" || ! grep -qF 'fixture_rendered_key' "$DIR/fb.log"; then
      echo "FAIL: a missing drawn key was not counted and named as a fallback (status $status)" >&2
      cat "$DIR/fb.log" >&2; exit 1
    fi
    printf '%s\n' '{"date":"2026-12-26","issued":0,"due":"2099-01-01","cells":[]}' > "$DIR/fb-rose.json"
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-rose.json" > "$DIR/fb-rise.log" 2>&1 || status=$?
    if [ "$status" != 1 ] || ! grep -qF 'the fallback count rose from 0 to 1' "$DIR/fb-rise.log"; then
      echo "FAIL: a fallback count above its record did not fail as a rise (status $status)" >&2
      cat "$DIR/fb-rise.log" >&2; exit 1
    fi
    printf '%s\n' '{"date":"2026-01-01","issued":1,"due":"2026-01-02","cells":[["fr","fixture_rendered_key"]]}' > "$DIR/fb-stall.json"
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-stall.json" > "$DIR/fb-stall.log" 2>&1 || status=$?
    if [ "$status" != 1 ] || ! grep -qF 'it has not fallen' "$DIR/fb-stall.log"; then
      echo "FAIL: a fallback count that did not fall by its due date did not fail as a stall (status $status)" >&2
      cat "$DIR/fb-stall.log" >&2; exit 1
    fi
    printf '%s\n' '{"date":"2026-12-26","issued":2,"due":"2026-12-27","cells":[["fr","fixture_rendered_key"],["fr","spare_key"]]}' > "$DIR/fb-fell.json"
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-fell.json" > "$DIR/fb-fell.log" 2>&1 || status=$?
    if [ "$status" != 0 ] || ! grep -qF 'the count fell from 2 to 1' "$DIR/fb-fell.log"; then
      echo "FAIL: a fallback count below its record did not pass and say to re-issue it (status $status)" >&2
      cat "$DIR/fb-fell.log" >&2; exit 1
    fi
    # A RAISE IS LEGAL ONLY WHEN THE RECORD SAYS WHY, AND IT KEEPS SAYING WHY. The 59 English copies are about to
    # become absent cells, which is an honest state and also a higher fallback count; a ratchet with no way to say
    # that would be bypassed by editing the record, and a ratchet that accepts any raise would be a cap, not a
    # ratchet. So the increase is written as an issuance history entry with its own date and reason, and every run
    # afterwards prints that line. Three fixtures: a raise with a reason passes and prints, the same raise without
    # one fails and leaves the record alone, and a record that carries an unreasoned raise in its history is
    # refused on read, so a reason cannot be dropped from a file by hand and stay legal.
    printf '%s\n' '{"date":"2026-12-26","issued":0,"due":"2099-01-01","initial_issued":0,"issuance_history":[],"cells":[]}' > "$DIR/fb-reasonless.json"
    cp "$DIR/fb-reasonless.json" "$DIR/fb-reasonless.before"
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-reasonless.json" \
        --write-fallbacks --today 2026-12-27 > "$DIR/fb-no-reason.log" 2>&1 || status=$?
    if [ "$status" != 1 ] || ! grep -qF 'raises 0 to 1 without a written reason' "$DIR/fb-no-reason.log"; then
      echo "FAIL: a fallback re-issue that raises the count with no reason did not fail by name (status $status)" >&2
      cat "$DIR/fb-no-reason.log" >&2; exit 1
    fi
    if ! cmp -s "$DIR/fb-reasonless.json" "$DIR/fb-reasonless.before"; then
      echo "FAIL: a refused re-issue still wrote the record" >&2; exit 1
    fi
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-reasonless.json" \
        --write-fallbacks --today 2026-12-27 \
        --fallback-reissue-reason '1 English copy reclassified as absent, because a cell carrying English pretends to be translated' \
        > "$DIR/fb-reason.log" 2>&1 || status=$?
    if [ "$status" != 0 ] || ! grep -qF 'wrote' "$DIR/fb-reason.log"; then
      echo "FAIL: a fallback re-issue carrying a reason did not pass (status $status)" >&2
      cat "$DIR/fb-reason.log" >&2; exit 1
    fi
    if ! python3 -c 'import json,sys; r=json.load(open(sys.argv[1])); h=r["issuance_history"]; sys.exit(0 if r["issued"]==1 and r["initial_issued"]==0 and len(h)==1 and h[0]["from"]==0 and h[0]["to"]==1 and "pretends to be translated" in h[0]["reason"] and r["due"]=="2099-01-01" else 1)' "$DIR/fb-reasonless.json"; then
      echo "FAIL: the reasoned re-issue did not record its history, keep its opening count and keep its due date" >&2
      cat "$DIR/fb-reasonless.json" >&2; exit 1
    fi
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-reasonless.json" \
        --today 2026-12-28 > "$DIR/fb-reason-print.log" 2>&1 || status=$?
    if [ "$status" != 0 ] || ! grep -qF 'fallback re-issued 2026-12-27: 0 -> 1. Reason: 1 English copy reclassified as absent' "$DIR/fb-reason-print.log"; then
      echo "FAIL: a reasoned re-issue was not printed on the next run (status $status)" >&2
      cat "$DIR/fb-reason-print.log" >&2; exit 1
    fi
    printf '%s\n' '{"date":"2026-12-27","issued":1,"due":"2099-01-01","initial_issued":0,"issuance_history":[{"from":0,"to":1,"date":"2026-12-27"}],"cells":[["fr","fixture_rendered_key"]]}' > "$DIR/fb-unreasoned.json"
    status=0
    python3 "$HERE/check-lang-keys.py" --dir "$DIR" --waiver none --fallbacks "$DIR/fb-unreasoned.json" > "$DIR/fb-unreasoned.log" 2>&1 || status=$?
    if [ "$status" != 1 ] || ! grep -qF 'raises 0 to 1 without a written reason' "$DIR/fb-unreasoned.log"; then
      echo "FAIL: a record carrying an unreasoned raise in its history was not refused (status $status)" >&2
      cat "$DIR/fb-unreasoned.log" >&2; exit 1
    fi
    # Same defect one line down: verify_inputs prints "FAIL: ... changed after the gate" to stderr, which is the
    # answer this fixture wants and not a red. Its words are kept in the log, and the pass is said in the fixture's
    # own voice.
    if verify_inputs "$DIR/inputs.sha256" "$DIR" > "$DIR/verify.log" 2>&1; then
      echo 'FAIL: changed pack accepted after gate' >&2
      exit 1
    fi
    if ! grep -qF 'changed after the gate' "$DIR/verify.log"; then
      echo 'FAIL: the post-gate change was rejected for some other reason' >&2
      cat "$DIR/verify.log" >&2
      exit 1
    fi
    # A LOCK THAT WAS NEVER WRITTEN IS COULD-NOT-MEASURE, NOT A CHANGE. Run 52088415842 read the refusal below as a finding
    # about the tree; this case makes the other answer impossible to reach by accident.
    rm -f "$DIR/no-lock.sha256"
    status=0
    verify_inputs "$DIR/no-lock.sha256" "$DIR" > "$DIR/verify-nolock.log" 2>&1 || status=$?
    if [ "$status" != 3 ] || ! grep -qF 'COULD-NOT-MEASURE: no fingerprint was recorded at the gate' "$DIR/verify-nolock.log"; then
      echo "FAIL: a missing fingerprint did not answer COULD-NOT-MEASURE with 3 (status $status)" >&2
      cat "$DIR/verify-nolock.log" >&2; exit 1
    fi
    # AND A REAL CHANGE NAMES THE FILE THAT MOVED, because "something changed" is not a report.
    key_inputs "$DIR" > "$DIR/changed.sha256"
    printf '%s\n' '{"k_changed":"x"}' > "$DIR/lang/fr.json"
    status=0
    verify_inputs "$DIR/changed.sha256" "$DIR" > "$DIR/verify-named.log" 2>&1 || status=$?
    if [ "$status" != 1 ] || ! grep -qF 'lang/fr.json' "$DIR/verify-named.log"; then
      echo "FAIL: a changed pack was refused without naming the file that moved (status $status)" >&2
      cat "$DIR/verify-named.log" >&2; exit 1
    fi
    echo 'PASS: a missing fingerprint is COULD-NOT-MEASURE with 3 and never a change, and a real change names the file that moved'
    echo 'PASS: a missing drawn key is a named fallback, the fallback count fails when it rises and when it has not fallen by its due date and passes when it falls, a raise passes only with a written reason and prints it afterwards, and a changed post-gate pack was rejected'
    waiver_self_test
    english_copy_self_test
    frozen_list_self_test
    plural_category_self_test
    refuse_release_self_test ;;
  --refuse-release)
    # A PENDING-PERSON ENTRY MAY CARRY A PROOF DISC AND MAY NOT CARRY A PUBLISHED RELEASE. A disc is a
    # measurement - it exists so somebody can look at what the image really draws. A release is a promise that
    # the product is finished, and the product's own rule is that all 98 languages are verified in shipped apps
    # before one is cut. So the same file that lets a disc say "these cells are still English, here is why and
    # until when" is a refusal where the target is a release, and it stays a refusal for as long as any entry it
    # would carry is unexpired. This is a check, not a comment: it runs where the release is created.
    PENDING="$HERE/lang-keys-pending-person.json"
    if [ ! -f "$PENDING" ]; then
      echo "release: no $PENDING, so no pending-person entry would be carried and there is nothing to refuse"
      exit 0
    fi
    python3 - "$PENDING" <<'PYEOF'
import datetime, json, sys
path = sys.argv[1]
try:
    doc = json.load(open(path))
except Exception as exc:
    print(f"COULD-NOT-RUN: {path} could not be read as JSON ({exc}), so whether a release may carry it was not measured")
    raise SystemExit(3)
expires = doc.get("expires") or ""
cells = doc.get("cells") or []
if not expires:
    print(f"COULD-NOT-RUN: {path} names no expiry, so whether its entries are still live was not measured")
    raise SystemExit(3)
try:
    exp = datetime.date.fromisoformat(expires)
except ValueError:
    print(f"COULD-NOT-RUN: {path} has an expiry this check cannot read ({expires!r})")
    raise SystemExit(3)
today = datetime.date.today()
if exp >= today:
    named = ", ".join(f"{c[0]} {c[1]}" for c in cells[:6] if isinstance(c, list) and len(c) >= 2)
    print(f"FAIL: this release would carry {len(cells)} pending-person cell(s) that do not expire until {expires}, and a published release may not carry one: {named}{' ...' if len(cells) > 6 else ''}.")
    print("      A disc may carry them - that is what the file is for - but a release promises all 98 languages are verified in shipped apps.")
    raise SystemExit(1)
print(f"release: the pending-person entries expired on {expires} ({today} is after), so a release may carry them")
PYEOF
    ;;
  *) echo 'Use --prepare LOCK, --verify LOCK, --refuse-release or --self-test' >&2; exit 2 ;;
esac
