#!/usr/bin/env bash
# Hosted staging database setup (docs/staging.md step 3). Run from the repo root after `pnpm exec supabase login` and
# `pnpm exec supabase link --project-ref <ref>`. Needs these in the environment (never in a file git tracks):
#   SUPABASE_DB_PASSWORD         the database password you chose when creating the Supabase project (the CLI reads it)
#   STAGING_OWNER_DATABASE_URL   role postgres through the SESSION pooler, port 5432 (deploy/staging/seed.env.example)
#   API_SERVICE_PASSWORD         a new password for the API's database role (make one: openssl rand -hex 24)
#   SM_OPERATOR_PASSWORD         a new password for the operator CLI's role (a different one)
# Safe to run again: pending migrations are applied, passwords are set to the values given.
set -euo pipefail
cd "$(dirname "$0")/../.."

for v in SUPABASE_DB_PASSWORD STAGING_OWNER_DATABASE_URL API_SERVICE_PASSWORD SM_OPERATOR_PASSWORD; do
  if [[ -z "${!v:-}" ]]; then
    echo "db-setup: $v is not set" >&2
    exit 1
  fi
done

echo "db-setup: applying migrations to the linked project (the CLI asks you to confirm) ..."
pnpm exec supabase db push --remote

echo "db-setup: setting role passwords ..."
node scripts/staging/set-roles.mjs
echo "db-setup: done"
