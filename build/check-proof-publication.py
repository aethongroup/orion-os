#!/usr/bin/env python3
"""Does the proof publish its verdict somewhere a plain clone can read?

On 2026-12-21 the android proof run 50681236366 failed at "Boot it with no network and install the
APK" and nothing about that failure could be read from outside: the artifact answered HTTP 401 to
an anonymous reader and the log bundle answered 403. A proof whose verdict only exists inside a
run is a proof nobody can check, so the verdict is now committed to the branch as
proof/last-run.json and the frames are attached to a release. This gate holds that shape in place:
it reads the workflow and the writer, and runs the writer to see what it would say.

Run: build/check-proof-publication.py [--root DIR] [--self-test]
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

FAIL = []


def check(ok, name, detail=""):
    if ok:
        print("  ok   %s" % name)
    else:
        print("  FAIL %s%s" % (name, (" - " + detail) if detail else ""))
        FAIL.append(name)
    return ok


def read(path):
    try:
        with open(path, encoding="utf-8") as handle:
            return handle.read()
    except OSError:
        return ""


def run_writer(root, claims_text, rc):
    """Run the verdict writer the way the proof does, and return the document it wrote."""
    work = tempfile.mkdtemp()
    try:
        claims = os.path.join(work, "claims.txt")
        with open(claims, "w", encoding="utf-8") as handle:
            handle.write(claims_text)
        frames = os.path.join(work, "frames")
        os.makedirs(frames)
        open(os.path.join(frames, "a2-session.png"), "w").close()
        out = os.path.join(work, "last-run.json")
        done = subprocess.run(
            [sys.executable, os.path.join(root, "build", "write-proof-verdict.py"),
             "--claims", claims, "--rc", str(rc), "--frames-dir", frames, "--out", out],
            capture_output=True, text=True, timeout=60)
        if not os.path.exists(out):
            return None, done
        with open(out, encoding="utf-8") as handle:
            return json.load(handle), done
    finally:
        shutil.rmtree(work, ignore_errors=True)


def check_tree(root):
    del FAIL[:]
    workflow_path = os.path.join(root, ".github", "workflows", "android-proof.yml")
    workflow = read(workflow_path)
    proof = read(os.path.join(root, "build", "android-proof.sh"))
    writer_path = os.path.join(root, "build", "write-proof-verdict.py")

    print("the verdict is written by the proof")
    check(os.path.exists(writer_path), "the verdict writer exists", writer_path)
    check("CLAIMS_FILE" in proof and "claim(){" in proof,
          "the proof records every claim to a file the writer can read")
    check("write_verdict" in proof, "the proof calls the writer")
    # The EXIT trap is the only place that runs on a failed proof, and a second EXIT trap replaces
    # the first rather than adding to it, so the writer has to share the one trap that also keeps
    # the frames and stops the machine. The last trap set is the one in force when the proof exits.
    traps = re.findall(r"^trap '([^']*)' EXIT", proof, re.M)
    check(bool(traps), "the proof has an EXIT trap")
    body = traps[-1] if traps else ""
    if traps:
        check("write_verdict" in body or "summary" in body,
              "the EXIT trap in force writes the verdict", body)
        check("flush_shots" in body, "the same trap still flushes the frames", body)
        check("kill" in body, "the same trap still stops the emulator", body)

    print("the verdict is published into the tree")
    check("Publish the verdict into the tree" in workflow, "the workflow has a verdict step")
    check("proof/last-run.json" in workflow, "the workflow names proof/last-run.json")
    check(bool(re.search(r"^permissions:\n(?:.*\n)*?  contents: write", workflow, re.M)),
          "the workflow is allowed to write the tree")
    # The push line itself, not a mention of the branch anywhere in the file: a check that reads
    # any occurrence passes on the echo line under a push that no longer names a branch.
    check(bool(re.search(r'git push origin "HEAD:\$GITHUB_REF_NAME"', workflow)),
          "the verdict is pushed to the branch the run is on")
    check("always()" in workflow, "the publishing steps run even when the proof fails")
    check("did not change" in workflow,
          "an unchanged verdict is not committed as an empty commit")
    check('"crashed"' in workflow or "crashed" in workflow,
          "a proof that died before a claim still records that in the tree")

    print("the proof checks it has the tools it needs")
    # Two complementary steps install the frame tools; a skipped one above a failing proof reads as
    # a failure of the proof when it was an absence of the tool. The check step makes that explicit.
    check("The proof's own tools are present" in workflow, "the workflow verifies its own tools")
    for tool in ("qemu-system-x86_64", "qemu-img", "PIL", "7z"):
        check(re.search(r"^\s*for tool in|command -v|python3 -c", workflow, re.M) is not None and tool in workflow,
              "it checks for %s" % tool)

    print("the frames are published where a URL returns them")
    check("Publish the frames where a URL returns them" in workflow, "the workflow has a frames step")
    check("gh release create" in workflow, "the frames go to a release")
    check(bool(re.search(r"^\s*gh release upload .*--clobber", workflow, re.M)),
          "the frames are attached to it")
    check("screenshots-android/*" in workflow, "the screenshots are among them")
    check("android-serial.log" in workflow, "the console log is among them")
    check("releases/tag/" in workflow, "the step prints the URL a reader can open")

    print("the evidence does not grow without bound")
    check("Prune old proof releases" in workflow, "the workflow prunes old proof releases")
    check(re.search(r"^\s*keep=5", workflow, re.M) is not None, "it keeps the last five")
    check(bool(re.search(r"^\s*gh release delete \"\$tag\" --yes --cleanup-tag", workflow, re.M)),
          "it deletes the release and its tag")
    check('head -n "-$keep"' in workflow, "it prunes the oldest first, not the newest")
    # gh filters the list itself, but a pipeline that trusts that alone deleted orion-channel in a
    # stub test: the shell filters again, so only proof-<digits> can ever be pruned.
    check("proof-[0-9]+$" in workflow, "only proof-<digits> releases can be pruned")

    print("a rejected push does not take the frames with it")
    # The release step must run even when the verdict step failed: a protected branch rejects the
    # push, and the frames are the evidence that survives that.
    frames_step = re.search(
        r"- name: Publish the frames where a URL returns them\n(.*?)(?=\n      - name:|\Z)", workflow, re.S)
    check(frames_step is not None, "the frames step is there to inspect")
    if frames_step:
        check("if: always()" in frames_step.group(1),
              "the frames step runs even when an earlier step failed")
        check(workflow.index("Publish the frames where a URL returns them")
              > workflow.index("Publish the verdict into the tree"),
              "the frames step comes after the verdict step")
    check("branch protection" in workflow, "a rejected push says why it was rejected")
    check("still publish as release proof-" in workflow,
          "and says the frames publish anyway")

    print("the writer says what happened")
    doc, done = run_writer(root, "android-binder|proven|binder_linux.ko on the disc\n", 0)
    check(doc is not None, "the writer produces a file", done.stderr[-300:] if done else "")
    if doc:
        check(doc.get("verdict") == "proven", "a clean run reads proven", str(doc.get("verdict")))
        check(doc.get("exit_code") == 0, "the exit code is carried")
        check(doc.get("claims") and doc["claims"][0]["name"] == "android-binder",
              "the claims are carried with their names")
        check(doc.get("frames") == ["a2-session.png"], "the frames it kept are named", str(doc.get("frames")))
        check("head_sha" in doc and "run_id" in doc, "the head and the run are recorded")

    doc, _ = run_writer(root, "android-binder|proven|disc\nandroid-window|failed|no window mapped\n", 1)
    check(bool(doc) and doc.get("verdict") == "failed", "a failed claim reads failed",
          str(doc and doc.get("verdict")))

    doc, _ = run_writer(root, "android-binder|unmeasured|no ISO to boot\n", 3)
    check(bool(doc) and doc.get("verdict") == "unmeasured", "could not measure reads unmeasured",
          str(doc and doc.get("verdict")))

    # The defect from run 50493119929: a green exit with a red claim underneath it.
    doc, _ = run_writer(root, "android-window|failed|no window mapped\n", 0)
    check(bool(doc) and doc.get("verdict") == "failed",
          "a green exit over a failed claim does not read proven", str(doc and doc.get("verdict")))
    check(bool(doc) and doc.get("green_exit_over_a_failed_claim") is True,
          "and it says that is what happened")

    return not FAIL


def self_test(root):
    """Plant each defect in a copy of the tree and require the gate to catch it."""
    workflow = os.path.join(".github", "workflows", "android-proof.yml")
    proof = os.path.join("build", "android-proof.sh")
    writer = os.path.join("build", "write-proof-verdict.py")

    defects = [
        ("the tree can no longer be written", workflow,
         "  contents: write", "  contents: read"),
        ("the verdict step is gone", workflow,
         "      - name: Publish the verdict into the tree", "      - name: Something else entirely"),
        ("the verdict is pushed to no named branch", workflow,
         'git push origin "HEAD:$GITHUB_REF_NAME"', "git push origin HEAD"),
        ("the frames are no longer released", workflow, "gh release upload", "true # was gh release upload"),
        ("the release stops printing a URL", workflow, "releases/tag/", "releases/x/"),
        ("nothing checks the proof's tools", workflow, "The proof's own tools are present", "A step that does nothing"),
        ("the old releases are never pruned", workflow, 'gh release delete "$tag" --yes --cleanup-tag', 'echo "would delete $tag"'),
        ("pruning deletes the newest instead", workflow, 'head -n "-$keep"', 'head -n "$keep"'),
        ("pruning can reach a non-proof release", workflow, "proof-[0-9]+$", "proof-.*"),
        ("a failed push takes the frames with it", workflow,
         "      - name: Publish the frames where a URL returns them\n        if: always()",
         "      - name: Publish the frames where a URL returns them\n        if: success()"),
        ("the proof stops writing a verdict", proof,
         "trap 'summary; flush_shots; kill $QPID 2>/dev/null' EXIT",
         "trap 'flush_shots; kill $QPID 2>/dev/null' EXIT"),
        ("the writer always says proven", writer,
         '        "verdict": verdict,', '        "verdict": "proven",'),
        ("the writer drops the frames", writer, '"frames": frames_in(args.frames_dir),', '"frames": [],'),
        ("the writer stops carrying the claims", writer, '"claims": claims,', '"claims": [],'),
    ]

    caught = 0
    for name, target, old, new in defects:
        work = tempfile.mkdtemp()
        try:
            for relative in (workflow, proof, writer):
                source = os.path.join(root, relative)
                if not os.path.exists(source):
                    continue
                destination = os.path.join(work, relative)
                os.makedirs(os.path.dirname(destination), exist_ok=True)
                shutil.copy2(source, destination)
            path = os.path.join(work, target)
            text = read(path)
            if old not in text:
                print("  SKIP the defect could not be planted (%s): %r is not in %s" % (name, old, target))
                continue
            with open(path, "w", encoding="utf-8") as handle:
                handle.write(text.replace(old, new, 1))
            quiet = subprocess.run([sys.executable, os.path.abspath(__file__), "--root", work],
                                   capture_output=True, text=True, timeout=300)
            if quiet.returncode == 0:
                print("  MISS a planted defect passed: %s" % name)
            else:
                caught += 1
                print("  caught: %s" % name)
        finally:
            shutil.rmtree(work, ignore_errors=True)
    planted = len([d for d in defects])
    print("\nself-test: %d of %d planted defects caught" % (caught, planted))
    return caught == planted


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    ok = check_tree(os.path.abspath(args.root))
    print("\n%s" % ("PASS" if ok else "FAIL: %d check(s)" % len(FAIL)))
    if args.self_test:
        return 0 if self_test(os.path.abspath(args.root)) else 1
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
