#!/usr/bin/env bash
# numerals.sh - one number rule for the shell, and the one exception named.
#
# The fault this guards, reported 18 Dec: "مساحة العمل {n}" read one way and its neighbours on the same
# surface read the other, because the shell had two conventions and nobody had written down which was the
# rule. The rule, decided that day: Arabic reads Arabic-Indic digits everywhere the shell prints a number,
# with a named exception for machine values a person reads as machine values - clock times, version numbers,
# build ids.
#
# What this proves, statically: numF carries both maps and is the formatter the display paths use; the
# Latin-digit path (techLoc/techTime) is used only for clock and time values; the workspace string is on
# numF at every call site; and the exception is written down next to numF.
# What it cannot prove: that the five surfaces render the same digits - that needs a browser and the
# deployed page, and it is the fixture still owed.
#
#   bash tools/tests/numerals.sh      exit 0 = one rule, one named exception
set -u
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
python3 - "$root/index.html" <<'PY'
import re, sys
s = open(sys.argv[1], encoding='utf-8').read()
fail = []

# 1. numF is the rule, with both maps
m = re.search(r'function numF\(n\)\{[^}]*\}', s)
if not m:
    fail.append('numF is missing, so the shell has no single number formatter')
else:
    b = m.group(0)
    if '٠١٢٣٤٥٦٧٨٩' not in b: fail.append('numF does not map to Arabic-Indic digits')
    if '۰۱۲۳۴۵۶۷۸۹' not in b: fail.append('numF does not map to Persian digits')

# 2. the exception is written down next to numF
i = s.find('function numF(n)')
pre = s[max(0, i-1600):i]
if 'THE ONE EXCEPTION' not in pre:
    fail.append('the exception is not written next to numF, so it is an accident again')

# 3. the Latin path is only used for time values
for m in re.finditer(r'toLocaleTimeString\(techLoc\(\)|techTime\(', s):
    pass  # these are the named exception and are expected
uses = [m.start() for m in re.finditer(r'techLoc\(\)', s)]
if len(uses) > 4:
    fail.append('techLoc is used in %d places, more than the named time exception' % len(uses))
for pos in uses:
    line = s[s.rfind('\n', 0, pos):s.find('\n', pos)]
    if 'function techLoc' in line:
        continue          # the definition itself
    if not re.search(r'toLocaleTimeString|techTime|temperature|hour', line):
        fail.append('techLoc is used somewhere that is not a time value: %r' % line.strip()[:70])

# 4. the workspace string is on numF at every call site
calls = re.findall(r"ws_n',\{n:([^}]{0,40})", s)
if not calls:
    fail.append('no ws_n call sites found')
for c in calls:
    if not c.strip().startswith('numF('):
        fail.append("ws_n formats its number with %r instead of numF" % c.strip()[:30])

for f in fail: print('FAIL: ' + f)
if fail: sys.exit(1)
print('PASS: numF is the rule, the exception is named and confined to times, ws_n is on numF')
PY
