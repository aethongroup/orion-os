#!/bin/sh
# The fixture for build/entry-desktop-verdict.py. It exists because the row it guards passed on a console
# once (run 51758972651: the fail-safe entry, peak_lit=0.11 at 720x400 for 540 seconds), and a verdict that
# only ever passes is a verdict nobody has seen work. The script's own --self-test carries the cases; this
# runs it as the pipeline does, so a broken import or a changed interface is caught here too.
set -u
here=$(cd "$(dirname "$0")/../.." && pwd)
python3 "$here/build/entry-desktop-verdict.py" --self-test
