#!/usr/bin/env bash
# Fails when a rule file is over its word limit (.leanflow/budgets: "<path or glob> <max words>").
# Rule files only grow unless something stops them; this is what stops them.
# Usage: scripts/check-budgets.sh [budgets file]   (run from the repo root, or anywhere inside it)

cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)" || exit 1
budgets=${1:-.leanflow/budgets}
[[ -f "$budgets" ]] || { echo "check-budgets: $budgets not found" >&2; exit 1; }

fail=0
while read -r pattern max _; do
  [[ -z "$pattern" || "$pattern" == \#* ]] && continue
  [[ "$max" =~ ^[0-9]+$ ]] || { echo "check-budgets: bad limit for '$pattern'" >&2; fail=1; continue; }
  # shellcheck disable=SC2086
  for file in $pattern; do
    [[ -f "$file" ]] || continue
    case "$file" in node_modules/* | */node_modules/*) continue ;; esac
    words=$(wc -w <"$file" | tr -d ' ')
    if ((words > max)); then
      echo "check-budgets: $file has $words words, limit $max. Remove, merge or turn a rule into a check." >&2
      fail=1
    fi
  done
done <"$budgets"
exit $fail
