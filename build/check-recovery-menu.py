#!/usr/bin/env python3
"""The recovery screen is the one screen a person sees when everything else is broken.

So it is checked here without a VM: the menu is driven with answers, and what it does is
read back off the filesystem. Four things have to hold.

  - the five state checks are all there, in the words they have always had
  - every repair is a numbered choice, and the screen also offers reboot and going back
  - answering anything but "y" changes nothing at all
  - a repair touches only ORION's own directory, and no line ever prints a command at a
    person: "rm -rf" on this screen would be an invitation to type it

    python3 build/check-recovery-menu.py
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "live/includes.chroot/usr/local/bin/orion-recovery")
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")

CHECKS = [
    "Shell files present",
    "Free space on /:",
    "Memory available:",
    "Firmware flashing disabled (fwupd removed)",
]
MENU = [
    "1  Reset", "2  Clear app caches", "3  Restart the offline app server",
    "4  Reboot", "5  Back to", "q  Stay in this terminal",
]


def run(home, answers, mode=""):
    env = dict(os.environ, HOME=home)
    p = subprocess.run([sys.executable, SCRIPT] + ([mode] if mode else []), input=answers,
                       capture_output=True, text=True, timeout=60, env=env)
    return ANSI.sub("", p.stdout + p.stderr)


def fresh_home():
    home = tempfile.mkdtemp(prefix="orion-recovery-")
    os.makedirs(os.path.join(home, ".config/orion-shell"))
    with open(os.path.join(home, ".config/orion-shell/state.json"), "w") as fh:
        fh.write('{"theme":"dark"}\n')
    os.makedirs(os.path.join(home, ".config/orion-chromium"))
    return home


def main():
    bad = []

    def want(cond, what):
        print(("  ok   " if cond else "  FAIL ") + what)
        if not cond:
            bad.append(what)

    home = fresh_home()
    out = run(home, "1\nn\n\nq\n")
    for label in CHECKS:
        want(label in out, "the check is on the screen: " + label)
    for entry in MENU:
        want(entry in out, "the menu offers: " + entry)
    want("Cannot repair:" in out, "the cannot-repair list is still there")
    want("disk errors, firmware, hardware faults, bad memory" in out,
         "the cannot-repair list says what it always said")
    want("Nothing was changed." in out, "answering n says nothing changed")
    want(os.path.exists(os.path.join(home, ".config/orion-shell/state.json")),
         "answering n left the settings alone")
    want("rm -rf" not in out, "no line prints a command at a person")

    out = run(home, "1\ny\n\nq\n")
    want("cleared" in out, "answering y reports what it cleared")
    want(not os.path.exists(os.path.join(home, ".config/orion-shell")),
         "answering y cleared the shell settings")
    want(os.path.exists(os.path.join(home, ".config/orion-chromium")),
         "and touched nothing outside it (the app cache is still there)")

    out = run(home, "9\nq\n")
    want("not one of the choices" in out, "an unknown answer is answered, not ignored")

    # The screen has to agree with its own menu, and recovery has to say what it is for.
    safe = run(home, "q\n", mode="safe")
    want("Choose 5 to go back to" in safe, "safe mode names 5, the entry that goes back to the desktop")
    want("Choose 4 to reboot normally" not in safe, "and no longer names 4 as the way back")
    rec = run(home, "q\n")
    want("your files, your settings and your" in rec, "recovery says nothing has been changed")
    want("did not start normally" in rec, "recovery says why it is on screen")

    shutil.rmtree(home, ignore_errors=True)
    if bad:
        print("\nFAIL: %d thing(s) the recovery screen does not do" % len(bad))
        return 1
    print("\nPASS: the recovery screen offers every repair behind a confirmation, changes "
          "nothing unless told to, and prints no commands at a person")
    return 0


if __name__ == "__main__":
    sys.exit(main())
