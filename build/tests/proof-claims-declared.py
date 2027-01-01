#!/usr/bin/env python3
"""Every claim android-proof.sh writes is declared, and every declared claim is written.

Why this file exists. Run 53106075618 proved two rows the harness then disowned:

    unmeasured|harness|the harness could not measure this run (claims written that this stage
    never declared: android-frame-a4-opened android-frame-a5-running, line 1370)

The run was right and the check was wrong: frame_changed writes a row every time it is called, both
calls sit on the measure path, and neither name was in CLAIMS_MEASURE. A harness that fails on its
own bookkeeping teaches people to ignore the harness, which costs more than the rows it protects.

So the two lists are compared here, in both directions, against the script itself:

    python3 build/tests/proof-claims-declared.py
    python3 build/tests/proof-claims-declared.py --self-test
"""
import os
import re
import sys

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "android-proof.sh")


def declared(text):
    names = set()
    for m in re.finditer(r'^CLAIMS_(?:BOOT|MEASURE|OPTIONAL)="([^"]*)"', text, re.M):
        names.update(m.group(1).split())
    return names


def written(text):
    names = set()
    for line in text.splitlines():
        code = line.split("#", 1)[0] if line.lstrip().startswith("#") else line
        if line.lstrip().startswith("#"):
            continue
        for m in re.finditer(r'claim\s+(?:proven|failed|unmeasured)\s+"([^"]+)"', code):
            if "$" not in m.group(1):
                names.add(m.group(1))
        for m in re.finditer(r'\bframe_changed\s+(\S+)\s+(\S+)', code):
            if "$" not in m.group(1):
                names.add("android-frame-" + m.group(1))
    return names


def check(text):
    d, w = declared(text), written(text)
    fails = []
    for n in sorted(w - d):
        fails.append("android-proof.sh writes the claim %r and no stage declares it, so the harness "
                     "will disown a row the run measured" % n)
    for n in sorted(d - w):
        fails.append("a stage declares the claim %r and android-proof.sh never writes it, so the run "
                     "will be stopped for a row it cannot produce" % n)
    return fails


def self_test():
    with open(SCRIPT, encoding="utf-8") as fh:
        good = fh.read()
    if check(good):
        print("FAIL the real script does not pass its own check: %s" % check(good)[0])
        return 1
    print("PASS the declared and written claim lists agree")
    mutations = [
        ("a frame row drops out of the declaration", lambda t: t.replace(
            " android-frame-a4-opened", "", 1)),
        ("a written claim is declared nowhere", lambda t: t.replace(
            'claim proven "android-apk-in-image"', 'claim proven "android-apk-elsewhere"', 1)),
    ]
    for name, mutate in mutations:
        bad = mutate(good)
        if bad == good:
            print("FAIL the mutation %r changed nothing, so this case proves nothing" % name)
            return 1
        got = check(bad)
        if got:
            print("PASS %s -> refused: %s" % (name, got[0][:110]))
        else:
            print("FAIL %s -> the check passed a script whose lists disagree" % name)
            return 1
    print("PASS: a claim written but not declared, and one declared but not written, are both refused")
    return 0


def main(argv):
    if "--self-test" in argv[1:]:
        return self_test()
    with open(SCRIPT, encoding="utf-8") as fh:
        text = fh.read()
    fails = check(text)
    for f in fails:
        print("FAIL: %s" % f)
    if fails:
        return 1
    print("PASS: every claim android-proof.sh writes is declared by a stage, and every declared claim "
          "is written - the harness cannot fail on its own bookkeeping")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
