#!/usr/bin/env python3
"""Known-answer exercise for the update test's step reader.

Run 50946863610's guest answered all eight update steps with =ok in its own transcript
(install-logs/serial-update.log, lines 37-77, every marker in order) and the harness called
all eight failed. step() echoed its notes to stdout, and every caller reads it as
R="$(step ...)" and then compares R with "ok". The capture was the notes plus the marker, so
it could never equal "ok"; the reason a step failed was swallowed by the same capture that
broke the comparison.

The cases below are the ones that have gone wrong:

  * the stream carries the marker: stdout is the marker and nothing else
  * the stream says nothing and the transcript carries it a moment later: stdout is the
    marker and nothing else, and the note saying which reader answered goes to stderr
  * neither reader has it: stdout is empty and the reason is on stderr, so a miss is a miss
    the caller can see rather than a word that reads like an answer

The function is lifted out of build/update-test.sh as it stands and run against a stub
console, so the exercise follows the file rather than a copy of it.
"""
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
TARGET = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'update-test.sh')

STUB = r'''
LOG="$WORK/serial.log"; : > "$LOG"
# the real orion_phase prints a PHASE line to stdout, and that is how eight working steps read
# as eight failures: the caller captures everything the function writes to stdout. The stub says
# the same thing the real one does, so a function that lets it through fails this check.
orion_phase(){ printf 'PHASE 00:00:00 +0s :: %s\n' "$*"; }
ser(){
  local wait="" mode="$STUB" arg
  while [ $# -gt 0 ]; do
    case "$1" in
      --wait) wait="$2"; shift 2 ;;
      --send) shift 2 ;;
      --timeout) shift 2 ;;
      *) shift ;;
    esac
  done
  case "$mode" in
    stream) printf '%sok\n' "$wait"; return 0 ;;
    transcript) ( sleep 2; printf '%sok\n' "$wait" >> "$LOG" ) & return 3 ;;
    silent) return 3 ;;
  esac
}
'''


def step_body(path):
    """The step() function exactly as the file writes it."""
    text = open(path, encoding='utf-8').read()
    start = text.find('\nstep(){')
    if start < 0:
        sys.exit('FAIL: build/update-test.sh has no step() function any more; this check cannot speak')
    start += 1
    end = text.find('\n}\n', start)
    if end < 0:
        sys.exit('FAIL: the step() function has no closing brace at the start of a line')
    return text[start:end + 2]


def run(body, mode, timeout):
    work = tempfile.mkdtemp(prefix='cap-')
    script = os.path.join(work, 'runner.sh')
    with open(script, 'w', encoding='utf-8') as f:
        f.write('#!/bin/bash\nWORK=%s\nSTUB=%s\n%s\n%s\nR="$(step setup %d <<< "echo hi")"\n'
                'printf "CAP[%%s]" "$R"\n' % (work, mode, STUB, body, timeout))
    p = subprocess.run(['bash', script], capture_output=True, text=True, timeout=timeout + 60)
    return p.stdout, p.stderr, work


def main():
    body = step_body(TARGET)
    bad = 0

    def say(ok, what, detail=''):
        nonlocal bad
        print(('ok   ' if ok else 'FAIL ') + what + (': ' + detail if detail and not ok else ''))
        if not ok:
            bad += 1

    out, err, _ = run(body, 'stream', 6)
    say(out == 'CAP[ok]',
        'the stream carries the marker and stdout is the marker alone',
        'stdout was %r - notes on stdout land inside the caller\'s capture' % out)
    say('the stream said' in err,
        'the reader says which reader answered, on stderr',
        'stderr was %r' % err[:200])

    out, err, _ = run(body, 'transcript', 6)
    say(out == 'CAP[ok]',
        'the transcript carries the marker late and stdout is the marker alone',
        'stdout was %r' % out)
    say('the transcript says ok' in err,
        'the note names the transcript as the reader that answered, on stderr',
        'stderr was %r' % err[:200])

    out, err, _ = run(body, 'silent', 4)
    say(out == 'CAP[]',
        'no marker anywhere leaves stdout empty',
        'stdout was %r - an empty capture is a miss, a word is an answer' % out)
    say('neither the stream nor the transcript' in err,
        'the miss says both readers were empty and where they looked',
        'stderr was %r' % err[:200])

    if bad:
        print('\n%d case(s) failed: the update test\'s step reader cannot report what the machine said' % bad)
        return 1
    print('\nall cases pass: step() hands its caller the marker and nothing else')
    return 0


if __name__ == '__main__':
    sys.exit(main())
