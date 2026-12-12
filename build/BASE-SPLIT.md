# The base split: part one and part two

His spec, in his words: the first part of ORION gets installed, and the changes go in the
second part. This is how that becomes true on a disk, and what is proven when.

## What the two parts are

**Part one, the base.** The kernel, the boot chain, the Debian userland, the ORION engine
and the shell payload as shipped in an image. It changes only when a new image is written
over it, and its version is the sha256 of a manifest of its own files, recorded in
`/etc/orion/base-version.json` (files, sizes, hashes, and one hash over the manifest).

**Part two, the changes.** Everything the machine or he writes: `/home`,
`/usr/share/orion` (the shell and app bundles the signed channel already replaces),
`/etc/orion`, `/var/lib/orion`, `/var/log/orion`. It lives on its own partition, and no
base write can reach it.

## Where the boundary falls, and why there

The boundary is "what an image ships" against "what a running machine produces". The
shell and the app bundles are on the changes side even though an image ships them,
because the channel already replaces them without a new image: they are part one's
payload but part two's life. Everything else in `/usr` and `/boot` is base.

Layout (GPT, one disk):

| # | partition | contents | mount |
|---|-----------|----------|-------|
| 1 | ESP / bios_grub | boot loader | `/boot/efi` |
| 2 | ORION-BASE | the system tree an image ships | `/` |
| 3 | ORION-DATA | home, orion state, logs | `/var/orion/data`, with bind mounts |

`/home`, `/usr/share/orion`, `/etc/orion`, `/var/lib/orion` and `/var/log/orion` are bind
mounts from ORION-DATA, declared in `/etc/fstab` and by `systemd` unit ordering, so they
are the same paths they are today - nothing in the shell, the first boot, the update
client or the recovery screen has to learn a new path.

## Replacing the base without eating his settings

The base write never touches partition 3. The installer's "replace the base" mode formats
partition 2 only, copies the new image's tree into it, writes the new
`base-version.json`, and leaves partition 3 mounted where it is. The proof is behavioural,
not structural: set a wallpaper, a language and a file in `/home`; replace the base with a
different image; boot; find all three still there, and `base-version.json` naming the new
hash.

## When the new base does not boot

Three layers, in the order they are needed:
1. The boot loader keeps the previous base's entry. Debian's own `recordfail` marks a boot
   that never completed and the next boot falls to the previous entry.
2. `/var/lib/orion/boot-attempts` on partition 3 counts boots that did not reach the
   desktop; the first boot unit clears it. Two attempts without a desktop and the next
   boot takes the previous base entry by name.
3. The previous base's manifest stays on partition 3 (`/var/lib/orion/base-previous/`), so
   the base can be rebuilt from the image the machine came with, without the stick.

## A machine that already has the single-partition install

That machine is the one he may be running, so the installer has to know it. It recognises
an ORION install by `/etc/orion-installed` and by a disk with no ORION-DATA partition, and
offers two paths, in this order:
1. **Split in place**, when the disk has unallocated space after the root partition: create
   ORION-DATA there, move `/home`, `/usr/share/orion`, `/etc/orion`, `/var/lib/orion` and
   `/var/log/orion` onto it, add the fstab entries, reboot. Nothing is reinstalled and the
   base is untouched.
2. **Keep the data, replace the disk layout**, when the disk is full: archive those five
   paths to the installer's medium, repartition, install the base, restore the archive.
   This is the path that has to be tested on a disk that is genuinely full, because it is
   the one that can lose something.

An installer that only knows how to lay down a fresh split strands that machine, which is
worse than leaving it on one partition.

## What is built and proven in this cycle

- the partition layout: ESP, ORION-BASE, ORION-DATA, laid down by the installer;
- the five paths on ORION-DATA, with the update client, the first boot and the shell
  unchanged;
- `/etc/orion/base-version.json` written at install and checked at boot, so a base that is
  not the base it claims to be says so;
- the fresh install proven on a booted system, and the 11 MB delta still applying and
  still rolling back afterwards.

## What is not built in this cycle, and is next

- the base mounted read-only at runtime with a writable overlay on ORION-DATA (the live
  session already runs that way; the installed system does not yet);
- the base-replacement proof: set three things, replace the base, find them;
- the boot-failure fallback chain above;
- the in-place split of an existing single-partition machine.

Stated plainly because a half-applied partition change is worse than a machine still on
one partition: this cycle lands the layout, the mounts and the version check, proven on a
booted system. The read-only base and the replacement proof are the next cycle, and the
update path that works today keeps working through both.
