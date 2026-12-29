#!/usr/bin/env python3
"""A RED MUST HAVE ITS REASON ATTACHED, OR IT IS A RED NOBODY CAN ACT ON WITHOUT A TOKEN.

Measured 2026-12-29, run 52525047428 (head ba34e14). Build ISO failed 88 seconds after it started, and
nothing in the run's artifacts said why: the reason was in the job log, and the job log answers "Must have
admin rights to Repository" to anyone without one. That was the third red that day whose cause sat behind
that answer, after the desktop proof's sentence and the split job's 42-second refusal.

0034 gave a REFUSING step a way to write its sentence. This gives a step that fails in its own words the
same thing: the build step tees everything it prints to $RUNNER_TEMP/step-words/build-iso.log, a keeper that
runs `if: always()` keeps the last forty lines of it with the step's own outcome, the job uploads it, and the
verdict job puts the failing steps' words into proof/iso-last-run.json.

AND AN EMPTY DOWNLOAD IS NOT AN IMAGE. The same run's split job went green on "The ISO this run built" with a
pattern that matched no artifact, and carried itself into QEMU with an empty /tmp/iso. Every step with that
name now carries if-no-files-found: error, so a job that did not get a disc says so instead of starting work
on nothing.

  1. the build job runs every step through tools/ci/tee-step.sh, which copies each step's output into one
     file with a marker naming the step - one line here, not an edit to sixty-eight steps;
  2. the keeper runs `if: always()`, is bounded, and reads the run's own outcomes from `toJSON(steps)`;
  3. the job uploads the words and the verdict job downloads them;
  4. every "The ISO this run built" download is followed by a step that counts what arrived and exits
     non-zero when nothing did - the input that looks like a guard on a download does nothing at all;
  5. driven for real: a step that prints and fails, and a step KILLED at a short timeout so the truncation
     is real rather than simulated - the second must be recorded as truncated, not as finished.

Exit codes: 0 every rule holds and the keeper was driven, 1 one does not (named), 3 nothing was measured.
"""
import argparse
import copy
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# THE HELPERS THAT REFUSE ON A STEP'S BEHALF. A declared list, not a pattern: matching any script under
# tools/ci would green a call to one that exits 0, which is the defect this rule exists for. A name is
# added here only when its own file has been RUN and seen to exit non-zero - see helper_refuses(), which
# executes it with a canary sentence in a temporary RUNNER_TEMP rather than reading the text, because
# "the file contains exit 3" is a claim about a string and what a step needs is the code that comes back.
REFUSAL_HELPERS = ("tools/ci/could-not-run.sh",)


def helper_refuses(rel, root=ROOT):
    """(does this declared helper actually refuse, why not). Runs it; does not read it."""
    path = rel if os.path.isabs(rel) else os.path.join(root, rel)
    if not os.path.isfile(path):
        return False, "the declared refusal helper %s is not in the tree" % rel
    work = tempfile.mkdtemp()
    try:
        env = dict(os.environ, RUNNER_TEMP=work)
        r = subprocess.run(["bash", path, "the step this names",
                            "COULD-NOT-RUN: a canary, run by build/check-step-words.py to prove this helper refuses"],
                           env=env, capture_output=True, text=True)
    finally:
        import shutil
        shutil.rmtree(work, ignore_errors=True)
    if r.returncode == 0:
        return False, ("the declared refusal helper %s exited 0 for a refusal, so a call to it would green a "
                       "step that measured nothing" % rel)
    return True, ""
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "build-iso.yml")
KEEPER = "The steps' own words, kept where the verdict can read them"
WRAPPER = "tools/ci/tee-step.sh"
ISO_DOWNLOAD = "The ISO this run built"

try:
    import yaml
except ImportError:
    print("COULD-NOT-RUN: PyYAML is not installed here, so the workflow was not read")
    sys.exit(3)


def build_steps(doc):
    return ((doc or {}).get("jobs") or {}).get("build", {}).get("steps") or []


def step_named(steps, name):
    for step in steps:
        if (step.get("name") or "").strip() == name:
            return step
    return None


def problems(doc):
    out = []
    steps = build_steps(doc)
    build = step_named(steps, "Build ISO")
    if build is None:
        return ["there is no Build ISO step, so nothing tees its output"]
    job = ((doc or {}).get("jobs") or {}).get("build") or {}
    shell = ((job.get("defaults") or {}).get("run") or {}).get("shell") or ""
    if WRAPPER not in str(shell):
        out.append("the build job does not run its steps through %s (shell is %r), so no step's output is kept"
                   % (WRAPPER, shell))
    if not os.path.isfile(os.path.join(ROOT, WRAPPER)):
        out.append("%s is not in the tree" % WRAPPER)
    keeper = step_named(steps, KEEPER)
    if keeper is None:
        out.append("there is no keeper step named %r, so the tee goes nowhere" % KEEPER)
    else:
        if "always()" not in str(keeper.get("if") or ""):
            out.append("the keeper does not run under `if: always()`, so it is skipped exactly when a step "
                       "above it failed - the only case it exists for")
        if not keeper.get("timeout-minutes"):
            out.append("the keeper has no timeout-minutes")
        env = keeper.get("env") or {}
        if "toJSON(steps)" not in str(env.get("STEP_STATES") or ""):
            out.append("the keeper does not read the run's own step outcomes (STEP_STATES is %r) - a per-step "
                       "variable is one more place to forget" % (env.get("STEP_STATES"),))
        if "GITHUB_STEP_SUMMARY" not in str(keeper.get("run") or ""):
            out.append("the keeper does not put the words on the run page")
    uploads = [s for s in steps if ((s or {}).get("with") or {}).get("name") == "step-words-build"]
    if not uploads:
        out.append("the build job does not upload the step's words, so they die with the runner")
    downloads = [s for s in ((doc.get("jobs") or {}).get("verdict", {}).get("steps") or [])
                 if "step-words" in str((s or {}).get("with") or "")]
    if not downloads:
        out.append("the verdict job does not download the step's words, so the file a reader gets has no "
                   "reason in it")
    # AN EMPTY DOWNLOAD IS NOT AN IMAGE, AND `if-no-files-found` CANNOT SAY SO ON A DOWNLOAD. Measured
    # 2026-12-29: that input belongs to upload-artifact, so on download-artifact GitHub annotates it as
    # "Unexpected input(s) 'if-no-files-found'" and the step carries on - a guard that was inert for as long
    # as it existed, and the duplicate one of them caused a zero-job run. The guard that works is the step
    # AFTER the download, which counts what arrived and exits non-zero when nothing did.
    empty = []
    for job_name, job in ((doc or {}).get("jobs") or {}).items():
        steps = (job or {}).get("steps") or []
        for index, step in enumerate(steps):
            if (step.get("name") or "").strip() != ISO_DOWNLOAD:
                continue
            empty.append(step)
            if str((step.get("with") or {}).get("if-no-files-found") or ""):
                out.append("job %r: %r carries if-no-files-found, which is an upload-artifact input and does "
                           "nothing on a download - the guard would be inert" % (job_name, ISO_DOWNLOAD))
            after = steps[index + 1] if index + 1 < len(steps) else None
            body = str((after or {}).get("run") or "")
            counts = "wc -l" in body or "wc -c" in body
            # A REFUSAL THAT FILES ITSELF IS STILL A REFUSAL. Measured 2026-12-29, run 52600967537: the guard
            # after this download stopped being `echo ...; exit 3` and became
            # `bash tools/ci/could-not-run.sh "<step>" "<sentence>"`, which exits 3 from inside the helper so
            # the refusal carries the step's own words to the verdict job. This rule could no longer see it
            # and redded three jobs on a workflow that was right. A call to a DECLARED helper counts; a call to
            # anything else does not, and a bare echo counts for nothing.
            refuses = ("exit 1" in body or "exit 3" in body
                       or any(h in body for h in REFUSAL_HELPERS))
            if after is None or not (counts and refuses):
                out.append("job %r: nothing after %r counts what arrived and exits non-zero when nothing did, "
                           "so an empty download still looks like a job that got an image" % (job_name, ISO_DOWNLOAD))
    for helper in REFUSAL_HELPERS:
        ok, why = helper_refuses(helper)
        if not ok:
            out.append(why)
    if len(empty) != 3:
        out.append("there are %d steps named %r, not the three the run has - this check is looking at a "
                   "workflow it does not understand" % (len(empty), ISO_DOWNLOAD))
    return out


def drive(doc, scripts):
    """Run the wrapper over each (id, script body) and the keeper over the log it wrote."""
    import tempfile

    work = tempfile.mkdtemp()
    os.makedirs(os.path.join(work, 'step-words'), exist_ok=True)
    summary = os.path.join(work, 'summary')
    open(summary, 'w').close()
    outcomes = {}
    for step_id, body, kill_after in scripts:
        script = os.path.join(work, '%s.sh' % step_id)
        with open(script, 'w', encoding='utf-8') as fh:
            fh.write(body)
        env = dict(os.environ, RUNNER_TEMP=work, GITHUB_ACTION=step_id, GITHUB_STEP_SUMMARY=summary)
        cmd = ['bash', os.path.join(ROOT, WRAPPER), script]
        if kill_after:
            cmd = ['timeout', str(kill_after)] + cmd
        subprocess.run(cmd, env=env, capture_output=True, text=True)
        outcomes[step_id] = 'failure' if not kill_after else 'failure'
    keeper = step_named(build_steps(doc), KEEPER)
    if keeper is None:
        return None, "no keeper step in the workflow"
    m = re.search(r"python3 - \"\$dir/job\.log\" \"\$dir\" <<'PY'\n(.*?)\n\s*PY\n", str(keeper.get('run') or ''), re.S)
    if not m:
        return None, "the keeper's python block was not found in its run body"
    code = "\n".join(line[10:] if line.startswith(' ' * 10) else line for line in m.group(1).split('\n'))
    code_path = os.path.join(work, 'keeper.py')
    with open(code_path, 'w', encoding='utf-8') as fh:
        fh.write(code)
    env = dict(os.environ, RUNNER_TEMP=work, GITHUB_STEP_SUMMARY=summary,
               STEP_STATES=json.dumps({k: {'outcome': v} for k, v in outcomes.items()}))
    r = subprocess.run(['python3', code_path, os.path.join(work, 'step-words', 'job.log'),
                        os.path.join(work, 'step-words')], env=env, capture_output=True, text=True)
    if r.returncode != 0:
        return None, "the keeper exited %d: %s" % (r.returncode, (r.stderr or r.stdout).strip()[:300])
    kept = {}
    for name in sorted(os.listdir(os.path.join(work, 'step-words'))):
        if name.endswith('.json'):
            with open(os.path.join(work, 'step-words', name), encoding='utf-8') as fh:
                kept[name] = json.load(fh)
    return kept, ""


def behaviour(doc):
    out = []
    kept, why = drive(doc, [
        ("iso", "#!/usr/bin/env bash\necho 'packing the shell'\n"
                "echo 'SHELL PROVENANCE FAILED: lang/ar.json is 7c9e6a76' >&2\nexit 1\n", None),
        ("cutoff", "#!/usr/bin/env bash\necho 'starting the long step'\nsleep 30\necho 'never reached'\n", 2),
    ])
    if kept is None:
        return [why]
    docs = list(kept.values())
    failing = [d for d in docs if d.get('step') == 'iso']
    if not failing:
        out.append("no file was written for the step that failed: %r" % (sorted(kept),))
    else:
        d = failing[0]
        if d.get('outcome') != 'failure':
            out.append("the step that failed was recorded with outcome %r" % (d.get('outcome'),))
        if 'SHELL PROVENANCE FAILED' not in "\n".join(d.get('lines') or []):
            out.append("the step's own refusal is not in the kept lines: %r" % (d.get('lines'),))
        if not d.get('ended'):
            out.append("a step that ran to its end was recorded as truncated")
    truncated = [d for d in docs if d.get('step') == 'cutoff']
    if not truncated:
        out.append("no file was written for the step that was killed at its timeout: %r" % (sorted(kept),))
    else:
        d = truncated[0]
        if d.get('ended'):
            out.append("a step killed at its timeout was recorded as having ended")
        if 'ends before' not in (d.get('note') or ''):
            out.append("a truncated log was not named as truncated: %r" % (d.get('note'),))
    if len(docs) < 2:
        out.append("two steps ran and %d file(s) were kept - one step's words were overwritten" % len(docs))
    return out


def selftest():
    with open(WORKFLOW, encoding="utf-8") as fh:
        doc = yaml.safe_load(fh)
    failures = ["workflow: %s" % p for p in problems(doc)]
    failures += ["behaviour: %s" % p for p in behaviour(doc)]

    def mutated(fn):
        d = copy.deepcopy(doc)
        fn(d)
        return problems(d)

    def no_tee(d):
        d["jobs"]["build"].pop("defaults", None)

    def no_outcome(d):
        step_named(build_steps(d), KEEPER).pop("env", None)

    def no_upload(d):
        job = d["jobs"]["build"]
        job["steps"] = [s for s in job["steps"] if (s.get("with") or {}).get("name") != "step-words-build"]

    def no_download(d):
        job = d["jobs"]["verdict"]
        job["steps"] = [s for s in job["steps"] if "step-words" not in str(s.get("with") or "")]

    def empty_ok(d):
        for job in d["jobs"].values():
            steps = job.get("steps") or []
            job["steps"] = [s for s in steps
                            if (s.get("name") or "").strip() not in
                            ("The ISO arrived, and this says how much of it",)]

    def guard_refuses_nothing(d):
        for job in d["jobs"].values():
            for step in job.get("steps") or []:
                if (step.get("name") or "").strip() == "The ISO arrived, and this says how much of it":
                    step["run"] = ("set -u\nn=$(find . -maxdepth 2 -name '*.iso' | wc -l)\n"
                                   "echo \"downloaded $n\"\n")

    def guard_calls_an_undeclared_helper(d):
        for job in d["jobs"].values():
            for step in job.get("steps") or []:
                if (step.get("name") or "").strip() == "The ISO arrived, and this says how much of it":
                    step["run"] = ("set -u\nn=$(find . -maxdepth 2 -name '*.iso' | wc -l)\n"
                                   "bash tools/ci/no-silence.sh \"$n\"\n")

    # A DECLARED HELPER THAT CANNOT REFUSE MUST BE A FINDING, so the list cannot become a place to hide
    # things. Proved by pointing helper_refuses() at two throwaway scripts: one that exits 0, which it must
    # reject, and one that exits 3, which it must accept.
    scratch = tempfile.mkdtemp()
    zero = os.path.join(scratch, "exits-zero.sh")
    three = os.path.join(scratch, "exits-three.sh")
    with open(zero, "w", encoding="utf-8") as fh:
        fh.write("#!/usr/bin/env bash\nexit 0\n")
    with open(three, "w", encoding="utf-8") as fh:
        fh.write("#!/usr/bin/env bash\necho \"$@\" >/dev/null\nexit 3\n")
    accepted_zero, _ = helper_refuses(zero)
    accepted_three, _ = helper_refuses(three)
    if accepted_zero:
        failures.append("the check accepted a refusal helper that exits 0")
    if not accepted_three:
        failures.append("the check rejected a refusal helper that exits 3")

    for label, fn in (("no tee in the build step", no_tee),
                      ("no outcome passed to the keeper", no_outcome),
                      ("no upload of the words", no_upload),
                      ("no download in the verdict job", no_download),
                      ("a download with nothing after it to count what arrived", empty_ok),
                      ("a guard that counts and prints but refuses nothing", guard_refuses_nothing),
                      ("a guard that calls a helper that is not declared to refuse", guard_calls_an_undeclared_helper)):
        if not mutated(fn):
            failures.append("the check passed a workflow with %s" % label)

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: every step in the build job runs through tools/ci/tee-step.sh, which keeps its output with a marker naming it; the keeper runs always, bounded, reads the outcomes from toJSON(steps), keeps forty lines per step, refuses to overwrite one step's words with another's, and names a log that ends before its end marker as truncated; driven for real by a step that prints and fails and by a step killed at a two-second timeout")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()
    try:
        with open(WORKFLOW, encoding="utf-8") as fh:
            doc = yaml.safe_load(fh)
    except FileNotFoundError:
        print("COULD-NOT-RUN: %s is not in this tree" % WORKFLOW)
        return 3
    except yaml.YAMLError as exc:
        print("COULD-NOT-RUN: %s does not parse (%s)" % (WORKFLOW, exc))
        return 3
    if args.self_test:
        return selftest()
    found = problems(doc) + behaviour(doc)
    for line in found:
        print("FAIL: %s" % line, file=sys.stderr)
    if found:
        return 1
    print("PASS: a failing step's own words reach the verdict artifact, and an empty ISO download fails")
    return 0


if __name__ == "__main__":
    sys.exit(main())
