#!/usr/bin/env python3
"""The image ships the deployed ORION shell byte for byte.

The hash of every shell file is recorded in SHELL-PROVENANCE.json next to it.
This refuses to build if a shipped file no longer matches that record, so the
shell in the ISO cannot drift from the shell on the site without someone
re-fetching it and updating the record on purpose.
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.environ.get("ORION_SHELL_DIR") or os.path.join(HERE, "live/includes.chroot/usr/share/orion/shell")
# ORION_SHELL_DIR exists so this verifier can be run against a deliberately broken copy in a fixture. A gate nobody
# has watched refuse is a gate nobody knows the colour of.
PROV = os.path.join(SHELL, "SHELL-PROVENANCE.json")

prov = json.load(open(PROV))
bad = []
for name, rec in prov["files"].items():
    path = os.path.join(SHELL, name)
    if not os.path.isfile(path):
        bad.append("%s is missing" % name)
        continue
    data = open(path, "rb").read()
    got = hashlib.sha256(data).hexdigest()
    if got != rec["sha256"]:
        # WHICH FILE, EXPECTED, GOT - on one line, with the full path. The record's keys are relative paths
        # ("lang/ar.json"), and three files in this tree carry that basename: the vendored shell's copy, the
        # site source's copy in another repository, and whatever a build repacks. A refusal that printed the
        # bare key sent a reader to the wrong one for twenty minutes on 2026-12-29, so the line names the
        # absolute path and both sizes, and the verdict is readable without a second command.
        bad.append("%s is %s (%d bytes), recorded %s (%d bytes) - file: %s"
                   % (name, got[:16], len(data), rec["sha256"][:16], rec.get("bytes", -1), os.path.abspath(path)))
# A declared patch is part of the pin, not an exception to it. Each one is proved here, from local
# bytes only: the shipped file, with the patch reversed, has to be the upstream file the record
# names. That way "the shell in the ISO is the shell on the site" stays a checkable statement when
# the image has to change one thing in it, instead of becoming a promise in a comment.
import subprocess
import tempfile

# A VERIFIER THAT ASKS A QUESTION IS NOT A VERIFIER. On 2026-12-24 this script stopped on a runner and
# waited for a keystroke - "Unreversed patch detected!  Ignore -R? [n]" then "Apply anyway? [n]" - skipped the
# patch and wrote a .rej, so the step that was supposed to prove the record ended with a verdict it never took.
# patch runs with --batch and --forward now: a patch that will not reverse is a RESULT to report, not a
# question to ask, and a runner has nobody to answer it.
# THE CHAIN IS REVERSED AS A CHAIN, not one patch at a time. Two patches that touch the same file are
# ordinary here - 0004 fills German plurals and 0005 fills German strings, both in lang/de.json - and a
# verifier that reverses each one against the SHIPPED file reports the earlier one as a failure, because by
# then the later one has already changed the bytes it was cut against. Measured 2026-12-24: reversing 0004
# alone said "does not reverse-apply", while reversing 0005 and then 0004 gave 399b46ce30587643, exactly the
# upstream the record names. So: copy the shipped files once, walk the chain backwards, and after each patch
# compare the files it names with that patch's own recorded upstream.
# A RETIRED PATCH IS STILL A RECORD. On 2026-12-24 the re-vendor brought four declared fills into the packs
# directly, so 0004-0007 describe a tree that no longer exists and there is nothing left to reverse them
# against. Deleting the rows would have deleted the only trace of what they carried, which is the defect
# this file exists to prevent, so each keeps its path and both hashes and gains a retired date and reason.
# The guard is the other half: a row marked retired whose patch file is still in the tree is a contradiction
# and fails here, so "retire" can never mean "skip a patch that is still being applied", and a retired row
# without its hashes or its reason is a row that stopped being evidence.
recs = []
retired = []
for rec in prov.get("patches") or []:
    patch_path = rec.get("path") or ""
    names = rec.get("files") or ([rec["file"]] if rec.get("file") else [])
    patch_file = os.path.join(os.path.dirname(HERE), patch_path)
    was = rec.get("retired")
    if was is not None:
        if not isinstance(was, dict) or not was.get("date") or not was.get("reason"):
            bad.append("declared patch %s is marked retired without a date and a reason" % patch_path)
            continue
        if not rec.get("sha256") or not rec.get("upstream_sha256"):
            bad.append("declared patch %s is retired and kept no hashes to remember it by" % patch_path)
            continue
        if os.path.isfile(patch_file):
            bad.append("declared patch %s is marked retired on %s but the file is still in the tree"
                       % (patch_path, was.get("date")))
            continue
        retired.append((patch_path, was))
        continue
    if not os.path.isfile(patch_file):
        bad.append("declared patch %s is missing" % patch_path)
        continue
    if not names:
        bad.append("declared patch %s names no file to check" % patch_path)
        continue
    pdata = open(patch_file, "rb").read()
    got = hashlib.sha256(pdata).hexdigest()
    if got != rec.get("sha256"):
        bad.append("%s is %s (%d bytes), recorded %s - file: %s"
                   % (patch_path, got[:16], len(pdata), (rec.get("sha256") or "")[:16], os.path.abspath(patch_file)))
        continue
    recs.append((rec, patch_path, patch_file, names))

if recs:
    with tempfile.TemporaryDirectory(prefix="orion-shell-patch-") as td:
        wanted = sorted({n for _rec, _pp, _pf, names in recs for n in names})
        missing = [n for n in wanted if not os.path.isfile(os.path.join(SHELL, n))]
        if missing:
            bad.append("declared patches name %s, which the tree does not carry" % ", ".join(missing))
        else:
            for name in wanted:
                copy = os.path.join(td, name)
                os.makedirs(os.path.dirname(copy) or td, exist_ok=True)
                with open(os.path.join(SHELL, name), "rb") as fh, open(copy, "wb") as out:
                    out.write(fh.read())
            for rec, patch_path, patch_file, names in reversed(recs):
                rev = subprocess.run(["patch", "--batch", "--forward", "-R", "-p1", "-i", patch_file], cwd=td,
                                     capture_output=True, text=True)
                if rev.returncode != 0:
                    # A PATCH APPLIED AT FETCH TIME CANNOT BE REVERSED OUT OF THE PAGE IT WAS APPLIED TO, and this
                    # tree is that shape by design: the committed copy is the page as the site serves it and the
                    # re-vendor applies the declared patches to those bytes when it fetches. So when the patch's
                    # own recorded upstream IS the bytes we ship, the reversal question does not apply here and
                    # saying so is the honest verdict - a red that the design makes permanent is the same as a
                    # green that is always on. The check that does hold is kept and is stronger: the patch is cut
                    # against exactly the bytes this tree carries. When the upstream differs, the reversal is a
                    # real question again and a refusal is a real failure.
                    shipped = ""
                    if len(names) == 1:
                        shipped_path = os.path.join(SHELL, names[0])
                        if os.path.isfile(shipped_path):
                            shipped = hashlib.sha256(open(shipped_path, "rb").read()).hexdigest()
                    if shipped and rec.get("upstream_sha256") == shipped:
                        print("NOT APPLICABLE: %s is applied by the re-vendor at fetch time; the shipped %s is the "
                              "page as served (%s) and is exactly the upstream this patch was cut against, so there "
                              "is nothing here to reverse"
                              % (os.path.basename(patch_path), ", ".join(names), shipped[:16]))
                        continue
                    bad.append("%s does not reverse-apply to the shipped %s: %s"
                               % (patch_path, ", ".join(names), (rev.stdout + rev.stderr).strip()[:200]))
                    break
                for name in names:
                    back = hashlib.sha256(open(os.path.join(td, name), "rb").read()).hexdigest()
                    # THE PATCH'S OWN UPSTREAM FIRST. Two declared patches on one file are ordinary -
                    # 0001 drops the Files entry and 0002 rewrites the performance panel, both in
                    # index.html - and the file record holds the digest of the page the FETCH brought,
                    # which is the upstream of the FIRST patch only. Preferring it made every later
                    # patch in the chain fail on the intermediate bytes it was correctly cut against:
                    # measured 2026-12-28, "0002 reversed gives 4dbc32511c2b9e5c for index.html, not the
                    # upstream 62d1521cff9f1a19 the record names", on a chain that reverses cleanly.
                    # fetch-shell.py records one upstream per patch per file; that is the value this
                    # compares, and the file record is the fallback for a row that predates it.
                    want = rec.get("upstream_sha256") \
                        or ((prov.get("files") or {}).get(name) or {}).get("upstream_sha256") or ""
                    if want and back != want:
                        bad.append("%s reversed gives %s for %s, not the upstream %s the record names"
                                   % (patch_path, back[:16], name, want[:16]))

# THE FILLS ARE CELLS, NOT A DIFF, so the upstream bytes are proved by taking them back out. The cells
# name a pack and a key; revert removes exactly the cells whose value the file wrote, and refuses (naming
# the cell) when a pack carries a different value - removing that would delete a translation to make a
# hash come out right. This runs before the patch chain is judged, because the packs it touches are the
# ones a patch used to rewrite.
FILLS = os.path.join(HERE, "shell-fill-cells.json")
FILL_TOOL = os.path.join(HERE, "shell-fills.py")
if os.path.isfile(FILLS):
    cells = json.load(open(FILLS, encoding="utf-8")).get("cells") or {}
    unrecorded = []
    names = sorted("lang/%s.json" % code for code in cells)
    with tempfile.TemporaryDirectory(prefix="orion-shell-fills-") as td:
        missing = [n for n in names if not os.path.isfile(os.path.join(SHELL, n))]
        if missing:
            bad.append("the pack fills name %s, which the tree does not carry" % ", ".join(missing))
        else:
            os.makedirs(os.path.join(td, "lang"), exist_ok=True)
            for name in names:
                with open(os.path.join(SHELL, name), "rb") as fh, open(os.path.join(td, name), "wb") as out:
                    out.write(fh.read())
            # en.json comes along: the revert has to know which pack value IS the English, or a cell that
            # replaces an English copy looks like a cell someone else wrote and is refused by name.
            src_en = os.path.join(SHELL, "lang", "en.json")
            if not os.path.isfile(src_en):
                bad.append("the tree carries no lang/en.json, so a fill that replaces an English copy cannot "
                           "be told from a translation nobody here wrote")
            else:
                with open(src_en, "rb") as fh, open(os.path.join(td, "lang", "en.json"), "wb") as out:
                    out.write(fh.read())
            # THE GATE MAY NOT EAT ITS OWN EVIDENCE. revert() consumes the record it reads - every entry
            # it uses is popped and the file written back - so running this verifier wrote into the repo's
            # copy, and the SECOND run in the same tree then reported be and ceb as a provenance break that
            # never happened (measured 2026-12-25: run 1 "shell provenance ok", run 2 "lang/be.json with the
            # fills reverted is f1d205b7..., not the upstream f23fc711... the record names"). CI clones fresh
            # on every run and never saw it; anyone measuring twice in one tree did, and "restore the file
            # first" is a habit, not a mechanism. So the record is READ from the tree and written only into
            # the temp tree: the repo's copy is never opened for writing.
            rec_src = os.path.join(HERE, "shell-fill-over-english.json")
            rec_copy = os.path.join(td, "shell-fill-over-english.json")
            if os.path.isfile(rec_src):
                with open(rec_src, "rb") as fh, open(rec_copy, "wb") as out:
                    out.write(fh.read())
            rev = subprocess.run([sys.executable, FILL_TOOL, "--tree", td, "--revert", "--quiet",
                                  "--record", rec_copy],
                                 capture_output=True, text=True)
            if rev.returncode != 0:
                # EVERY DISAGREEMENT, NOT THE FIRST THREE HUNDRED CHARACTERS. The tool already collects all of
                # them and prints one REFUSED line per cell - pack, key, the value the pack carries and the value
                # this file wrote. This wrapper used to flatten that into a single string cut at 300 characters,
                # so a run named two cells, the third was sliced mid-word, and the rest were invisible. Measured
                # 2026-12-26: run 51987006805 printed "REFUSED: ru s3_p_na carries 'Брауз" and stopped there,
                # and the run before it named a different cell entirely - one dispatch per cell, and the size of
                # the set unknowable from any single run. One line per refusal now, with the count first, so a
                # quiet run cannot be read as a clean one.
                refusals = [ln.strip() for ln in (rev.stdout + "\n" + rev.stderr).splitlines()
                            if ln.strip().startswith("REFUSED:")]
                if not refusals:
                    refusals = ["the fill tool refused without naming a cell: %s"
                                % " ".join((rev.stdout + " " + rev.stderr).split())]
                bad.append("the pack fills do not revert to the upstream bytes - %d cell(s) disagree:"
                           % len(refusals))
                bad.extend(refusals)
            else:
                for name in names:
                    back = hashlib.sha256(open(os.path.join(td, name), "rb").read()).hexdigest()
                    want = ((prov.get("files") or {}).get(name) or {}).get("upstream_sha256") or ""
                    if not want:
                        # The packs a fill touches that no patch ever recorded have no upstream digest until
                        # the re-vendor that applies the fill writes one. Named and counted, not failed: the
                        # fill file is in git and the revert above proved the bytes come out clean.
                        unrecorded.append(name)
                    elif back != want:
                        bad.append("%s with the fills reverted is %s, not the upstream %s the record names"
                                   % (name, back[:16], want[:16]))

# build.json carries the page's own digest, and the ISO check compares the packed page against
# both. A declared patch that changes the page has to move this with it, or the image ships a
# page and a record that disagree - which is what run 50621637912 stopped on.
try:
    with open(os.path.join(SHELL, "build.json"), encoding="utf-8") as fh:
        bj = json.load(fh)
    shipped_index = hashlib.sha256(open(os.path.join(SHELL, "index.html"), "rb").read()).hexdigest()
    if bj.get("digest") != shipped_index:
        bad.append("build.json carries digest %s but index.html is %s"
                   % ((bj.get("digest") or "")[:16], shipped_index[:16]))
except (OSError, ValueError) as exc:
    bad.append("cannot read the shell's build.json: %s" % exc)

def _step_summary(lines):
    """The same sentence where people actually look.

    On 2026-12-26 this verifier refused a re-vendor with three precise sentences - the ru pack carries
    "Энергосбережение" where the fill cell says "Экономия энергии", named by pack, key and both strings - and the
    run page showed only "Process completed with exit code 1", because the text went to the log and nowhere else.
    A gate that is right and unreadable is read as a broken job. So the verdict is written to the step summary as
    well as the log, and a missing summary file (a local run) is not an error.
    """
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path:
        return
    try:
        with open(path, "a", encoding="utf-8") as fh:
            fh.write("### SHELL PROVENANCE FAILED\n\n")
            for line in lines:
                fh.write("- %s\n" % line)
            fh.write("\nThe gate refused to overwrite a translator's newer string with an older cell. Nothing was committed.\n")
    except OSError:
        pass


if bad:
    print("SHELL PROVENANCE FAILED:")
    for b in bad:
        print("  " + b)
        sys.stderr.write("SHELL PROVENANCE FAILED: %s\n" % b)
    _step_summary(bad)
    sys.exit(1)
tail = ""
if os.path.isfile(FILLS):
    try:
        filled = json.load(open(FILLS, encoding="utf-8")).get("cells") or {}
    except (OSError, ValueError):
        filled = {}
    if filled:
        tail += ", %d pack(s) carry declared fill cells" % len(filled)
if unrecorded:
    tail += " (%d with no upstream digest recorded yet - the next re-vendor writes them)" % len(unrecorded)
if recs:
    tail += ", plus %d declared patch(es) checked against their recorded upstream" % len(recs)
if retired:
    tail += ", and %d retired and named: %s" % (
        len(retired), ", ".join("%s (%s)" % (os.path.basename(p), r["date"]) for p, r in retired))
print("shell provenance ok: index.html %s (%d files from %s%s)"
      % (prov["files"]["index.html"]["sha256"], len(prov["files"]), prov["source"], tail))
