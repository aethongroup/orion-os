#!/bin/sh
# The HOW-TO-JOIN.txt a release carries, in one place.
#
# It was written twice - once in the build's own publish step, once in publish-from-run.yml - and
# two renderings of one fact is how the help page inside the image came to point at a sums file
# name that existed in no release. The text is generated from the release's own name and volume
# count, so it cannot describe a different release than the one it ships with.
#
# usage: release-howto.sh <iso-name> <volume-count>
set -eu
NAME="${1:?iso file name}"
N="${2:?volume count}"
# The image's size, rounded for a person, from the file itself where the caller has it.
cat <<TXT
The image is about 2.5 GB and a GitHub release asset cannot be 2 GiB or more, so it ships as a
multi-volume 7z archive of $N volumes. Download every volume into one folder and do not rename them.

On a PC with 7-Zip (or p7zip on Linux):
  right-click $NAME.7z.001 and choose Extract, or
  7z x $NAME.7z.001

On Android with ZArchiver (7zip is one of the formats its own page lists):
  put every volume in one folder, tap $NAME.7z.001, Extract here

You get $NAME back. SHA256SUMS.txt has one line per volume and one for the image you get back,
so check whichever file you have against it.

Then write it to a USB stick: EtchDroid on Android over an OTG cable, balenaEtcher or Rufus on a
PC, or
  sudo dd if=$NAME of=/dev/sdX bs=4M status=progress oflag=sync

Room needed on a phone: the volumes are about 2.5 GB together and the extracted image is another
2.5 GB, so about 5 GB free at the same time. A volume that arrived broken is caught by its line
in SHA256SUMS.txt before you extract anything.

Two volumes of the same image can hash differently: a 7z volume carries the archive's own header,
and that header records the files' timestamps, so the same image split on a different day gives
different volume bytes. Check each file against the SHA256SUMS.txt that came with its own release,
never against one from another release.

These are the steps the two apps' own documentation describes. Nobody has run them on a phone
with this image yet, so if a step does not match what the app shows, say so.
TXT
