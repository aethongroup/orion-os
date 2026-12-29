# ORION ISO lane - findings for the next run

Written 2026-12-29 after run 52542612970 (verdict failure, head 55bd50f2). Each entry is something a
future run will hit again, with the place it lives. Nothing here is a product verdict.

## 1. A declared ceiling that is not enforced

`build/install-test.sh:2361` sets `FB_IDLE_CEIL=1800`; the loop that follows tests
`FB_IDLE_WAIT -ge FB_IDLE_CEIL`, then `sleep 30`, then `fb_poll_once` (which itself shells out to the
guest). Run 52542612970's row printed it in its own words: **"(waited 1845s, ceiling 1800s)"**.
1845 = 1800 + the 30 s sleep + the poll that came after the check. So the number the row prints is not
the number the loop enforces: the bound is tested before the last body runs, and the body is longer
than the slack anyone reading "ceiling 1800" would assume.

Same family as the rest of tonight's findings: a limit that is declared and not enforced reads exactly
like a limit that is enforced, until the day it matters. Not urgent, not patched. If it is patched, the
fix is to check the bound again after the sleep and before the next poll, and to print both numbers.

## 2. The artifact name moved and three download patterns did not (patched: 0052)

Run 52542612970's artifacts, from the API:

    orbit-os-0.9-523-55bd50f248e297522f3c9d85efcf09a441506775        2504296622
    orbit-os-0.9-523-55bd50f248e297522f3c9d85efcf09a441506775-parts  2504295524

The upload steps name them `${{ env.ISO_STEM }}-<run>-<sha>` (build-iso.yml:1272 and :1308). Three
download steps still asked for `orion-iso-${{ github.run_number }}-*`: publish, install, split.

Consequence, and it is the fifth unclassifiable refusal: the split job's step 4 "The ISO arrived, and
this says how much of it" ran 9 seconds, found `n=0`, and refused with a bare exit 3 whose sentence
blames the build - "The build job produced none, or the download pattern matched nothing" - about a
build that had produced a 2.5 GB image. The install step inside the build job never had this problem
because it reads the disc from its own workspace.

## 3. The kernel rows are green about a kernel the disc does not ship

`holdblocks ... (apt said: Held package)`, `newkernel ... (6.12.95+deb12-amd64, was 6.1.0-50-amd64)`
and `whichnew ... the default boot runs the newer kernel (6.12.95+deb12-amd64)` all passed.
`build/live/hooks/live/0100-orion.hook.chroot:511` writes exactly three source lines - bookworm main,
bookworm-security main, bookworm-updates main - and "backports" appears nowhere in `build/live` or
`build/build.sh`, with no apt pinning. The rows measure the harness's own append at
`install-test.sh:3052`, which is a thing the shipped disc does not do. Green about a machine nobody
runs is worse than a skipped row.

## 4. A refusal that cannot write its record is invisible (patched: 0051)

Run 52542612970, split job step 4: exit 3, and `/home/runner/work/_temp/could-not-run/` did not exist,
so the refusal appears in neither `failed_steps` nor `could_not_measure`. Two causes: the guard was a
raw `echo ... exit 3` that never called `tools/ci/could-not-run.sh`, and that file sets `-u` and not
`-e`, so its `mkdir -p` could fail silently and the helper would still print "marker written".
0051 makes the mkdir fatal and asserts the marker exists and is non-empty after the write.

## 5. The Windows products fail to install on the installed system

The four `wine-<id>` rows failed with "nothing was started: /usr/local/bin/orion-<id> does not exist on
the installed system" and the four `wine-entry-<id>` rows with "the installer ran but <X>.exe was not
found afterwards". The rows carry the harness's own flag (`WINE_<product>_NOLAUNCHER=1`) rather than the
installer's last lines, so the reason is not in the record yet. Fix queued: put the installer's own
last ~20 lines and the launcher step's output in the row.

Also a fixture bug, not a product bug: `files-open-exe` is unproven because Files refused the sample -
`{"error": "/home/orion/notepad.exe is outside what files may reach", "roots":
["/usr/share/orion/samples"]}` - the sample was placed outside the roots the app may read. Move it
inside `/usr/share/orion/samples`.
