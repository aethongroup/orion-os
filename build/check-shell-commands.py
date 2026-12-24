#!/usr/bin/env python3
"""Every FIFO command names a control that exists, and every keybinding names a command that exists.

Why this exists. Until 2026-12-15 the shell's control FIFO evaluated

    window.orionCommand && window.orionCommand("launcher")

and the page never had window.orionCommand. The `&&` guard made the whole route a no-op: the FIFO accepted
every line and discarded it, and the two openbox keybindings that write to it (W-d and W-space) did nothing.
It cost the ISO lane an hour of guessing coordinates on a VM, and it is the class of fault this repository
keeps finding: something that looks like it worked.

Two directions, because either one alone leaves the same hole:
  * a command may only press a control the vendored page actually has, so `#tl` has to exist in index.html;
  * a keybinding may only name a command the shell implements, so `echo launcher > /tmp/orion-shell.fifo`
    has to match a name in COMMANDS.

It reads the shell, the page and the keybindings as they are. It does not run the shell: whether the press
does what the command says is a frame, and a frame needs a boot.

Usage: python3 build/check-shell-commands.py [--self-test]
Exit: 0 both directions hold, 1 one does not, 3 could not read one of the three files.
"""
import re
import sys
import os

HERE = os.path.dirname(os.path.abspath(__file__))
# The files this reads all live under build/, beside this script.
SHELL = os.path.join(HERE, 'live/includes.chroot/usr/share/orion/shell/orion-shell.py')
PAGE = os.path.join(HERE, 'live/includes.chroot/usr/share/orion/shell/index.html')
KEYS = os.path.join(HERE, 'live/includes.chroot/usr/share/orion/openbox/rc.xml')
FIFO = '/tmp/orion-shell.fifo'

SELECTOR = re.compile(r"getElementById\('([^']+)'\)")
# A keybinding that drives the shell: sh -c "echo <name> > /tmp/orion-shell.fifo"
BINDING = re.compile(r'echo\s+([A-Za-z0-9_.:-]+)\s*>\s*' + re.escape(FIFO))


def commands(shell_text):
    """{name: [element ids it presses]} from the COMMANDS table."""
    m = re.search(r'COMMANDS\s*=\s*\{(.*?)\n    \}', shell_text, re.S)
    if not m:
        return None
    body = m.group(1)
    out, current = {}, None
    for line in body.splitlines():
        n = re.match(r'\s*"([A-Za-z0-9_.:-]+)"\s*:', line)
        if n:
            current = n.group(1)
            out.setdefault(current, [])
        if current:
            out[current].extend(SELECTOR.findall(line))
    return out


HARNESS = os.path.join(HERE, 'boot-test.sh')

# The two spellings the harness uses to drive the fifo: echo NAME > FIFO (the keybinding form) and
# printf 'NAME\n' > FIFO (the device test's form). Both are a write of that command to the fifo.
SCRIPT_WRITE = re.compile(r"(?:echo\s+|printf\s+['\"])([A-Za-z0-9_.:-]+)")
FIFO_WRITE = re.compile(r'>\s*' + re.escape(FIFO))


def harness_writers(path):
    """{command: 'file:line'} for every command the device harness writes to the fifo."""
    out = {}
    try:
        lines = open(path, encoding='utf-8').read().splitlines()
    except OSError:
        return out
    for i, line in enumerate(lines, 1):
        if not FIFO_WRITE.search(line):
            continue
        for m in SCRIPT_WRITE.finditer(line):
            out.setdefault(m.group(1), '%s:%d' % (os.path.basename(path), i))
    return out


def check(shell_text, page_text, keys_text):
    problems = []
    cmds = commands(shell_text)
    if cmds is None:
        return ['the shell has no COMMANDS table, so there is no command surface to check']
    if not cmds:
        problems.append('the COMMANDS table is empty, so the FIFO would refuse every line')
    for name, ids in sorted(cmds.items()):
        # A command the device test drives presses no control on purpose: it is not a control a person
        # presses, and forcing a keybinding onto it would invent one nobody asked for.
        if not ids and name not in harness_writers(HARNESS):
            problems.append('command %r names no control: it can only be a no-op' % name)
        for i in ids:
            # An element counts if the page writes it or creates it: `id="tl"` is in the markup, and the
            # launcher panel is built at runtime (`l.id='launcher'`). Demanding only the first spelling
            # refused a control the page really has, which is the check crying wolf on its own subject.
            if not re.search(r'''(?:id=["']%s["']|\.id\s*=\s*["']%s["'])''' % (re.escape(i), re.escape(i)),
                             page_text):
                problems.append('command %r presses #%s, and the page neither has that element nor creates it'
                                % (name, i))
    bound = BINDING.findall(keys_text)
    for name in bound:
        if name not in cmds:
            problems.append('a keybinding writes %r to the fifo and the shell implements no such command' % name)
    # A SCRIPT WRITES THE FIFO TOO, and the refusal below has always said so ("no keybinding or script
    # writes it") while only the keybindings were read. perfpanel and perfread are written by the boot-test
    # harness on the booted image - the device test is their only caller, deliberately - so the harness is
    # read as a writer and named at the file and line that writes it.
    driven = harness_writers(HARNESS)
    for name in cmds:
        if name in bound or name in driven:
            continue
        problems.append('command %r is implemented and no keybinding or script writes it, so nothing can '
                        'reach it - bind it, or take it out' % name)
    return problems


def main(argv):
    if '--self-test' in argv:
        return self_test()
    try:
        shell_text = open(SHELL, encoding='utf-8').read()
        page_text = open(PAGE, encoding='utf-8').read()
        keys_text = open(KEYS, encoding='utf-8').read()
    except OSError as exc:
        print('COULD-NOT-RUN: %s' % exc)
        return 3
    problems = check(shell_text, page_text, keys_text)
    if problems:
        for p in problems:
            print('FAIL: %s' % p)
        return 1
    cmds = commands(shell_text)
    driven = harness_writers(HARNESS)
    print('PASS: %d command(s) (%s); each presses a control the page has, or is written by the device '
          'harness (%s)' % (len(cmds), ', '.join(sorted(cmds)),
                            ', '.join('%s at %s' % (n, driven[n]) for n in sorted(driven)) or 'none'))
    return 0


def self_test():
    # The real harness is not part of these fixtures: every case below is about the keybindings, so the
    # harness read is pointed at a path that is not there and cannot excuse a command by accident.
    global HARNESS
    HARNESS = '/nonexistent/boot-test.sh'
    """Both directions, on made-up files: the check has to be able to fail."""
    shell = ('    COMMANDS = {\n'
             '        "launcher": (\n'
             '            "(function(){var t=document.getElementById(\'tl\');return t?\'ok\':\'no\';})()"\n'
             '        ),\n'
             '    }\n')
    page = '<button id="tl"></button>'
    keys = '<command>sh -c "echo launcher > /tmp/orion-shell.fifo"</command>'
    problems = []
    if check(shell, page, keys):
        problems.append('a good set of three files was refused: %s' % check(shell, page, keys))
    if not check(shell, '<button id="other"></button>', keys):
        problems.append('a command pressing an element the page does not have was accepted')
    if not check(shell, page, '<command>sh -c "echo nope > /tmp/orion-shell.fifo"</command>'):
        problems.append('a keybinding naming a command nobody implemented was accepted')
    if not check(shell.replace('getElementById(\'tl\')', 'getElementById(\'tl\')'), page,
                 '<command>true</command>'):
        problems.append('a command no keybinding can reach was accepted')
    if not check('    COMMANDS = {\n    }\n', page, keys):
        problems.append('an empty command table was accepted')
    for p in problems:
        print('SELF-TEST FAIL: %s' % p)
    if problems:
        return 1
    print('PASS self-test: a good set passes, and each of the four ways to be a no-op is refused')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
