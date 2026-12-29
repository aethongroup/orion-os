#!/usr/bin/env python3
"""A MISSING INSTALL LOG NAMES WHY IT IS MISSING, BECAUSE "NO LOG" IS FOUR DIFFERENT FACTS.

Measured 2026-12-29, run 52514160900. The build job stopped at step 26 - the vendored shell two commits
behind orion-web's main - and every step after it was skipped, including "Install to a disk, boot the
installed system, prove the kernel rules". The keeper that exists to save the install step's own words ran
anyway, as it must, and printed:

    COULD-NOT-RUN: the install step wrote no install-logs/install-step.log, so its own words were not kept -
    the log is all that run has

Every word of that was true and it pointed at the wrong thing. The install step never ran; nothing about the
install was measured; the run's verdict was the gate above it. A reader following that sentence opens the
install code at 3am instead of the step that actually stopped the run.

So the keeper asks the install step's own outcome and says which of four facts this is: skipped (nothing was
measured, the step above is the verdict), failure (it ran, and its words were lost with the runner - a defect
in this keeper), success (it claims a pass it cannot show), or no outcome recorded at all (not known).

This check drives the keeper with each of those, through its real script in the workflow, and refuses a
workflow where the outcome is not passed in, where the install step has no id to read an outcome from, or
where the sentence collapses back into one sentence for all four.

Exit codes: 0 every case names its own cause, 1 one does not (named), 3 nothing was measured.
"""
import argparse
import copy
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "build-iso.yml")
KEEPER = "Keep the install step's own words, so a failed step can still be read"
INSTALL = "Install to a disk, boot the installed system, prove the kernel rules"
WANT = "${{ steps.installtest.outcome }}"

# what each case must say, and what no case may say
CASES = {
    "skipped": ("never ran", "skipped"),
    "failure": ("lost with the runner", None),
    "success": ("reported success", None),
    "": ("not known", None),
}

try:
    import yaml
except ImportError:
    print("COULD-NOT-RUN: PyYAML is not installed here, so the workflow was not read")
    sys.exit(3)


def step_named(doc, name):
    for job in ((doc or {}).get("jobs") or {}).values():
        for step in (job or {}).get("steps") or []:
            if (step.get("name") or "").strip() == name:
                return step
    return None


def problems(doc):
    out = []
    keeper = step_named(doc, KEEPER)
    install = step_named(doc, INSTALL)
    if keeper is None:
        return ["the build job has no step named %r, so the install step's words are kept by something this "
                "check cannot see" % KEEPER]
    if install is None:
        return ["there is no step named %r, so the keeper is guarding a step that is gone" % INSTALL]
    if (install.get("id") or "").strip() != "installtest":
        out.append("the install step has no `id: installtest`, so the keeper cannot read its outcome")
    env = keeper.get("env") or {}
    if str(env.get("INSTALL_OUTCOME") or "").strip() != WANT:
        out.append("the keeper does not pass the install step's own outcome in (INSTALL_OUTCOME is %r, not "
                   "%r), so every missing log reads as the same fact" % (env.get("INSTALL_OUTCOME"), WANT))
    body = str(keeper.get("run") or "")
    for word, why in (("skipped)", "it does not name a skipped install step"),
                      ("failure)", "it does not name a failed install step that lost its log"),
                      ("success)", "it does not name an install step that claims a pass with no log")):
        if word not in body:
            out.append("the keeper's case statement %s" % why)
    if "GITHUB_STEP_SUMMARY" not in body:
        out.append("the keeper does not put the sentence on the run page, where a person reads it")
    return out


def run_keeper(body, outcome, log_text=None):
    work = tempfile.mkdtemp()
    os.makedirs(os.path.join(work, "install-logs"), exist_ok=True)
    os.makedirs(os.path.join(work, "heartbeat"), exist_ok=True)
    if log_text is not None:
        with open(os.path.join(work, "install-logs", "install-step.log"), "w", encoding="utf-8") as fh:
            fh.write(log_text)
    summary = os.path.join(work, "summary")
    open(summary, "w").close()
    env = dict(os.environ, INSTALL_OUTCOME=outcome, GITHUB_STEP_SUMMARY=summary, RUNNER_TEMP=work)
    r = subprocess.run(["bash", "-c", body], cwd=work, env=env, capture_output=True, text=True)
    tail_path = os.path.join(work, "install-logs", "step-tail.txt")
    try:
        with open(tail_path, encoding="utf-8") as fh:
            tail = fh.read()
    except OSError:
        tail = ""
    return r, tail, open(summary, encoding="utf-8").read()


def behaviour_problems(doc):
    out = []
    keeper = step_named(doc, KEEPER)
    if keeper is None:
        return ["the keeper step is not in the workflow, so its behaviour could not be driven"]
    body = str(keeper.get("run") or "")
    for outcome, (must, also) in CASES.items():
        r, tail, summary = run_keeper(body, outcome)
        label = outcome or "no outcome recorded"
        if must not in tail:
            out.append("with the install step %r the keeper's file does not say %r: %r"
                       % (label, must, tail.strip()[:200]))
        if also and also not in tail:
            out.append("with the install step %r the keeper does not use the step's own word %r: %r"
                       % (label, also, tail.strip()[:200]))
        if must not in summary:
            out.append("with the install step %r the sentence did not reach the step summary" % label)
        if r.returncode != 0:
            out.append("with the install step %r the keeper exited %d: %s"
                       % (label, r.returncode, (r.stderr or "").strip()[:200]))
    r, tail, _ = run_keeper(body, "skipped", log_text="installer: writing to disk\nphase: 2 of 5\n")
    if "writing to disk" not in tail:
        out.append("with a log present the keeper did not keep its tail: %r" % (tail.strip()[:200],))
    if "COULD-NOT-RUN" in tail:
        out.append("with a log present the keeper still said COULD-NOT-RUN: %r" % (tail.strip()[:200],))
    return out


def selftest():
    with open(WORKFLOW, encoding="utf-8") as fh:
        doc = yaml.safe_load(fh)
    failures = ["workflow: %s" % p for p in problems(doc)]
    failures += ["behaviour: %s" % p for p in behaviour_problems(doc)]

    def mutated(fn):
        d = copy.deepcopy(doc)
        fn(d)
        return problems(d)

    def drop_env(d):
        step_named(d, KEEPER).pop("env", None)

    def drop_id(d):
        step_named(d, INSTALL).pop("id", None)

    def collapse_cases(d):
        step_named(d, KEEPER)["run"] = re.sub(r"case .*?esac", "true", step_named(d, KEEPER)["run"], flags=re.S)

    def drop_summary(d):
        step_named(d, KEEPER)["run"] = step_named(d, KEEPER)["run"].replace("GITHUB_STEP_SUMMARY", "NOTHING_HERE")

    for label, fn in (("no outcome passed in", drop_env),
                      ("an install step with no id", drop_id),
                      ("one sentence for every case", collapse_cases),
                      ("no sentence on the run page", drop_summary)):
        if not mutated(fn):
            failures.append("the check passed a workflow with %s" % label)

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: a missing install log names its own cause - a skipped install step says nothing was measured "
          "and points at the step above, a failed one says its words were lost with the runner, one that "
          "claims success says it proved nothing, and a run that recorded no outcome says so - and a log that "
          "exists is still kept")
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
    found = problems(doc) + behaviour_problems(doc)
    for line in found:
        print("FAIL: %s" % line, file=sys.stderr)
    if found:
        return 1
    print("PASS: a missing install log names why it is missing")
    return 0


if __name__ == "__main__":
    sys.exit(main())
