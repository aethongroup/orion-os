#!/usr/bin/env python3
"""Every step in revendor-shell.yml says whether it ran, and a gate that did not run fails the run.

The defect this exists for, measured three times on 2026-12-26 in three different files: a check that
answers a narrower question than the one being asked, and the run goes green anyway. Here it was the
workflow's own shape. Steps 7 to 11 of revendor-shell.yml carry

    if: steps.shell_current.outputs.current == 'true'

so a run whose state step wrote nothing - a crash before the write, a renamed id, an output that never
landed - skipped the fetch, the index regeneration, the drawn-key gate, the commit and the verifier,
and reported success having done nothing. That is the same silence as a truncated workflow that parses
and runs: not a red, not a green, an absence that reads as a pass.

So each step declares itself. A gate writes its own name to the reached file as its first command; the
audit at the end reads the workflow, the reached file and the state file, and prints every gate and
every step as reached or NOT REACHED, by name. A gate that did not run fails the run.

One case is not a failure: a tree that holds the shell its host serves has nothing to fetch, judge or
commit, and the steps that would have done it are reported as NOT REACHED with that state named beside
them, because a red every twenty minutes that says the same sentence is weather rather than a signal.
That exemption is not a wildcard. It applies only to a step whose own `if:` names the state output, and
only when the state step itself declared `current=true`. A state file that is missing, empty, or says
anything else excuses nothing - the silence that made this file necessary is exactly a state nobody
declared.

AND THE SAME RULE RUNS THE OTHER WAY, which is the half that was missing until 2026-12-27: when the state
says the tree is BEHIND the host, the gated steps are not excused but REQUIRED. The workflow used to gate
them on `current == 'true'`, so a behind tree skipped the fetch that would have fixed it and then failed
the step that checks - a job whose precondition was its own outcome. Run 52144678786 is the measurement.

    python3 build/audit-revendor-gates.py --workflow .github/workflows/revendor-shell.yml \
        --reached "$RUNNER_TEMP/revendor-reached.txt" --state "$RUNNER_TEMP/revendor-state.txt" \
        --summary "$GITHUB_STEP_SUMMARY"
    python3 build/audit-revendor-gates.py --self-test
"""
import argparse
import os
import re
import sys
import tempfile

STATE_OUTPUT = "steps.shell_current.outputs.current"
AUDIT_ID = "audit_gates"
STATE_ID = "shell_current"


def parse(path):
    """Every step in the workflow: (id, name, if, has_run), in file order.

    Parsed line by line rather than with a YAML library on purpose: the workflow is read on a runner
    where the library is not guaranteed, and a parser that cannot read the file must say so rather than
    report zero steps - a workflow with no gates in it would otherwise be a pass.
    """
    with open(path, encoding="utf-8") as fh:
        lines = fh.read().splitlines()
    starts = []
    for i, line in enumerate(lines):
        m = re.match(r"^(\s*)-\s+name:\s*(.+?)\s*$", line)
        if m:
            starts.append((i, len(m.group(1)), m.group(2).strip("'\"")))
    steps = []
    for n, (i, indent, name) in enumerate(starts):
        end = starts[n + 1][0] if n + 1 < len(starts) else len(lines)
        body = lines[i:end]
        sid, cond, has_run = "", "", False
        for line in body[1:]:
            if len(line) - len(line.lstrip()) <= indent and line.strip():
                # a sibling key of `name:`, not something inside a nested block
                pass
            m = re.match(r"^\s*id:\s*(\S+)\s*$", line)
            if m and not sid:
                sid = m.group(1).strip("'\"")
            m = re.match(r"^\s*if:\s*(.+?)\s*$", line)
            if m and not cond:
                cond = m.group(1).strip("'\"")
            if re.match(r"^\s*run:\s*", line):
                has_run = True
        steps.append({"id": sid, "name": name, "if": cond, "run": has_run, "line": i + 1})
    return steps


def read_lines(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return [l.strip() for l in fh if l.strip()]
    except OSError:
        return []


def read_state(path):
    state = {}
    for line in read_lines(path):
        if "=" in line:
            k, _, v = line.partition("=")
            state[k.strip()] = v.strip()
    return state


def audit(steps, reached, state, out):
    """Return (exit code, report lines). Pure, so the self-test can drive it without files."""
    rep = []
    problems = []
    last = steps[-1] if steps else None
    if not steps:
        return 3, ["COULD-NOT-RUN: the workflow has no steps this parse could read, so nothing was audited"]
    if not last or last["id"] != AUDIT_ID:
        problems.append("the workflow's last step is %r, not the audit itself (%s) - a workflow that does not "
                        "reach its own audit is truncated or reordered, and this run cannot say what it skipped"
                        % (last["name"] if last else "(none)", AUDIT_ID))

    gates, actions, undeclared = [], [], []
    for s in steps:
        if s["id"] == AUDIT_ID:
            continue
        if s["id"] == STATE_ID:
            gates.append(s)
        elif s["id"].startswith("gate_"):
            gates.append(s)
        elif s["id"].startswith("step_"):
            actions.append(s)
        elif s["run"]:
            undeclared.append(s)
    for s in undeclared:
        problems.append("%r runs a command and carries no gate_/step_ id, so nothing can say whether it ran: "
                        "give it an id and a marker line (line %d)" % (s["name"], s["line"]))

    have = set(reached)
    known = {s["name"] for s in steps}
    for name in sorted(have - known):
        problems.append("the reached file names %r, which is not a step in this workflow - a stale marker, or a "
                        "step renamed without its marker moving" % name)

    # WHICH STATE EXCUSES A STEP, AND WHICH ONE REQUIRES IT. The gated steps are the fetch, the index
    # regeneration, the drawn-key gate and the commit, and they are gated on the tree DIFFERING from the
    # host. So a tree that already matches its host has nothing to fetch and those steps are excused; a
    # tree that is behind must reach them, because that is the only case this job exists for. Until
    # 2026-12-27 this read the other way round: the steps were gated on the tree matching, so a behind
    # tree skipped the fetch and then failed the check, and the audit excused the skip (run 52144678786).
    current = state.get("current") == "true"
    state_line = state.get("line", "")
    not_reached, excused = [], []
    for s in gates + actions:
        if s["name"] in have:
            continue
        if current and STATE_OUTPUT in s["if"]:
            excused.append(s)
        else:
            not_reached.append(s)

    reached_gates = [s for s in gates if s["name"] in have]
    reached_actions = [s for s in actions if s["name"] in have]
    rep.append("gates declared %d, reached %d, NOT REACHED %d (of which %d by the run's own state)"
               % (len(gates), len(reached_gates), len(not_reached) + len(excused), len(excused)))
    rep.append("steps declared %d, reached %d, NOT REACHED %d"
               % (len(actions), len(reached_actions),
                  len([s for s in actions if s["name"] not in have])))
    for s in gates + actions:
        if s["name"] in have:
            rep.append("  reached     %s" % s["name"])
    for s in excused:
        rep.append("  NOT REACHED %s - the tree already holds the shell its host serves (%s), so this step had "
                   "nothing to fetch, judge or commit; named here rather than skipped in silence" % (s["name"], state_line or "current=true"))
    for s in not_reached:
        rep.append("  NOT REACHED %s - no marker, and nothing declares why it was skipped" % s["name"])
        problems.append("the gate %r did not run" % s["name"])

    if not gates:
        problems.append("the workflow declares no gate_ step at all, which is not a pass: there is nothing here "
                        "to say reached or not reached")
    for line in problems:
        rep.append("FAIL: %s" % line)
    code = 1 if problems else 0
    if code == 0:
        rep.append("every declared step says reached or NOT REACHED with its reason; %d gate(s) ran" % len(gates))
    return code, rep


def emit(lines, summary_path):
    text = "\n".join(lines)
    print(text)
    if summary_path:
        try:
            with open(summary_path, "a", encoding="utf-8") as fh:
                fh.write("### Re-vendor gates: reached or not reached\n\n```\n%s\n```\n" % text)
        except OSError as exc:  # noqa: BLE001
            print("note: the step summary could not be written (%s); the report above is the record" % exc)


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--workflow", default=os.path.join(".github", "workflows", "revendor-shell.yml"))
    ap.add_argument("--reached", default=os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "revendor-reached.txt"))
    ap.add_argument("--state", default=os.path.join(os.environ.get("RUNNER_TEMP", "/tmp"), "revendor-state.txt"))
    ap.add_argument("--summary", default="")
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args(argv[1:])

    if args.self_test:
        return self_test()

    try:
        steps = parse(args.workflow)
    except OSError as exc:
        print("COULD-NOT-RUN: cannot read %s (%s), so no step's reach is known" % (args.workflow, exc))
        return 3
    code, rep = audit(steps, read_lines(args.reached), read_state(args.state), sys.stdout)
    emit(rep, args.summary)
    return code


WORKFLOW = """\
jobs:
  revendor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: The host serves the shell this tree holds
        id: shell_current
        run: |
          python3 build/check-shell-current.py
      - name: A gate that always runs
        id: gate_always
        run: |
          echo ok
      - name: The gate behind the state
        id: gate_state
        if: steps.shell_current.outputs.current == 'true'
        run: |
          echo ok
      - name: An action behind the state
        id: step_commit
        if: steps.shell_current.outputs.current == 'true'
        run: |
          echo ok
      - name: Every step says whether it ran
        id: audit_gates
        if: always()
        run: |
          python3 build/audit-revendor-gates.py
"""


def self_test():
    """The failing side is the point: a gate that did not run has to fail, and the state must excuse it."""
    ran = failed = 0
    tmp = tempfile.mkdtemp(prefix="audit-gates-selftest-")
    wf = os.path.join(tmp, "wf.yml")
    open(wf, "w", encoding="utf-8").write(WORKFLOW)
    steps = parse(wf)
    all_names = [s["name"] for s in steps]
    gate_names = [s["name"] for s in steps if s["id"].startswith("gate_")]

    def case(label, reached, state, want):
        nonlocal ran, failed
        ran += 1
        code, rep = audit(steps, reached, state, sys.stdout)
        ok = code == want
        if not ok:
            failed += 1
        print("%s %s (want exit %d, got %d)" % ("PASS" if ok else "FAIL", label, want, code))
        return rep

    case("every step reached, state current", all_names, {"current": "true"}, 0)
    rep = case("a gate with no marker fails", [n for n in all_names if n != gate_names[0]],
               {"current": "true"}, 1)
    ran += 1
    if any(gate_names[0] in line and "NOT REACHED" in line for line in rep):
        print("PASS the report names the gate that did not run")
    else:
        failed += 1
        print("FAIL the report did not name the gate that did not run")
    rep = case("a tree that matches its host excuses the gated steps", [n for n in all_names
                                                        if n not in ("The gate behind the state",
                                                                     "An action behind the state")],
               {"current": "true", "line": "host serves v900, tree holds v900"}, 0)
    ran += 1
    if any("NOT REACHED The gate behind the state" in line for line in rep):
        print("PASS the excused gate is still named")
    else:
        failed += 1
        print("FAIL the excused gate was not named")
    rep = case("a tree behind the host must reach the gated steps", [n for n in all_names
                                                        if n not in ("The gate behind the state",
                                                                     "An action behind the state")],
               {"current": "false", "line": "host serves v900, tree holds v874"}, 1)
    ran += 1
    if any("NOT REACHED The gate behind the state" in line for line in rep):
        print("PASS the step a behind tree failed to run is named")
    else:
        failed += 1
        print("FAIL the step a behind tree failed to run was not named")
    case("no state file excuses nothing", [n for n in all_names
                                           if n not in ("The gate behind the state",
                                                        "An action behind the state")], {}, 1)
    case("a marker for a step that is not here fails", all_names + ["A gate that was deleted"], {"current": "true"}, 1)
    noid = WORKFLOW.replace("        id: gate_always\n", "")
    open(wf, "w", encoding="utf-8").write(noid)
    code, _rep = audit(parse(wf), [s["name"] for s in parse(wf)], {"current": "true"}, sys.stdout)
    ran += 1
    if code == 1:
        print("PASS a run step with no id fails the audit")
    else:
        failed += 1
        print("FAIL a run step with no id was accepted (exit %d)" % code)
    open(wf, "w", encoding="utf-8").write(WORKFLOW)
    truncated = WORKFLOW.split("      - name: Every step says whether it ran")[0]
    open(wf, "w", encoding="utf-8").write(truncated)
    code, _rep = audit(parse(wf), all_names, {"current": "true"}, sys.stdout)
    ran += 1
    if code == 1:
        print("PASS a workflow that does not end with its audit fails")
    else:
        failed += 1
        print("FAIL a workflow that does not end with its audit was accepted (exit %d)" % code)
    print("self-test: %d/%d case(s)" % (ran - failed, ran))
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
