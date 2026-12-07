#!/bin/bash
# Build the ORION OS ISO with live-build. Must run as root (live-build chroots).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
WORK="${WORK:-/tmp/orion-build}"
OUT="$ROOT/output"
mkdir -p "$OUT"
rm -rf "$WORK"
mkdir -p "$WORK"
cd "$WORK"

echo "== bundle the company apps (offline) =="
python3 "$HERE/bundle-apps.py"

# The programs an installed machine gets on its first boot. Resolved here, at
# build time, so the list is what was newest today and every file carries the
# sha256 this build measured - never a version written down in a commit.
echo "== pin the programs the first boot installs =="
python3 "$HERE/resolve-apps.py" --out "$ROOT/build/live/includes.chroot/usr/share/orion/firstboot/apps.json" || echo "WARNING: the first-boot list could not be fully resolved; see above"

echo "== lb config =="
lb config noauto \
  --mode debian \
  --distribution bookworm \
  --architectures amd64 \
  --binary-images iso-hybrid \
  --archive-areas main \
  --security false \
  --memtest none \
  --bootappend-live "boot=live components hostname=orion username=orion splash loglevel=4 console=tty0 console=ttyS0,115200 plymouth.ignore-serial-consoles" \
  --iso-application "ORION by DATUM" \
  --iso-publisher "DATUM" \
  --iso-volume ORION \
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
cp -a "$ROOT/build/live/includes.chroot/." config/includes.chroot/
mkdir -p config/includes.binary
cp -a "$ROOT/build/live/includes.binary/." config/includes.binary/
cp -a "$ROOT/build/live/hooks/." config/hooks/
mkdir -p config/preseed config/includes.installer
cp "$ROOT/build/live/installer/preseed.cfg" config/preseed/orion.cfg
cp "$ROOT/build/live/installer/preseed.cfg" config/includes.installer/preseed.cfg
cp "$ROOT/build/live/installer/late.sh" config/includes.installer/orion-late.sh
chmod +x config/includes.installer/orion-late.sh
chmod +x config/hooks/live/*.hook.chroot config/hooks/live/*.hook.binary || true

echo "== brand (one file names the product) =="
python3 "$ROOT/build/make-brand.py" --check

echo "== shell provenance (the image ships the deployed shell byte for byte) =="
python3 "$ROOT/build/verify-shell.py"

echo "== lb build =="
lb build 2>&1 | tee "$ROOT/build.log"
echo "== boot entries hook log =="; cat /tmp/orion-bootentries.log 2>/dev/null | head -120 || true

ISO="$(ls -1 "$WORK"/live-image-amd64.hybrid.iso 2>/dev/null || true)"
if [ -z "$ISO" ]; then
  echo "ERROR: no ISO produced" >&2
  exit 1
fi
cp "$ISO" "$OUT/orion-os-0.9-amd64.iso"
cd "$OUT" && sha256sum orion-os-0.9-amd64.iso > SHA256SUMS.txt
ls -lh "$OUT"
