#!/usr/bin/env python3
"""Read a job summary back the way a stranger reads it, and go red when the words are not there.

WHY THIS IS A SEPARATE TOOL. Writing the failed step's tail onto the summary proves nothing by itself: a writer with a
typo writes nothing and exits 0, and every run stays green about a summary that is empty. The proof has to read the
summary back from the platform's own record, not from the file the writer just wrote, and it has to fail when the
words are missing. This reads the check run GitHub made for the job and asserts on its output summary.

Modes:
  --summary-file PATH   assert on a local summary file (this is the mode the self-test uses, and the mode a person
                        runs to check the assertion itself offline)
  --repo OWNER/NAME --run-id ID --job NAME
                        find the job's check run through the Actions API and assert on the summary GitHub recorded
                        for it. Needs a token in GH_TOKEN; GITHUB_TOKEN inside a workflow is enough.

Assertions are given as repeated --must-contain and --must-not-contain. Exit: 0 every assertion held, 1 an assertion
did not hold, 3 the summary could not be read at all (a check that cannot look must not report a verdict).
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request

API = 'https://api.github.com'


def fetch(url, token):
    req = urllib.request.Request(url, headers={
        'Accept': 'application/vnd.github+json',
        'Authorization': f'Bearer {token}',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'orion-os-summary-readback',
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode('utf-8'))


def summary_from_api(repo, run_id, job_name, token):
    """The summary GitHub itself holds for this job, and a note on where it came from."""
    if not token:
        raise RuntimeError('no GH_TOKEN in the environment, so the run\'s record cannot be read')
    jobs = fetch(f'{API}/repos/{repo}/actions/runs/{run_id}/jobs?per_page=100', token)
    match = None
    for j in jobs.get('jobs', []):
        if j.get('name') == job_name:
            match = j
            break
    if match is None:
        names = ', '.join(repr(j.get('name')) for j in jobs.get('jobs', [])) or 'none'
        raise RuntimeError(f'no job named {job_name!r} in run {run_id}; the run lists {names}')
    url = match.get('check_run_url')
    if not url:
        raise RuntimeError(f'job {job_name!r} in run {run_id} has no check_run_url, so its summary has no address')
    check = fetch(url, token)
    out = (check.get('output') or {})
    if 'summary' not in out:
        # AN UNEXPECTED SHAPE IS NOT AN EMPTY SUMMARY THAT PASSES. If the API answers without a summary field, the
        # assertions would fail on an empty string: red, but reading as "the words are missing" when the truth is
        # "this surface does not exist". Say which, and exit 3, so a could-not-measure never reads as either a pass or
        # a defect in the appender.
        raise RuntimeError(f'the check run for job {job_name!r} came back without an output.summary field at all '
                           f'(keys: {sorted(out) or "none"}); whether GitHub exposes a job summary on a check run is '
                           f'not established by this answer')
    text = out.get('summary') or ''
    return text, f'check run {check.get("id")} for job {job_name!r} (status {check.get("status")}, ' \
                 f'conclusion {check.get("conclusion")}, summary {len(text)} chars)'


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--summary-file', default='')
    ap.add_argument('--repo', default=os.environ.get('REPO') or os.environ.get('GITHUB_REPOSITORY', ''))
    ap.add_argument('--run-id', default=os.environ.get('RUN_ID') or os.environ.get('GITHUB_RUN_ID', ''))
    ap.add_argument('--job', default='')
    ap.add_argument('--must-contain', action='append', default=[])
    ap.add_argument('--must-not-contain', action='append', default=[])
    ap.add_argument('--selftest', action='store_true')
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    # AN ASSERTION-LESS RUN IS NOT A PASS. Without this, a caller that forgot its --must-contain would get "every
    # assertion held" from an empty summary - green about nothing, which is the failure this whole change is against.
    if not args.must_contain:
        print('COULD-NOT-RUN: no --must-contain was given, so there is nothing to hold the summary to and this check '
              'reports no verdict')
        return 3

    if args.summary_file:
        try:
            with open(args.summary_file, encoding='utf-8', errors='replace') as fh:
                text = fh.read()
        except OSError as exc:
            print(f'COULD-NOT-RUN: the summary at {args.summary_file} could not be read ({exc}), so nothing was '
                  f'measured and this check reports no verdict')
            return 3
        where = args.summary_file
    else:
        if not (args.repo and args.run_id and args.job):
            print('COULD-NOT-RUN: no --summary-file and not enough of --repo/--run-id/--job to find one')
            return 3
        try:
            text, where = summary_from_api(args.repo, args.run_id, args.job, os.environ.get('GH_TOKEN', ''))
        except (RuntimeError, urllib.error.HTTPError, urllib.error.URLError, ValueError) as exc:
            print(f'COULD-NOT-RUN: the run\'s own record could not be read ({exc}). If this is the first run of this '
                  f'fixture, the useful question is whether GitHub exposes a job summary on the check run at all - '
                  f'the message above says what the API answered. Nothing is claimed about the summary either way')
            return 3

    print(f'read {len(text)} characters of summary from {where}')
    bad = 0
    for needle in args.must_contain:
        if needle in text:
            print(f'ok   the summary carries {needle!r}')
        else:
            print(f'FAIL the summary does not carry {needle!r}')
            bad += 1
    for needle in args.must_not_contain:
        if needle in text:
            print(f'FAIL the summary carries {needle!r}, which belongs to a step that did not fail')
            bad += 1
        else:
            print(f'ok   the summary does not carry {needle!r}')
    if bad:
        print('--- what the summary actually said, in full ---')
        print(text if text else '(nothing at all)')
        return 1
    print('every assertion held')
    return 0


def selftest():
    """The assertions, proved both ways on a summary shaped like the one the appender writes."""
    import tempfile

    carrying = ('## the steps that failed, in their own words\n\n'
                '### deliberate - outcome failure\n\n```\n'
                'FIXTURE-FAILED-STEP-WORDS the disc was not built in this fixture\n'
                'FIXTURE-FAILED-STEP-LAST-LINE this is the last line before the failure\n```\n')
    bad = 0

    def run(text, must, mustnot):
        with tempfile.NamedTemporaryFile('w', suffix='.md', delete=False) as fh:
            fh.write(text)
            path = fh.name
        try:
            argv = ['--summary-file', path] + sum((['--must-contain', m] for m in must), []) \
                + sum((['--must-not-contain', m] for m in mustnot), [])
            import io
            import contextlib
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                rc = main(argv)
            return rc, buf.getvalue()
        finally:
            os.unlink(path)

    rc, out = run(carrying, ['FIXTURE-FAILED-STEP-LAST-LINE', '### deliberate'], ['FIXTURE-PASSED-STEP-WORDS'])
    if rc == 0:
        print('ok   a summary that carries the failed step\'s tail passes')
    else:
        print(f'FAIL the carrying summary was refused: {out}')
        bad += 1

    rc, out = run('## the steps that failed, in their own words\n\n(nothing)\n',
                  ['FIXTURE-FAILED-STEP-LAST-LINE'], [])
    if rc == 1:
        print('ok   a summary that does not carry the tail fails the check')
    else:
        print(f'FAIL an empty summary passed: rc={rc} {out}')
        bad += 1

    rc, out = run(carrying + '\n```\nFIXTURE-PASSED-STEP-WORDS leaked\n```\n',
                  ['FIXTURE-FAILED-STEP-LAST-LINE'], ['FIXTURE-PASSED-STEP-WORDS'])
    if rc == 1:
        print('ok   a summary that also carries a passing step\'s words fails the check')
    else:
        print(f'FAIL a leak of a passing step\'s words passed: rc={rc} {out}')
        bad += 1

    import io
    import contextlib
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        rc = main(['--summary-file', '/nonexistent/summary.md', '--must-contain', 'x'])
    if rc == 3:
        print('ok   a summary that cannot be read exits 3 and reports no verdict')
    else:
        print(f'FAIL an unreadable summary returned {rc}')
        bad += 1

    rc, out = run(carrying, [], [])
    if rc == 3:
        print('ok   a call with no assertion to make exits 3 rather than reporting a pass')
    else:
        print(f'FAIL an assertion-less call returned {rc}')
        bad += 1

    print('self-test: ' + ('all cases behaved' if bad == 0 else f'{bad} case(s) misbehaved'))
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
