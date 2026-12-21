#!/usr/bin/env bash
# The mobile bundle holds only public keys (docs/rules.md: Additional Constraints -> Secrets).
# Fails when apps/mobile mentions a server-only secret name. Generated native projects, installed
# packages and dotenv files (unreadable to agents, never committed) are not scanned.
set -euo pipefail
cd "$(dirname "$0")/../.."

dir=apps/mobile
[[ -d "$dir" ]] || exit 0

pattern='sb_secret_|service_role|EXPO_ACCESS_TOKEN|DATABASE_URL|sk_live_|sk_test_|rk_live_|rk_test_|whsec_|STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|STRIPE_ACCOUNTS_WEBHOOK_SECRET'
if grep -rEn --binary-files=without-match \
    --exclude-dir=node_modules --exclude-dir=ios --exclude-dir=android --exclude-dir=.expo \
    --exclude='.env*' -e "$pattern" "$dir"; then
  echo "no-secrets-in-mobile: server-side secret names found under $dir (see lines above)" >&2
  exit 1
fi
