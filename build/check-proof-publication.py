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

# A CHECK MUST NOT CHANGE THE TREE IT CHECKS. This file execs the Android helper through
# SourceFileLoader to see what load_binder() does, and that writes __pycache__ beside the file - in
# build/live/includes.chroot/usr/local/bin, which live-build copies into the image as it stands and
# which build/check-android-runtime.py refuses as a file that must not ship. Measured 2027-01-01, one
# gate at a time on a clean checkout: this was the only one of seven that left anything behind, and
# the directory appeared after it and after nothing else. So the bytecode is never written, rather
# than deleted afterwards: a cleanup leaves the window open for an interrupted run.
sys.dont_write_bytecode = True
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"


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
             "--claims", claims, "--rc", str(rc), "--frames-dir", frames, "--out", out,
             # The proof passes these as well. The gate used to call the writer with a shorter
             # argument list than the proof did, so it stayed green while the proof's own call
             # exited 2 on "unrecognized arguments: --host-kvm" and run 50808657888 published the
             # previous run's verdict under its own tag.
             "--host-kvm", "yes", "--host-cores", "4", "--host-model", "gate", "--boot-seconds", "90",
             "--iso", os.path.join(work, "x.iso")],
            capture_output=True, text=True, timeout=60)
        if not os.path.exists(out):
            return None, done
        with open(out, encoding="utf-8") as handle:
            return json.load(handle), done
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _intended_claim_names(proof_text):
    """Every claim name any stage intends to write.

    The proof is two stages now - the job that boots and saves the machine, and the job that
    restores it and measures the APK - and each stage lists its own intended claims, because a
    stage asserting a row it cannot write stops every run with a harness_stop about the harness.
    A check about "is this row in the intended list" has to read all of the lists, not the one line
    that used to hold them all.
    """
    names = set()
    for var in ("CLAIMS_BOOT", "CLAIMS_MEASURE"):
        m = re.search(r'^%s="([^"]*)"' % var, proof_text, re.M)
        if m:
            names.update(m.group(1).split())
    # The old single-line form, still read so this gate can run against an older tree.
    m = re.search(r'^INTENDED_CLAIMS="([^"]*)"', proof_text, re.M)
    if m:
        names.update(m.group(1).split())
    return names


def check_tree(root):
    del FAIL[:]
    workflow_path = os.path.join(root, ".github", "workflows", "android-proof.yml")
    workflow = read(workflow_path)
    proof = read(os.path.join(root, "build", "android-proof.sh"))
    _intended_claims = _intended_claim_names(proof)
    writer_path = os.path.join(root, "build", "write-proof-verdict.py")
    daemon = read(os.path.join(root, "build", "live", "includes.chroot", "usr", "local", "bin", "orion-androidd"))
    vmstate = read(os.path.join(root, "build", "vm-state.py"))
    phase_sh = read(os.path.join(root, "tools", "ci", "phase.sh"))
    client = read(os.path.join(root, "build", "live", "includes.chroot", "usr", "local", "bin", "orion-android"))

    print("the verdict is written by the proof")
    check(os.path.exists(writer_path), "the verdict writer exists", writer_path)

    print("\nthe call the proof makes is the call the writer accepts")
    block = re.search(r"write_verdict\(\)\{\n(.*?)\n\}", proof, re.S)
    passed = sorted(set(re.findall(r"--[a-z][a-z-]+", block.group(1)))) if block else []
    help_out = subprocess.run([sys.executable, writer_path, "--help"],
                              capture_output=True, text=True, timeout=60).stdout
    missing = [flag for flag in passed if flag not in help_out]
    check(bool(passed) and not missing,
          "the writer accepts every flag the proof passes it",
          "the proof passes %s; the writer does not take %s"
          % (", ".join(passed) or "nothing", ", ".join(missing)))
    check('|| echo "could not write the verdict file"' not in proof,
          "a failed writer is not swallowed",
          "the proof still ends the writer call with || echo")
    check('if [ "$wrc" -ne 0 ]; then' in proof
          and "::error title=this run wrote no verdict::" in proof,
          "a failed writer names itself in an annotation")
    check('"host": {' in read(writer_path),
          "the verdict says which machine measured it")

    check("SCREEN_NOTE" in proof and "the session log says:" in proof,
          "the screen claim carries the session log's own error line",
          "run 50817576078: the verdict said the client exited 0 and the Errno 13 that explains "
          "it sat one hop away in the session log")

    print("\nthe probe rows another lane shipped are still in the file")
    # My tar replaced orion-androidd whole, and the Windows lane's metadatalook row went with it.
    # A row that vanishes in a merge is not a style problem: the next run then reports a red about
    # a path nobody asked about. Each of these was shipped by that lane and must survive.
    for row in ("metadatalook", "metadataupper", "systemwhere", "servicecount",
                "zygotesocket", "zygoteinit", "datalook", "owners", "identity"):
        check('say("container", "%s"' % row in daemon,
              "the %s row is still there" % row,
              "run 50832174073 shipped without metadatalook: my tar replaced this file whole")

    _sc = daemon.find('say("container", "servicecount"')
    check('"count=%d boot_completed=%s via %s at %s"' in daemon and _sc > 0
          and "boot_completed()" in daemon[max(0, _sc - 300):_sc],
          "the service count carries the moment and boot_completed with it, read by the one "
          "reader",
          "34, 36, 37 names on three accelerated runs against 216 on the one that booted: a count "
          "alone cannot tell a boot cut off from a boot that stopped")

    check('say("container", "zygotesocket"' in daemon and "os.readlink" in daemon,
          "the zygote socket probe names the path, the owner and the holders",
          "run 50842607319: zygote aborted six times on a reset session socket and the verdict "
          "never said where that socket was or who held it")

    check('say("session-ready", "metadatacreate"' in daemon
          and 'container_cmd(["/system/bin/mkdir", "-p", "/data/metadata"], timeout=30)' in daemon,
          "the runtime makes /data/metadata before init reaches vold, and says what it made",
          "run 50866368317: vold failed to opendir and keystore2 reported user 0 missing, while "
          "/data/metadata was the one top-level directory the image did not have")

    check("def clip(" in daemon and " ...[cut at %d, %d more]" in daemon,
          "a row that was cut says so in its own text",
          "run 50877561522: the metadatacreate row ended mid-word at 'mkdir exit 1 (lxc-a' and a "
          "reader could not tell whether the line had ended or been ended")
    for row in ("datalook", "zygotesocket", "zygoteinit"):
        check('say("container", "%s", (clip(' % row in daemon or 'say("container", "%s", clip(' % row in daemon,
              "the %s row goes through clip()" % row)
    _aw = daemon.find('say("session-ready", "attachwait"')
    check("ATTACH_BOOT_WAIT" in daemon and _aw > 0
          and 'if bootv == "1":' in daemon[max(0, _aw - 2000):_aw]
          and 'say("session-ready", "attachwait"' in daemon
          and "waited %ds over %d attempts" in daemon
          and "for attempt in range(1, 13):" not in daemon,
          "the container is waited for - by Android's own boot_completed, with a ceiling - before "
          "the attach is judged, and a wait that ends without it says how long it looked",
          "run 50885896959: lxc-info answered 'waydroid doesn't exist' right after container "
          "start returned 0, while the session was RUNNING with 37 services a minute later")
    _rw = daemon.find("def cmd_ready():")
    check(_rw > 0 and 'if bootv == "1":' in daemon[_rw:_rw + 5000]
          and "ATTACH_BOOT_WAIT" in daemon[_rw:_rw + 5000]
          and 'say("readystart2"' in daemon,
          "the readiness verb waits for Android's boot_completed=1 rather than for a duration, "
          "and names the second start when the first left no container",
          "a readiness run that sleeps and hopes is the fixed bound this file already learned "
          "not to use")

    check('say("session-ready", "attachfail"' in daemon
          and "the metadata question is unjudged" in daemon,
          "an attach that never reached the container leaves the metadata question unjudged",
          "run 50877561522 called the mkdir once right after container start, got lxc-attach exit 1, "
          "and the run still reported metadata NO as if it were a fact about vold")

    check("INSTALL_LIST_WAIT" in daemon
          and "since_boot is not None and now - since_boot >= INSTALL_LIST_WAIT" in daemon,
          "the install waits for the package manager to list what it just installed, and only "
          "counts a listing taken with Android booted",
          "run 50885896959: install returned 0 and the package was not listed a moment later, "
          "while the container was still booting")
    # Run 50980558579 proved android-properties off "rc=1 lxc-attach ... get_attach_contex" and
    # android-properties-selinux off "no avc denial in dmesg (rc=1)". A row is proven by a value,
    # never by the absence of an error, so both claims have to read the row's own exit code.
    check('PROP_RC="${PROPS_ROW#*propread rc=}"' in proof
          and "the probe could not reach the container: " in proof,
          "the properties claim is proven only by a row whose own exit code is 0",
          "run 50980558579: PROVEN off the text of a failed lxc-attach")
    check('AVC_RC="${AVC_ROW#*dmesg (rc=}"' in proof
          and "dmesg was not read, so its silence says nothing" in proof,
          "the SELinux claim needs dmesg to have been read, not merely to have said nothing",
          "run 50980558579: PROVEN off 'no avc denial in dmesg (rc=1)'")
    # Run 50980558579's disc carried the sample APK and none of the runtime's system images, so
    # eight claims below the driver failed for one missing directory. The proof asks once, first.
    check('claim failed "android-runtime-in-image"' in proof
          and "this image cannot run Android" in proof
          and "android-runtime-in-image" in _intended_claims,
          "a disc with no Android system images is named once, before anything is measured on it",
          "run 50980558579: eight failures for one missing directory, which reads as eight problems")

    # Run 55 booted a disc that carried the runtime's system images and run 59 one that did not, and
    # neither can now be named: the ISO's name is a version that two builds share, nothing in the
    # guest carries a build id, and the hash only ever went into fetch-iso's log. So the disc names
    # itself in the verdict, and the name alone is not allowed to satisfy it.
    check('claim proven "android-iso-identity"' in proof
          and 'ISO_SHA="$(sha256sum "$ISO"' in proof
          and 'SHA256SUMS.txt beside it' in proof
          and "android-iso-identity" in _intended_claims,
          "the disc names itself in the verdict by a hash, not by a version name two builds share",
          "runs 50931525952 and 50980558579 booted discs that cannot be told apart after the fact")

    # Run 50980558579 proved a disc fetched from another run's publish and could not say so: the
    # artifact line and the checksum existed only in a job log. A verdict on a disc that does not
    # name its own origin reads as a verdict on this branch, which is what every proof since run 56
    # reported. So the workflow writes the origin beside the disc and the proof claims it.
    check("output/iso-origin.txt" in workflow
          and "fetched, not built here" in workflow
          and "built here by build/build.sh on" in workflow
          and 'claim proven "android-iso-origin"' in proof
          and 'claim unmeasured "android-iso-origin"' in proof
          and "android-iso-origin" in _intended_claims,
          "the verdict says whether the disc it measured was built by this run or fetched from "
          "another run's publish",
          "run 50980558579 measured a published disc whose identity was only in a job log, and read "
          "as a statement about the branch")
    check('if [ "$ISO_ORIGIN_SHA" != "$ISO_SHA" ]; then' in proof
          and 'claim failed "android-iso-origin"' in proof,
          "a fetched disc whose bytes do not match the checksum the fetch printed is a failure, not "
          "an origin",
          "a partial download would otherwise be named as the artifact it is not")

    # build-iso.yml stages the Android runtime only when its android_image input is on, and that
    # input defaults to false - "for a proof run only". So a disc from an ordinary ISO build has no
    # Android in it, and a proof that boots it measures nothing: run 50980558579 spent twelve minutes
    # and eight rows on exactly that disc. Three things keep it from happening again: the proof's own
    # build names the value once and writes the same value into the record, a fetched disc carries
    # the source run's own answer, and a record that says 0 stops the run before QEMU starts.
    check('ORION_ANDROID_IMAGE="$PROOF_ANDROID_IMAGE"' in workflow
          and "PROOF_ANDROID_IMAGE=1" in workflow
          and '"${{ github.ref_name }}" "$PROOF_ANDROID_IMAGE"' in workflow,
          "the proof's own build passes the runtime flag and records the value it passed, so a disc "
          "cannot be built without the runtime while its record says it was built with it",
          "build-iso.yml's android_image defaults to false; a proof that inherits a default builds a "
          "disc with no runtime and finds out twelve minutes later")
    # The run's inputs cannot answer this: the API's run object carries no inputs field, so a tool
    # that asks it can only ever answer "unknown" - a check that passes by being unable to look. The
    # disc answers for itself, out of the record build/build.sh wrote into the image.
    disc_flags = read(os.path.join(root, "tools/ci/disc-build-flags.sh"))
    check("tools/ci/disc-build-flags.sh" in workflow
          and 'printf \'android_image=%s' in workflow
          and '7z x -so "$iso" live/filesystem.squashfs' in disc_flags
          and "etc/orion/build-flags" in disc_flags
          and "unknown" in disc_flags,
          "a disc the workflow did not build is asked out of its own etc/orion/build-flags whether "
          "the runtime was staged, and an unreadable disc is unknown rather than a guess",
          "run 50933423318 was an ordinary ISO build; the run's inputs cannot say so - the API's run "
          "object has no inputs field - and the disc can")
    check('if [ "$ISO_ANDROID_IMAGE" = "0" ]; then' in proof
          and "carries no Android runtime" in proof
          and "Nothing was booted." in proof,
          "a disc whose record says it carries no runtime stops the run before anything boots",
          "run 50980558579 booted one and reported eight app failures that were all the same fact")

    # Run 50991680279: the screen row failed on its own 240s deadline while Android reached
    # boot_completed=1 ten minutes after the client started, and the same row carried that later
    # proof as evidence. A bound may expire; it may not report its own expiry as the machine's
    # failure. The crashlog row that says why zygote died was cut at 900 characters mid-sentence,
    # and android-app-log was listed as intended and never written, which turned a run of real
    # failures into "unmeasured" at exit 3.
    client = read(os.path.join(root, "build/live/includes.chroot/usr/local/bin/orion-android"))
    # Main's client says the deadline in its own words now - "no window within %ds (this row does
    # not judge ..." - so the check names that sentence instead of the older phrasing it used to
    # carry. A check anchored on the old wording reports the refactor, not the defect.
    # ANCHORED ON THE PROPERTY, NOT ON A SENTENCE. This check used to require one exact phrase
    # ("no window within %ds (this row does not judge"), so a rewording of the row reported a refactor
    # as a defect and the check could not see the property at all. What it is for: the deadline names
    # the number it measured, the bound is longer than a boot this machine takes, and the row says
    # whose fact boot is. Those are four testable things and none of them is a phrase.
    import re as _re
    _bound = _re.search(r'ORION_ANDROID_BOOT_WAIT",\s*"(\d+)"', client)
    _bound_s = int(_bound.group(1)) if _bound else 0
    check(_bound_s >= 1200
          and "waited = int(time.time() - started)" in client
          and "%ds it was allowed" in client
          and "probe's boot row" in client
          and "says whether Android booted" in client
          and "did not finish booting within %ds" not in client,
          "a screen deadline that expires says the deadline expired, in the number it measured, and the "
          "bound is longer than a boot this machine actually takes (it is %ds)" % _bound_s,
          "run 50991680279: failed on 240s at 07:12 while boot_completed=1 arrived at 07:17:03")
    check("entries.append(current)" in daemon and '" || ".join' in daemon
          and "clip(rendered, 1200)" in daemon,
          "the crash row keeps the exception class and the frames after every FATAL or abort "
          "header, not only the header",
          "run 51004584278: three FATAL EXCEPTION headers and no fault named")
    check('helper("installcopy", path' in client
          and "could not be put where the container can see it" in client
          and 'if verb == "installcopy":' in daemon
          and "/data/local/tmp/" in daemon,
          "the APK is copied where the container can see it, on the root side, before the installer "
          "is handed a path, and a copy that fails is the install's named reason",
          "run 51004534278: 'inside the container that path is invisible'; run 51054136102: the "
          "user-side copy died with PermissionError [Errno 133]")
    check('say("container", "probe"' in daemon and "the container probe started at" in daemon
          and "never started" in daemon,
          "the probe writes a heartbeat before it measures anything, so an empty file cannot be "
          "read as a probe that found nothing",
          "run 51054136102: the probe wrote no rows at all and the verdict could not tell a probe "
          "that never started from a container that said nothing")
    check('if verb == "logcatboot":' in daemon and "run logcatboot" in proof
          and "logcat-boot.log" in proof
          and "android-logcat-boot" in _intended_claims,
          "Android's own log is captured from boot and carried home with the run",
          "run 51054136102: the container was RUNNING and waydroidplatform never appeared; the "
          "crash buffer holds only what Android chose to keep")
    check('"$_n_count" != "$_n_list"' in proof
          and "waydroid said" in daemon and "lines = lines[1:]" in daemon
          and "waydroid said ${_n_list} services" in proof,
          "the service count and the listing it counts come from one source - waydroid's own header "
          "is not counted as a service, and the number waydroid declared still makes the question "
          "service question unmeasured, not failed",
          "run 51085960163: 29 names in one row, 28 in the other")
    # A row that carries device text must go through clip(), which strips control bytes before it
    # considers length: run 51113854544 wrote no crashlog row at all while the rows either side of
    # it arrived, because raw logcat text does not survive the console.
    check('re.sub(r"[\\x00-\\x08\\x0b-\\x1f\\x7f]", " ", text or "")' in daemon
          and 'clip(said, 90)' in daemon and 'clip(out, 300)' in daemon,
          "every row that carries device text is made printable before it is written",
          "run 51113854544: the crashlog row vanished while its neighbours arrived")
    check("LOGCAT_SHAPED" in proof and "text that is not logcat" in proof
          and 'grep -Eq \'^[0-9]{2}-[0-9]{2} ' in proof,
          "a logcat capture is checked for logcat's own shape before it can be proven, so a tool's "
          "usage message cannot count as Android's log",
          "run 51138948050: 'usage: waydroid [-h] ...' was claimed as three lines of Android's log")
    # THE SAME LESSON, ONE LEVEL DEEPER. The old anchor was the phrase "this row does not judge", and
    # while the check hunted for it the row grew a new way to state the boot fact: "Android never
    # reported boot_completed=1 or waydroidplatform". The property is not a phrase either - it is that
    # the screen row states what it saw, and names the probe as the owner of the boot fact.
    def asserts_boot_fact(text):
        bad = []
        for line in text.splitlines():
            if line.strip().startswith("#"):
                continue
            for lit in _re.findall(r'"([^"]*)"', line):
                if "boot_completed" not in lit and "waydroidplatform" not in lit:
                    continue
                # The defect is the row saying what Android REPORTED - a fact about the machine. A
                # literal that mentions the word while relaying a log line, or while saying what this
                # row itself never saw, is not that.
                if "never reported" in lit or "did not report" in lit or "never did report" in lit:
                    bad.append(lit.strip()[:120])
        return bad
    _boot_lies = asserts_boot_fact(client)
    check(not _boot_lies
          and "the probe's boot row is the single source" in client,
          "the screen row states what it saw rather than what the machine did, and names the probe as "
          "the single source of the boot fact",
          "run 51138948050: android-boot proven on boot_completed=1 while android-screen failed "
          "with 'boot: unread', two readers of one fact disagreeing in one verdict"
          + (" (now: %s)" % _boot_lies[0] if _boot_lies else ""))
    # A probe's answer must never be thrown away. Run 51174837832 lost the logcat row and then the
    # vendorhal row to the same ">/dev/null 2>&1" on the call itself, the second time on the very
    # line written to replace the first. The guard is a lint over the proof scripts, and its
    # fixtures are those two real lines.
    def discards_a_probe(text):
        bad = []
        for line in text.splitlines():
            for seg in line.split(";"):
                if "orion-androidd run " in seg and ">/dev/null" in seg:
                    bad.append(seg.strip()[:120])
        return bad
    # A cut in front of a claim is the same defect as a discarded row, at the other end of the line.
    # Run 51174837832's install claim read a 300-character row whose cut landed inside the row before
    # the one that said why the install died. Every cap in the proof now goes through cutd, which
    # declares how much it dropped; a cap that does not is a failure.
    # The shapes a person actually writes: a capture piped through grep and then cut, a byte cap
    # with head -c, a middle slice with cut -c100-400, an awk substr, a sed capture group. The first
    # version of this check only knew the token "cut -c", which a head -c or a substr walks past.
    TRUNCATING = (r"cut -c", r"head -c", r"substr\(", r"colrm\b", r"\\\{\d+\\\}")
    def silent_caps(text):
        # The capture is everything to the left of the declaring cut. Skipping whole lines that
        # mention cutd would have hidden every real defect: each capture line ends with "| cutd N",
        # so a cut added in front of it sat on a line the check had already decided to ignore.
        bad = []
        for line in text.splitlines():
            if "[cut at" in line:
                continue
            head = line.split("| cutd ")[0]
            for shape in TRUNCATING:
                if re.search(shape, head):
                    bad.append(head.strip()[:120])
                    break
        return bad
    # Line windows are truncation too. A row that shows the first 60 lines of a file and does not
    # say how many it left out reads like the file.
    def silent_windows(text):
        bad = []
        for line in text.splitlines():
            if "ask " not in line:
                continue
            m = re.search(r"(head|tail) -(\d+)", line)
            if not m or int(m.group(2)) < 5 or ".log" not in line:
                continue
            if "not shown" not in line:
                bad.append(line.strip()[:120])
        return bad
    check(not silent_windows(proof),
          "every line window in a probe says it is a window and how many lines it did not show",
          "run 51174837832: the logcat row showed the first 60 lines as if they were the file")
    # The daemon's own slices: a row that carries a slice says it was cut and by how much. Character
    # caps are 50 or more; the smaller numbers left in the file are counts of items, not characters.
    def raw_slices(text):
        bad = []
        for line in text.splitlines():
            if "say(" not in line:
                continue
            for n in re.findall(r"\[:(\d+)\]", line):
                if int(n) >= 50:
                    bad.append(line.strip()[:120])
                    break
        return bad
    def raw_item_slices(text):
        bad = []
        for line in text.splitlines():
            if ("say(" in line or "clip(" in line) and re.search(r"\[:\d+\]", line):
                bad.append(line.strip()[:120])
        return bad
    check(not raw_item_slices(daemon),
          "no row and no clip() call is handed an item slice: a cap that shows three of forty is "
          "made where the count is known, not before it",
          "run 51174837832: the avc row showed three denials and never said how many there were")
    check("def firstn(" in daemon
          and "[... %d more entries named metadata, not looked at]" in daemon
          and "[... %d more abort names, %d aborts in all]" in daemon
          and "[... %d more inodes not traced]" in daemon,
          "an item cap says how many it did not show: the metadata loop, the abort ranking and the "
          "inode trace each count their own remainder, and firstn() counts the rest",
          "run 51174837832: rows showed three of forty denials and never said forty")
    check(not raw_slices(daemon),
          "no row in the daemon is cut with a raw slice: every character cap goes through clip(), "
          "which says it was cut and how much it dropped",
          "run 51138948050: rows ended mid-word at a slice and a reader could not tell")
    check('*"hal=present"*)' in proof and '*"hal=absent"*)' in proof
          and "hal=present" in daemon and "hal=absent" in daemon
          and proof.count('claim proven "android-vendor-audio-hal"') == 1,
          "the vendor audio HAL claim's pass and fail conditions are the probe's own classification, "
          "decided before the answer arrives, so a config file or an unanticipated row cannot read "
          "as a present HAL",
          "run 51138948050: the default branch proved the HAL on whatever text it was handed")
    # A saved machine state is the only way a second job starts measuring at minute one. The helper
    # that saves it is small and its refusals are the part that matters: the first version read the
    # monitor's "Migration failed" as a completed migration that wrote no file.
    # A bound that fires must leave a record the publish step can read. Run 51261841425's bound hit
    # at 3300s and the tree said "crashed", because GITHUB_ENV was the only channel and it did not
    # arrive.
    check("ORION_PROOF_STATUS" in phase_sh and "phase=%s" in phase_sh and "state=%s" in proof
          and "state=stopped-at-bound" in workflow
          and "STOP_STATE" in workflow,
          "every phase writes a line to a status file, the bound writes its own line there, and the "
          "publish step reads that file before it decides what to call the run",
          "run 51261841425: the bound fired at 3300s and the published verdict said crashed")
    # Run 51289423589's verdict held one claim, android-desktop, that no stage declared, and the
    # claims check passed because it only asked whether the declared ones had been written. A check
    # that looks one way cannot fail on a row nobody declared.
    check("claims written that this stage never declared" in proof and "assert_declared" in proof
          and proof.count("assert_declared") >= 3,
          "a claim written but never declared by its stage stops the run, so a verdict cannot pass "
          "the claims check on a row nobody asked for",
          "run 51289423589: a verdict with one undeclared claim passed")
    # Run 51338528703 died five seconds into the boot step with "STAGE: unbound variable": the stage
    # row was written before the stage variable was set, and under set -u that is the whole run. The
    # gate never executes this script, so every check passed on a file that could not start. This
    # asks the ordering question directly, which is the cheap half of running it.
    _def = proof.find('STAGE="${ORION_PROOF_STAGE')
    _use = min([i for i in (proof.find("${STAGE}", 0), proof.find("$STAGE", 0)) if i >= 0] or [-1])
    check(_def >= 0 and _use > _def,
          "the stage variable is set before anything reads it, so a stage row cannot kill the run "
          "under set -u",
          "run 51338528703: five seconds in, STAGE unbound, before QEMU was ever started")
    # A hang with three logs is a diagnosis. The installer is given 120s and, when it does not
    # answer, the container's logcat, its dmesg and the host's dmesg are captured.
    check('say("install", "hang"' in daemon and 'say("install", "hanglogcat"' in daemon
          and 'say("install", "hangdmesg"' in daemon and 'say("install", "hanghost"' in daemon
          and "timeout=120" in daemon and "INSTALL_HANG" in proof,
          "the installer is bounded at 120s and a hang is recorded with the container's log, its "
          "dmesg and the host's dmesg, and the claim quotes them",
          "run 51261841425: the installer sat until the run's bound and left nothing behind")
    # The console duplicates letters: "contaiiner services 56 names in all", "eexited", "couuld".
    check("sed 's/[A-Za-z]/&+/g'" in proof and "lets every letter repeat" in proof
          and "orion-console-dup.txt" in proof and "proof_state console-duplication" in proof
          and "state=console-duplication" in workflow,
          "a row is still found when the console doubles a letter in its prefix, so a row the "
          "machine wrote is not reported as a row that does not exist",
          "run 51261841425: 'contaiiner services 56 names in all (waydroid said 56)' was lost")
    # The boot step's budget has to be larger than the work inside it, and the inner bound has to
    # fire before the step's own timeout - a step timeout is reported as a cancellation, and a
    # cancellation says nothing about the product. Run 51247736168: 45 minutes asked to hold a
    # 22-minute boot, a 15-minute boot and the install.
    _pairs = re.findall(r"timeout-minutes: (\d+)\s*\n\s*(?:#[^\n]*\n\s*)*env:(?:(?!timeout-minutes:).)*?timeout --signal=TERM --kill-after=(\d+) (\d+) \\", workflow, re.S)
    check(len(_pairs) >= 2
          and all(int(inner) < int(mins) * 60 for mins, _kill, inner in _pairs)
          and max(int(inner) for _mins, _kill, inner in _pairs) >= 3300,
          "each step's own budget is larger than the bound inside it, and the job that measures the "
          "APK still gets a 3300s bound of its own",
          "run 51247736168: 45 minutes of budget for two 22-minute jobs and a 15-minute one")
    # A cached disc can only be this commit's own: the key carries the sha and a hash of the inputs.
    check("actions/cache@v4" in workflow
          and "key: iso-${{ github.sha }}-${{ hashFiles(" in workflow
          and "reused from the cache of this commit" in workflow,
          "the disc is reused only from this commit's own build, and the origin row says it was a "
          "reuse rather than a build",
          "22 minutes of every run rebuilt a disc that had not changed")
    check('"error", "failed", "not permitted", "invalid", "unknown"' in vmstate
          and "the migration reported completed and wrote no file" in vmstate
          and "status: failed" in vmstate,
          "a saved machine state either completes with a file or says why it did not, in the "
          "monitor's own words, and an empty file is not a state",
          "the first version of this helper read a refusal as a completed migration")
    check("...[cut at %d, %d more]" in proof and not silent_caps(proof),
          "every capture in front of a claim is uncut or declares how much it dropped, so a claim "
          "cannot quote a fragment and read as complete",
          "run 51174837832: the install claim read a 300-character row cut inside the arg row")
    check("AISAID_" in proof and ":: said: ${INSTALL_SAID}" in proof,
          "the install failure claim quotes the installer's own said row, read off the device file "
          "rather than the 300-character console row",
          "run 51174837832: the install died after the copy row and the claim could not say why")
    check(not discards_a_probe(proof),
          "no proof step throws a probe's own answer away, so a row that is parsed is a row that "
          "was written",
          "run 51174837832: 'run vendorhal >/dev/null 2>&1' lost the row the claim then reported "
          "as never written")
    check("def cut(text, limit):" in client and "...[cut at %d, %d more]" in client
          and 'if _line.startswith("ORIONANDROID"):' in client,
          "the client relays the copy's rows and marks every cut it makes with how much it dropped",
          "run 51138948050: the install row ended at 'waydroid app i' and the copy row never arrived")
    # Run 51209383317: the install exited 0 saying "WayDroid session is stopped" while the status row
    # said Session RUNNING. The installer's context is the fact that separates them, so it is a row
    # and the claim quotes it.
    check('say("install", "context"' in daemon and "run_session(" in daemon
          and "INSTALL_CTX" in proof,
          "the install runs in the session's own environment and the claim says which context it "
          "ran in, so a stopped-session answer beside a running-session row is visible",
          "run 51209383317: 'waydroid app install exited 0: WayDroid session is stopped' beside "
          "'Session: RUNNING'")
    # A deadline is not the only time in the row: the window's own moment is in the same state row.
    # Before it measures anything, the proof checks that the instruments it depends on are in the
    # file that is running - and counts occurrences, because a guard that only asks "is the name
    # here" finds its own line and passes on its own text.
    # The stub the publish step writes is run, not read. My first version added a %s for the verdict
    # and left the argument list behind, so the verdict field was filled with the run id and the note
    # stayed a literal - a shape check on the format string would have passed it.
    def stub_verdicts(text):
        lines = text.split("\n")
        first = next(j for j, m in enumerate(lines) if "Publish the verdict into the tree" in m)
        start = next(i for i, l in enumerate(lines) if "set -uo pipefail" in l and i > first)
        end = next(i for i, l in enumerate(lines) if "== end ==" in l)
        block = "\n".join(l[10:] for l in lines[start:end + 1])
        got = {}
        for outcome in ("cancelled", "skipped", "failure", "bound"):
            work = tempfile.mkdtemp()
            try:
                os.makedirs(os.path.join(work, "proof"), exist_ok=True)
                env = dict(os.environ, PROOF_OUTCOME=("failure" if outcome == "bound" else outcome),
                           GITHUB_RUN_ID="1", GITHUB_SHA="sha",
                           GITHUB_SERVER_URL="url", GITHUB_REPOSITORY="owner/repo")
                if outcome == "bound":
                    # The wall-clock bound firing is its own outcome: the proof ran and was stopped
                    # by the clock, which is not a finding about the product and not a crash.
                    env["PROOF_STOPPED"] = "the 2550s wall-clock bound"
                subprocess.run(["bash", "-c", block], cwd=work, env=env,
                               capture_output=True, text=True, timeout=120)
                got[outcome] = json.load(open(os.path.join(work, "proof", "last-run.json")))
            except Exception:
                got[outcome] = None
            finally:
                shutil.rmtree(work, ignore_errors=True)
        return got
    _stubs = stub_verdicts(workflow)
    check(all(_stubs.get(k) for k in ("cancelled", "skipped", "failure", "bound"))
          and _stubs["cancelled"].get("verdict") == "cancelled"
          and _stubs["skipped"].get("verdict") == "not run"
          and _stubs["failure"].get("verdict") == "crashed"
          and _stubs["bound"].get("verdict") == "not run"
          and "wall-clock bound" in str(_stubs["bound"].get("note"))
          and _stubs["cancelled"].get("run_id") == "1"
          and _stubs["cancelled"].get("head_sha") == "sha",
          "the published stub is run, not read: a cancelled run is named cancelled, a run whose "
          "proof never started is named not run, and each field lands in its own place",
          "run 51229028013: failed at the ISO step, and the tree recorded a verdict naming another run")
    check('[ "$(grep -c -- "$_m" "$0" 2>/dev/null || echo 0)" -gt 1 ]' in proof
          and "this proof's own instruments are missing from the file that is running" in proof,
          "the proof refuses to measure when the instruments it depends on are not in the file that "
          "is running, so a run at a head without them says so instead of reporting old shapes",
          "run 51226012158: dispatched at 93370175c, which carries none of the seven markers")
    check('SCREEN_NOTE="${SCREEN_NOTE} :: ${SCREEN_WIN}"' in proof and "grep -m1 '^window='" in proof,
          "the screen failure quotes the moment the window actually appeared, so a three-second miss "
          "does not read like a window that never came",
          "run 51209383317: window at 1803s against a 1800s bound, reported only as 'no window'")
    # Any audio HAL naming counts; the convention found is named, and init's path is its own row.
    check(r'android\.hardware\.audio\.service' in daemon and "naming=" in daemon,
          "the audio HAL row counts AIDL and HIDL namings, and says which one it found",
          "run 51209383317: hal=absent over a listing holding android.hardware.audio.service")
    check('if verb == "vendorhal":' in daemon and 'claim proven "android-vendor-audio-hal"' in proof
          and "hal=present" in daemon and "hal=absent" in daemon and "hal=unmeasured" in daemon
          and "vendorhalwanted" in daemon and "VENDORHAL_WANTED" in proof,
          "the vendor audio HAL is asked inside the container, and the row says whether it is "
          "absent, unreadable, or there",
          "run 51138948050: Android could not start android.hardware.audio@4.0 because "
          "/vendor/bin/hw/android.hardware.audio@2.0-service does not exist")
    check('if argv[1] not in ("run", "runn"):' in daemon and "runn logcatboot" not in proof,
          "the root half accepts a doubled verb letter instead of refusing it, and the proof sends "
          "the documented verb",
          "run 51113854544: 'unknown verb \'runn\'' was the reason the logcat row never existed")
    check('_ns = "container" if arg.startswith("/data/local/tmp/") else "guest"' in daemon
          and 'say("install", "namespace"' in daemon,
          "the install row names the namespace its path is in, and a container path is not looked "
          "for in the guest's own filesystem",
          "run 51113854544: the copy was right and the install refused it as 'not a file'")
    check('re.sub(r"[\\x00-\\x08\\x0b-\\x1f\\x7f]", " ", rendered)' in daemon
          and "clip(rendered, 1200)" in daemon,
          "the crashlog row is made printable before it is written, so it survives the console",
          "run 51113854544: no crashlog row at all while the rows either side of it arrived")
    check('grep -aq \'container logcatboot\'' in proof and "the capture never started" in proof
          and "an empty capture is not an empty log" in proof,
          "the logcat row tells a capture that never started from a capture that started and was "
          "empty",
          "run 51085960163: the verb's own row was thrown away and the verdict could not tell")
    check("        src = arg" in daemon and "the copy is not the file it was handed" in daemon,
          "the copy verb takes its source from its argument and refuses a copy that is not the file "
          "it was handed, naming both paths",
          "run 51085960163: argv[0] was the daemon's own path, so it handed back "
          "/data/local/tmp/orion-androidd")
    check('"${v:-nomarker}"' in proof and 'run_rc s1' in proof and " 2100)" in proof,
          "a command's exit code is looked for after the wait returns, and the start's budget is "
          "longer than the client's own bound",
          "run 51054136102: the guest printed Z_s1_RC=1 and the row said 'start exit ?'")
    check("cut -c1-900" not in proof and 'claim unmeasured "android-app-log"' in proof,
          "the row that says why zygote died is not capped, and the app-log row is written as "
          "unmeasured rather than left out",
          "run 50991680279: 'Abort message: ... sessio' cut mid-word, and android-app-log never written")
    check('sudo chown -R "$(id -u):$(id -g)" .' in workflow,
          "the worktree is given back to the runner's user before git is asked to stash it",
          "run 50991680279: root-owned build files made the stash fail, so the rebase refused and "
          "both pushes were rejected")

    # The disc's boot header greets in English and then boots an Arabic desktop, and make-splash
    # refuses to draw half of it: no Arabic face and there is no Arabic, no libraqm and it is drawn
    # unjoined. The ISO lane installs all three packages for that reason; this lane's own build
    # installed none, and run 50963831065 died at make-splash before an ISO existed.
    iso_workflow = read(os.path.join(root, ".github/workflows/build-iso.yml"))
    font_packages = [p for p in ("fonts-dejavu-core", "fonts-noto-core", "libraqm0")
                     if p in iso_workflow]
    check(len(font_packages) == 3 and all(p in workflow for p in font_packages),
          "the proof's own ISO build installs the same font packages the ISO lane installs, so the "
          "disc's header can be drawn in both languages",
          "run 50963831065: make-splash exited 'no Arabic font on this machine' before an ISO existed")

    check('if declared and bootv != "1":' in daemon
          and 'say("install", "unmeasured"' in daemon
          and "so this is not a verdict about " in daemon
          and "with boot_completed=1 via %s" in daemon and "def boot_completed()" in daemon,
          "the install row says what boot state it was listing at, and a listing taken before "
          "boot_completed=1 is unmeasured rather than a missing package")

    print("\nthe screen waits for Android instead of reading a client's exit as its verdict")
    screen_seg = ""
    if "android-screen" in proof and "# ---- 4. the APK this repository built is in the image ----" in proof:
        screen_seg = proof[proof.index("android-screen"):
                           proof.index("# ---- 4. the APK this repository built is in the image ----")]
    check(bool(screen_seg) and "The install and the launch are measured anyway" in proof,
          "a failed screen does not stop the proof before the APK is installed",
          "run 50832174073: the screen claim failed, the proof printed 'the runtime did not start' "
          "about a machine with 224 services and waydroidplatform registered, and exited before "
          "the install, so no window could ever be photographed on that path")
    check(proof.index("android-apk-in-image") > proof.index("android-screen"),
          "the APK claims come after the screen claim")
    check('if verb == "platform":' in daemon and 'waydroidplatform' in daemon,
          "the root half can ask whether waydroidplatform is registered",
          "run 50832174073: getprop printed nothing and servicemanager held "
          "'216 waydroidplatform', which was the only boot signal that answered")
    check("def android_platform()" in client and 'run", "platform"' in client,
          "the session side asks that question")
    check('say("screenretry", "retry"' in client and 'say("screen", "retry"' not in client,
          "a relaunch is not written under the screen name",
          "say() gives screen one row per run, so a retry under that name would claim it")
    check("relaunches += 1" in client and "starting it again" in client,
          "the client that exits early is started again rather than ending the screen",
          "run 50832174073: the client asked for waydroidplatform six times, exited 0, and the "
          "screen claim read that exit as the verdict while Android booted behind it")
    check('platform = "" if boot == "1" else android_platform()' in client,
          "the success path accepts the registered service as the boot signal")

    print("\na verdict that names another run is not this run's")
    check('if [ "$wrote" != "$GITHUB_RUN_ID" ]; then' in workflow,
          "the publish step refuses a verdict that names another run",
          "run 50808657888 released run 50789101365's verdict under its own tag")
    check('os.makedirs(os.path.join(homedata, "share/applications"), exist_ok=True)' in daemon,
          "the runtime makes the applications directory waydroid writes its desktop entries into",
          "run 50817576078: the client died on Errno 13 for that path")
    check("/home/orion/.local/share/waydroid/data 2>&1" in proof
          and "home ${HOMEDATA:-unread}" in proof,
          "the proof records who owns the user's waydroid tree, and carries it into the session claim",
          "run 50808657888 left a bare Errno 13 on that path with no ownership in the evidence")
    check("pwd.getpwnam(SESSION_USER)" in daemon
          and "os.chown(base, owner.pw_uid, owner.pw_gid)" in daemon
          and 'say("homedata", "ok"' in daemon,
          "the root half hands the user's waydroid tree back before it starts the session",
          "run 50808657888: the session user could not create "
          "/home/orion/.local/share/waydroid/data, and whoever made that tree, the runtime must "
          "hand it over before `waydroid init` and `waydroid container start`")
    hook = read(os.path.join(root, "build", "live", "hooks", "live", "0400-orion-android.hook.chroot"))
    check(bool(re.search(r'^\s*chown -R "\$OWNER" "\$home/\.local"$', hook, re.M)),
          "the whole of the user's .local belongs to the user, not only waydroid's subtree",
          "run 50817576078: the session started and the client then died on Errno 13 for "
          "/home/orion/.local/share/applications, one directory over from the chown")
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
        check(body.find("flush_shots") < body.find("summary"),
              "the frames are flushed before the verdict lists them", body)
        check("rc=$?" in body, "the exit status is captured before the flush runs", body)
        check("kill" in body, "the same trap still stops the emulator", body)

    print("a claim about the machine does not blame the machine for a broken probe")
    # Run 50758462705 failed android-binder-device with no readable detail. If what failed was the
    # console rather than the driver, the proof must say unmeasured, not "binder is broken".
    # The operative branch, not the message: planting "elif false" left the message in place and
    # the first version of this check passed on a line that could never run.
    check('elif [ -z "${DEV:-}" ] && [ -z "${RC_B:-}" ]; then' in proof,
          "an unanswering probe takes the unmeasured branch")
    check('claim unmeasured "android-binder-device"' in proof,
          "and it says so in words")
    check("kernel log ${BLOG:-unread}" in proof,
          "a failed device claim carries the driver's own kernel log line")
    check("[ -e /dev/binder ]" not in proof,
          "the proof does not test the runner's own /dev for the guest's device")

    print("the container claims keep a silent probe apart from a broken Android")
    # Run 50759890093's container probe said "the property area is there and empty" while
    # /dev/__properties__ held 268 entries, and servicemanager had waydroidhardware but not
    # waydroidplatform. Both are claims now, and both must have an unmeasured answer.
    check('claim unmeasured "android-properties"' in proof,
          "a container probe that printed nothing reads unmeasured for the properties")
    check('claim unmeasured "android-platform-service"' in proof,
          "and the same for the platform service")
    check('if [ -z "${CROWS:-}" ]; then' in proof,
          "the unmeasured branch is the operative one, not a dead line")
    # waydroid's own IPlatform.py asks servicemanager for exactly "waydroidplatform"; a substring
    # match would accept waydroidhardware, which is registered even when the platform is not.
    check('*waydroidplatform*)' in proof, "the platform claim matches the exact service name")
    check("SERVICE_NAME = \"waydroidplatform\"" in read(os.path.join(root, "build", "ANDROID.md")),
          "the known-issue line says what waydroidplatform actually is")

    print("a denial that is swallowed is not an empty property area")
    # The quick fix for a denial is permissive mode, which would make every claim pass on a runtime
    # we could not ship. So the denial is a failed claim with its own lines, and the probe asks for
    # one property by name and reads the serial file rather than trusting a bare getprop.
    check('claim failed "android-properties-selinux"' in proof,
          "an SELinux denial on the property area is a failed claim with its lines")
    check('claim unmeasured "android-properties-selinux"' in proof,
          "an unreadable dmesg reads unmeasured")
    check("permissive" in proof, "the claim says a policy fix, not permissive mode")
    check("container propread" in proof and "container propserial" in proof,
          "the proof reads the named-property and serial rows")
    program_text = read(os.path.join(root, "build", "live", "includes.chroot", "usr", "local", "bin", "orion-androidd"))
    # The row itself, not the word: "avc" also appears in the filter that builds the row, so a
    # check for the word passed while the row was renamed out of existence.
    check('say("container", "propread"' in program_text,
          "the container probe prints the propread row")
    # The denial branch itself: the row name alone appears in three branches, so a check for the
    # name passed while the branch that carries the denial lines had been renamed away.
    check('say("container", "avc", "; ".join(clip(d, 110) for d in firstn(denials, 3)))' in program_text,
          "the container probe prints the denial lines themselves")
    check('"ro.build.id"' in program_text and 'properties_serial' in program_text,
          "and it asks for a named property and the serial file, not a bare getprop")

    print("the verdict is published into the tree")
    check("Publish the verdict into the tree" in workflow, "the workflow has a verdict step")
    check("proof/last-run.json" in workflow, "the workflow names proof/last-run.json")
    check(bool(re.search(r"^permissions:\n(?:.*\n)*?  contents: write", workflow, re.M)),
          "the workflow is allowed to write the tree")
    # The push line itself, not a mention of the branch anywhere in the file: a check that reads
    # any occurrence passes on the echo line under a push that no longer names a branch.
    check(bool(re.search(r'git push origin "HEAD:\$GITHUB_REF_NAME"', workflow)),
          "the verdict is pushed to the branch the run is on")
    # A proof can measure something and leave it readable nowhere: run 51277274490 did, because
    # gh release create --target "$GITHUB_SHA" needs a workflow-scoped token whenever that commit's
    # .github/workflows/ differs from the default branch, and the Actions token cannot have one. The
    # tag points at the default branch head now, the notes carry the measured commit, and the release
    # is read back before it is called published.
    check('--target "$GITHUB_SHA"' not in workflow,
          "the proof release does not target the measured commit")
    check('gh release view "$tag" --json url,tagName' in workflow,
          "the release is read back before it is called published")
    check('PUBLISH FAILED: no release $tag exists' in workflow,
          "a create that produced nothing fails the step")
    check('build/known-gaps.json' in workflow
          and os.path.exists(os.path.join(root, "build", "known-gaps.json")),
          "a known gap in the runtime is named in the row")
    # A queued run reads like any other from outside. On 2026-12-23 two lanes could not tell whether
    # the queued proof carried proof_timeout=7200 or the 1800 default, so the run prints what it was
    # asked for before anything else runs - in both jobs.
    check(workflow.count('echo "proof_timeout: ${{ inputs.proof_timeout }}"') == 2,
          "both jobs print the timeout the run was dispatched with")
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
    # Guarded or not: the upload may sit behind "if ! " so that a failed upload is a failed step,
    # which is stronger than the bare call this check was written against - run 50797343216's
    # upload failed against a release that had never been created and the step went green.
    check(bool(re.search(r"^\s*(?:if ! )?gh release upload .*--clobber", workflow, re.M)),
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

    print("a resident module is not mistaken for a load")
    check_binder_reload(root)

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

    # The proof writes verdict|name|detail. Run 50759890093's verdict file said
    # {"name": "proven", "verdict": "android-binder"}, a file that answers the question backwards.
    doc, _ = run_writer(root, "proven|android-binder|the module is on the disc\n", 0)
    if check(bool(doc) and doc.get("claims"), "the proof's own claim order is read"):
        first = doc["claims"][0]
        check(first.get("name") == "android-binder",
              "the name is the name, not the verdict", str(first))
        check(first.get("verdict") == "proven", "the verdict is the verdict", str(first))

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


def check_binder_reload(root):
    """A resident module makes modprobe a no-op that exits 0 and creates nothing.

    Run 50758462705 failed android-binder-device on 2026-12-21 and the code could not tell "the
    driver inserted and made no node" from "the driver was already there and nothing ran". This
    runs load_binder() against a stub modprobe and requires the unload before the load.
    """
    program = os.path.join(root, "build", "live", "includes.chroot", "usr", "local", "bin", "orion-androidd")
    if not os.path.exists(program):
        return check(False, "orion-androidd is in the tree", program)
    work = tempfile.mkdtemp()
    try:
        stub = os.path.join(work, "modprobe")
        with open(stub, "w", encoding="utf-8") as handle:
            handle.write("""#!/bin/sh
echo "modprobe $*" >> "$BT/log"
if [ "$1" = "-r" ]; then
  grep -v '^binder_linux ' "$BT/modules" > "$BT/modules.tmp" || true
  mv "$BT/modules.tmp" "$BT/modules"
  exit 0
fi
case "$*" in
  *devices=binder*) printf 'binder_linux 1 0 - Live 0x0\n' >> "$BT/modules"; : > "$BT/binder"; exit 0 ;;
esac
printf 'binder_linux 1 0 - Live 0x0\n' >> "$BT/modules"
exit 0
""")
        os.chmod(stub, 0o755)
        run_dir = os.path.join(work, "run")
        os.makedirs(run_dir)
        with open(os.path.join(run_dir, "modules"), "w", encoding="utf-8") as handle:
            handle.write("binder_linux 1 0 - Live 0x0\n")
        log = os.path.join(run_dir, "log")
        open(log, "w").close()
        probe = os.path.join(work, "probe.py")
        with open(probe, "w", encoding="utf-8") as handle:
            handle.write("""import importlib.util, sys
from importlib.machinery import SourceFileLoader
loader = SourceFileLoader("od", sys.argv[1])
spec = importlib.util.spec_from_loader("od", loader)
module = importlib.util.module_from_spec(spec)
loader.exec_module(module)
print("exit:", module.load_binder())
""")
        env = dict(os.environ, BT=run_dir, ORION_ANDROID_MODPROBE=stub,
                   ORION_ANDROID_MODULES=os.path.join(run_dir, "modules"),
                   ORION_ANDROID_BINDER_DEV=os.path.join(run_dir, "binder"))
        done = subprocess.run([sys.executable, "-B", probe, program], capture_output=True, text=True,
                              timeout=120, env=env)
        calls = open(log, encoding="utf-8").read()
        unload = calls.find("modprobe -r binder_linux")
        load = calls.find("modprobe binder_linux devices=")
        check(unload != -1, "a resident module with no device is unloaded first",
              calls.strip() or done.stderr[-200:])
        check(load != -1 and (unload == -1 or unload < load),
              "and the load with its parameters follows the unload", calls.strip())
        check("exit: 0" in done.stdout, "and the device is then there", done.stdout.strip()[-200:])
        check("reload" in done.stdout, "the log says it unloaded a resident module",
              done.stdout.strip()[:200])
    finally:
        shutil.rmtree(work, ignore_errors=True)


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
        ("a broken probe is blamed on the driver", proof,
         'elif [ -z "${DEV:-}" ] && [ -z "${RC_B:-}" ]; then', 'elif false; then'),
        ("a failed device claim drops the driver's log", proof, "kernel log ${BLOG:-unread}", ""),
        ("a denied property read is reported as an empty area", proof,
         'claim failed "android-properties-selinux"', 'claim proven "android-properties-selinux"'),
        ("the probe stops reading the kernel's denials", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'say("container", "avc", "; ".join(', 'say("container", "nope", "; ".join('),
        ("a silent container probe is called broken Android", proof,
         'if [ -z "${CROWS:-}" ]; then', 'if false; then'),
        ("the platform claim accepts any waydroid service", proof, '*waydroidplatform*)', '*waydroid*)'),
        ("the known-issue line is gone", "build/ANDROID.md",
         'SERVICE_NAME = "waydroidplatform"', 'SERVICE_NAME = something else'),
        ("the verdict lists frames that were not flushed yet", proof,
         "trap 'rc=$?; harness_guard \"$rc\"; flush_shots; summary \"$HARNESS_RC\"; kill $QPID 2>/dev/null; exit \"$HARNESS_RC\"' EXIT",
         "trap 'rc=$?; harness_guard \"$rc\"; summary \"$HARNESS_RC\"; kill $QPID 2>/dev/null; exit \"$HARNESS_RC\"' EXIT"),
        ("the claims reader swaps the name and the verdict", writer,
         "                if parts[0] in VERDICT_WORDS:", "                if False:"),
        ("a resident module is never unloaded", "build/live/includes.chroot/usr/local/bin/orion-androidd", '    if state == "no-device":', '    if False:'),
        ("the guest's device is read off the runner", proof,
         'if printf \'%s\' "${DEV:-}" | grep -q binder; then', 'if [ -e /dev/binder ] || printf \'%s\' "${DEV:-}" | grep -q binder; then'),
        ("a failed push takes the frames with it", workflow,
         "      - name: Publish the frames where a URL returns them\n        if: always()",
         "      - name: Publish the frames where a URL returns them\n        if: success()"),
        ("the proof stops writing a verdict", proof,
         "trap 'rc=$?; harness_guard \"$rc\"; flush_shots; summary \"$HARNESS_RC\"; kill $QPID 2>/dev/null; exit \"$HARNESS_RC\"' EXIT",
         "trap 'rc=$?; harness_guard \"$rc\"; flush_shots; kill $QPID 2>/dev/null; exit \"$HARNESS_RC\"' EXIT"),
        ("the writer always says proven", writer,
         '        "verdict": verdict,', '        "verdict": "proven",'),
        ("the writer drops the frames", writer, '"frames": frames_in(args.frames_dir),', '"frames": [],'),
        ("the writer stops carrying the claims", writer, '"claims": claims,', '"claims": [],'),
        ("the proof passes a flag the writer does not take", proof,
         '--host-kvm "${HOST_KVM:-unread}" \\', '--host-kvmm "${HOST_KVM:-unread}" \\'),
        ("a failed writer is swallowed again", proof, 'if [ "$wrc" -ne 0 ]; then', 'if false; then'),
        ("a stale verdict ships as this run's", workflow,
         'if [ "$wrote" != "$GITHUB_RUN_ID" ]; then', 'if false; then'),
        ("the user's waydroid tree is left root-owned", "build/live/hooks/live/0400-orion-android.hook.chroot",
         'chown -R "$OWNER" "$home/.local"', 'true # chown -R "$OWNER" "$home/.local"'),
        ("the applications directory is never made", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'os.makedirs(os.path.join(homedata, "share/applications"), exist_ok=True)',
         'pass'),
        ("the verdict drops the session log's own line", proof,
         'SCREEN_NOTE=" :: the session log says: ${SCREEN_ERR}"', 'SCREEN_NOTE=""'),
        ("the verdict stops saying which machine measured it", writer, '"host": {', '"machine": {'),
        ("the install lists once again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         "since_boot is not None and now - since_boot >= INSTALL_LIST_WAIT",
         "since_boot is not None and now - since_boot >= 0"),
        ("the install row drops the boot state", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'if declared and bootv != "1":', 'if False:'),
        # The plant is the attach loop's gate, and it has to be the attach loop's: `if bootv == "1":`
        # now appears twice - once in the attach wait and once in ready's - and the self-test plants
        # by replacing the first occurrence only, so a plant on the bare line lands on ready's copy
        # and leaves the attach gate alive. That is how this defect passed as a green once.
        ("the container's existence is not waited for", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         '                bootv, boot_route = boot_completed()\n                if bootv == "1":\n                    break',
         '                bootv, boot_route = boot_completed()\n                break'),
        ("a cut row stops saying it was cut", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'return flat[:limit] + " ...[cut at %d, %d more]" % (limit, len(flat) - limit)', 'return flat[:limit]'),
        ("the metadata directory is never made", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'container_cmd(["/system/bin/mkdir", "-p", "/data/metadata"], timeout=30)',
         'container_cmd(["/system/bin/true"], timeout=30)'),
        ("the zygote probe stops finding the holders", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'if os.readlink(os.path.join(fddir, fd)) != want:', 'if False:'),
        ("the service count loses its boot_completed", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         '"count=%d boot_completed=%s via %s at %s"', '"count=%d at %s"'),
        ("another lane's probe row is dropped again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'say("container", "metadatalook"', 'say("container", "metadata-nope"'),
        ("a failed screen stops the proof before the install", proof,
         'echo "FINDING: the screen claim failed. The install and the launch are measured anyway',
         'exit 1; echo "FINDING: the screen claim failed. The install and the launch are measured anyway'),
        ("the client's early exit ends the screen again", "build/live/includes.chroot/usr/local/bin/orion-android",
         "            relaunches += 1", "            return 1"),
        ("a relaunch claims the screen name", "build/live/includes.chroot/usr/local/bin/orion-android",
         'say("screenretry", "retry"', 'say("screen", "retry"'),
        ("the boot signal falls back to nothing", "build/live/includes.chroot/usr/local/bin/orion-android",
         'platform = "" if boot == "1" else android_platform()', 'platform = ""'),
        ("the properties claim stops reading the row's exit code", proof,
         'PROP_RC="${PROPS_ROW#*propread rc=}"', 'PROP_RC="0"'),
        ("the SELinux claim stops reading dmesg's exit code", proof,
         'AVC_RC="${AVC_ROW#*dmesg (rc=}"', 'AVC_RC="0"'),
        ("a disc with no system images measures on anyway", proof,
         'echo "FINDING: this image cannot run Android', 'echo "FINDING: measuring anyway'),
        ("the root half stops answering the platform question", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'if verb == "platform":', 'if False:'),
        ("the readiness verb sleeps instead of waiting for the event", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         '            if bootv == "1":\n                break', '            if bootv == "never":\n                break'),
        ("the session claim stops carrying the ownership", proof,
         " :: home ${HOMEDATA:-unread}", ""),
        ("the disc names itself by its version, which two builds share", proof,
         'ISO_SHA="$(sha256sum "$ISO" 2>/dev/null | cut -d\' \' -f1)"', 'ISO_SHA="orbit"'),
        ("the disc stops saying where it came from", proof,
         'ISO_ORIGIN="$(head -1 "$ISO_ORIGIN_FILE")"', 'ISO_ORIGIN=""'),
        ("a fetched disc is named the artifact it is not", proof,
         'if [ "$ISO_ORIGIN_SHA" != "$ISO_SHA" ]; then', 'if false; then'),
        ("the proof's own build stops installing the Arabic font", workflow,
         '            fonts-dejavu-core fonts-noto-core libraqm0', '            fonts-dejavu-core'),
        ("the proof's own build passes a value it does not record", workflow,
         'ORION_ANDROID_IMAGE="$PROOF_ANDROID_IMAGE" \\', 'ORION_ANDROID_IMAGE=1 \\'),
        ("a disc the workflow did not build is never asked", workflow,
         'bash tools/ci/disc-build-flags.sh', 'echo 1'),
        ("the disc's own record is read without opening the disc", "tools/ci/disc-build-flags.sh",
         '7z x -so "$iso" live/filesystem.squashfs', 'true'),
        ("a disc whose record says no runtime measures on anyway", proof,
         'if [ "$ISO_ANDROID_IMAGE" = "0" ]; then', 'if false; then'),
        ("the screen gives up on Android in four minutes again", "build/live/includes.chroot/usr/local/bin/orion-android",
         'ORION_ANDROID_BOOT_WAIT", "1800"', 'ORION_ANDROID_BOOT_WAIT", "240"'),
        ("the app-log row is promised and never written", proof,
         'claim unmeasured "android-app-log"', 'claim proven "android-app-log"'),
        ("the worktree stays root-owned before the stash", workflow,
         'sudo chown -R "$(id -u):$(id -g)" .', 'true'),
        ("the crash row keeps only the headers again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'elif current is not None and len(current) < 9:', 'elif False:'),
        ("the APK is copied by the user instead of the root half", "build/live/includes.chroot/usr/local/bin/orion-android",
         'helper("installcopy", path', 'helper("installcopy-missing", path'),
        ("the probe measures without saying it started", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'the container probe started at', 'probe'),
        ("Android's log from boot is never captured", proof,
         'run logcatboot', 'run logcat-nope'),
        ("an exit code that arrived late reads as a question mark", proof,
         '"${v:-nomarker}"', '"${v:-?}"'),
        ("the logcat row is discarded again", proof,
         "run logcatboot; echo", "run logcatboot >/dev/null 2>&1; echo"),
        ("a count that disagrees with its own list decides a failure", proof,
         '_n_count" != "$_n_list"', '"$_n_count" = "$_n_list"'),
        ("the copy verb takes its source from its own path again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         "        src = arg", "        src = argv[0] if argv else \"\""),
        ("the screen row judges the boot state again", "build/live/includes.chroot/usr/local/bin/orion-android",
         'this row does not judge', 'boot: %s; waydroidplatform:'),
        ("a cut in the client stops declaring itself", "build/live/includes.chroot/usr/local/bin/orion-android",
         'return flat[:limit] + " ...[cut at %d, %d more]" % (limit, len(flat) - limit)', 'return flat[:limit]'),
        ("the copy's rows are swallowed again", "build/live/includes.chroot/usr/local/bin/orion-android",
         '        if _line.startswith("ORIONANDROID"):\n            print(_line)', '        pass'),
        ("a row is cut with a raw slice again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'clip(rendered, 1200)', 'rendered[:1200]'),
        ("an unclassified HAL row reads as present again", proof,
         '*"hal=present"*)', '*)'),
        ("a capture is grepped and then cut", proof,
         '    INSTALL_SAID="$(ask AISAID \'echo "AISAID_${TAG}=$(grep -aE "install (said|fail|unmeasured|timeout)" /tmp/android-install.log 2>/dev/null | tr "\\n" "|")"\' | cutd 600)"',
         '    INSTALL_SAID="$(ask AISAID \'echo "AISAID_${TAG}=$(grep -a \'install said\' /tmp/android-install.log 2>/dev/null | cut -c1-300 | tr "\\n" "|")"\' | cutd 600)"'),
        ("the cap is a byte count instead of a cut", proof,
         'INSTALL_LOG="$(ask AILOG \'echo "AILOG_${TAG}=$(tr "\\n" "|" < /tmp/android-install.log 2>/dev/null)"\' | cutd 300)"',
         'INSTALL_LOG="$(ask AILOG \'echo "AILOG_${TAG}=$(tr "\\n" "|" < /tmp/android-install.log 2>/dev/null | head -c 300)"\' | cutd 300)"'),
        ("the bound stops leaving a record", workflow,
         "state=stopped-at-bound detail=the-3300s-wall-clock-bound", "state=stopped"),
        ("a hung installer is left without its logs", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'say("install", "hanglogcat"', 'pass #'),
        ("a doubled letter loses the row again", proof,
         "sed 's/[A-Za-z]/&+/g'", "sed 's/x/x/g'"),
        ("the inner bound fires after the step's own timeout", workflow,
         "timeout --signal=TERM --kill-after=60 3300", "timeout --signal=TERM --kill-after=60 3600"),
        ("a disc is reused from any commit", workflow,
         "key: iso-${{ github.sha }}-${{ hashFiles(", "key: iso-${{ hashFiles("),
        ("a refused migration reads as completed", "build/vm-state.py",
         '"error", "failed", "not permitted", "invalid", "unknown"', '"error"'),
        ("the stub's fields slide by one", workflow,
         'write_stub "$WHY" "$NOTE" > proof/last-run.json', 'write_stub "$NOTE" "$WHY" > proof/last-run.json'),
        ("the instrument guard passes on its own text", proof,
         '-gt 1 ] || _missing=', '-gt 0 ] || _missing='),
        ("the install stops saying which context it ran in", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'say("install", "context", "the installer ran as %s" % ctx)', 'pass'),
        ("the screen failure hides the window time again", proof,
         'if [ -n "${SCREEN_WIN:-}" ]; then SCREEN_NOTE="${SCREEN_NOTE} :: ${SCREEN_WIN}"; fi', 'true'),
        ("the audio HAL only knows the HIDL name again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         're.search(r"android\.hardware\.audio\.service", l)', 're.search(r"android\.hardware\.audio@2\.0-service", l)'),
        ("the avc row is handed a raw item slice again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'for d in firstn(denials, 3))', 'for d in denials[:3])'),
        ("the inode trace stops saying how many it skipped", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'more inodes not traced', 'inodes traced'),
        ("a line window stops saying how much it left out", proof,
         'printf "[... %d later lines not shown]|" $((t-60))', 'true'),
        ("a row is cut with a raw slice again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'clip(rendered, 1200)', 'rendered[:1200]'),
        ("an unclassified HAL row reads as present again", proof,
         '*"hal=present"*)', '*)'),
        ("a capture is grepped and then cut", proof,
         '    INSTALL_SAID="$(ask AISAID \'echo "AISAID_${TAG}=$(grep -aE "install (said|fail|unmeasured|timeout)" /tmp/android-install.log 2>/dev/null | tr "\\n" "|")"\' | cutd 600)"',
         '    INSTALL_SAID="$(ask AISAID \'echo "AISAID_${TAG}=$(grep -a \'install said\' /tmp/android-install.log 2>/dev/null | cut -c1-300 | tr "\\n" "|")"\' | cutd 600)"'),
        ("the cap is a byte count instead of a cut", proof,
         'INSTALL_LOG="$(ask AILOG \'echo "AILOG_${TAG}=$(tr "\\n" "|" < /tmp/android-install.log 2>/dev/null)"\' | cutd 300)"',
         'INSTALL_LOG="$(ask AILOG \'echo "AILOG_${TAG}=$(tr "\\n" "|" < /tmp/android-install.log 2>/dev/null | head -c 300)"\' | cutd 300)"'),
        ("waydroid's own header is counted as a service again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         "                declared = int(_hm.group(1))\n                lines = lines[1:]",
         "                declared = int(_hm.group(1))"),
        ("a capture in front of a claim is truncated silently again", proof,
         'install.log 2>/dev/null)"\' | cutd 300)', 'install.log 2>/dev/null)"\' | cut -c1-300)'),
        ("the declaring cut stops saying what it dropped", proof,
         '...[cut at %d, %d more]', '...'),
        ("the install claim stops quoting the installer's own words", proof,
         ":: said: ${INSTALL_SAID}", ":: "),
        ("a probe's answer is thrown away again", proof,
         'run vendorhal; echo', 'run vendorhal >/dev/null 2>&1; echo'),
        ("a usage message counts as Android's log again", proof,
         'LOGCAT_SHAPED=0', 'LOGCAT_SHAPED=1'),
        ("the vendor audio HAL is never asked", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'if verb == "vendorhal":', 'if False:'),
        ("a row carries raw device bytes again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         're.sub(r"[\\x00-\\x08\\x0b-\\x1f\\x7f]", " ", text or "")', 'text or ""'),
        ("a doubled verb letter kills the row again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'if argv[1] not in ("run", "runn"):', 'if argv[1] != "run":'),
        ("the install looks for a container path in the guest", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         '_ns = "container" if arg.startswith("/data/local/tmp/") else "guest"', '_ns = "guest"'),
        ("the crashlog row is written raw again", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         'rendered = re.sub(r"\s+", " ", rendered).strip()', 'pass'),
        ("the runtime never hands the user their own tree", "build/live/includes.chroot/usr/local/bin/orion-androidd",
         "                os.chown(base, owner.pw_uid, owner.pw_gid)", "                pass"),
        ("the cap is an awk slice", proof,
         'LOGCAT_HEAD="$(ask ALOGCATBOOT \'echo "ALOGCATBOOT_${TAG}=$(f=/tmp/orion-android-logcat.log; head -60 "$f" 2>/dev/null | tr "\\n" "|"; t=$(wc -l < "$f" 2>/dev/null); [ -n "$t" ] && [ "$t" -gt 60 ] && printf "[... %d later lines not shown]|" $((t-60)))"\' | cutd 3000)"',
         'LOGCAT_HEAD="$(ask ALOGCATBOOT \'echo "ALOGCATBOOT_${TAG}=$(f=/tmp/orion-android-logcat.log; head -60 "$f" 2>/dev/null | awk \'{print substr($0,1,300)}\' | tr "\\n" "|"; t=$(wc -l < "$f" 2>/dev/null); [ -n "$t" ] && [ "$t" -gt 60 ] && printf "[... %d later lines not shown]|" $((t-60)))"\' | cutd 3000)"'),
    ]

    caught = 0
    for name, target, old, new in defects:
        work = tempfile.mkdtemp()
        try:
            for relative in (workflow, proof, writer, "build/ANDROID.md",
                             "tools/ci/disc-build-flags.sh",
                             "build/live/includes.chroot/usr/local/bin/orion-androidd",
                             "build/live/hooks/live/0400-orion-android.hook.chroot",
                             "build/live/includes.chroot/usr/local/bin/orion-android",
                             "tools/ci/disc-build-flags.sh",
                             "build/vm-state.py"):
                source = os.path.join(root, relative)
                if not os.path.exists(source):
                    continue
                destination = os.path.join(work, relative)
                os.makedirs(os.path.dirname(destination), exist_ok=True)
                shutil.copy2(source, destination)
            path = os.path.join(work, target)
            text = read(path)
            hits = text.count(old)
            if hits == 0:
                print("  SKIP the defect could not be planted (%s): %r is not in %s" % (name, old, target))
                continue
            if hits > 1:
                # A plant anchored on a string that is no longer unique lands on whichever
                # occurrence comes first, leaves the real one alive, and the gate passes - a plant
                # that breaks by passing. Count it as a miss so the self-test fails instead.
                print("  AMBIGUOUS the anchor appears %d times (%s): %r in %s"
                      % (hits, name, old, target))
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
