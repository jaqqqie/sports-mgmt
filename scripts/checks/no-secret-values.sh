#!/usr/bin/env bash
# No secret reaches git: fails when a tracked (or, with --staged, a staged) file holds a secret-shaped value or is a
# secret file by name. Runs in scripts/verify (static checks) and in the pre-commit hook (.githooks/pre-commit), because
# GitHub's secret scanning is off for this private repo and .gitignore alone misses a key pasted into code.
#
# Values: Stripe secret/restricted keys (sk_/rk_ live|test), Stripe webhook secrets (whsec_), Supabase secret keys
# (sb_secret_), private-key blocks. Test fixtures pass because real values have a long random body with no "_" in it
# (Stripe) or no marker word (Supabase): `sk_test_sm_fake`, `sb_secret_THIS_MUST_NEVER_BE_PRINTED_123`.
# Names: dotenv files other than *.example, and key/certificate/signing files.
set -euo pipefail
cd "$(dirname "$0")/../.."

mode=tracked
[[ "${1:-}" == "--staged" ]] && mode=staged

values='(sk|rk)_(live|test)_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9+/=]{24,}|sb_secret_[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
markers='NEVER|FAKE|EXAMPLE|DUMMY|PLACEHOLDER'
names='(^|/)\.env($|\.)|\.(pem|key|p8|p12|pfx|mobileprovision|keystore|jks)$'

if [[ $mode == staged ]]; then
  files=$(git diff --cached --name-only --diff-filter=ACMR)
  hits=$(git grep --cached -nIE -e "$values" -- . ':!pnpm-lock.yaml' 2>/dev/null | grep -vE "$markers" || true)
else
  files=$(git ls-files)
  hits=$(git grep -nIE -e "$values" -- . ':!pnpm-lock.yaml' 2>/dev/null | grep -vE "$markers" || true)
fi
bad_names=$(printf '%s\n' "$files" | grep -E "$names" | grep -vE '\.example$' || true)

status=0
if [[ -n "$hits" ]]; then
  # Print where, never the value itself.
  printf '%s\n' "$hits" | cut -d: -f1,2 | sed 's/^/  /' >&2
  echo "no-secret-values: secret-shaped values in the $mode files above; move them to an ignored env file" >&2
  status=1
fi
if [[ -n "$bad_names" ]]; then
  printf '%s\n' "$bad_names" | sed 's/^/  /' >&2
  echo "no-secret-values: secret files are $mode in git (above); remove them (git rm --cached) and keep them ignored" >&2
  status=1
fi
exit $status
