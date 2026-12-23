#!/bin/bash
# What the disc says about how it was built, read out of the disc.
#
# usage: disc-build-flags.sh <iso> [key]     (default key: android_image)
#
# build/build.sh writes the flags a chroot hook cannot see into etc/orion/build-flags inside the
# image, because that hook reads them off disk. So that file is the disc's own record of whether
# the Android runtime was staged, and it is the answer a proof needs before it boots anything:
# build-iso.yml's android_image input defaults to off, run 50933423318 published a disc built that
# way, and run 50980558579 booted it and spent twelve minutes reporting eight app failures that
# were all one fact about the disc.
#
# The run's inputs cannot answer this: the API's run object carries no inputs field. The disc can.
#
# Prints the value, or "unknown" with a one-line reason on stderr. Never fails: an unreadable disc
# is the caller's question, not this script's verdict.
set -uo pipefail

iso="${1:-}"
key="${2:-android_image}"
if [ -z "$iso" ] || [ ! -f "$iso" ]; then
  echo "unknown"
  echo "disc-build-flags: no disc at ${iso:-<none>}" >&2
  exit 0
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# The same two-step read build/packed-shell-provenance.py does: the live filesystem out of the
# ISO, then the file out of the filesystem. 7z reads both formats; nothing else on the runner can
# read a squashfs without being installed for it.
if ! 7z x -so "$iso" live/filesystem.squashfs > "$tmp/fs.squashfs" 2> "$tmp/err"; then
  echo "unknown"
  echo "disc-build-flags: could not read the disc's live filesystem ($(head -1 "$tmp/err" 2>/dev/null))" >&2
  exit 0
fi
if ! 7z x -so "$tmp/fs.squashfs" etc/orion/build-flags > "$tmp/flags" 2> "$tmp/err"; then
  echo "unknown"
  echo "disc-build-flags: the disc carries no etc/orion/build-flags ($(head -1 "$tmp/err" 2>/dev/null))" >&2
  exit 0
fi

value="$(sed -n "s/^${key}=//p" "$tmp/flags" | head -1)"
if [ -z "$value" ]; then
  echo "unknown"
  echo "disc-build-flags: the disc's build-flags do not name $key" >&2
  exit 0
fi
echo "$value"
