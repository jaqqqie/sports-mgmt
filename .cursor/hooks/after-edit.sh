#!/usr/bin/env bash
# Cursor hook (afterFileEdit): format and lint the edited file with `scripts/verify --fast`.
# Cursor does not pass this hook's output to the agent, so it never blocks; anything it could not
# fix is caught by on-stop.sh, which runs the quick check before the agent finishes.

input=$(cat)
root="${CURSOR_PROJECT_DIR:-$(pwd)}"
file=$(jq -r '.file_path // empty' <<<"$input")

[[ -x "$root/scripts/verify" && -n "$file" ]] || exit 0
[[ "$file" == /* ]] || file="$root/$file"
[[ -f "$file" ]] || exit 0
case "$file" in "$root"/*) ;; *) exit 0 ;; esac

NO_COLOR=1 FORCE_COLOR=0 "$root/scripts/verify" --fast "$file" >/dev/null 2>&1
exit 0
