#!/usr/bin/env bash
# pgTAP tests must not use the addresses people type into the local app by hand (alice@example.test, ...).
# `scripts/verify` resets the DB, but --quick runs pgTAP against whatever is there, and a manual run's
# accounts made the unique-email constraints fail (2026-11-30). Tests use @pgtap.example.test for users
# and @invite.example.test for invite contacts instead.
set -euo pipefail
cd "$(dirname "$0")/../.."
if hits=$(grep -rniE '@example\.test\b' supabase/tests/database 2>/dev/null); then
  echo "test-emails: pgTAP uses the manual-testing domain @example.test; use @pgtap.example.test:" >&2
  echo "$hits" >&2
  exit 1
fi
