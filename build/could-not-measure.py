#!/usr/bin/env python3
"""EXIT 3 AND EXIT 1 ARE THE SAME WORD TO THE API, SO A REFUSAL NEEDS A FILE.

GitHub records a step's conclusion as "failure" whether it exited 1 or 3. proof/iso-last-run.json is built
from those conclusions, so every COULD-NOT-RUN and COULD-NOT-MEASURE sentence this repository has written
has been invisible in the one artifact a reader gets - and the reader concludes that the thing the step was
there to prove is broken, when the step never measured it.

Measured 2026-12-29, run 52514160900 (head c411a88). The build job stopped at step 26, the vendored shell
two commits behind orion-web's main, and never built a disc. The verdict named five failed steps: that one,
three keepers asked to keep a disc nobody had made, and the split job's "Install onto a 64 GB disk, and
prove the marker survives a reboot", which ended in 42 seconds against a 120-minute bound - its own
COULD-NOT-MEASURE guard and nothing else. Nothing in the file said which of the five had measured anything.

WHAT THIS DOES. A refusing step calls tools/ci/could-not-run.sh, which writes the step's own sentence to a
marker file. Each job uploads its markers, the verdict job downloads them, and this module moves each
marked step out of failed_steps and into could_not_measure carrying the step's own words. The counts in
step_states are left exactly as the run recorded them: this is a correction to the failed list, not a
recount, and a step that really did run and break keeps its failure.

  python3 build/could-not-measure.py --states states.json --markers /tmp/could-not-run   # prints the file
  python3 build/could-not-measure.py --selftest

--selftest plants a refusing step: it calls the real helper, reads the marker the helper wrote, and prints
what a reader would get - so the marker, the reading and the sentence are proved together, not read off the
code. It also refuses a workflow where a refusing job does not upload its markers, where the verdict job
does not download them, or where a call site names a step other than the one it sits in.

Exit codes: 0 the refusal is visible in the verdict, 1 it is not (named), 3 nothing was measured.
"""
import argparse
import copy
import glob
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "build-iso.yml")
HELPER = os.path.join(ROOT, "tools", "ci", "could-not-run.sh")
CALL = re.compile(r'could-not-run\.sh\s+"([^"]+)"')
# The scripts that boot the disc refuse inside themselves, with exit 3 and exit 4, and never call the
# helper in the workflow. Each files its refusal under ORION_STEP_NAME, so every step that runs one has to
# carry its own name.
BOOT_SCRIPTS = ("build/boot-test.sh", "build/boot-entry-frame.sh", "build/boot-entry-test.sh")
# And the wrapper that stops a step for silence files the same kind of refusal: it exits 3 with a
# COULD-NOT-RUN sentence, so a long step needs its name too. Measured 2026-12-29, run 52542612970: step 77
# wrote "ORION_BOOT_DRIVER result=pass ... exit=0" eight seconds before the step concluded failure, and
# nothing in the artifact could say whether the wrapper had stopped it.
LONG_SCRIPTS = ("tools/ci/long-step.sh", "tools/ci/no-silence.sh")

try:
    import yaml
except ImportError:
    print("COULD-NOT-RUN: PyYAML is not installed here, so the workflow was not read")
    sys.exit(3)


def read_markers(directory):
    """Every marker a refusing step left, by step name. A file that does not parse is named, not dropped."""
    found, broken = {}, []
    for path in sorted(glob.glob(os.path.join(directory or "", "*.json"))):
        try:
            with open(path, encoding="utf-8") as fh:
                entry = json.load(fh)
        except (OSError, ValueError) as exc:
            broken.append("%s (%s)" % (os.path.basename(path), exc))
            continue
        step = (entry.get("step") or "").strip()
        if not step:
            broken.append("%s (no step name in it)" % os.path.basename(path))
            continue
        found[step] = entry
    return found, broken


def apply(states, markers, broken=()):
    """The verdict file, with every marked step moved out of failed_steps and its sentence printed."""
    out = copy.deepcopy(states or {})
    failed = out.get("failed_steps") or []
    moved, kept = [], []
    for entry in failed:
        step = (entry or {}).get("step") or ""
        marker = markers.get(step)
        if marker is None:
            kept.append(entry)
            continue
        moved.append({"job": entry.get("job"), "step": step,
                      "sentence": (marker.get("sentence") or "").strip(),
                      "exit": marker.get("exit", 3)})
    if kept:
        out["failed_steps"] = kept
    else:
        out.pop("failed_steps", None)
    if moved:
        out["could_not_measure"] = moved
        out["could_not_measure_is"] = (
            "these steps concluded \"failure\" and left a marker saying they did not measure what they were "
            "there to prove. They are out of failed_steps and their own sentence is printed here, because "
            "GitHub records exit 3 and exit 1 with the same word. step_states still counts them as failed: "
            "that is the conclusion the run recorded, and this list is the correction to it, not a recount")
    unmatched = [{"step": name, "sentence": (entry.get("sentence") or "").strip()}
                 for name, entry in markers.items() if name not in {e.get("step") for e in moved}]
    if unmatched:
        out["could_not_measure_unmatched"] = unmatched
        out["could_not_measure_unmatched_is"] = (
            "a marker was written for a step this run does not record as failed - a name that does not match "
            "the workflow's step name, or a step that passed anyway. It is named here rather than dropped, "
            "because a marker nobody reads is the fault this file exists to fix")
    if broken:
        out["could_not_measure_broken"] = list(broken)
        out["could_not_measure_broken_is"] = ("a marker file was written and could not be read, so a "
                                              "refusal may be missing from this list")
    return out


def workflow_problems(doc):
    """What the workflow has to carry for a refusal to survive to the verdict."""
    out = []
    jobs = (doc or {}).get("jobs") or {}
    if not jobs:
        return ["the workflow declares no jobs, so nothing about the markers could be read"]
    for job_name, job in jobs.items():
        steps = (job or {}).get("steps") or []
        callers = []
        for step in steps:
            body = str((step or {}).get("run") or "")
            step_name = (step.get("name") or "").strip()
            # A STEP THAT RUNS ONE OF THE BOOT SCRIPTS REFUSES THROUGH THEM, NOT THROUGH THE WORKFLOW. The
            # scripts call tools/ci/refuse.sh, which files the sentence under ORION_STEP_NAME, so a step that
            # runs one must carry its own name - and the check has to live here rather than in the scripts,
            # because a script cannot know which step's name the workflow gave it. Measured 2026-12-29, run
            # 52542612970: two boot steps concluded failure and neither script could say whether it had
            # refused or found something wrong. A step that runs a self-test boots nothing and is left alone.
            booting = [script for script in BOOT_SCRIPTS + LONG_SCRIPTS if script in body]
            if booting and "--self-test" not in body:
                named = str(((step or {}).get("env") or {}).get("ORION_STEP_NAME") or "").strip()
                if not named:
                    out.append("job %r step %r runs %s, which refuses with its own sentence, but the step "
                               "sets no ORION_STEP_NAME - so a refusal in it reaches the verdict as a plain "
                               "failure, the same word as a step that broke"
                               % (job_name, step_name, booting[0]))
                elif named != step_name:
                    out.append("job %r step %r runs %s with ORION_STEP_NAME %r, which is not this step's name "
                               "- the verdict matches a marker to a step by that name, so this refusal would "
                               "be filed against another step or lost"
                               % (job_name, step_name, booting[0], named))
            names = CALL.findall(body)
            if not names:
                continue
            callers.append(step)
            for passed in names:
                if passed.strip() != step_name:
                    out.append("job %r step %r calls the helper with the name %r, which is not the step it "
                               "sits in - the verdict matches a marker to a step by that name, so this "
                               "refusal would never be found" % (job_name, step_name, passed.strip()))
        if not callers:
            continue
        uploads = [s for s in steps if str((s or {}).get("uses") or "").startswith("actions/upload-artifact")
                   and "could-not-run" in str((s or {}).get("with") or {})]
        if not uploads:
            out.append("job %r can refuse but uploads no markers, so its refusals stay invisible to the "
                       "verdict" % job_name)
            continue
        for step in uploads:
            if "always()" not in str(step.get("if") or ""):
                out.append("job %r uploads its markers only when the job got that far (`if: %s`), and a "
                           "refusal is exactly the case that stops it getting that far"
                           % (job_name, step.get("if")))
    verdict = jobs.get("verdict") or {}
    downloads = [s for s in (verdict.get("steps") or [])
                 if str((s or {}).get("uses") or "").startswith("actions/download-artifact")
                 and "could-not-run" in str((s or {}).get("with") or "")]
    if not downloads:
        out.append("the verdict job downloads no could-not-run artifacts, so the markers reach the run and "
                   "not the file")
    return out


def classify_with_planted_step():
    """A planted refusing step, through the real helper, to the file a reader gets."""
    out = []
    work = tempfile.mkdtemp()
    name = "A planted step that could not measure"
    sentence = "COULD-NOT-RUN: the planted step had no input, so nothing was measured"
    env = dict(os.environ, RUNNER_TEMP=work, GITHUB_STEP_SUMMARY=os.path.join(work, "summary"))
    run = subprocess.run(["bash", HELPER, name, sentence], capture_output=True, text=True, env=env)
    if run.returncode != 3:
        return ["the helper exited %d for a refusal, not 3: %s"
                % (run.returncode, (run.stderr or "").strip()[:200])]
    if sentence not in (run.stdout or ""):
        out.append("the helper did not print the sentence it was given")
    markers, broken = read_markers(os.path.join(work, "could-not-run"))
    if broken:
        out.append("a marker was written and could not be read: %r" % (broken,))
    if name not in markers:
        return out + ["no marker was written for the planted step, so nothing would reach the verdict"]
    if (markers[name].get("sentence") or "").strip() != sentence:
        out.append("the marker does not carry the step's own sentence: %r" % (markers[name].get("sentence"),))
    try:
        with open(os.path.join(work, "summary"), encoding="utf-8") as fh:
            summary = fh.read()
        if sentence not in summary:
            out.append("the sentence did not reach the step summary, the one place a person reads without a "
                       "token")
    except OSError:
        out.append("the helper wrote no step summary")

    states = {"step_states": {"steps_seen": 3, "failed": 2, "not_run": 0, "unmeasured": 0, "succeeded": 1},
              "failed_steps": [{"job": "build", "step": name},
                               {"job": "build", "step": "A step that really broke"}]}
    got = apply(states, markers, broken)
    printed = json.dumps(got, indent=2)
    failed = [e["step"] for e in got.get("failed_steps", [])]
    if name in failed:
        out.append("the planted step is still in failed_steps")
    if "A step that really broke" not in failed:
        out.append("a step that really broke was moved out of failed_steps by a marker it never wrote")
    moved = got.get("could_not_measure") or []
    if not any(e["step"] == name and e["sentence"] == sentence for e in moved):
        out.append("the planted step is not in could_not_measure with its own sentence: %r" % (moved,))
    if sentence not in printed:
        out.append("the sentence is not in the file a reader gets")
    if got.get("step_states") != states["step_states"]:
        out.append("the counts were rewritten; this list corrects failed_steps and does not recount")
    return out


def selftest():
    failures = []
    failures.extend("planted step: %s" % p for p in classify_with_planted_step())
    with open(WORKFLOW, encoding="utf-8") as fh:
        doc = yaml.safe_load(fh)
    found = workflow_problems(doc)
    failures.extend("workflow: %s" % p for p in found)

    def mutated(fn):
        d = copy.deepcopy(doc)
        fn(d)
        return workflow_problems(d)

    def drop_upload(d):
        for job in d["jobs"].values():
            job["steps"] = [s for s in job.get("steps") or []
                            if "could-not-run" not in str(s.get("with") or {})]

    def drop_download(d):
        d["jobs"]["verdict"]["steps"] = [s for s in d["jobs"]["verdict"]["steps"]
                                         if "could-not-run" not in str(s.get("with") or "")]

    def wrong_name(d):
        for job in d["jobs"].values():
            for s in job.get("steps") or []:
                if "could-not-run.sh" in str(s.get("run") or ""):
                    s["run"] = CALL.sub('could-not-run.sh "a name that is not this step"', s["run"])
                    return

    def boot_step_without_name(d):
        for s in d["jobs"]["build"]["steps"]:
            if "build/boot-entry-frame.sh" in str(s.get("run") or ""):
                s.pop("env", None)
                return

    def long_step_without_name(d):
        for s in d["jobs"]["build"]["steps"]:
            if "long-step.sh" in str(s.get("run") or "") and "boot-test.sh" not in str(s.get("run") or ""):
                s.pop("env", None)
                return

    def boot_step_wrong_name(d):
        for s in d["jobs"]["build"]["steps"]:
            if "build/boot-entry-frame.sh" in str(s.get("run") or ""):
                s.setdefault("env", {})["ORION_STEP_NAME"] = "Boot menu entry - some other entry"
                return

    def upload_without_always(d):
        for job in d["jobs"].values():
            for s in job.get("steps") or []:
                if "could-not-run" in str(s.get("with") or {}):
                    s["if"] = "success()"
                    return

    for label, fn in (
        ("a refusing job that uploads nothing", drop_upload),
        ("a verdict job that downloads nothing", drop_download),
        ("a call site naming a different step", wrong_name),
        ("an upload that only runs on success", upload_without_always),
        ("a boot step that names no step for its refusals", boot_step_without_name),
        ("a boot step that names another step's name", boot_step_wrong_name),
        ("a long step that names no step for a silence stop", long_step_without_name),
    ):
        if not mutated(fn):
            failures.append("the check passed a workflow with %s" % label)

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: a planted refusing step writes its own sentence to a marker, the marker is read back and "
          "printed in the verdict under could_not_measure with the step removed from failed_steps, a step "
          "that really broke keeps its failure, the counts are not rewritten, the workflow uploads the "
          "markers from every job that can refuse and downloads them in the verdict job, and every step "
          "that runs a boot script or a long-step wrapper carries its own ORION_STEP_NAME, so a refusal "
          "inside it or a silence stop above it can be filed as could-not-measure")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--states", help="the JSON build/step-states.py printed for this run")
    ap.add_argument("--markers", default="", help="the directory the could-not-run artifacts were unpacked to")
    ap.add_argument("--selftest", action="store_true")
    args = ap.parse_args()
    if args.selftest:
        return selftest()
    if not args.states:
        ap.error("--states or --selftest")
    try:
        with open(args.states, encoding="utf-8") as fh:
            states = json.load(fh)
    except (OSError, ValueError) as exc:
        print("COULD-NOT-RUN: %s could not be read (%s), so no step was reclassified" % (args.states, exc))
        return 3
    markers, broken = read_markers(args.markers)
    print(json.dumps(apply(states, markers, broken), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
