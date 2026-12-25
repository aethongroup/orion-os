#!/usr/bin/env python3
"""The re-vendor's tree guard: a moved pack refuses, a moved DERIVED cache does not.

    python3 build/tests/fetch-guard-derived.py

WHY THIS FIXTURE EXISTS. On 2026-12-25 the language lane filled 74 packs in orion-web. The re-vendor
regenerates lang/index.json from those packs before the guard compares the tree, so the index no longer
matched the sha256 the last re-vendor recorded, and the guard stopped the whole re-vendor with
"the vendored tree carries 1 file(s) no re-vendor wrote" over a file a declared generator had just
written. The guard's rule is right about packs and wrong about caches, and the difference is whether the
provenance record names the writer.

THE THREE DIRECTIONS, because a guard that only ever says yes is the guard that lied:
  1. a recorded file that moved and is not derived                -> refuses, and names the file
  2. a recorded file that moved and is derived WITH a generator   -> passes, and says why in the log
  3. a recorded file that moved and is derived WITHOUT a generator -> still refuses: the skip is earned
     by the declaration, so an undeclared cache is a refusal and not a silence
Exit 0 only when all three behave that way.
"""
import hashlib
import importlib.util
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
FETCH = os.path.join(os.path.dirname(HERE), 'fetch-shell.py')
spec = importlib.util.spec_from_file_location('fetch_shell', FETCH)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def tree(files):
    root = tempfile.mkdtemp()
    for rel, body in files.items():
        path = os.path.join(root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'w', encoding='utf-8').write(body)
    return root


def sha(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


def prov(recorded, derived=None):
    out = {'files': {rel: {'sha256': want} for rel, want in recorded.items()}}
    if derived is not None:
        out['derived'] = derived
    return out


def run(shell, p):
    """Return (refused, stderr). The guard signals a refusal with SystemExit and a message."""
    import io
    from contextlib import redirect_stderr
    buf = io.StringIO()
    try:
        with redirect_stderr(buf):
            mod.guard_tree_matches_record(shell, p)
    except SystemExit as exc:
        return True, str(exc) + buf.getvalue()
    return False, buf.getvalue()


fails = []


def ok(msg):
    print('ok    ' + msg)


# 1. a moved pack is a hand-edit and still refuses
root = tree({'lang/fr.json': '{"a":"Un"}'})
p = prov({'lang/fr.json': 'f' * 64})
refused, log = run(root, p)
if not refused:
    fails.append('a moved recorded file that is not derived did not stop the guard')
elif 'lang/fr.json' not in log:
    fails.append('the guard refused but did not name the file: ' + log.strip()[:200])
else:
    ok('a moved pack refuses the re-vendor and is named')
shutil.rmtree(root)

# 2. a moved DERIVED file whose record names its generator passes, and the log says why
root = tree({'lang/index.json': '{"fr":{"tot":1}}', 'lang/fr.json': '{"a":"Un"}'})
p = prov({'lang/index.json': 'a' * 64, 'lang/fr.json': sha(os.path.join(root, 'lang/fr.json'))},
         [{'file': 'lang/index.json', 'generator': 'orion-web tools/lang_index.py at commit deadbee',
           'why': 'the language index describes the packs'}])
refused, log = run(root, p)
if refused:
    fails.append('a moved derived file with a named generator still stopped the guard: ' + log.strip()[:200])
elif 'is derived' not in log or 'tools/lang_index.py' not in log:
    fails.append('the guard passed but did not say which writer owns the moved cache: ' + log.strip()[:200])
else:
    ok('a moved derived cache with a named generator passes, and the log names the writer')
shutil.rmtree(root)

# 3. a derived entry with NO generator earns no skip
root = tree({'lang/index.json': '{"fr":{"tot":1}}'})
p = prov({'lang/index.json': 'a' * 64}, [{'file': 'lang/index.json', 'why': 'nobody is named'}])
refused, log = run(root, p)
if not refused:
    fails.append('a derived entry that names no generator was skipped anyway, so an undeclared cache passes')
else:
    ok('a derived entry that names no generator still refuses')
shutil.rmtree(root)

if fails:
    for f in fails:
        print('FAIL: ' + f, file=sys.stderr)
    sys.exit(1)
print('PASS: a moved pack refuses, a moved declared cache does not, and an undeclared cache still refuses')
