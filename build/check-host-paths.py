#!/usr/bin/env python3
"""The host serves every path orion-web says it serves, and still does not serve the ones it says it does not.

On 2026-12-28 orion-web's ship went red on /api/perf: the page calls it, nothing in that tree
answers it, and the registry that names the host's routes did not list it. The same registry also
said /api/browse was "not in orion_host.py yet" long after do_POST /api/browse had been added, and
correctly said /api/security was not served at all. Three states, one file, and nothing compared
that file with this host - so a route could be missing from the registry, or present in the
registry and absent here, and both read as true.

Two statements of intent, compared:
  - orion-web tools/api-host-paths.json: for each path the page calls, which project answers it
    and what the answer is
  - orion_host.py: the routes it actually serves, in do_GET and do_POST
  - orion-web index.html: the paths the page actually calls

What it enforces, per registry entry:
  1. the entry's text names the path it is keyed by (orion-web checks this too, from the other side)
  2. an entry that does not say "not in orion_host.py yet" is served here, by the method it names
  3. an entry that does say it is not served here - a stale sentence tells the next reader a route
     is missing when it exists, which is how /api/browse read for a day
  4. a path the page calls and this host serves is in the registry. This is the fault of
     2026-12-28 from the host's side: index.html called /api/perf, orion_host.py answered it, and
     the registry did not mention it, so orion-web's own gate saw a page calling nothing.
A host route the registry does not mention is printed as information, not a failure: the host
serves the shell and the apps as well as the page, and only the page's calls belong in that file.

Exit 0 they agree, 1 they do not and the line names the entry, 3 could not measure.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile

HOST_REL = 'build/live/includes.chroot/usr/lib/orion/orion_host.py'
ABSENT = 'not in orion_host.py yet'


def read(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read()


def routes(host):
    """(get_routes, post_routes) as the host writes them, from its own two handlers."""
    try:
        g0 = host.index('def do_GET')
        p0 = host.index('def do_POST')
    except ValueError:
        return set(), set()
    get_body = host[g0:p0]
    rest = host[p0:]
    m = re.search(r'\n    def ', rest[10:])
    post_body = rest if not m else rest[:10 + m.start()]
    return (set(re.findall(r'u\.path == "(/api/[^"]*)"', get_body)),
            set(re.findall(r'path == "(/api/[^"]*)"', post_body)))


def entry_paths(text):
    return re.findall(r'/api/[A-Za-z0-9_/.-]+', text)


def page_calls(page):
    """The /api paths the page names, in the same shape orion-web's gate reads them."""
    return set(re.findall(r'["\'`](/api/[A-Za-z0-9_/.${}-]*)["\'`]', read(page)))


def check(registry, host, page=''):
    fails, notes = [], []
    host_text = read(host)
    gets, posts = routes(host_text)
    served = gets | posts
    try:
        entries = json.loads(read(registry)).get('host_paths') or {}
    except (OSError, ValueError) as exc:
        return None, None, ['registry could not be read: %s' % exc]
    if not entries:
        return None, None, ['registry has no host_paths, so nothing was compared']

    for key, text in sorted(entries.items()):
        body = str(text or '')
        named = entry_paths(body)
        if not named:
            fails.append('%s: the entry names no /api path, so nobody can tell what it covers' % key)
            continue
        if named[0].rstrip('/') != key:
            fails.append('%s: the entry describes %s, so the registry names two different paths'
                         % (key, named[0].rstrip('/')))
            continue
        head = body.strip()
        want_get = head.startswith('GET')
        want_post = head.startswith('POST') or head.startswith('GET and POST')
        absent = ABSENT in body
        here = key in served
        if absent and here:
            fails.append('%s: the registry says it is not in orion_host.py yet, and the host serves it'
                         % key)
        elif absent:
            notes.append('%s: declared not served here yet, and it is not - consistent' % key)
        elif not here:
            fails.append('%s: the registry says orion_host.py serves it, and there is no such route'
                         % key)
        else:
            if want_get and key not in gets:
                fails.append('%s: the entry names GET and the host serves it only on POST' % key)
            if want_post and key not in posts:
                fails.append('%s: the entry names POST and the host serves it only on GET' % key)
            if not want_get and not want_post:
                fails.append('%s: the entry does not say which method it serves' % key)
    if page:
        calls = page_calls(page)
        for path in sorted(p for p in calls if p in served and p not in entries):
            fails.append('%s: the page calls it and this host serves it, and the registry does not '
                         'list it, so orion-web\'s gate reads the call as unanswered' % path)
        for path in sorted(p for p in calls if p in served and p in entries):
            notes.append('%s: called by the page, served here, listed - consistent' % path)
    unlisted = sorted(r for r in served if r not in entries)
    return fails, unlisted, notes


def selftest():
    """Both directions, on trees built here rather than found in whatever the repository holds."""
    host = ('    def do_GET(self):\n'
            '        if u.path == "/api/served":\n            return 1\n'
            '        if u.path == "/api/stale":\n            return 1\n'
            '    def do_POST(self):\n'
            '        if path == "/api/posted":\n            return 1\n'
            '        return 0\n')
    cases = [
        ('served, not declared absent', {'/api/served': 'GET /api/served is served by orion_host.py'}, 0),
        ('declared but not served', {'/api/absent': 'GET /api/absent is served by orion_host.py'}, 1),
        ('stale absence', {'/api/stale': 'GET /api/stale is not in orion_host.py yet'}, 1),
        ('honest absence', {'/api/absent': 'GET /api/absent is not in orion_host.py yet'}, 0),
        ('post served on get', {'/api/posted': 'POST /api/posted is served by orion_host.py'}, 0),
        ('wrong method', {'/api/served': 'POST /api/served is served by orion_host.py'}, 1),
        ('entry names another path', {'/api/served': 'GET /api/other is served by orion_host.py'}, 1),
        ('page calls a served path the registry omits', {'/api/posted': 'POST /api/posted is served by orion_host.py'}, 1),
    ]
    bad = 0
    with tempfile.TemporaryDirectory() as tmp:
        hp = os.path.join(tmp, 'orion_host.py')
        open(hp, 'w').write(host)
        pp = os.path.join(tmp, 'index.html')
        # the page stays silent except for the case that is about the page: a fixture that always
        # calls /api/served would make every other case fail rule 4 and prove nothing.
        open(pp, 'w').write("<script>fetch('/api/nothing')</script>")
        for name, entries, want in cases:
            rp = os.path.join(tmp, 'reg.json')
            open(rp, 'w').write(json.dumps({'host_paths': entries}))
            open(pp, 'w').write("<script>fetch('/api/served')</script>" if name.startswith('page calls')
                                else "<script>fetch('/api/nothing')</script>")
            r = subprocess.run([sys.executable, os.path.abspath(__file__), '--registry', rp, '--host', hp, '--page', pp],
                               capture_output=True, text=True)
            got = r.returncode
            ok = got == want
            bad += 0 if ok else 1
            print('  self-test: %-28s -> %s (want %s) %s' % (name, got, want, 'ok' if ok else 'WRONG'))
        missing = subprocess.run([sys.executable, os.path.abspath(__file__),
                                  '--registry', os.path.join(tmp, 'nope.json'), '--host', hp, '--page', pp],
                                 capture_output=True, text=True).returncode
        print('  self-test: %-28s -> %s (want 3) %s' % ('registry missing', missing, 'ok' if missing == 3 else 'WRONG'))
        bad += 0 if missing == 3 else 1
    return 1 if bad else 0


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--tree', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument('--registry', default=os.environ.get('ORION_WEB_REGISTRY', ''))
    ap.add_argument('--host', default='')
    ap.add_argument('--page', default='')
    ap.add_argument('--self-test', action='store_true')
    args = ap.parse_args(argv[1:])
    if args.self_test:
        return selftest()

    host = args.host or os.path.join(args.tree, HOST_REL)
    web = os.path.join(os.path.dirname(args.tree.rstrip('/')), 'orion-web')
    registry = args.registry or os.path.join(web, 'tools', 'api-host-paths.json')
    page = args.page or os.path.join(web, 'index.html')
    for path, what in ((host, 'orion_host.py'), (registry, 'orion-web tools/api-host-paths.json'),
                       (page, 'orion-web index.html')):
        if not os.path.exists(path):
            print('UNMEASURED: %s is not at %s, so nothing was compared. Not a pass.' % (what, path),
                  file=sys.stderr)
            return 3
    fails, unlisted, notes = check(registry, host, page)
    if fails is None:
        print('UNMEASURED: %s. Not a pass.' % '; '.join(notes), file=sys.stderr)
        return 3
    for n in notes:
        print('  ' + n)
    if unlisted:
        print('  host routes the page registry does not mention (%d, information, not a failure): %s'
              % (len(unlisted), ', '.join(unlisted)))
    if fails:
        for f in fails:
            print('  FAIL ' + f)
        print('FAIL: %d registry entr%s in orion-web disagree with orion_host.py: the page would be '
              'told which project answers a path by a file that is not true.'
              % (len(fails), 'y' if len(fails) == 1 else 'ies'))
        return 1
    print('PASS: every path orion-web says this host serves is served here, by the method it names, '
          'and every path it says is not here is not here.')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
