#!/usr/bin/env sh
# The re-vendor's own refusal, proved: a shell whose packs do not carry the keys its page draws
# does not leave build/fetch-shell.py.
#
# Why this is a test and not a claim: on 2026-12-25 the re-vendor took the shell to v866, 96 packs
# did not carry s3_nobatt and s3_nonet, the fill named the gap instead of filling it, and the run
# exited 0 - so the commit landed and the disc stopped on 192 cells one build later. The gate that
# would have refused that tree existed and was never called from here. This runs the fixture that
# proves the call is made, in both directions.
#
# Run: sh build/tests/fetch-shell-pack-gate.sh   (exit 0 both directions hold, 1 one did not)
set -eu
here="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$here"
python3 build/fetch-shell.py --self-test
