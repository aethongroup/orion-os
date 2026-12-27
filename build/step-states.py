#!/usr/bin/env python3
"""What each step of a run did, as three states that must never read as each other.

  failed       the step ran and its conclusion is "failure". The code it guards is red.
  not-run      the step never executed - its conclusion is "skipped" or "cancelled". It says nothing at all
               about the code it guards, and the conclusion word is kept because a skip and a cancellation
               are different reasons for the same absence.
  unmeasured   the step has no conclusion (queued or in progress when the record was read), or a conclusion
               this file does not know. The run stopped before the machine answered, which is not a failure
               of the thing the step was there to prove.

Measured 2026-12-27: proof/iso-last-run.json carried one key, failed_steps, built from
`conclusion == "failure"` alone, and its note told a reader that the list was "every failed step". A reader
could not tell a step that ran and broke from a step that was never given the chance to run, and the
difference decides who fixes what: a broken step is a defect in this lane, a never-run step is the shape of
the run. The same defect as an empty gate field standing for a passing one, one field over.

A FOURTH THING, WHICH IS NOT A STATE: the job that writes this file reads the API while it is still running,
so its own steps are always "in progress" or "queued" and would land in unmeasured_steps in every file from
now on. That is honest and it is noise, and noise in every file is how a real unmeasured row gets ignored.
--skip-job names that job, its steps are not counted at all, and the sentence in step_states_is names it -
so the total is smaller for a reason a reader can check rather than a number that just looks tidier. A name
that matches no job in the run is said out loud instead of passing silently, because a renamed job must not
be able to change what the number means.

    python3 build/step-states.py --jobs jobs.json --skip-job 'Publish this run\'s own verdict'
    python3 build/step-states.py --selftest
"""
import argparse
import json
import sys

FAILED = "failed"
NOT_RUN = "not-run"
UNMEASURED = "unmeasured"
SUCCEEDED = "succeeded"

NOT_RUN_WORDS = ("skipped", "cancelled")


def classify(step):
    """One step, as one of the four states. Never guesses: an unknown word is unmeasured, not a pass."""
    conclusion = (step.get("conclusion") or "").strip()
    status = (step.get("status") or "").strip()
    if conclusion == "failure":
        return FAILED
    if conclusion in NOT_RUN_WORDS:
        return NOT_RUN
    if conclusion == "success":
        return SUCCEEDED
    if not conclusion:
        # queued, in_progress, or a record the API returned without a conclusion.
        return UNMEASURED
    return UNMEASURED


def states(jobs, skip_jobs=()):
    """The run's jobs, as the fields proof/iso-last-run.json carries.

    skip_jobs names jobs whose steps are not counted: the job that writes the file. Its own steps are
    always in progress at the moment it reads them, and counting them would put the same four unmeasured
    rows in every verdict from now on.
    """
    want = [name.strip().lower() for name in (skip_jobs or ()) if name and name.strip()]
    skipped, not_found = [], []
    failed, not_run, unmeasured = [], [], []
    counts = {FAILED: 0, NOT_RUN: 0, UNMEASURED: 0, SUCCEEDED: 0}
    seen = 0
    names = [(job.get("name") or "") for job in (jobs or [])]
    for name in want:
        matched = [n for n in names if n.strip().lower() == name]
        if matched:
            skipped.extend(matched)
        else:
            not_found.append(name)
    for job in jobs or []:
        if (job.get("name") or "").strip().lower() in want:
            continue
        for step in (job.get("steps") or []):
            seen += 1
            state = classify(step)
            counts[state] += 1
            entry = {"job": job.get("name"), "step": step.get("name")}
            if state == FAILED:
                failed.append(entry)
            elif state == NOT_RUN:
                entry["conclusion"] = step.get("conclusion")
                not_run.append(entry)
            elif state == UNMEASURED:
                entry["status"] = step.get("status") or "not recorded"
                entry["conclusion"] = step.get("conclusion") or None
                unmeasured.append(entry)

    out = {
        "step_states": {
            "steps_seen": seen,
            "failed": counts[FAILED],
            "not_run": counts[NOT_RUN],
            "unmeasured": counts[UNMEASURED],
            "succeeded": counts[SUCCEEDED],
        },
        "step_states_is": ("one entry per step, counted before it was classified: a step that ran and failed is "
                           "under failed_steps, a step that never executed is under not_run_steps and says "
                           "nothing about the code it guards, and a step with no conclusion is under "
                           "unmeasured_steps. succeeded + failed + not_run + unmeasured = steps_seen"),
    }
    # The writer's own steps are not counted, and the sentence says which job that was: a total that is
    # smaller for an unstated reason is a total nobody can check.
    if skipped:
        out["step_states_skipped_jobs"] = skipped
        out["step_states_is"] += (" The steps of %s are not counted: that job writes this file, and it reads the"
                                  " run's jobs while it is still running, so its own steps would be unmeasured in"
                                  " every verdict rather than a fact about this run."
                                  % ", ".join("\"%s\"" % name for name in skipped))
    if not_found:
        out["step_states_is"] += (" No job in this run is named %s, so no job was skipped and every step is counted:"
                                  " the name the writer gave does not match a job in this run."
                                  % ", ".join("\"%s\"" % name for name in not_found))
    # An absent list means there were none of that kind; the counts above say how many steps were looked at,
    # so a zero can be checked against a total instead of standing in for a missing value.
    if failed:
        out["failed_steps"] = failed
    if not_run:
        out["not_run_steps"] = not_run
        out["not_run_steps_is"] = ("these steps never executed, so nothing here is evidence about the code they "
                                   "guard: a skipped step was blocked by an earlier step, and a cancelled step "
                                   "was stopped with the run")
    if unmeasured:
        out["unmeasured_steps"] = unmeasured
        out["unmeasured_steps_is"] = ("these steps carry no conclusion: the record was read while they were "
                                      "queued or running, or stopped before the machine answered - not a "
                                      "failure of what they were there to prove")
    return out


def selftest():
    failures = []

    def check(name, cond, detail):
        if not cond:
            failures.append("%s: %s" % (name, detail))

    jobs = [
        {"name": "build", "steps": [
            {"number": 1, "name": "Checkout", "status": "completed", "conclusion": "success"},
            {"number": 27, "name": "Every key the selected shell can show exists in its language packs",
             "status": "completed", "conclusion": "success"},
            {"number": 40, "name": "Build ISO", "status": "completed", "conclusion": "failure"},
            {"number": 41, "name": "Keep the ISO in the run's artifacts", "status": "completed",
             "conclusion": "skipped"},
            {"number": 42, "name": "Split the disc into parts a release asset can hold",
             "status": "completed", "conclusion": "cancelled"},
            {"number": 43, "name": "Boot the ISO in QEMU and capture screenshots", "status": "in_progress",
             "conclusion": None},
        ]},
    ]
    got = states(jobs)
    failed = [(e["job"], e["step"]) for e in got.get("failed_steps", [])]
    not_run = [(e["job"], e["step"], e["conclusion"]) for e in got.get("not_run_steps", [])]
    unmeasured = [(e["job"], e["step"]) for e in got.get("unmeasured_steps", [])]

    check("a broken step", failed == [("build", "Build ISO")], "failed_steps is %r" % (failed,))
    check("a skipped step is not a failure",
          all(s != "Keep the ISO in the run's artifacts" for _, s in failed),
          "a skipped step was listed as failed: %r" % (failed,))
    check("a skipped step is not-run with its own word",
          ("build", "Keep the ISO in the run's artifacts", "skipped") in not_run, "not_run_steps is %r" % (not_run,))
    check("a cancelled step is not-run and keeps its word",
          ("build", "Split the disc into parts a release asset can hold", "cancelled") in not_run,
          "not_run_steps is %r" % (not_run,))
    check("a step with no conclusion is unmeasured, not failed",
          unmeasured == [("build", "Boot the ISO in QEMU and capture screenshots")],
          "unmeasured_steps is %r" % (unmeasured,))
    check("a passing step is in none of the three lists",
          all(s != "Checkout" for _, s in failed + [(e["job"], e["step"]) for e in got.get("not_run_steps", [])]
              + [(e["job"], e["step"]) for e in got.get("unmeasured_steps", [])]),
          "a passing step was listed: %r" % (got,))
    check("every step is counted once",
          got["step_states"] == {"steps_seen": 6, "failed": 1, "not_run": 2, "unmeasured": 1, "succeeded": 2},
          "step_states is %r" % (got.get("step_states"),))

    clean = states([{"name": "build", "steps": [
        {"number": 1, "name": "Checkout", "status": "completed", "conclusion": "success"}]}])
    check("a run with nothing wrong carries no failed list at all",
          "failed_steps" not in clean and "not_run_steps" not in clean,
          "a clean run carried an empty list where absence was meant: %r" % (clean,))
    check("a clean run still says how many steps it counted",
          clean["step_states"] == {"steps_seen": 1, "failed": 0, "not_run": 0, "unmeasured": 0, "succeeded": 1},
          "step_states is %r" % (clean.get("step_states"),))

    unknown = states([{"name": "build", "steps": [
        {"number": 1, "name": "Something new", "status": "completed", "conclusion": "neutral"}]}])
    check("a conclusion this file does not know is unmeasured, never a pass",
          unknown["step_states"]["unmeasured"] == 1 and unknown["step_states"]["succeeded"] == 0,
          "an unknown conclusion was counted as %r" % (unknown.get("step_states"),))

    # the writer's own steps: not counted, and the sentence names the job that was left out
    writer = [{"name": "build", "steps": [
                   {"number": 1, "name": "Build ISO", "status": "completed", "conclusion": "failure"}]},
              {"name": "Publish this run's own verdict", "steps": [
                   {"number": 1, "name": "Write proof/iso-last-run.json and push it", "status": "in_progress",
                    "conclusion": None},
                   {"number": 2, "name": "Post Run actions/checkout@v4", "status": "pending", "conclusion": None}]}]
    got = states(writer, skip_jobs=["Publish this run's own verdict"])
    check("the writer's own steps are not counted",
          got["step_states"] == {"steps_seen": 1, "failed": 1, "not_run": 0, "unmeasured": 0, "succeeded": 0},
          "step_states is %r" % (got.get("step_states"),))
    check("no unmeasured rows from the writer survive",
          "unmeasured_steps" not in got, "the writer's steps leaked into unmeasured_steps: %r" % (got,))
    check("the sentence says which job was left out, so the total can be checked",
          got.get("step_states_skipped_jobs") == ["Publish this run's own verdict"]
          and "Publish this run's own verdict" in (got.get("step_states_is") or "")
          and "not counted" in (got.get("step_states_is") or ""),
          "the sentence does not name the skipped job: %r" % (got.get("step_states_is"),))
    check("the skipped job's steps are still absent from every list",
          all("Write proof/iso-last-run.json" not in e["step"]
              for key in ("failed_steps", "not_run_steps", "unmeasured_steps") for e in got.get(key, [])),
          "a writer step was listed: %r" % (got,))

    renamed = states(writer, skip_jobs=["Publish this run's own verdict now"])
    check("a name that matches no job is said out loud, not passed over",
          renamed["step_states"]["steps_seen"] == 3 and "does not match a job in this run"
          in (renamed.get("step_states_is") or ""),
          "a renamed writer job changed the number silently: %r" % (renamed.get("step_states"),))

    no_steps = states([{"name": "build", "steps": []}])
    check("a job that reported no steps counts zero steps rather than passing silently",
          no_steps["step_states"]["steps_seen"] == 0, "an empty job reported %r" % (no_steps.get("step_states"),))

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: a step that ran and failed is under failed_steps; a skipped or cancelled step is under "
          "not_run_steps with its own word and is not called a failure; a step with no conclusion is under "
          "unmeasured_steps; a passing step is in none of them; the counts add up to the steps seen; the job "
          "that writes the file is left out by name and the sentence says so, and a name that matches no job "
          "is said out loud instead of quietly changing the total")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", help="a JSON file: either the API's {\"jobs\": [...]} or a bare list of jobs")
    ap.add_argument("--skip-job", action="append", default=[],
                    help="a job whose steps are not counted - the job writing this file, which reads the run's"
                         " jobs while it is still running. Repeatable.")
    ap.add_argument("--selftest", action="store_true")
    args = ap.parse_args()
    if args.selftest:
        return selftest()
    if not args.jobs:
        ap.error("--jobs or --selftest")
    with open(args.jobs, encoding="utf-8") as fh:
        raw = json.load(fh)
    jobs = raw.get("jobs") if isinstance(raw, dict) else raw
    print(json.dumps(states(jobs or [], skip_jobs=args.skip_job), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
