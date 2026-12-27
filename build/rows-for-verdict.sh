#!/usr/bin/env bash
# Which table this run may publish as proof/rows-<run_id>.txt, and whether it may publish one at all.
#
# THE DEFECT THIS REPLACES. On 2026-12-27 run 52119780162 built nothing: the language-number check failed at
# step 29, Build ISO and the install were skipped, and the split job's "The ISO this run built" step ran for
# zero seconds. Its verdict job still wrote proof/rows-52119780162.txt with three rows reading "proven" -
# install-start, install-finish, install-write, "13912297472 bytes on the disk" - because when the run's own
# install proof carried no table it fell back to heartbeat/iso/heartbeat/iso-rows.txt, a file overwritten on
# every beat that carried yesterday's rows and no run id at all. A reader opening that file sees a run that
# installed Debian. The rows are the table a whole report is built from, so a table from another run is worse
# than no table: it is a fact the file did not observe, which is the defect this lane has spent the day on.
#
# THE RULE NOW.
#   1. This run's own install proof, if it has rows, is the table. Nothing else can stand in for it.
#   2. The heartbeat branch is only usable when its own header names THIS run - which means this run beat it,
#      so it is still this run's table, just read from where it was pushed while the artifact was unreadable.
#   3. Otherwise no file is written at all, and the reason is printed. Absent is a fact; a borrowed table is not.
#
# The heartbeat file carries its header because heartbeat-push.sh writes "# run <id>" as its first line.
#
# Usage:
#   bash build/rows-for-verdict.sh --run-id 52119780162 --proof-dir /tmp/install-proof \
#        --out proof/rows-52119780162.txt [--branch-rows /tmp/branch-rows.txt]
#   bash build/rows-for-verdict.sh --self-test
set -uo pipefail

RUN_ID=""; PROOF_DIR=""; OUT=""; BRANCH_ROWS=""; SELF=0
while [ $# -gt 0 ]; do
  case "$1" in
    --run-id) RUN_ID="${2:-}"; shift 2 ;;
    --proof-dir) PROOF_DIR="${2:-}"; shift 2 ;;
    --out) OUT="${2:-}"; shift 2 ;;
    --branch-rows) BRANCH_ROWS="${2:-}"; shift 2 ;;
    --self-test) SELF=1; shift ;;
    *) echo "rows-for-verdict: unknown argument $1" >&2; exit 2 ;;
  esac
done

# The run id a table claims, from its own first line: "# run 52119780162". Empty when it claims nothing.
claimed_run() {
  [ -f "${1:-}" ] || return 0
  sed -n '1s/^# run \([0-9][0-9]*\)[[:space:]]*$/\1/p' "$1" | head -1
}

rows_without_header() {
  # Everything after the header, and the file as-is when it has none: a table is never edited on the way
  # out, only attributed.
  if [ -n "$(claimed_run "$1")" ]; then tail -n +2 "$1"; else cat "$1"; fi
}

decide() {
  local own="$PROOF_DIR/install-logs/rows.txt" claimed
  if [ -s "$own" ]; then
    cp "$own" "$OUT"
    echo "rows: $(wc -l < "$OUT" | tr -d ' ') row(s) written to $OUT from this run's own install proof"
    return 0
  fi
  if [ -n "$BRANCH_ROWS" ] && [ -s "$BRANCH_ROWS" ]; then
    claimed="$(claimed_run "$BRANCH_ROWS")"
    if [ "$claimed" = "$RUN_ID" ]; then
      cp "$BRANCH_ROWS" "$OUT"
      echo "rows: $(($(wc -l < "$OUT" | tr -d ' ') - 1)) row(s) written to $OUT from the heartbeat branch, whose own header names this run ($RUN_ID)"
      return 0
    fi
    if [ -n "$claimed" ]; then
      echo "rows: refused the heartbeat branch's table - it names run $claimed, not $RUN_ID - so no $OUT was written. A table from another run is not this run's table; that is a missing row, not an empty run."
      return 0
    fi
    echo "rows: refused the heartbeat branch's table - it carries no '# run <id>' header, so there is no way to tell whose rows they are - so no $OUT was written. That is a missing row, not an empty run."
    return 0
  fi
  echo "rows: this run left no rows - its install proof carried no install-logs/rows.txt and the heartbeat branch was not reachable - so no $OUT was written. That is a missing row, not an empty run."
  return 0
}

selftest() {
  local rc=0 tmp got want
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' RETURN

  # 1. this run's own proof has rows: they are the table, exactly
  mkdir -p "$tmp/a/install-logs"; printf 'r1|proven\nr2|failed\n' > "$tmp/a/install-logs/rows.txt"
  PROOF_DIR="$tmp/a"; OUT="$tmp/a/out.txt"; BRANCH_ROWS=""; RUN_ID=100
  decide >/dev/null
  want=$(printf 'r1|proven\nr2|failed'); got=$(cat "$OUT" 2>/dev/null)
  [ "$got" = "$want" ] || { echo "SELF-TEST FAIL: the run's own rows are not the table written ($got)"; rc=1; }

  # 2. no rows anywhere: no file at all, and the reason says so
  mkdir -p "$tmp/b/install-logs"; : > "$tmp/b/install-logs/rows.txt"
  PROOF_DIR="$tmp/b"; OUT="$tmp/b/out.txt"; BRANCH_ROWS=""; RUN_ID=100
  got=$(decide)
  [ ! -e "$OUT" ] || { echo "SELF-TEST FAIL: a run with no rows still wrote a table"; rc=1; }
  printf '%s' "$got" | grep -q 'this run left no rows' || { echo "SELF-TEST FAIL: a run with no rows does not say so"; rc=1; }

  # 3. THE PLANTED STALE TABLE: the branch's header names another run. This is 52119780162's exact case.
  mkdir -p "$tmp/c/install-logs"; : > "$tmp/c/install-logs/rows.txt"
  printf '# run 99\ninstall-start|proven\ninstall-write|proven\n' > "$tmp/c/branch-rows.txt"
  PROOF_DIR="$tmp/c"; OUT="$tmp/c/out.txt"; BRANCH_ROWS="$tmp/c/branch-rows.txt"; RUN_ID=100
  got=$(decide)
  [ ! -e "$OUT" ] || { echo "SELF-TEST FAIL: a table naming another run was published as this run's"; rc=1; }
  printf '%s' "$got" | grep -q 'names run 99, not 100' || { echo "SELF-TEST FAIL: a refused table does not name the run it belongs to"; rc=1; }

  # 3b. a branch table with no header at all is refused for the same reason: nobody can say whose it is
  printf 'install-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out2.txt"
  got=$(decide)
  [ ! -e "$OUT" ] || { echo "SELF-TEST FAIL: an unattributed branch table was published as this run's"; rc=1; }
  printf '%s' "$got" | grep -q 'carries no' || { echo "SELF-TEST FAIL: an unattributed table is refused without saying why"; rc=1; }

  # 4. the branch's header names THIS run: it is this run's own beat, so it may be used
  printf '# run 100\ninstall-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out3.txt"
  got=$(decide)
  [ -s "$OUT" ] || { echo "SELF-TEST FAIL: this run's own beat on the branch was refused"; rc=1; }
  grep -q 'install-start|proven' "$OUT" || { echo "SELF-TEST FAIL: the beat's rows did not reach the file"; rc=1; }
  printf '%s' "$got" | grep -q 'names this run' || { echo "SELF-TEST FAIL: a used branch table does not say where it came from"; rc=1; }

  if [ "$rc" = "0" ]; then
    echo "PASS self-test: this run's own rows are the table; a run with no rows writes no file and says so; a branch table naming another run, or naming none, is refused by name; and this run's own beat on the branch is used and attributed"
  fi
  return "$rc"
}

if [ "$SELF" = "1" ]; then selftest; exit $?; fi
[ -n "$RUN_ID" ] && [ -n "$PROOF_DIR" ] && [ -n "$OUT" ] || { echo "rows-for-verdict: --run-id, --proof-dir and --out are required" >&2; exit 2; }
mkdir -p "$(dirname "$OUT")"
decide
exit 0
