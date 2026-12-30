#!/usr/bin/env bash
# Which table this run may publish as proof/rows-<run_id>.txt, and whether it may publish one at all.
#
# THE FIRST DEFECT. On 2026-12-27 run 52119780162 built nothing: the language-number check failed at
# step 29, Build ISO and the install were skipped, and the split job's "The ISO this run built" step ran for
# zero seconds. Its verdict job still wrote proof/rows-52119780162.txt with three rows reading "proven" -
# install-start, install-finish, install-write, "13912297472 bytes on the disk" - because when the run's own
# install proof carried no table it fell back to heartbeat/iso/heartbeat/iso-rows.txt, a file overwritten on
# every beat that carried yesterday's rows and no run id at all. A reader opening that file sees a run that
# installed Debian.
#
# THE SECOND DEFECT, WHICH THE FIRST FIX DID NOT CLOSE. Measured 2026-12-28 on run 52227991756: its verdict
# wrote proof/rows-52227991756.txt carrying one install-start row marked "proven" for a run whose install
# step was cancelled 7m39s in and never reached install-start. The row was run 52122780460's, copied out of
# the rolling branch file. The header rule above did not catch it because a header is written by whichever
# run pushes - so a row that came from somewhere else arrives under this run's header, and the file that
# names a run can be right about the name and wrong about the rows.
#
# THE RULE NOW. The header is not the attribution; the heartbeat's own record is.
#   1. This run's own install proof, if it has rows, is the table. Nothing else can stand in for it.
#   2. The branch copy is usable only when heartbeat/iso.json - the record the beating run itself writes -
#      names THIS run. If it names another run, the rows on that branch are that run's table and this run
#      publishes none. If the rows file disagrees with the record, the record wins and the rows are refused.
#   3. When the copy is used it is stamped with where it came from and which run the record named, so a
#      reader never has to trust the filename.
#   4. When no table is published, the file is still written - one line saying "# no rows:" and why. A
#      reader who opens proof/rows-<run>.txt finds the reason where the table would be. Absent was a fact
#      nobody could read; a line that says "no rows, because ..." is the same fact, readable.
#
# Usage:
#   bash build/rows-for-verdict.sh --run-id 52119780162 --proof-dir /tmp/install-proof \
#        --out proof/rows-52119780162.txt [--branch-rows /tmp/branch-rows.txt] \
#        [--heartbeat-json /tmp/branch-iso.json]
#   bash build/rows-for-verdict.sh --self-test
set -uo pipefail

RUN_ID=""; PROOF_DIR=""; OUT=""; BRANCH_ROWS=""; HEARTBEAT_JSON=""; SELF=0
RUN_DATE=""; VERDICT=""; FRESH_HOURS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --run-id) RUN_ID="${2:-}"; shift 2 ;;
    --proof-dir) PROOF_DIR="${2:-}"; shift 2 ;;
    --out) OUT="${2:-}"; shift 2 ;;
    --branch-rows) BRANCH_ROWS="${2:-}"; shift 2 ;;
    --heartbeat-json) HEARTBEAT_JSON="${2:-}"; shift 2 ;;
    --run-date) RUN_DATE="${2:-}"; shift 2 ;;
    --verdict) VERDICT="${2:-}"; shift 2 ;;
    --freshness-hours) FRESH_HOURS="${2:-}"; shift 2 ;;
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

# One field out of the heartbeat record. Empty when the file is missing, unreadable, or says nothing there -
# which is not the same as "this run", so the caller never treats an empty answer as a match.
beat_field() {
  local file="$1" key="$2"
  [ -f "$file" ] || return 0
  command -v python3 >/dev/null 2>&1 || return 0
  python3 - "$file" "$key" <<'PY' 2>/dev/null
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception:
    sys.exit(0)
v = d.get(sys.argv[2])
if isinstance(v, (str, int)) and str(v).strip() and str(v) != "0":
    print(str(v).strip())
PY
}

# THE TABLE SAYS HOW OLD IT IS, IN WORDS, BEFORE IT SAYS ANYTHING ELSE.
#
# Measured 2026-12-30: proof/rows-52645634462.txt names run 52645634462 on its first line, was published by
# a verdict job that morning, and every row in it came from a run whose defects had already been fixed - so
# a reader took six-day-old rows for the state of the tree, and the file's own header could not have stopped
# them, because a run id is not a date and "cancelled" was written nowhere at all.
#
# So every table now opens with "# run <id>" (which claimed_run() reads and must keep reading) followed by a
# sentence: the run, the date, the verdict, and the plain statement that it records that run and not today.
# When a caller gives a freshness bound, the table also says how old it is against that bound and whether it
# is inside it - a bound a consumer applies silently is a bound nobody can see it applying.
age_header() {
  local date_word verdict_word fresh_word=""
  date_word="${RUN_DATE:-date not given}"
  verdict_word="${VERDICT:-verdict not given}"
  if [ -n "$FRESH_HOURS" ] && [ -n "$RUN_DATE" ]; then
    local then_s now_s hours
    then_s=$(date -u -d "${RUN_DATE}T00:00:00Z" +%s 2>/dev/null || echo "")
    now_s=$(date -u +%s)
    if [ -n "$then_s" ]; then
      hours=$(( (now_s - then_s) / 3600 ))
      if [ "$hours" -le "$FRESH_HOURS" ]; then
        fresh_word="; freshness: ${hours} hour(s) old against a bound of ${FRESH_HOURS}, so it is INSIDE the bound"
      else
        fresh_word="; freshness: ${hours} hour(s) old against a bound of ${FRESH_HOURS}, so it is OUTSIDE the bound and is not the state of the tree today"
      fi
    else
      fresh_word="; freshness: the date given (${RUN_DATE}) could not be read, so its age is not known"
    fi
  elif [ -n "$FRESH_HOURS" ]; then
    fresh_word="; freshness: no date was given with the table, so its age is not known"
  fi
  printf '# run %s\n' "$RUN_ID"
  printf '# this table is from run %s, %s, %s: it records that run, not the state of the tree today%s\n' \
    "$RUN_ID" "$date_word" "$verdict_word" "$fresh_word"
}

# No table, and the reason written where the table would have been.
no_rows() {
  printf '# no rows: %s\n' "$1" > "$OUT"
  echo "rows: no $OUT - $1"
}

decide() {
  local own="$PROOF_DIR/install-logs/rows.txt" claimed="" subject="" at="" rows_n=0
  if [ -s "$own" ]; then
    if [ -z "$RUN_DATE" ]; then RUN_DATE=$(date -u +%F); fi
    { age_header; cat "$own"; } > "$OUT"
    echo "rows: $(wc -l < "$OUT" | tr -d ' ') row(s) written to $OUT from this run's own install proof"
    return 0
  fi

  subject="$(beat_field "$HEARTBEAT_JSON" run)"
  at="$(beat_field "$HEARTBEAT_JSON" at)"

  if [ -n "$BRANCH_ROWS" ] && [ -s "$BRANCH_ROWS" ]; then
    claimed="$(claimed_run "$BRANCH_ROWS")"

    # The record first: it is written by the run that is beating, and it is the only thing that can say
    # whether the rows on that branch are still this run's.
    if [ -n "$subject" ] && [ "$subject" != "$RUN_ID" ]; then
      no_rows "the heartbeat's own record names run $subject, not $RUN_ID, so the rows on that branch are run $subject's table. A borrowed table is not this run's table, so none was written: a missing row, not an empty run"
      return 0
    fi
    if [ -n "$claimed" ] && [ "$claimed" != "$RUN_ID" ]; then
      no_rows "the table on the heartbeat branch names run $claimed, not $RUN_ID. A borrowed table is not this run's table, so none was written: a missing row, not an empty run"
      return 0
    fi
    if [ -z "$subject" ] && [ -z "$claimed" ]; then
      no_rows "the heartbeat branch carries a table and neither the heartbeat's own record nor the table's first line names a run, so there is no way to tell whose rows they are. Unattributed is not this run's: a missing row, not an empty run"
      return 0
    fi

    {
      # THE DATE IS THE RUN'S, NOT THE COPY'S. A table copied this morning from a run that beat six days
      # ago must say six days ago, or the header repeats the lie it exists to stop.
      if [ -z "$RUN_DATE" ] && [ -n "$at" ]; then RUN_DATE="${at%%T*}"; fi
      age_header
      if [ -n "$subject" ]; then
        printf '# source: heartbeat branch heartbeat/iso-rows.txt, copied because this run''s install proof carried no table; the heartbeat record heartbeat/iso.json names run %s at %s\n' \
          "$subject" "${at:-an unrecorded time}"
      else
        printf '# source: heartbeat branch heartbeat/iso-rows.txt, copied because this run''s install proof carried no table; the heartbeat record could not be read, and the table''s own first line names run %s\n' \
          "$claimed"
      fi
      rows_without_header "$BRANCH_ROWS"
    } > "$OUT"
    rows_n=$(rows_without_header "$BRANCH_ROWS" | wc -l | tr -d ' ')
    echo "rows: $rows_n row(s) written to $OUT from the heartbeat branch, whose record names this run ($RUN_ID); the copy is stamped with its source"
    return 0
  fi

  if [ -n "$subject" ] && [ "$subject" != "$RUN_ID" ]; then
    no_rows "this run left no rows - its install proof carried no install-logs/rows.txt - and the heartbeat's record names run $subject, so there is nothing of this run's to publish. A missing row, not an empty run"
    return 0
  fi
  no_rows "this run left no rows - its install proof carried no install-logs/rows.txt and the heartbeat branch was not reachable - so there is nothing to publish. A missing row, not an empty run"
}

selftest() {
  local rc=0 tmp got want
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' RETURN

  # 1. this run's own proof has rows: they are the table, exactly
  mkdir -p "$tmp/a/install-logs"; printf 'r1|proven\nr2|failed\n' > "$tmp/a/install-logs/rows.txt"
  PROOF_DIR="$tmp/a"; OUT="$tmp/a/out.txt"; BRANCH_ROWS=""; HEARTBEAT_JSON=""; RUN_ID=100
  decide >/dev/null
  # the table now opens with two header lines (see age_header), so the rows are everything after them -
  # and the header itself is asserted rather than skipped silently
  want=$(printf 'r1|proven\nr2|failed'); got=$(tail -n +3 "$OUT" 2>/dev/null)
  [ "$got" = "$want" ] || { echo "SELF-TEST FAIL: the run's own rows are not the table written ($got)"; rc=1; }
  head -1 "$OUT" | grep -q '^# run 100$' || { echo "SELF-TEST FAIL: the run's own table does not open with its run id"; rc=1; }
  sed -n '2p' "$OUT" | grep -q '^# this table is from run 100, ' || { echo "SELF-TEST FAIL: the run's own table does not say in words which run it is"; rc=1; }

  # 2. no rows anywhere: a file that says so, and names the reason
  mkdir -p "$tmp/b/install-logs"; : > "$tmp/b/install-logs/rows.txt"
  PROOF_DIR="$tmp/b"; OUT="$tmp/b/out.txt"; BRANCH_ROWS=""; HEARTBEAT_JSON=""; RUN_ID=100
  got=$(decide)
  [ -s "$OUT" ] || { echo "SELF-TEST FAIL: a run with no rows wrote nothing a reader can open"; rc=1; }
  head -1 "$OUT" | grep -q '^# no rows: ' || { echo "SELF-TEST FAIL: a run with no rows does not say so where the table would be"; rc=1; }
  printf '%s' "$got" | grep -q 'this run left no rows' || { echo "SELF-TEST FAIL: a run with no rows does not say so in the log"; rc=1; }
  grep -q '|proven' "$OUT" && { echo "SELF-TEST FAIL: the no-rows line carries a row"; rc=1; }

  # 3. the branch's header names another run. This is 52119780162's exact case.
  mkdir -p "$tmp/c/install-logs"; : > "$tmp/c/install-logs/rows.txt"
  printf '# run 99\ninstall-start|proven\ninstall-write|proven\n' > "$tmp/c/branch-rows.txt"
  PROOF_DIR="$tmp/c"; OUT="$tmp/c/out.txt"; BRANCH_ROWS="$tmp/c/branch-rows.txt"; HEARTBEAT_JSON=""; RUN_ID=100
  got=$(decide)
  head -1 "$OUT" | grep -q '^# no rows: ' || { echo "SELF-TEST FAIL: a table naming another run was published as this run's"; rc=1; }
  printf '%s' "$got" | grep -q 'names run 99, not 100' || { echo "SELF-TEST FAIL: a refused table does not name the run it belongs to"; rc=1; }

  # 3b. a branch table with no header at all is refused for the same reason: nobody can say whose it is
  printf 'install-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out2.txt"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# no rows: ' || { echo "SELF-TEST FAIL: an unattributed branch table was published as this run's"; rc=1; }
  printf '%s' "$got" | grep -q 'no way to tell whose rows they are' || { echo "SELF-TEST FAIL: an unattributed table is refused without saying why"; rc=1; }

  # 3c. THE 52227991756 CASE: the table carries no header, and the heartbeat's record names another run.
  # The rows are that run's, and no header on them can be read as this run's.
  printf 'install-start|proven\n' > "$tmp/c/branch-rows.txt"
  printf '{"at":"2026-12-28T06:44:27Z","run":"52122780460","phase":"installing"}\n' > "$tmp/c/iso.json"
  OUT="$tmp/c/out3.txt"; HEARTBEAT_JSON="$tmp/c/iso.json"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# no rows: ' || { echo "SELF-TEST FAIL: rows belonging to the run the heartbeat names were published as this run's"; rc=1; }
  printf '%s' "$got" | grep -q 'names run 52122780460, not 100' || { echo "SELF-TEST FAIL: the refusal does not name the run the heartbeat named"; rc=1; }

  # 3d. and the record beats the header: a table can carry THIS run's header and still be another run's
  # rows, because the header is written by whoever pushes. The record decides.
  printf '# run 100\ninstall-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out4.txt"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# no rows: ' || { echo "SELF-TEST FAIL: a header agreeing with this run overrode the heartbeat's record"; rc=1; }
  printf '%s' "$got" | grep -q 'names run 52122780460' || { echo "SELF-TEST FAIL: the record's run is not named when it overrides the header"; rc=1; }

  # 4. the record names THIS run and the table agrees: it may be used, and it says where it came from
  printf '# run 100\ninstall-start|proven\n' > "$tmp/c/branch-rows.txt"
  printf '{"at":"2026-12-28T07:10:00Z","run":"100","phase":"installing"}\n' > "$tmp/c/iso.json"
  OUT="$tmp/c/out5.txt"
  got=$(decide)
  [ -s "$OUT" ] || { echo "SELF-TEST FAIL: this run's own beat on the branch was refused"; rc=1; }
  head -1 "$OUT" | grep -q '^# run 100$' || { echo "SELF-TEST FAIL: the used table does not start with this run's header"; rc=1; }
  grep -q 'install-start|proven' "$OUT" || { echo "SELF-TEST FAIL: the beat's rows did not reach the file"; rc=1; }
  grep -q '^# source: .*names run 100 at 2026-12-28T07:10:00Z' "$OUT" || { echo "SELF-TEST FAIL: the copy is not stamped with its source and the run the record named"; rc=1; }
  printf '%s' "$got" | grep -q 'names this run' || { echo "SELF-TEST FAIL: a used branch table does not say where it came from"; rc=1; }

  # 4b. the record names this run and the table has no header: legitimate, and stamped
  printf 'install-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out6.txt"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# run 100$' || { echo "SELF-TEST FAIL: a headerless table the record attributes to this run was refused"; rc=1; }
  grep -q '^# source: ' "$OUT" || { echo "SELF-TEST FAIL: the headerless copy carries no provenance"; rc=1; }

  # 5. the record cannot be read, but the table names this run: usable, and it says the record was missing
  rm -f "$tmp/c/iso.json"
  printf '# run 100\ninstall-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out7.txt"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# run 100$' || { echo "SELF-TEST FAIL: an unreadable record made this run's own named table unusable"; rc=1; }
  grep -q 'the heartbeat record could not be read' "$OUT" || { echo "SELF-TEST FAIL: a copy made without the record does not say the record was missing"; rc=1; }

  # 6. a record that is not JSON, or names no run, attributes nothing
  printf 'not json at all\n' > "$tmp/c/iso.json"; HEARTBEAT_JSON="$tmp/c/iso.json"
  printf 'install-start|proven\n' > "$tmp/c/branch-rows.txt"
  OUT="$tmp/c/out8.txt"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# no rows: ' || { echo "SELF-TEST FAIL: a garbage record let an unattributed table through"; rc=1; }

  # 7. the age line: run, date, verdict, and the freshness bound when one is given
  printf 'install-start|proven\n' > "$tmp/c/branch-rows.txt"
  printf '{"at":"2026-12-28T07:10:00Z","run":"100"}\n' > "$tmp/c/iso.json"; HEARTBEAT_JSON="$tmp/c/iso.json"
  OUT="$tmp/c/out9.txt"; RUN_DATE="2026-12-26"; VERDICT="cancelled"; FRESH_HOURS="24"
  got=$(decide)
  head -1 "$OUT" | grep -q '^# run 100$' || { echo "SELF-TEST FAIL: the age header broke the run line claimed_run reads"; rc=1; }
  grep -q '^# this table is from run 100, 2026-12-26, cancelled: it records that run, not the state of the tree today' "$OUT" \
    || { echo "SELF-TEST FAIL: the table does not say in words which run it is from and when"; rc=1; }
  grep -q 'OUTSIDE the bound' "$OUT" || { echo "SELF-TEST FAIL: a table older than the given bound does not say so"; rc=1; }
  grep -q 'install-start|proven' "$OUT" || { echo "SELF-TEST FAIL: the age header ate the rows"; rc=1; }
  RUN_DATE=""; VERDICT=""; FRESH_HOURS=""

  if [ "$rc" = "0" ]; then
    echo "PASS self-test: this run's own rows are the table; a run with no rows writes a line that says why; a table from another run is refused by the run the heartbeat names, even when it carries this run's header; this run's own beat is used and stamped with its source; and a record that cannot be read attributes nothing"
  fi
  return "$rc"
}

if [ "$SELF" = "1" ]; then selftest; exit $?; fi
[ -n "$RUN_ID" ] && [ -n "$PROOF_DIR" ] && [ -n "$OUT" ] || { echo "rows-for-verdict: --run-id, --proof-dir and --out are required" >&2; exit 2; }
mkdir -p "$(dirname "$OUT")"
decide
exit 0
