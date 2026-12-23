#!/usr/bin/env bash
# BEFORE A PUSH: NO COMMIT IT CARRIES HAS A CONFLICT MARKER.
#
# On 2026-12-23 main was pushed from a merge whose conflicts were still in the files (89145a3c):
# nine blocks in four, one of them a Python program that ships on the disc. Nothing between the
# merge and the proof read the tree as text, so the disc was built and booted and the proof spent
# forty minutes failing eight rows with one SyntaxError - about the file, not about Android.
#
# The hook checks the commits being pushed, not the working tree: a clean worktree says nothing
# about what is in the commit, and the commit is what travels. `--install` writes it into this
# clone's .git/hooks/pre-push.
#
#   bash tools/release/pre-push-no-conflict-markers.sh            (checks this tree)
#   bash tools/release/pre-push-no-conflict-markers.sh --install  (writes the hook)
#   ORION_PUSH_ANYWAY=1                                           (bypass, and say so when reporting)
set -u
top="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "not a git clone" >&2; exit 1; }
if [ "${1:-}" = "--install" ]; then
  hook="$(git rev-parse --git-dir)/hooks/pre-push"
  mkdir -p "$(dirname "$hook")"
  cat > "$hook" <<'HOOK'
#!/usr/bin/env bash
# Installed by tools/release/pre-push-no-conflict-markers.sh. A commit that carries a conflict
# marker is refused by name, before it reaches main.
[ "${ORION_PUSH_ANYWAY:-}" = "1" ] && exit 0
top="$(git rev-parse --show-toplevel)" || exit 0
refused=0
while read -r local_ref local_sha remote_ref remote_sha; do
  case "$local_sha" in 0000000000000000000000000000000000000000) continue ;; esac
  hits="$(git grep -n -E '^(<<<<<<< |>>>>>>> )' "$local_sha" -- . 2>/dev/null)"
  [ -n "$hits" ] || continue
  echo "REFUSED: $local_sha carries a conflict marker:" >&2
  printf '%s\n' "$hits" | sed 's/^/  /' >&2
  refused=1
done
[ "$refused" = "0" ] || { echo "Resolve it, or set ORION_PUSH_ANYWAY=1 and say so when you report the push." >&2; exit 1; }
HOOK
  chmod +x "$hook"
  echo "installed $hook"
  exit 0
fi
exec python3 "$top/build/check-conflict-markers.py" "${1:-$top}"
