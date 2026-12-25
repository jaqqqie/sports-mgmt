#!/usr/bin/env bash
# Pull request check "Brief required" (054): a branch that changes code must add or edit a
# specs/NNN-name/brief.md. No brief is needed when every changed file is documentation, a spec or agent
# tooling (EXEMPT below), or when the pull request carries the "trivial" label.
# Looks at committed changes only: <base>...HEAD in the git repo of the current directory.
# Usage: pr-brief-required.sh [base]      base defaults to origin/main
# Env:   PR_LABELS   the pull request's labels, separated by commas (the workflow sets it)
set -euo pipefail
base="${1:-origin/main}"
cd "$(git rev-parse --show-toplevel)"
git rev-parse --verify --quiet "$base^{commit}" >/dev/null \
  || { echo "brief required: base '$base' not found (run: git fetch origin)" >&2; exit 2; }

code=() brief=""
# -z: paths arrive exactly as they are, whatever characters a file name holds.
while IFS= read -r -d '' status && IFS= read -r -d '' path; do
  [[ -n "$path" ]] || continue
  if [[ "$status" != D && "$path" =~ ^specs/[0-9]{3}[a-z]?-[^/]+/brief\.md$ ]]; then brief=$path; fi
  case "$path" in
    docs/*|specs/*|.cursor/*|.claude/*|.leanflow/*|.github/*|*.md) ;;   # EXEMPT
    *) code+=("$path") ;;
  esac
done < <(git diff -z --no-renames --name-status "$base...HEAD")

if [[ ${#code[@]} -eq 0 ]]; then echo "brief required: ok (no code changed)"; exit 0; fi
if [[ -n "$brief" ]]; then echo "brief required: ok ($brief)"; exit 0; fi
labels=$(printf '%s' "${PR_LABELS:-}" | tr '[:upper:]' '[:lower:]' | tr ',' '\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
if grep -qx 'trivial' <<< "$labels"; then echo "brief required: ok (labelled trivial)"; exit 0; fi

{
  echo "brief required: this pull request changes code but has no brief."
  echo "Add specs/NNN-name/brief.md (start with /quick or /leanflow:quick; template: specs/_brief-template.md),"
  echo "or, for a typo-sized change, ask the owner for the 'trivial' label."
  echo "Code files changed (${#code[@]}):"
  printf '  %s\n' "${code[@]}" | head -20
  [[ ${#code[@]} -le 20 ]] || echo "  ..."
} >&2
exit 1
