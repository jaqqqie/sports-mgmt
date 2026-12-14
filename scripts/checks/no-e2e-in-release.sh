#!/usr/bin/env bash
# No test-only code in a shipped bundle (spec 003 FR-001, plan D3). Exports the iOS bundle with no
# APP_VARIANT (what dev/personal/prod builds use) and fails if it holds the e2e session-link handler or
# the software passkey authenticator. Hermes bytecode keeps string literals, so grep finds them (spike S3).
# Exit codes: 0 clean, 1 test-only code found, 2 could not check (export or grep failed, no bundle, or the
# positive control failed: an APP_VARIANT=e2e export must contain every marker).
# Not markers: `e2eSoftPasskey` / `e2ePasskeyMode` are SecureStore keys present in every bundle.
set -euo pipefail
cd "$(dirname "$0")/../.."

markers=(E2E_SESSION_LINK_v1 SOFT_AUTHENTICATOR_v1 webauthn.create SoftAuthenticator E2E_FAKE_PAYMENT_SHEET_v1)

out=$(mktemp -d "${TMPDIR:-/tmp}/no-e2e-in-release.XXXXXX")
pos=$(mktemp -d "${TMPDIR:-/tmp}/no-e2e-in-release.XXXXXX")
trap 'rm -rf "$out" "$pos" "$out.log"' EXIT

export_to() { # <dir> <APP_VARIANT, or empty for none>
  local variant_env=(env -u APP_VARIANT)
  [[ -z "$2" ]] || variant_env=(env "APP_VARIANT=$2")
  if ! (cd apps/mobile && "${variant_env[@]}" pnpm exec expo export --platform ios --output-dir "$1" >"$out.log" 2>&1); then
    cat "$out.log" >&2
    echo "no-e2e-in-release: expo export failed" >&2
    exit 2
  fi
}

# Returns 0 when dir $1 holds $2, 1 when not; exits 2 when grep itself failed.
has() {
  local rc=0
  grep -raqF -e "$2" "$1" || rc=$?
  [[ $rc -le 1 ]] || { echo "no-e2e-in-release: grep failed (status $rc)" >&2; exit 2; }
  return "$rc"
}

has_bundle() { [[ -n "$(find "$1" -type f \( -name '*.hbc' -o -name '*.js' \) -print -quit)" ]]; }

# Positive control: the e2e variant must contain every marker, or this check proves nothing.
export_to "$pos" e2e
has_bundle "$pos" || { echo "no-e2e-in-release: the e2e export has no bundle file" >&2; exit 2; }
for m in "${markers[@]}"; do
  has "$pos" "$m" || { echo "no-e2e-in-release: '$m' is missing from the e2e bundle (control failed; update the marker list)" >&2; exit 2; }
done

export_to "$out" ""
has_bundle "$out" || { echo "no-e2e-in-release: the release export has no bundle file to check" >&2; exit 2; }

found=0
for m in "${markers[@]}"; do
  if has "$out" "$m"; then
    echo "no-e2e-in-release: '$m' is in the release bundle" >&2
    found=1
  fi
done
[[ $found -eq 0 ]] || { echo "no-e2e-in-release: test-only code reached a non-e2e bundle" >&2; exit 1; }
echo "no-e2e-in-release: release bundle is clean"
