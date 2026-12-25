#!/usr/bin/env bash
# Pull request check "New building blocks named" (054): a new shared component, theme file, font or image
# must be named in a brief that the same branch adds or edits, so the owner sees it before the code.
# Counted as new: a file added (or renamed to a new name) under apps/mobile/src/ui/ or packages/theme/src/,
# and a font or image added under apps/mobile/assets/. Test files (*.test.*) are not counted.
# "Named" means the brief's text contains the whole file name with its extension (Chip.tsx); an index file
# with its folder (chip/index.ts).
# The "trivial" label does not switch this off: a new building block always needs a brief.
# Looks at committed changes only: <base>...HEAD in the git repo of the current directory.
# Usage: pr-new-blocks-named.sh [base]      base defaults to origin/main
set -euo pipefail
base="${1:-origin/main}"
cd "$(git rev-parse --show-toplevel)"
git rev-parse --verify --quiet "$base^{commit}" >/dev/null \
  || { echo "new building blocks: base '$base' not found (run: git fetch origin)" >&2; exit 2; }

blocks=() briefs=()
# -z: paths arrive exactly as they are, whatever characters a file name holds.
while IFS= read -r -d '' status && IFS= read -r -d '' path; do
  [[ -n "$path" ]] || continue
  if [[ "$status" != D && "$path" =~ ^specs/[0-9]{3}[a-z]?-[^/]+/brief\.md$ ]]; then briefs+=("$path"); fi
  [[ "$status" == A ]] || continue
  lower=$(printf '%s' "$path" | tr '[:upper:]' '[:lower:]')
  case "$lower" in *.test.*) continue ;; esac
  case "$lower" in
    apps/mobile/src/ui/*|packages/theme/src/*) blocks+=("$path") ;;
    apps/mobile/assets/*.ttf|apps/mobile/assets/*.otf|apps/mobile/assets/*.woff|apps/mobile/assets/*.woff2|\
    apps/mobile/assets/*.png|apps/mobile/assets/*.jpg|apps/mobile/assets/*.jpeg|apps/mobile/assets/*.webp|\
    apps/mobile/assets/*.gif|apps/mobile/assets/*.svg) blocks+=("$path") ;;
  esac
done < <(git diff -z --no-renames --name-status "$base...HEAD")

if [[ ${#blocks[@]} -eq 0 ]]; then echo "new building blocks: ok (none added)"; exit 0; fi

text=""
for b in ${briefs[@]+"${briefs[@]}"}; do text+=$(git show "HEAD:$b")$'\n'; done
# The whole name must be there: FilterChip.tsx does not name Chip.tsx. An index file is named with its folder
# (chip/index.ts), since every folder has one.
named() {
  local want esc
  want=$(basename "$1")
  case "$want" in index.*) want="$(basename "$(dirname "$1")")/$want" ;; esac
  esc=$(printf '%s' "$want" | sed 's/[][\\.^$*+?(){}|]/\\&/g')
  grep -qE -- "(^|[^A-Za-z0-9_.-])${esc}(\$|[^A-Za-z0-9_-])" <<< "$text"
}
missing=()
for f in "${blocks[@]}"; do
  named "$f" || missing+=("$f")
done
if [[ ${#missing[@]} -eq 0 ]]; then echo "new building blocks: ok (${#blocks[@]} named in the brief)"; exit 0; fi

{
  if [[ ${#briefs[@]} -eq 0 ]]; then
    echo "new building blocks: this pull request adds shared building blocks but has no brief (specs/NNN-name/brief.md)."
  else
    echo "new building blocks: the brief (${briefs[*]}) does not name these new files."
  fi
  echo "First check whether apps/mobile/src/ui or packages/theme already has what you need."
  echo "If the new file is needed, name it in the brief (file name with extension) and say why:"
  printf '  %s\n' "${missing[@]}"
} >&2
exit 1
