#!/usr/bin/env python3
"""Apply the declared shell patches to a shell tree that was already vendored.

A BASE IS GENERATED, AND A PIN IS A BASE. build/shell-patches/*.patch are applied by
fetch-shell.py when it re-vendors the shell. build.sh has two branches: the one that fetches
runs that apply, and the one that takes CI's preflight-checked pin does not - so a patch
declared after the last re-vendor was never applied by a pinned build, and verify-shell.py
then refused the image with

    SHELL PROVENANCE FAILED: build/shell-patches/0003-... does not reverse-apply to the
    shipped index.html

Measured 2026-12-28 on run 52272683544: index.html was 62a09f07, exactly 0002's post-image and
exactly the upstream 0003 declares, because the log line "== packing the selected,
preflight-checked shell pin ==" is the branch that never runs fetch-shell.py. The refusal was
correct; the branch was the defect. A branch that skips the thing the other branch does has to
prove it, not assume the pin already carries the chain.

This is that proof, and it is idempotent by construction: a patch that reverse-applies is
already in the tree and is left alone; a patch that applies forward is applied; a patch that
does neither stops the build by name, with the patch tool's own words, instead of leaving a
tree that is half the chain.

It writes the same records fetch-shell.py writes, because a page whose digest moved and a
record that did not is the next refusal: SHELL-PROVENANCE.json's files[] and patches[], and
build.json's digest, which the ISO check compares against the packed page.

usage: build/apply-declared-patches.py [--shell DIR] [--patches DIR] [--dry-run] [--self-test]
exit:  0 the chain is in the tree (applied here or already there), 1 a patch refuses, 2 usage
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_SHELL = os.path.join(ROOT, "build/live/includes.chroot/usr/share/orion/shell")
DEFAULT_PATCHES = os.path.join(ROOT, "build/shell-patches")


def sha(path):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def targets_of(patch_file):
    out = []
    with open(patch_file, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if line.startswith("+++ "):
                t = line[4:].strip().split("\t")[0]
                if t.startswith("b/"):
                    t = t[2:]
                out.append(t)
    return out


def patch_cmd(shell, patch_file, reverse=False, dry=False):
    # NO FUZZ. `patch` will drop a context line to make a hunk fit and still exit 0 - measured
    # 2026-12-28 on a three-line fixture, where a patch whose context was nowhere in the file
    # "succeeded at 1 with fuzz 1". A patch passed through something that stripped indentation is
    # exactly that case, and the parent's rule is that such a path is not usable for patches.
    cmd = ["patch", "--batch", "--fuzz=0", "-p1"]
    if reverse:
        cmd.append("-R")
    if dry:
        cmd.append("--dry-run")
    cmd += ["-i", os.path.abspath(patch_file)]
    return subprocess.run(cmd, cwd=shell, capture_output=True, text=True)


def apply_chain(shell, patches_dir, dry_run=False):
    """Bring the tree up to the declared chain. Returns (applied, already, problems)."""
    prov_path = os.path.join(shell, "SHELL-PROVENANCE.json")
    try:
        prov = json.load(open(prov_path, encoding="utf-8"))
    except (OSError, ValueError):
        prov = {}
    files = prov.get("files") or {}
    known = {r.get("path"): r for r in (prov.get("patches") or [])}
    applied, already, problems = [], [], []
    for name in sorted(os.listdir(patches_dir)) if os.path.isdir(patches_dir) else []:
        if not name.endswith(".patch"):
            continue
        path = os.path.join(patches_dir, name)
        rel = os.path.relpath(path, ROOT)
        names = targets_of(path)
        missing = [n for n in names if not os.path.isfile(os.path.join(shell, n))]
        if not names or missing:
            problems.append("%s names %s, which the tree does not carry"
                            % (rel, ", ".join(missing) or "no file at all"))
            continue
        # "ALREADY THERE" CANNOT BE READ OFF AN EXIT CODE. `patch -R --dry-run` exits 0 on a tree that
        # has NOT had the patch applied: it prints "Unreversed patch detected!  Ignoring -R." and then
        # applies the patch forward in the dry run. Measured 2026-12-28 on a three-line fixture. So the
        # reverse is only evidence when the tool did not ignore it, and the forward run is the other
        # half: GNU patch says "Reversed (or previously applied) patch detected" when the patch is
        # already in the file.
        rev = patch_cmd(shell, path, reverse=True, dry=True)
        rev_out = rev.stdout + rev.stderr
        fwd = patch_cmd(shell, path, dry=True)
        fwd_out = fwd.stdout + fwd.stderr
        if rev.returncode == 0 and "Ignoring -R" not in rev_out:
            already.append(rel)
            continue
        if "Reversed (or previously applied) patch detected" in fwd_out:
            already.append(rel)
            continue
        if fwd.returncode != 0:
            problems.append("%s applies neither forward nor in reverse to this tree, so the chain "
                            "is broken at this patch and nothing after it was tried:\n%s"
                            % (rel, fwd_out.strip()[:800]))
            break
        if dry_run:
            applied.append(rel + " (would apply)")
            continue
        before = {}
        for target in names:
            p = os.path.join(shell, target)
            if os.path.isfile(p):
                before[target] = sha(p)
        run = patch_cmd(shell, path)
        if run.returncode != 0:
            problems.append("%s passed its dry run and then failed to apply:\n%s"
                            % (rel, (run.stdout + run.stderr).strip()[:800]))
            break
        rec = dict(known.get(rel) or {})
        rec["path"] = rel
        rec["files"] = names
        rec["file"] = names[0]
        upstream = before.get(names[0]) or ""
        for target in names:
            p = os.path.join(shell, target)
            body = open(p, "rb").read()
            prev = files.get(target) or {}
            files[target] = {"sha256": hashlib.sha256(body).hexdigest(), "bytes": len(body),
                             "upstream_sha256": before.get(target) or prev.get("upstream_sha256") or ""}
        rec["upstream_sha256"] = upstream
        rec["sha256"] = sha(path)
        if rel not in known:
            prov.setdefault("patches", []).append(rec)
        else:
            for i, r in enumerate(prov.get("patches") or []):
                if r.get("path") == rel:
                    prov["patches"][i] = rec
        bj_path = os.path.join(shell, "build.json")
        if "index.html" in names and os.path.isfile(bj_path):
            try:
                with open(bj_path, encoding="utf-8") as fh:
                    bj = json.load(fh)
                bj["digest"] = files["index.html"]["sha256"]
                bj["bytes"] = files["index.html"]["bytes"]
                with open(bj_path, "w", encoding="utf-8") as fh:
                    json.dump(bj, fh, indent=1)
                    fh.write("\n")
                files["build.json"] = {"sha256": sha(bj_path), "bytes": os.path.getsize(bj_path)}
            except (OSError, ValueError) as exc:
                problems.append("cannot update build.json after patching %s: %s" % (rel, exc))
        applied.append("%s (%s -> %s)" % (rel, upstream[:16] or "unrecorded",
                                          files[names[0]]["sha256"][:16]))
    if applied and not dry_run and not problems:
        prov["files"] = files
        with open(prov_path, "w", encoding="utf-8") as fh:
            json.dump(prov, fh, indent=1, sort_keys=True)
            fh.write("\n")
    return applied, already, problems


def self_test():
    """Two trees: one that needs the patch, one that already has it, and one patch that is mangled."""
    fails = []
    with tempfile.TemporaryDirectory(prefix="declared-chain-") as td:
        shell = os.path.join(td, "shell")
        patches = os.path.join(td, "patches")
        os.makedirs(shell)
        os.makedirs(patches)
        open(os.path.join(shell, "index.html"), "w").write("one\ntwo\nthree\n")
        open(os.path.join(patches, "0001-a.patch"), "w").write(
            "--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n")
        applied, already, problems = apply_chain(shell, patches)
        if problems or len(applied) != 1 or already:
            fails.append("a patch that is not in the tree must be applied once: %r %r %r"
                         % (applied, already, problems))
        if open(os.path.join(shell, "index.html")).read() != "one\nTWO\nthree\n":
            fails.append("the patch was reported applied and the file is unchanged")
        applied, already, problems = apply_chain(shell, patches)
        if applied or problems or len(already) != 1:
            fails.append("a second run must apply nothing and name the patch as already there: "
                         "%r %r %r" % (applied, already, problems))
        # A patch cut against a page this tree does not have: its context line is not in the file, so
        # neither direction applies. That is the shape of a chain broken by an edited base.
        open(os.path.join(patches, "0002-b.patch"), "w").write(
            "--- a/index.html\n+++ b/index.html\n@@ -1,3 +1,3 @@\n alpha\n-TWO\n+2\n omega\n")
        open(os.path.join(shell, "index.html"), "w").write("one\ntwo\nthree\n")
        applied, already, problems = apply_chain(shell, patches)
        if not problems or "0002-b.patch" not in problems[0]:
            fails.append("a patch that cannot apply must stop the chain by name: %r" % (problems,))
    for f in fails:
        print("FAIL " + f)
    print("%s %d/%d self-test case(s) passed"
          % ("PASS" if not fails else "FAIL", 3 - len(fails), 3))
    return 1 if fails else 0


def main(argv):
    if "--self-test" in argv:
        return self_test()
    shell = DEFAULT_SHELL
    patches = DEFAULT_PATCHES
    dry = "--dry-run" in argv
    for i, a in enumerate(argv):
        if a == "--shell" and i + 1 < len(argv):
            shell = argv[i + 1]
        if a == "--patches" and i + 1 < len(argv):
            patches = argv[i + 1]
    if not os.path.isdir(shell):
        print("COULD-NOT-RUN: the shell tree %s is not there, so nothing is claimed about the chain"
              % shell)
        return 2
    applied, already, problems = apply_chain(shell, patches, dry_run=dry)
    for line in applied:
        print("applied: " + line)
    for line in already:
        print("already in the tree: " + line)
    if problems:
        for p in problems:
            print("REFUSED: " + p)
        print("the declared chain is not in the tree, and the build stops here rather than shipping "
              "a page that carries some of it")
        return 1
    print("declared chain: %d applied here, %d already in the tree - every declared patch is in "
          "the pinned shell" % (len(applied), len(already)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
