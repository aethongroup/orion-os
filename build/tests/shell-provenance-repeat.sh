#!/bin/sh
# A GATE THAT CONSUMES THE RECORD IT VERIFIES TURNS A SECOND RUN INTO A FALSE PROVENANCE BREAK.
# The fills record is consumed by revert(): each entry it uses is popped and the file written back. The
# verifier ran that revert against the repo's own build/shell-fill-over-english.json, so the first run
# emptied it and the second run in the same tree reported be and ceb as broken provenance - a red nobody
# could act on, about a tree that had not changed. The fixture is the sequence that lied: run the verifier
# twice in one tree, and require both runs green AND the record byte-identical.
#
# It reads the record and counts it: a run that found no record has nothing to prove and says so with 3.
set -u
RECORD=build/shell-fill-over-english.json
if [ ! -f "$RECORD" ]; then
  echo "UNMEASURED: no $RECORD to prove against - not a pass" >&2
  exit 3
fi
before=$(sha256sum "$RECORD" | cut -d' ' -f1)
entries=$(python3 -c "import json,sys;d=json.load(open('$RECORD',encoding='utf-8'));print(sum(len(v) for v in (d.get('cells') or {}).values()))")
if [ "$entries" -eq 0 ]; then
  echo "UNMEASURED: $RECORD read 0 entr(ies) of a record it found - nothing to prove" >&2
  exit 3
fi
i=1
while [ "$i" -le 2 ]; do
  if ! out=$(python3 build/verify-shell.py 2>&1); then
    echo "FAIL: run $i of the verifier failed on a tree that did not change between runs:"
    echo "$out" | head -6
    exit 1
  fi
  i=$((i+1))
done
after=$(sha256sum "$RECORD" | cut -d' ' -f1)
if [ "$before" != "$after" ]; then
  echo "FAIL: the verifier rewrote the record it verifies ($before -> $after)."
  echo "      read 1 record of 1, carrying $entries entr(ies); after two runs the tree no longer holds what it started with."
  exit 1
fi
echo "ok: two runs of the verifier in one tree, both green, record unchanged ($entries entr(ies) read of 1 record found)"
exit 0
