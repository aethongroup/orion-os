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
  local lock="$1" tree="$2"
  if ! cmp -s "$lock" <(key_inputs "$tree"); then
    echo 'FAIL: the selected shell, key list or packs changed after the gate' >&2
    return 1
  fi
}
check_keys(){ python3 "$HERE/check-lang-keys.py" --require-index --dir "$1" --waiver "${2:-$HERE/lang-keys-waiver.json}"; }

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
  if [ "$status" != 1 ] || ! grep -qF 'Drawn reference only: 2 missing or not a non-empty string; 0 exact English copies' "$D/blank.log"; then
    echo "FAIL: blank and non-string drawn values must count as missing, not English copies (status $status)" >&2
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
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none > "$D/plain.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'k_two' "$D/plain.log"; then
    echo "FAIL: an unwaived gap did not fail the gate naming its key (status $status)" >&2; cat "$D/plain.log" >&2; return 1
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
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver "$D/waiver.json" --today 2026-12-22 > "$D/extra.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -qF 'not on the waiver' "$D/extra.log" || ! grep -qF 'k_three' "$D/extra.log"; then
    echo "FAIL: a key outside the waiver did not fail the gate (status $status)" >&2; cat "$D/extra.log" >&2; return 1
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
  status=0
  python3 "$HERE/check-lang-keys.py" --dir "$D/shell" --waiver none > "$D/cat.log" 2>&1 || status=$?
  if [ "$status" != 1 ] || ! grep -F 'plf_apps_few' "$D/cat.log" | grep -qF 'cy'; then
    echo "FAIL: a pack missing a category its language defines was not refused (status $status)" >&2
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
  echo 'PASS: a pack missing a category its language defines was refused by name, and the category its language does not define was not charged'
}

case "${1:-}" in
  --prepare)
    LOCK="${2:?lock file}"
    echo "measured tree: $(measured_tree)"
    bash "$HERE/generate-shell-keys.sh" "$SHELL_DIR"
    check_keys "$SHELL_DIR"
    key_inputs "$SHELL_DIR" > "$LOCK" ;;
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
    status=0
    check_keys "$DIR" none > "$DIR/gate.log" 2>&1 || status=$?
    # THE FIXTURE'S OWN EXPECTED REFUSAL MUST NOT READ LIKE THE GATE'S. This line used to be printed to stdout
    # by a bare grep, in the gate's exact wording ("fr 1 new missing key(s): fixture_rendered_key"), and a build
    # log scanner cannot tell a refusal the fixture asked for from a refusal the tree earned - on 2026-12-25 it
    # was read as a real red standing between the disc and a boot. The assertion is now explicit and its evidence
    # is a labelled line: the phrase is looked for inside the log, and what reaches stdout says it was expected.
    if [ "$status" != 1 ]; then
      echo "FAIL: a pack missing a drawn key was not refused (status $status)" >&2
      cat "$DIR/gate.log" >&2
      exit 1
    fi
    if ! grep -F 'fr' "$DIR/gate.log" | grep -qF 'new missing key(s): fixture_rendered_key'; then
      echo 'FAIL: the refusal did not name fr and the drawn key that pack is missing' >&2
      cat "$DIR/gate.log" >&2
      exit 1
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
    echo 'PASS: a missing drawn key was refused by name (fr, fixture_rendered_key) and a changed post-gate pack was rejected'
    waiver_self_test
    english_copy_self_test
    frozen_list_self_test
    plural_category_self_test ;;
  *) echo 'Use --prepare LOCK, --verify LOCK or --self-test' >&2; exit 2 ;;
esac
