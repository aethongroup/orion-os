# ORION: known problems, and where each one stands

He asked for a system that takes the best of Windows, Mac and Linux and has none of their recurring
problems (2026-12-05). This file is the honest ledger of that promise: every problem we know about,
what we do about it, and the mechanism that makes the answer true. It is not a feature list.

This tree is the web shell. It cannot run a Windows program, a Mac program or an Android app at
all - not partially, not through a helper. The rows that speak about them say what the installed
system does (aethongroup/aethon-desktop) and what this build does, which is refuse them plainly
rather than offer a button that fails. A reader should not have to infer that from a citation.

Rules for this file, enforced by `tools/check-known-problems.mjs`:

- Every row has five fields: the problem, the system it comes from, the bucket, the reason, and the mechanism.
- The bucket is one of **avoided by design**, **mitigated**, **out of scope**.
- **Avoided by design** is refused unless the mechanism names something real: a file in this tree, a
  file and line, or a named check. A promise with no mechanism is marketing.
- A mechanism names a **file and a symbol in it** (`index.html:apRender`), not a line number: a line drifts
  the moment anyone edits above it, and a stale line passes a check that only asks whether the line exists.
  Three citations in this file were exactly that - a wallpaper comment standing in for a caught exception -
  which is why the rule is a symbol now. The symbol must appear in that file, and a mechanism the check
  cannot resolve is refused rather than passed.
- Nothing here claims something ORION cannot show today.

| Problem | Comes from | Bucket | Reason | Mechanism |
| --- | --- | --- | --- | --- |
| A crashing program takes the whole desktop down with it | Windows | mitigated | A panel whose draw throws draws its own failure - the category, the exception, and a console line naming both - instead of leaving the previous screen looking like it worked, and the desktop keeps running because each window draws in its own function. A program that throws is not caught: that window stops where it threw and keeps what it had drawn, which is why this row is mitigated and not avoided | index.html:apRender |
| Kernel panic or driver crash | Windows, macOS, Linux | out of scope | The kernel underneath ORION is Linux's. We do not write or ship a kernel, so a driver fault is the kernel's failure and not something the shell can prevent | none |
| Game and program installers failing with cryptic errors ("isdone" and the like) | Windows | mitigated | On the installed system these run under Wine, where a program that fails can be fixed one at a time. This tree cannot run an installer at all and offers none | aethongroup/aethon-desktop (installed system) |
| Windows programs not running | Windows | mitigated | Wine runs many of them, not all, and only on the installed system. In this tree none run: the program card says that in words instead of offering a button that fails | index.html prog_runs_elsewhere |
| Mac programs not running | macOS | out of scope | They need Apple's hardware and frameworks. No machine that is not a Mac can run them, this tree included, and saying otherwise would be a lie | none |
| Android apps on the web build | Android | out of scope | A page in a browser cannot run an APK. This tree does not try, and no button in it claims to | none |
| Android apps on the installed system | Android | mitigated | The installed system carries an Android layer. This tree has no layer, no emulator and no way to start an APK | aethongroup/aethon-desktop (installed system) |
| Banking and other apps that check the device they run on | Android | out of scope | They verify the hardware they are installed on. A compatibility layer cannot pass that check honestly, so they are refused rather than faked | aethongroup/aethon-desktop (installed system) |
| An update changing the system while you are working in it | Windows, macOS | avoided by design | A new build never restarts the shell on its own. It waits, says it is waiting, and applies when the person presses Update | index.html upd_manual |
| Work lost when the device runs out of storage | Windows, macOS, Linux | mitigated | A save that cannot be written says so instead of failing quietly: the write is caught and the person gets the storage-full message. What is still true is that the work in that unsaved change is lost - the system says so, it does not recover it | index.html:save |
| Not knowing how much space the system is using | Windows, macOS | mitigated | The storage readout comes from the browser's own estimate for this device, and shows nothing when the device will not answer | index.html:diskInfo |
| A status reading that looks real but was invented | Windows, macOS, Linux | avoided by design | Where the platform will not report a battery or a network, the bar shows "not available" rather than a plausible number | index.html m_na |
| Requirements shown as the specification's numbers rather than this machine's | Windows | avoided by design | About reads the machine and marks each requirement met or not met, and says "cannot be read here" where it cannot | index.html ab_met |
| A program that cannot start, failing with no explanation | Windows, macOS | avoided by design | A program that is not on disk, or whose system did not answer, says which of the two it is | index.html prog_launch_failed |
| Losing everything on a reinstall | Windows, macOS | out of scope | ORION has no account, no cloud copy and no migration path between machines today. Anything kept in it lives on that device | none |
