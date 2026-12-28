#!/usr/bin/env python3
"""A cancelled run writes its own verdict, so the file always names the last run that ended.

WHY. proof/iso-last-run.json is written by the verdict job, which runs after the build whatever the
build's result. A cancelled run is the one case it cannot cover: GitHub stops the jobs it has and
starts no new ones, so the verdict job never runs, and the file keeps naming the run before. Measured
2026-12-28: run 52194079668 was cancelled at 03:51:35Z with its install step still running, and
proof/iso-last-run.json went on naming a run from the day before until the next run's verdict landed.
A file that is supposed to be the answer naming an older run is worse than no file, because it reads
as an answer to a question nobody asked it.

So the cancelled path writes a record too - the same file, the same shape, verdict "cancelled", with
the run's own id, where it stopped, and the last beat the heartbeat branch recorded for it. It is not
a verdict about the product: the note says so in the file, and every field in it is a fact this run
observed about itself.

A NEWER RUN'S VERDICT STANDS. This refuses to overwrite a verdict that names a run newer than this
one: a cancelled run pushing late must not replace the record of the run that replaced it.

usage: verdict-cancelled.py --where "before the build (stage: all)" [--out DIR] [--no-push]
                            [--run-id ID] [--sha SHA] [--branch-verdict FILE]

Exit 0 when it wrote, or when a newer run's verdict stands (and says which); 1 when it could not
write for a reason it can name; 3 when it could not look at the branch at all.
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
COMPARE = os.path.join(ROOT, 'build', 'verdict-run-compare.py')
HEARTBEAT = 'https://raw.githubusercontent.com/%s/heartbeat/iso/heartbeat/iso.json'

NOTE = ('verdict is what happened to the run, not a statement about the product: a cancelled run '
        'measured nothing it did not already print. cancelled_at is when the run was stopped, where '
        'is the point it had reached, and last_beat is the last beat the heartbeat branch recorded '
        'for this run - present only when that beat names this run, because a beat from another run '
        'is not this run\'s position.')


def fetch(url, timeout=30):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.read().decode('utf-8', 'replace')
    except Exception:
        return None


def last_beat(repo, run_id):
    """The heartbeat's own record for THIS run, or None. Another run's beat is not this run's."""
    raw = fetch(HEARTBEAT % repo)
    if not raw:
        return None
    try:
        beat = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(beat, dict) or str(beat.get('run') or '') != str(run_id):
        return None
    keep = ('at', 'phase', 'stage', 'elapsed')
    return {k: beat[k] for k in keep if k in beat}


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--where', required=True)
    ap.add_argument('--out', default=None, help='where to write the file (default: <repo>/proof)')
    ap.add_argument('--no-push', action='store_true')
    ap.add_argument('--run-id', default=os.environ.get('GITHUB_RUN_ID', ''))
    ap.add_argument('--sha', default=os.environ.get('GITHUB_SHA', ''))
    ap.add_argument('--branch-verdict', default=None,
                    help='a file holding the branch\'s current verdict, instead of fetching it')
    ap.add_argument('--no-beat', action='store_true',
                    help='do not read the heartbeat branch (the fixtures have no network)')
    args = ap.parse_args(argv)

    run_id = str(args.run_id or '').strip()
    if not run_id.isdigit():
        print('COULD-NOT-WRITE: no run id (GITHUB_RUN_ID is %r), so the record could not name a run'
              % args.run_id, file=sys.stderr)
        return 1
    repo = os.environ.get('GITHUB_REPOSITORY', 'aethongroup/orion-os')
    server = os.environ.get('GITHUB_SERVER_URL', 'https://github.com')

    # The branch's verdict, read before writing anything: a newer run's record stands.
    if args.branch_verdict:
        branch_file = args.branch_verdict
    else:
        branch_file = os.path.join('/tmp', 'branch-verdict-%s.json' % run_id)
        raw = fetch('https://raw.githubusercontent.com/%s/%s/proof/iso-last-run.json'
                    % (repo, os.environ.get('GITHUB_REF_NAME', 'main')))
        if raw is None:
            branch_file = '/nonexistent/verdict.json'
        else:
            with open(branch_file, 'w', encoding='utf-8') as f:
                f.write(raw)
    r = subprocess.run([sys.executable, COMPARE, '--file', branch_file, '--run-id', run_id],
                       capture_output=True, text=True)
    print((r.stdout or '').strip())
    if r.returncode == 1:
        print('cancelled run %s did not write: a newer run\'s verdict stands' % run_id)
        return 0
    if r.returncode not in (0, 3):
        print('COULD-NOT-WRITE: the branch\'s verdict could not be ordered against this run: %s'
              % (r.stderr or r.stdout).strip(), file=sys.stderr)
        return 3

    out = {
        'run_id': run_id,
        'head_sha': args.sha or None,
        'run_url': '%s/%s/actions/runs/%s' % (server, repo, run_id),
        'workflow': 'build-iso.yml',
        'verdict': 'cancelled',
        'cancelled_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'where': args.where,
        'note': NOTE,
    }
    beat = None if args.no_beat else last_beat(repo, run_id)
    if beat:
        out['last_beat'] = beat

    out_dir = os.path.join(args.out or os.path.join(ROOT, 'proof'))
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, 'iso-last-run.json')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1)
        f.write('\n')
    print('wrote %s: run %s, verdict cancelled, where %s' % (path, run_id, args.where))
    if args.no_push:
        return 0

    def git(*a):
        return subprocess.run(['git'] + list(a), cwd=ROOT, capture_output=True, text=True)

    rel = os.path.relpath(path, ROOT)
    git('config', 'user.name', 'orion-ci')
    git('config', 'user.email', 'ci@orion.invalid')
    git('add', rel)
    c = git('commit', '-m', 'verdict: build-iso run %s (cancelled)' % run_id)
    if c.returncode != 0:
        print('nothing to commit: %s' % (c.stdout or c.stderr).strip()[:200])
        return 0
    ref = os.environ.get('GITHUB_REF_NAME', 'main')
    for _ in range(3):
        f = git('fetch', 'origin', ref)
        if f.returncode == 0:
            rb = git('rebase', 'origin/%s' % ref)
            if rb.returncode == 0:
                p = git('push', 'origin', 'HEAD:%s' % ref)
                if p.returncode == 0:
                    print('pushed %s for cancelled run %s' % (rel, run_id))
                    return 0
        time.sleep(5)
    print('::warning title=the cancellation was not pushed::%s is written on the runner but the branch '
          'moved three times' % rel)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
