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
# refused the dispatch.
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
curl -sS -H "Authorization: Bearer $TOKEN" \
  "https://api.github.com/repos/$REPO/actions/workflows/$WORKFLOW/runs?event=workflow_dispatch&per_page=1" \
  | python3 -c 'import json,sys;r=json.load(sys.stdin)["workflow_runs"][0];print("DISPATCHED run %s on %s (%s): https://github.com/aethongroup/orion-os/actions/runs/%s" % (r["id"], r["head_sha"][:7], r["status"], r["id"]))'
