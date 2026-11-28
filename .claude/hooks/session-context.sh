#!/usr/bin/env bash
# SessionStart: inject a one-paragraph snapshot of where the active Spec Kit
# feature stands, so a fresh session picks up mid-pipeline without re-deriving it.
# Stdout becomes session context.

root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$root" || exit 0

dir=$(jq -r '.feature_directory // empty' .specify/feature.json 2>/dev/null)
if [[ -z "$dir" || ! -d "$dir" ]]; then
  echo "Spec Kit: no active feature. Start one with /feature <description>."
  exit 0
fi

have() { [[ -f "$dir/$1" ]] && echo "$1"; }
artifacts=$(printf '%s ' $(have spec.md) $(have plan.md) $(have tasks.md))

progress=""
if [[ -f "$dir/tasks.md" ]]; then
  done_n=$(grep -cE '^[[:space:]]*- \[[xX]\]' "$dir/tasks.md")
  open_n=$(grep -cE '^[[:space:]]*- \[ \]' "$dir/tasks.md")
  progress=" Tasks: $done_n done, $open_n open."
fi

branch=$(git branch --show-current 2>/dev/null)
echo "Spec Kit active feature: $dir (branch: ${branch:-none}). Artifacts present: ${artifacts:-none}.$progress Run /status for detail; continue the pipeline with /feature."
