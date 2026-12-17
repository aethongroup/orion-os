#!/usr/bin/env python3
"""The disk check must refuse before it runs, not after.

This screen is the one place in ORION that can damage a disk, so it is checked without a
machine: lsblk, findmnt and e2fsck are replaced with fakes that record what they were asked
and answer what the test decides, and the real orion-diskcheck is run against them.

Four things have to hold:
  - a partition that is mounted is named as in use and never checked;
  - the device the session booted from is named on the screen;
  - with more than one candidate it asks, and answering nothing checks nothing;
  - a typed yes is what runs e2fsck, and it runs with -f on the device the person chose.

Anything else is a failure, and a test that cannot reach the point of the question is exit 3
per build/GATES.md - it says so instead of passing.

    python3 build/check-diskcheck.py
"""
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "live/includes.chroot/usr/local/bin/orion-diskcheck")

LSBLK_ONE = '{"blockdevices":[{"name":"sda","type":"disk","fstype":null,"children":[{"name":"sda1","type":"part","fstype":"ext4","size":"240G","mountpoint":"/"},{"name":"sda2","type":"part","fstype":"ext4","size":"500G","mountpoint":null}]}]}'
LSBLK_ALL_MOUNTED = '{"blockdevices":[{"name":"sda","type":"disk","fstype":null,"children":[{"name":"sda1","type":"part","fstype":"ext4","size":"240G","mountpoint":"/"},{"name":"sda2","type":"part","fstype":"ext4","size":"500G","mountpoint":"/home"}]}]}'
LSBLK_TWO = '{"blockdevices":[{"name":"sda","type":"disk","fstype":null,"children":[{"name":"sda1","type":"part","fstype":"ext4","size":"240G","mountpoint":"/"},{"name":"sda2","type":"part","fstype":"ext4","size":"500G","mountpoint":null}]},{"name":"sdb","type":"disk","fstype":null,"children":[{"name":"sdb1","type":"part","fstype":"ext4","size":"1T","mountpoint":null}]}]}'
LSBLK_NONE = '{"blockdevices":[{"name":"sda","type":"disk","fstype":null,"children":[{"name":"sda1","type":"part","fstype":"vfat","size":"512M","mountpoint":"/boot/efi"}]}]}'

FAKE = """#!/bin/sh
printf '%s\\n' "$@" >> {record}
cat <<'OUT'
{body}
OUT
"""


def write(path, text, mode=0o755):
    with open(path, "w") as fh:
        fh.write(text)
    os.chmod(path, mode)


def run(tmp, lsblk_body, answers, findmnt_src="/dev/sda"):
    """Run the screen against fakes and report what happened."""
    binroot = os.path.join(tmp, "bin")
    os.makedirs(binroot, exist_ok=True)
    record = os.path.join(tmp, "calls.txt")
    open(record, "w").close()
    write(os.path.join(binroot, "lsblk"),
          FAKE.format(record=record, body=lsblk_body))
    write(os.path.join(binroot, "findmnt"),
          "#!/bin/sh\nprintf '%s\\n' \"%s\"\n" % ("%s", findmnt_src))
    # e2fsck records that it was asked and with what, then answers "clean".
    write(os.path.join(binroot, "e2fsck"),
          "#!/bin/sh\nprintf 'E2FSCK %s\\n' \"$*\" >> %s\nexit 0\n" % ("%s", record))
    env = dict(os.environ, PATH=binroot + ":" + os.environ.get("PATH", ""))
    proc = subprocess.run([sys.executable, SCRIPT], input="\n".join(answers) + "\n",
                          capture_output=True, text=True, env=env, timeout=60)
    calls = open(record).read()
    return proc, calls


def main():
    if not os.path.exists(SCRIPT):
        print("COULD-NOT-MEASURE: no %s" % SCRIPT)
        return 3
    tmp = tempfile.mkdtemp()
    rc = 0
    try:
        # 1. one candidate, everything else mounted: the mounted one is named, not touched.
        proc, calls = run(tmp, LSBLK_ALL_MOUNTED, [""])
        if "in use, will not be touched" not in proc.stdout:
            print("FAIL: a mounted partition was not named as in use")
            print(proc.stdout[-600:])
            rc = 1
        elif "E2FSCK" in calls:
            print("FAIL: e2fsck was run against a mounted filesystem")
            rc = 1
        elif "every ext4 partition here is in use" not in proc.stdout.lower():
            print("FAIL: with nothing safe to check it did not say so")
            rc = 1
        else:
            print("ok    mounted partitions are named and never checked")

        # 2. the live medium is named before anything else.
        proc, _calls = run(tmp, LSBLK_ONE, ["", "no"])
        if "booted from: /dev/sda" not in proc.stdout:
            print("FAIL: the screen does not name the device the session booted from")
            print(proc.stdout[-600:])
            rc = 1
        else:
            print("ok    the device this session booted from is named")

        # 3. one candidate and no typed yes: nothing is checked.
        proc, calls = run(tmp, LSBLK_ONE, ["no", ""])
        if "E2FSCK" in calls:
            print("FAIL: e2fsck ran without a typed yes")
            rc = 1
        else:
            print("ok    nothing runs without a typed yes")

        # 4. two candidates: it asks, and choosing nothing checks nothing.
        proc, calls = run(tmp, LSBLK_TWO, ["q", ""])
        if "Which one?" not in proc.stdout:
            print("FAIL: with two candidates it did not ask which")
            print(proc.stdout[-600:])
            rc = 1
        elif "E2FSCK" in calls:
            print("FAIL: it chose a disk itself instead of asking")
            rc = 1
        else:
            print("ok    two candidates are a question, not a choice")

        # 5. a typed yes runs e2fsck -f on the device the person named.
        proc, calls = run(tmp, LSBLK_ONE, ["yes", ""])
        if "E2FSCK -f /dev/sda2" not in calls:
            print("FAIL: the typed yes did not run e2fsck -f on the chosen device")
            print("calls:", calls.strip().splitlines()[-3:])
            print(proc.stdout[-600:])
            rc = 1
        else:
            print("ok    a typed yes runs e2fsck -f on the chosen device")

        # 6. nothing to check at all: it says so and touches nothing.
        proc, calls = run(tmp, LSBLK_NONE, [""])
        if "no ext4 partition" not in proc.stdout.lower() or "E2FSCK" in calls:
            print("FAIL: a machine with no ext4 partition was not reported plainly")
            print(proc.stdout[-600:])
            rc = 1
        else:
            print("ok    a machine with no ext4 partition says so and touches nothing")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return rc


if __name__ == "__main__":
    sys.exit(main())
