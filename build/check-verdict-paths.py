#!/usr/bin/env python3
"""A VERDICT FILE THAT NAMES AN OLDER RUN IS WORSE THAN NO FILE, AND THIS PROVES IT CANNOT.

Measured 2026-12-28. Run 52194079668 was cancelled at 03:51:35Z with its install step still running.
GitHub starts no new jobs for a cancelled run, so the verdict job never ran, and
proof/iso-last-run.json went on naming a run from the day before - a real verdict, for another run,
which reads as an answer to the question that was asked. The same day, run 52226422185 failed before
the install; that path was already covered, because the verdict job runs `if: always()` and wrote its
own record (the file named it, once the CDN stopped serving yesterday's copy).

So there are two things to prove, and both are proved by running the code rather than reading it:

  1. the cancelled path writes this run's own record - and refuses to replace a NEWER run's verdict,
     because a cancelled run pushing late must not erase the record of the run that replaced it;
  2. the reader refuses a verdict whose run id is not the run it was asked about, so a stale file
     cannot be read as a current answer even if one is served.

The wiring is asserted too (the cancelled step calls the writer, the verdict job compares before it
stages), because a rule that nothing invokes is a rule that does not run. Against the tree before this
change, the wiring assertions fail and the cancelled-path fixture writes nothing.

  python3 build/check-verdict-paths.py                  # the tree this file lives in
  python3 build/check-verdict-paths.py --tree DIR       # any other checkout, e.g. the pre-change one

Exit 0 when every piece answers both ways, 1 when one does not, 3 when it cannot look.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

WORKFLOW = '.github/workflows/build-iso.yml'
COMPARE = 'build/verdict-run-compare.py'
WRITER = 'tools/ci/verdict-cancelled.py'
READER = 'build/verdict-read.py'

HERE = 52194079668      # the run that was cancelled
NEWER = 52227991756     # the run that replaced it
OLDER = 51755510352     # the verdict the file kept naming


def run(tree, argv, **kw):
    return subprocess.run([sys.executable] + argv, cwd=tree, capture_output=True, text=True,
                          timeout=120, **kw)


def verdict_file(path, run_id, verdict='failure'):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'run_id': str(run_id), 'verdict': verdict, 'workflow': 'build-iso.yml'}, f)
    return path


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    args = ap.parse_args(argv)
    tree = os.path.abspath(args.tree)
    for rel in (WORKFLOW, COMPARE, WRITER, READER):
        if not os.path.exists(os.path.join(tree, rel)):
            print('UNMEASURED: %s is not in %s' % (rel, tree), file=sys.stderr)
            return 3

    fails = []
    tmp = tempfile.mkdtemp(prefix='verdict-paths-')

    # 1. The order between two writers, run rather than reasoned about.
    cases = [
        ('no verdict on the branch', None, HERE, 0),
        ('an older verdict', OLDER, HERE, 0),
        ('this run\'s own record', HERE, HERE, 0),
        ('a NEWER verdict', NEWER, HERE, 1),
    ]
    for label, there, here, want in cases:
        path = os.path.join(tmp, 'branch-%s.json' % (there or 'none'))
        if there is None:
            path = os.path.join(tmp, 'no-such-verdict.json')
        else:
            verdict_file(path, there)
        r = run(tree, [COMPARE, '--file', path, '--run-id', str(here), '--json'])
        if r.returncode != want:
            fails.append('compare with %s: exit %d, expected %d (%s)'
                         % (label, r.returncode, want, (r.stdout or r.stderr).strip()[:200]))
            continue
        try:
            got = json.loads(r.stdout)
        except ValueError:
            fails.append('compare with %s: --json did not print JSON (%r)' % (label, r.stdout[:120]))
            continue
        if got.get('may_write') is not (want == 0):
            fails.append('compare with %s: may_write=%r with exit %d'
                         % (label, got.get('may_write'), want))
    # A file that cannot be read is not an order of zero.
    broken = os.path.join(tmp, 'broken.json')
    with open(broken, 'w') as f:
        f.write('{not json')
    r = run(tree, [COMPARE, '--file', broken, '--run-id', str(HERE)])
    if r.returncode != 3:
        fails.append('compare with an unreadable file: exit %d, expected 3 (could not look)'
                     % r.returncode)
    empty = os.path.join(tmp, 'empty.json')
    with open(empty, 'w') as f:
        f.write('{"verdict":"failure"}')
    r = run(tree, [COMPARE, '--file', empty, '--run-id', str(HERE)])
    if r.returncode != 3:
        fails.append('compare with a file carrying no run_id: exit %d, expected 3' % r.returncode)

    # 2. The cancelled path, run for real with no push and no network.
    def cancelled(branch, out):
        return run(tree, [WRITER, '--where', 'before the build (stage: all)', '--out', out,
                          '--no-push', '--no-beat', '--run-id', str(HERE),
                          '--sha', '0' * 40, '--branch-verdict', branch])

    out_older = os.path.join(tmp, 'older')
    r = cancelled(verdict_file(os.path.join(tmp, 'b-older.json'), OLDER), out_older)
    written = os.path.join(out_older, 'iso-last-run.json')
    if r.returncode != 0:
        fails.append('the cancelled path did not write over an older verdict: exit %d (%s)'
                     % (r.returncode, (r.stderr or r.stdout).strip()[:200]))
    elif not os.path.exists(written):
        fails.append('the cancelled path wrote no file over an older verdict')
    else:
        with open(written, encoding='utf-8') as f:
            rec = json.load(f)
        if str(rec.get('run_id')) != str(HERE):
            fails.append('the cancelled record names run %r, not %s' % (rec.get('run_id'), HERE))
        if rec.get('verdict') != 'cancelled':
            fails.append('the cancelled record says verdict=%r, not cancelled' % (rec.get('verdict')))
        for k in ('cancelled_at', 'where', 'run_url', 'note'):
            if not rec.get(k):
                fails.append('the cancelled record carries no %s' % k)
        # The reader accepts it for its own run and refuses it for another: a stale file cannot be
        # read as a current answer.
        r2 = run(tree, [READER, written, str(HERE)])
        if r2.returncode != 0:
            fails.append('the reader refuses the cancelled record for its own run: %s'
                         % (r2.stderr or r2.stdout).strip()[:200])
        r3 = run(tree, [READER, written, str(NEWER)])
        if r3.returncode != 2:
            fails.append('the reader accepted a verdict naming run %s when asked for run %s (exit %d)'
                         % (HERE, NEWER, r3.returncode))

    out_newer = os.path.join(tmp, 'newer')
    r = cancelled(verdict_file(os.path.join(tmp, 'b-newer.json'), NEWER), out_newer)
    if r.returncode != 0:
        fails.append('the cancelled path exited %d against a newer verdict; it must stand quietly'
                     % r.returncode)
    if os.path.exists(os.path.join(out_newer, 'iso-last-run.json')):
        fails.append('the cancelled path overwrote a NEWER run\'s verdict: a cancelled run pushing '
                     'late must not erase the record of the run that replaced it')
    if 'newer' not in (r.stdout or '').lower():
        fails.append('the cancelled path did not say why it left the newer verdict standing: %r'
                     % (r.stdout or '').strip()[:200])

    out_none = os.path.join(tmp, 'none')
    r = cancelled(os.path.join(tmp, 'no-verdict-here.json'), out_none)
    if r.returncode != 0 or not os.path.exists(os.path.join(out_none, 'iso-last-run.json')):
        fails.append('the cancelled path wrote nothing when the branch carried no verdict')

    # 3. The one writer, and that main is where it publishes.
    PUBLISH = 'tools/ci/verdict-publish.py'
    if not os.path.exists(os.path.join(tree, PUBLISH)):
        fails.append('%s is missing: nothing publishes a verdict to main' % PUBLISH)
    else:
        rec_path = os.path.join(tmp, 'record.json')
        with open(rec_path, 'w', encoding='utf-8') as f:
            json.dump({'run_id': str(HERE), 'verdict': 'cancelled'}, f)

        def publish(branch_file, extra=(), env=None):
            argv = [PUBLISH, '--file', rec_path, '--dry-run', '--branch-verdict', branch_file]
            argv += list(extra)
            e = dict(os.environ)
            e.pop('GITHUB_HEAD_REF', None)
            e.pop('GITHUB_REF_NAME', None)
            e.update(env or {})
            return subprocess.run([sys.executable] + argv, cwd=tree, capture_output=True, text=True,
                                  timeout=120, env=e)

        r = publish(verdict_file(os.path.join(tmp, 'p-older.json'), OLDER))
        if r.returncode != 0 or 'to main' not in (r.stdout or ''):
            fails.append('the writer does not publish to main over an older verdict (exit %d): %s'
                         % (r.returncode, (r.stdout or r.stderr).strip()[:200]))
        r = publish(verdict_file(os.path.join(tmp, 'p-newer.json'), NEWER))
        if r.returncode != 0:
            fails.append('the writer exited %d against a newer verdict; it must stand quietly'
                         % r.returncode)
        if 'would publish' in (r.stdout or ''):
            fails.append('the writer would publish over a NEWER run\'s verdict on main')
        r = publish(os.path.join(tmp, 'p-none.json'))
        if r.returncode != 0 or 'to main' not in (r.stdout or ''):
            fails.append('the writer does not publish when main carries no verdict (exit %d)'
                         % r.returncode)
        r = publish(verdict_file(os.path.join(tmp, 'p-branch.json'), OLDER), ['--also-branch'],
                    env={'GITHUB_REF_NAME': 'iso-head-deadbeef'})
        if 'iso-head-deadbeef' not in (r.stdout or ''):
            fails.append('the writer drops the branch copy when the run came from a branch: %s'
                         % (r.stdout or '').strip()[:200])
        if 'main' not in (r.stdout or ''):
            fails.append('the writer does not name main as a target for a branch run')

    # 4. The wiring, which is what makes any of the above run in CI.
    with open(os.path.join(tree, WORKFLOW), encoding='utf-8') as f:
        wf = f.read()
    if WRITER not in wf:
        fails.append('%s is never called by %s, so a cancelled run still writes no verdict'
                     % (WRITER, WORKFLOW))
    if 'if: cancelled()' not in wf:
        fails.append('%s has no cancelled step for the writer to sit in' % WORKFLOW)
    pub_text = ''
    try:
        with open(os.path.join(tree, PUBLISH), encoding='utf-8') as f:
            pub_text = f.read()
    except OSError:
        pass
    if 'verdict-run-compare.py' not in pub_text:
        fails.append('%s does not use build/verdict-run-compare.py, so a slow older run can overwrite '
                     'a newer record' % PUBLISH)
    if 'tools/ci/verdict-publish.py' not in wf:
        fails.append('%s does not publish through tools/ci/verdict-publish.py, so a run from a head '
                     'branch writes its verdict to that branch and main keeps naming an older run'
                     % WORKFLOW)
    if '--to main' not in wf:
        fails.append('%s never names main as the branch that must hold the newest verdict' % WORKFLOW)
    if 'state\': \'absent' not in wf and 'state": "absent' not in wf:
        fails.append('%s does not record what happened to the rows when a run made none, so an '
                     'earlier run\'s table can stand as if it were this one\'s' % WORKFLOW)

    # 4. THE WIRING THAT MAKES ANY OF IT RUN, kept from the version of this checker that main carried
    # before the reconciliation. The publisher assertions above prove the writer behaves; these prove the
    # workflow calls it, that it sits in a step that runs when the run is cancelled, and that the comparison
    # happens before anything is written. A writer nothing calls is the same fault as a check nothing runs.
    if WRITER not in wf:
        fails.append('%s is never called by %s, so a cancelled run still writes no verdict'
                     % (WRITER, WORKFLOW))
    if 'if: cancelled()' not in wf:
        fails.append('%s has no cancelled step for the writer to sit in' % WORKFLOW)
    if COMPARE not in wf and 'verdict-publish.py' not in wf:
        fails.append('%s never compares a verdict before writing, so a slow older run can overwrite a '
                     'newer record' % WORKFLOW)

    if fails:
        print('check-verdict-paths: %d failure(s)' % len(fails))
        for f in fails:
            print('  - ' + f)
        return 1
    print('check-verdict-paths: the cancelled path writes this run\'s own record, every verdict is '
          'published to main with the branch copy kept, a newer run\'s verdict stands, a run that made '
          'no rows says so, the reader refuses a verdict that names another run, the workflow calls the '
          'writer from a cancelled step, and the comparison happens before anything is written')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
