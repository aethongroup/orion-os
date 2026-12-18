#!/bin/bash
# No signing keys in the tree.
#
# Why this exists: build/android-sample/ carried orion-sample.keystore, a key that signed a throwaway APK and was
# committed anyway. A key in a public repository is a key, whatever it signs, and the next person copies the
# pattern rather than reading the reason. The sample's key is now generated at build time into a temporary
# directory and thrown away with it, and this check is what stops one from being added back.
#
# Exit 0 nothing found, 1 a key is tracked, 3 could not look.
set -uo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root" || { echo "COULD NOT LOOK: $root is not readable"; exit 3; }
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "COULD NOT LOOK: $root is not a git work tree"; exit 3; }
found=$(git ls-files | grep -Ei '\.(keystore|jks|p12|pfx|bks)$|(^|/)id_(rsa|ed25519)(\.|$)' || true)
if [ -n "$found" ]; then
  echo "FAIL: a signing key is tracked in this repository:"
  printf '%s\n' "$found" | sed 's/^/  /'
  echo "A key belongs to the machine that signs, not to the tree. Generate it where it is used and delete the file."
  exit 1
fi
echo "no signing keys are tracked"
