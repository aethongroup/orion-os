#!/bin/sh
# THE WRITER SAYS WHAT IT DID, IN BOTH COLOURS.
#
# A write that moves bytes must print a RECORD line naming the file and whether the record that pins it moved.
# A write that moves nothing must say nothing about the record, because a line printed on every write is a line
# nobody reads. This drives build/shell-fills.py's own _write, not a copy of its rules.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
# THE SCRIPT EXPORTS THE ROOT ITS OWN PYTHON READS. It computes `root` and its four heredocs read
# os.environ["ROOT"]; unexported, the fixture dies with KeyError: 'ROOT' before testing anything, which is a test
# that has never run. Exported here so it runs for whoever finds it, not only for a caller who happens to set it.
export ROOT="$root"

# A FIXTURE THAT CANNOT RUN MUST SAY SO IN ITS OWN WORDS. Without this, a machine with no python3 - or a tree
# without the writer - dies three lines into the first heredoc with a KeyError or a traceback, and to whoever
# reads the log that looks exactly like a genuine assertion failure. One of those means nothing was tested.
# So every thing the harness itself needs is checked here, and a missing one exits 3 with COULD-NOT-RUN and a
# sentence naming what is absent, before any test is attempted.
if ! command -v python3 >/dev/null 2>&1; then
  echo "COULD-NOT-RUN: python3 is not on PATH, so the writer could not be driven and nothing was tested"
  exit 3
fi
if [ ! -f "$ROOT/build/shell-fills.py" ]; then
  echo "COULD-NOT-RUN: $ROOT/build/shell-fills.py is not there, so there is no writer to drive and nothing was tested"
  exit 3
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/tree/lang"
printf '%s' '{"a":"1"}' > "$tmp/tree/lang/xx.json"
python3 - "$tmp/tree" <<'PY'
import hashlib, json, sys, os
tree = sys.argv[1]
h = hashlib.sha256(open(os.path.join(tree, "lang", "xx.json"), "rb").read()).hexdigest()
json.dump({"files": {"lang/xx.json": {"sha256": h, "bytes": 9}}}, open(os.path.join(tree, "SHELL-PROVENANCE.json"), "w"))
PY

# 1. a write that moves bytes, with the record left where it was: the line must name the file and say MOVE.
out=$(python3 - "$tmp/tree" <<'PY'
import importlib.util, json, os, sys
tree = sys.argv[1]
spec = importlib.util.spec_from_file_location("fills", os.path.join(os.environ["ROOT"], "build", "shell-fills.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m._write(os.path.join(tree, "lang", "xx.json"), {"a": "2"})
PY
)
case "$out" in
  *"RECORD (fill): lang/xx.json"*"MOVE THE RECORD IN THIS COMMIT"*) : ;;
  *) echo "FAIL: a write that moved bytes did not say the record must move"; echo "$out"; exit 1 ;;
esac

# 2. a write that moves nothing: no RECORD line about it at all.
out2=$(python3 - "$tmp/tree" <<'PY'
import importlib.util, os, sys
tree = sys.argv[1]
spec = importlib.util.spec_from_file_location("fills", os.path.join(os.environ["ROOT"], "build", "shell-fills.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m._write(os.path.join(tree, "lang", "xx.json"), {"a": "2"})
PY
)
if [ -n "$out2" ]; then
  echo "FAIL: a write that moved no bytes still printed a line"; echo "$out2"; exit 1
fi

# 3. a second write that moves bytes again: the line appears again, naming the file every time, so a
#    writer that runs twice in one tree cannot leave the record silently stale on the second run.
python3 - "$tmp/tree" <<'PY'
import hashlib, json, os, sys
tree = sys.argv[1]
p = os.path.join(tree, "lang", "xx.json")
h = hashlib.sha256(open(p, "rb").read()).hexdigest()
json.dump({"files": {"lang/xx.json": {"sha256": h, "bytes": os.path.getsize(p)}}}, open(os.path.join(tree, "SHELL-PROVENANCE.json"), "w"))
PY
out3=$(python3 - "$tmp/tree" <<'PY'
import importlib.util, json, os, sys
tree = sys.argv[1]
spec = importlib.util.spec_from_file_location("fills", os.path.join(os.environ["ROOT"], "build", "shell-fills.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m._write(os.path.join(tree, "lang", "xx.json"), {"a": "3"})
PY
)
case "$out3" in
  *"RECORD (fill): lang/xx.json"*"MOVE THE RECORD IN THIS COMMIT"*) : ;;
  *) echo "FAIL: a write after the record moved printed nothing"; echo "$out3"; exit 1 ;;
esac

# 4. THE REVERT PATH NAMES ITSELF. A line that only says a file moved leaves the reader guessing which of the
#    two writers touched it, and in a tree with both a fill and a revert in one run that guess matters.
out4=$(python3 - "$tmp/tree" <<'PYREV'
import importlib.util, os, sys
tree = sys.argv[1]
spec = importlib.util.spec_from_file_location("fills", os.path.join(os.environ["ROOT"], "build", "shell-fills.py"))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m._write(os.path.join(tree, "lang", "xx.json"), {"a": "4"}, operation="revert")
PYREV
)
case "$out4" in
  *"RECORD (revert): lang/xx.json"*) : ;;
  *) echo "FAIL: the revert path did not name itself in the line"; echo "$out4"; exit 1 ;;
esac

echo "ok: the writer names what it changed, which path did it, and stays quiet when it changed nothing"
