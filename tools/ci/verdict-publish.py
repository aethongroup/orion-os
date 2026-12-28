#!/usr/bin/env python3
"""THE ONE WRITER FOR proof/iso-last-run.json: it goes to main, whichever branch the run came from.

WHY. The verdict job checks out the ref the run was dispatched from and pushes the verdict back to
it, so a run dispatched from a head branch wrote its answer to that branch and main kept naming an
older run. Measured 2026-12-28: main said run 52227991756 cancelled while run 52241265983 had already
failed - a reader of main could not tell. A file whose location depends on where the run came from
reports a stale run as the current answer, which is the defect it was meant to remove.

So every verdict is published to main, and the branch copy is kept as well when the run came from a
branch. main is the file that must always name the newest run, cancelled and failed runs included.

AND A NEWER RUN'S VERDICT STANDS. Run ids are monotonic: a run may publish when main names nothing,
an older run, or itself, and must not overwrite a newer run's record - a cancelled run pushing late
must not erase the record of the run that replaced it.

usage: verdict-publish.py --file <verdict.json> [--to main] [--also-branch] [--dry-run]
                          [--branch-verdict FILE] [--repo DIR]

  exit 0  published, or a newer run's verdict stands (and says which)
  exit 1  it could not publish, for a reason it can name
  exit 3  it could not look at the target branch, so nothing was published
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
COMPARE = os.path.join(ROOT, 'build', 'verdict-run-compare.py')
TARGET = 'proof/iso-last-run.json'


def git(repo, *args):
    return subprocess.run(['git'] + list(args), cwd=repo, capture_output=True, text=True)


def fetch_branch_verdict(repo, ref):
    """main's current verdict, or None when there is none. Written to a temp file for the compare."""
    tmp = tempfile.mkdtemp(prefix='verdict-look-')
    path = os.path.join(tmp, 'iso-last-run.json')
    r = git(repo, 'show', 'origin/%s:%s' % (ref, TARGET))
    if r.returncode != 0:
        return path      # not there: the compare treats a missing file as "nothing yet"
    with open(path, 'w', encoding='utf-8') as f:
        f.write(r.stdout)
    return path


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--file', required=True, help='the verdict JSON this run produced')
    ap.add_argument('--to', default='main', help='the branch that must always name the newest run')
    ap.add_argument('--also-branch', action='store_true',
                    help='keep a copy on the branch the run came from, too')
    ap.add_argument('--dry-run', action='store_true', help='say what would be published, and stop')
    ap.add_argument('--branch-verdict', default=None,
                    help='the target branch\'s current verdict file, instead of reading origin/<to>')
    ap.add_argument('--repo', default=ROOT)
    ap.add_argument('--branch', default=None,
                    help='the branch this run came from, when it is not in the environment (a backfill)')
    ap.add_argument('--also-file', action='append', default=[],
                    help='another file to publish in the same commit, relative to the repository root '
                         '(the run\'s own rows file)')
    args = ap.parse_args(argv)

    try:
        with open(args.file, encoding='utf-8') as f:
            rec = json.load(f)
    except (OSError, ValueError) as e:
        print('COULD-NOT-PUBLISH: %s is not a verdict file (%s)' % (args.file, e), file=sys.stderr)
        return 1
    run_id = str(rec.get('run_id') or '').strip()
    if not run_id.isdigit():
        print('COULD-NOT-PUBLISH: the verdict carries no numeric run_id (%r), so it cannot be tied to '
              'a run' % rec.get('run_id'), file=sys.stderr)
        return 1

    if args.branch_verdict:
        there = args.branch_verdict
    else:
        if git(args.repo, 'rev-parse', '--verify', 'origin/%s' % args.to).returncode != 0:
            f = git(args.repo, 'fetch', 'origin', args.to)
            if f.returncode != 0:
                print('COULD-NOT-PUBLISH: origin/%s could not be fetched (%s), so whether a newer run '
                      'already answered is unknown' % (args.to, (f.stderr or '').strip()[:200]),
                      file=sys.stderr)
                return 3
        there = fetch_branch_verdict(args.repo, args.to)

    order = subprocess.run([sys.executable, COMPARE, '--file', there, '--run-id', run_id],
                           capture_output=True, text=True)
    print((order.stdout or '').strip())
    pointer_stays = False
    if order.returncode == 1:
        print('run %s did not publish: %s already names a newer run, whose verdict stands'
              % (run_id, args.to))
        # A RUN THAT MAY NOT MOVE THE POINTER STILL KEEPS ITS OWN ANSWER. Returning here used to mean a
        # run that lost the race published nothing at all, so the only place its verdict existed was a
        # log that dies with the runner. Measured 2026-12-28: run 52299218711 wrote its verdict at
        # 12:56:24Z and run 52247389390 replaced it at 13:00:49Z; with the newer run's record standing,
        # the older run's answer has to live somewhere that outlasts the job. It goes beside the pointer
        # as its own file, and the pointer is not written.
        if not args.also_file:
            return 0
        pointer_stays = True
    if order.returncode not in (0, 1, 3):
        print('COULD-NOT-PUBLISH: the order against %s could not be judged (%s)'
              % (args.to, (order.stderr or order.stdout).strip()[:200]), file=sys.stderr)
        return 3
    if order.returncode == 3:
        print('run %s publishes over an unreadable verdict on %s: nothing there could be ordered, and '
              'a missing or unreadable file is not a newer run' % (run_id, args.to))

    branch = (args.branch or os.environ.get('GITHUB_HEAD_REF')
              or os.environ.get('GITHUB_REF_NAME') or '')
    if branch:
        rec.setdefault('branch', branch)
    targets = [args.to]
    if args.also_branch and branch and branch != args.to:
        targets.append(branch)

    if args.dry_run:
        print('would publish run %s (%s) to %s' % (run_id, rec.get('verdict'), ', '.join(targets)))
        return 0

    published = []
    for ref in targets:
        wt = tempfile.mkdtemp(prefix='verdict-wt-')
        try:
            f = git(args.repo, 'fetch', 'origin', ref)
            if f.returncode != 0:
                print('COULD-NOT-PUBLISH: origin/%s could not be fetched (%s)'
                      % (ref, (f.stderr or '').strip()[:200]), file=sys.stderr)
                if ref == args.to:
                    return 3
                continue
            a = git(args.repo, 'worktree', 'add', '--detach', wt, 'origin/%s' % ref)
            if a.returncode != 0:
                print('COULD-NOT-PUBLISH: a worktree of origin/%s could not be made (%s)'
                      % (ref, (a.stderr or '').strip()[:200]), file=sys.stderr)
                if ref == args.to:
                    return 3
                continue
            os.makedirs(os.path.join(wt, 'proof'), exist_ok=True)
            if not pointer_stays:
                with open(os.path.join(wt, TARGET), 'w', encoding='utf-8') as fh:
                    json.dump(rec, fh, indent=1)
                    fh.write('\n')
            # The run's own rows travel in the same commit, so a reader who finds the verdict finds the
            # table it was decided from. A run with no rows publishes none: an older run's table under
            # this run's verdict would be the same lie in another file.
            extra = []
            for rel in args.also_file:
                src = os.path.join(args.repo, rel)
                if not os.path.isfile(src) or os.path.getsize(src) == 0:
                    print('no %s to publish with run %s' % (rel, run_id))
                    continue
                dst = os.path.join(wt, rel)
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copyfile(src, dst)
                extra.append(rel)
            git(wt, 'config', 'user.name', 'orion-ci')
            git(wt, 'config', 'user.email', 'ci@orion.invalid')
            if not pointer_stays:
                git(wt, 'add', TARGET)
            for rel in extra:
                git(wt, 'add', rel)
            c = git(wt, 'commit', '-m', 'verdict: build-iso run %s (%s)'
                    % (run_id, rec.get('verdict') or 'unknown'))
            if c.returncode != 0:
                print('nothing to commit on %s: %s' % (ref, (c.stdout or c.stderr).strip()[:160]))
                published.append(ref)
                continue
            # THREE ATTEMPTS OVER FIFTEEN SECONDS IS NOT ENOUGH ON A BUSY MAIN. Measured 2026-12-28: the
            # 505 backfill ran twice and both times ended "main moved three times" while main was taking a
            # push every twenty to forty seconds - so the one record the whole mechanism exists to land was
            # the one it could not land. Eight attempts with a growing pause, the fetch first in each
            # attempt rather than after the sleep, and the last reason named so a warning says whether the
            # rebase or the push was the one that lost.
            pushed = False
            last = ''
            for attempt in range(8):
                git(args.repo, 'fetch', 'origin', ref)
                rb = git(wt, 'rebase', 'origin/%s' % ref)
                if rb.returncode == 0:
                    p = git(wt, 'push', 'origin', 'HEAD:%s' % ref)
                    if p.returncode == 0:
                        pushed = True
                        break
                    last = 'the push: ' + ((p.stderr or p.stdout or '').strip().splitlines() or [''])[-1][:160]
                else:
                    last = 'the rebase: ' + ((rb.stderr or rb.stdout or '').strip().splitlines() or [''])[-1][:160]
                time.sleep(min(2 * (attempt + 1), 10))
            if not pushed:
                print('::warning title=the verdict was not pushed::run %s is written but %s moved under it '
                      'eight times; the last attempt lost to %s' % (run_id, ref, last or 'an unnamed error'))
                if ref == args.to:
                    return 1
            else:
                if pointer_stays:
                    print('published run %s (%s) to %s as its own file; %s still names the newer run'
                          % (run_id, rec.get('verdict'), ref, TARGET))
                else:
                    print('published run %s (%s) to %s' % (run_id, rec.get('verdict'), ref))
                published.append(ref)
        finally:
            git(args.repo, 'worktree', 'remove', '--force', wt)
            shutil.rmtree(wt, ignore_errors=True)
    if args.to not in published and not pointer_stays:
        print('COULD-NOT-PUBLISH: %s was not written, and it is the file that must name the newest run'
              % args.to, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
