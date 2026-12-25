#!/usr/bin/env python3
"""The tick the freshness check names has to exist, and to be the tick it says it is.

check-pin-freshness.py prints what a red means: "with the scheduled re-vendor running
(revendor-apps.yml, every 30 minutes), this is not 'an app shipped' - the tick absorbs that".
On 2026-12-24 there was no such workflow. No workflow in this repository's history had ever run
bundle-apps.py, so the one time the check mattered it told its reader to look for a broken tick
instead of the missing one, and the record was eight days old while all eight products had moved.

A sentence that describes a mechanism is a claim about the tree, so it gets the same treatment as a
number: this reads the claim out of the check, reads the workflow, and fails when they disagree. It
also fails when the workflow stops being the thing that would keep the record true - a schedule with
no re-vendor in it, a re-vendor that commits the payloads without the pin (or the pin without the
payloads), a re-vendor that commits before it has verified what it fetched, or one that would spawn
an ISO build with every bump.

  python3 build/check-revendor-schedule.py [--tree DIR]

Exit 0 when the claim and the workflow agree, 1 when they do not, 3 when there is nothing to read.
"""
import argparse
import os
import re
import sys

WORKFLOW = '.github/workflows/revendor-apps.yml'
CHECK = 'build/check-pin-freshness.py'


def read(tree, rel):
    with open(os.path.join(tree, rel), encoding='utf-8') as fh:
        return fh.read()


def cron_interval_minutes(workflow):
    """The step of the first `*/N * * * *` cron, or None."""
    for m in re.finditer(r'cron:\s*["\']([^"\']+)["\']', workflow):
        fields = m.group(1).split()
        if len(fields) >= 5 and fields[0].startswith('*/'):
            try:
                return int(fields[0][2:])
            except ValueError:
                return None
    return None


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    args = ap.parse_args()
    tree = args.tree
    fails = []

    if not os.path.exists(os.path.join(tree, CHECK)):
        print('UNMEASURED: %s is not in %s' % (CHECK, tree), file=sys.stderr)
        return 3
    check = read(tree, CHECK)

    # The claim: the check names a workflow and an interval for the re-vendor.
    # The sentence is Python source and may be split across string literals, so the two halves are
    # matched across the break rather than only on one line.
    claimed = re.search(r'(revendor-[a-z-]+\.yml)"?[^)]{0,160}?every\s+(\d+)\s+minutes', check, re.S)
    if not claimed:
        fails.append('%s does not name the scheduled re-vendor it depends on, so a reader of a red '
                     'cannot tell a missing tick from a shipped app' % CHECK)
    want_file = claimed.group(1) if claimed else 'revendor-apps.yml'
    want_minutes = int(claimed.group(2)) if claimed else None

    path = os.path.join(tree, '.github', 'workflows', want_file)
    if not os.path.exists(path):
        fails.append('%s names %s and there is no such workflow: the check would tell its reader to '
                     'blame a tick that does not exist, which is what happened on 2026-12-24'
                     % (CHECK, want_file))
        print('check-revendor-schedule: %d failure(s)' % len(fails))
        for f in fails:
            print('  - ' + f)
        return 1
    wf = read(tree, os.path.join('.github', 'workflows', want_file))

    # It is scheduled, and the interval is the one the check promises.
    minutes = cron_interval_minutes(wf)
    if minutes is None:
        fails.append('%s has no `*/N * * * *` schedule, so it is not a tick at all' % want_file)
    elif want_minutes is not None and minutes != want_minutes:
        fails.append('%s runs every %d minutes and %s says every %d: the sentence and the schedule '
                     'disagree' % (want_file, minutes, CHECK, want_minutes))

    # It re-vendors, it does not merely read.
    if 'UPDATE_PIN=1' not in wf or 'bundle-apps.py' not in wf:
        fails.append('%s never runs `UPDATE_PIN=1 bundle-apps.py`, so nothing would be re-pinned'
                     % want_file)

    # It moves the record as a whole: the payloads and the pin together, or the tree and the pin drift.
    for needed, why in (('build/apps-vendor', 'the vendored payloads'),
                        ('build/apps-pin.json', 'the pin')):
        if needed not in wf:
            fails.append('%s does not touch %s, so %s would not move with the rest of the record'
                         % (want_file, needed, why))

    # It verifies before it commits: a crawl that fetched a broken site must not become the record.
    verify = [c for c in ('check-vendor-drift.py', 'check-pin-freshness.py') if c in wf]
    if len(verify) != 2:
        fails.append('%s does not run both check-vendor-drift.py and check-pin-freshness.py, so a '
                     're-vendor that fetched something broken could be committed' % want_file)
    else:
        first_verify = min(wf.index(c) for c in verify)
        commit_at = wf.find('git commit')
        if commit_at < 0:
            fails.append('%s never commits, so the record would not move' % want_file)
        elif first_verify > commit_at:
            fails.append('%s commits before it verifies what it fetched' % want_file)

    # And it must not spend an ISO build on every bump. The marker has to be on the commit itself:
    # the header comment of this workflow says "[skip ci]" in prose, and a gate satisfied by prose is
    # a gate that passes while the thing it names is missing - which is the defect this file exists for.
    if 'git commit' in wf:
        commit_line = wf[wf.find('git commit'):].splitlines()[0]
        if '[skip ci]' not in commit_line:
            fails.append('%s commits without [skip ci] on the commit itself, so every bump would spawn '
                         'an ISO build nobody asked for' % want_file)

    if fails:
        print('check-revendor-schedule: %d failure(s)' % len(fails))
        for f in fails:
            print('  - ' + f)
        return 1
    print('check-revendor-schedule: %s runs every %d minutes, re-pins the payloads and the pin, '
          'verifies both before committing, and commits with [skip ci] - which is what %s promises'
          % (want_file, minutes, CHECK))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
