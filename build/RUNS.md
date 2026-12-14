# Run log

Cancelled runs are in the list marked cancelled, and a cancellation has two very
different meanings: the run was replaced, or it failed to get started. GitHub has no way
to annotate a run, so the reason goes here, by run id.

## 2026-12-13 - the next run's numbers, written before the run

Build 188 (`f3d1c86`) never reached the install: it stopped at the shell-tip check, so
the recipe fix, the `/boot` listing, the split job and EL-TORITO are all still unproven.
This is what the next run should print, worked out from the code and from 185/186/187's
own numbers, so the run either confirms it or teaches something. A disagreement is the
finding; do not move these to match.

**Disk 24576 MB, one partition** (`ORION_DISK` default 24G):

| what | expected | why |
|---|---|---|
| `ORION_LAYOUT` | `one partition: root 24056MB of 24576MB, swap 512MB, no data partition (4064MB would be left, under the 8192MB floor)` | 24576 - 512 swap - 8 = 24056 |
| `vda1: clean, ... blocks` | about **5,873,000** blocks | 24056 MB decimal = 24,056,000,000 bytes / 4096. 187's 20000 MB root read 4,882,432 blocks = 19,998,441,472 bytes, so the unit is 10^6 and this is arithmetic, not a guess |
| `SPLIT_ROOT_MB` | about **22,300-22,950** | `df -Pm` in MiB; 187 read 18601 for a 20,000 MB root, so the same ratio applied to 24056 MB |
| `SPLIT_FREE_MB` | **about 3,100-3,400** (was predicted 4,800-5,900) | measured in run 49215813291: 22,409 MiB root, 14,338 MiB free at first boot, **3,177 MB free** before the kernel update after the first boot installed 24 programs, so those programs used 19,232 MB. The old prediction assumed 22 programs and ~18.2 GB and was wrong in the benign direction. The floor the kernel stage needs is 2,500 MB, so this is above it - but not by much, and one more program in the list eats the margin. |
| kernel stage | **starts and passes**, printing free space over 2500 MB | 187 refused at 1769 MB on a 20,000 MB root; this is 4056 MB more room |
| `EL_TORITO` | `efi-and-bios`, BIOS `/isolinux/isolinux.bin` and UEFI `/boot/grub/efi.img` | 187's answer; it must not change |

**`SPLIT_BOOT`** - the new line, and the initramfs lead. Expected either
`SPLIT_BOOT=grub vmlinuz-6.1.0-50-amd64 ` (a kernel and no initramfs, which is what 187's
diagnostic found: `/boot/vmlinuz-6.1.0-50-amd64` 8,222,656 bytes and no `initrd.img-*`
match) or a listing that includes an initramfs under a name the record's glob
(`initrd.img-*`) does not match. Either way the next step for split-base-version follows
from that line and not from a theory: the record hashes `vmlinuz-*` and `initrd.img-*`
together, so an initramfs that appears at boot but not under that name explains the
mismatch completely.

**The 64 GB job** (`ORION_STAGES=split`, now runs even when the build job is red): expect
`split-two-partitions` and `split-persists`, the second being a file written into `/home`,
a reboot, and the same file read back on the data device.

## 2026-12-11

- **48662765388** (run 146, head 1cd6fca, push) - **cancelled on purpose at 01:33 Cairo**,
  while still queued and before it started. It built a commit older than the sixteen commits
  waiting to be pushed, so it could not produce the ISO that release needs, and it stood in
  front of that run for about three hours. Run 145 (48662628380, 2f2ea26) was left alone: it
  was already inside its install step and its log is the pre-fix comparison for tonight's
  harness work.

## 2026-12-10

- **48478836930** (head 94d2b29, full gate) - **cancelled on purpose at 05:26Z**, eight
  steps in, before the ISO build. It was superseded: run 48479467656 at 1e9de61 contains
  every commit 94d2b29 has, so nothing about the older head could only be answered here.
  Two full runs in parallel bought nothing and the tail run 48479405756 was waiting
  behind this one.
- **48479006754** (head d9dbe6c, push) - cancelled by a newer push, same concurrency
  group. The commit it carried is in every later head.
- **48479025035** (head d9dbe6c, tail dispatch) - cancelled three minutes after it was
  queued, by a push to main. This is the defect that put the stage in the concurrency
  group: a tail run and the release gate no longer share one.
- **48479285599** (head b55f7c9, push) - cancelled by the next push, same group.
- **48479369914** (head aaa384c, push) - cancelled on purpose at 05:25Z to clear the
  queue for the tail dispatch. The commit it carried is in 1e9de61.
