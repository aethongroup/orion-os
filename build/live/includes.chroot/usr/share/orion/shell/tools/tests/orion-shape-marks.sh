#!/usr/bin/env bash
# orion-shape-marks.sh - the shape-only mark set exists for every app, in a light and a dark pair.
#
# He asked for marks that are shape only - no tile, no gradient, nothing photographic - and for a picker that
# offers them. This fixture proves the set is complete and honest about what it is: 20 apps, two files each,
# each a plain silhouette, the pair differing only in ink.
#
#   bash tools/tests/orion-shape-marks.sh      exit 0 = 40 marks, paired, shape-only
set -u
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
python3 - "$root" <<'PY'
import os, re, sys
root = sys.argv[1]
d = os.path.join(root, 'assets', 'orion')
apps = ['about','arc','browse','calc','cam','clock','edit','files','media','mon','net',
        'notes','pdf','prod','set','shot','store','term','view','weather']
fail = []
for a in apps:
    for suf in ('-l', '-d'):
        p = os.path.join(d, a + suf + '.svg')
        if not os.path.exists(p):
            fail.append('missing %s%s.svg' % (a, suf)); continue
        s = open(p, encoding='utf-8').read()
        if not s.startswith('<svg'):
            fail.append('%s%s.svg does not start with <svg' % (a, suf))
        # shape only: no tile rect covering the frame, no gradient, no image
        if '<linearGradient' in s or '<radialGradient' in s or '<image' in s:
            fail.append('%s%s.svg carries a gradient or an image' % (a, suf))
        if re.search(r'<rect[^>]*width="24"[^>]*height="24"', s):
            fail.append('%s%s.svg carries a full-frame tile' % (a, suf))
    l = os.path.join(d, a + '-l.svg'); dd = os.path.join(d, a + '-d.svg')
    if os.path.exists(l) and os.path.exists(dd):
        sl = open(l, encoding='utf-8').read(); sd = open(dd, encoding='utf-8').read()
        if re.sub(r'fill="#[0-9a-fA-F]{6}"', 'fill="INK"', sl) != re.sub(r'fill="#[0-9a-fA-F]{6}"', 'fill="INK"', sd):
            fail.append('%s: the light and dark marks differ in more than their ink' % a)
for f in fail: print('FAIL: ' + f)
if fail: sys.exit(1)
print('PASS: 40 shape-only marks, 20 apps, light and dark pairs differing only in ink')
PY
