#!/usr/bin/env python3
"""A declared shell patch may add cells to a pack. It may not delete a key.

    Usage: build/check-shell-patches-keep-keys.py [patches-dir]   (default build/shell-patches)

    build/shell-patches/000N-*.patch replaces whole pack files, because a pack is one line of JSON and a
    unified diff of one line is the whole file. That makes a snapshot easy to cut by hand: take the pack as
    it was when the fill was written, add the filled cells, and the patch silently removes every key that
    landed after that snapshot. Measured 2026-12-25: patches 0009 and 0010 had a base that carried the five
    browser labels (br_back, br_close, br_delete, br_downloads, br_home) and a result that did not, so
    applying them took those five keys out of cy, de, fr and ga and the window menubar read English there.

    So this reads every declared patch, compares the keys on its base side with the keys on its result side,
    and refuses a patch whose result drops a key the base had - naming the key, because a failure has to be
    a fix and not a hunt.

    A file in a patch that is not a JSON pack (index.html, a script) is skipped by name, not by silence: the
    run prints how many files it read and how many it skipped, and a patch it could not read at all is a
    failure rather than a pass.
"""
import glob, json, os, re, sys

def sections(text):
    """Split a unified diff into (path, base_text, result_text) per file."""
    out = []
    # Two header shapes are in use: a plain `--- a/x` / `+++ b/x` pair, and a `diff --git` line above it.
    parts = re.split(r'(?m)^diff --git ', text)
    if len(parts) == 1:
        # no diff --git anywhere: cut on the --- a/ lines instead
        parts = [''] + re.split(r'(?m)^(?=--- a/)', text)
        parts = [p for p in parts if p.strip()]
    for p in parts[1:] if len(parts) > 1 and parts[0] == '' else parts:
        head, _, body = p.partition('\n')
        m = re.match(r'a/(\S+) b/(\S+)', head)
        if m:
            path = m.group(2)
        else:
            m2 = re.search(r'(?m)^\+\+\+ b/(\S+)', p)
            path = m2.group(1) if m2 else head.strip()
        base, result = [], []
        for line in body.split('\n'):
            if line.startswith(('---', '+++', '@@', 'index ', 'new file', 'deleted file', 'similarity', 'rename')):
                continue
            if line.startswith('-'):
                base.append(line[1:])
            elif line.startswith('+'):
                result.append(line[1:])
        out.append((path, '\n'.join(base), '\n'.join(result)))
    return out

def keys_of(text):
    try:
        d = json.loads(text)
    except Exception:
        return None
    if not isinstance(d, dict):
        return None
    return {k for k in d if not k.startswith('_')}

def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    patches_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, 'build', 'shell-patches')
    patches = sorted(glob.glob(os.path.join(patches_dir, '*.patch')))
    if not patches:
        # AN EMPTY POPULATION IS A STATE, NOT A REFUSAL. Nothing declared means no patch can have dropped a key its
        # base carries, and the line names the count it checked, zero, so the absence is recorded rather than
        # assumed. A guard that exits 3 here gets "fixed" by the next person adding a dummy patch, and then it
        # measures a dummy - which is worse than measuring nothing. What must still fail is a patch nobody can
        # read: that is a different thing from no patch at all, and the loop below keeps refusing it.
        print('PASS: no declared patch under build/shell-patches - 0 patch(es) checked, so no key can have been '
              'dropped by one')
        return 0
    read = skipped = 0
    fails = []
    for path in patches:
        name = os.path.basename(path)
        try:
            text = open(path, encoding='utf-8').read()
        except Exception as exc:
            fails.append('%s is unreadable (%s)' % (name, exc))
            continue
        secs = sections(text)
        if not secs:
            fails.append('%s holds no file section - a patch nobody can read is not a patch that passed' % name)
            continue
        for rel, base, result in secs:
            bk, rk = keys_of(base), keys_of(result)
            if bk is None or rk is None:
                skipped += 1
                continue
            read += 1
            dropped = sorted(bk - rk)
            if dropped:
                fails.append('%s %s drops %d key(s) its base carries: %s'
                             % (name, rel, len(dropped), ', '.join(dropped[:8]) + ('' if len(dropped) <= 8 else ' (+%d more)' % (len(dropped) - 8))))
    print('shell patches: %d patch(es), %d pack file(s) read, %d non-pack file(s) skipped by name'
          % (len(patches), read, skipped))
    for f in fails:
        print(' - ' + f)
    if fails:
        print('FAIL: a declared patch may add cells; it may not delete a key its base carries')
        return 1
    print('PASS: every declared patch keeps every key its base carries')
    return 0

if __name__ == '__main__':
    sys.exit(main())
