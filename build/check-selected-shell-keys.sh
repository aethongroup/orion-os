#!/usr/bin/env bash
# The shell the image ships is a copy of the deployed site, and this gate is what keeps the copy
# honest: the keys the page draws exist in the packs, and neither the page nor the packs changed
# after the gate ran.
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
