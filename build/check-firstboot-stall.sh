#!/bin/bash
# check-firstboot-stall.sh - does the first-boot stall rule see a download that is moving?
#
# The row `firstboot-network` in install-test.sh calls the first boot stalled when its
# progress stops. Until run 207 that meant the done count alone, and a done count cannot
# move while one program is being fetched: run 207 sat at done=23 for 600s while Flutter
# SDK's 1.5 GB came down, and the row reported "it stopped making progress" about a
# machine that was in fact working. The state file has always carried the percentage
# ("downloading 41%"), so the rule now reads that too.
#
# This test does not re-implement the rule. It lifts two pieces of text out of
# install-test.sh - the python poll between `python3 - <<'PYFB'` and `PYFB`, and the
# `case "${FB_LINE:-}" in ... esac` block - and runs them against planted state, so what
# is tested is the shipped text. Two planted defects must make it fail, per GATES.md:
# a frozen percentage, and nothing moving at all.
#
# Exit 0 all scenarios behaved, 1 a scenario misbehaved, 3 the text could not be lifted.
set -u
SRC="${1:-$(cd "$(dirname "$0")" && pwd)/install-test.sh}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

python3 - "$SRC" "$WORK/poll.py" "$WORK/state.json" <<'PYEX'
import sys
src, out, state = sys.argv[1], sys.argv[2], sys.argv[3]
text = open(src).read().split('\n')
blocks, cur, inside = [], [], False
for line in text:
    if line.strip().endswith("<<'PYFB'"):
        inside, cur = True, []
        continue
    if inside and line.strip() == 'PYFB':
        blocks.append(cur); inside = False
        continue
    if inside:
        cur.append(line)
mine = [b for b in blocks if any('FBAPP=' in l for l in b)]
if len(mine) != 1:
    print("COULD-NOT-MEASURE: expected one poll block printing FBAPP, found %d" % len(mine))
    sys.exit(3)
body = '\n'.join(mine[0]).replace("p = '/var/lib/orion/firstboot.json'", "p = %r" % state)
open(out, 'w').write(body + '\n')
PYEX
[ $? -eq 3 ] && exit 3

awk '/^    case "\$\{FB_LINE:-\}" in$/{f=1} f{print} f && /^    esac$/{exit}' "$SRC" > "$WORK/case.raw"
sed 's/^    //' "$WORK/case.raw" > "$WORK/case.sh"
if ! grep -q "FB_APP_NOW" "$WORK/case.sh"; then
  echo "COULD-NOT-MEASURE: the lifted decision does not read FB_APP (rule changed shape?)"
  exit 3
fi

state() {  # state <done-count> <app-state>
  python3 - "$1" "$2" <<'PY' > "$WORK/state.json"
import json,sys
n=int(sys.argv[1]); s=sys.argv[2]
apps={("p%02d"%i):{"state":"done"} for i in range(n)}
if s!="-": apps["flutter"]={"state":s}
print(json.dumps({"phase":"installing","apps":apps,"wine":"unset"}))
PY
}

# run_scenario <name> <expect stall|nostall> then "done|appstate" pairs, 120s apart
run_scenario() {
  local name="$1" expect="$2"; shift 2
  FB_STALLED=0; FB_STALL_SINCE=0; FB_DONE_PREV=""; FB_APP_PREV=""; fb_wait=0
  local last=""
  for pair in "$@"; do
    state "${pair%%|*}" "${pair##*|}"
    FB_LINE="$(python3 "$WORK/poll.py" | grep -o 'FB=[^ ]* wine=[^ ]* by=[^ ]* wsec=[^ ]* done=[0-9]* failed=[0-9]* list=[^ ]*' | tail -1)"
    FB_APP_LINE="$(python3 "$WORK/poll.py" | grep -o 'FBAPP=[^ ]*' | tail -1)"
    fb_wait=$(( fb_wait + 120 ))
    eval "$(cat "$WORK/case.sh")" 2>/dev/null
    last="$FB_APP_LINE"
    [ "$FB_STALLED" -eq 1 ] && break
  done
  local got=nostall; [ "$FB_STALLED" -eq 1 ] && got=stall
  if [ "$got" = "$expect" ]; then
    echo "ok    $name: $got (after ${fb_wait}s, last ${last:-none})"
  else
    echo "FAIL  $name: expected $expect, got $got (after ${fb_wait}s, last ${last:-none})"
    return 1
  fi
}

rc=0
# Run 207's shape: one 1.5 GB download, the done count never moves, the percentage does.
run_scenario "slow download, percentage moving" nostall \
  "23|downloading 41%" "23|downloading 43%" "23|downloading 46%" "23|downloading 49%" "23|downloading 52%" "23|downloading 55%" || rc=1
# Planted defect 1: the percentage freezes too.
run_scenario "PLANTED frozen download" stall \
  "23|downloading 41%" "23|downloading 41%" "23|downloading 41%" "23|downloading 41%" "23|downloading 41%" "23|downloading 41%" || rc=1
# Planted defect 2: nothing moves at all, not even a percentage.
run_scenario "PLANTED nothing moving" stall \
  "23|installing" "23|installing" "23|installing" "23|installing" "23|installing" "23|installing" || rc=1
# The shape the first boot has when it unpacks a 1.5 GB archive: no percentage of its
# own, the state naming the phase and how long it has been in it. Moving is working.
run_scenario "extraction, seconds moving" nostall \
  "23|extracting 5s" "23|extracting 10s" "23|extracting 15s" "23|extracting 20s" "23|extracting 25s" "23|extracting 30s" || rc=1
# Planted defect 3: the phase is named and then never moves again - a wedged unpack, or a
# state that stopped being written. Naming the phase must not buy it a pass; before this
# scenario existed, the only planted shapes were a frozen percentage and silence.
run_scenario "PLANTED extraction frozen" stall \
  "23|extracting 5s" "23|extracting 5s" "23|extracting 5s" "23|extracting 5s" "23|extracting 5s" "23|extracting 5s" || rc=1
# A program finishing is still progress on its own.
run_scenario "done count advancing" nostall \
  "23|installing" "24|installing" "24|installing" "25|installing" "25|installing" "26|installing" || rc=1
# Between programs the state is briefly empty; that must not read as a stall on its own.
run_scenario "gap between programs" nostall \
  "23|-" "23|installing" "23|downloading 10%" "23|downloading 30%" "23|downloading 60%" "23|downloading 90%" || rc=1
exit $rc
