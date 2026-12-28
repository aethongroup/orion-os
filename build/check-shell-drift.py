#!/usr/bin/env python3
"""Is the pinned shell the shell orion-web has now?

WHAT WENT WRONG. On 2026-12-28 the ISO graded the vendored shell - a byte-for-byte copy of the deployed page tree,
pinned in SHELL-PROVENANCE.json - while orion-web had moved past it. The panel's fix had landed upstream; the image
shipped the bytes before it. build/verify-shell.py catches a copy that is WRONG (a shipped file whose bytes are not
what the re-vendor recorded). Nothing caught a copy that is merely OLD, and this asks that question.

ASK THE SOURCE, NOT THE SITE. build/check-pin-freshness.py prints the pin's page_stamp beside the live host's and
never fails, on purpose: a twenty-minute cron against a site that deploys every half hour is always a stamp behind,
and a gate that reds on a normal Tuesday trains its reader to ignore it. The question that has an answer is whether
the SOURCE REPOSITORY has changed the files this pin ships since the commit the pin names - so this compares commits,
not stamps, and only this refuses a build.

SHIPPED FILES ONLY. The pathspec is the pin's own files map: a commit touching tools/, tests or docs moved nothing
the image carries and must not red the build. A commit touching index.html or lang/en.json must.

A HOLD IS NAMED. The pin is not moved by hand as part of a fix - a pin that moves inside a fix grades itself. A
change that is deliberately not shipped is declared in build/vendor-withheld.json by commit id with a reason, and the
run says so by name. An entry that no longer matches an outstanding commit fails too, so a declaration cannot rot
into a permanent excuse.

  python3 build/check-shell-drift.py --source DIR [--ref REF] [--declaration PATH] [--print-only]
  python3 build/check-shell-drift.py --self-test

exit 0  the pin carries every change to a shipped file, or each outstanding one is declared withheld
exit 1  the pin is behind on shipped files and the run would grade the older bytes
exit 3  the source could not be read, so how far behind the pin is was NOT measured - which is not a pass
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROV = os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell/SHELL-PROVENANCE.json")
DECLARATION = os.path.join(HERE, "vendor-withheld.json")
KNOWN_FLAGS = {"--source": 1, "--ref": 1, "--declaration": 1, "--print-only": 0, "--self-test": 0}


def git(source, *args):
    r = subprocess.run(["git", "-C", source] + list(args), capture_output=True, text=True)
    return r.returncode, r.stdout, r.stderr


def load(path, what):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh), None
    except FileNotFoundError:
        return None, "%s is not there (%s)" % (what, path)
    except ValueError as exc:
        return None, "%s is not JSON (%s: %s)" % (what, path, exc)


def outstanding(source, ref, pin_commit, paths):
    """[(commit, subject, [shipped files it changed])] between the pin and the source's head.

    One git call, one pathspec made of the pin's own files map. A commit that changed no shipped file cannot appear
    here, which is the whole of rule (b): tools, tests and docs move the source without moving the image.
    """
    fmt = "%x00%H%x00%s"
    rc, out, err = git(source, "log", "--name-only", "--format=" + fmt, "%s..%s" % (pin_commit, ref), "--", *paths)
    if rc != 0:
        return None, err.strip() or "git log exited %d" % rc
    commits, cur = [], None
    for line in out.splitlines():
        if line.startswith("\x00"):
            _, sha, subject = line.split("\x00", 2)
            cur = [sha, subject, []]
            commits.append(cur)
        elif line.strip() and cur is not None:
            cur[2].append(line.strip())
    return [(c[0], c[1], c[2]) for c in commits], None


def measure(source, ref, pin, paths):
    """The pin's commit and the source's head, or a reason this cannot be measured."""
    rc, _, _ = git(source, "rev-parse", "--git-dir")
    if rc != 0:
        return None, "%s is not a git checkout" % source
    rc, head, _ = git(source, "rev-parse", "--verify", "%s^{commit}" % ref)
    if rc != 0:
        return None, "the source has no commit %s" % ref
    head = head.strip()
    rc, _, _ = git(source, "cat-file", "-e", "%s^{commit}" % pin)
    if rc != 0:
        return None, "the pin names commit %s, which this source does not carry (a shallow or partial clone reads as " \
                     "a pin that is not behind, so it is refused rather than trusted)" % pin
    rc, _, _ = git(source, "merge-base", "--is-ancestor", pin, head)
    if rc != 0:
        return None, "the pin's commit %s is not an ancestor of %s, so what changed since it cannot be measured" \
                     % (pin[:9], head[:9])
    return head, None


def run(source=None, ref=None, declaration_path=None, print_only=False):
    prov, err = load(PROV, "SHELL-PROVENANCE.json")
    if err:
        print("COULD-NOT-RUN: " + err)
        return 3
    repo = prov.get("repo") or "orion-web"
    pin = prov.get("commit")
    stamp = prov.get("page_stamp") or prov.get("stamp") or "?"
    paths = sorted((prov.get("files") or {}).keys())
    if not pin or not paths:
        print("COULD-NOT-RUN: SHELL-PROVENANCE.json names no commit or ships no files, so there is nothing to compare")
        return 3
    if not source:
        print("pin freshness: not measured (no source checkout in this step) - the vendored shell is %s at %s, and "
              "whether %s has changed a shipped file since it was not measured" % (stamp, pin[:9], repo))
        return 3
    head, err = measure(source, ref or "HEAD", pin, paths)
    if err:
        print("pin freshness: not measured (%s)" % err)
        return 3
    commits, err = outstanding(source, head, pin, paths)
    if err:
        print("pin freshness: not measured (the source's history could not be read: %s)" % err)
        return 3
    decl, derr = (None, None)
    if declaration_path and os.path.isfile(declaration_path):
        decl, derr = load(declaration_path, "the withheld declaration")
        if derr:
            print("COULD-NOT-RUN: " + derr)
            return 3
    withheld = {}
    for entry in decl or []:
        withheld[entry.get("commit")] = (entry.get("reason") or "").strip()
    changed = sorted({p for _, _, files in commits for p in files})
    live = [c for c in commits if c[0] not in withheld]
    print("pin freshness: page_stamp %s at %s; %s main is %s; %d commit(s) since the pin touched %d shipped file(s)"
          % (stamp, pin[:9], repo, head[:9], len(commits), len(changed)))
    for sha, subject, files in commits:
        if sha in withheld:
            print("  WITHHELD %s %s (%s)" % (sha[:9], subject, ", ".join(sorted(files)[:4])))
            print("      withheld because: %s" % withheld[sha])
        else:
            print("  OUTSTANDING %s %s (%s)" % (sha[:9], subject, ", ".join(sorted(files)[:4])))
    problems = []
    for sha, reason in withheld.items():
        if sha not in {c[0] for c in commits}:
            problems.append("build/vendor-withheld.json withholds %s, which is not an outstanding commit - the entry has "
                            "rotted and must be deleted" % str(sha)[:9])
        if not reason:
            problems.append("build/vendor-withheld.json withholds %s with no reason" % str(sha)[:9])
    if live:
        problems.append("the vendored shell is %d commit(s) behind %s main (%s -> %s), and these shipped files changed: "
                        "%s. This run would have graded the vendored bytes."
                        % (len(live), repo, pin[:9], head[:9], ", ".join(changed)))
    for p in problems:
        print("PROBLEM: " + p)
    if problems and not print_only:
        print("REFUSED: the vendored shell is not the source's shell. Re-vendor the shell in its own commit - a pin that "
              "moves inside a fix grades itself - or declare the commits withheld by id with a reason in "
              "build/vendor-withheld.json.")
        return 1
    if problems:
        print("NOTE: printed only, as a scheduled run does: this would refuse an ISO build, and it did not fail this one.")
        return 0
    print("ok: the pin carries every change to a shipped file since %s" % pin[:9])
    return 0


def self_test():
    ok = bad = 0

    def want(cond, what):
        nonlocal ok, bad
        if cond:
            ok += 1
            print("PASS " + what)
        else:
            bad += 1
            print("FAIL " + what)

    global PROV, DECLARATION
    real_prov, real_decl = PROV, DECLARATION
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "src")
        os.makedirs(src)
        for args in (("init", "-q"), ("config", "user.email", "t@t"), ("config", "user.name", "t")):
            git(src, *args)
        open(os.path.join(src, "index.html"), "w").write("page v1\n")
        os.makedirs(os.path.join(src, "docs"))
        open(os.path.join(src, "docs", "readme.md"), "w").write("notes\n")
        git(src, "add", "-A")
        git(src, "commit", "-qm", "the page, first version")
        pin = git(src, "rev-parse", "HEAD")[1].strip()
        PROV = os.path.join(td, "prov.json")
        DECLARATION = os.path.join(td, "decl.json")
        json.dump({"repo": "aethongroup/orion-web", "commit": pin, "page_stamp": "orion-web-vTEST",
                   "files": {"index.html": {"sha256": "0" * 64}}}, open(PROV, "w"))
        want(run(src) == 0, "a pin at the source's head is in step")
        want(run(None) == 3, "no source checkout is NOT MEASURED, not a pass")
        open(os.path.join(src, "docs", "readme.md"), "w").write("notes, second edition\n")
        git(src, "add", "-A")
        git(src, "commit", "-qm", "docs: a note nobody ships")
        want(run(src) == 0, "a commit touching only docs does not red the build")
        open(os.path.join(src, "index.html"), "w").write("page v2\n")
        git(src, "add", "-A")
        git(src, "commit", "-qm", "the page, second version")
        moved = git(src, "rev-parse", "HEAD")[1].strip()
        want(run(src) == 1, "a commit touching a shipped file refuses the build")
        json.dump([{"commit": moved, "reason": "held until the image's own theme is ready"}], open(DECLARATION, "w"))
        want(run(src, declaration_path=DECLARATION) == 0, "the same commit declared withheld with a reason passes")
        want(run(src, declaration_path=DECLARATION, print_only=True) == 0, "--print-only never fails the run")
        json.dump([{"commit": "0" * 40, "reason": "stale"}], open(DECLARATION, "w"))
        want(run(src, declaration_path=DECLARATION) == 1, "a declaration naming a commit that is not outstanding fails")
        json.dump({"repo": "aethongroup/orion-web", "commit": "f" * 40, "page_stamp": "orion-web-vTEST",
                   "files": {"index.html": {"sha256": "0" * 64}}}, open(PROV, "w"))
        want(run(src) == 3, "a pin commit the source does not carry is NOT MEASURED, never 'in step'")
    PROV, DECLARATION = real_prov, real_decl
    print("check-shell-drift self-test: %d passed, %d failed" % (ok, bad))
    return bad


def main(argv):
    flags, i = {}, 0
    while i < len(argv):
        a = argv[i]
        if a not in KNOWN_FLAGS:
            sys.stderr.write("REFUSED: unknown flag %s. This check knows %s only.\n"
                             % (a, ", ".join(sorted(KNOWN_FLAGS))))
            return 2
        n = KNOWN_FLAGS[a]
        flags[a] = argv[i + 1] if n else True
        i += 1 + n
    if "--self-test" in flags:
        return 1 if self_test() else 0
    return run(source=flags.get("--source"), ref=flags.get("--ref"),
               declaration_path=flags.get("--declaration", DECLARATION),
               print_only=bool(flags.get("--print-only")))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
