#!/usr/bin/env python3
"""Print a run's verdict file, or refuse one that names a different run.

proof/last-run.json is written by android-proof.yml and proof/iso-last-run.json by
build-iso.yml. On 22 Dec the ISO lane's pointer still named proof/last-run.json, so a reader
following it got the Android run's verdict - a real verdict, for another run, which reads as
an answer to the question that was asked. Two workflows writing one path is the whole cause,
and the second half of the fix is here: a reader that checks the run id before it believes
what it read.

usage: verdict-read.py <file> <expected-run-id>
  exit 0 and print the file   the file names the run that was asked about
  exit 2 and say both ids     it names a different run
  exit 3 and say why          it is missing, unreadable, or carries no run id
"""
import json
import sys


def main(argv):
    if len(argv) != 3:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 3
    path, want = argv[1], argv[2]
    try:
        with open(path, encoding='utf-8') as f:
            raw = f.read()
    except OSError as e:
        print('COULD-NOT-READ %s: %s' % (path, e), file=sys.stderr)
        return 3
    try:
        data = json.loads(raw)
    except ValueError as e:
        print('COULD-NOT-READ %s: not JSON (%s)' % (path, e), file=sys.stderr)
        return 3
    got = str(data.get('run_id') or '')
    if not got:
        print('COULD-NOT-READ %s: no run_id in it, so it cannot be tied to any run' % path, file=sys.stderr)
        return 3
    if got != want:
        print('WRONG RUN: %s names run %s, not %s - read that run\'s own file, or that run' % (path, got, want),
              file=sys.stderr)
        return 2
    print(raw.rstrip('\n'))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
