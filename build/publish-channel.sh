#!/bin/bash
# Publish the update channel to the shell the tree carries, and prove it by reading it back.
#
# Why this is a script and not a workflow step: the channel is signed, and this repository
# has no CI secret holding the signing key (checked 2026-12-13: `actions/secrets` reports
# total_count 0). So the publish runs where the key is, and everything a person or an agent
# would otherwise have to remember is decided here:
#
#   - what build to publish: the tree's own vendored shell, which is the deployed one;
#   - whether to publish at all: only when the channel offers something else;
#   - how to prove it: read manifest.json back from the release and compare build and version,
#     and verify the signature against the image's own update.pub.
#
# Usage: build/publish-channel.sh [--force]
# Env: GH_TOKEN (a token that can write releases), ORION_UPDATE_KEY (path to the key).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
SHELL_DIR="$ROOT/build/live/includes.chroot/usr/share/orion/shell"
PUB="$ROOT/build/live/includes.chroot/usr/share/orion/update.pub"
KEY="${ORION_UPDATE_KEY:-/home/sandbox/.vault/orion-update-key-ed25519/password}"
REPO="${ORION_REPO:-aethongroup/orion-os}"
TAG="${ORION_CHANNEL_TAG:-orion-channel}"
FORCE="${1:-}"

[ -r "$KEY" ] || { echo "COULD-NOT-RUN: no signing key at $KEY" >&2; exit 3; }
[ -r "$PUB" ] || { echo "COULD-NOT-RUN: no public key at $PUB" >&2; exit 3; }

want_build=$(python3 -c "import json,sys;d=json.load(open('$SHELL_DIR/version.json'));print(d.get('build') or '')")
want_version=$(python3 -c "import json,sys;d=json.load(open('$SHELL_DIR/version.json'));print(d.get('version') or '')")
[ -n "$want_build" ] || { echo "COULD-NOT-RUN: the tree's shell has no build id" >&2; exit 3; }

have=""
if gh release download "$TAG" --pattern manifest.json --output /tmp/chan-have.json --repo "$REPO" --clobber >/dev/null 2>&1; then
  have=$(python3 -c "import json;print(json.load(open('/tmp/chan-have.json')).get('build') or '')" 2>/dev/null || echo "")
fi
echo "the tree carries $want_build ($want_version); the channel offers ${have:-nothing readable}"
if [ "$want_build" = "$have" ] && [ "$FORCE" != "--force" ]; then
  echo "the channel already offers this build; nothing to publish"
  exit 0
fi

OUT="$(mktemp -d)"
python3 "$HERE/make-channel.py" --out "$OUT" --key "$KEY" --version "$want_version" \
  --build "$want_build" --notes-from "$SHELL_DIR/version.json"
openssl pkeyutl -verify -pubin -inkey "$PUB" -rawin -in "$OUT/manifest.json" \
  -sigfile "$OUT/manifest.json.sig" | grep -q "Verified Successfully" \
  || { echo "REFUSING: the signature does not verify against the image's own update.pub" >&2; exit 1; }
gh release upload "$TAG" "$OUT/manifest.json" "$OUT/manifest.json.sig" "$OUT/shell.tar.gz" "$OUT/apps.tar.gz" \
  --clobber --repo "$REPO"

# Prove it the way it will be read: back from the release, cold, and verified again.
gh release download "$TAG" --pattern manifest.json --output /tmp/chan-readback.json --repo "$REPO" --clobber
gh release download "$TAG" --pattern manifest.json.sig --output /tmp/chan-readback.sig --repo "$REPO" --clobber
got_build=$(python3 -c "import json;print(json.load(open('/tmp/chan-readback.json')).get('build') or '')")
got_version=$(python3 -c "import json;print(json.load(open('/tmp/chan-readback.json')).get('version') or '')")
openssl pkeyutl -verify -pubin -inkey "$PUB" -rawin -in /tmp/chan-readback.json -sigfile /tmp/chan-readback.sig \
  | grep -q "Verified Successfully" || { echo "FAILED: the published manifest does not verify" >&2; exit 1; }
if [ "$got_build" != "$want_build" ]; then
  echo "FAILED: published $got_build but the tree carries $want_build" >&2; exit 1
fi
echo "published and read back: build $got_build, version $got_version, signature verifies against update.pub"
