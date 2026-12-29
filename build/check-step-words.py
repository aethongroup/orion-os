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

  1. the build step tees its own output to a file, first thing, before anything can fail;
  2. the keeper runs `if: always()`, is bounded, and passes the step's own outcome in;
  3. the job uploads the words and the verdict job downloads them;
  4. every "The ISO this run built" download is followed by a step that counts what arrived and exits
     non-zero when nothing did - the input that looks like a guard on a download does nothing at all;
  5. driven for real: a planted log through the keeper's own script, for a failing and a passing step.

Exit codes: 0 every rule holds and the keeper was driven, 1 one does not (named), 3 nothing was measured.
"""
import argparse
import copy
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "build-iso.yml")
KEEPER = "The build step's own words, kept where the verdict can read them"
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
    body = str(build.get("run") or "")
    if "tee -a" not in body or "step-words/build-iso.log" not in body:
        out.append("Build ISO does not tee its own output to step-words/build-iso.log, so its failure has no "
                   "reason attached")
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
        if str(env.get("BUILD_OUTCOME") or "").strip() != "${{ steps.iso.outcome }}":
            out.append("the keeper does not pass the build step's own outcome in (BUILD_OUTCOME is %r)"
                       % (env.get("BUILD_OUTCOME"),))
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
            refuses = "exit 1" in body or "exit 3" in body
            if after is None or not (counts and refuses):
                out.append("job %r: nothing after %r counts what arrived and exits non-zero when nothing did, "
                           "so an empty download still looks like a job that got an image" % (job_name, ISO_DOWNLOAD))
    if len(empty) != 3:
        out.append("there are %d steps named %r, not the three the run has - this check is looking at a "
                   "workflow it does not understand" % (len(empty), ISO_DOWNLOAD))
    return out


def drive_keeper(doc, outcome, log_text):
    keeper = step_named(build_steps(doc), KEEPER)
    if keeper is None:
        return None, "no keeper to drive"
    work = tempfile.mkdtemp()
    os.makedirs(os.path.join(work, "step-words"), exist_ok=True)
    if log_text is not None:
        with open(os.path.join(work, "step-words", "build-iso.log"), "w", encoding="utf-8") as fh:
            fh.write(log_text)
    summary = os.path.join(work, "summary")
    open(summary, "w").close()
    env = dict(os.environ, BUILD_OUTCOME=outcome, GITHUB_STEP_SUMMARY=summary, RUNNER_TEMP=work)
    r = subprocess.run(["bash", "-c", str(keeper.get("run") or "")], cwd=work, env=env,
                       capture_output=True, text=True)
    path = os.path.join(work, "step-words", "build-iso.json")
    try:
        with open(path, encoding="utf-8") as fh:
            got = json.load(fh)
    except (OSError, ValueError):
        return None, "the keeper wrote no readable step-words/build-iso.json (exit %d): %s" % (
            r.returncode, (r.stderr or r.stdout or "").strip()[:300])
    return got, ""


def behaviour(doc):
    out = []
    log = "\n".join("build line %d" % i for i in range(1, 60)) + "\nthe refusal: mkisofs exited 1\n"
    got, why = drive_keeper(doc, "failure", log)
    if got is None:
        return [why]
    if got.get("outcome") != "failure":
        out.append("the keeper did not record the step's own outcome: %r" % (got.get("outcome"),))
    if "mkisofs exited 1" not in "\n".join(got.get("lines") or []):
        out.append("the keeper did not keep the step's last lines: %r" % (got.get("lines")[-2:],))
    if len(got.get("lines") or []) > 40:
        out.append("the keeper kept %d lines, more than the forty it promises" % len(got.get("lines")))
    got2, why = drive_keeper(doc, "success", log)
    if got2 is None:
        out.append(why)
    elif got2.get("outcome") != "success":
        out.append("the keeper recorded %r for a passing step" % (got2.get("outcome"),))
    got3, why = drive_keeper(doc, "failure", None)
    if got3 is None:
        out.append("with no log at all the keeper wrote nothing: %s" % why)
    elif "no log" not in json.dumps(got3).lower():
        out.append("with no log at all the keeper did not say so: %r" % (got3,))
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
        s = step_named(build_steps(d), "Build ISO")
        s["run"] = s["run"].replace('exec > >(tee -a "$RUNNER_TEMP/step-words/build-iso.log") 2>&1', "")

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

    for label, fn in (("no tee in the build step", no_tee),
                      ("no outcome passed to the keeper", no_outcome),
                      ("no upload of the words", no_upload),
                      ("no download in the verdict job", no_download),
                      ("a download with nothing after it to count what arrived", empty_ok)):
        if not mutated(fn):
            failures.append("the check passed a workflow with %s" % label)

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: the build step tees its own output, the keeper runs always, bounded, with the step's own "
          "outcome, keeps forty lines and says so when there is no log; the job uploads the words and the "
          "verdict downloads them; and every step named 'The ISO this run built' refuses an empty download")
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
