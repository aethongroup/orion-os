#!/usr/bin/env python3
"""Write the proof's verdict as JSON, so it can live in the tree.

A run whose answer exists only inside an artifact or a log bundle is a run nobody without
repository rights can check. On 2026-12-21 the android proof run 50681236366 failed at
"Boot it with no network and install the APK" and its frames and serial log sat in an artifact
that answered HTTP 401 to an anonymous reader, and the log bundle answered 403. So the proof now
writes proof/last-run.json, the workflow commits it, and a plain clone carries the verdict.

Exit status of the proof: 0 every claim proven, 1 a claim failed, 3 it could not measure,
anything else a crash before a verdict was reached.
"""
import argparse
import json
import os
import subprocess
import sys
import time


def git(*argv):
    try:
        done = subprocess.run(argv, capture_output=True, text=True, timeout=20)
        return done.stdout.strip()
    except Exception:
        return ""


VERDICT_WORDS = ("proven", "failed", "unmeasured", "unproven")


def read_claims(path, broken=None):
    """The claims, and any row the format could not hold.

    A row with more fields than the format has means a claim text carried a pipe, and reading
    parts[2] would publish the first fragment of a sentence as the whole of it - run 53132614855's
    session row read "start exit 3: ORIONANDROID compositor ok ... (pixman, runtime dir
    /run/user/1000" and stopped mid-parenthesis. Such a row is reported to the caller rather than
    quietly shortened: nothing downstream can put the missing words back.
    """
    claims = []
    if broken is None:
        broken = []
    if not path or not os.path.exists(path):
        return claims
    with open(path, encoding="utf-8", errors="replace") as handle:
        for line in handle:
            parts = line.rstrip("\n").split("|")
            if len(parts) > 3:
                broken.append((parts[1] if len(parts) > 1 else line[:40], len(parts),
                               line.rstrip("\n")))
                continue
            if len(parts) >= 3:
                # claim() writes verdict|name|detail. The first version of this reader had the two
                # the other way round, so run 50759890093's own verdict file said
                # {"name": "proven", "verdict": "android-binder"} - a file that answers the
                # question backwards. The verdict word is known, so it decides the order.
                if parts[0] in VERDICT_WORDS:
                    verdict, name = parts[0], parts[1]
                elif parts[1] in VERDICT_WORDS:
                    verdict, name = parts[1], parts[0]
                else:
                    verdict, name = "unmeasured", parts[1]
                claims.append({"name": name, "verdict": verdict, "detail": parts[2]})
    return claims


def frames_in(path):
    if not path or not os.path.isdir(path):
        return []
    return sorted(name for name in os.listdir(path) if name.endswith(".png"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--claims", default="")
    parser.add_argument("--rc", type=int, default=0)
    parser.add_argument("--frames-dir", default="")
    parser.add_argument("--iso", default="")
    parser.add_argument("--out", default="proof/last-run.json")
    parser.add_argument("--host-kvm", default="unread")
    parser.add_argument("--host-cores", default="unread")
    parser.add_argument("--host-model", default="unread")
    parser.add_argument("--boot-seconds", default="0")
    args = parser.parse_args()

    rc = args.rc
    if rc == 0:
        verdict = "proven"
    elif rc == 1:
        verdict = "failed"
    elif rc == 3:
        verdict = "unmeasured"
    else:
        verdict = "crashed"

    broken = []
    claims = read_claims(args.claims, broken)
    if broken:
        # A REFUSAL MUST SHOW WHAT IT REFUSED. Run 53156830951 refused a malformed harness row,
        # correctly, and in doing so destroyed the one fact the run existed to produce: the row's own
        # text. The next attempt then buys the same information again. So the raw row goes out here,
        # marked as refused and not as a claim, and beside the verdict in a file - it never enters the
        # verdict, and it is always readable afterwards.
        for name, count, raw in broken:
            print("REFUSED: %s: %d fields, so a claim text carried the format's own delimiter - a claim "
                  "whose text was cut before it was written cannot be published as a shorter claim"
                  % (name, count), file=sys.stderr)
            print("REFUSED ROW (not a claim, carried as could-not-publish): %s" % raw, file=sys.stderr)
        if args.out:
            try:
                with open(args.out + ".refused.txt", "w", encoding="utf-8") as fh:
                    fh.write("rows the claims format could not hold, kept so the next attempt does not "
                             "buy the same information again\n")
                    for name, count, raw in broken:
                        fh.write("REFUSED (%s, %d fields): %s\n" % (name, count, raw))
            except OSError as exc:
                print("could not keep the refused rows beside the verdict: %s" % exc, file=sys.stderr)
        # A PROOF THAT CANNOT PUBLISH MUST STILL PUBLISH WHAT IT MEASURED. The refusal above is right
        # about the row it refuses, and it used to end the run there: every row that parsed was thrown
        # away with it, so run 53156830951 measured a session and an app and published neither. A
        # missing file is a hole; a row that says "this could not be published" is evidence. So the
        # rows that parsed are published, one could-not-publish row per refused row carries that row's
        # text with the delimiter replaced (the same substitution claim() makes), and the run still
        # exits 3 - a run that could not publish all of what it measured is not a pass.
        for name, count, raw in broken:
            claims.append({
                "name": "could-not-publish",
                "verdict": "unmeasured",
                "detail": ("this row could not be published, so it is not a claim: %s (%d fields, so its "
                           "text carried the format's own delimiter). Its own words, delimiter replaced: "
                           "%s. The %d row(s) that could be read are published beside this one; the run "
                           "is red because a run that could not publish all of what it measured is not a "
                           "pass" % (name, count, raw.replace("|", "/"), len(claims) - len(broken) + 1)),
            })
        if verdict == "proven":
            verdict = "unmeasured"
    # A green exit over a red claim is the defect this lane exists to stop: run 50493119929 went
    # green with a claim line reading "CLAIM failed android-binder" underneath it. If the exit
    # status says proven and a claim says failed, the claim wins and the file says so.
    red = [claim for claim in claims if claim["verdict"] == "failed"]
    green_over_red = verdict == "proven" and bool(red)
    if green_over_red:
        verdict = "failed"

    iso = args.iso or ""
    run_id = os.environ.get("GITHUB_RUN_ID") or "local"
    repo = os.environ.get("GITHUB_REPOSITORY") or ""
    doc = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "head_sha": os.environ.get("GITHUB_SHA") or git("git", "rev-parse", "HEAD"),
        "run_id": run_id,
        "run_url": "https://github.com/%s/actions/runs/%s" % (repo, run_id) if repo and run_id != "local" else "",
        "exit_code": rc,
        "verdict": verdict,
        "green_exit_over_a_failed_claim": green_over_red,
        "iso": {
            "name": os.path.basename(iso),
            "bytes": os.path.getsize(iso) if iso and os.path.exists(iso) else None,
        },
        "host": {
            "kvm": args.host_kvm,
            "cores": args.host_cores,
            "model": args.host_model,
            "boot_seconds": args.boot_seconds,
            # A red or a green that depends on how fast the host happened to be is not a verdict.
            # Without KVM the guest runs emulated, audioserver's TimeCheck fires on a timeout, and
            # the container is torn down with the services it had registered.
            "timing_trustworthy": args.host_kvm == "yes",
            "timing_note": ("this run measured on a host with KVM" if args.host_kvm == "yes"
                            else "no KVM on this host: the guest was emulated, so a TimeCheck timeout "
                                 "inside Android may be the machine's speed rather than Android's fault"),
        },
        "claims": claims,
        "frames": frames_in(args.frames_dir),
        "frames_url": ("https://github.com/%s/releases/tag/proof-%s" % (repo, run_id)) if repo and run_id != "local" else "",
        # WHERE THE FRAMES ARE, NOT WHERE THEY WERE MEANT TO GO. This sentence used to say the frames "are
        # attached to the release proof-<run_id>", which the publish step could not make true on 2027-01-02
        # (run 53295865206: secrets.RELEASE_TOKEN is empty in this repository, so nothing was published) - and
        # the committed verdict then carried a note contradicting its own frames_url_why in the same document.
        # The artifact is the copy every run has; the release is the copy the publish step adds and records.
        "note": "written by build/android-proof.sh; the frames named here are uploaded as the android-proof artifact of this run, and the publish step records whether they also reached the release proof-<run_id>: frames_url is set only when that release exists, and frames_url_why says where the frames are when it does not"
                + ("; %d row(s) could not be published and are carried as could-not-publish, and the %d "
                   "row(s) that parsed are published beside them" % (len(broken), len(claims) - len(broken))
                   if broken else ""),
    }

    directory = os.path.dirname(args.out)
    if directory:
        os.makedirs(directory, exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        handle.write(json.dumps(doc, indent=2) + "\n")
    print("verdict written to %s: %s (%d claims, %d frames)" % (args.out, verdict, len(doc["claims"]), len(doc["frames"])))
    if broken:
        print("REFUSED: %d row(s) could not be published and are carried as could-not-publish; the %d row(s) "
              "that parsed are published beside them, and this run stays red" % (len(broken), len(claims) - len(broken)),
              file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
