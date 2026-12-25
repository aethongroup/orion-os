#!/usr/bin/env python3
"""The boot test's new instruments have to be shown working, and shown able to fail.

Run 51121525607 spent twenty frames and eight rows saying "black" without recording the one
thing that separates three different fixes: what the window said about the keyboard when the
frame was taken. The instruments added for that are worth nothing unless each of them can
report the bad state as readily as the good one, so this check drives every one of them with a
stub and asserts what comes out - and it is written so that running it against the tree before
the change fails, which is the only proof that it is measuring anything.

  python3 build/check-boot-instruments.py            # the tree this file lives in
  python3 build/check-boot-instruments.py --tree DIR # any other checkout, e.g. the pre-change one
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

BOOT = 'build/boot-test.sh'
SHELL = 'build/live/includes.chroot/usr/share/orion/shell/orion-shell.py'


def read(tree, rel):
    with open(os.path.join(tree, rel), encoding='utf-8') as fh:
        return fh.read()


def bash_function(text, name):
    """The body of a top-level shell function, from `name(){` to the `}` in column 0."""
    m = re.search(r'^%s\(\)\{' % re.escape(name), text, re.M)
    if not m:
        return ''
    end = text.find('\n}\n', m.end())
    return text[m.start():end + 3] if end > 0 else ''


def run(script, cwd, env=None):
    e = dict(os.environ)
    e.update(env or {})
    return subprocess.run(['bash', '-c', script], cwd=cwd, env=e,
                          capture_output=True, text=True, timeout=120)


def stub_ser(tmp):
    """A `ser` that writes nothing and succeeds: the frame probe must not depend on the guest."""
    with open(os.path.join(tmp, 'ser'), 'w') as fh:
        fh.write('#!/bin/sh\nexit 0\n')
    os.chmod(os.path.join(tmp, 'ser'), 0o755)


def stub_ask(tmp, answer):
    with open(os.path.join(tmp, 'ask'), 'w') as fh:
        fh.write('#!/bin/sh\nprintf "%s\\n" "%s"\n' % ('%s', answer))
    os.chmod(os.path.join(tmp, 'ask'), 0o755)


def check_frame_focus(tree, fails):
    """framefocus records what the shell said, and says 'missing' when the shell said nothing."""
    text = read(tree, BOOT)
    fn = bash_function(text, 'framefocus')
    if not fn:
        fails.append('framefocus: not in boot-test.sh, so no frame carries the keyboard state')
        return
    # The function reads /tmp/serial.log; point a copy of it at a file this check owns, so the
    # logic under test is byte for byte the logic in the tree and nothing else on the machine
    # is touched.
    for said, expect, label in (
            ('ORION_FOCUS fifo:focus active=False toplevel=False win_focus=WebKitWebView '
             'view_is_focus=True view_has_focus=False', 'active=False',
             'an inactive toplevel is recorded as inactive'),
            ('ORION_FOCUS fifo:focus active=True toplevel=True win_focus=WebKitWebView '
             'view_is_focus=True view_has_focus=True', 'active=True',
             'an active toplevel is recorded as active'),
            ('', 'missing',
             'a shell that did not answer reads as missing, not as a good frame')):
        tmp = tempfile.mkdtemp(prefix='frame-')
        try:
            stub_ser(tmp)
            serial = os.path.join(tmp, 'serial.log')
            with open(serial, 'w') as fh:
                # the frame probe only asks once the desktop has announced itself
                fh.write('ORION_DESKTOP_READY\n' + said + '\n')
            body = fn.replace('/tmp/serial.log', serial).replace('sleep 0.6', 'true')
            frame = os.path.join(tmp, 'p5-launcher-big.ppm')
            open(frame, 'w').close()
            script = 'set -e\n%s\nframefocus %s\n' % (body, frame)
            r = run(script, tmp)
            side = os.path.join(tmp, 'p5-launcher-big.focus')
            got = open(side).read() if os.path.exists(side) else ''
            if expect not in got:
                fails.append('framefocus: %s (sidecar said %r, wanted %r)'
                             % (label, got.strip()[:90], expect))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def check_claim_state(tree, fails):
    """A measurement the world refused has its own state and counts as unmeasured."""
    text = read(tree, BOOT)
    fn = bash_function(text, 'claim')
    if not fn:
        fails.append('claim: not in boot-test.sh')
        return
    if 'could-not-measure' not in fn:
        fails.append('claim: has no could-not-measure state, so a 429 from the update host can '
                     'only be written as a red against the image')
        return
    tmp = tempfile.mkdtemp(prefix='claim-')
    try:
        script = ('set +e\nPLAN=(upd-feed)\nEMITTED=(); MEASURED=0; UNMEASURED=0; FAILED=()\n'
                  '%s\nclaim upd-feed "the feed answered 429" "serial.log" could-not-measure\n'
                  'echo "unmeasured=$UNMEASURED failed=${#FAILED[@]}"\n' % fn)
        r = run(script, tmp)
        out = r.stdout
        if 'CLAIM could-not-measure upd-feed' not in out:
            fails.append('claim: could-not-measure did not print its own label (%r)'
                         % out.strip()[:120])
        elif 'unmeasured=1 failed=0' not in out:
            fails.append('claim: could-not-measure did not count as unmeasured (%r)'
                         % out.strip()[-80:])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def check_setmode(tree, fails):
    """A mode the display is already in is not applied again, and one it is not is."""
    text = read(tree, BOOT)
    fn = bash_function(text, 'setmode')
    if not fn:
        fails.append('setmode: not in boot-test.sh, so the harness still re-applies the mode it '
                     'is already in')
        return
    for now, want, should_send in (('1440x900', '1440x900', False),
                                   ('1280x800', '1440x900', True)):
        tmp = tempfile.mkdtemp(prefix='mode-')
        try:
            # `ask` answers the current geometry; `ser` records that it was called
            with open(os.path.join(tmp, 'ask'), 'w') as fh:
                fh.write('#!/bin/sh\nprintf "%s\\n" "%s"\n' % ('%s', now))
            with open(os.path.join(tmp, 'ser'), 'w') as fh:
                fh.write('#!/bin/sh\necho called >> "%s/ser-called"\nexit 0\n' % tmp)
            os.chmod(os.path.join(tmp, 'ask'), 0o755)
            os.chmod(os.path.join(tmp, 'ser'), 0o755)
            script = 'set +e\nPATH=%s:$PATH\n%s\nsetmode %s\n' % (tmp, fn, want)
            run(script, tmp)
            called = os.path.exists(os.path.join(tmp, 'ser-called'))
            if called != should_send:
                fails.append('setmode: display at %s, asked for %s -> %s'
                             % (now, want, 'sent an xrandr it did not need'
                                if called else 'refused a mode change it needed'))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def check_shell_host(tree, fails):
    """The host asks the window for the keyboard, and the heartbeat takes the road that answers."""
    text = read(tree, SHELL)
    ensure = text.split('def ensure_keyboard', 1)[-1].split('def on_message', 1)[0]
    if 'is_active()' not in ensure or 'present()' not in ensure:
        fails.append('ensure_keyboard: re-grabs the view only, so a window that lost the '
                     'toplevel keeps losing it')
    send = text.split('def send(self, script)', 1)[-1].split('\n    def ', 1)[0]
    # the docstring names the old call, so the code is what is checked, not the prose
    code = re.sub(r'""".*?"""', '', send, flags=re.S)
    code = '\n'.join(l for l in code.splitlines() if not l.strip().startswith('#'))
    if 'self.view.run_javascript(script, None, None, None)' in code:
        fails.append('send: still calls run_javascript with no completion callback, so a script '
                     'that never ran and a script that failed both read as silence')
    if '"focus"' not in text:
        fails.append('shell: has no `focus` fifo command, so nothing can read the keyboard state '
                     'when the page is the thing in doubt')


def check_shell_pin_row(tree, fails):
    """The table says which shell it measured, and says so when that shell is behind."""
    text = read(tree, BOOT)
    pin = bash_function(text, 'shellpin')
    claim = bash_function(text, 'claim')
    if not pin:
        fails.append('shellpin: not in boot-test.sh, so a table of rows measured against a stale '
                     'shell cannot say so')
        return
    if 'shell-pin' not in text.split('PLAN=(', 1)[-1].split(')', 1)[0]:
        fails.append('shell-pin: not the first row of PLAN, so it does not lead the table')
    for stamp, live, behind, want, label in (
            ('orion-web-v767', 'orion-web-v821', '54', 'limited', 'a behind shell is a limit'),
            ('orion-web-v821', 'orion-web-v821', '0', 'proven', 'the deployed shell is proven'),
            ('orion-web-v767', 'not measured', '', 'could-not-measure',
             'an unread deployment is not a verdict')):
        tmp = tempfile.mkdtemp(prefix='pin-')
        try:
            shell = os.path.join(tmp, 'build/live/includes.chroot/usr/share/orion/shell')
            os.makedirs(shell)
            with open(os.path.join(shell, 'index.html'), 'w') as fh:
                fh.write('<meta name="build" content="b1ba7795c161">'
                         '<meta name="stamp" content="%s">' % stamp)
            os.makedirs(os.path.join(tmp, 'output'))
            with open(os.path.join(tmp, 'output/SHELL-BUILD.txt'), 'w') as fh:
                fh.write('live_tip_at_build   %s\nbuilds_behind_live  %s\n' % (live, behind))
            script = ('set +e\nEMITTED=(); MEASURED=0; UNMEASURED=0; FAILED=()\nPLAN=(shell-pin)\n'
                      '%s\n%s\nshellpin\n' % (claim, pin))
            r = run(script, tmp, {'HERE': os.path.join(tmp, 'build')})
            if ('CLAIM %s' % want) not in r.stdout:
                fails.append('shell-pin: %s (got %r)' % (label, r.stdout.strip()[:120]))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    a = ap.parse_args()
    fails = []
    check_frame_focus(a.tree, fails)
    check_claim_state(a.tree, fails)
    check_setmode(a.tree, fails)
    check_shell_host(a.tree, fails)
    check_shell_pin_row(a.tree, fails)
    if fails:
        print('FAIL: %d instrument(s) cannot be shown to work' % len(fails))
        for f in fails:
            print('  - %s' % f)
        return 1
    print('OK: frame focus record, could-not-measure, mode hygiene and the shell host all '
          'answer for themselves')
    return 0


if __name__ == '__main__':
    sys.exit(main())
