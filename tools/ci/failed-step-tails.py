#!/usr/bin/env python3
"""Put the words of the steps that failed where anyone who can see the run can read them.

WHY THIS EXISTS. tools/ci/tee-step.sh already copies every step's output into $RUNNER_TEMP/step-words/job.log, and
the keeper step turns that into forty lines per step inside the verdict ARTIFACT. Measured 2026-12-30: that is the
surface that was unreadable all night, so a failed run's cause still needed a third party to fetch an artifact. The
job summary is the one place a run can be read by anyone who can see the run at all, and until now it carried the
step ids and their exit codes and nothing a person could act on.

WHAT IT WRITES. One fenced block per FAILED step, carrying that step's last N non-empty lines, appended to
$GITHUB_STEP_SUMMARY. Passing and skipped steps are left out on purpose: the summary is for the run that went wrong,
and a summary that lists everything is a summary nobody reads. The marker list and the artifact stay as they are -
this adds a readable surface, it does not move the evidence.

HOW IT DECIDES WHICH STEPS FAILED. The markers tee-step.sh writes are the record of the run's own progress:
  == step <id> (<started>) ==
  == step <id> ended <exit> at <finished> ==
A step counts as failed when its end marker's exit is non-zero, or when the step's own outcome in STEP_STATES
({{ toJSON(steps) }}) is failure or cancelled. A step whose marker never ends is reported as "no end marker", because
that is a different fact from a step that failed and it is the fact the runner's own kill leaves behind.

Usage:
  failed-step-tails.py [--log PATH] [--summary PATH] [--lines N] [--selftest]

Exit: 0 the blocks were written or there was nothing to write, 3 the log could not be read (a summary that says
nothing about a run it could not read is worse than no summary), 1 the summary could not be written.
"""
import argparse
import json
import os
import re
import sys

BEGIN = re.compile(r'^== step (\S+) \(([^)]*)\) ==$')
ENDED = re.compile(r'^== step (\S+) ended (-?\d+) at')

FAILED_OUTCOMES = {'failure', 'cancelled'}


def segments(text):
    """The job log split into steps, in the order they ran."""
    out = []
    for line in text.splitlines():
        m = BEGIN.match(line)
        if m:
            out.append({'id': m.group(1), 'started': m.group(2), 'ended': None, 'lines': []})
            continue
        e = ENDED.match(line)
        if e and out:
            out[-1]['ended'] = int(e.group(2))
            continue
        if out:
            out[-1]['lines'].append(line)
    return out


def failed(seg, states):
    """Whether this step failed, and why - the reason travels with the block."""
    state = states.get(seg['id']) or {}
    outcome = state.get('outcome')
    if outcome in FAILED_OUTCOMES:
        return f'outcome {outcome}'
    if seg['ended'] is None:
        return 'no end marker - the log stops inside this step'
    if seg['ended'] != 0 and outcome != 'skipped':
        return f'exit {seg["ended"]}'
    return None


def render(segs, states, keep, own=''):
    blocks = []
    for pos, seg in enumerate(segs):
        # THIS STEP'S OWN MARKER IS NOT A FAILURE - AND NOTHING ELSE IS SKIPPED. The job's shell template writes a
        # begin marker before every run step, including this one, so when this reads the log the last thing in it is
        # its own begin marker with no end yet; read naively, every run would carry "no end marker" for the step that
        # writes the summary, inventing a failure on a green run. The skip is therefore as narrow as the fact allows:
        # the LAST segment only, and only when its id is this step's own id (GITHUB_ACTION, the same source the
        # markers are written from). A failed step anywhere earlier in the log is reported whatever its id, so an id
        # collision cannot hide one - a skip that is too wide would be the same defect as a guard that passes
        # everything.
        if own and seg['id'] == own and pos == len(segs) - 1:
            continue
        why = failed(seg, states)
        if not why:
            continue
        tail = [l for l in seg['lines'] if l.strip()][-keep:]
        head = f'### {seg["id"]} - {why}'
        if not tail:
            blocks.append(f'{head}\n\n_nothing was printed by this step before it ended_\n')
            continue
        body = '\n'.join(tail)
        blocks.append(f'{head}\n\n```\n{body}\n```\n')
    return blocks


def main(argv=None):
    ap = argparse.ArgumentParser(add_help=True)
    ap.add_argument('--log', default=os.path.join(os.environ.get('RUNNER_TEMP', '/tmp'), 'step-words', 'job.log'))
    ap.add_argument('--summary', default=os.environ.get('GITHUB_STEP_SUMMARY') or '')
    ap.add_argument('--lines', type=int, default=200)
    ap.add_argument('--selftest', action='store_true')
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    try:
        states = json.loads(os.environ.get('STEP_STATES') or '{}')
    except ValueError:
        states = {}

    try:
        with open(args.log, encoding='utf-8', errors='replace') as fh:
            text = fh.read()
    except OSError as exc:
        # A LOG THAT CANNOT BE READ IS NOT A VERDICT, BUT IT IS ALSO NOT A NEW RED. If the run has no failed step in
        # STEP_STATES then there is nothing this step was going to add, and turning a green run red over a surface
        # that only repeats the verdict would be this file reddening a correct commit. If a step did fail, the words
        # are the whole reason this exists and its absence is reported as a could-not-run.
        if any((v or {}).get('outcome') in FAILED_OUTCOMES for v in states.values()):
            print(f'COULD-NOT-RUN: the step-words log could not be read ({exc}), so the failed step\'s words did '
                  f'not reach the summary - the artifact keeper above is unaffected and the run page says nothing '
                  f'about why this run failed')
            return 3
        print(f'no step-words log could be read ({exc}) and no step in STEP_STATES failed, so there is nothing for '
              f'this step to add to the summary')
        return 0

    blocks = render(segments(text), states, args.lines, own=os.environ.get('GITHUB_ACTION', ''))
    if not blocks:
        print('every step that has an end marker ended 0, so there is no failed step to put on the summary')
        return 0

    if not args.summary:
        print(f'COULD-NOT-RUN: GITHUB_STEP_SUMMARY is not set, so the {len(blocks)} failed step(s) this run has '
              f'could not be written anywhere a reader without a token can reach')
        return 3

    try:
        with open(args.summary, 'a', encoding='utf-8') as fh:
            fh.write('## the steps that failed, in their own words\n\n')
            fh.write('\n'.join(blocks))
            fh.write('\n')
    except OSError as exc:
        print(f'FAIL: the summary could not be written ({exc}), so the failed step\'s words are only in the artifact')
        return 1

    print(f'wrote {len(blocks)} failed step(s) to the job summary, each with up to {args.lines} of its own lines')
    return 0


def selftest():
    """The parser and the selection rule, proved on a log shaped like the one tee-step.sh writes."""
    bad = 0
    log = (
        '== step checkout (00:00:01Z) ==\n'
        'cloning\n'
        '== step checkout ended 0 at 00:00:02Z ==\n'
        '== step build (00:00:03Z) ==\n'
        'line one\n'
        '\n'
        'line two\n'
        'ERROR: the disc was not built\n'
        '== step build ended 1 at 00:00:09Z ==\n'
        '== step keeper (00:00:10Z) ==\n'
        'kept\n'
        '== step keeper ended 0 at 00:00:11Z ==\n'
    )
    segs = segments(log)
    states = {'build': {'outcome': 'failure'}, 'checkout': {'outcome': 'success'}, 'keeper': {'outcome': 'success'}}
    blocks = render(segs, states, 200)
    if len(blocks) == 1 and blocks[0].startswith('### build'):
        print('ok   only the failed step is written, not the two that passed')
    else:
        print(f'FAIL {len(blocks)} block(s) rendered, wanted 1 starting "### build": {blocks}')
        bad += 1
    if blocks and 'ERROR: the disc was not built' in blocks[0] and 'line one' in blocks[0]:
        print('ok   the block carries the step\'s own lines')
    else:
        print(f'FAIL the block did not carry the step\'s lines: {blocks}')
        bad += 1
    if blocks and 'outcome failure' in blocks[0]:
        print('ok   the block says why the step is there')
    else:
        print(f'FAIL the block did not say why: {blocks}')
        bad += 1

    # With no STEP_STATES the end marker's exit code is the only evidence, and it is enough.
    no_states = render(segs, {}, 200)
    if len(no_states) == 1 and 'exit 1' in no_states[0]:
        print('ok   without STEP_STATES the end marker\'s exit code names the failure')
    else:
        print(f'FAIL the exit code did not name the failure: {no_states}')
        bad += 1

    # A step the log stops inside is a different fact from a step that failed, and it must still be named.
    truncated = segments('== step cut (00:00:12Z) ==\nhalf a line\n')
    cut = render(truncated, {}, 200)
    if len(cut) == 1 and 'no end marker' in cut[0]:
        print('ok   a step with no end marker is reported as that, not as a failure with an exit code')
    else:
        print(f'FAIL a truncated step was not reported as truncated: {cut}')
        bad += 1

    # A step whose outcome says cancelled is written even if its exit code reads 0.
    cancelled = render(segments('== step x (00:00:01Z) ==\nstopped\n== step x ended 0 at 00:00:02Z ==\n'),
                       {'x': {'outcome': 'cancelled'}}, 200)
    if len(cancelled) == 1 and 'cancelled' in cancelled[0]:
        print('ok   a cancelled step is written even with exit 0')
    else:
        print(f'FAIL a cancelled step was dropped: {cancelled}')
        bad += 1

    # A step that succeeded is never written, whatever its lines say.
    quiet = render(segments('== step green (00:00:01Z) ==\nERROR: this line is noise in a step that passed\n'
                            '== step green ended 0 at 00:00:02Z ==\n'), {'green': {'outcome': 'success'}}, 200)
    if quiet == []:
        print('ok   a step that passed is not written even when its output says ERROR')
    else:
        print(f'FAIL a passing step was written: {quiet}')
        bad += 1

    # The line bound is a bound, and it keeps the END of the step, which is where a failure says why.
    many = ('== step noisy (00:00:01Z) ==\n' + ''.join(f'l{i}\n' for i in range(1, 301))
            + '== step noisy ended 1 at 00:00:02Z ==\n')
    bounded = render(segments(many), {}, 200)[0]
    kept = bounded.split('```')[1].strip().splitlines()
    if len(kept) == 200 and kept[0] == 'l101' and kept[-1] == 'l300':
        print('ok   the bound keeps exactly the last N lines and drops the start')
    else:
        print(f'FAIL the bound kept {len(kept)} lines, first {kept[:1]}, last {kept[-1:]}')
        bad += 1

    # An empty step that failed still gets a block, so its absence cannot read as "it passed".
    empty = render(segments('== step silent (00:00:01Z) ==\n== step silent ended 1 at 00:00:02Z ==\n'), {}, 200)
    if len(empty) == 1 and 'nothing was printed' in empty[0]:
        print('ok   a step that failed without printing is named as such')
    else:
        print(f'FAIL a silent failing step was dropped: {empty}')
        bad += 1

    # The step that writes the summary is in the log too, with a begin marker and no end yet: it must never be
    # reported as a failure of its own run.
    own_log = ('== step build (00:00:01Z) ==\nERROR: the disc was not built\n== step build ended 1 at 00:00:09Z ==\n'
               '== step summarywriter (00:00:10Z) ==\n')
    own_blocks = render(segments(own_log), {}, 200, own='summarywriter')
    if len(own_blocks) == 1 and own_blocks[0].startswith('### build'):
        print('ok   the step that writes the summary does not report itself as a failure')
    else:
        print(f'FAIL the writer reported itself: {own_blocks}')
        bad += 1

    # An EARLIER segment that happens to share this step's id is still a real step's words and must be reported: the
    # skip is the trailing segment only, so an id collision cannot hide a failure.
    collide = ('== step summarywriter (00:00:01Z) ==\nERROR: a real step, same id\n'
               '== step summarywriter ended 1 at 00:00:09Z ==\n'
               '== step summarywriter (00:00:10Z) ==\n')
    collided = render(segments(collide), {}, 200, own='summarywriter')
    if len(collided) == 1 and 'a real step, same id' in collided[0]:
        print('ok   an earlier failed segment with the writer\'s own id is still reported')
    else:
        print(f'FAIL an id collision hid a real failed step: {collided}')
        bad += 1

    # ...and the same log WITHOUT its own id in the environment still names the truncated step, so the skip is not
    # a blanket silence over the last segment.
    unowned = render(segments(own_log), {}, 200, own='')
    if len(unowned) == 2:
        print('ok   without an id to match, a trailing begin-marker-only segment is still named as truncated')
    else:
        print(f'FAIL the truncated trailing segment was dropped without an id to match: {unowned}')
        bad += 1

    print('self-test: ' + ('all cases behaved' if bad == 0 else f'{bad} case(s) misbehaved'))
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
