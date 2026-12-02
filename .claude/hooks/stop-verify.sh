#!/usr/bin/env bash
# Stop hook: don't let the main session finish a turn on a red tree.
# Runs `scripts/verify --quick` (not the full check, which is the only green) only when the working
# tree changed since the last pass, so Q&A turns cost nothing. Blocks at most once per stop attempt
# (stop_hook_active guard) so a failure Claude can't fix doesn't loop forever — it must then report
# the failure to the user instead.

input=$(cat)
root="${CLAUDE_PROJECT_DIR:-$(pwd)}"
cd "$root" || exit 0

[[ "$(jq -r '.stop_hook_active // false' <<<"$input")" == "true" ]] && exit 0
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0

# Spec, doc and tooling edits can't turn verify red, so skip the quick check unless something
# verify reads has changed. The guard hook and its test cases count (test-guard.sh may be wired
# into verify). Renames are listed as a delete plus an add, so both sides count. Anything else,
# including a quoted path, runs verify. When the stack is chosen, add any spec/doc paths that tests
# read (e.g. quickstarts run by tests) as `verify_needed=1` cases above the skip line.
verify_needed=
while IFS= read -r path; do
  case "$path" in
    specs/*/quickstart.md | docs/adr/*) verify_needed=1 ;;
    specs/* | docs/* | .specify/* | CLAUDE.md) ;;
    .claude/hooks/guard.sh | .claude/hooks/test-guard.sh | .claude/hooks/stop-verify.sh) verify_needed=1 ;;
    .claude/*) ;;
    *) verify_needed=1 ;;
  esac
done < <(git status --porcelain=v1 -uall --no-renames | cut -c4-)
[[ -z "$verify_needed" ]] && exit 0

state_dir="$root/.claude/hooks/.state"
mkdir -p "$state_dir"

# Fingerprint of everything uncommitted (tracked diffs + untracked file contents). The hook's own
# state directory is left out, so writing last-quick doesn't change the fingerprint even where
# .state isn't gitignored.
state_rel=".claude/hooks/.state"
fingerprint=$(
  {
    git status --porcelain=v1 -uall -- . ":!$state_rel"
    git diff -- . ":!$state_rel"
    git diff --cached -- . ":!$state_rel"
    git ls-files -o --exclude-standard -z -- . ":!$state_rel" | xargs -0 shasum 2>/dev/null
  } | shasum | cut -d' ' -f1
)
[[ "$fingerprint" == "$(cat "$state_dir/last-quick" 2>/dev/null)" ]] && exit 0

# No colour (Biome and Turbo paint one character per escape code) and only the tail: in 005 a single
# format error reached the session as hundreds of escape codes, about 15 times.
if out=$(NO_COLOR=1 FORCE_COLOR=0 TURBO_COLOR=0 scripts/verify --quick 2>&1); then
  echo "$fingerprint" >"$state_dir/last-quick"
  exit 0
fi

jq -n --arg r "scripts/verify --quick failing. Fix it before finishing, or if you can't, tell the user exactly what's failing and why.

$(printf '%s\n' "$out" | sed -E 's/\x1b\[[0-9;]*[A-Za-z]//g' | tail -n 40)" '{decision: "block", reason: $r}'
exit 0
