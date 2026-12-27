#!/usr/bin/env python3
"""Is the host serving the shell this tree holds?

The re-vendor fetches the shell the site serves and refuses when that shell draws keys its packs do not
carry. On 2026-12-26 the scheduled re-vendor refused twice an hour with the same sentence, because the host
had moved nine deploys past the copy this tree holds (host orion-web-v883 / ca9ca9ebf919, tree orion-web-v874
/ 872a4d816a27). A red that is guaranteed to be there every thirty minutes is weather, not a signal, and the
sentence it printed named a key drift when the actual state was "the tree is behind the host".

The two build ids decide WHETHER THE FETCH RUNS, and the answer is yes when they differ: a re-vendor whose
fetch is gated on the tree already matching the host skips the step that would make them match, and then
fails the step that checks. Measured on run 52144678786 (2026-12-27): steps 9-12 skipped, step 13 red. The exit-4 refusal stays reserved for a host this
tree does hold whose shell still draws keys its packs lack, which is the case that needs a person.

usage: check-shell-current.py [--host URL] [--tree PATH] [--github-output FILE] [--self-test]
exit: 0 always for the stale state (it is a state, not a failure); 0 when current; 3 when either build id
      cannot be read, because a comparison nobody could make is not a comparison.
"""
import argparse, json, os, sys, glob, urllib.request

def read_json(path_or_url):
    if path_or_url.startswith('file://'):
        with open(path_or_url[len('file://'):], 'rb') as f:
            return json.load(f)
    if path_or_url.startswith('http'):
        # A USER-AGENT, BECAUSE THE EDGE ANSWERS 403 TO A BARE urllib REQUEST. Measured 2026-12-26: without
        # one, this check reported COULD-NOT-RUN against a host that curl reads perfectly well - an instrument
        # failing for its own reason and blaming the site.
        req = urllib.request.Request(path_or_url, headers={
            'cache-control': 'no-cache',
            'user-agent': 'orion-os re-vendor shell check (aethongroup/orion-os)',
        })
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    with open(path_or_url, 'rb') as f:
        return json.load(f)

def build_ids(host_doc, tree_doc):
    return (str(host_doc.get('build') or ''), str(host_doc.get('stamp') or ''),
            str(tree_doc.get('build') or ''), str(tree_doc.get('stamp') or ''))

def standing_gap(shell_dir, limit_packs=8, limit_keys=3):
    """The tree's own gap: keys the shell asks for that a pack does not carry, grouped by pack.

    This is NOT the drift the newer shell draws - that cannot be measured without fetching it - and the
    caller says so. It is the work the packs owe today, printed where the re-vendor's reader will see it.
    """
    asked_path = os.path.join(shell_dir, 'tools', 'asked-for-keys.json')
    packs = {}
    for p in sorted(glob.glob(os.path.join(shell_dir, 'lang', '*.json'))):
        name = os.path.basename(p)[:-5]
        if name == 'index':
            continue
        try:
            d = json.load(open(p))
        except Exception:
            continue
        if isinstance(d, dict):
            packs[name] = set(k for k in d if k != '_meta')
    asked = set()
    if os.path.exists(asked_path):
        try:
            asked = set(json.load(open(asked_path)).get('keys') or [])
        except Exception:
            asked = set()
    rows = []
    for name in sorted(packs):
        missing = sorted(asked - packs[name])
        if missing:
            rows.append((name, missing))
    return rows, limit_packs, limit_keys

def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', default='https://orion-2t5.pages.dev/build.json')
    ap.add_argument('--tree', default='build/live/includes.chroot/usr/share/orion/shell')
    ap.add_argument('--github-output', default='')
    ap.add_argument('--self-test', action='store_true')
    a = ap.parse_args(argv)

    if a.self_test:
        return selftest()

    try:
        # the cache-buster only means anything over the wire; a file:// path with ?v= on it is a file that
        # does not exist, which reads as a host nobody could read - the instrument failing for its own reason
        url = a.host + ('&' if '?' in a.host else '?') + 'v=' + str(os.getpid()) if a.host.startswith('http') else a.host
        host = read_json(url)
    except Exception as e:
        print(f'COULD-NOT-RUN: {a.host} could not be read ({e}), so whether the host serves this tree\'s shell is not known')
        return 3
    try:
        tree = read_json(os.path.join(a.tree, 'build.json'))
    except Exception as e:
        print(f'COULD-NOT-RUN: {os.path.join(a.tree, "build.json")} could not be read ({e}), so the shell this tree holds is not known')
        return 3

    hb, hs, tb, ts = build_ids(host, tree)
    print(f'host serves {hs or "(no stamp)"} / {hb or "(no build)"}')
    print(f'tree holds  {ts or "(no stamp)"} / {tb or "(no build)"}')

    current = bool(hb) and hb == tb
    if a.github_output:
        with open(a.github_output, 'a') as f:
            f.write(f'current={"true" if current else "false"}\n')
            f.write(f'host_build={hb}\n')
            f.write(f'tree_build={tb}\n')

    if current:
        print('CURRENT: the host serves the shell this tree holds, so the fetch compares like with like')
        return 0

    print(f'THE TREE IS BEHIND THE HOST: the host serves {hs}/{hb} and this tree holds {ts}/{tb}, so the fetch '
          f'below runs and brings this tree up to the served shell. This state is what the re-vendor exists for; '
          f'it is not a green and it is not a red, it is the work.')
    rows, lp, lk = standing_gap(a.tree)
    if rows:
        cells = sum(len(r[1]) for r in rows)
        print(f'the drift the newer shell draws cannot be measured without fetching it; what this tree already '
              f'owes is {cells} cell(s) across {len(rows)} pack(s):')
        for name, missing in rows[:lp]:
            head = ', '.join(missing[:lk])
            more = '' if len(missing) <= lk else f' (+{len(missing) - lk} more)'
            print(f'  {name}: {len(missing)} - {head}{more}')
        if len(rows) > lp:
            print(f'  ... and {len(rows) - lp} more pack(s), truncated at {lp}')
    return 0

def selftest():
    import tempfile
    ran = failed = 0
    def case(label, got, want):
        nonlocal ran, failed
        ran += 1
        if got != want:
            failed += 1
            print(f'FAIL {label}: got {got}, expected {want}')
        else:
            print(f'PASS {label}')
    # a tree that matches its host proceeds; a tree that does not says so and proceeds to nothing
    with tempfile.TemporaryDirectory() as d:
        shell = os.path.join(d, 'shell'); os.makedirs(shell)
        json.dump({'build': 'aaaa', 'stamp': 'v1'}, open(os.path.join(shell, 'build.json'), 'w'))
        out = os.path.join(d, 'out.txt')
        rc = main(['--host', 'file://' + os.path.join(d, 'host.json'), '--tree', shell])  # unreadable on purpose
        case('an unreadable host is could-not-run, not a comparison', rc, 3)
        json.dump({'build': 'aaaa', 'stamp': 'v1'}, open(os.path.join(d, 'host.json'), 'w'))
        rc = main(['--host', 'file://' + os.path.join(d, 'host.json'), '--tree', shell, '--github-output', out])
        case('a matching pair is current', rc, 0)
        case('and says so', open(out).read().strip().split('\n')[0], 'current=true')
        json.dump({'build': 'bbbb', 'stamp': 'v2'}, open(os.path.join(d, 'host.json'), 'w'))
        rc = main(['--host', 'file://' + os.path.join(d, 'host.json'), '--tree', shell, '--github-output', out])
        case('a tree behind its host exits 0 - it is a state, not a failure', rc, 0)
        case('and names both builds', 'current=false' in open(out).read(), True)
    print(f'self-test: {ran - failed}/{ran}')
    return 0 if failed == 0 else 1

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
