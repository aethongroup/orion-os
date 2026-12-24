#!/usr/bin/env bash
# The boot-entry tests can find their menu on a run that never built the disc.
#
# WHY. Run 51675402619 was a boot-only run: it fetched an ISO from an earlier run and measured
# it. All six menu entries answered "ERROR: no boot-menu entry matches ... the menu is: (no menu
# index)" and exited 3, because the index they read is written by the build hook, and a run that
# does not build never runs the hook. The disc was fine; the harness had nothing to look at.
#
# The fix reads the menu out of the ISO with menu-index.py, which uses the hook's own parser so
# there is one rule about what a row is. This test proves that parser produces the lines the
# boot-entry scripts match on, from a menu shaped like the one the build writes - it does not
# need an ISO and it does not need a boot.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
D="$(mktemp -d)"
trap 'rm -rf "$D"' EXIT

mkdir -p "$D/isolinux"
cat > "$D/isolinux/isolinux.cfg" <<'CFG'
default live-amd64
label live-amd64
	menu label ORBIT live
	append boot=live components quiet
label live-amd64-safe
	menu label ORBIT (safe mode)
	append boot=live components nomodeset
label live-amd64-recovery
	menu label ORBIT (recovery)
	append boot=live components recovery
label live-amd64-install
	menu label ORBIT install
	append boot=live components installer
label live-amd64-failsafe
	menu label ORBIT (fail-safe graphics)
	append boot=live components xforcevesa orion.console-startx=1
label live-amd64-utilities
	menu label Utilities
	append boot=live components utilities
CFG

python3 - "$HERE" "$D" <<'PY' || exit 1
import importlib.util, os, subprocess, sys
here, d = sys.argv[1:3]
spec = importlib.util.spec_from_file_location("mi", os.path.join(here, "menu-index.py"))
mi = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mi)
parser = os.path.join(d, "parser.py")
open(parser, "w").write(mi.hook_parser())
log = os.path.join(d, "bootentries.log")
rc = subprocess.run([sys.executable, parser, os.path.join(d, "isolinux", "isolinux.cfg"), log],
                    capture_output=True, text=True)
if rc.returncode != 0:
    print("FAIL: the hook's own parser refused a menu the build writes: %s" % (rc.stderr[:300],))
    sys.exit(1)
lines = [l for l in open(log, errors="replace").read().splitlines() if l.startswith("MENUINDEX ")]
if not lines:
    print("FAIL: the parser produced no MENUINDEX lines, so every entry would answer (no menu index)")
    sys.exit(1)

# The same awk the two boot-entry scripts use, so this test fails if their match rule and the
# parser ever disagree about what a row is called.
def downs(match):
    out = subprocess.run(["awk", "-v", "m=" + match,
                          '$1 == "MENUINDEX" {i=$2; $1=""; $2=""; sub(/^  /,""); '
                          'if (tolower($0) ~ tolower(m)) {print i; exit}}', log],
                         capture_output=True, text=True).stdout.strip()
    return out

want = {"safe mode": "1", "recovery": "2", "asks the questions": "", "fail-safe graphics": "4",
        "Utilities": "5"}
bad = 0
for match, expect in want.items():
    got = downs(match)
    if match == "asks the questions":
        # Not a label in this fixture on purpose: the installer entry is matched on "install" in
        # one script and on its own wording in the other. A miss here must be a miss, not a crash.
        if got:
            print("FAIL: %r matched %s, and that label is not in this menu" % (match, got)); bad = 1
        continue
    if got != expect:
        print("FAIL: %r resolved to %r, expected %r" % (match, got, expect)); bad = 1
if bad:
    sys.exit(1)
print("PASS: the hook's parser turns a build-shaped menu into MENUINDEX lines, and the boot-entry "
      "match rule finds safe mode, recovery, fail-safe graphics and Utilities in them")
PY
