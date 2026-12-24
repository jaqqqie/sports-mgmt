#!/usr/bin/env bash
# Cursor hook (stop): don't let an agent finish on a failing tree.
# Runs `scripts/verify --quick` when the branch changed anything the checks care about (everything
# except Markdown, specs/ and docs/) since it left main, committed or not. On failure it answers with
# a follow-up message, which Cursor sends to the agent as its next instruction. hooks.json caps this
# at two rounds (loop_limit), so an agent that can't fix it ends by telling the user.

input=$(cat)
root="${CURSOR_PROJECT_DIR:-$(pwd)}"
cd "$root" || exit 0

[[ -x scripts/verify ]] || exit 0
[[ "$(jq -r '.status // "completed"' <<<"$input")" == "completed" ]] || exit 0
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0

# What the branch changed since main. If main can't be found (a shallow or single-branch clone), check anyway.
needed=
base=$(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main 2>/dev/null) || needed=1
changed=$(
  {
    [[ -n "$base" ]] && git diff --name-only "$base" HEAD
    git status --porcelain=v1 -uall --no-renames | cut -c4-
  } | sort -u
)
while IFS= read -r path; do
  case "$path" in
    "" | specs/* | docs/* | *.md | .leanflow/state/*) ;;
    *) needed=1 ;;
  esac
done <<<"$changed"
[[ -n "$needed" ]] || exit 0

state="$root/.leanflow/state"
mkdir -p "$state"
[[ -f "$state/.gitignore" ]] || echo '*' >"$state/.gitignore"
fingerprint=$(
  {
    git rev-parse HEAD
    git status --porcelain=v1 -uall -- . ":!.leanflow/state"
    git diff -- . ":!.leanflow/state"
    git diff --cached -- . ":!.leanflow/state"
    git ls-files -o --exclude-standard -z -- . ":!.leanflow/state" | xargs -0 shasum 2>/dev/null
  } | shasum | cut -d' ' -f1
)
[[ "$fingerprint" == "$(cat "$state/last-quick-cursor" 2>/dev/null)" ]] && exit 0

if out=$(NO_COLOR=1 FORCE_COLOR=0 scripts/verify --quick 2>&1); then
  echo "$fingerprint" >"$state/last-quick-cursor"
  exit 0
fi

jq -n --arg m "scripts/verify --quick is failing. Fix it before finishing. If you can't, tell the user exactly what fails and why, and do not open or update a pull request as if it passed.

$(printf '%s\n' "$out" | sed -E 's/\x1b\[[0-9;]*[A-Za-z]//g' | tail -n 30)" '{followup_message: $m}'
exit 0
