#!/usr/bin/env python3
"""Every boot entry's append line says what its label promises, and nothing loads by itself.

On 2026-12-19 the entry labelled "Install ORBIT (asks the questions)" was running the
unattended preseed. Its own append line named no preseed at all, so nothing in the menu looked
wrong; what made it wrong was build.sh copying the unattended preseed to config/preseed/orion.cfg,
which live-build turns into the preseed the installer loads on every entry by itself. The entry
would have written a disk without asking, and every photograph of that menu was a picture of a
promise the installer was not keeping.

Two statements of intent live here, and this check compares them:
  - the entries written by 0210-orion-bootentries.hook.binary, which name a preseed explicitly
  - build.sh, which must not hand live-build a preseed to load on its own

What it enforces:
  1. No entry loads a preseed except the unattended one, and that one names preseed-auto.cfg.
  2. Both entries that ask the questions (BIOS and EFI) name preseed-guided.cfg.
  3. build.sh writes nothing into config/preseed/, which is the directory live-build loads from.
  4. Every preseed a menu names is a file the build stages into the installer image.

The runtime half of this is in build/boot-entry-frame.sh: it reads the serial log back and fails
an entry whose boot ran the unattended preseed's early_command. Static check here, boot check
there, because a heredoc can be right and the built ISO still not carry what it says.

Exit 0 the entries and the build agree, 1 they do not and the line says which.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

ENTRIES = os.path.join(ROOT, "build/live/hooks/live/0210-orion-bootentries.hook.binary")
BUILD = os.path.join(ROOT, "build/build.sh")
INSTALLER = os.path.join(ROOT, "build/live/installer")

GUIDED = "preseed-guided.cfg"
AUTO = "preseed-auto.cfg"


def main():
    bad = []
    with open(ENTRIES, encoding="utf-8") as fh:
        entries = fh.read().splitlines()

    # Every line that boots the installer and carries its own arguments.
    boot_lines = [l.strip() for l in entries if re.match(r"^\s*(append|linux)\s", l)]
    if not boot_lines:
        print("FAIL: no installer entry's arguments were found in %s" % os.path.relpath(ENTRIES, ROOT))
        return 1

    for line in boot_lines:
        named = re.findall(r"preseed/file=(\S+)", line)
        unattended = "auto=true" in line
        if unattended:
            if named != ["/cdrom/install/" + AUTO]:
                bad.append("the unattended entry names %s, not /cdrom/install/%s" % (named or "no preseed", AUTO))
            continue
        # Everything else is an entry that asks. It may name the guided preseed and must not name
        # the unattended one.
        for n in named:
            if not n.endswith("/" + GUIDED):
                bad.append("an entry that asks names %s; only %s may be named there" % (n, GUIDED))
        if "/cdrom/install/" + GUIDED not in line and "console=tty0" in line:
            bad.append("an entry that asks names no preseed at all, so it is back to whatever the "
                       "installer loads by itself: %s" % line[:100])

    with open(BUILD, encoding="utf-8") as fh:
        build = fh.read()
    if re.search(r"^\s*cp\s+[^\n]*config/preseed/", build, re.M):
        bad.append("build.sh writes a preseed into config/preseed/, which live-build loads on every "
                   "entry by itself; stage it in config/includes.installer/ and name it in the entry")

    staged = set(os.listdir(INSTALLER))
    for need in (GUIDED, "preseed.cfg"):
        if need not in staged:
            bad.append("build/live/installer/%s does not exist, so no entry can name it" % need)
    # The entries name /cdrom/install/<name>, and only config/includes.binary/install/ puts a
    # file there. config/includes.installer/ goes into the installer image instead, which is
    # where the first attempt staged them: the automatic install then had no answers at all.
    for need in (AUTO, GUIDED):
        if "includes.binary/install/%s" % need not in build:
            bad.append("build.sh does not stage %s into config/includes.binary/install/, so the "
                       "image would not carry the file its entry names" % need)

    if bad:
        print("FAIL: %d problem(s) between the menu and the installer's answers:" % len(bad))
        for b in bad:
            print("       %s" % b)
        return 1
    print("%d installer entry argument line(s) name their own preseed, and nothing loads by itself"
          % len(boot_lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
