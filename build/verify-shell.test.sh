#!/usr/bin/env bash
# THE FIXTURE FOR verify-shell.py, IN BOTH DIRECTIONS.
#
# A gate that has only ever been seen pass is a gate whose colour nobody knows. So this runs the verifier twice: once
# against the tree as it stands, which must be green, and once against a copy with one byte of index.html changed,
# which must be RED WITH A NON-ZERO EXIT. The second case is the one that matters - a verifier that prints "SHELL
# PROVENANCE FAILED:" and returns 0 is a red that exists only in a log.
set -uo pipefail
cd "$(dirname "$0")/.."
if ! out=$(python3 build/verify-shell.py 2>&1); then
  printf '%s\n' "$out" | tail -10
  echo "FAIL: the verifier is red on this tree, so it would have to be deleted rather than trusted"
  exit 1
fi
printf '%s\n' "$out" | tail -1
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp -r build/live/includes.chroot/usr/share/orion/shell "$tmp/shell"
python3 - "$tmp/shell/index.html" <<'PY'
import sys
p = sys.argv[1]
b = bytearray(open(p, "rb").read())
b[-2] = (b[-2] + 1) % 256
open(p, "wb").write(bytes(b))
PY
if ORION_SHELL_DIR="$tmp/shell" python3 build/verify-shell.py > "$tmp/out.txt" 2>&1; then
  echo "FAIL: the verifier returned 0 on a tree whose index.html no longer matches the record it ships with"
  tail -5 "$tmp/out.txt"
  exit 1
fi
grep -q 'SHELL PROVENANCE FAILED' "$tmp/out.txt" || { echo "FAIL: the verifier went red without saying why"; tail -5 "$tmp/out.txt"; exit 1; }
echo "PASS: the verifier is green on this tree, and exits non-zero naming the file when index.html stops matching its record"
