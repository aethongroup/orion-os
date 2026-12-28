#!/usr/bin/env python3
"""Is the verdict on the branch older, the same, or NEWER than the run asking to write?

proof/iso-last-run.json holds one run's verdict, and three paths now write it: the verdict job at
the end of a build, the cancelled path when a newer run arrives and stops this one, and (since
run 502) the same verdict job when the build died before the install. Two of those can be in the
air at once - a cancelled run pushing its own record while the run that cancelled it is still
building, or an old verdict job retrying its push three times while a newer run's verdict has
already landed. Without an order between them the file ends up naming whichever writer was
slowest, which is the same defect as a verdict naming yesterday's run.

Run ids are monotonic, so the order is the id: a run may write when the branch names nothing, an
older run, or itself. It must not overwrite a newer run's verdict - that record is the answer for
a run that has not been superseded.

usage: verdict-run-compare.py --file <path|-> --run-id <id> [--json]
  exit 0  the file names nothing, an older run, or this run: this run may write
  exit 1  the file names a NEWER run: it must stand, and this run must not overwrite it
  exit 3  the file could not be read or carries no run id, so the order is unknown
"""
import argparse
import json
import sys


def read_file(path):
    if path == '-':
        return sys.stdin.read()
    with open(path, encoding='utf-8') as f:
        return f.read()


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True, help='the verdict file on the branch, or - for stdin')
    ap.add_argument('--run-id', required=True, help='the run asking to write')
    ap.add_argument('--json', action='store_true')
    args = ap.parse_args(argv)

    try:
        raw = read_file(args.file)
    except OSError as e:
        # No verdict on the branch is the ordinary first case, not a failure to look.
        out = {'order': 'absent', 'may_write': True, 'why': 'no verdict at %s (%s)' % (args.file, e)}
        print(json.dumps(out) if args.json else
              'no verdict at %s yet, so run %s may write its own' % (args.file, args.run_id))
        return 0
    try:
        data = json.loads(raw)
    except ValueError as e:
        out = {'order': 'unreadable', 'may_write': False,
               'why': 'not JSON (%s)' % e}
        print(json.dumps(out) if args.json else
              'COULD-NOT-READ: %s is not JSON (%s), so which run it names is unknown' % (args.file, e),
              file=sys.stderr if not args.json else sys.stdout)
        return 3

    there = str(data.get('run_id') or '').strip()
    if not there:
        out = {'order': 'unreadable', 'may_write': False, 'why': 'no run_id in the file'}
        print(json.dumps(out) if args.json else
              'COULD-NOT-READ: %s carries no run_id, so which run it names is unknown' % args.file,
              file=sys.stdout)
        return 3

    try:
        a, b = int(there), int(args.run_id)
    except ValueError:
        out = {'order': 'unknown', 'may_write': False, 'there': there, 'here': args.run_id,
               'why': 'run ids are not numbers'}
        print(json.dumps(out) if args.json else
              'COULD-NOT-ORDER: the branch names %r and this run is %r, and those cannot be ordered'
              % (there, args.run_id))
        return 3

    if b > a:
        out = {'order': 'newer', 'may_write': True, 'there': there, 'here': args.run_id,
               'why': 'the branch names an older run'}
        print(json.dumps(out) if args.json else
              'run %s may write: the branch names run %s, which is older' % (args.run_id, there))
        return 0
    if b == a:
        out = {'order': 'same', 'may_write': True, 'there': there, 'here': args.run_id,
               'why': 'the branch already names this run'}
        print(json.dumps(out) if args.json else
              'run %s may write: the branch already names this run, so this replaces its own record'
              % args.run_id)
        return 0
    out = {'order': 'stale', 'may_write': False, 'there': there, 'here': args.run_id,
           'why': 'the branch names a newer run, whose verdict stands'}
    print(json.dumps(out) if args.json else
          'run %s does NOT write: the branch names run %s, which is newer, and a newer run\'s verdict '
          'stands until it is itself superseded' % (args.run_id, there))
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
