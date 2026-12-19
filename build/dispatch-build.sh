#!/bin/bash
# Ask for an image build, from a tree that passes its own checks first.
#
# On 2026-12-19 four builds were dispatched and none of them reached a boot test: two died on the
# shell pin, two on a palette seed that did not carry a setting the shell had started defaulting.
# Every one of those checks existed and every one of them ran inside the build, after four hours of
# queue. A habit of running them by hand is a habit that lapses on the night someone is tired, so
# the dispatch itself refuses: preflight.py runs first, and if it exits non-zero nothing is asked for.
#
# Publishing is not a flag here. The ISO stays unpublished until the person whose name is on it says
# otherwise, so this wrapper cannot publish by construction.
#
#   dispatch-build.sh [--allow-behind] [--android-image] [--stages all|tail] [--dry-run]
#
# Exit 0 a build was asked for (or a dry run passed), 1 the tree was refused, 3 no token, 4 the API
# refused the dispatch, 5 a newer run on the same ref took the dispatched one's place while it was
# queued (the line it prints names the commit to dispatch on).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="aethongroup/orion-os"
WORKFLOW="build-iso.yml"
ALLOW_BEHIND=0
ANDROID_IMAGE=0
STAGES=all
DRY=0
for a in "$@"; do
  case "$a" in
    --allow-behind)  ALLOW_BEHIND=1 ;;
    --android-image) ANDROID_IMAGE=1 ;;
    --stages)        shift; STAGES="${1:-all}" ;;
    --stages=*)      STAGES="${a#*=}" ;;
    --dry-run)       DRY=1 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done
case "$STAGES" in all|tail) ;; *) echo "--stages must be all or tail" >&2; exit 2 ;; esac

cd "$ROOT" || exit 1
echo "== preflight: the checks that run in seconds, before a four-hour queue =="
if ! python3 build/preflight.py $([ "$ALLOW_BEHIND" = 1 ] && echo --allow-behind); then
  echo "REFUSED: nothing was dispatched. The tree fails a check the build would fail on anyway,"
  echo "         forty minutes in and one queue slot later. Fix the line above and run this again."
  exit 1
fi

if [ "$DRY" = 1 ]; then
  echo "READY (dry run): the tree passes; no build was dispatched"
  exit 0
fi

TOKEN="${GH_TOKEN:-${GITHUB_TOKEN:-}}"
if [ -z "$TOKEN" ]; then
  echo "no GH_TOKEN or GITHUB_TOKEN in the environment, so nothing can be dispatched" >&2
  exit 3
fi

BODY=$(printf '{"ref":"main","inputs":{"publish":"false","stages":"%s","allow_behind":"%s","android_image":"%s"}}' \
  "$STAGES" "$([ "$ALLOW_BEHIND" = 1 ] && echo true || echo false)" \
  "$([ "$ANDROID_IMAGE" = 1 ] && echo true || echo false)")
code=$(curl -sS -o /tmp/dispatch-build.out -w '%{http_code}' -X POST \
  -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/$REPO/actions/workflows/$WORKFLOW/dispatches" -d "$BODY")
if [ "$code" != "204" ]; then
  echo "the API refused the dispatch: HTTP $code" >&2
  head -5 /tmp/dispatch-build.out >&2
  exit 4
fi
sleep 6
LINE="$(curl -sS -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/$REPO/actions/workflows/$WORKFLOW/runs?event=workflow_dispatch&per_page=1" \
  | python3 -c 'import json,sys;r=json.load(sys.stdin)["workflow_runs"][0];print("DISPATCHED run %s on %s (%s): https://github.com/aethongroup/orion-os/actions/runs/%s" % (r["id"], r["head_sha"][:7], r["status"], r["id"]))')"
echo "$LINE"

# A queued run is not a run. The concurrency group is per-ref, so anything that lands on main
# between this dispatch and the moment a runner picks it up replaces it - and the caller finds out
# twenty minutes later as "cancelled", which reads like a mystery and costs a second dispatch
# anyway. Three dispatches were replaced that way in one afternoon. So look again once the queue has
# had time to settle, and if a newer run has taken this one's place, name it and the commit to
# re-dispatch on. This cannot prevent the replacement; it makes the replacement the last line
# instead of the next surprise.
OURS="$(printf '%s' "$LINE" | sed -n 's/^DISPATCHED run \([0-9]*\).*/\1/p')"
if [ -n "$OURS" ]; then
  sleep 20
  OUT="$(curl -sS -H "Authorization: Bearer $TOKEN" \
    "https://api.github.com/repos/$REPO/actions/workflows/$WORKFLOW/runs?per_page=5" \
    | python3 -c '
import json,sys
ours=sys.argv[1]
rs=json.load(sys.stdin)["workflow_runs"]
i=next((n for n,r in enumerate(rs) if str(r["id"])==ours), None)
if i is None:
    print("NOTE: the dispatched run is not among the newest five; check it before re-dispatching"); raise SystemExit(0)
if i == 0:
    print("STILL THE NEWEST: nothing has taken its place yet"); raise SystemExit(0)
n=rs[0]
print("REPLACED: run %s on %s (%s, event %s) landed after this dispatch and takes its place." % (n["id"], n["head_sha"][:7], n["status"], n["event"]))
print("          That commit is what main is now; dispatch again on it.")
raise SystemExit(5)
' "$OURS")"
  RC=$?
  printf '%s\n' "$OUT"
  [ "$RC" = 5 ] && exit 5
fi
