#!/usr/bin/env bash
# The vanish guard has to be seen failing, or it is a rule nobody has watched work.
#
# On 2026-12-25 a re-vendor replaced the shell's packs and took 217 translated cells out of de, fr and cy while every
# gate stayed green. This builds the two trees the guard needs - one as the previous commit carried them, one with a
# single filled cell removed - and requires the gate to name that cell. A HEAD built for the test is the only way to
# prove it without waiting for a re-vendor to stage the accident.
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

python3 - "$ROOT" "$TMP" <<'PY'
import importlib.util, json, os, re, shutil, sys
root, tmp = sys.argv[1], sys.argv[2]
spec = importlib.util.spec_from_file_location("clk", os.path.join(root, "build", "check-lang-keys.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
patched = m.with_shell_patches(os.path.join(root, "build/live/includes.chroot/usr/share/orion/shell"))
shutil.copytree(patched, os.path.join(tmp, "head"))
shutil.copytree(patched, os.path.join(tmp, "now"))
# a cell a fill supplies, removed from the second tree only
path = os.path.join(tmp, "now", "lang", "de.json")
raw = open(path, encoding="utf-8").read()
key = "plf_apps_one"
tok = re.search(r',\s*"%s":\s*"(?:[^"\\]|\\.)*"' % re.escape(key), raw)
if not tok:
    sys.exit("fixture: de.json does not carry %s, so the fixture cannot remove it" % key)
open(path, "w", encoding="utf-8").write(raw[:tok.start()] + raw[tok.end():])
print("fixture: removed de %s from the second tree, kept it in the first" % key)
PY

set +e
OUT="$(python3 "$ROOT/build/check-lang-keys.py" --dir "$TMP/now" --head-dir "$TMP/head" \
        --waiver "$ROOT/build/lang-keys-waiver.json" 2>&1)"
RC=$?
set -e
printf '%s\n' "$OUT" | grep -q "gone from their pack: de plf_apps_one" \
  || { echo "FAIL: the vanish guard did not name the removed cell"; printf '%s\n' "$OUT" | tail -5; exit 1; }
[ "$RC" -eq 1 ] || { echo "FAIL: the guard named the cell and exited $RC, not 1"; exit 1; }
printf '%s\n' "$OUT" | grep -q "a fill is a declared shell patch" \
  || { echo "FAIL: the guard did not say why the cell matters"; exit 1; }
echo "PASS: a filled cell removed from its pack is refused, and the cell is named"
