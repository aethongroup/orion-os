#!/usr/bin/env python3
"""A workflow may not throw away a step's exit code without saying why.

On 2026-12-19 android-proof.yml ended its proof step with "|| true", and run 50493119929 went
green with "CLAIM failed android-binder" printed underneath it. That is not a check that cannot
see its subject; it is a check whose failure is discarded by the line that runs it, and every
green run of that workflow before it was worth nothing.

Thirty such lines existed in .github/workflows that day. Four were verdicts on steps that run a
proof; twenty-six were cleanup, listings, detectors and a screenshot fallback, and those are
fine. The rule this enforces is the one that tells them apart: a "|| true" may stay only if the
same line carries a comment saying why the failure is not a verdict. The words are the point -
a reader should not have to reconstruct intent from a git history.

A "|| true" inside $( ) is a different shape (it usually means "this command may legitimately
find nothing"), and it cannot carry a comment on the same line, so it is exempted by name here
with its reason. There are none today; the one that existed was rewritten to "|| echo 0".

Exit 0 every "|| true" carries its reason, 1 one does not and is named.
"""
import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# (file, the line as written, why it is allowed). A comment cannot live inside $( ), which is the
# only reason this list exists; everything else belongs on the line itself.
# A "|| true" inside a command substitution cannot carry a trailing "#" reason - the closing
# quote comes first - so the reason for these is recorded here instead, where it can still be read.
EXEMPT_INSIDE_SUBSTITUTION = [
    # The three below cannot carry a trailing comment: the closing quote of $( ) comes before it.
    (".github/workflows/android-proof.yml", 'NESTED="$(find',
     "a state archive may not have been written; an empty answer falls through to the checks below, "
     "which decide whether the restore is usable"),
    (".github/workflows/android-proof.yml", 'DUP_LINE="$(grep -o',
     "the status file may carry no duplication row; an empty answer means 'none reported', and the "
     "warning is only emitted when the row exists"),
    (".github/workflows/android-proof.yml", 'STOP_STATE="$(grep -o',
     "the status file may carry no stop state; an empty answer matches none of the states compared "
     "below, which is the correct answer for a run that never reached them"),
    (".github/workflows/android-proof.yml", 'wrote="$(jq -r',
     "the verdict file may be absent or unreadable; an empty answer is handled by the comparison "
     "on the next line, which treats it as 'not this run'"),
    # The ISO's name is read from whatever is on disk, and at this point nothing may be: a run that
    # fetches the disc has not written it yet. The next line falls back to brand.env's name and the
    # line after that is what decides, so an empty answer here is a step, not a verdict.
    (".github/workflows/android-proof.yml", "ISO_NAME=$(ls -1 output/*.iso",
     "the ISO may not be on disk yet; the next line falls back to build/iso-name.sh and the step "
     "after it decides"),
    (".github/workflows/desktop-install-window.yml", "ISO_NAME=$(ls -1 /tmp/iso/*.iso",
     "the fetched ISO may not be on disk yet; the next line falls back to build/iso-name.sh and the "
     "step after it decides"),
    (".github/workflows/install-entry-window.yml", "ISO_NAME=$(ls -1 /tmp/iso/*.iso",
     "the fetched ISO may not be on disk yet; the next line falls back to build/iso-name.sh and the "
     "step after it decides"),
]


def main():
    bad = []
    total = 0
    for path in sorted(glob.glob(os.path.join(ROOT, ".github", "workflows", "*.yml"))):
        rel = os.path.relpath(path, ROOT)
        with open(path, encoding="utf-8") as fh:
            for number, line in enumerate(fh.read().splitlines(), 1):
                if "|| true" not in line:
                    continue
                stripped = line.strip()
                # A comment line that talks about the pattern is not the pattern. This check's
                # own first run failed on the sentence in android-proof.yml that explains why the
                # "|| true" there was removed, which is the sort of red that teaches people to
                # ignore a check.
                if stripped.startswith("#"):
                    continue
                total += 1
                # A reason is a comment after the "|| true". YAML block scalars are shell, so a
                # trailing "# ..." is a shell comment and the line still runs.
                after = stripped.split("|| true", 1)[1].strip()
                if after.startswith("#") and len(after) > 12:
                    continue
                if any(rel == f and line.strip().startswith(s) for f, s, _why in EXEMPT_INSIDE_SUBSTITUTION):
                    continue
                bad.append("%s:%d: %s" % (rel, number, stripped[:120]))
    if bad:
        print("FAIL: %d of %d \"|| true\" line(s) say nothing about why:" % (len(bad), total))
        for b in bad:
            print("       %s" % b)
        print("       Either drop it and let the step fail, or write the reason after it.")
        return 1
    print("all %d \"|| true\" line(s) carry their reason" % total)
    return 0


if __name__ == "__main__":
    sys.exit(main())
