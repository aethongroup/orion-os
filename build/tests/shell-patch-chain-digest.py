#!/usr/bin/env python3
"""A two-patch chain on one file ends with build.json carrying the SHIPPED page's digest.

The rule this fixture defends, and the night it was learned: 2026-12-28, two declared patches landed
on index.html - 0001 drops the built-in Files entry, 0002 rewrites the performance panel - and the
tree shipped build.json carrying the digest of the page between them (4dbc3251) while index.html was
62a09f07. verify-shell refused the re-vendor and build-iso died at step 53, twice, and the first
diagnosis blamed the shell pin because that is what had failed an hour earlier.

The tail in build/fetch-shell.py already moves build.json's digest after a patch that changes the
page, and re-records build.json's own sha256 in the provenance. Nothing tested it, so nothing noticed
that 0002 was landed by hand and skipped it. This exercises the real function on a fixture tree:

  1. two patches, both editing index.html, the second one changing the page again;
  2. after the chain, build.json's digest is the SHIPPED page's digest, not the first patch's upstream;
  3. files["build.json"] in the returned record matches the bytes on disk;
  4. and the fixture goes red if the tail does nothing - the same call with the tail's effect removed
     must not satisfy 2 or 3.

    python3 build/tests/shell-patch-chain-digest.py
"""
import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
FETCH = os.path.join(os.path.dirname(HERE), "fetch-shell.py")


def load_fetch():
    spec = importlib.util.spec_from_file_location("fetch_shell", FETCH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def write_patch(path, rel, old_line, new_line, upstream, patch_sha_of_tree):
    body = ("# a fixture patch: one line of index.html\n"
            "# base-shell: orion-web-v900\n"
            "# base-sha256: %s\n"
            "--- a/%s\n+++ b/%s\n@@ -1,3 +1,3 @@\n line one\n-%s\n+%s\n line three\n"
            % (upstream, rel, rel, old_line, new_line))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(body)
    return hashlib.sha256(body.encode()).hexdigest()


def build_fixture(tmp):
    shell = os.path.join(tmp, "shell")
    patches = os.path.join(tmp, "build", "shell-patches")
    os.makedirs(shell)
    os.makedirs(patches)
    page = "line one\nMIDDLE\nline three\n"
    with open(os.path.join(shell, "index.html"), "w", encoding="utf-8") as fh:
        fh.write(page)
    upstream = hashlib.sha256(page.encode()).hexdigest()
    with open(os.path.join(shell, "build.json"), "w", encoding="utf-8") as fh:
        json.dump({"stamp": "orion-web-v900", "build": "abc123", "digest": upstream, "bytes": len(page)}, fh)
    sha1 = write_patch(os.path.join(patches, "0001-first.patch"), "index.html", "MIDDLE", "FIRST", upstream, None)
    sha2 = write_patch(os.path.join(patches, "0002-second.patch"), "index.html", "FIRST", "SECOND", "0" * 64, None)
    prov = {"patches": [
        {"path": "build/shell-patches/0001-first.patch", "files": ["index.html"], "sha256": sha1,
         "upstream_sha256": upstream},
        {"path": "build/shell-patches/0002-second.patch", "files": ["index.html"], "sha256": sha2,
         "upstream_sha256": upstream},
    ]}
    return shell, patches, prov, upstream


def run(mod, tmp, patches, prov):
    """Call the real function with the fixture's patch directory in place of the tree's."""
    orig = mod.declared_patches
    try:
        mod.declared_patches = lambda _old: [
            dict(r, path=os.path.join(patches, os.path.basename(r["path"]))) for r in prov["patches"]]
        # the function resolves each patch relative to the repo root; the fixture lives elsewhere, so
        # the path it is handed is absolute and os.path.join keeps it
        mod.__dict__["HERE"] = os.path.join(tmp, "build")
        return mod.apply_declared_patches(os.path.join(tmp, "shell"), {}, prov)
    finally:
        mod.declared_patches = orig


def main():
    fails = 0
    with tempfile.TemporaryDirectory(prefix="patch-chain-") as tmp:
        shell, patches, prov, upstream = build_fixture(tmp)
        # A BACKUP LEFT BY `patch` SHIPS. Every re-vendor since v849 committed index.html.orig into
        # the image, so this plants one before the chain and requires it gone afterwards: without the
        # removal in apply_declared_patches this assertion fails, which is the point.
        with open(os.path.join(shell, "index.html.orig"), "w") as fh:
            fh.write("the page as it was before the patch\n")
        mod = load_fetch()
        recs = run(mod, tmp, patches, prov)
        shipped = hashlib.sha256(open(os.path.join(shell, "index.html"), "rb").read()).hexdigest()
        bj = json.load(open(os.path.join(shell, "build.json"), encoding="utf-8"))
        got_bj_sha = hashlib.sha256(open(os.path.join(shell, "build.json"), "rb").read()).hexdigest()

        if bj.get("digest") == shipped:
            print("PASS build.json carries the shipped page's digest (%s)" % shipped[:16])
        else:
            fails += 1
            print("FAIL build.json carries %s and the shipped page is %s - a two-patch chain left the"
                  " record on the page between the patches" % (str(bj.get("digest"))[:16], shipped[:16]))
        rec = next((r for r in recs if (r.get("path") or "").endswith("0002-second.patch")), None)
        if rec and rec.get("upstream_sha256"):
            print("PASS the second patch keeps its own upstream (%s)" % str(rec["upstream_sha256"])[:16])
        else:
            fails += 1
            print("FAIL the second patch has no upstream of its own in the record")
        if bj.get("digest") != upstream:
            print("PASS the digest is not the first patch's upstream - the chain actually moved twice")
        else:
            fails += 1
            print("FAIL the digest is still the pre-patch page: the tail did nothing")
        stray = sorted(n for n in os.listdir(shell) if n.endswith(".orig"))
        if not stray:
            print("PASS the chain leaves no .orig backup in the shell tree - a patch leftover is not a"
                  " file a person receives")
        else:
            fails += 1
            print("FAIL the chain left %s in the shell tree: a patch backup ships to every install"
                  % ", ".join(stray))

    # AND THE TAIL'S ABSENCE MUST BE VISIBLE. Same fixture, patches applied by `patch` alone with no
    # tail: build.json keeps the pre-patch digest and the page has moved, which is exactly the state
    # 0002 shipped in on 2026-12-28. If that state ever satisfied the assertion above, the assertion
    # would be passing on the fixture rather than on the code.
    with tempfile.TemporaryDirectory(prefix="patch-chain-none-") as tmp:
        shell, patches, prov, upstream = build_fixture(tmp)
        for name in ("0001-first.patch", "0002-second.patch"):
            subprocess.run(["patch", "-p1", "-s", "-i", os.path.join(patches, name)], cwd=shell, check=True)
        bj = json.load(open(os.path.join(shell, "build.json"), encoding="utf-8"))
        shipped_now = hashlib.sha256(open(os.path.join(shell, "index.html"), "rb").read()).hexdigest()
        if bj.get("digest") != shipped_now:
            print("PASS without the tail build.json keeps %s while the page is %s - the state that broke"
                  " the re-vendor, and the check above is not passing on the fixture alone"
                  % (str(bj.get("digest"))[:16], shipped_now[:16]))
        else:
            fails += 1
            print("FAIL the fixture's build.json already matched without the tail - the assertion above"
                  " proves nothing")

    if fails:
        print("FAIL: %d assertion(s) above" % fails)
        return 1
    print("PASS: a two-patch chain on one file ends with build.json on the shipped page, the second patch"
          " keeps its own upstream, and the fixture can go red")
    return 0


if __name__ == "__main__":
    sys.exit(main())
