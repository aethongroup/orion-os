#!/usr/bin/env python3
"""What the language gate's own files say, as fields the verdict file can carry honestly.

Three states, and they must not read as each other:

  refused      gate-exit.txt exists with a non-zero exit: the gate ran and refused, and the last refusal line
               is quoted beside the step it came from.
  no-refusal   gate-no-refusal.txt exists: the gate ran and refused nothing. The field says so, with the pass
               line the gate printed, instead of quoting a refusal that did not happen.
  absent       neither file: no gate verdict artifact reached the job at all, so nothing is known.

Measured 2026-12-27 on run 52088415842: the verdict file recorded gate_exit "1" and the 59-gap refusal line
for step 27, while the run record said that same step succeeded. A file that names a refusal for a step the
run says passed is worse than an empty field, because a reader trusts the file.

    python3 build/gate-verdict-fields.py --dir /tmp/lang-gate-verdict
    python3 build/gate-verdict-fields.py --selftest
"""
import argparse
import os
import sys


def read(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        return None


def fields(directory):
    """The three states, as the keys proof/iso-last-run.json carries."""
    exit_path = os.path.join(directory, "gate-exit.txt")
    pass_path = os.path.join(directory, "gate-no-refusal.txt")
    step = read(os.path.join(directory, "gate-step.txt"))
    code = read(exit_path)
    if code is not None:
        out = {
            "gate_exit": code,
            "gate_exit_is": ("the exit of the step named in gate_exit_step, and of no other step; it is not the"
                             " verdict of every language check in this build"),
            "gate_exit_step": step or "not recorded by the gate (the artifact carries no gate-step.txt)",
        }
        if code not in ("", "0"):
            out["gate_last_line"] = (read(os.path.join(directory, "gate-last-line.txt")) or "")[:500]
        return out
    passed = read(pass_path)
    if passed is not None:
        return {
            "gate_exit": "0",
            "gate_exit_is": ("the gate ran and refused nothing; this is not a number, because there was no"
                             " refusal to record"),
            "gate_exit_step": step or "not recorded by the gate (the artifact carries no gate-step.txt)",
            "gate_no_refusal": passed[:500] or "the gate ran and printed no line",
        }
    return {
        "gate_exit": None,
        "gate_exit_is": ("not written: no gate verdict artifact reached this job, so no gate ran or none"
                         " reported - a missing value, not a passing one"),
    }


def selftest():
    import tempfile
    failures = []
    with tempfile.TemporaryDirectory() as tmp:
        def plant(files):
            for name in os.listdir(tmp):
                os.unlink(os.path.join(tmp, name))
            for name, text in files.items():
                open(os.path.join(tmp, name), "w", encoding="utf-8").write(text)

        plant({"gate-exit.txt": "1\n",
               "gate-step.txt": "Every key the selected shell can show exists in its language packs\n",
               "gate-last-line.txt": "FAIL: 59 (pack, key) gap(s) for drawn keys: ab_boot_host, ab_sub\n"})
        got = fields(tmp)
        if got.get("gate_exit") != "1" or "59 (pack, key)" not in (got.get("gate_last_line") or ""):
            failures.append("a refusal did not carry its exit and its last refusal line: %r" % (got,))

        plant({"gate-no-refusal.txt": "PASS: every drawn key is in every pack, on the frozen list, or on the dated"
                                      " waiver above\n",
               "gate-step.txt": "Every key the selected shell can show exists in its language packs\n"})
        got = fields(tmp)
        if got.get("gate_exit") != "0" or got.get("gate_last_line") is not None:
            failures.append("a passing gate carried a refusal: %r" % (got,))
        if "refused nothing" not in (got.get("gate_exit_is") or ""):
            failures.append("a passing gate did not say it refused nothing: %r" % (got,))
        if "PASS" not in (got.get("gate_no_refusal") or ""):
            failures.append("a passing gate did not carry its own pass line: %r" % (got,))

        plant({})
        got = fields(tmp)
        if got.get("gate_exit") is not None or "no gate verdict artifact" not in (got.get("gate_exit_is") or ""):
            failures.append("an absent artifact did not read as missing rather than as a pass: %r" % (got,))

    for failure in failures:
        print("FAIL: %s" % failure, file=sys.stderr)
    if failures:
        return 1
    print("PASS: a refusal carries its exit and its last refusal line, a gate that refused nothing says so with its"
          " own pass line and no refusal, and an absent artifact reads as missing rather than as either")
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", help="the directory the gate-verdict artifact was downloaded into")
    ap.add_argument("--selftest", action="store_true")
    args = ap.parse_args()
    if args.selftest:
        return selftest()
    if not args.dir:
        ap.error("--dir or --selftest")
    import json
    print(json.dumps(fields(args.dir), indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
