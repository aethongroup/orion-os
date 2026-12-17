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
check_keys(){ python3 "$HERE/check-lang-keys.py" --require-index --dir "$1"; }

case "${1:-}" in
  --prepare)
    LOCK="${2:?lock file}"
    bash "$HERE/generate-shell-keys.sh" "$SHELL_DIR"
    check_keys "$SHELL_DIR"
    key_inputs "$SHELL_DIR" > "$LOCK" ;;
  --verify)
    LOCK="${2:?lock file}"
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
    check_keys "$DIR"
    key_inputs "$DIR" > "$DIR/inputs.sha256"
    verify_inputs "$DIR/inputs.sha256" "$DIR"
    printf '%s\n' '{"spare_key":"Une autre valeur"}' > "$DIR/lang/fr.json"
    status=0
    check_keys "$DIR" > "$DIR/gate.log" 2>&1 || status=$?
    test "$status" = 1
    grep -F 'fr' "$DIR/gate.log" | grep -F 'fixture_rendered_key'
    if verify_inputs "$DIR/inputs.sha256" "$DIR"; then
      echo 'FAIL: changed pack accepted after gate' >&2
      exit 1
    fi
    echo 'PASS: a missing drawn key and a changed post-gate pack were both rejected' ;;
  *) echo 'Use --prepare LOCK, --verify LOCK or --self-test' >&2; exit 2 ;;
esac
