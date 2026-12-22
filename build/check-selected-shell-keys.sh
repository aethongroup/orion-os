#!/usr/bin/env bash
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
  rm -rf "$D"
  echo 'PASS: the waiver accepted exactly the cells it names and went red when expired, stale, or asked to cover a key it does not name'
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
    test "$status" = 1
    grep -F 'fr' "$DIR/gate.log" | grep -F 'fixture_rendered_key'
    if verify_inputs "$DIR/inputs.sha256" "$DIR"; then
      echo 'FAIL: changed pack accepted after gate' >&2
      exit 1
    fi
    echo 'PASS: a missing drawn key and a changed post-gate pack were both rejected'
    waiver_self_test ;;
  *) echo 'Use --prepare LOCK, --verify LOCK or --self-test' >&2; exit 2 ;;
esac
