#!/usr/bin/env python3
"""THE FAILURE PATH MUST KEEP ITS EVIDENCE, AND THE ARTIFACT MUST SAY WHICH RUN IT IS.

Measured 2026-12-28, run 52241265983: the desktop proof was the only step that failed, and the step
after it - `Keep the desktop proof, pass or fail`, `if: always()` - was SKIPPED. Its artifact does not
exist, so the qemu.log and the serial transcript that would answer "why did the guest not paint" were
discarded. Runs 501 and 503, where the proof passed, both kept theirs. The failure path was the one
path with no record.

Two things follow, and this checks both:

  1. the construct no longer depends on `always()` firing after a failing step. The proof step carries
     `continue-on-error`, so the job never stops there, and the upload carries no condition at all -
     a plain step runs when the job is healthy, which continue-on-error keeps it;
  2. the artifact always exists and always names its run. A manifest is written before the upload, so
     an empty proof still produces one file, and the artifact's name carries the run id - an artifact
     called `desktop-proof` with no run id is how the last one stopped being tied to anything.

  python3 build/check-proof-kept.py                 # the tree this file lives in
  python3 build/check-proof-kept.py --tree DIR      # any other checkout, e.g. the pre-change one

Exit 0 when both hold, 1 when one does not, 3 when it cannot look.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

WORKFLOW = '.github/workflows/build-iso.yml'
MANIFEST = 'tools/ci/desktop-proof-manifest.py'


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    args = ap.parse_args(argv)
    tree = os.path.abspath(args.tree)
    for rel in (WORKFLOW, MANIFEST):
        if not os.path.exists(os.path.join(tree, rel)):
            print('UNMEASURED: %s is not in %s' % (rel, tree), file=sys.stderr)
            return 3

    fails = []
    tmp = tempfile.mkdtemp(prefix='proof-kept-')

    # 1. The manifest, run: it must produce a record with files, without files, and without a directory.
    def manifest(directory, outcome='failure', name_out=None):
        out = os.path.join(tmp, 'manifest-%s.json' % os.path.basename(directory))
        cmd = [sys.executable, MANIFEST, '--dir', directory, '--run-id', '52241265983',
               '--sha', '0ac9d26e' + '0' * 32, '--branch', 'iso-head-0ac9d26e',
               '--outcome', outcome, '--out', out]
        if name_out:
            cmd += ['--name-out', name_out]
        r = subprocess.run(cmd, cwd=tree, capture_output=True, text=True, timeout=120)
        rec = None
        if os.path.exists(out):
            with open(out, encoding='utf-8') as f:
                rec = json.load(f)
        return r, rec, (r.stdout or '').strip()

    full = os.path.join(tmp, 'full')
    os.makedirs(full)
    for name, size in (('boot-serial.txt', 120), ('qemu.log', 4096), ('shot.png', 2048)):
        with open(os.path.join(full, name), 'wb') as f:
            f.write(b'x' * size)
    r, rec, name = manifest(full)
    if r.returncode != 0 or not rec:
        fails.append('the manifest was not written for a proof that left files (exit %d): %s'
                     % (r.returncode, (r.stderr or '').strip()[:200]))
    else:
        if rec.get('state') != 'files':
            fails.append('the manifest says state=%r with three files in the directory' % rec.get('state'))
        if sorted(f['name'] for f in rec.get('files') or []) != ['boot-serial.txt', 'qemu.log', 'shot.png']:
            fails.append('the manifest does not list the files the proof wrote: %r' % (rec.get('files'),))
        if '52241265983' not in name:
            fails.append('the artifact name does not carry the run id: %r' % name)

    empty = os.path.join(tmp, 'empty')
    os.makedirs(empty)
    r, rec, name = manifest(empty, outcome='failure')
    if r.returncode != 0 or not rec:
        fails.append('the manifest was not written for a proof that wrote nothing (exit %d): %s'
                     % (r.returncode, (r.stderr or '').strip()[:200]))
    else:
        if rec.get('state') != 'empty':
            fails.append('the manifest says state=%r for a directory with no files' % rec.get('state'))
        if not str(rec.get('why') or '').strip():
            fails.append('the manifest gives no reason for an empty proof, so the artifact would say '
                         'nothing at all')
        if '52241265983' not in name:
            fails.append('the artifact name does not carry the run id when the proof is empty: %r' % name)

    r, rec, name = manifest(os.path.join(tmp, 'does-not-exist'))
    if r.returncode != 0 or not rec:
        fails.append('the manifest was not written when the proof directory does not exist (exit %d)'
                     % r.returncode)

    # 2. The wiring, read from the workflow itself.
    try:
        import yaml
    except ImportError:
        print('UNMEASURED: PyYAML is not here, so the workflow could not be read as YAML',
              file=sys.stderr)
        return 3
    with open(os.path.join(tree, WORKFLOW), encoding='utf-8') as f:
        wf = yaml.safe_load(f)
    steps = []
    for job in (wf.get('jobs') or {}).values():
        for step in job.get('steps') or []:
            steps.append(step)
    proof = [s for s in steps if s.get('id') == 'desktopproof']
    if not proof:
        fails.append('%s has no step with id desktopproof, so the proof\'s outcome cannot be read'
                     % WORKFLOW)
    elif proof[0].get('continue-on-error') is not True:
        fails.append('the desktop proof step does not carry continue-on-error, so a failing proof '
                     'stops the job and its evidence is skipped - which is what happened to run '
                     '52241265983')
    uploads = [s for s in steps
               if 'upload-artifact' in str(s.get('uses') or '')
               and 'desktop-proof' in str(s.get('with') or '')]
    if not uploads:
        fails.append('%s has no step uploading desktop-proof/, so a failed proof leaves nothing' % WORKFLOW)
    for up in uploads:
        if up.get('if'):
            fails.append('the desktop-proof upload carries `if: %r`, and the condition that was there '
                         'before - always() - did not fire on the one run where the proof failed'
                         % up.get('if'))
        with_ = up.get('with') or {}
        if 'PROOF_NAME' not in str(with_.get('name') or ''):
            fails.append('the desktop-proof artifact is not named per run (%r); an artifact called '
                         'desktop-proof with no run id stops being tied to anything'
                         % with_.get('name'))
    if not any('desktop-proof-manifest.py' in str(s.get('run') or '') for s in steps):
        fails.append('%s never writes the manifest, so an empty proof still produces no artifact'
                     % WORKFLOW)
    if not any('exit 1' in str(s.get('run') or '') and 'desktopproof' in str(s.get('if') or '')
               for s in steps):
        fails.append('%s never puts the proof\'s failure back on the run, so a failed proof would '
                     'leave the run green' % WORKFLOW)

    if fails:
        print('check-proof-kept: %d failure(s)' % len(fails))
        for f in fails:
            print('  - ' + f)
        return 1
    print('check-proof-kept: the proof cannot stop its own evidence, the artifact always exists and '
          'names its run, and the failure still reaches the run')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
