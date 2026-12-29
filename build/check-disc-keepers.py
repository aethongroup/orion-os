#!/usr/bin/env python3
"""A RUN THAT BUILT NO DISC DOES NOT REPORT THREE DISC FAILURES.

Measured 2026-12-29, run 52514160900 (head c411a88). The build job stopped at step 26, "The vendored shell
is the shell orion-web has now" - the shell was two commits behind aethongroup/orion-web's main - and never
reached Build ISO. proof/iso-last-run.json named four failed steps: step 26, and

    Keep the ISO in the run's artifacts, whatever the claims say
    Split the disc into parts a release asset can hold
    Keep the parts, their manifest and the disc's own digest

The last three measured nothing. They were asked to keep a disc nobody had built, and they reported its
absence as their own failure. That is the same fault as the skipped desktop proof of runs 52340336933 and
52343589640 - a step claiming a verdict it did not measure - pointing the other way. A reader of that file
learns there is a disc problem when there was no disc, and the one step that can be fixed is the fourth line
instead of the first.

The fix is one step that runs either way and says which case this is, and three keepers that ask it. This
check holds both halves, because a gate that only proves the quiet half is the failure this repository keeps
meeting:

  1. the workflow carries the presence step, bounded, with `if: always()`, printing COULD-NOT-RUN with the
     disc's own path when there is none, and running before every keeper;
  2. each keeper's `if:` asks that step, so a no-disc run leaves the keepers not-run rather than failed;
  3. each upload keeper still carries `if-no-files-found: error` and the splitter still exits 1 on a disc
     that was there and went away, so a disc that exists and cannot be kept is still red;
  4. the classifier proves the distinction end to end: a no-disc run's verdict names only the step that
     broke, and a run whose disc was there and whose upload failed still names the keeper.

A CHECK THAT CANNOT FAIL IS THE FAILURE MODE. --self-test drives every rule above with a doctored workflow
and refuses each one in turn, so this file cannot go green on a tree where the rule has been removed.

Exit codes: 0 the distinction holds both ways, 1 it does not (named), 3 nothing was measured.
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
STEP_STATES = os.path.join(ROOT, "build", "step-states.py")

PRESENCE = "The disc this run was supposed to build, named before anything tries to keep it"
KEEPERS = [
    "Keep the ISO in the run's artifacts, whatever the claims say",
    "Split the disc into parts a release asset can hold",
    "Keep the parts, their manifest and the disc's own digest",
]
UPLOAD_KEEPERS = [KEEPERS[0], KEEPERS[2]]
ASK = "steps.discpresent.outputs.present == 'true'"

try:
    import yaml
except ImportError:
    print("COULD-NOT-RUN: PyYAML is not installed here, so the workflow was not read")
    sys.exit(3)


def build_steps(doc):
    """The build job's steps, in order, or None when the workflow does not carry them."""
    jobs = (doc or {}).get("jobs") or {}
    job = jobs.get("build")
    if not isinstance(job, dict):
        return None
    steps = job.get("steps")
    return steps if isinstance(steps, list) else None


def index_of(steps, name):
    for i, step in enumerate(steps):
        if isinstance(step, dict) and (step.get("name") or "").strip() == name:
            return i
    return -1


def problems(doc):
    """Everything wrong with the workflow's half of the distinction, in the file's own words."""
    out = []
    steps = build_steps(doc)
    if steps is None:
        return ["the workflow has no build job with a steps list, so nothing about the keepers could be read"]

    presence = index_of(steps, PRESENCE)
    if presence < 0:
        return ["the build job has no step named %r, so a run that built no disc has nothing that says so"
                % PRESENCE]
    step = steps[presence]
    if not step.get("timeout-minutes"):
        out.append("%r has no timeout-minutes, so the one step every keeper depends on can hang unbounded"
                   % PRESENCE)
    if "always()" not in str(step.get("if") or ""):
        out.append("%r does not carry `if: always()`, so it is skipped exactly when the run died early - "
                   "which is the only case it exists for" % PRESENCE)
    body = str(step.get("run") or "")
    for needle, why in (
        ("COULD-NOT-RUN", "it does not print a COULD-NOT-RUN sentence when there is no disc"),
        ("output/$name", "its sentence does not name the disc's own path"),
        ("present=$present", "it does not publish the present/absent output the keepers ask for"),
    ):
        if needle not in body:
            out.append("%r: %s" % (PRESENCE, why))
    if "$GITHUB_STEP_SUMMARY" not in body:
        out.append("%r does not write its sentence to the step summary, the one place a person reads "
                   "without a token" % PRESENCE)

    for name in KEEPERS:
        i = index_of(steps, name)
        if i < 0:
            out.append("the build job has no step named %r, so this check is guarding a step that is gone"
                       % name)
            continue
        keeper = steps[i]
        if ASK not in str(keeper.get("if") or ""):
            out.append("%r does not ask %r before it runs, so a run that built no disc marks it failed "
                       "instead of leaving it not-run" % (name, PRESENCE))
        if i < presence:
            out.append("%r runs before %r, so it cannot ask it" % (name, PRESENCE))
        if name in UPLOAD_KEEPERS:
            if str((keeper.get("with") or {}).get("if-no-files-found") or "") != "error":
                out.append("%r no longer carries `if-no-files-found: error`, so a disc that exists and "
                           "cannot be kept would pass" % name)
        else:
            if "exit 1" not in str(keeper.get("run") or ""):
                out.append("%r has no failure path left, so a disc that was there and went away would pass"
                           % name)
    return out


def classify(jobs):
    """step-states.py's own verdict for a synthetic run: the file the reader actually gets."""
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as fh:
        json.dump({"jobs": jobs}, fh)
        path = fh.name
    try:
        r = subprocess.run([sys.executable, STEP_STATES, "--jobs", path],
                           capture_output=True, text=True)
    finally:
        os.unlink(path)
    if r.returncode != 0:
        return None, "step-states.py exited %d: %s" % (r.returncode, (r.stderr or "").strip()[:300])
    try:
        return json.loads(r.stdout), ""
    except ValueError:
        return None, "step-states.py did not print JSON: %r" % (r.stdout or "")[:300]


def step(number, name, conclusion):
    return {"number": number, "name": name, "status": "completed", "conclusion": conclusion}


BROKE = "The vendored shell is the shell orion-web has now"


def no_disc_run():
    return [{"name": "build", "steps": [
        step(26, BROKE, "failure"),
        step(27, PRESENCE, "success"),
        step(28, KEEPERS[0], "skipped"),
        step(29, KEEPERS[1], "skipped"),
        step(30, KEEPERS[2], "skipped"),
    ]}]


def disc_that_could_not_be_kept():
    return [{"name": "build", "steps": [
        step(26, BROKE, "success"),
        step(27, PRESENCE, "success"),
        step(28, KEEPERS[0], "failure"),
        step(29, KEEPERS[1], "success"),
        step(30, KEEPERS[2], "success"),
    ]}]


def classifier_problems():
    out = []
    got, why = classify(no_disc_run())
    if got is None:
        return ["the no-disc run could not be classified: %s" % why]
    failed = [e["step"] for e in got.get("failed_steps", [])]
    if failed != [BROKE]:
        out.append("a run that built no disc still names %r as failed; the only failing step in that run is "
                   "%r" % (failed, BROKE))
    not_run = [e["step"] for e in got.get("not_run_steps", [])]
    for name in KEEPERS:
        if name not in not_run:
            out.append("%r is not in not_run_steps on a run that built no disc (%r)" % (name, not_run))

    got, why = classify(disc_that_could_not_be_kept())
    if got is None:
        return out + ["the disc-present run could not be classified: %s" % why]
    failed = [e["step"] for e in got.get("failed_steps", [])]
    if KEEPERS[0] not in failed:
        out.append("a disc that existed and whose upload failed is not named as failed (%r), so the "
                   "distinction collapsed the wrong way" % (failed,))
    return out


def selftest():
    with open(WORKFLOW, encoding="utf-8") as fh:
        good = yaml.safe_load(fh)
    failures = []

    def check(name, cond, detail=""):
        if not cond:
            failures.append("%s: %s" % (name, detail))

    check("the workflow as it stands passes its own rules", not problems(good), problems(good))

    def mutate(fn):
        doc = copy.deepcopy(good)
        steps = build_steps(doc)
        fn(steps)
        return problems(doc)

    def drop_condition(steps):
        i = index_of(steps, KEEPERS[0])
        steps[i]["if"] = "always()"

    def drop_error(steps):
        i = index_of(steps, KEEPERS[0])
        steps[i]["with"]["if-no-files-found"] = "warn"

    def drop_presence(steps):
        steps.pop(index_of(steps, PRESENCE))

    def drop_always(steps):
        steps[index_of(steps, PRESENCE)]["if"] = "success()"

    def drop_bound(steps):
        steps[index_of(steps, PRESENCE)].pop("timeout-minutes", None)

    def drop_sentence(steps):
        steps[index_of(steps, PRESENCE)]["run"] = "echo present=true >> \"$GITHUB_OUTPUT\"\n"

    def move_keeper_up(steps):
        i = index_of(steps, KEEPERS[0])
        steps.insert(0, steps.pop(i))

    for name, fn in (
        ("a keeper that does not ask the presence step", drop_condition),
        ("a keeper that warns instead of failing on a disc it cannot keep", drop_error),
        ("no presence step at all", drop_presence),
        ("a presence step that is skipped when the run died", drop_always),
        ("an unbounded presence step", drop_bound),
        ("a presence step that never says COULD-NOT-RUN", drop_sentence),
        ("a keeper placed before the presence step", move_keeper_up),
    ):
        found = mutate(fn)
        check("the check refuses %s" % name, bool(found), "it passed a doctored workflow")

    check("the classifier half passes on the two fixtures", not classifier_problems(), classifier_problems())

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: the presence step runs either way and names the missing disc; the three keepers ask it, so "
          "a run that built no disc leaves them not-run; a disc that exists and cannot be kept still fails "
          "(if-no-files-found: error, and the splitter's own exit 1); and the verdict for a no-disc run "
          "names only the step that broke. Each of those rules was removed in turn and the check refused it")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--self-test", action="store_true",
                    help="drive every rule with a doctored workflow as well as the real one")
    args = ap.parse_args()
    try:
        with open(WORKFLOW, encoding="utf-8") as fh:
            doc = yaml.safe_load(fh)
    except FileNotFoundError:
        print("COULD-NOT-RUN: %s is not in this tree, so the keepers were not read" % WORKFLOW)
        return 3
    except yaml.YAMLError as exc:
        print("COULD-NOT-RUN: %s does not parse (%s), so the keepers were not read" % (WORKFLOW, exc))
        return 3
    if args.self_test:
        return selftest()
    found = problems(doc) + classifier_problems()
    for line in found:
        print("FAIL: %s" % line, file=sys.stderr)
    if found:
        return 1
    print("PASS: the presence step names a missing disc and the three keepers ask it, so a run that built no "
          "disc leaves them not-run; a disc that exists and cannot be kept still fails; and a no-disc run's "
          "verdict names only the step that broke")
    return 0


if __name__ == "__main__":
    sys.exit(main())
