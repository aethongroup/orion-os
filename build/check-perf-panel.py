#!/usr/bin/env python3
"""The performance panel's read-back has to be shown working, and shown able to fail.

Run 51121525607's perf row said the file the image writes is "what the shell's performance panel
reads". Nothing in the page loaded it and the host had no route that answered the panel's own
call, so the sentence described a capture nobody made - and a row that overstates what it proved
is worse than no row, because every row after it is believed.

This check drives the pieces of the join that replace it and asserts what each one does with a
good reading and with a bad one: the host route (present / missing / not JSON), the page's own
read path as the host answers it, and the two verdicts the boot test uses (a match, a mismatch, a
kernel with no governor to compare against, and nothing at all). It also asserts the sentence
that was wrong is gone, because that sentence is the defect.

  python3 build/check-perf-panel.py                  # the tree this file lives in
  python3 build/check-perf-panel.py --tree DIR       # any other checkout, e.g. the pre-change one

Exit 0 when every piece answers both ways, 1 when one does not, 3 when it cannot look.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile

BOOT = 'build/boot-test.sh'
SHELL = 'build/live/includes.chroot/usr/share/orion/shell/orion-shell.py'
HOST = 'build/live/includes.chroot/usr/lib/orion/orion_host.py'

# The sentence that was wrong. It is matched as a fragment, because a row may be reworded around
# it and still claim the same thing.
OVERCLAIM = 'which is what the shell\'s performance panel reads'


def read(tree, rel):
    with open(os.path.join(tree, rel), encoding='utf-8') as fh:
        return fh.read()


def bash_function(text, name):
    """The body of a top-level shell function, from `name(){` to the `}` in column 0."""
    start = text.find('\n' + name + '(){')
    if start < 0:
        return ''
    start += 1
    end = text.find('\n}\n', start)
    return text[start:end + 3] if end > 0 else ''


def run_host(tree, path):
    """orion_host.perf_state() against a chosen path, as a subprocess so nothing is imported here."""
    lib = os.path.join(tree, 'build/live/includes.chroot/usr/lib/orion')
    env = dict(os.environ, ORION_PERF_JSON=path)
    code = ('import json,sys; sys.path.insert(0,%r); import orion_host; '
            'print(json.dumps(orion_host.perf_state()))' % lib)
    r = subprocess.run([sys.executable, '-c', code], capture_output=True, text=True, env=env,
                       timeout=60)
    if r.returncode != 0:
        return None, (r.stderr or r.stdout).strip()[-300:]
    try:
        return json.loads(r.stdout.strip().splitlines()[-1]), ''
    except ValueError:
        return None, 'perf_state printed something that is not JSON: ' + r.stdout.strip()[-200:]


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    args = ap.parse_args()
    tree = args.tree
    for rel in (BOOT, SHELL, HOST):
        if not os.path.exists(os.path.join(tree, rel)):
            print('UNMEASURED: %s is not in %s' % (rel, tree), file=sys.stderr)
            return 3

    boot = read(tree, BOOT)
    shell = read(tree, SHELL)
    host = read(tree, HOST)
    fails = []

    # 1. The host answers the panel, and reads the file every time.
    if '/api/perf' not in host:
        fails.append('orion_host.py has no /api/perf route: the panel has nothing to ask')
    if 'def perf_state(' not in host:
        fails.append('orion_host.py has no perf_state(): the route would answer something else')
    body = host.split('def perf_state(', 1)[-1].split('\ndef ', 1)[0]
    if 'open(PERF_JSON' not in body:
        fails.append('perf_state does not read the profile file itself, so a stopped service '
                     'would keep answering the last reading')
    if 'present": False' not in body and '"present": False' not in body:
        fails.append('perf_state has no absent answer: a missing file would come back as data')
    if 'why' not in body:
        fails.append('perf_state does not say why it could not read the profile')

    # 2. And it really does answer both ways, run rather than read.
    with tempfile.TemporaryDirectory() as tmp:
        missing = os.path.join(tmp, 'nope.json')
        got, err = run_host(tree, missing)
        if got is None:
            fails.append('perf_state could not be run against a missing file: ' + err)
        else:
            if got.get('present') is not False:
                fails.append('perf_state says present=%r for a file that is not there'
                             % got.get('present'))
            if not str(got.get('why') or '').strip():
                fails.append('perf_state gives no reason for a file that is not there')
        fixture = os.path.join(tmp, 'perf.json')
        want = {'cpu': {'online_count': 8, 'logical_total': 8},
                'cpufreq': {'policies': [{'governor': 'performance'}], 'turbo': True}}
        with open(fixture, 'w') as fh:
            json.dump(want, fh)
        got, err = run_host(tree, fixture)
        if got is None:
            fails.append('perf_state could not be run against a fixture: ' + err)
        elif got.get('data') != want:
            fails.append('perf_state did not return the file it read (got %r)' % (got.get('data'),))
        bad = os.path.join(tmp, 'bad.json')
        with open(bad, 'w') as fh:
            fh.write('{not json')
        got, err = run_host(tree, bad)
        if got is None:
            fails.append('perf_state could not be run against a broken file: ' + err)
        elif got.get('present') is not False or 'not JSON' not in str(got.get('why')):
            fails.append('perf_state answers %r for a file that is not JSON; it has to refuse it '
                         'and say why' % (got,))

    # 3. The page's own read path is answered by this host: perfJson exists, and it goes to the
    #    route rather than to a number it made up.
    if 'perfJson' not in shell:
        fails.append('orion-shell.py defines no perfJson, so the page\'s hostCall("perfJson") '
                     'still answers absent on the image')
    if 'api/perf' not in shell:
        fails.append('orion-shell.py never asks /api/perf, so whatever perfJson answers is not '
                     'the machine')
    if 'ORBIT_HOST' not in shell:
        fails.append('orion-shell.py does not expose the shim as window.ORBIT_HOST, which is the '
                     'name the page looks for')

    # 4. The boot test asks the panel and has a row for each half, and both verdicts are driven.
    if 'perf-panel"' not in boot:
        fails.append('boot-test.sh has no perf-panel row: nothing reads the panel')
    if 'perf-panel-nodata' not in boot:
        fails.append('boot-test.sh has no perf-panel-nodata row: a stale number would go unnoticed')
    for name in ('perfpanel_verdict', 'perfpanel_nodata_verdict'):
        fn = bash_function(boot, name)
        if not fn:
            fails.append('boot-test.sh has no %s(): the row would have nothing to decide with' % name)
            continue
        cases = []
        if name == 'perfpanel_verdict':
            cases = [
                ('match', ['{"pcpu":"8 / 8 online","pgov":"performance"}', 'performance', '8'],
                 'proven'),
                ('governor mismatch', ['{"pcpu":"8 / 8 online","pgov":"powersave"}', 'performance', '8'],
                 'failed'),
                ('count mismatch', ['{"pcpu":"4 / 8 online","pgov":"performance"}', 'performance', '8'],
                 'failed'),
                ('no governor in this kernel', ['{"pcpu":"8 / 8 online","pgov":"?"}', '', '8'],
                 'limit'),
                ('nothing answered', ['', 'performance', '8'], 'unproven'),
                ('panel not there', ['no:rows', 'performance', '8'], 'unproven'),
            ]
        else:
            cases = [
                # The row reads the page's own state now, because the marker it looks for is
                # localized and cannot be grepped: PERF.cached says the panel is showing the copy it
                # read earlier. So each case carries the state the page would report with those rows.
                # Measured 2026-12-30, run 52630232068: this file still called the row with one
                # argument, the row answered "the page did not say what it is showing", and the step
                # failed before the ISO was built - a signature change with a caller left behind.
                ('stale count', ['{"pcpu":"8 / 8 online","pgov":"performance"}',
                                 '{"loaded":true,"cached":false,"has":true,"why":""}'], 'failed'),
                ('honest absent', ['{"pcpu":"unavailable: no file","pgov":"unavailable: no file"}',
                                   '{"loaded":true,"cached":false,"has":false,"why":"no /run/orion/performance.json"}'],
                 'proven'),
                ('marked copy', ['{"pcpu":"8 / 8 online","pgov":"performance"}',
                                 '{"loaded":true,"cached":true,"has":true,"why":"read previously from the machine, not now"}'],
                 'proven'),
                ('no state from the page', ['{"pcpu":"8 / 8 online","pgov":"performance"}', ''],
                 'unproven'),
                ('nothing answered', [''], 'unproven'),
            ]
        for label, args_in, want in cases:
            r = subprocess.run(['bash', '-c', fn + '\n' + name + ' ' +
                                ' '.join("'%s'" % a.replace("'", "'\\''") for a in args_in)],
                               capture_output=True, text=True, timeout=60)
            got = (r.stdout.strip().split(':')[0] or '').strip()
            if got != want:
                fails.append('%s: %s gave %r, expected %r (%s)'
                             % (name, label, r.stdout.strip() or r.stderr.strip(), want, ''))

    # 5. The panel's states, driven against the page's own code rather than read.
    #    Reading the source back would pass for a page that computes the right sentence and draws the
    #    wrong one, and this row exists because that is exactly what happened: the copy was drawn as
    #    the answer while the host had already said the file was gone.
    #
    #    ONE INSTRUMENT, AND IT DRIVES THE ENTRY POINT THE SERVED PAGE USES.
    #    build/perf-states.mjs was retired on 2026-12-28, sha256
    #    65dd8e5de88417638af41c59e0a4e1cf84f3d999c17c0af1112ac9e07c80f492. It drove perfLoad's bridge,
    #    which orion-web-v908 removed - the page asks /api/perf in perfFromHost now - so against the page
    #    the tree pins it answered 5 of 5 states wrong, and it did so on every build from main: measured
    #    on run 52343589640, whose log reads "perf-states: 1. service running, file fresh: ... the panel
    #    does not show the reading it was given". A dead instrument that reds in the safe direction is
    #    still worse than absent, because a reader learns to discount the row. Its replacement is
    #    build/perf-from-host.mjs, which drives perfFromHost/perfState through the three answers the host
    #    can give. A copy older than v908 has no perfFromHost and the runner says so with exit 3 - named
    #    as unmeasured, never as a defect of the page.
    runner = os.path.join(tree, 'build/perf-from-host.mjs')
    page = os.path.join(tree, 'build/live/includes.chroot/usr/share/orion/shell/index.html')
    lang = os.path.join(tree, 'build/live/includes.chroot/usr/share/orion/shell/lang/en.json')
    if not os.path.exists(runner):
        fails.append('build/perf-from-host.mjs is not in the tree: nothing drives the panel\'s states, '
                     'so the display rule is back to being read rather than run')
    else:
        try:
            r = subprocess.run(['node', runner, '--page', page, '--lang', lang],
                               capture_output=True, text=True, timeout=300)
        except FileNotFoundError:
            print('UNMEASURED: node is not on this machine, so the panel\'s states could not be '
                  'driven', file=sys.stderr)
            return 3
        if r.returncode == 3:
            print('UNMEASURED: perf-from-host.mjs could not look: '
                  + (r.stderr or r.stdout).strip()[-400:], file=sys.stderr)
            return 3
        if r.returncode != 0:
            # THE REASON IS ON THE NEXT LINE AND THIS USED TO THROW IT AWAY. The runner prints
            # "FAIL: <case>" and then the indented reason underneath; this kept only line[5:], so five
            # failures reached the run log as five labels and nothing that said what was wrong - measured
            # 2026-12-28 on run 518, where the log said "5 failure(s)" and the reasons existed only for
            # someone who ran the tool by hand. A wrapper that reformats a line and discards its
            # continuation reports and does not report.
            cur = None
            for line in (r.stdout or '').splitlines():
                if line.startswith('FAIL:'):
                    if cur:
                        fails.append(cur)
                    cur = 'perf-from-host: ' + line[5:].strip()
                elif cur is not None and line[:1] in (' ', '\t') and line.strip():
                    cur = cur + ' - ' + line.strip()
            if cur:
                fails.append(cur)
            if not any('perf-from-host:' in f for f in fails):
                fails.append('perf-from-host exited %d: %s' % (r.returncode, (r.stderr or '')[-300:]))

    # 6. The sentence that overstated what the row proved is gone.
    if OVERCLAIM in boot:
        fails.append('boot-test.sh still says the file it writes is "what the shell\'s performance '
                     'panel reads": nothing in the page loads that file, so the row would describe '
                     'a capture nobody made')

    if fails:
        print('check-perf-panel: %d failure(s)' % len(fails))
        for f in fails:
            print('  - ' + f)
        return 1
    print('check-perf-panel: the host answers /api/perf both ways, the page asks it, and both '
          'boot-test verdicts can say proven, limit, failed and unproven')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
