# The base split: part one and part two

His spec, in his words: the first part of ORION gets installed, and the changes go in the
second part. This is how that becomes true on a disk, and what is proven when.

**Read this first: the status of each part.** Written 2026-12-13, after run 49057842440.

| part | state |
|---|---|
| the partition layout, by the sizing rule below | built and proven on a booted machine |
| the seven paths on ORION-DATA, by bind mount | built and proven on a 64 GB disk (`ORION_STAGES=split`) |
| `/etc/orion/base-version.json`, written at install, checked at boot | built; the check reports a mismatch on a freshly installed machine and that is **unexplained** (see "What is not built") |
| **"replace the base": format partition 2 only, copy a new tree in, leave partition 3 mounted** | **described in this document and NOT implemented.** No mode, no script, no switch. `grep -r 'replace-base' build/` finds this file and nothing else. |
| the in-place split of an existing single-partition machine | **described and NOT implemented** |
| the read-only base with a writable overlay | **described and NOT implemented** |
| the boot-failure fallback chain | **described and NOT implemented** |
| **UEFI** | **not implemented, and it is the biggest gap in this document.** See below. |

A paragraph below that describes a mode is a description until a run proves it. The
sections marked "what is not built" are the authority on which is which; where the prose
above them reads as if a thing exists, the prose is wrong and this table is right.

## What the two parts are

**Part one, the base.** The kernel, the boot chain, the Debian userland, the ORION engine
and the shell payload as shipped in an image. It changes only when a new image is written
over it, and its version is the sha256 of a manifest of its own files, recorded in
`/etc/orion/base-version.json` (files, sizes, hashes, and one hash over the manifest).

**Part two, the changes.** Everything the machine or he writes: `/home`,
`/usr/share/orion` (the shell and app bundles the signed channel already replaces),
`/etc/orion`, `/var/lib/orion`, `/var/log/orion`, and since 2026-12-13 `/var/cache/apt`
and `/var/lib/apt/lists` - seven paths, not five. On a disk where the sizing rule gives it
one, it lives on its own partition and no base write can reach it. On a disk where the
rule does not, it does not exist, and the machine says so rather than pretending.

## Where the boundary falls, and why there

The boundary is "what an image ships" against "what a running machine produces". The
shell and the app bundles are on the changes side even though an image ships them,
because the channel already replaces them without a new image: they are part one's
payload but part two's life. Everything else in `/usr` and `/boot` is base.

Layout as the installer actually lays it out (msdos/GPT, one disk, from
`build/live/installer/preseed.cfg`, read back from an installed machine in run 49057842440
as `split: root=/dev/vda1, data=/dev/vda3`, 3 partitions):

| # | partition | contents | mount |
|---|-----------|----------|-------|
| 1 | root, ext4, bootable | the system tree an image ships | `/` |
| 2 | swap | 512 MB | - |

**The recipe is not a specification of the disk.** In run 49215813291 the two-entry recipe
(root 24056 MB, swap 512 MB) produced root 22,941 MiB and swap **1,633 MiB**: partman gives
the last partition in a recipe the remainder, so the disk came out fully allocated with
three times the swap the recipe names. Harmless there, and worth writing down, because
anyone reading the recipe as a promise about the layout will be wrong about the second
partition on every disk. Sizes in a recipe are decimal MB, too: 24056 MB is 22,941 MiB,
which is why `df` never shows the recipe's number.
| 3 | data, ext4 | home, orion state, logs, apt's cache and lists | `/var/orion/data`, with bind mounts |

The earlier version of this table said partition 1 was an ESP and partition 2 the base.
That is not what the installer does: there is no ESP, the base is partition 1, and the
second partition is swap. The boot loader goes in the disk's boot record, not in a
partition of its own.

## UEFI: the installer writes a BIOS boot record, and only a BIOS one

Measured 2026-12-13 from the tree and from run 49057842440's build log:

- the recipe makes three partitions and none of them is an EFI system partition;
- `late.sh` installs the boot loader with `grub-install --recheck "$BOOTDEV"` and no
  `--target`. The installer itself booted under BIOS, so grub-install takes its default,
  `i386-pc`, and writes a BIOS boot record;
- nothing in `build/` or `.github/workflows/` mentions OVMF or UEFI: **every VM this
  project has ever booted used QEMU's default BIOS firmware.** So no run has ever
  installed ORION on a UEFI machine, and the one thing a modern machine would do - hand
  the stick to a firmware that looks for an EFI boot entry - has never been tested.

What the *ISO* carries is a different question and is not answered here: live-build's
`binary_grub-efi` stage ran in run 49057842440 and printed "UEFI Secure Boot support
enabled", installing `shim-signed`, `grub-efi-amd64-signed` and `grub-efi-ia32-bin` into
the binary tree, which is the stage that creates the EFI image and the ISO's second El
Torito entry. That is evidence the image has an EFI path; it is not proof, because the
boot catalog has not been read. The check is one command on the built image:
`xorriso -indev output/orion-os-0.9-amd64.iso -report_el_torito` (or `7z l` and look for
`efi.img` / `bootx64.efi`).

The gap that matters: even if the ISO boots under UEFI, **the installer would still write a
BIOS boot record and no ESP**, so a UEFI machine would be left with a disk it cannot boot.
Closing it is a real piece of work - an ESP in the recipe, `grub-install
--target=x86_64-efi --efi-directory=/boot/efi`, `--no-nvram` or NVRAM entries for a
removable install, and a harness run under OVMF to prove it - and it is not in this cycle.

## How big the two parts are, and when there is only one

The base is not a fixed size. `partman/early_command` reads the disk and writes the recipe:

- root = the larger of 20 GB and 20% of the disk, capped at 64 GB;
- if that leaves under 8 GB, there is no data partition and the base takes the disk minus
  512 MB of swap.

The 20 GB floor is a measurement: 13.4 GB installed (run 48720017785) + 2.5 GB for a
kernel + 0.5 GB to keep the previous one. A fixed 18 GB base (run 49057842440) left
1417 MB free after its first boot - 82% full - and could not take a kernel at all.

**Where the recipe is computed, and the trap in it.** The arithmetic lives in
`preseed/early_command`, and the recipe is built there *after* the size is final. Runs
49074900388 and 49092492398 both printed the right answer (`one partition: root 24056MB of
24576MB`) and both installed a **20000 MB root** - 4,882,432 blocks, twice - which is why
the kernel stages kept refusing for want of space.

The cause was not where the computation ran. It was in the command: the recipe string was
assembled from `$ROOT` *before* the branch that raises root to the disk's size, so the
printed layout and the recipe disagreed and only the print was right. An earlier version of
this note blamed `debconf-set` from `partman/early_command` landing after partman-auto had
read the value; that story fit the evidence and was wrong, and moving the computation to
`preseed/early_command` changed nothing, which is what disproved it.

There is no static `partman-auto/expert_recipe` line in the preseed now: one setting, one
writer, with the fallback set by the same command for a machine whose disk it cannot read.

If this has to change again: print what you set, not only what you decided, and read the
size back from the installed machine. The install test prints `SPLIT_ROOT_MB` and
`SPLIT_FREE_MB` for that, and the fsck line in the serial log states the block count, which
is the number that cannot be talked around.

`/home`, `/usr/share/orion`, `/etc/orion`, `/var/lib/orion` and `/var/log/orion` are bind
mounts from ORION-DATA, declared in `/etc/fstab` and by `systemd` unit ordering, so they
are the same paths they are today - nothing in the shell, the first boot, the update
client or the recovery screen has to learn a new path.

## Replacing the base without eating his settings

> **NOT IMPLEMENTED.** Everything in this section is a description of a mode that does not
> exist. It is kept because it is the design the partition is for, and it is the next
> piece of work; it is not a description of this codebase. The proof it describes - set a
> wallpaper, a language and a file in `/home`, replace the base, boot, find all three - has
> never been run, because there is nothing to run it against.

The design: the base write never touches partition 3. A "replace the base" mode would
format the root partition only, copy the new image's tree into it, write the new
`base-version.json`, and leave the data partition mounted where it is.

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

> **NOT IMPLEMENTED.** Neither of the two paths below exists in the installer.

The design: that machine is the one he may be running, so the installer has to know it. It recognises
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

## What is built, and what of it has been proved

Built and proved on a booted machine (runs up to 49057842440):

- the five original paths on ORION-DATA, with the update client, the first boot and the
  shell unchanged;
- `/etc/orion/base-version.json` written at install and checked at boot - written and
  checked, with the mismatch above still open;
- the fresh install proven on a booted system, and the 11 MB delta still applying and
  still rolling back afterwards.

Built on 2026-12-13 and **not yet proved by a run**:

- the sizing rule above. The recipe is written by `partman/early_command` and was measured
  for five disk sizes by running that command against them (24576, 40960, 65536, 524288
  and 2097152 MB), but no machine has installed with it yet: run 49074900388 is the first,
  and it is in flight at the time of writing;
- the two new paths, `/var/cache/apt` and `/var/lib/apt/lists`, on the data partition;
- the 64 GB harness job and its two rows, `split-two-partitions` and `split-persists`. No
  run has produced either row yet.

## What is not built, and is next

- **replace the base** - the mode, and the proof that data survives it. This is the piece
  that makes the data partition worth having;
- the base mounted read-only at runtime with a writable overlay on ORION-DATA (the live
  session already runs that way; the installed system does not yet);
- the boot-failure fallback chain above;
- the in-place split of an existing single-partition machine;
- **an open question with the version check**: on a freshly installed machine
  `orion-base-check` reports a mismatch (run 49057842440: the record names boot
  `25ec558d`, the machine has `75d59440`). The record is written at the very end of the
  install, after `update-grub`; no kernel package and no visible initramfs run appears in
  any boot log; and the hash still moved. Since 2026-12-13 the check prints the record's
  timestamp and every `/boot` file with its size, time and hash, so the next run answers
  it with a measurement instead of another explanation.

Stated plainly because a half-applied partition change is worse than a machine still on
one partition: this cycle lands the layout, the mounts and the version check, proven on a
booted system. The read-only base and the replacement proof are the next cycle, and the
update path that works today keeps working through both.
