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

A REASON HAS TO NAME THE COST, and a comment is not a reason because it is a comment. Measured
2026-12-25: the rule accepted any comment longer than twelve characters, so "|| true  #             "
and "|| true  # not important" both passed, and forty-two of the sixty-seven lines carried a comment
whose worth was never read. A reason now says what decides instead, or why there is nothing to lose,
in at least four words and with one of the words a person uses for that: a verdict, a gate, a check,
a proof, a log, a listing, cleanup, an absent file, a summary, the exit code, what decides, what
matters, the fallback. The list is a floor, not a vocabulary test - a reason that says none of those
has not said what the failure would otherwise be taken for, which is the only thing this rule is for.

Exit 0 every "|| true" carries a reason that names the cost, 1 one does not and is named, and
--self-test proves both directions on a tree built for the purpose (a present but empty reason, a
whitespace reason, "ok", a bare "|| true", a comment that only mentions the pattern, an exempted
command substitution, and a substitution that is not exempted).
"""
import glob
import os
import re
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
    # Added 2026-12-25 with the reasons the code already carried, read off the branches that decide.
    (".github/workflows/build-iso.yml", "moved=$(printf",
     "a commit set with no path but proof/, docs/ or Markdown is the case this test looks for; grep "
     "exits 1 when nothing matches, and the empty answer is handled by the branch below, which stands "
     "the run down as not stale"),
    (".github/workflows/build-iso.yml", "ISO=$(find /tmp/iso",
     "the artifact may carry no ISO; the test on the next line is what decides, and it says "
     "COULD-NOT-MEASURE rather than passing an empty name on"),
    (".github/workflows/lang-fill-deploy.yml", "out=$(grep -rn 'REPLACE_WITH' .",
     "grep exits 1 when the worker directory holds no placeholder, which is the pass; the test on the "
     "next line is what decides"),
]


# What a reason says when it names the cost: what decides, or why nothing is lost. A reason that
# carries none of these words has not said what the failure would otherwise be taken for. Widened on
# 2026-12-25 against the tree's own forty-two reasons so that not one of them went red for its
# wording - "kvm-ready.py still has the last word", "the arrival marker is what matters here" and
# "the release is the fallback" are all reasons, and the first version of this list refused them.
COST_WORDS = re.compile(
    r"\b(verdict|decides|decided|decision|proof|gate|checks?|tests?|below|above|exit|rc|cleanup|"
    r"absent|none|empty|printed|print|log|logs|display|convenience|optional|summary|evidence|"
    r"artifact|diagnostic|informational|failure|cosmetic|skipped|harmless|matters|fallback|"
    r"last word)\b", re.I)
MIN_WORDS = 4

# A line that opens a YAML mapping or a list item, `- name:` included. Used to tell a key from a command.
YAML_KEY = re.compile(r"^(?:-\s*)?([A-Za-z_][\w-]*)\s*:")


def reason_ok(reason):
    """A reason names the cost, in words. Empty, whitespace and a single word are not reasons."""
    words = [w for w in re.findall(r"[A-Za-z][A-Za-z'\-]+", reason) if len(w) >= 3]
    return len(words) >= MIN_WORDS and bool(COST_WORDS.search(reason))


def scan(root=None):
    """(total, bad) over the workflows under root. A separate function so --self-test measures the
    same code the gate runs, on a tree it builds itself."""
    root = root or ROOT
    bad = []
    total = 0
    for path in sorted(glob.glob(os.path.join(root, ".github", "workflows", "*.yml"))):
        rel = os.path.relpath(path, root)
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
                # A YAML KEY IS NOT SHELL. Measured 2026-12-28: two steps were named 'Every "|| true" in a
                # workflow says what decides instead of the exit code' and this check refused both of them,
                # 2 of 77, because it reads the file as text and the pattern was inside the step's NAME.
                # A name is prose; nothing in it discards an exit code, and the alternative - renaming the
                # step to something less true - is the wrong fix. run: is exempt from the exemption, because
                # `run: cmd || true` is shell on one line and its reason belongs on that line.
                key = YAML_KEY.match(stripped)
                if key and key.group(1) != "run":
                    continue
                total += 1
                # A reason is a comment after the "|| true". YAML block scalars are shell, so a
                # trailing "# ..." is a shell comment and the line still runs.
                after = stripped.split("|| true", 1)[1].strip()
                if after.startswith("#") and reason_ok(after.lstrip("#").strip()):
                    continue
                if any(rel == f and line.strip().startswith(s) for f, s, _why in EXEMPT_INSIDE_SUBSTITUTION):
                    continue
                bad.append("%s:%d: %s" % (rel, number, stripped[:120]))
    return total, bad


def report(total, bad):
    if bad:
        print("FAIL: %d of %d \"|| true\" line(s) do not say what the failure would otherwise be taken for:" % (len(bad), total))
        for b in bad:
            print("       %s" % b)
        print("       Either drop it and let the step fail, or write the reason after it: what decides instead.")
        return 1
    print("all %d \"|| true\" line(s) carry a reason that names the cost" % total)
    return 0


def self_test():
    """Both directions, on a tree built here. A rule whose only evidence is the clean tree it passes
    is a rule nobody has watched refuse."""
    import tempfile
    cases = []
    with tempfile.TemporaryDirectory() as tmp:
        wf = os.path.join(tmp, ".github", "workflows")
        os.makedirs(wf)

        def write(name, body):
            with open(os.path.join(wf, name), "w", encoding="utf-8") as fh:
                fh.write(body)

        def case(name, body, want_red, needle=""):
            case_in(name, "t.yml", body, want_red, needle)

        def case_in(name, fname, body, want_red, needle=""):
            for stale in glob.glob(os.path.join(wf, "*.yml")):
                os.unlink(stale)
            write(fname, body)
            total, bad = scan(tmp)
            got_red = bool(bad)
            if got_red != want_red:
                cases.append((False, "%s -> %s, wanted %s" % (name, "red" if got_red else "green",
                                                              "red" if want_red else "green")))
            elif needle and not any(needle in b for b in bad):
                cases.append((False, "%s -> refused, but not naming %r: %s" % (name, needle, bad)))
            else:
                cases.append((True, "%s -> %s" % (name, "red" if got_red else "green")))

        run = '      - run: |\n'
        case("a reason that names the cost passes",
             run + '          ls -l "$D" || true  # a listing for a human; the checks below decide\n', False)
        case("a reason present but empty is refused",
             run + '          ls -l "$D" || true  #\n', True, "t.yml:2")
        case("a reason that is only whitespace is refused",
             run + '          ls -l "$D" || true  #            \n', True, "t.yml:2")
        case("a reason of one word is refused",
             run + '          ls -l "$D" || true  # ok\n', True, "t.yml:2")
        case("a comment that says nothing about the cost is refused",
             run + '          ls -l "$D" || true  # this is fine, do not worry\n', True, "t.yml:2")
        case("a bare || true is refused",
             run + '          ls -l "$D" || true\n', True, "t.yml:2")
        case("a comment line that mentions the pattern is not the pattern",
             run + '          # the || true here was removed because it hid a verdict\n'
                   '          echo hi\n', False)
        # The exemption is per file and per line, so this case writes the file the list names.
        case_in("an exempted command substitution passes", "android-proof.yml",
                run + '          NESTED="$(find /tmp -name x || true)"\n', False)
        case("a command substitution that is not exempted is refused",
             run + '          OTHER="$(ls /tmp/x || true)"\n', True, "t.yml:2")
        case("a step whose NAME mentions the pattern is not a discarded exit code",
             '      - name: Every "|| true" in a workflow says what decides instead\n'
             + run + '          ls -l "$D" || true  # a listing; the checks below decide\n', False)
        case("a one-line run: carrying a bare || true is still refused",
             '      - run: ls -l "$D" || true\n', True, "t.yml:1")
        case("one bad line among good ones is still refused",
             run + '          ls -l "$D" || true  # the log only; the exit below is the verdict\n'
                   '          cat /tmp/x || true\n', True, "t.yml:3")

    bad_cases = [c for c in cases if not c[0]]
    for ok_case, line in cases:
        print(("PASS self-test: " if ok_case else "FAIL self-test: ") + line)
    if bad_cases:
        print("SELF-TEST FAILED: %d of %d cases did not behave" % (len(bad_cases), len(cases)))
        return 1
    print("SELF-TEST PASS: %d cases - a reason that names the cost passes, and an empty, whitespace, "
          "one-word or costless reason, a bare || true, and an unexempted substitution are each "
          "refused by name" % len(cases))
    return 0


KNOWN = ("--self-test", "--root")


def main(argv):
    # A FLAG THIS TOOL DOES NOT KNOW IS REFUSED, NOT IGNORED. Measured 2026-12-28: a lane ran this with --dir, which
    # this script has never had, and it silently re-scanned the repository and printed "all 75 ... carry a reason" - a
    # plausible number from the wrong tree, answering confidently about something nobody asked. A tool that ignores an
    # unknown flag is worse than one that refuses it, because the refusal is visible and the wrong answer is not.
    unknown = [a for a in argv if a.startswith("-") and a not in KNOWN]
    if unknown:
        sys.stderr.write("REFUSED: unknown flag(s) %s. This tool knows %s only. A flag it does not know would be "
                         "ignored, and an ignored flag answers a question about a tree nobody named.\n"
                         % (", ".join(unknown), " and ".join(KNOWN)))
        return 2
    if "--self-test" in argv:
        return self_test()
    root = ROOT
    if "--root" in argv:
        if argv.index("--root") + 1 >= len(argv):
            sys.stderr.write("REFUSED: --root needs a directory after it\n")
            return 2
        root = argv[argv.index("--root") + 1]
    total, bad = scan(root)
    return report(total, bad)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
