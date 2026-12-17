#!/usr/bin/env bash
# Derive the gate input from the shell selected for this build, not a remote list.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SHELL_DIR="${1:?selected shell directory}"
mkdir -p "$SHELL_DIR/tools"
TMP="$(mktemp "$SHELL_DIR/tools/asked-for-keys.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
node "$HERE/lib/keys-audit.mjs" --html "$SHELL_DIR/index.html" --lang "$SHELL_DIR/lang" --write-asked "$TMP"
python3 - "$TMP" <<'PY'
import json
import sys
keys = json.load(open(sys.argv[1], encoding="utf-8"))["keys"]
if not keys or len(keys) != len(set(keys)) or not all(isinstance(k, str) and k for k in keys):
    sys.exit("FAIL: scanner did not generate a nonempty list of distinct string keys")
PY
chmod 644 "$TMP"
mv "$TMP" "$SHELL_DIR/tools/asked-for-keys.json"
