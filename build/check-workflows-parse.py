#!/usr/bin/env python3
"""A WORKFLOW FILE THAT DOES NOT PARSE IS A RUN WITH NO JOBS, AND A RUN WITH NO JOBS IS NOT A VERDICT.

Measured 2026-12-28. orion-os main at f4156c47 carried a forced patch whose conflict markers landed inside
.github/workflows/build-iso.yml - three of them, at lines 2052, 2086 and 2119. Nothing ran that file until
somebody dispatched it, and then run 52328097019 appeared in the run list with conclusion "failure" and ZERO
JOBS: created and last updated in the same second, no steps, no log, no verdict written. From the outside that
is indistinguishable from a workflow that never started, which is why the APK lane could not read a sentence
from it and had to ask another lane what it said.

The parser's own words for that file, so the shape is on the record:

    while scanning a simple key, line 2052, column 1: could not find expected ':'

NO WORKFLOW IN THIS REPOSITORY RUNS ON A PUSH, so a broken workflow file is not caught by the push that broke
it: build-iso is workflow_dispatch, and the two workflows that do run on a clock are revendor-shell (every
twenty minutes) and pin-freshness (daily). This check is what those two run, so a file that cannot be parsed is
named within twenty minutes instead of being discovered by the next dispatch - and named by a run that DID run,
with a log that says which file and which line.

A FILE THAT PARSES TO NO JOBS IS THE SAME EMPTY RUN BY ANOTHER ROAD, so a workflow with no jobs mapping, or an
empty one, is a failure here too rather than a file that "parsed fine".

usage:
  python3 build/check-workflows-parse.py                 # this tree
  python3 build/check-workflows-parse.py --dir DIR       # any other checkout
  python3 build/check-workflows-parse.py --self-test     # the fixture, no tree needed

Exit 0 every workflow parses and declares a job, 1 one does not and is named with the parser's own message,
3 when it cannot look at all (no workflow directory, or no yaml module) - which is never a pass.
"""
import argparse
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORKFLOWS = os.path.join('.github', 'workflows')



def duplicates(node, trail=''):
    """Every key that appears twice in one mapping, as (where, first line, second line)."""
    import yaml
    found = []
    if isinstance(node, yaml.MappingNode):
        seen = {}
        for key, value in node.value:
            name = getattr(key, 'value', None)
            if name in seen:
                found.append(('%s%s' % (trail + '.' if trail else '', name),
                              seen[name], key.start_mark.line + 1))
            else:
                seen[name] = key.start_mark.line + 1
            found.extend(duplicates(value, '%s%s' % (trail + '.' if trail else '', name)))
    elif isinstance(node, yaml.SequenceNode):
        for index, value in enumerate(node.value):
            found.extend(duplicates(value, '%s[%d]' % (trail, index)))
    return found


def check(tree):
    """(count, failures) for one tree. A failure is (file, why)."""
    directory = os.path.join(tree, WORKFLOWS)
    if not os.path.isdir(directory):
        return 0, [(WORKFLOWS, 'there is no %s directory, so nothing about the workflows was measured' % WORKFLOWS)]
    try:
        import yaml
    except ImportError:
        return 0, [('yaml', 'PyYAML is not installed here, so no workflow file could be read')]
    names = sorted(n for n in os.listdir(directory) if n.endswith(('.yml', '.yaml')))
    failures = []
    for name in names:
        path = os.path.join(directory, name)
        try:
            with open(path, encoding='utf-8') as fh:
                doc = yaml.safe_load(fh)
        except Exception as exc:                      # the parser's own message is the evidence
            lines = [ln.strip() for ln in str(exc).splitlines() if ln.strip()]
            failures.append((name, 'does not parse: ' + ' '.join(lines[:2])[:300]))
            continue
        # A DUPLICATE KEY IS A FILE GITHUB REFUSES AND PYYAML ACCEPTS. Measured 2026-12-29: commit 07eae8d
        # added `if-no-files-found: error` twice to one step's `with:`, PyYAML kept the last and this check
        # passed, and GitHub created run 52527999432 - named `.github/workflows/build-iso.yml` rather than
        # "Build ORION OS ISO", created and last updated in the same second, ZERO JOBS - for a workflow it
        # would not read. That is the same empty run this check exists to name, arriving by a door it did not
        # watch. So the tree is composed as well as loaded: a key that appears twice in one mapping is named
        # with both line numbers.
        try:
            with open(path, encoding='utf-8') as fh:
                node = yaml.compose(fh)
        except Exception:
            node = None
        for where, first, second in duplicates(node):
            failures.append((name, 'declares %s twice (lines %d and %d): YAML keeps the last and GitHub refuses '
                                   'the file, which is a run with zero jobs' % (where, first, second)))
        if not isinstance(doc, dict):
            failures.append((name, 'parses to %s, not a workflow' % type(doc).__name__))
            continue
        jobs = doc.get('jobs')
        if not isinstance(jobs, dict) or not jobs:
            failures.append((name, 'parses but declares no job, so a run of it has nothing to do and reports '
                                   'the same empty run list as a file that does not parse'))
    return len(names), failures


def self_test():
    fails = 0
    def say(ok, what):
        nonlocal fails
        print(('ok ' if ok else 'FAIL ') + what)
        if not ok:
            fails += 1
    with tempfile.TemporaryDirectory(prefix='workflow-parse-') as td:
        d = os.path.join(td, WORKFLOWS)
        os.makedirs(d)
        with open(os.path.join(d, 'good.yml'), 'w') as fh:
            fh.write('name: good\non:\n  workflow_dispatch:\njobs:\n  one:\n    runs-on: ubuntu-latest\n'
                     '    steps:\n      - run: echo hi\n')
        count, bad = check(td)
        say(count == 1 and not bad, 'a workflow that parses with one job passes (%d file(s), %d failure(s))'
            % (count, len(bad)))
        with open(os.path.join(d, 'broken.yml'), 'w') as fh:
            fh.write('name: broken\non:\n  workflow_dispatch:\n<<<<<<< ours\njobs:\n  one:\n    runs-on: x\n'
                     '=======\njobs:\n  two:\n    runs-on: y\n>>>>>>> theirs\n')
        count, bad = check(td)
        say(count == 2 and any(n == 'broken.yml' and 'does not parse' in why for n, why in bad),
            'a file with conflict markers in it is named as not parsing: %s'
            % ('; '.join('%s %s' % (n, why) for n, why in bad) or 'nothing was named'))
        os.remove(os.path.join(d, 'broken.yml'))
        with open(os.path.join(d, 'twice.yml'), 'w') as fh:
            fh.write('name: twice\non:\n  workflow_dispatch:\njobs:\n  one:\n    runs-on: ubuntu-latest\n'
                     '    steps:\n      - uses: actions/upload-artifact@v4\n        with:\n'
                     '          name: x\n          if-no-files-found: error\n          if-no-files-found: error\n')
        count, bad = check(td)
        say(any(n == 'twice.yml' and 'declares' in why and 'twice' in why for n, why in bad),
            'a key declared twice in one mapping is named with both lines, because GitHub refuses that file '
            'and PyYAML keeps the last: %s'
            % ('; '.join('%s %s' % (n, why) for n, why in bad) or 'nothing was named'))
        os.remove(os.path.join(d, 'twice.yml'))
        with open(os.path.join(d, 'nojobs.yml'), 'w') as fh:
            fh.write('name: empty\non:\n  workflow_dispatch:\n')
        count, bad = check(td)
        say(any(n == 'nojobs.yml' and 'no job' in why for n, why in bad),
            'a file that parses but declares no job is named: %s'
            % ('; '.join('%s %s' % (n, why) for n, why in bad) or 'nothing was named'))
        os.remove(os.path.join(d, 'nojobs.yml'))
        os.remove(os.path.join(d, 'good.yml'))
        os.rmdir(d)
        count, bad = check(td)
        say(count == 0 and bad and 'no .github/workflows directory' in bad[0][1],
            'a tree with no workflow directory is a failure to look, not a pass')
    print('check-workflows-parse: %s' % ('all five directions answer right' if not fails
                                         else '%d case(s) wrong' % fails))
    return 1 if fails else 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', default=ROOT, help='the checkout to read (default: this file\'s tree)')
    ap.add_argument('--self-test', action='store_true')
    args = ap.parse_args(argv)
    if args.self_test:
        return self_test()
    count, failures = check(args.dir)
    if not failures and count == 0:
        print('COULD-NOT-RUN: no workflow file was found under %s, so nothing was measured'
              % os.path.join(args.dir, WORKFLOWS), file=sys.stderr)
        return 3
    if failures:
        print('WORKFLOW PARSE FAILED: %d file(s) cannot produce a run, and a run with no jobs is not a verdict'
              % len(failures), file=sys.stderr)
        for name, why in failures:
            print('  %s %s' % (name, why), file=sys.stderr)
        return 1
    print('ok: %d workflow(s) parse and each declares at least one job' % count)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
