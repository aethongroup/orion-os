#!/bin/sh
# The ISO's file name, from the one place the version lives.
#
# The name used to be typed into every script and workflow that touched the image - about
# fifty places - while brand.env carried its own version line, and the two disagreed: the file
# was orbit-os-0.9-amd64.iso and the installer's welcome screen said "Version 1.0 · Aurora".
# A person who downloaded 0.9 was told they had 1.0. One product has one version, so the number
# lives in brand.env and this prints the name derived from it. Anything that needs the name
# calls this instead of spelling it.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ENV_FILE="$HERE/live/includes.chroot/usr/share/orion/brand/brand.env"
VERSION=$(sed -n 's/^VERSION="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$ENV_FILE" | head -1)
if [ -z "$VERSION" ]; then
  echo "iso-name: no VERSION in $ENV_FILE" >&2
  exit 1
fi
printf 'orbit-os-%s-amd64.iso\n' "$VERSION"
