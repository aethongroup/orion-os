#!/bin/bash
# In-image probe: does a page that asks for the camera actually get asked?
#
# Run by the ISO lane's harness inside the built image, as the orion user, on the real
# session (DISPLAY=:0, the image's own GTK and WebKit2). It runs the python probe that
# ships at /usr/lib/orion/orion-perm-probe.py, which binds the shell's own
# on_permission_request to a real WebKitWebView, loads a page of its own that calls
# getUserMedia, presses the window's own button, and prints what the page got back.
#
# It does not use the shell's API on 127.0.0.1:8770 for the fixture: the page is served
# from a string inside the probe.
#
# Exit codes, per the fleet rule:
#   0  ran and every check passed
#   1  ran and a check failed
#   3  could not measure - printed with the reason, and not a pass
#
# It prints one line per ORION_PERM event (asking / allow / deny / deny-remembered), then
# "page said: ..." with the page's own error after the refusal, then a verdict line.
set -u

PROBE=/usr/lib/orion/orion-perm-probe.py
OUT=${ORION_PERM_PROBE_OUT:-/tmp/orion-perm-probe}

echo "probe: shell host is $(command -v orion-shell.py || echo 'not on PATH')"
echo "probe: DISPLAY=${DISPLAY:-none} user=$(id -un)"

if [ ! -f "$PROBE" ]; then
  echo "orion-perm-probe: could-not-measure - $PROBE is not in this image"
  exit 3
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "orion-perm-probe: could-not-measure - no python3 in this image"
  exit 3
fi
if [ -z "${DISPLAY:-}" ]; then
  echo "orion-perm-probe: could-not-measure - no DISPLAY; the window cannot be drawn or photographed"
  exit 3
fi

# WebKit asks the machine for a capture device before it ever raises a permission request, and
# this machine has none: run 49664058221 printed WebKit's own words, "Video capture was requested
# but no device was found amongst 0 devices", and the shell's handler was never consulted - zero
# ORION_PERM lines, and a probe that could only say "the page got nothing". WebKit has a documented
# switch for exactly this: with mock capture devices it hands the page a synthetic camera, so the
# request reaches the permission handler instead of dying on the hardware. The probe is measuring
# whether the page is ASKED, not whether a lens exists.
export WEBKIT_ENABLE_MOCK_CAPTURE_DEVICES=1
echo "probe: mock capture devices=${WEBKIT_ENABLE_MOCK_CAPTURE_DEVICES:-unset}"

mkdir -p "$OUT" 2>/dev/null || true
python3 "$PROBE" --out "$OUT" --answer deny
rc=$?
echo "probe: exit=$rc pictures=$OUT/prompt.png $OUT/after-deny.png"
case "$rc" in
  0|1|3) exit "$rc" ;;
  *) echo "orion-perm-probe: could-not-measure - the probe itself stopped with exit $rc"; exit 3 ;;
esac
