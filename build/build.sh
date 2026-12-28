#!/bin/bash
# Build the ORION OS ISO with live-build. Must run as root (live-build chroots).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WORK="${WORK:-/tmp/orion-build}"
OUT="$ROOT/output"
# The image's file name, from the one place the version lives. Everything below uses this.
ISO_NAME="$(sh "$HERE/iso-name.sh")" || { echo "ERROR: cannot read the version from brand.env" >&2; exit 1; }
mkdir -p "$OUT"
rm -rf "$WORK"
mkdir -p "$WORK"
cd "$WORK"

echo "== bundle the company apps, refreshed from the live sites at build time =="
# The image must not bake a snapshot older than the build. On 2026-12-12 every pin in apps-pin.json was
# four days old while all eight products had moved, so an ISO built that day carried web apps that were
# not what the sites served - and it looked finished, which is worse than no ISO. So the build takes its
# snapshot now. A site that cannot be reached fails here, naming the product: bundle-apps exits 4 with the
# product and the URL rather than baking a stale copy.
UPDATE_PIN=1 python3 "$HERE/bundle-apps.py"
# And then prove that what is about to be baked is what the sites serve now. The pin was written by the
# fetch above, so comparing the two would be a check whose baseline is its own output; this compares the
# vendored tree against a fresh crawl instead.
python3 "$HERE/check-pin-freshness.py" --vendor

# The programs an installed machine gets on its first boot. Resolved here, at
# build time, so the list is what was newest today and every file carries the
# sha256 this build measured - never a version written down in a commit.
# A token, not a favour. Unauthenticated the GitHub API allows 60 requests an hour for
# one address, and a hosted runner's address has usually spent that before this build
# starts: on 2026-12-15 a run pinned nothing, wrote every program down as "unavailable",
# and the registry check below refused the image - a five-hour run lost to a shared
# allowance, with no line anywhere saying so. The token is the workflow's own, it is
# never printed, and without it this stops here instead.
echo "== pin the programs the first boot installs =="
if [ -n "${GITHUB_TOKEN:-}" ]; then
  echo "   the GitHub API is asked with the build's own token"
else
  echo "   no GITHUB_TOKEN in this environment: refusing to pin, because 60 unauthenticated"
  echo "   requests an hour would write every program down as having no Linux build"
fi
set +e
python3 "$HERE/resolve-apps.py" --require-token --token "${GITHUB_TOKEN:-}" \
  --out "$ROOT/build/live/includes.chroot/usr/share/orion/firstboot/apps.json"
PIN_RC=$?
set -e
if [ "$PIN_RC" -ne 0 ]; then
  echo "STOP: the first-boot list was not written (resolve-apps exit ${PIN_RC}). The image is"
  echo "not built from a list that would say every program has no Linux build."
  exit "$PIN_RC"
fi

# The desktop can only show what the image can see. The registry it reads is written
# here, from the same manifest the package list and the chroot hook are held to, so a
# program cannot be installed and unlisted, or listed and not installed. The check runs
# first and refuses the build on a registry entry this image does not install: a tile
# that opens nothing is worse than a program that is missing.
echo "== the programs the image ships: registry and first-run state =="
python3 "$HERE/make-app-registry.py" --check
python3 "$HERE/make-app-registry.py"

# The accent is picked on the machine, so nobody chooses it and nobody can look
# away from a bad one: every palette is checked for legibility before it ships,
# and the seed the machine injects into the shell is checked against the shell's
# own default settings - a seed missing one of them drew a launcher with labels
# and no icons, which no contrast floor would catch.
echo "== check the palettes and the shell seed =="
python3 "$HERE/check-palettes.py" --quiet
python3 "$HERE/check-shell-seed.py"
# The control FIFO's commands and the keybindings that write them: until 2026-12-15 the shell called
# window.orionCommand, which the page never had, so W-d and W-space did nothing and said nothing.
python3 "$HERE/check-shell-commands.py"

# The web apps wear the site's own favicon: a site's favicon is the mark it uses
# for itself, the same thing a bookmark shows, so nothing is drawn or borrowed.
# Fetch it here so the menu is right before anyone opens it; the launcher
# refreshes the copy later. A site that cannot be reached keeps the browser icon.
echo "== fetch the web apps' own icons =="
python3 - "$ROOT" <<'PYICON'
import os
import re
import subprocess
import sys

root = sys.argv[1]
chroot = os.path.join(root, "build/live/includes.chroot")
tool = os.path.join(chroot, "usr/local/bin/orion-webapp-icon")
dest = os.path.join(chroot, "usr/share/orion/webapp-icons")
try:
    os.makedirs(dest, exist_ok=True)
except OSError as exc:
    print("  no icon directory: %s" % exc)
    raise SystemExit(0)
for entry, url in (("orion-whatsapp-web", "https://web.whatsapp.com"),
                   ("orion-teams-web", "https://teams.microsoft.com")):
    prof = entry.replace("orion-", "").replace("-web", "")
    icon = ""
    try:
        out = subprocess.run([sys.executable, tool, url, dest, prof],
                             capture_output=True, text=True, timeout=120)
        icon = (out.stdout or "").strip()
    except Exception as exc:
        print("  %-22s no icon: %s" % (entry, exc))
    dpath = os.path.join(chroot, "usr/share/applications/%s.desktop" % entry)
    if not icon or not os.path.exists(icon):
        print("  %-22s kept the browser icon" % entry)
        continue
    try:
        with open(dpath) as fh:
            text = fh.read()
        text = re.sub(r"^Icon=.*$", "Icon=%s" % icon.replace(chroot, ""), text, count=1, flags=re.M)
        with open(dpath, "w") as fh:
            fh.write(text)
        print("  %-22s %s" % (entry, icon.replace(chroot, "")))
    except OSError as exc:
        # a favicon is not worth failing a build over: the entry keeps its icon
        print("  %-22s kept the browser icon: %s" % (entry, exc))
PYICON

echo "== lb config =="
# The Utilities menu holds one tool today (the hardware detection tool live-build ships), which reads as
# unfinished on a screen a person opens when something is wrong. memtest86+ is the one tool that belongs
# there and needs nothing from the desktop: live-build copies the binary from the chroot and adds its
# entry, so the package list carries the package and this line stops excluding it.
#
# This comment sits ABOVE the command and not inside it. It was inside it first, between two continued
# lines, and a comment in the middle of a backslash-continued command is not a comment: bash joined the
# text into the argument list, the continuation broke, and the build died with
# "build/build.sh: line 132: --memtest: command not found" four minutes in. A comment inside a continued
# command is a comment that runs.
lb config noauto \
  --mode debian \
  --distribution bookworm \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --archive-areas main \
  --security false \
  --memtest memtest86+ \
  --bootappend-live "boot=live components hostname=orion username=orion splash loglevel=4 console=tty0 console=ttyS0,115200 plymouth.ignore-serial-consoles" \
  --iso-application "ORBIT by DATUM" \
  --iso-publisher "DATUM" \
  --iso-volume ORBIT \
  --linux-flavours amd64 \
  --linux-packages linux-image \
  --debian-installer live \
  --debian-installer-distribution bookworm \
  --debian-installer-gui false \
  --firmware-binary false \
  --firmware-chroot false \
  --mirror-bootstrap http://deb.debian.org/debian \
  --mirror-chroot http://deb.debian.org/debian \
  --mirror-chroot-security http://deb.debian.org/debian-security \
  --mirror-binary http://deb.debian.org/debian \
  --mirror-binary-security http://deb.debian.org/debian-security \
  --parent-mirror-bootstrap http://deb.debian.org/debian \
  --parent-mirror-chroot http://deb.debian.org/debian \
  --parent-mirror-binary http://deb.debian.org/debian

echo "== install orion config tree =="
mkdir -p config/package-lists config/includes.chroot config/hooks/live
cp -a "$ROOT/build/live/package-lists/." config/package-lists/
# the stick's own page lists what is on the stick, written from the tree that becomes
# its root, so "View files" shows ORION's own list instead of the browser's index of
# a path on the machine that built the ISO
python3 "$HERE/stick-lang.py" || echo "WARNING: the stick page's languages could not be written"
python3 "$HERE/stick-files.py" || echo "WARNING: the stick's file list could not be written"
mkdir -p config/includes.binary
cp -a "$ROOT/build/live/includes.binary/." config/includes.binary/
cp -a "$ROOT/build/live/hooks/." config/hooks/
# the boot menu's language generator travels beside the hook that calls it: a binary hook runs
# in live-build's own tree, where this repository is not reachable
cp "$HERE/menu-langs.py" config/hooks/live/menu-langs.py
# A binary hook does not reliably inherit this script's environment, so the flag is written
# into the copy live-build will run. The line it inserts is the first thing the hook reads.
if [ "${ORION_MENU_LANGS:-1}" = "1" ]; then
  sed -i '2i ORION_MENU_LANGS=1' config/hooks/live/0210-orion-bootentries.hook.binary
  echo "menu languages: ORION_MENU_LANGS=1, the disc's menu will be written in six languages"
fi
mkdir -p config/includes.installer
# NOT config/preseed/. live-build copies a preseed from config/preseed/ into the installer as the
# one it loads by itself, on every entry, and that is what made the entry labelled "asks the
# questions" run the unattended answers: its serial log began with ORION_EARLY_COMMAND_RAN, the
# first line of the unattended preseed, and that preseed answers partman/confirm itself. On a
# machine with a disk that entry would have written it without asking. Both preseeds are now
# files the entries name explicitly and nothing loads on its own.
# config/includes.binary/ is copied to the ISO's root, so these land at /install/<name> and an
# entry can name them by that path. config/includes.installer/ does NOT: it goes into the
# installer image, and the first attempt put preseed-auto.cfg there, where /cdrom/install/ does
# not have it - run 50505647943's automatic install then had no answers and stopped at the first
# question ("install-finish: the installer reported that it ran to the end (it stopped
# responding)"). config/preseed/ stays empty on purpose: live-build bakes a preseed from there
# into the installer itself, which is how the entry labelled "asks the questions" came to answer
# its own questions.
mkdir -p config/includes.binary/install
cp "$ROOT/build/live/installer/preseed.cfg" config/includes.binary/install/preseed-auto.cfg
# The entry that asks the questions gets its own answers - the network ones only, so it cannot
# stop on hardware the install does not need. See the file for why.
cp "$ROOT/build/live/installer/preseed-guided.cfg" config/includes.binary/install/preseed-guided.cfg
cp "$ROOT/build/live/installer/late.sh" config/includes.installer/orion-late.sh
chmod +x config/includes.installer/orion-late.sh
chmod +x config/hooks/live/*.hook.chroot config/hooks/live/*.hook.binary || true

echo "== brand (one file names the product) =="
python3 "$ROOT/build/make-brand.py" --check
# The boot header, drawn here rather than committed: its version and its status word come from
# brand.env, so a header that says "Preview build 0.9" is the header of THIS build. A committed
# image would say whatever version was current the day someone ran the script - which is how the
# first screen and the file name came to disagree. It fails the build if the Arabic font or the
# shaping library is missing, because half a bilingual header is not a header.
echo "== the boot header (a stamp, from brand.env) =="
python3 "$HERE/make-splash.py"

# The pin goes stale on the deployment clock, not the build clock. The shell lane shipped v604,
# v606, v608 and v609 in one evening; every deploy made a queued build older than the site, and
# the gate below refused it - correctly - so the build never ran at all. Fetching the deployed
# shell at the start removes that race instead of widening it: the tree this build ships is the
# tree the site serves now, and the gate below stops being a routine refusal and becomes what it
# was meant to be, the assertion that the site did not move while the build was running.
# A fetch that cannot run does not stop the build. The pinned tree is used, the log says so in
# the same breath, and the gate is told to allow it: a build that cannot run because a website is
# down would be a worse trade than a pin.
if [ -n "${ORION_SHELL_KEY_LOCK:-}" ]; then
  # CI selects the checked-out pin, gates that input before calling this script,
  # and will not replace it with a fresh network snapshot after the gate passes.
  bash "$HERE/check-selected-shell-keys.sh" --verify "$ORION_SHELL_KEY_LOCK"
  # THE PIN IS A BASE, AND THIS BRANCH NEVER RAN THE THING THE OTHER ONE RUNS. The fetch branch calls
  # fetch-shell.py, which is the only place declared patches are applied; this branch took the pin as
  # already patched. Measured 2026-12-28 on run 52272683544: 0003 was declared, never applied, and the
  # image died with "SHELL PROVENANCE FAILED: ... does not reverse-apply to the shipped index.html"
  # while this branch's own line said "packing the selected, preflight-checked shell pin". The refusal
  # was right; the assumption was the defect. Applying the chain here is idempotent - a patch already
  # in the tree is named and left alone, one that is not is applied and recorded, and one that fits
  # neither stops the build by name.
  python3 "$ROOT/build/apply-declared-patches.py"
  SHELL_FETCHED=1
  echo "== packing the selected, preflight-checked shell pin =="
else
  echo "== the shell: fetched from the deployment, not taken on trust from a pin =="
  SHELL_FETCHED=0
  SHELL_FETCH_RC=0
  python3 "$ROOT/build/fetch-shell.py" > /tmp/shell-fetch.out 2>&1 || SHELL_FETCH_RC=$?
  if [ "$SHELL_FETCH_RC" -eq 4 ]; then
    # The fetch itself was fine; the packs it fetched cannot be accounted for - one that will not
    # parse, a locale the picker offers with no file, a key the shell asks for that English does not
    # define. That is not a key gap and not a site that is down: it is this build saying it cannot
    # read what it was given, and it stops here rather than falling back to the pin. A key gap that
    # CAN be accounted for does not stop the build; it is named in build/shell-lang-gap.json and the
    # language gate reports it by name.
    echo "REFUSED: the packs the site served cannot be accounted for, so this build stops here"
    grep -E '^(REFUSED|  |lang:)' /tmp/shell-fetch.out | head -20
    exit 4
  elif [ "$SHELL_FETCH_RC" -eq 0 ]; then
    SHELL_FETCHED=1
    tail -6 /tmp/shell-fetch.out
    python3 - "$ROOT/build/live/includes.chroot/usr/share/orion/shell/SHELL-PROVENANCE.json" <<'PYPROV'
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception as exc:
    print("shell fetched: provenance unreadable (%s)" % exc)
    raise SystemExit(0)
files = d.get("files") or {}
idx = (files.get("index.html") or {}).get("sha256") or "unrecorded"
print("shell fetched: build %s, page %s, %d files, index.html %s, fetched %s" % (
    d.get("build") or "unrecorded", d.get("page_stamp") or "unrecorded",
    len(files), idx[:16], d.get("fetched_at") or "unrecorded"))
PYPROV
  else
    echo "NOTE: the deployed shell could not be fetched, so this build ships the pinned tree"
    tail -20 /tmp/shell-fetch.out
    # The fetch writes into the tree as it goes, so a fetch that fails halfway leaves a
    # tree that is neither the pinned shell nor the deployment. On 2026-12-17 that happened:
    # 81 files were rewritten, the fetch then refused because the deployment was serving a
    # stale index.html, and this line said "ships the pinned tree" about a tree that was no
    # longer pinned to anything - the provenance check below then failed with a list of
    # files whose hashes had moved, which reads as a corrupt image rather than as a
    # half-written fetch. Putting the tree back to the commit's own shell is what makes the
    # sentence above true, and it is what the provenance check is entitled to expect.
    if ( cd "$ROOT" && git checkout -- build/live/includes.chroot/usr/share/orion/shell build/shell-manifest.json ) 2>/tmp/shell-restore.err; then
      echo "the tree was put back to the commit's own shell: the fetch had already written some of what it fetched"
    else
      echo "WARNING: the half-fetched tree could not be put back (git checkout failed):"
      sed -n '1,3p' /tmp/shell-restore.err
    fi
  fi
  ORION_SHELL_KEY_LOCK="$WORK/shell-key-inputs.sha256"
  bash "$HERE/check-selected-shell-keys.sh" --prepare "$ORION_SHELL_KEY_LOCK"
fi

# THE REGISTRY THE PAGE CARRIES AND THE HOST THIS IMAGE SHIPS, COMPARED. orion-web names, for each path
# the page calls, which project answers it; this image carries the host that has to make that true, and
# on 2026-12-28 the two disagreed about /api/perf while both files looked right on their own. The
# comparison needs both trees side by side, which is true here and not in orion-os's own CI, so this is
# the one place it can run. Exit 3 is the check saying it could not measure - an absent orion-web - and
# that is a named skip, never a pass: a build that reports "agreed" about a tree it never read is the
# defect the check exists to catch.
set +e
python3 "$ROOT/build/check-host-paths.py"
HOST_PATHS_RC=$?
set -e
if [ "$HOST_PATHS_RC" -eq 3 ]; then
  echo "SKIPPED: the page's API registry was not compared with this host - orion-web is not beside this tree, so nothing was measured. Not a pass."
elif [ "$HOST_PATHS_RC" -ne 0 ]; then
  echo "FAIL: the page's API registry and this host disagree - the lines above name the entries; the page would be told which project answers a path by a file that is not true."
  exit "$HOST_PATHS_RC"
fi

echo "== shell provenance (the image ships the deployed shell byte for byte) =="
python3 "$ROOT/build/verify-shell.py"

# A copy goes stale the moment the shell moves, and on 2026-12-09 this tree carried
# v326 while the live shell was v338: twelve builds behind, with nothing saying so.
# The vendored build id is compared with the shell repository's tip (the authority),
# and with the deployed shell's own version.json where the repository cannot be read
# from here. A positive mismatch refuses the build. An authority that cannot be
# reached is printed as unmeasured and is not a verdict on the tree.
echo "== the vendored shell is the current one =="
# Unmeasured stops the build. A run that must go ahead without the check says so by
# setting ORION_ALLOW_UNMEASURED_SHELL=1, and the check prints what it skipped.
SHELL_TIP_ARGS=""
if [ "${ORION_ALLOW_UNMEASURED_SHELL:-}" = "1" ]; then
  SHELL_TIP_ARGS="--allow-unknown"
  echo "NOTE: ORION_ALLOW_UNMEASURED_SHELL=1, so a shell nobody could check will build"
fi
# A stale pin is a refusal now, not a note: build 181 carried a shell sixteen generations old
# and spent forty minutes photographing it. A build that means to ship the pinned generation
# says so with this, and the line below is the record that it did.
if [ "${ORION_ALLOW_STALE_SHELL:-}" = "1" ]; then
  SHELL_TIP_ARGS="$SHELL_TIP_ARGS --allow-behind"
  echo "NOTE: ORION_ALLOW_STALE_SHELL=1, so this build ships the pinned shell even though the site has moved on"
fi
# The fetch above is the normal path. When it could not run, the tree is the pin and the gate
# would refuse a build the log has already called a fallback - so it is told, in the same place
# and with the same words, that this build is knowingly shipping the pinned tree.
if [ "$SHELL_FETCHED" = "0" ]; then
  SHELL_TIP_ARGS="$SHELL_TIP_ARGS --allow-behind"
  echo "NOTE: the shell fetch fell back to the pinned tree, so this build may be behind the site"
fi
# The output is kept: the live tip it saw goes into SHELL-BUILD.txt, so a person holding
# the ISO can see how far behind the shell is without going to look.
# `|| TIP_RC=$?` and not a bare call: this script runs under `set -e`, so a non-zero
# exit from the check killed build.sh at the line above and the `cat` never ran. Run
# 49124941342 failed here with NO message at all - the header, then "Process completed
# with exit code 1" - and the reason was sitting in /tmp/shell-tip.out on a runner that
# no longer exists. A check whose failure swallows its own explanation costs a whole
# build to learn nothing.
TIP_RC=0
python3 "$ROOT/build/check-shell-tip.py" $SHELL_TIP_ARGS > /tmp/shell-tip.out 2>&1 || TIP_RC=$?
cat /tmp/shell-tip.out
[ "$TIP_RC" -eq 0 ] || exit "$TIP_RC"

# Where the Arabic lives, counted rather than asserted. The shell's Arabic is the shell
# owner's to consolidate into one source; this prints the number and the hash of every
# file that carries inline blocks, so the finding travels with evidence instead of a
# claim about whose tree it is in. It never edits the tree and never fails the build.
echo "== Arabic census (how many inline blocks the shipped shell carries) =="
# No "|| true": the census never fails on a count, and its only non-zero exit is "the
# directory you named is not there". Swallowing that would make a missing shell look like
# a clean census, which is the same shape as a gate that cannot go red.
python3 "$ROOT/build/check-lang-census.py" "$ROOT/build/live/includes.chroot/usr/share/orion/shell"

# The refreshed, verified tree must be copied after refresh. Copying before it
# made the workspace advertise a newer shell than the ISO actually carried.
bash "$HERE/check-selected-shell-keys.sh" --verify "$ORION_SHELL_KEY_LOCK"
cp -a "$ROOT/build/live/includes.chroot/." config/includes.chroot/
# The package the proofs double-click. It was never in the tree - the samples directory carries the
# two APKs and nothing else - so "double-clicking a .deb opens a graphical installer and installs"
# was measured against a path that did not exist (run 50933423318: gdebi-gtk ending in "Trace/
# breakpoint trap", the claim unproven). Built here from text, so the image carries a real package.
mkdir -p config/includes.chroot/usr/share/orion/samples
bash "$HERE/make-sample-deb.sh" config/includes.chroot/usr/share/orion/samples
# A chroot hook cannot see this script's environment. live-build runs it inside the chroot, where
# only what is on disk exists, and ORION_ANDROID_IMAGE was read by exactly such a hook
# (0400-orion-android.hook.chroot). So the flag never arrived, the staging branch never ran, and
# the image built with the flag had no system image in it - the guest said so itself: "images
# missing /usr/share/orion/android/images" (run 50493119929). The flags a chroot hook needs are
# written here, after the tree is copied, so they are on disk where the hook looks.
mkdir -p config/includes.chroot/etc/orion
{
  echo "android_image=${ORION_ANDROID_IMAGE:-0}"
} > config/includes.chroot/etc/orion/build-flags
echo "chroot flags: $(tr '\n' ' ' < config/includes.chroot/etc/orion/build-flags)"
SHELL_EXPECTED_INDEX="$(sha256sum config/includes.chroot/usr/share/orion/shell/index.html | cut -d' ' -f1)"

echo "== lb build =="
lb build 2>&1 | tee "$ROOT/build.log"
echo "== boot entries hook log =="; cat /tmp/orion-bootentries.log 2>/dev/null | head -120 || true

ISO="$(ls -1 "$WORK"/live-image-amd64.hybrid.iso 2>/dev/null || true)"
if [ -z "$ISO" ]; then
  echo "ERROR: no ISO produced" >&2
  exit 1
fi
cp "$ISO" "$OUT/$ISO_NAME"
cd "$OUT" && sha256sum $ISO_NAME > SHA256SUMS.txt
# The exact size in bytes, once, in the log and beside the ISO. "1.3G" from ls is a
# rounded number, and someone on a metered connection needs the real one.
# Read the sealed file, compare it to what we meant to pack, and verify the
# emitted sidecar against the measured hash from inside the ISO.
python3 "$HERE/packed-shell-provenance.py" "$OUT/$ISO_NAME" "$OUT/SHELL-BUILD.txt" \
  --expected-index "$SHELL_EXPECTED_INDEX"
SHELL_STAMP="$(awk '$1 == "stamp" {print $2}' "$OUT/SHELL-BUILD.txt")"
SHELL_LIVE="$(grep -o 'deployment [a-z ]*says orion-web-v[0-9]*' /tmp/shell-tip.out 2>/dev/null | grep -o 'orion-web-v[0-9]*' | tail -1 || true)"
if [ -z "$SHELL_LIVE" ] && grep -q 'still says orion-web-v[0-9]*, which is what this tree carries' /tmp/shell-tip.out 2>/dev/null; then
  SHELL_LIVE="$SHELL_STAMP"
fi
{
  printf 'built_at    %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'live_tip_at_build   %s\n' "${SHELL_LIVE:-not measured (the deployment was not read)}"
  if [[ "$SHELL_LIVE" =~ ^orion-web-v[0-9]+$ && "$SHELL_STAMP" =~ ^orion-web-v[0-9]+$ ]]; then
    printf 'builds_behind_live  %s\n' "$(( 10#${SHELL_LIVE##*-v} - 10#${SHELL_STAMP##*-v} ))"
  fi
} >> "$OUT/SHELL-BUILD.txt"
ISO_BYTES="$(stat -c%s "$OUT/$ISO_NAME")"
echo "ISO_BYTES=$ISO_BYTES ($((ISO_BYTES / 1024 / 1024)) MiB, $((ISO_BYTES / 1000000)) MB decimal)"
printf '%s\n' "$ISO_BYTES" > "$OUT/ISO-SIZE-BYTES.txt"

# Whether the image can boot under UEFI is a question about the boot catalog, and it has
# never been answered on a run: the installer is BIOS-only (grub-install with no --target,
# no ESP in the recipe) and no VM this project boots uses UEFI firmware, so "does the image
# carry an EFI entry at all" has only ever been reasoned about from live-build's log. One
# command answers it on every build from now on, in the same place as the size and the
# hash, so nobody has to download 2.59 GB to find out. It is read from the image that was
# just built, so it cannot go stale.
# The entries name their preseeds by path, so the paths have to be on the image. A build that
# names a file it did not stage is a build whose installer asks questions nobody is there to
# answer, and it costs three hours to find out (50505647943). This refuses here instead.
echo "== the installer's answers are on the image =="
PRESEED_MISSING=""
for f in install/preseed-auto.cfg install/preseed-guided.cfg; do
  if xorriso -indev "$OUT/$ISO_NAME" -find "/$f" 2>/dev/null | grep -q "/$f"; then
    echo "PRESEED ok /$f"
  else
    echo "PRESEED MISSING /$f" >&2
    PRESEED_MISSING="$PRESEED_MISSING /$f"
  fi
done
if [ -n "$PRESEED_MISSING" ]; then
  echo "STOP: the menu names preseed files this image does not carry:$PRESEED_MISSING" >&2
  echo "      The automatic entry would boot an installer with no answers, and the entry that asks" >&2
  echo "      would have nothing of its own to ask with. Fix build.sh's staging, not this check." >&2
  exit 1
fi

echo "== the image's boot entries =="
if xorriso -indev "$OUT/$ISO_NAME" -report_el_torito plain > "$OUT/EL-TORITO.txt" 2>&1; then
  cat "$OUT/EL-TORITO.txt"
  if grep -qi 'efi' "$OUT/EL-TORITO.txt"; then
    echo "EL_TORITO=efi-and-bios"
  else
    echo "EL_TORITO=bios-only"
  fi
else
  # Not a build failure: the image exists and boots under BIOS, and a missing report says
  # the question was not answered rather than that the answer is no.
  echo "EL_TORITO=unread (xorriso could not read the boot catalog; see $OUT/EL-TORITO.txt)"
fi
ls -lh "$OUT"
