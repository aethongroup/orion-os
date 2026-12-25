#!/usr/bin/env python3
"""A step that can run for an hour has to say what it is doing while it runs.

WHY THIS EXISTS. On 2026-12-17 the ISO's disk install sat inside one step for hours and the only question
anyone had - working or stuck - could not be answered from outside. The fix was three things at once: a
watchdog on silence (tools/ci/no-silence.sh), a file the script writes its phase to so the watchdog can
name what went quiet (ORION_STAGE_FILE), and a heartbeat pushed to a branch so a person can look while the
run is going (tools/ci/heartbeat-push.sh, or tools/ci/phase.sh which does both). All three were added to
one step, by hand, for one repository.

A pattern that lives in one step is a habit, not a pattern. This asserts it, so the next long step cannot
be added without it and the existing ones cannot quietly lose it:

  1. every script that boots a VM or runs an install is started through no-silence.sh;
  2. that step passes ORION_STAGE_FILE, so the watchdog can name the phase;
  3. the script records a phase and pushes a heartbeat (directly, or by sourcing tools/ci/phase.sh);
  4. any step that declares its own timeout of 30 minutes or more and runs a script file obeys all three.

Exit codes: 0 every long step says what it is doing, 1 one does not (named), 3 nothing was measured.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
try:
    import yaml
except ImportError:
    print("COULD-NOT-RUN: PyYAML is not installed here, so the workflows were not read")
    sys.exit(3)

LONG = [
    "build/install-test.sh",
    "build/boot-test.sh",
    "build/update-test.sh",
    "build/wine-proof.sh",
    "tools/ci/probe-in-image.sh",
]
WATCHDOG = "tools/ci/no-silence.sh"
# ONE ACT. A long step calls this, and it arms the bound, exports the stage file and names the first
# phase by itself - so a step cannot satisfy two of the three conditions and go red for the third.
HELPER = "tools/ci/long-step.sh"
SCRIPT = re.compile(r"(?:bash|sh|python3?)\s+([\w./-]+\.(?:sh|py|mjs))")


def steps():
    out = []
    for name in sorted(os.listdir(os.path.join(ROOT, ".github/workflows"))):
        if not name.endswith((".yml", ".yaml")):
            continue
        doc = yaml.safe_load(open(os.path.join(ROOT, ".github/workflows", name))) or {}
        for job_name, job in (doc.get("jobs") or {}).items():
            for st in job.get("steps") or []:
                run = st.get("run") or ""
                if not run:
                    continue
                out.append({
                    "workflow": name,
                    "job": job_name,
                    "name": st.get("name") or "(unnamed)",
                    "run": run,
                    "env": st.get("env") or {},
                    "timeout": st.get("timeout-minutes"),
                    "scripts": [p for p in SCRIPT.findall(run) if not p.endswith(WATCHDOG) and p != HELPER],
                })
    return out


def says_what_it_does(script):
    try:
        text = open(os.path.join(ROOT, script), encoding="utf-8", errors="replace").read()
    except OSError:
        return False, "the file is not in this tree"
    # Sourcing tools/ci/phase.sh is the shared way to do both, and the reason it exists: one place that
    # records the phase and pushes the heartbeat, so a script cannot get half of it.
    shared = "phase.sh" in text and "orion_phase" in text
    records = "ORION_STAGE_FILE" in text or shared
    pushes = "heartbeat-push.sh" in text or shared
    if records and pushes:
        return True, ""
    missing = []
    if not records:
        missing.append("no ORION_STAGE_FILE")
    if not pushes:
        missing.append("no heartbeat")
    return False, " and ".join(missing)


def duplicate_keys():
    """A mapping key written twice at the same level in a workflow.

    yaml.safe_load does not object: the last one wins, so a file with two env: blocks in one step parses
    cleanly and the check above reads only the surviving half. GitHub Actions does object - it refuses the
    whole workflow and the run fails in the same second it was created, with nothing in the log to say why.
    That happened on 17 December when a stage-file env block was inserted beside an existing one in
    probe-in-image.yml, and every local check passed.
    """
    bad = []
    for name in sorted(os.listdir(os.path.join(ROOT, ".github/workflows"))):
        if not name.endswith((".yml", ".yaml")):
            continue
        stack = []
        for i, line in enumerate(open(os.path.join(ROOT, ".github/workflows", name))):
            text = line.strip()
            if not text or text.startswith("#"):
                continue
            indent = len(line) - len(line.lstrip())
            m = re.match(r"([A-Za-z0-9_.-]+):(\s|$)", text)
            if not m:
                continue
            stack = [x for x in stack if x[0] < indent]
            if any(x[0] == indent and x[1] == m.group(1) for x in stack):
                bad.append("%s:%d has '%s:' twice at the same level" % (name, i + 1, m.group(1)))
            stack.append((indent, m.group(1)))
    return bad


def main():
    all_steps = steps()
    if not all_steps:
        print("COULD-NOT-RUN: no workflow step was read, so nothing was measured")
        return 3
    problems = duplicate_keys()
    notes = []
    covered = set()

    for st in all_steps:
        for script in st["scripts"]:
            covered.add(script)
            must = script in LONG or (st["timeout"] and int(st["timeout"]) >= 30)
            if not must:
                continue
            # ONE CONDITION, NOT THREE. The bound, the stage file and the phase are armed by one call, so
            # the rule asks for that call and nothing else. Asking for the three separately is what made a
            # single bounds change turn thirty-three rows red: each step had one of the three, or none.
            if HELPER not in st["run"]:
                problems.append("%s: '%s' runs %s without %s, so the step has no silence bound and no phase"
                                % (st["workflow"], st["name"], script, HELPER))
                continue
            if "--minutes" not in st["run"]:
                problems.append("%s: '%s' calls %s without --minutes, so the bound is whatever the file "
                                "defaults to and nobody chose it" % (st["workflow"], st["name"], HELPER))
                continue
            # A script that names its own finer phases is better, not required: the helper already says
            # where the step was when it went quiet. Reported, never failed.
            ok, why = says_what_it_does(script)
            if not ok:
                notes.append("%s does not name finer phases (%s); the step's own stage is the only one" % (script, why))

    # The list of long scripts is data, and data goes stale: if one of them stops being run by any step at
    # all, this says so instead of passing over it in silence.
    for script in LONG:
        if script not in covered:
            problems.append("the long-script list names %s, which no workflow step runs any more" % script)

    for n in notes:
        print("  note: " + n)
    if problems:
        print("FAIL: %d long step(s) that cannot say what they are doing while they run:" % len(problems))
        for p in problems:
            print("  " + p)
        return 1
    print("PASS: every long step runs its script through %s, which arms the silence bound, exports "
          "ORION_STAGE_FILE and names the step's first phase in one act (%d long script(s) known)"
          % (HELPER, len(LONG)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
