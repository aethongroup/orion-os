#!/usr/bin/env python3
"""A FAILED PROOF LEAVES ITS EVIDENCE BEHIND, AND SAYS WHICH RUN IT CAME FROM.

Measured 2026-12-28, run 52241265983. The desktop proof step failed - the one step that failed in the
whole run - and the step after it, `Keep the desktop proof, pass or fail`, was SKIPPED even though it
carries `if: always()`. Its artifact `orion-desktop-proof` does not exist, so the qemu.log and the
serial transcript that would say why the guest never painted were thrown away. Runs 501 and 503, where
the proof passed, both kept theirs: the failure path is the one path with no record. A proof whose
evidence is discarded exactly when it fails is a green light with an expiry date.

So the proof step no longer stops the job (`continue-on-error`), the upload cannot be skipped (no
condition at all), and this writes the manifest that makes the artifact exist even when the proof
wrote nothing at all - with the run it belongs to in the manifest AND in the artifact's name, because
an artifact called `desktop-proof` with no run id is how the last one got lost.

usage: desktop-proof-manifest.py --dir desktop-proof --run-id ID --sha SHA --branch BRANCH
                                --outcome failure|success|skipped|cancelled --out FILE
       prints the artifact name on stdout: desktop-proof-<run-id>-<sha8>

Exit 0 when the manifest was written, 1 when it could not be (a recorder that cannot record is a
finding, not a silence).
"""
import argparse
import json
import os
import sys
import time


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', required=True, help='the proof directory the step wrote into')
    ap.add_argument('--run-id', required=True)
    ap.add_argument('--sha', default='')
    ap.add_argument('--branch', default='')
    ap.add_argument('--outcome', required=True, help='the proof step\'s own outcome')
    ap.add_argument('--out', required=True, help='where to write manifest.json')
    ap.add_argument('--name-out', default=None, help='write the artifact name here as well')
    args = ap.parse_args(argv)

    files = []
    try:
        for name in sorted(os.listdir(args.dir)):
            path = os.path.join(args.dir, name)
            if os.path.isfile(path):
                files.append({'name': name, 'bytes': os.path.getsize(path)})
    except OSError as e:
        files = []
        listing = 'the directory could not be listed (%s)' % e
    else:
        listing = None

    if files:
        state, why = 'files', '%d file(s) the proof wrote, listed here' % len(files)
    elif listing:
        state, why = 'empty', listing + ', so this run kept no evidence at all'
    else:
        state, why = 'empty', ('the proof wrote no file at all: its own outcome was %s, so there is '
                               'nothing to read and nothing was invented' % args.outcome)

    rec = {
        'run_id': str(args.run_id),
        'head_sha': args.sha or None,
        'branch': args.branch or None,
        'step_outcome': args.outcome,
        'state': state,
        'why': why,
        'files': files,
        'written_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'note': ('this manifest exists so the artifact always does: a proof that failed and left no '
                 'file is a fact worth keeping, and an absent artifact cannot say it. files is empty '
                 'when the proof wrote nothing, and why says so in words.'),
    }
    try:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, 'w', encoding='utf-8') as f:
            json.dump(rec, f, indent=1)
            f.write('\n')
    except OSError as e:
        print('COULD-NOT-WRITE: %s (%s)' % (args.out, e), file=sys.stderr)
        return 1

    short = (args.sha or '')[:8]
    name = 'desktop-proof-%s-%s' % (args.run_id, short or 'nosha')
    if args.name_out:
        with open(args.name_out, 'w', encoding='utf-8') as f:
            f.write(name + '\n')
    print(name)
    print('manifest: %s, state %s, %d file(s)' % (args.out, state, len(files)), file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
