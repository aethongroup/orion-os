#!/usr/bin/env bash
# Does this release exist? Three answers, and only one of them may create anything.
#
# Existence is not state. This script answers "is the tag there", and a caller that reads that as "it is an
# unpublished draft I may delete and remake" is wrong the moment a person publishes a draft: the answer was
# true and the conclusion drawn from it was not. ORION OS deleted a stale draft on the existence answer alone,
# and a draft somebody had published would have gone with it. Ask for the state you actually need (isDraft,
# publishedAt) and refuse when it is anything but the one state you can act on.
#
# The pattern this replaces, in about forty places across the fleet:
#
#   if gh release view "$TAG" >/dev/null 2>&1; then ...; else gh release create "$TAG" ...; fi
#
# On a 403 - which happens every hour the installation's API budget is exhausted - `gh release view`
# fails, stderr is swallowed, the `if` reads "no such release", and it creates one. LUCID got an empty
# duplicate draft titled "LUCID macOS 1.10.16" that way, and the only sign was a later step refusing
# because two releases carried one tag. EON's duplicate on 11 December may well have been this rather
# than a race.
#
# So the question is not "did the command succeed" but "did the API say the tag is not there". Only a
# literal not-found may create. Anything else - a 403, a 5xx, a timeout, a network blip - is retried with
# backoff and then stops as could-not-run, because creating a release we could not check for is how a tag
# ends up carrying two.
#
#   tools/release/release-exists.sh <tag> [<repo>]
#
# Exit: 0 the tag exists. 4 the tag does not exist (the only exit that may create). 3 could not read, so
# creating it could make a second release carrying the same tag. 2 usage.
#
# Env: RELEASE_GUARD_TRIES (default 5), RELEASE_GUARD_DELAY (default 2 seconds, doubled each try).
set -uo pipefail

if [ "${1:-}" = "--self-test" ]; then
  st=$(mktemp -d) || { echo "SELF-TEST: no temp dir, so no case was exercised"; exit 3; }
  trap 'rm -rf "$st"' EXIT
  mkdir -p "$st/bin"
  # A gh that answers whatever the case says, and records that it was called.
  cat > "$st/bin/gh" <<'STUB'
#!/usr/bin/env bash
set -u
printf '%s\n' "$*" >> "${CALLS:?}"
case "${ANSWER:?}" in
  exists)  echo '{"tagName":"v1"}'; exit 0 ;;
  absent)  echo "release not found" >&2; exit 1 ;;
  forbidden) echo "HTTP 403: API rate limit exceeded for installation (https://api.github.com)" >&2; exit 1 ;;
  server)  echo "HTTP 502: Bad Gateway" >&2; exit 1 ;;
esac
exit 1
STUB
  chmod +x "$st/bin/gh"
  export PATH="$st/bin:$PATH"
  bad=0; n=0
  run() { # <name> <answer> <expect rc> <expect text> [<expect calls>]
    local name=$1 answer=$2 want_rc=$3 want_text=$4 want_calls=${5:-}
    local calls="$st/$name.calls"; : > "$calls"
    local out rc
    out=$(ANSWER="$answer" CALLS="$calls" RELEASE_GUARD_TRIES=3 RELEASE_GUARD_DELAY=0 \
          bash "$0" v1 aethongroup/aethon-desktop 2>&1) && rc=0 || rc=$?
    n=$((n+1))
    local got_calls; got_calls=$(wc -l < "$calls")
    if [ "$rc" != "$want_rc" ]; then
      bad=$((bad+1)); echo "SELF-TEST FAIL $name: exit $rc, wanted $want_rc"; printf '%s\n' "$out" | sed 's/^/    /'
    elif ! printf '%s' "$out" | grep -qF "$want_text"; then
      bad=$((bad+1)); echo "SELF-TEST FAIL $name: the output does not say '$want_text'"; printf '%s\n' "$out" | sed 's/^/    /'
    elif [ -n "$want_calls" ] && [ "$got_calls" != "$want_calls" ]; then
      bad=$((bad+1)); echo "SELF-TEST FAIL $name: gh was called $got_calls time(s), wanted $want_calls"
    else
      echo "PASS self-test: $name -> exit $rc, and it said why"
    fi
  }
  run exists        exists    0 "release v1 exists"          1
  run absent        absent    4 "release v1 does not exist"  1
  # The planted case the whole helper exists for: a 403 must NOT be read as "absent", and it must be
  # retried before it gives up.
  run forbidden     forbidden 3 "could not read whether release v1 exists" 3
  run server-error  server    3 "could not read whether release v1 exists" 3
  if printf '%s' "$(ANSWER=forbidden CALLS="$st/x.calls" RELEASE_GUARD_TRIES=2 RELEASE_GUARD_DELAY=0 bash "$0" v1 2>&1 || true)" | grep -q 'second release'; then
    echo "PASS self-test: the could-not-run line says creating it could make a second release"
  else
    bad=$((bad+1)); echo "SELF-TEST FAIL: the could-not-run line does not say what creating would risk"
  fi
  n=$((n+1))
  if [ "$bad" -ne 0 ]; then echo "SELF-TEST FAILED: $bad of $n cases did not behave"; exit 1; fi
  echo "SELF-TEST PASS: $n cases - exists, absent, and a 403 or a 502 retried then could-not-run, which is the only case a 403 could ever have been mistaken for"
  exit 0
fi

tag="${1:?usage: release-exists.sh <tag> [<repo>]}"
repo="${2:-${GITHUB_REPOSITORY:-aethongroup/aethon-desktop}}"
tries="${RELEASE_GUARD_TRIES:-5}"
delay="${RELEASE_GUARD_DELAY:-2}"

command -v gh >/dev/null 2>&1 || { echo "COULD-NOT-RUN: gh is not on PATH, so whether release $tag exists is unknown, and creating it could make a second release carrying the same tag"; exit 3; }

errf=$(mktemp) || { echo "COULD-NOT-RUN: no temp file, so whether release $tag exists is unknown"; exit 3; }
trap 'rm -f "$errf"' EXIT

i=1
while :; do
  if gh release view "$tag" --repo "$repo" >/dev/null 2>"$errf"; then
    echo "release $tag exists in $repo"
    exit 0
  fi
  reason=$(tail -1 "$errf" 2>/dev/null)
  # Only a literal not-found means the tag is not there. Everything else is a failure to read.
  if printf '%s' "$reason" | grep -qiE 'not found|release not found|HTTP 404'; then
    echo "release $tag does not exist in $repo"
    exit 4
  fi
  if [ "$i" -ge "$tries" ]; then
    echo "COULD-NOT-RUN: could not read whether release $tag exists in $repo after $i attempt(s) - the last answer was: ${reason:-no message}. Creating it could make a second release carrying the same tag."
    exit 3
  fi
  echo "  attempt $i of $tries could not read whether $tag exists (${reason:-no message}); retrying in ${delay}s"
  sleep "$delay"
  i=$((i + 1))
  delay=$((delay * 2))
done
