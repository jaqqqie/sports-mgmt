#!/usr/bin/env bash
# PostToolUse (Edit|Write|MultiEdit): fast format + lint of the edited file via
# `scripts/verify --fast`. On failure, exit 2 so the errors are fed back to
# Claude immediately instead of surfacing at the end. Every repo file goes to --fast, which picks
# the tool by extension (configured in scripts/verify once the stack is chosen).

input=$(cat)
file=$(jq -r '.tool_input.file_path // empty' <<<"$input")
root="${CLAUDE_PROJECT_DIR:-$(pwd)}"

[[ -n "$file" && -f "$file" ]] || exit 0
case "$file" in "$root"/*) ;; *) exit 0 ;; esac   # outside the repo

if ! out=$("$root/scripts/verify" --fast "$file" 2>&1); then
  echo "scripts/verify --fast failed for $file:" >&2
  echo "$out" | tail -n 40 >&2
  exit 2
fi
exit 0
