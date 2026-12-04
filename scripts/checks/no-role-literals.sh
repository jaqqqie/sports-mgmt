#!/usr/bin/env bash
# 006 FR-003 / ADR 0015: roles are data. Server and shared code never names a role (key or label) or compares a
# role's label or key with a literal; it reads permissions and the role row (label, plural_label, positions).
# The app is covered by apps/mobile/test/no-role-keys.test.ts; this covers apps/api/src and packages/*/src, where
# 006 review found `label === "coach"`-style checks the mobile test couldn't see (006 retro).
# Comment lines are skipped. A line that legitimately needs a literal ends with `// role-literal-ok: <reason>`.
# Usage: no-role-literals.sh [root]
set -euo pipefail
root="${1:-$(cd "$(dirname "$0")/../.." && pwd)}"
cd "$root"

# Role keys and labels the product knows today or names in the spec (008b adds the league admin role). The scan
# covers every .ts/.tsx file under the dirs below, so new files (src/routes/leagues.ts, queries/leagues.ts) are in.
# Matched case-insensitively (grep -i), so "league admin" and "League admin" are both caught. Bare Admin/Admins
# stay case-sensitive (lower-case "admin" is a pool/kind value everywhere).
names='org_admin|coach|coaches|team_manager|treasurer|registrar|head coach|assistant coach|league_admin|league admin|league admins'
literal="[\"'\`](${names})[\"'\`]"
literal_cs="[\"'\`](Admin|Admins)[\"'\`]"
# A label compared with any literal, or tested by prefix ("head…"). Role keys are caught by `literal` above; other
# `role` fields (the JWT's, a guardian's) are not roles in this sense, so they aren't matched.
compare="(label|Label)[[:space:]]*(===?|!==?)[[:space:]]*[\"'\`]|(label|Label)\??\.(startsWith|endsWith|includes)\("

dirs=()
for d in apps/api/src packages/*/src; do [[ -d "$d" ]] && dirs+=("$d"); done
[[ ${#dirs[@]} -gt 0 ]] || exit 0

hits=$( { grep -rniE --include='*.ts' --include='*.tsx' "${literal}|${compare}" "${dirs[@]}" || true
  grep -rnE --include='*.ts' --include='*.tsx' "${literal_cs}" "${dirs[@]}" || true; } |
  grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|/?\*)' |
  grep -vE 'typeof[[:space:]]+[A-Za-z_.?]*(label|Label)[[:space:]]*===?' |
  grep -v 'role-literal-ok:' || true)

if [[ -n "$hits" ]]; then
  echo "no-role-literals: server/shared code names a role or compares a role's key/label with a literal (FR-003, ADR 0015)." >&2
  echo "Read a permission or the role row instead; if a literal is truly needed, end the line with '// role-literal-ok: <reason>'." >&2
  echo "$hits" >&2
  exit 1
fi
