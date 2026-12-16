#!/bin/bash
# In-image probe: does a page that asks for its location actually get asked?
#
# Run by the ISO lane's harness inside the built image, as the orion user, on the real session
# (DISPLAY=:0, the image's own GTK and WebKit2). It runs the python probe at
# /usr/lib/orion/orion-geo-probe.py, which binds the shell's own on_permission_request to a real
# WebKitWebView, loads a page of its own that calls navigator.geolocation, and reports what the
# page got back on both answers.
#
# Why location and not the camera: run 49681291279 measured this image's WebKit and found no
# capture device and no mock capture device centre, so a media request stops before any permission
# handler is consulted - "no device was found amongst 0 devices", four shapes tried, zero
# ORION_PERM lines. Location needs no hardware, so it reaches the same handler. The media probe is
# still in the tree at build/probe-permission-prompt.sh, with those four lines in it, so nobody
# spends another night re-learning why it cannot run here.
#
# Exit codes, per the fleet rule:
#   0  ran and both answers behaved
#   1  ran and something did not - including a page that asked and drew no prompt, which is the
#      defect this lane exists to catch, not a missing measurement
#   3  could not measure - printed with the reason, and not a pass
set -u

PROBE=/usr/lib/orion/orion-geo-probe.py
OUT=${ORION_GEO_PROBE_OUT:-/tmp/orion-geo-probe}

echo "probe: subject=geolocation"
echo "probe: DISPLAY=${DISPLAY:-none} user=$(id -un)"

if [ ! -f "$PROBE" ]; then
  echo "orion-geo-probe: could-not-measure - $PROBE is not in this image"
  exit 3
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "orion-geo-probe: could-not-measure - no python3 in this image"
  exit 3
fi
if [ -z "${DISPLAY:-}" ]; then
  echo "orion-geo-probe: could-not-measure - no DISPLAY; the window cannot be drawn or photographed"
  exit 3
fi

mkdir -p "$OUT" 2>/dev/null || true
python3 "$PROBE" --out "$OUT"
rc=$?
echo "probe: exit=$rc pictures=$OUT/prompt-deny.png $OUT/prompt-allow.png"

# The pictures are the deliverable and they were dying inside the guest: run 49708852646 drew the
# prompt, said so, saved the frame to /tmp, and the evidence branch came back with probe.out only.
# So put them where the harness already copies from. A frame nobody can open is not a frame.
SHARE=/mnt/probeout
if [ -d "$SHARE" ] && [ -w "$SHARE" ]; then
  for f in "$OUT"/*.png; do
    [ -f "$f" ] || continue
    if cp -f "$f" "$SHARE/" 2>/dev/null; then
      echo "probe: picture $(basename "$f") copied to the share ($(wc -c < "$f" 2>/dev/null) bytes)"
    else
      echo "probe: could-not-measure - $(basename "$f") exists but the share would not take it"
    fi
  done
else
  echo "probe: note - no writable share at $SHARE, so the pictures stay in $OUT"
fi
case "$rc" in
  0|1|3) exit "$rc" ;;
  *) echo "orion-geo-probe: could-not-measure - the probe itself stopped with exit $rc"; exit 3 ;;
esac
