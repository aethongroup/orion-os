#!/bin/sh
# One sums file for a release: a line per volume, and a line for the image they join into.
#
# Written from the bytes that are about to be uploaded, by both paths that publish (the build's
# own publish step and the publish-from-run workflow), so there is one rendering of this file
# rather than two that can drift. It replaced two files - SHA256SUM.iso.txt for the image and
# SHA256SUMS.parts for the volumes - and a help page inside the image that pointed at a third
# name which existed in no release at all.
#
# The first line is a comment, which sha256sum -c ignores. Without it a person who runs
# `sha256sum -c SHA256SUMS.txt` in the folder holding the volumes sees the joined image's line
# fail with "No such file or directory" - they have not extracted it yet - and reads that as a
# broken download rather than as a file they do not have.
#
# usage: release-sums.sh <iso-file> <parts-dir>
set -eu
ISO="$1"
PARTS="$2"
NAME=$(basename "$ISO")
[ -f "$ISO" ] || { echo "release-sums: no such file: $ISO" >&2; exit 1; }
[ -d "$PARTS" ] || { echo "release-sums: no such directory: $PARTS" >&2; exit 1; }
VOLUMES=$(cd "$PARTS" && ls -1 "$NAME".7z.0* 2>/dev/null || true)
[ -n "$VOLUMES" ] || { echo "release-sums: no $NAME.7z.0* volumes in $PARTS" >&2; exit 1; }
echo "# One line per file this release carries. Check the ones you have: sha256sum -c SHA256SUMS.txt"
( cd "$PARTS" && sha256sum "$NAME".7z.0* )
( cd "$(dirname "$ISO")" && sha256sum "$NAME" )
