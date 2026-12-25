#!/usr/bin/env python3
"""Android's own log is read one way, and the way is one waydroid accepts.

Run 51782983402 measured a machine whose Android container never started, and three of its rows
said the log could not be read: android-app-log ("unread", "unread"), android-app-running (no
moving counter, from the same two reads) and android-logcat-boot, whose capture file held

    waydroid: error: unrecognized arguments: -b all -v threadtime

That last line is the whole defect, and it was only visible because that one read kept its stderr.
waydroid parses its own options before `shell` passes anything on, so `waydroid shell logcat -d
-s ORIONAPK:I` is refused by waydroid itself: the proof then read an empty pipe, and where it had
written `2>/dev/null` it threw the refusal away with it. Three rows, one word, and no way to tell
a refused read from an empty log.

This checks the two files that read Android's log:

  * build/android-proof.sh - the crash buffer, the app's own log and the boot capture all go
    through android_log(), which passes the guest command as one quoted word (with `--` as the
    second form) and keeps the tool's own words when it is refused;
  * build/live/includes.chroot/usr/local/bin/orion-androidd - the logcatboot capture passes the
    same command as one argument, for the same reason.

A read that was refused is not a measurement, and a row that says "unread" over a refusal is a
row that hides the one line somebody needed. --self-test feeds both checkers snippets that carry
the defect and snippets that do not, so a checker that has stopped looking cannot pass quietly.
"""

import io
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PROOF = os.path.join(ROOT, "build", "android-proof.sh")
DAEMON = os.path.join(ROOT, "build", "live", "includes.chroot", "usr", "local", "bin",
                      "orion-androidd")

# `waydroid shell` followed by a bare logcat: the flags then belong to waydroid's own parser, which
# refuses them. The accepted forms quote the command or end waydroid's options with `--` first.
BARE = re.compile(r'waydroid shell (?!["\'])(?!--)logcat\b')
# A logcat read whose stderr is thrown away: the refusal goes with it, and the row says "unread".
DISCARDED = re.compile(r'waydroid shell[^|]*logcat[^|]*2>/dev/null')
# The daemon's Popen list with the subcommand and its flags as separate argv elements.
LISTED = re.compile(r'"shell",\s*"logcat"')


def problems_proof(text):
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("#"):
            continue
        if BARE.search(line):
            out.append("build/android-proof.sh:%d: `waydroid shell logcat` with the flags outside "
                       "the command - waydroid refuses them (run 51782983402): %s"
                       % (n, line.strip()[:160]))
        if DISCARDED.search(line):
            out.append("build/android-proof.sh:%d: a logcat read discards its stderr, so a refusal "
                       "reads as an empty log: %s" % (n, line.strip()[:160]))
    for call in ('android_log ALOGC', 'android_log AT1', 'android_log AT2'):
        if call not in text:
            out.append("build/android-proof.sh: the %s read does not go through android_log(), so "
                       "the refusal and the shape test are not in front of it" % call.split()[-1])
    if 'claim unmeasured "android-app-log"' not in text:
        out.append("build/android-proof.sh: android-app-log has no unmeasured row - a read that was "
                   "refused must not be written as a failed claim")
    if 'claim failed "android-app-log"' not in text:
        out.append("build/android-proof.sh: android-app-log has no failed row - a log that was read "
                   "and carries no app line is a measurement of the app's silence")
    return out


def problems_daemon(text):
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith("#"):
            continue
        if LISTED.search(line):
            out.append("orion-androidd:%d: the logcatboot capture passes `logcat` and its flags as "
                       "separate argv elements, which waydroid refuses (run 51782983402): %s"
                       % (n, line.strip()[:160]))
    return out


GOOD_PROOF = '''
android_log ALOGC "-d -b crash -v brief"
android_log AT1 "-d -s ORIONAPK:I"
android_log AT2 "-d -s ORIONAPK:I"
  quoted="$(ask "${tag}Q" "waydroid shell \\"logcat $args\\" 2>&1 | tr '\\n' '|'")"
  dashed="$(ask "${tag}D" "waydroid shell -- logcat $args 2>&1 | tr '\\n' '|'")"
  claim proven "android-app-log" "read"
  claim failed "android-app-log" "read, no line"
  claim unmeasured "android-app-log" "refused"
'''
BAD_PROOF_BARE = GOOD_PROOF + 'T1="$(ask AT1 \'echo x; waydroid shell logcat -d -s ORIONAPK:I 2>/dev/null\')"\n'
BAD_PROOF_DISCARD = GOOD_PROOF + 'X="$(waydroid shell "logcat -d" 2>/dev/null)"\n'
BAD_PROOF_NO_READER = '''
  claim proven "android-app-log" "read"
  claim failed "android-app-log" "read, no line"
  claim unmeasured "android-app-log" "refused"
'''
GOOD_DAEMON = 'proc = subprocess.Popen(["/usr/bin/waydroid", "shell", "logcat -b all -v threadtime"], x)\n'
BAD_DAEMON = 'proc = subprocess.Popen(["/usr/bin/waydroid", "shell", "logcat", "-b", "all"], x)\n'


def self_test():
    rc = 0
    cases = [
        ("a bare waydroid shell logcat is refused", problems_proof(BAD_PROOF_BARE), True),
        ("a discarded stderr hides the refusal", problems_proof(BAD_PROOF_DISCARD), True),
        ("a read that skips the one reader is caught", problems_proof(BAD_PROOF_NO_READER), True),
        ("the accepted forms pass", problems_proof(GOOD_PROOF), False),
        ("the daemon's split argv is caught", problems_daemon(BAD_DAEMON), True),
        ("the daemon's one quoted command passes", problems_daemon(GOOD_DAEMON), False),
    ]
    for name, got, want_problem in cases:
        ok = bool(got) == want_problem
        print("%s: %s%s" % ("PASS" if ok else "FAIL", name,
                            "" if ok else " (got %r)" % (got,)))
        if not ok:
            rc = 1
    return rc


def main(argv):
    if "--self-test" in argv:
        rc = self_test()
        print("self-test rc=%d" % rc)
        return rc
    problems = problems_proof(io.open(PROOF, encoding="utf-8").read())
    problems += problems_daemon(io.open(DAEMON, encoding="utf-8").read())
    for p in problems:
        print(p)
    print("%d problem(s) in the way Android's log is read" % len(problems))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
