#!/usr/bin/env python3
"""Every way an image can be built with a shell that is behind the site has to be a choice.

A stale shell is a refusal in build.sh, and the only way past it is ORION_ALLOW_STALE_SHELL=1.
Two proof workflows used to pass that as a constant, which behaves the same as an input defaulting
to true but cannot be revisited without a commit, and reads to the next person as a fact about the
system rather than a decision somebody made. This check keeps it a decision:

  * no workflow may set ORION_ALLOW_STALE_SHELL to a literal 1 (or "1"), and
  * every workflow that sets it at all must declare an allow_behind input, and
  * the input must be a boolean with a default, so a dispatch can turn it off, and
  * build-iso.yml, which builds from a push as well as a dispatch, must resolve the variable in a
    way that answers '0' when no inputs exist - a push cannot carry inputs, and a push must never
    produce a behind image, and
  * the release guard must still be there: allow_behind and publish cannot both be true.

Run it against the tree before the change and it names android-proof and fail-safe-proof.

  python3 build/check-stale-shell-input.py [--tree DIR]
"""
import argparse
import os
import re
import sys

WORKFLOWS = '.github/workflows'
VAR = 'ORION_ALLOW_STALE_SHELL'


def workflows(tree):
    d = os.path.join(tree, WORKFLOWS)
    for name in sorted(os.listdir(d)):
        if name.endswith(('.yml', '.yaml')):
            with open(os.path.join(d, name), encoding='utf-8') as fh:
                yield name, fh.read()


def block(text, start_pat, end_pat):
    m = re.search(start_pat, text, re.M)
    if not m:
        return ''
    e = re.search(end_pat, text[m.end():], re.M)
    return text[m.start():m.end() + (e.start() if e else len(text))]


def check(tree):
    fails = []
    seen = 0
    for name, text in workflows(tree):
        if VAR not in text:
            continue
        seen += 1
        for line in text.splitlines():
            if VAR not in line:
                continue
            # an assignment, not a mention in a comment
            if line.lstrip().startswith('#'):
                continue
            rhs = line.split(VAR, 1)[1].rstrip().rstrip("\\").strip()
            if re.match(r"[:=]\s*[\"']?1[\"']?$", rhs):
                fails.append('%s: sets %s to a literal 1, so no dispatch can ask for a current '
                             'shell without a commit' % (name, VAR))
        if not re.search(r'^\s+allow_behind:\s*$', text, re.M):
            fails.append('%s: uses %s but declares no allow_behind input' % (name, VAR))
            continue
        inp = block(text, r'^\s+allow_behind:\s*$', r'^\s{0,6}\S')
        if not re.search(r'type:\s*boolean', inp):
            fails.append('%s: allow_behind is not a boolean input' % name)
        if not re.search(r'default:\s*(true|false)', inp):
            fails.append('%s: allow_behind has no default, so what a dispatch gets is unstated' % name)
        # the resolution has to answer '0' when there are no inputs at all
        if name == 'build-iso.yml':
            if not re.search(r"inputs\.allow_behind\s*&&\s*'1'\s*\|\|\s*'0'", text):
                fails.append('build-iso.yml: %s is not resolved from the input with a 0 '
                             'fallback, so a push run could build behind the site' % VAR)
            if 'allow_behind and publish cannot both be true' not in text:
                fails.append('build-iso.yml: the release guard is gone - a stale shell could be '
                             'published')
    if not seen:
        fails.append('no workflow sets %s at all, which cannot be right: build.sh still reads it'
                     % VAR)
    return fails


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    a = ap.parse_args()
    fails = check(a.tree)
    if fails:
        print('FAIL: %d' % len(fails))
        for f in fails:
            print('  - %s' % f)
        return 1
    print('OK: every stale-shell build is a dispatch-time choice with a stated default, a push '
          'resolves to a current shell, and the release guard is in place')
    return 0


if __name__ == '__main__':
    sys.exit(main())
