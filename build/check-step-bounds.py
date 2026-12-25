#!/usr/bin/env python3
"""EVERY STEP THAT RUNS SOMETHING HAS A BOUND, AND EVERY BOUND ESCALATES.

Measured 2026-12-25: run 51702169927 sat in "Install to a disk, boot the installed system, prove the kernel rules"
from 02:56:40Z to past 07:08 - four hours and twelve minutes in one step - with the job holding the runner and five
steps queued behind it. Two reasons, both mechanical:

  * the step had no `timeout-minutes`, so nothing in GitHub's own machinery could stop it;
  * the command it ran was `timeout --signal=TERM 13800 bash build/install-test.sh`, and `timeout` without
    `--kill-after` sends TERM once and then waits for ever if the child keeps running.

A step that cannot end is worse than a red step: it cannot be retried, it cannot be read, and it blocks the queue.
So this check refuses a workflow where a step that runs a command has no bound, and where a `timeout` inside a step
cannot escalate.

It is exercised both ways on fixtures below, because a check that can only go green has not been written yet.
"""
import sys
import yaml

WF = ".github/workflows/build-iso.yml"


def problems(steps):
    out = []
    for st in steps:
        if not isinstance(st, dict):
            continue
        run = st.get("run")
        if not run:
            continue
        name = st.get("name", "(unnamed step)")
        if not st.get("timeout-minutes"):
            out.append(f"step with no timeout-minutes: {name}")
        if "timeout --signal=" in run and "--kill-after" not in run:
            out.append(f"timeout inside the step cannot escalate (no --kill-after): {name}")
    return out


def check(path):
    doc = yaml.safe_load(open(path, encoding="utf-8"))
    bad = []
    for job_name, job in (doc.get("jobs") or {}).items():
        bad += [f"{job_name}: {p}" for p in problems(job.get("steps") or [])]
    return bad


def selftest():
    red = problems([{"name": "a step that can hang", "run": "sleep 100"}])
    assert red, "a step with no bound was accepted"
    red2 = problems([{"name": "a timeout that cannot escalate", "run": "timeout --signal=TERM 60 x",
                      "timeout-minutes": 5}])
    assert red2, "a timeout without --kill-after was accepted"
    green = problems([{"name": "a bounded step", "run": "timeout --signal=TERM --kill-after=30 60 x",
                       "timeout-minutes": 5}])
    assert not green, f"a correctly bounded step was refused: {green}"
    print("self-test: unbounded step refused, non-escalating timeout refused, bounded step accepted")


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
        sys.exit(0)
    bad = check(WF)
    for b in bad:
        print("FAIL:", b)
    if bad:
        print(f"{WF}: {len(bad)} step(s) can run without a bound that ends them")
        sys.exit(1)
    print(f"{WF}: every step that runs a command has a timeout-minutes, and every timeout inside one can escalate")
