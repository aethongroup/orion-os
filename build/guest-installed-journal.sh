#!/usr/bin/env bash
# Diagnostic-only, run on a new test disk. Do not change guest startup services.
set -euo pipefail
MODE="${1:?mode}"
DISK="${2:?qcow2}"
export LIBGUESTFS_BACKEND=direct
if [ "$MODE" = prepare ]; then
  # journald Storage=auto is persistent when this directory exists. Start the
  # installed system normally, without enabling a login or touching startup.
  timeout 300 guestfish --rw --format=qcow2 -a "$DISK" -i mkdir-p /var/log/journal
  exit
fi
[ "$MODE" = collect ]
OUT="${3:?evidence directory}"
mkdir -p "$OUT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
raw="$OUT/installed-journal.txt"
{
  printf '%s\n' 'Diagnostic fixture: only persistent journald storage was requested before installed boot.'
  if timeout 300 guestfish --ro --format=qcow2 -a "$DISK" -i copy-out /var/log/journal "$TMP"; then
    found=0
    while IFS= read -r -d '' dir; do
      if ! compgen -G "$dir/*.journal*" > "$TMP/where"; then continue; fi
      found=1
      printf '\n%s\n' '=== getty tty1, graphical startup and Plymouth ==='
      SYSTEMD_COLORS=0 journalctl --directory "$dir" --no-pager -b -o short-monotonic -n 120 \
        -u getty@tty1.service -u display-manager.service -u systemd-user-sessions.service -u plymouth-quit.service 2>&1 || true
      printf '\n%s\n' '=== display and session messages ==='
      SYSTEMD_COLORS=0 journalctl --directory "$dir" --no-pager -b -o short-monotonic -n 140 \
        -g 'Xorg|xinit|startx|orion-shell|Openbox|openbox|graphical.target|display-manager|tty1|[Cc]ompositor' 2>&1 || true
    done < <(find "$TMP/journal" -maxdepth 1 -mindepth 1 -type d -print0)
    if [ "$found" = 0 ]; then echo 'NO_JOURNAL: there were no journal files on the test disk'; fi
  else
    echo 'NO_JOURNAL: the installed disk journal could not be retrieved'
  fi
  N=0
  for src in /var/log/orion-shell.log /var/log/Xorg.0.log /home/orion/.local/share/xorg/Xorg.0.log; do
    N=$((N+1))
    mkdir -p "$TMP/$N"
    if timeout 180 guestfish --ro --format=qcow2 -a "$DISK" -i copy-out "$src" "$TMP/$N" 2> "$TMP/copy-error"; then
      printf '\n=== %s ===\n' "$src"
      tail -100 "$TMP/$N/$(basename "$src")"
    else
      printf '\nLog unavailable: %s\n' "$src"
    fi
  done
} > "$raw" 2>&1
printf 'Collected installed guest diagnostics in %s\n' "$raw"
